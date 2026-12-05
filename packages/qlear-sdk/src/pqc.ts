import { sha256 } from "@noble/hashes/sha2.js";
import { shake256 } from "@noble/hashes/sha3.js";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { generateMnemonic, mnemonicToSeedSync, validateMnemonic } from "@scure/bip39";
import { wordlist as englishWordlist } from "@scure/bip39/wordlists/english.js";
import {
  bytesToHex,
  concatHex,
  encodeAbiParameters,
  getAddress,
  hashTypedData,
  hexToBytes,
  isHex,
  keccak256,
  parseAbi,
  parseAbiParameters,
  zeroAddress,
  type Address,
  type Hex,
  type PublicClient,
} from "viem";
import { AEVUM_OFFICIAL_ADDRESSES } from "./chain.js";

/** NIST FIPS 204 ML-DSA-65 (Security Category 3 / 192-bit security level) parameter sizes. */
export const ML_DSA_65_ALGORITHM = "ML-DSA-65" as const;
export const ML_DSA_65_PUBLIC_KEY_BYTES = 1952 as const;
export const ML_DSA_65_SECRET_KEY_BYTES = 4032 as const;
export const ML_DSA_65_SIGNATURE_BYTES = 3309 as const;
export const ML_DSA_65_SEED_BYTES = 32 as const;

/** Domain prefix matching QDay's Go qday-pqc-sdk v2 BIP-39 -> SHAKE256 seed derivation. */
export const QDAY_PQC_MNEMONIC_DOMAIN = "qday-pqc-sdk/v2/" as const;

/** Live eth-act/ml-dsa-fv v3 selectorless verifier contract on QDay Aevum Chain 44005. */
export const AEVUM_MLDSA65_VERIFIER_ADDRESS: Address = AEVUM_OFFICIAL_ADDRESSES.mldsa65Verifier;

export interface MLDSA65Keypair {
  publicKey: Uint8Array;
  secretKey: Uint8Array;
  publicKeyHex: Hex;
  publicKeyHash: Hex;
  publicKeySha256Hex: Hex;
  seedHex: Hex;
}

export type ByteInput = Uint8Array | Hex;

export function toBytesInput(value: ByteInput): Uint8Array {
  if (value instanceof Uint8Array) {
    return value;
  }
  if (typeof value === "string" && isHex(value)) {
    return hexToBytes(value);
  }
  throw new Error("Expected Uint8Array or 0x-prefixed hex string.");
}

/**
 * Generates an 18-word (192-bit) or 24-word (256-bit) BIP-39 English mnemonic meeting
 * NIST Category 3 (>= 192-bit) entropy requirements for ML-DSA-65.
 */
export function generateMLDSA65Mnemonic(words: 18 | 24 = 24): string {
  const strength = words === 18 ? 192 : words === 24 ? 256 : 0;
  if (strength === 0) {
    throw new Error(`ML-DSA-65 requires an 18- or 24-word BIP-39 mnemonic (>=192 bits), got ${String(words)}.`);
  }
  return generateMnemonic(englishWordlist, strength);
}

export function validateBip39Mnemonic(mnemonic: string): boolean {
  return validateMnemonic(mnemonic.trim(), englishWordlist);
}

/**
 * Derives the 32-byte FIPS 204 keygen seed (xi) from an 18- or 24-word BIP-39 mnemonic
 * using QDay's `qday-pqc-sdk/v2/` SHAKE256 domain separation so keys derived in TypeScript
 * match QDay's Go PQC SDK byte-for-byte.
 */
export function deriveMLDSA65SeedFromMnemonic(mnemonic: string, passphrase: string = ""): Uint8Array {
  const normalized = mnemonic.trim().replace(/\s+/g, " ");
  if (!validateMnemonic(normalized, englishWordlist)) {
    throw new Error("Invalid BIP-39 English mnemonic phrase.");
  }
  const wordCount = normalized.split(" ").length;
  if (wordCount < 18) {
    throw new Error(
      `Insufficient mnemonic entropy for ML-DSA-65: got ${wordCount} words, need at least 18 words (192 bits).`,
    );
  }

  const bip39Seed = mnemonicToSeedSync(normalized, passphrase);
  const prefix = new TextEncoder().encode(`${QDAY_PQC_MNEMONIC_DOMAIN}${ML_DSA_65_ALGORITHM}`);
  const xofInput = new Uint8Array(prefix.length + 1 + bip39Seed.length);
  xofInput.set(prefix, 0);
  xofInput[prefix.length] = 0;
  xofInput.set(bip39Seed, prefix.length + 1);

  return shake256(xofInput, { dkLen: ML_DSA_65_SEED_BYTES });
}

/**
 * Canonical `keccak256` commitment of a 1,952-byte ML-DSA-65 public key stored as
 * `pqcPublicKeyHash` inside `QlearHybridTreasury.sol`.
 */
export function hashMLDSA65PublicKey(publicKey: ByteInput): Hex {
  const pkBytes = toBytesInput(publicKey);
  if (pkBytes.length !== ML_DSA_65_PUBLIC_KEY_BYTES) {
    throw new Error(
      `Invalid ML-DSA-65 public key length: expected ${ML_DSA_65_PUBLIC_KEY_BYTES} bytes, got ${pkBytes.length}.`,
    );
  }
  return keccak256(pkBytes);
}

/**
 * Deterministically generates a NIST FIPS 204 ML-DSA-65 keypair (1,952-byte public key,
 * 4,032-byte secret key) from a 32-byte seed.
 */
export function generateMLDSA65FromSeed(seed32: ByteInput): MLDSA65Keypair {
  const seed = toBytesInput(seed32);
  if (seed.length !== ML_DSA_65_SEED_BYTES) {
    throw new Error(`ML-DSA-65 seed must be ${ML_DSA_65_SEED_BYTES} bytes, got ${seed.length}.`);
  }
  const { publicKey, secretKey } = ml_dsa65.keygen(seed);
  if (publicKey.length !== ML_DSA_65_PUBLIC_KEY_BYTES || secretKey.length !== ML_DSA_65_SECRET_KEY_BYTES) {
    throw new Error("Unexpected ML-DSA-65 key lengths returned by keygen.");
  }
  return {
    publicKey,
    secretKey,
    publicKeyHex: bytesToHex(publicKey),
    publicKeyHash: keccak256(publicKey),
    publicKeySha256Hex: bytesToHex(sha256(publicKey)),
    seedHex: bytesToHex(seed),
  };
}

/**
 * Deterministically generates an ML-DSA-65 keypair from an 18- or 24-word BIP-39 mnemonic.
 */
export function generateMLDSA65FromMnemonic(mnemonic: string, passphrase: string = ""): MLDSA65Keypair {
  const seed = deriveMLDSA65SeedFromMnemonic(mnemonic, passphrase);
  return generateMLDSA65FromSeed(seed);
}

/**
 * Generates a random ML-DSA-65 keypair using Web Crypto CSPRNG (works in Node 22+ and browsers).
 */
export function generateMLDSA65Keypair(): MLDSA65Keypair {
  const seed = new Uint8Array(ML_DSA_65_SEED_BYTES);
  globalThis.crypto.getRandomValues(seed);
  return generateMLDSA65FromSeed(seed);
}

export interface MLDSA65SignOptions {
  context?: Uint8Array;
  deterministic?: boolean;
}

/**
 * Produces a 3,309-byte detached NIST FIPS 204 ML-DSA-65 signature over `message`.
 * Defaults to hedged/randomized FIPS 204 signing unless `deterministic: true` is passed.
 */
export function signMLDSA65(
  message: ByteInput,
  secretKey: ByteInput,
  options: MLDSA65SignOptions = {},
): Uint8Array {
  const msgBytes = toBytesInput(message);
  const skBytes = toBytesInput(secretKey);
  if (skBytes.length !== ML_DSA_65_SECRET_KEY_BYTES) {
    throw new Error(
      `Invalid ML-DSA-65 secret key length: expected ${ML_DSA_65_SECRET_KEY_BYTES} bytes, got ${skBytes.length}.`,
    );
  }
  const extraEntropy = options.deterministic ? false : undefined;
  const sig = ml_dsa65.sign(msgBytes, skBytes, {
    context: options.context,
    extraEntropy,
  });
  if (sig.length !== ML_DSA_65_SIGNATURE_BYTES) {
    throw new Error(`Unexpected ML-DSA-65 signature length: ${sig.length}.`);
  }
  return sig;
}

export function signMLDSA65Hex(
  message: ByteInput,
  secretKey: ByteInput,
  options: MLDSA65SignOptions = {},
): Hex {
  return bytesToHex(signMLDSA65(message, secretKey, options));
}

/**
 * Verifies a 3,309-byte NIST FIPS 204 ML-DSA-65 detached signature against a 1,952-byte public key.
 * Returns `false` rather than throwing when key or signature lengths are malformed or tampered.
 */
export function verifyMLDSA65(
  publicKey: ByteInput,
  message: ByteInput,
  signature: ByteInput,
  context?: Uint8Array,
): boolean {
  try {
    const pkBytes = toBytesInput(publicKey);
    const msgBytes = toBytesInput(message);
    const sigBytes = toBytesInput(signature);
    if (pkBytes.length !== ML_DSA_65_PUBLIC_KEY_BYTES || sigBytes.length !== ML_DSA_65_SIGNATURE_BYTES) {
      return false;
    }
    return ml_dsa65.verify(sigBytes, msgBytes, pkBytes, context ? { context } : undefined);
  } catch {
    return false;
  }
}

/**
 * Packs selectorless raw calldata `abi.encodePacked(publicKey, signature, message)` for
 * QDay Aevum's live `eth-act/ml-dsa-fv` v3 verifier at `0x3066c6fff86d50FcEC743A6CD9f363e710919919`.
 */
export function encodeEthActMLDSA65Calldata(
  publicKey: ByteInput,
  signature: ByteInput,
  message: ByteInput,
): Hex {
  const pk = toBytesInput(publicKey);
  const sig = toBytesInput(signature);
  const msg = toBytesInput(message);
  if (pk.length !== ML_DSA_65_PUBLIC_KEY_BYTES) {
    throw new Error(`Expected ${ML_DSA_65_PUBLIC_KEY_BYTES}-byte publicKey, got ${pk.length}.`);
  }
  if (sig.length !== ML_DSA_65_SIGNATURE_BYTES) {
    throw new Error(`Expected ${ML_DSA_65_SIGNATURE_BYTES}-byte signature, got ${sig.length}.`);
  }
  return concatHex([bytesToHex(pk), bytesToHex(sig), bytesToHex(msg)]);
}

export const ipqcVerifierAbi = parseAbi([
  "function verify(bytes publicKey, bytes message, bytes signature) view returns (bool valid)",
]);

export interface OnChainMLDSA65VerifyResult {
  valid: boolean;
  verifierAddress: Address;
  mode: "eth-act-raw" | "ipqc-interface";
}

/**
 * Verifies an ML-DSA-65 signature on-chain via `eth_call`, supporting both the raw selectorless
 * `eth-act/ml-dsa-fv` v3 contract on Chain 44005 (`0x3066c6...9919`) and `IPQCVerifier` adapters.
 */
export async function verifyMLDSA65OnChain(
  client: PublicClient,
  params: {
    publicKey: ByteInput;
    message: ByteInput;
    signature: ByteInput;
    verifierAddress?: Address;
    mode?: "auto" | "eth-act-raw" | "ipqc-interface";
  },
): Promise<OnChainMLDSA65VerifyResult> {
  const verifierAddress = getAddress(params.verifierAddress ?? AEVUM_MLDSA65_VERIFIER_ADDRESS);
  const pkBytes = toBytesInput(params.publicKey);
  const msgBytes = toBytesInput(params.message);
  const sigBytes = toBytesInput(params.signature);

  if (pkBytes.length !== ML_DSA_65_PUBLIC_KEY_BYTES || sigBytes.length !== ML_DSA_65_SIGNATURE_BYTES) {
    return {
      valid: false,
      verifierAddress,
      mode: params.mode === "ipqc-interface" ? "ipqc-interface" : "eth-act-raw",
    };
  }

  const resolvedMode =
    params.mode && params.mode !== "auto"
      ? params.mode
      : verifierAddress.toLowerCase() === AEVUM_MLDSA65_VERIFIER_ADDRESS.toLowerCase()
        ? "eth-act-raw"
        : "ipqc-interface";

  if (resolvedMode === "eth-act-raw") {
    const data = encodeEthActMLDSA65Calldata(pkBytes, sigBytes, msgBytes);
    const { data: returnData } = await client.call({
      to: verifierAddress,
      data,
    });
    const valid = Boolean(returnData && returnData.length === 66 && BigInt(returnData) === 1n);
    return { valid, verifierAddress, mode: "eth-act-raw" };
  }

  const valid = await client.readContract({
    address: verifierAddress,
    abi: ipqcVerifierAbi,
    functionName: "verify",
    args: [bytesToHex(pkBytes), bytesToHex(msgBytes), bytesToHex(sigBytes)],
  });
  return { valid, verifierAddress, mode: "ipqc-interface" };
}

/** EIP-712 domain for `QlearHybridTreasury.sol`. */
export function qlearTreasuryDomain(chainId: number | bigint, treasury: Address) {
  return {
    name: "QlearHybridTreasury",
    version: "1",
    chainId: Number(chainId),
    verifyingContract: getAddress(treasury),
  } as const;
}

export const quantumSealTypes = {
  QuantumSeal: [
    { name: "action", type: "bytes32" },
    { name: "paramsHash", type: "bytes32" },
    { name: "pqcNonce", type: "uint256" },
    { name: "deadline", type: "uint256" },
  ],
} as const;

export const QUANTUM_GOVERNANCE_ACTIONS = {
  UNFREEZE: keccak256(new TextEncoder().encode("UNFREEZE_TREASURY")),
  ROTATE_OWNER: keccak256(new TextEncoder().encode("ROTATE_OWNER_AND_BRAKE")),
  SWEEP_TREASURY: keccak256(new TextEncoder().encode("SWEEP_TREASURY")),
  UPDATE_CEILING: keccak256(new TextEncoder().encode("UPDATE_TREASURY_CEILING")),
  RESET_STRIKES: keccak256(new TextEncoder().encode("RESET_AGENT_STRIKES")),
  UPDATE_VERIFIER: keccak256(new TextEncoder().encode("UPDATE_PQC_VERIFIER")),
} as const;

export type QuantumGovernanceAction =
  | {
      kind: "UNFREEZE";
      chainId: number | bigint;
      treasury: Address;
      pqcNonce: bigint;
      deadline: bigint;
    }
  | {
      kind: "ROTATE_OWNER";
      chainId: number | bigint;
      treasury: Address;
      pqcNonce: bigint;
      deadline: bigint;
      newOwner: Address;
      newBrakeKey?: Address;
    }
  | {
      kind: "SWEEP_TREASURY";
      chainId: number | bigint;
      treasury: Address;
      pqcNonce: bigint;
      deadline: bigint;
      to: Address;
      amount: bigint;
    }
  | {
      kind: "UPDATE_CEILING";
      chainId: number | bigint;
      treasury: Address;
      pqcNonce: bigint;
      deadline: bigint;
      newCeiling: bigint;
    }
  | {
      kind: "RESET_STRIKES";
      chainId: number | bigint;
      treasury: Address;
      pqcNonce: bigint;
      deadline: bigint;
      agent: Address;
    }
  | {
      kind: "UPDATE_VERIFIER";
      chainId: number | bigint;
      treasury: Address;
      pqcNonce: bigint;
      deadline: bigint;
      newVerifier: Address;
      newPqcPublicKeyHash: Hex;
    };

/**
 * Builds the EIP-712 `QuantumSeal` typed-data payload matching `QlearHybridTreasury.governanceDigest`
 * byte-for-byte. Both the ECDSA owner (`signTypedData`) and the ML-DSA-65 root key
 * (`signMLDSA65(digest, secretKey)`) sign the resulting 32-byte digest.
 */
export function buildQuantumSealTypedData(action: QuantumGovernanceAction) {
  const treasury = getAddress(action.treasury);
  let actionHash: Hex;
  let paramsHash: Hex;

  switch (action.kind) {
    case "UNFREEZE":
      actionHash = QUANTUM_GOVERNANCE_ACTIONS.UNFREEZE;
      paramsHash = keccak256(encodeAbiParameters(parseAbiParameters("address, bool"), [treasury, true]));
      break;
    case "ROTATE_OWNER": {
      actionHash = QUANTUM_GOVERNANCE_ACTIONS.ROTATE_OWNER;
      const newOwner = getAddress(action.newOwner);
      const effectiveBrake =
        !action.newBrakeKey || action.newBrakeKey.toLowerCase() === zeroAddress
          ? newOwner
          : getAddress(action.newBrakeKey);
      paramsHash = keccak256(
        encodeAbiParameters(parseAbiParameters("address, address"), [newOwner, effectiveBrake]),
      );
      break;
    }
    case "SWEEP_TREASURY":
      actionHash = QUANTUM_GOVERNANCE_ACTIONS.SWEEP_TREASURY;
      paramsHash = keccak256(
        encodeAbiParameters(parseAbiParameters("address, uint256"), [getAddress(action.to), action.amount]),
      );
      break;
    case "UPDATE_CEILING":
      actionHash = QUANTUM_GOVERNANCE_ACTIONS.UPDATE_CEILING;
      paramsHash = keccak256(encodeAbiParameters(parseAbiParameters("uint256"), [action.newCeiling]));
      break;
    case "RESET_STRIKES":
      actionHash = QUANTUM_GOVERNANCE_ACTIONS.RESET_STRIKES;
      paramsHash = keccak256(encodeAbiParameters(parseAbiParameters("address"), [getAddress(action.agent)]));
      break;
    case "UPDATE_VERIFIER":
      actionHash = QUANTUM_GOVERNANCE_ACTIONS.UPDATE_VERIFIER;
      paramsHash = keccak256(
        encodeAbiParameters(parseAbiParameters("address, bytes32"), [
          getAddress(action.newVerifier),
          action.newPqcPublicKeyHash,
        ]),
      );
      break;
  }

  return {
    domain: qlearTreasuryDomain(action.chainId, treasury),
    types: quantumSealTypes,
    primaryType: "QuantumSeal" as const,
    message: {
      action: actionHash,
      paramsHash,
      pqcNonce: action.pqcNonce,
      deadline: action.deadline,
    },
  };
}

/**
 * Computes the canonical 32-byte EIP-712 `QuantumSeal` governance digest matching
 * `QlearHybridTreasury.computeUnfreezeDigest` / `computeRotateOwnerDigest` / `computeSweepDigest` /
 * `computeUpdateCeilingDigest` / `computeResetStrikesDigest` / `computeUpdateVerifierDigest`.
 */
export function buildQuantumGovernanceDigest(action: QuantumGovernanceAction): Hex {
  return hashTypedData(buildQuantumSealTypedData(action));
}

/**
 * Signs a `QlearHybridTreasury` root governance action with an ML-DSA-65 secret key, returning
 * `{ digest, pqcSignatureHex, typedData }` ready for `unfreezeWithQuantumSeal`,
 * `rotateOwnerWithQuantumSeal`, `sweepTreasuryWithQuantumSeal`, etc.
 */
export function signQuantumGovernanceAction(
  action: QuantumGovernanceAction,
  secretKey: ByteInput,
  options: MLDSA65SignOptions = {},
): {
  digest: Hex;
  pqcSignature: Uint8Array;
  pqcSignatureHex: Hex;
  typedData: ReturnType<typeof buildQuantumSealTypedData>;
} {
  const typedData = buildQuantumSealTypedData(action);
  const digest = hashTypedData(typedData);
  const pqcSignature = signMLDSA65(digest, secretKey, options);
  return {
    digest,
    pqcSignature,
    pqcSignatureHex: bytesToHex(pqcSignature),
    typedData,
  };
}

/**
 * Produces deterministic 3,309-byte CrystalDilithiumAdapter test signatures for fast local
 * unit tests that substitute `CrystalDilithiumAdapter.sol` for the 3.7M-gas EVM lattice verifier.
 */
export function signDeterministicTestAdapter(publicKey: ByteInput, message: ByteInput): Uint8Array {
  const pk = toBytesInput(publicKey);
  const msg = toBytesInput(message);
  if (pk.length !== ML_DSA_65_PUBLIC_KEY_BYTES) {
    throw new Error(`Expected ${ML_DSA_65_PUBLIC_KEY_BYTES}-byte publicKey, got ${pk.length}.`);
  }
  const domainTag = keccak256(new TextEncoder().encode("QLEAR_CRYSTAL_DILITHIUM_DET_V1"));
  const pkHash = keccak256(pk);
  const headerHex = keccak256(concatHex([domainTag, pkHash, bytesToHex(msg)]));
  const tailHex = keccak256(concatHex([headerHex, bytesToHex(pk.slice(0, 32)), bytesToHex(msg)]));
  const midHex = keccak256(concatHex([headerHex, tailHex]));

  const sig = new Uint8Array(ML_DSA_65_SIGNATURE_BYTES);
  sig.set(hexToBytes(headerHex), 0);
  sig.set(hexToBytes(midHex), 1632);
  sig.set(hexToBytes(tailHex), ML_DSA_65_SIGNATURE_BYTES - 32);
  return sig;
}
