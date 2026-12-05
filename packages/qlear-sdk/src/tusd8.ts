import {
  encodeAbiParameters,
  formatUnits,
  getAddress,
  hexToBytes,
  keccak256,
  parseAbi,
  parseAbiParameters,
  parseUnits,
  sliceHex,
  type Address,
  type Hex,
} from "viem";
import { AEVUM_CHAIN_ID, AEVUM_OFFICIAL_ADDRESSES } from "./chain.js";

/** Official tUSD8 contract on QDay Aevum Testnet (FiatToken v2.2 with EIP-2612 and EIP-3009). */
export const TUSD8_ADDRESS: Address = AEVUM_OFFICIAL_ADDRESSES.tusd8;

/** tUSD8 uses strictly 6 decimals (1.00 tUSD8 = 1_000_000 base units). */
export const TUSD8_DECIMALS = 6 as const;
export const TUSD8_UNIT = 1_000_000n;
export const TUSD8_SYMBOL = "tUSD8" as const;

/** Maximum allowed EIP-3009 authorization window accepted by relayers (1 hour). */
export const MAX_EIP3009_WINDOW_SECONDS = 3600;

/**
 * Parses a human-readable tUSD8 decimal string or number into 6-decimal base units.
 * Rejects negative amounts, NaN, and inputs exceeding 6 fractional digits.
 */
export function parseTusd8(amount: string | number): bigint {
  const normalized = typeof amount === "number" ? amount.toString() : amount.trim();
  if (!normalized || normalized.startsWith("-")) {
    throw new Error(`Invalid tUSD8 amount "${String(amount)}": amount must be non-negative.`);
  }
  if (!/^\d+(\.\d+)?$/.test(normalized)) {
    throw new Error(`Invalid tUSD8 amount "${String(amount)}": expected decimal digits.`);
  }
  const [, fraction = ""] = normalized.split(".");
  if (fraction.length > TUSD8_DECIMALS) {
    throw new Error(
      `Invalid tUSD8 precision "${normalized}": tUSD8 has ${TUSD8_DECIMALS} decimals (got ${fraction.length}).`,
    );
  }
  return parseUnits(normalized, TUSD8_DECIMALS);
}

export interface FormatTusd8Options {
  fixedDecimals?: number;
  withSymbol?: boolean;
}

/**
 * Formats 6-decimal tUSD8 base units into a human-readable string.
 */
export function formatTusd8(rawAmount: bigint, options: FormatTusd8Options = {}): string {
  const formatted = formatUnits(rawAmount, TUSD8_DECIMALS);
  let output = formatted;
  if (options.fixedDecimals !== undefined) {
    const negative = formatted.startsWith("-");
    const unsigned = negative ? formatted.slice(1) : formatted;
    const [whole = "0", frac = ""] = unsigned.split(".");
    const paddedFrac =
      options.fixedDecimals <= 0
        ? ""
        : frac.slice(0, options.fixedDecimals).padEnd(options.fixedDecimals, "0");
    output = `${negative ? "-" : ""}${whole}${paddedFrac ? `.${paddedFrac}` : ""}`;
  }
  return options.withSymbol ? `${output} ${TUSD8_SYMBOL}` : output;
}

/** EIP-712 domain for tUSD8 (FiatToken v2) and local MockUSD8. */
export function tusd8Domain(chainId: number, verifyingContract: Address = TUSD8_ADDRESS) {
  return {
    name: "tUSD8",
    version: "2",
    chainId,
    verifyingContract: getAddress(verifyingContract),
  } as const;
}

export const receiveWithAuthorizationTypes = {
  ReceiveWithAuthorization: [
    { name: "from", type: "address" },
    { name: "to", type: "address" },
    { name: "value", type: "uint256" },
    { name: "validAfter", type: "uint256" },
    { name: "validBefore", type: "uint256" },
    { name: "nonce", type: "bytes32" },
  ],
} as const;

export const transferWithAuthorizationTypes = {
  TransferWithAuthorization: [
    { name: "from", type: "address" },
    { name: "to", type: "address" },
    { name: "value", type: "uint256" },
    { name: "validAfter", type: "uint256" },
    { name: "validBefore", type: "uint256" },
    { name: "nonce", type: "bytes32" },
  ],
} as const;

export interface EIP3009AuthorizationMessage {
  from: Address;
  to: Address;
  value: bigint;
  validAfter: bigint;
  validBefore: bigint;
  nonce: Hex;
}

export interface SplitEcdsaSignature {
  v: number;
  r: Hex;
  s: Hex;
}

export interface OrderBoundNonceInput {
  chainId?: number | bigint;
  treasury: Address;
  orderRef: Hex;
}

/**
 * Matches `QlearHybridTreasury.authorizationNonce(bytes32 depositId)` byte-for-byte:
 * `keccak256(abi.encode(chainId, treasury, depositId))`.
 */
export function deriveDepositAuthorizationNonce(
  chainId: number | bigint,
  treasury: Address,
  depositId: Hex,
): Hex {
  if (hexToBytes(depositId).length !== 32) {
    throw new Error(`depositId must be a 32-byte hex value, got ${depositId}`);
  }
  return keccak256(
    encodeAbiParameters(parseAbiParameters("uint256, address, bytes32"), [
      BigInt(chainId),
      getAddress(treasury),
      depositId,
    ]),
  );
}

/**
 * Matches `QlearSLANote.factorAuthorizationNonce(noteId, seller, purchasePrice)` byte-for-byte:
 * `keccak256(abi.encode(chainId, slaNote, "FACTOR_NOTE", noteId, seller, purchasePrice))`.
 */
export function deriveFactorAuthorizationNonce(params: {
  chainId: number | bigint;
  slaNote: Address;
  noteId: bigint;
  seller: Address;
  purchasePrice: bigint;
}): Hex {
  return keccak256(
    encodeAbiParameters(
      parseAbiParameters("uint256, address, string, uint256, address, uint256"),
      [
        BigInt(params.chainId),
        getAddress(params.slaNote),
        "FACTOR_NOTE",
        params.noteId,
        getAddress(params.seller),
        params.purchasePrice,
      ],
    ),
  );
}

/**
 * Computes an order-bound EIP-3009 authorization nonce preventing front-running and cross-order replay.
 */
export function deriveOrderBoundNonce(input: OrderBoundNonceInput): Hex {
  return deriveDepositAuthorizationNonce(
    input.chainId ?? AEVUM_CHAIN_ID,
    input.treasury,
    input.orderRef,
  );
}

/**
 * Computes an immediately valid EIP-3009 signature window (`validAfter = 0n` to tolerate clock skew).
 */
export function authorizationWindow(validForSeconds: number = 600, nowMs: number = Date.now()): {
  validAfter: bigint;
  validBefore: bigint;
} {
  if (validForSeconds <= 0 || validForSeconds > MAX_EIP3009_WINDOW_SECONDS) {
    throw new Error(
      `Authorization window must be between 1 and ${MAX_EIP3009_WINDOW_SECONDS} seconds (got ${validForSeconds}).`,
    );
  }
  const nowSec = BigInt(Math.floor(nowMs / 1000));
  return {
    validAfter: 0n,
    validBefore: nowSec + BigInt(validForSeconds),
  };
}

/**
 * Builds EIP-712 typed data for `tUSD8.receiveWithAuthorization` (safe against front-running
 * because `receiveWithAuthorization` requires `msg.sender == to`).
 */
export function buildReceiveWithAuthorizationTypedData(
  chainId: number,
  message: EIP3009AuthorizationMessage,
  verifyingContract: Address = TUSD8_ADDRESS,
) {
  return {
    domain: tusd8Domain(chainId, verifyingContract),
    types: receiveWithAuthorizationTypes,
    primaryType: "ReceiveWithAuthorization" as const,
    message: {
      ...message,
      from: getAddress(message.from),
      to: getAddress(message.to),
    },
  };
}

/**
 * Builds EIP-712 typed data for `tUSD8.transferWithAuthorization`.
 */
export function buildTransferWithAuthorizationTypedData(
  chainId: number,
  message: EIP3009AuthorizationMessage,
  verifyingContract: Address = TUSD8_ADDRESS,
) {
  return {
    domain: tusd8Domain(chainId, verifyingContract),
    types: transferWithAuthorizationTypes,
    primaryType: "TransferWithAuthorization" as const,
    message: {
      ...message,
      from: getAddress(message.from),
      to: getAddress(message.to),
    },
  };
}

/**
 * Splits a 65-byte ECDSA hex signature into `(v, r, s)` with canonical `v` (27 or 28).
 */
export function splitEcdsaSignature(signature: Hex): SplitEcdsaSignature {
  const bytes = hexToBytes(signature);
  if (bytes.length !== 65) {
    throw new Error(`Expected 65-byte ECDSA signature, got ${bytes.length} bytes.`);
  }
  const r = sliceHex(signature, 0, 32);
  const s = sliceHex(signature, 32, 64);
  let v = bytes[64]!;
  if (v < 27) {
    v += 27;
  }
  if (v !== 27 && v !== 28) {
    throw new Error(`Invalid ECDSA recovery parameter v=${v}; expected 27 or 28.`);
  }
  return { v, r, s };
}

export const erc20Abi = parseAbi([
  "function name() view returns (string)",
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
  "function totalSupply() view returns (uint256)",
  "function balanceOf(address account) view returns (uint256)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 amount) returns (bool)",
  "function transfer(address to, uint256 amount) returns (bool)",
  "function transferFrom(address from, address to, uint256 amount) returns (bool)",
  "event Transfer(address indexed from, address indexed to, uint256 value)",
  "event Approval(address indexed owner, address indexed spender, uint256 value)",
]);

export const eip3009Abi = parseAbi([
  "function DOMAIN_SEPARATOR() view returns (bytes32)",
  "function authorizationState(address authorizer, bytes32 nonce) view returns (bool)",
  "function transferWithAuthorization(address from, address to, uint256 value, uint256 validAfter, uint256 validBefore, bytes32 nonce, uint8 v, bytes32 r, bytes32 s)",
  "function transferWithAuthorization(address from, address to, uint256 value, uint256 validAfter, uint256 validBefore, bytes32 nonce, bytes signature)",
  "function receiveWithAuthorization(address from, address to, uint256 value, uint256 validAfter, uint256 validBefore, bytes32 nonce, uint8 v, bytes32 r, bytes32 s)",
  "function receiveWithAuthorization(address from, address to, uint256 value, uint256 validAfter, uint256 validBefore, bytes32 nonce, bytes signature)",
  "function cancelAuthorization(address authorizer, bytes32 nonce, uint8 v, bytes32 r, bytes32 s)",
  "event AuthorizationUsed(address indexed authorizer, bytes32 indexed nonce)",
]);
