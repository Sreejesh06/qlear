import {
  bytesToHex,
  getAddress,
  isAddress,
  isHex,
  keccak256,
  toBytes,
  zeroAddress,
  type Address,
  type Hex,
  type PublicClient,
} from "viem";
import { QlearERC8004RegistryAbi, QlearSLANoteAbi } from "./abis.js";
import { AEVUM_CHAIN_ID, AEVUM_QLEAR_DEPLOYMENT, createQlearPublicClient } from "./chain.js";
import { decodeNoteStatus, type NoteStatusLabel } from "./protocol.js";
import { computeSchemaHash } from "./slaVerifier.js";
import {
  deriveFactorAuthorizationNonce,
  erc20Abi,
  formatTusd8,
  parseTusd8,
  TUSD8_ADDRESS,
} from "./tusd8.js";
import type { X402SLAQuote } from "./x402.js";

export const X402_SLA_PROTOCOL_VERSION = "x402-sla/1.0" as const;

export type FactorRiskTier =
  | "TIER_A_PRIME"
  | "TIER_B_STANDARD"
  | "TIER_C_ELEVATED"
  | "UNRATED_DECLINED";

export interface BuildX402SlaQuoteParams {
  /** 6-decimal tUSD8 price (string/number decimal e.g. "0.05", or bigint raw base units e.g. 50000n). */
  amount: string | number | bigint;
  /** Registered ERC-8004 Confirmation-of-Payee handle (e.g. "alpha-data.qday"). */
  payeeHandle: string;
  /** Vendor wallet address matching ERC-8004 Confirmation of Payee. */
  vendorWallet: Address;
  /** Target chain ID (defaults to Chain 44005). */
  chainId?: number;
  /** Settlement token address (defaults to canonical 6-decimal tUSD8). */
  token?: Address;
  /** Minimum ERC-8004 validation score (1..100) required to settle Note funds (default 85). */
  minValidationScore?: number;
  /** Maximum response latency in milliseconds permitted by the SLA (default 3000). */
  maxLatencyMs?: number;
  /** Expected top-level JSON keys used to compute `schemaHash` when `schemaHash` is omitted. */
  requiredKeys?: readonly string[];
  /** Explicit 32-byte SHA-256 schema hash (`bytes32`). Computed from `requiredKeys` when omitted. */
  schemaHash?: Hex;
  /** Unique 32-byte `orderRef` (`bytes32`). Generated randomly when omitted. */
  orderRef?: Hex;
  /** Explicit Unix expiration timestamp in seconds. */
  expiresAt?: number;
  /** Relative TTL in seconds when `expiresAt` is omitted (default 300 seconds). */
  expiresInSeconds?: number;
  /** Optional `QlearSLANote` contract address metadata. */
  slaNoteAddress?: Address;
  /** Optional `QlearERC8004Registry` contract address metadata. */
  registry8004Address?: Address;
  /** Optional seller API endpoint path or URL metadata. */
  endpoint?: string;
}

export interface X402SlaQuoteJson {
  protocol: typeof X402_SLA_PROTOCOL_VERSION;
  amount: string;
  amountFormatted: string;
  amountRaw: string;
  token: Address;
  chainId: number;
  payeeHandle: string;
  vendorWallet: Address;
  minValidationScore: number;
  maxLatencyMs: number;
  schemaHash: Hex;
  requiredKeys?: string[];
  orderRef: Hex;
  expiresAt: number;
  slaNoteAddress?: Address;
  registry8004Address?: Address;
  endpoint?: string;
}

export interface X402SlaQuotePayload {
  protocol: typeof X402_SLA_PROTOCOL_VERSION;
  error: "Payment Required";
  quote: X402SlaQuoteJson;
}

function readCaseInsensitiveHeader(
  headers: Headers | Record<string, string | undefined> | undefined,
  name: string,
): string | undefined {
  if (!headers) return undefined;
  if (typeof (headers as Headers).get === "function") {
    return (headers as Headers).get(name) ?? undefined;
  }
  const target = name.toLowerCase();
  for (const [k, v] of Object.entries(headers as Record<string, string | undefined>)) {
    if (k.toLowerCase() === target) return v;
  }
  return undefined;
}

function randomBytes32Hex(): Hex {
  const bytes = new Uint8Array(32);
  globalThis.crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

function assertValidHandle(handle: string): string {
  const normalized = handle.trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9._-]{1,63}$/i.test(normalized)) {
    throw new Error(`Invalid ERC-8004 payeeHandle "${handle}".`);
  }
  return normalized;
}

function resolveDefaultSlaNoteAddress(chainId: number, override?: Address): Address {
  if (override) {
    if (!isAddress(override, { strict: false })) {
      throw new Error(`Invalid slaNoteAddress: "${override}".`);
    }
    return getAddress(override);
  }
  if (chainId === AEVUM_CHAIN_ID) {
    return AEVUM_QLEAR_DEPLOYMENT.QlearSLANote;
  }
  throw new Error(`slaNoteAddress is required when chainId (${chainId}) is not ${AEVUM_CHAIN_ID}.`);
}

function resolveDefaultRegistryAddress(chainId: number, override?: Address): Address {
  if (override) {
    if (!isAddress(override, { strict: false })) {
      throw new Error(`Invalid registry8004Address: "${override}".`);
    }
    return getAddress(override);
  }
  if (chainId === AEVUM_CHAIN_ID) {
    return AEVUM_QLEAR_DEPLOYMENT.QlearERC8004Registry;
  }
  throw new Error(`registry8004Address is required when chainId (${chainId}) is not ${AEVUM_CHAIN_ID}.`);
}

/**
 * Parses an `X-Payment-Note` header or raw note identifier into a positive `bigint` SLA Note ID.
 * Supports `"4"`, `"#4"`, `"44005:4"`, and `'{"noteId":4}'`.
 */
export function parsePaymentNoteId(raw: string | number | bigint | null | undefined): bigint | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "bigint") return raw > 0n ? raw : null;
  if (typeof raw === "number") {
    return Number.isInteger(raw) && raw > 0 ? BigInt(raw) : null;
  }
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (/^#?\d+$/.test(trimmed)) {
    const id = BigInt(trimmed.replace(/^#/, ""));
    return id > 0n ? id : null;
  }
  const scopedMatch = /^\d+:(\d+)$/.exec(trimmed);
  if (scopedMatch?.[1]) {
    const id = BigInt(scopedMatch[1]);
    return id > 0n ? id : null;
  }
  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed) as { noteId?: string | number };
      if (parsed.noteId !== undefined && /^\d+$/.test(String(parsed.noteId))) {
        const id = BigInt(parsed.noteId);
        return id > 0n ? id : null;
      }
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Builds a framework-agnostic `x402-sla/1.0` HTTP `402 Payment Required` JSON payload
 * for any seller API (Next.js, Hono, Express, or Cloudflare Workers).
 */
export function buildX402SlaQuote(params: BuildX402SlaQuoteParams): X402SlaQuotePayload {
  const amountRaw =
    typeof params.amount === "bigint" ? params.amount : parseTusd8(params.amount);
  if (amountRaw <= 0n) {
    throw new Error("x402 seller quote amount must be greater than zero.");
  }

  const payeeHandle = assertValidHandle(params.payeeHandle);
  if (!isAddress(params.vendorWallet, { strict: false })) {
    throw new Error(`Invalid vendorWallet address: "${String(params.vendorWallet)}".`);
  }
  const vendorWallet = getAddress(params.vendorWallet);

  const chainId = params.chainId ?? AEVUM_CHAIN_ID;
  if (!Number.isInteger(chainId) || chainId <= 0) {
    throw new Error(`Invalid chainId: ${String(params.chainId)}.`);
  }

  const token = getAddress(params.token ?? TUSD8_ADDRESS);
  const minValidationScore = params.minValidationScore ?? 85;
  if (!Number.isInteger(minValidationScore) || minValidationScore < 1 || minValidationScore > 100) {
    throw new Error(`Invalid minValidationScore: ${minValidationScore} (must be 1..100).`);
  }

  const maxLatencyMs = params.maxLatencyMs ?? 3000;
  if (!Number.isFinite(maxLatencyMs) || maxLatencyMs < 50 || maxLatencyMs > 300_000) {
    throw new Error(`Invalid maxLatencyMs: ${maxLatencyMs} (must be 50..300000).`);
  }

  let schemaHash: Hex;
  if (params.schemaHash) {
    if (!isHex(params.schemaHash) || params.schemaHash.length !== 66) {
      throw new Error(`Invalid schemaHash "${params.schemaHash}": expected 32-byte 0x hex.`);
    }
    schemaHash = params.schemaHash;
  } else if (params.requiredKeys && params.requiredKeys.length > 0) {
    schemaHash = computeSchemaHash(params.requiredKeys);
  } else {
    throw new Error("Either `schemaHash` or non-empty `requiredKeys` must be provided.");
  }

  const orderRef = params.orderRef ?? randomBytes32Hex();
  if (!isHex(orderRef) || orderRef.length !== 66) {
    throw new Error(`Invalid orderRef "${orderRef}": expected 32-byte 0x hex.`);
  }

  const expiresAt =
    params.expiresAt ??
    Math.floor(Date.now() / 1000) + Math.max(1, Math.round(params.expiresInSeconds ?? 300));
  const amountFormatted = formatTusd8(amountRaw);

  const slaNoteAddress =
    params.slaNoteAddress !== undefined
      ? getAddress(params.slaNoteAddress)
      : chainId === AEVUM_CHAIN_ID
        ? AEVUM_QLEAR_DEPLOYMENT.QlearSLANote
        : undefined;
  const registry8004Address =
    params.registry8004Address !== undefined
      ? getAddress(params.registry8004Address)
      : chainId === AEVUM_CHAIN_ID
        ? AEVUM_QLEAR_DEPLOYMENT.QlearERC8004Registry
        : undefined;

  return {
    protocol: X402_SLA_PROTOCOL_VERSION,
    error: "Payment Required",
    quote: {
      protocol: X402_SLA_PROTOCOL_VERSION,
      amount: amountFormatted,
      amountFormatted,
      amountRaw: amountRaw.toString(10),
      token,
      chainId,
      payeeHandle,
      vendorWallet,
      minValidationScore,
      maxLatencyMs,
      schemaHash,
      requiredKeys: params.requiredKeys ? [...params.requiredKeys] : undefined,
      orderRef,
      expiresAt,
      slaNoteAddress,
      registry8004Address,
      endpoint: params.endpoint,
    },
  };
}

/**
 * Builds standard `HTTP 402` `X-Payment-*` and `WWW-Authenticate` response headers
 * directly from a `buildX402SlaQuote` payload or `X402SLAQuote`.
 */
export function buildX402SlaHeaders(
  input: X402SlaQuotePayload | X402SlaQuoteJson | X402SLAQuote,
): Record<string, string> {
  const quote = "quote" in input ? input.quote : input;
  const amountRawStr =
    typeof quote.amountRaw === "bigint" ? quote.amountRaw.toString(10) : String(quote.amountRaw);
  const amountFormatted = quote.amountFormatted ?? formatTusd8(BigInt(amountRawStr));

  const headers: Record<string, string> = {
    "WWW-Authenticate": `x402-sla version="1.0", domain="qlear", token="${quote.token}", amount="${amountFormatted}", handle="${quote.payeeHandle}"`,
    "X-Payment-Protocol": X402_SLA_PROTOCOL_VERSION,
    "X-Payment-Amount": amountFormatted,
    "X-Payment-Amount-Raw": amountRawStr,
    "X-Payment-Token": getAddress(quote.token),
    "X-Payment-Chain-Id": String(quote.chainId),
    "X-Payment-Payee-Handle": quote.payeeHandle,
    "X-Payment-Vendor-Wallet": getAddress(quote.vendorWallet),
    "X-Payment-Min-Score": String(quote.minValidationScore),
    "X-Payment-Max-Latency-Ms": String(quote.maxLatencyMs),
    "X-Payment-Schema-Hash": quote.schemaHash,
    "X-Payment-Order-Ref": quote.orderRef,
    "Cache-Control": "no-store",
  };

  if (quote.expiresAt !== undefined) {
    headers["X-Payment-Expires-At"] = String(quote.expiresAt);
  }
  if ("slaNoteAddress" in quote && quote.slaNoteAddress) {
    headers["X-Payment-SLA-Note"] = getAddress(quote.slaNoteAddress);
  }
  return headers;
}

export interface VerifyX402SlaNoteParams {
  client?: PublicClient;
  chainId?: number;
  slaNoteAddress?: Address;
  tusd8Address?: Address;
  /** Positive integer SLA Note ID (takes precedence over `noteHeader` and `headers`). */
  noteId?: bigint | number | string;
  /** Raw `X-Payment-Note` header string. */
  noteHeader?: string | null;
  /** Incoming HTTP request headers containing `X-Payment-Note`. */
  headers?: Headers | Record<string, string | undefined>;
  /** Expected ERC-8004 payee handle bound to this seller endpoint. */
  expectedPayeeHandle: string;
  /** Minimum locked `tUSD8` principal in 6-decimal base units (e.g. `50000n`). */
  minAmountRaw: bigint | number | string;
  /** Optional expected initial vendor wallet on the SLA Note. */
  expectedVendorWallet?: Address;
  /** Optional expected 32-byte schema hash on the SLA Note. */
  expectedSchemaHash?: Hex;
  /** Optional expected 32-byte order ID on the SLA Note. */
  expectedOrderRef?: Hex;
  /** Override current Unix timestamp (seconds) for deterministic deadline checks. */
  nowSeconds?: bigint | number;
}

export interface VerifyX402SlaNoteResult {
  verified: boolean;
  chainId: number;
  noteId?: bigint;
  status?: NoteStatusLabel;
  statusCode?: number;
  payeeHandle?: string;
  payeeHandleHash?: Hex;
  vault?: Address;
  amountRaw?: bigint;
  amountFormatted?: string;
  vaultBalanceRaw?: bigint;
  vaultBalanceFormatted?: string;
  deadline?: bigint;
  minValidationScore?: number;
  requestHash?: Hex;
  orderId?: Hex;
  error?: string;
}

/**
 * Verifies an incoming `X-Payment-Note` proof on-chain for an API seller before serving gated content.
 *
 * Enforces five strict invariants:
 *  1. `note.status === 1` (`Funded`, preventing replay of already settled or refunded notes).
 *  2. `keccak256(note.payeeHandle) === keccak256(expectedPayeeHandle)`.
 *  3. `note.amount >= minAmountRaw`.
 *  4. `note.deadline > nowSeconds`.
 *  5. `tUSD8.balanceOf(note.vault) >= minAmountRaw` (confirming real escrowed collateral).
 */
export async function verifyX402SlaNoteOnChain(
  params: VerifyX402SlaNoteParams,
): Promise<VerifyX402SlaNoteResult> {
  const chainId = params.chainId ?? params.client?.chain?.id ?? AEVUM_CHAIN_ID;
  const rawNoteInput =
    params.noteId ?? params.noteHeader ?? readCaseInsensitiveHeader(params.headers, "x-payment-note");
  const noteId = parsePaymentNoteId(rawNoteInput);

  if (!noteId) {
    return {
      verified: false,
      chainId,
      error: `Missing or malformed X-Payment-Note header "${String(rawNoteInput ?? "")}".`,
    };
  }

  let minAmountRaw: bigint;
  try {
    minAmountRaw = BigInt(params.minAmountRaw);
  } catch {
    return {
      verified: false,
      chainId,
      noteId,
      error: `Invalid minAmountRaw "${String(params.minAmountRaw)}".`,
    };
  }

  const expectedHandle = assertValidHandle(params.expectedPayeeHandle);
  const expectedPayeeHandleHash = keccak256(toBytes(expectedHandle));
  const nowSeconds =
    params.nowSeconds !== undefined
      ? BigInt(params.nowSeconds)
      : BigInt(Math.floor(Date.now() / 1000));

  const client = params.client ?? createQlearPublicClient(chainId);
  const slaNoteAddress = resolveDefaultSlaNoteAddress(chainId, params.slaNoteAddress);
  const tusd8Address = getAddress(params.tusd8Address ?? TUSD8_ADDRESS);

  try {
    const note = await client.readContract({
      address: slaNoteAddress,
      abi: QlearSLANoteAbi,
      functionName: "getNote",
      args: [noteId],
    });

    const statusCode = Number(note.status);
    const statusLabel = decodeNoteStatus(statusCode);
    const notePayeeNormalized = note.payeeHandle.trim().toLowerCase();
    const notePayeeHandleHash = keccak256(toBytes(notePayeeNormalized));

    if (statusCode !== 1) {
      return {
        verified: false,
        chainId,
        noteId,
        status: statusLabel,
        statusCode,
        payeeHandle: note.payeeHandle,
        payeeHandleHash: notePayeeHandleHash,
        vault: note.vault,
        amountRaw: note.amount,
        amountFormatted: formatTusd8(note.amount),
        deadline: note.deadline,
        minValidationScore: Number(note.minValidationScore),
        requestHash: note.requestHash,
        orderId: note.orderId,
        error: `SLA Note #${noteId} is not Funded (status=${statusLabel}).`,
      };
    }

    if (notePayeeHandleHash !== expectedPayeeHandleHash) {
      return {
        verified: false,
        chainId,
        noteId,
        status: statusLabel,
        statusCode,
        payeeHandle: note.payeeHandle,
        payeeHandleHash: notePayeeHandleHash,
        vault: note.vault,
        amountRaw: note.amount,
        amountFormatted: formatTusd8(note.amount),
        deadline: note.deadline,
        error: `SLA Note #${noteId} payeeHandle "${note.payeeHandle}" does not match "${expectedHandle}".`,
      };
    }

    if (note.amount < minAmountRaw) {
      return {
        verified: false,
        chainId,
        noteId,
        status: statusLabel,
        statusCode,
        payeeHandle: note.payeeHandle,
        payeeHandleHash: notePayeeHandleHash,
        vault: note.vault,
        amountRaw: note.amount,
        amountFormatted: formatTusd8(note.amount),
        deadline: note.deadline,
        error: `SLA Note #${noteId} amount (${note.amount}) is below required ${minAmountRaw}.`,
      };
    }

    if (note.deadline <= nowSeconds) {
      return {
        verified: false,
        chainId,
        noteId,
        status: statusLabel,
        statusCode,
        payeeHandle: note.payeeHandle,
        payeeHandleHash: notePayeeHandleHash,
        vault: note.vault,
        amountRaw: note.amount,
        amountFormatted: formatTusd8(note.amount),
        deadline: note.deadline,
        error: `SLA Note #${noteId} deadline (${note.deadline}) has expired (now=${nowSeconds}).`,
      };
    }

    if (
      params.expectedVendorWallet &&
      note.initialVendor.toLowerCase() !== getAddress(params.expectedVendorWallet).toLowerCase()
    ) {
      return {
        verified: false,
        chainId,
        noteId,
        status: statusLabel,
        statusCode,
        payeeHandle: note.payeeHandle,
        payeeHandleHash: notePayeeHandleHash,
        vault: note.vault,
        amountRaw: note.amount,
        amountFormatted: formatTusd8(note.amount),
        deadline: note.deadline,
        error: `SLA Note #${noteId} vendor ${note.initialVendor} does not match expected ${params.expectedVendorWallet}.`,
      };
    }

    if (
      params.expectedSchemaHash &&
      note.schemaHash.toLowerCase() !== params.expectedSchemaHash.toLowerCase()
    ) {
      return {
        verified: false,
        chainId,
        noteId,
        status: statusLabel,
        statusCode,
        payeeHandle: note.payeeHandle,
        payeeHandleHash: notePayeeHandleHash,
        vault: note.vault,
        amountRaw: note.amount,
        amountFormatted: formatTusd8(note.amount),
        deadline: note.deadline,
        error: `SLA Note #${noteId} schemaHash ${note.schemaHash} does not match expected ${params.expectedSchemaHash}.`,
      };
    }

    if (
      params.expectedOrderRef &&
      note.orderId.toLowerCase() !== params.expectedOrderRef.toLowerCase()
    ) {
      return {
        verified: false,
        chainId,
        noteId,
        status: statusLabel,
        statusCode,
        payeeHandle: note.payeeHandle,
        payeeHandleHash: notePayeeHandleHash,
        vault: note.vault,
        amountRaw: note.amount,
        amountFormatted: formatTusd8(note.amount),
        deadline: note.deadline,
        error: `SLA Note #${noteId} orderId ${note.orderId} does not match expected ${params.expectedOrderRef}.`,
      };
    }

    const vaultBalanceRaw = await client.readContract({
      address: tusd8Address,
      abi: erc20Abi,
      functionName: "balanceOf",
      args: [note.vault],
    });

    if (vaultBalanceRaw < minAmountRaw) {
      return {
        verified: false,
        chainId,
        noteId,
        status: statusLabel,
        statusCode,
        payeeHandle: note.payeeHandle,
        payeeHandleHash: notePayeeHandleHash,
        vault: note.vault,
        amountRaw: note.amount,
        amountFormatted: formatTusd8(note.amount),
        vaultBalanceRaw,
        vaultBalanceFormatted: formatTusd8(vaultBalanceRaw),
        deadline: note.deadline,
        error: `ERC-6551 vault ${note.vault} holds ${vaultBalanceRaw} (< required ${minAmountRaw}).`,
      };
    }

    return {
      verified: true,
      chainId,
      noteId,
      status: statusLabel,
      statusCode,
      payeeHandle: note.payeeHandle,
      payeeHandleHash: notePayeeHandleHash,
      vault: note.vault,
      amountRaw: note.amount,
      amountFormatted: formatTusd8(note.amount),
      vaultBalanceRaw,
      vaultBalanceFormatted: formatTusd8(vaultBalanceRaw),
      deadline: note.deadline,
      minValidationScore: Number(note.minValidationScore),
      requestHash: note.requestHash,
      orderId: note.orderId,
    };
  } catch (err) {
    return {
      verified: false,
      chainId,
      noteId,
      error: `Failed to verify SLA Note #${noteId} on Chain ${chainId}: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

export interface QuoteReceivableFactorTermsParams {
  client?: PublicClient;
  chainId?: number;
  slaNoteAddress?: Address;
  registry8004Address?: Address;
  tusd8Address?: Address;
  noteId: bigint | number | string;
  nowSeconds?: bigint | number;
  /** Annualized carry rate in bps used for time-to-deadline discount pricing (default 1200 = 12% APR). */
  targetAnnualizedAprBps?: number;
}

export interface ReceivableFactorQuote {
  eligible: boolean;
  ineligibleReason?: string;
  chainId: number;
  noteId: bigint;
  seller: Address;
  payeeHandle: string;
  vendorAgentId: bigint;
  payeeVerified: boolean;
  officialIdentityLinked: boolean;
  status: NoteStatusLabel;
  vault: Address;
  vaultBalanceRaw: bigint;
  vaultBalanceFormatted: string;
  faceValueRaw: bigint;
  faceValueFormatted: string;
  purchasePriceRaw: bigint;
  purchasePriceFormatted: string;
  discountBps: number;
  clearingFeeBps: number;
  clearingFeeRaw: bigint;
  clearingFeeFormatted: string;
  expectedSettlementPayoutRaw: bigint;
  expectedSettlementPayoutFormatted: string;
  netFactorProfitRaw: bigint;
  netFactorProfitFormatted: string;
  reputationScore: number;
  completedSLAs?: number;
  breachedSLAs?: number;
  riskTier: FactorRiskTier;
  deadline: bigint;
  secondsToDeadline: bigint;
  minValidationScore: number;
  factorAuthNonce: Hex;
}

function classifyFactorRisk(reputationScore: number): {
  riskTier: FactorRiskTier;
  baseSpreadBps: number;
} {
  if (reputationScore >= 90) {
    return {
      riskTier: "TIER_A_PRIME",
      baseSpreadBps: reputationScore >= 95 ? 50 : 75,
    };
  }
  if (reputationScore >= 75) {
    return {
      riskTier: "TIER_B_STANDARD",
      baseSpreadBps: reputationScore >= 80 ? 125 : 175,
    };
  }
  if (reputationScore >= 50) {
    return {
      riskTier: "TIER_C_ELEVATED",
      baseSpreadBps: reputationScore >= 65 ? 250 : 325,
    };
  }
  return {
    riskTier: "UNRATED_DECLINED",
    baseSpreadBps: 500,
  };
}

/**
 * Computes deterministic actuarial receivable factoring terms for a funded `ERC-6551` SLA Note
 * using on-chain `QlearSLANote` state, locked `tUSD8` collateral, `ERC-8004` supplier reputation,
 * time remaining until SLA deadline, and `QlearSLANote.factorAuthorizationNonce`.
 */
export async function quoteReceivableFactorTerms(
  params: QuoteReceivableFactorTermsParams,
): Promise<ReceivableFactorQuote> {
  const chainId = params.chainId ?? params.client?.chain?.id ?? AEVUM_CHAIN_ID;
  const noteId = parsePaymentNoteId(params.noteId);
  if (!noteId) {
    throw new Error(`Invalid noteId "${String(params.noteId)}": expected positive integer.`);
  }

  const client = params.client ?? createQlearPublicClient(chainId);
  const slaNoteAddress = resolveDefaultSlaNoteAddress(chainId, params.slaNoteAddress);
  const registry8004Address = resolveDefaultRegistryAddress(chainId, params.registry8004Address);
  const tusd8Address = getAddress(params.tusd8Address ?? TUSD8_ADDRESS);
  const nowSeconds =
    params.nowSeconds !== undefined
      ? BigInt(params.nowSeconds)
      : BigInt(Math.floor(Date.now() / 1000));
  const aprBps = Math.max(0, Math.round(params.targetAnnualizedAprBps ?? 1200));

  const [note, clearingFeeBpsRaw, ownerAddr] = await Promise.all([
    client.readContract({
      address: slaNoteAddress,
      abi: QlearSLANoteAbi,
      functionName: "getNote",
      args: [noteId],
    }),
    client.readContract({
      address: slaNoteAddress,
      abi: QlearSLANoteAbi,
      functionName: "clearingFeeBps",
    }),
    client
      .readContract({
        address: slaNoteAddress,
        abi: QlearSLANoteAbi,
        functionName: "ownerOf",
        args: [noteId],
      })
      .catch(() => zeroAddress),
  ]);

  const seller = ownerAddr !== zeroAddress ? getAddress(ownerAddr) : getAddress(note.initialVendor);

  const [vaultBalanceRaw, verifyRes, agentRecord] = await Promise.all([
    client.readContract({
      address: tusd8Address,
      abi: erc20Abi,
      functionName: "balanceOf",
      args: [note.vault],
    }),
    client.readContract({
      address: registry8004Address,
      abi: QlearERC8004RegistryAbi,
      functionName: "verifyPayee",
      args: [note.payeeHandle, note.initialVendor],
    }),
    client
      .readContract({
        address: registry8004Address,
        abi: QlearERC8004RegistryAbi,
        functionName: "getAgent",
        args: [note.vendorAgentId > 0n ? note.vendorAgentId : 1n],
      })
      .catch(() => null),
  ]);

  const [payeeVerified, verifiedAgentId, repScoreRaw, officialIdentityLinked] = verifyRes;
  const stats = agentRecord ? agentRecord[1] : undefined;
  const reputationScore = stats ? Number(stats.score) : Number(repScoreRaw);
  const statusCode = Number(note.status);
  const status = decodeNoteStatus(statusCode);
  const clearingFeeBps = Number(clearingFeeBpsRaw);

  const secondsToDeadline = note.deadline > nowSeconds ? note.deadline - nowSeconds : 0n;
  const daysToDeadline = Math.min(90, Number((secondsToDeadline + 86399n) / 86400n));
  const { riskTier, baseSpreadBps } = classifyFactorRisk(reputationScore);
  const timeCarryBps = Math.min(300, Math.round((daysToDeadline * aprBps) / 365));
  const thresholdPremiumBps = Number(note.minValidationScore) > 90 ? 25 : 0;

  let discountBps = Math.min(1500, baseSpreadBps + timeCarryBps + thresholdPremiumBps);
  if (discountBps <= clearingFeeBps) {
    discountBps = Math.min(1500, clearingFeeBps + 25);
  }

  const faceValueRaw = note.amount;
  let discountAmountRaw = (faceValueRaw * BigInt(discountBps)) / 10_000n;
  if (discountAmountRaw === 0n && faceValueRaw > 1n) {
    discountAmountRaw = 1n;
  }
  const purchasePriceRaw =
    faceValueRaw > discountAmountRaw ? faceValueRaw - discountAmountRaw : 0n;

  const clearingFeeRaw = (faceValueRaw * BigInt(clearingFeeBps)) / 10_000n;
  const expectedSettlementPayoutRaw =
    faceValueRaw > clearingFeeRaw ? faceValueRaw - clearingFeeRaw : 0n;
  const netFactorProfitRaw = expectedSettlementPayoutRaw - purchasePriceRaw;

  let ineligibleReason: string | undefined;
  if (statusCode !== 1) {
    ineligibleReason = `SLA Note #${noteId} status is ${status} (must be Funded).`;
  } else if (note.factored) {
    ineligibleReason = `SLA Note #${noteId} is already factored to ${note.factoredTo}.`;
  } else if (faceValueRaw <= 0n) {
    ineligibleReason = `SLA Note #${noteId} has zero principal.`;
  } else if (vaultBalanceRaw < faceValueRaw) {
    ineligibleReason = `ERC-6551 vault ${note.vault} holds ${formatTusd8(vaultBalanceRaw)} tUSD8 (< face value ${formatTusd8(faceValueRaw)}).`;
  } else if (note.deadline <= nowSeconds) {
    ineligibleReason = `SLA Note #${noteId} deadline (${note.deadline}) has expired.`;
  } else if (!payeeVerified) {
    ineligibleReason = `ERC-8004 Confirmation of Payee failed for "${note.payeeHandle}".`;
  } else if (reputationScore < 50) {
    ineligibleReason = `Supplier ERC-8004 reputation (${reputationScore}/100) is below the 50/100 underwriting floor.`;
  }

  const eligible = ineligibleReason === undefined;

  const factorAuthNonce = await client
    .readContract({
      address: slaNoteAddress,
      abi: QlearSLANoteAbi,
      functionName: "factorAuthorizationNonce",
      args: [noteId, seller, purchasePriceRaw],
    })
    .catch(() =>
      deriveFactorAuthorizationNonce({
        chainId,
        slaNote: slaNoteAddress,
        noteId,
        seller,
        purchasePrice: purchasePriceRaw,
      }),
    );

  return {
    eligible,
    ineligibleReason,
    chainId,
    noteId,
    seller,
    payeeHandle: note.payeeHandle,
    vendorAgentId: note.vendorAgentId > 0n ? note.vendorAgentId : verifiedAgentId,
    payeeVerified,
    officialIdentityLinked,
    status,
    vault: note.vault,
    vaultBalanceRaw,
    vaultBalanceFormatted: formatTusd8(vaultBalanceRaw),
    faceValueRaw,
    faceValueFormatted: formatTusd8(faceValueRaw),
    purchasePriceRaw,
    purchasePriceFormatted: formatTusd8(purchasePriceRaw),
    discountBps,
    clearingFeeBps,
    clearingFeeRaw,
    clearingFeeFormatted: formatTusd8(clearingFeeRaw),
    expectedSettlementPayoutRaw,
    expectedSettlementPayoutFormatted: formatTusd8(expectedSettlementPayoutRaw),
    netFactorProfitRaw,
    netFactorProfitFormatted: formatTusd8(netFactorProfitRaw),
    reputationScore,
    completedSLAs: stats ? Number(stats.completedSLAs) : undefined,
    breachedSLAs: stats ? Number(stats.breachedSLAs) : undefined,
    riskTier,
    deadline: note.deadline,
    secondsToDeadline,
    minValidationScore: Number(note.minValidationScore),
    factorAuthNonce,
  };
}
