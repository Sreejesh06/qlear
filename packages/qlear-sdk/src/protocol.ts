import {
  decodeEventLog,
  encodeFunctionData,
  getAddress,
  hashTypedData,
  keccak256,
  zeroAddress,
  type Address,
  type Hash,
  type Hex,
  type PublicClient,
  type WalletClient,
} from "viem";
import {
  QlearERC8004RegistryAbi,
  QlearHybridTreasuryAbi,
  QlearSLANoteAbi,
  QlearTreasuryFactoryAbi,
} from "./abis.js";
import { sendLegacyTransaction } from "./chain.js";
import { qlearTreasuryDomain } from "./pqc.js";
import { erc20Abi, formatTusd8, TUSD8_ADDRESS } from "./tusd8.js";

export const POLICY_VIOLATION_LABELS = [
  "None",
  "TreasuryFrozen",
  "MandateInactive",
  "AgentLockedOut",
  "MandateExpired",
  "ZeroAmount",
  "DuplicateOrder",
  "PayeeNotVerified",
  "VendorScoreTooLow",
  "OverPerTxCap",
  "OverDailyCap",
  "OverTreasuryCeiling",
  "InsufficientBalance",
] as const;

export type PolicyViolationLabel = (typeof POLICY_VIOLATION_LABELS)[number];

export function decodePolicyViolation(code: number | bigint): PolicyViolationLabel {
  const idx = Number(code);
  return POLICY_VIOLATION_LABELS[idx] ?? "InsufficientBalance";
}

export const NOTE_STATUS_LABELS = ["None", "Funded", "Settled", "ChargebackRefunded"] as const;
export type NoteStatusLabel = (typeof NOTE_STATUS_LABELS)[number];

export function decodeNoteStatus(code: number | bigint): NoteStatusLabel {
  const idx = Number(code);
  return NOTE_STATUS_LABELS[idx] ?? "None";
}

export interface QlearProtocolAddresses {
  treasury: Address;
  slaNote: Address;
  registry8004: Address;
  erc6551Registry?: Address;
  noteAccountImpl?: Address;
  pqcVerifier?: Address;
  treasuryFactory?: Address;
  tusd8?: Address;
}

export interface SLAOrderParams {
  orderId: Hex;
  payeeHandle: string;
  vendorWallet: Address;
  amount: bigint;
  minValidationScore: number;
  slaDeadline: bigint;
  schemaHash: Hex;
  validator: Address;
  orderURI: string;
}

export const slaOrderTypes = {
  SLAOrder: [
    { name: "agent", type: "address" },
    { name: "orderId", type: "bytes32" },
    { name: "payeeHandleHash", type: "bytes32" },
    { name: "vendorWallet", type: "address" },
    { name: "amount", type: "uint256" },
    { name: "minValidationScore", type: "uint8" },
    { name: "slaDeadline", type: "uint64" },
    { name: "schemaHash", type: "bytes32" },
    { name: "validator", type: "address" },
    { name: "orderURIHash", type: "bytes32" },
    { name: "epoch", type: "uint64" },
    { name: "nonce", type: "uint256" },
    { name: "sigDeadline", type: "uint256" },
  ],
} as const;

/**
 * Builds EIP-712 typed data matching `QlearHybridTreasury.computeAgentOrderDigest` byte-for-byte
 * so an EOA or ERC-1271 Smart Account agent can authorize gasless relayed SLA orders.
 */
export function buildAgentOrderTypedData(params: {
  chainId: number | bigint;
  treasury: Address;
  agent: Address;
  order: SLAOrderParams;
  epoch: bigint;
  nonce: bigint;
  sigDeadline: bigint;
}) {
  return {
    domain: qlearTreasuryDomain(params.chainId, params.treasury),
    types: slaOrderTypes,
    primaryType: "SLAOrder" as const,
    message: {
      agent: getAddress(params.agent),
      orderId: params.order.orderId,
      payeeHandleHash: keccak256(new TextEncoder().encode(params.order.payeeHandle)),
      vendorWallet: getAddress(params.order.vendorWallet),
      amount: params.order.amount,
      minValidationScore: params.order.minValidationScore,
      slaDeadline: params.order.slaDeadline,
      schemaHash: params.order.schemaHash,
      validator: getAddress(params.order.validator),
      orderURIHash: keccak256(new TextEncoder().encode(params.order.orderURI)),
      epoch: params.epoch,
      nonce: params.nonce,
      sigDeadline: params.sigDeadline,
    },
  };
}

export function computeAgentOrderDigestLocal(
  params: Parameters<typeof buildAgentOrderTypedData>[0],
): Hex {
  return hashTypedData(buildAgentOrderTypedData(params));
}

export interface OnChainPayeeVerification {
  handle: string;
  expectedWallet: Address;
  verified: boolean;
  agentId: bigint;
  reputationScore: number;
  officialLinked: boolean;
}

export async function verifyPayeeOnChain(params: {
  client: PublicClient;
  registry8004: Address;
  handle: string;
  expectedWallet: Address;
}): Promise<OnChainPayeeVerification> {
  const expectedWallet = getAddress(params.expectedWallet);
  const [verified, agentId, reputationScore, officialLinked] = await params.client.readContract({
    address: getAddress(params.registry8004),
    abi: QlearERC8004RegistryAbi,
    functionName: "verifyPayee",
    args: [params.handle, expectedWallet],
  });

  return {
    handle: params.handle,
    expectedWallet,
    verified,
    agentId,
    reputationScore: Number(reputationScore),
    officialLinked,
  };
}

export interface MandateStatusSnapshot {
  treasury: Address;
  agent: Address;
  treasuryFrozen: boolean;
  treasuryBalanceRaw: bigint;
  treasuryBalanceFormatted: string;
  treasuryDailyCeilingRaw: bigint;
  treasuryDailyCeilingFormatted: string;
  pqcPublicKeyHash: Hex;
  pqcNonce: bigint;
  active: boolean;
  lockedOut: boolean;
  maxPerTxRaw: bigint;
  maxPerTxFormatted: string;
  dailyCapRaw: bigint;
  dailyCapFormatted: string;
  spentTodayRaw: bigint;
  spentTodayFormatted: string;
  remainingDailyRaw: bigint;
  remainingDailyFormatted: string;
  validUntil: bigint;
  minVendorScore: number;
  strikes: number;
  maxStrikes: number;
  epoch: bigint;
}

export async function getMandateStatusOnChain(params: {
  client: PublicClient;
  treasury: Address;
  agent: Address;
  tusd8?: Address;
}): Promise<MandateStatusSnapshot> {
  const treasury = getAddress(params.treasury);
  const agent = getAddress(params.agent);
  const token = getAddress(params.tusd8 ?? TUSD8_ADDRESS);

  const [mandate, frozen, ceiling, pqcPublicKeyHash, pqcNonce, balance, latestBlock] =
    await Promise.all([
      params.client.readContract({
        address: treasury,
        abi: QlearHybridTreasuryAbi,
        functionName: "getMandate",
        args: [agent],
      }),
      params.client.readContract({
        address: treasury,
        abi: QlearHybridTreasuryAbi,
        functionName: "frozen",
      }),
      params.client.readContract({
        address: treasury,
        abi: QlearHybridTreasuryAbi,
        functionName: "treasuryDailyCeiling",
      }),
      params.client.readContract({
        address: treasury,
        abi: QlearHybridTreasuryAbi,
        functionName: "pqcPublicKeyHash",
      }),
      params.client.readContract({
        address: treasury,
        abi: QlearHybridTreasuryAbi,
        functionName: "pqcNonce",
      }),
      params.client.readContract({
        address: token,
        abi: erc20Abi,
        functionName: "balanceOf",
        args: [treasury],
      }),
      params.client.getBlock(),
    ]);

  const currentDay = latestBlock.timestamp / 86400n;
  const effectiveSpentToday = mandate.dayIndex === currentDay ? mandate.spentToday : 0n;
  const remainingDailyRaw =
    mandate.dailyCap > effectiveSpentToday ? mandate.dailyCap - effectiveSpentToday : 0n;

  return {
    treasury,
    agent,
    treasuryFrozen: frozen,
    treasuryBalanceRaw: balance,
    treasuryBalanceFormatted: formatTusd8(balance),
    treasuryDailyCeilingRaw: ceiling,
    treasuryDailyCeilingFormatted: formatTusd8(ceiling),
    pqcPublicKeyHash,
    pqcNonce,
    active: mandate.active,
    lockedOut: mandate.lockedOut,
    maxPerTxRaw: mandate.maxPerTx,
    maxPerTxFormatted: formatTusd8(mandate.maxPerTx),
    dailyCapRaw: mandate.dailyCap,
    dailyCapFormatted: formatTusd8(mandate.dailyCap),
    spentTodayRaw: effectiveSpentToday,
    spentTodayFormatted: formatTusd8(effectiveSpentToday),
    remainingDailyRaw,
    remainingDailyFormatted: formatTusd8(remainingDailyRaw),
    validUntil: mandate.validUntil,
    minVendorScore: Number(mandate.minVendorScore),
    strikes: Number(mandate.strikes),
    maxStrikes: Number(mandate.maxStrikes),
    epoch: mandate.epoch,
  };
}

export interface SLANoteInspection {
  noteId: bigint;
  orderId: Hex;
  status: NoteStatusLabel;
  currentOwner: Address;
  buyer: Address;
  refundRecipient: Address;
  initialVendor: Address;
  vendorAgentId: bigint;
  payeeHandle: string;
  vault: Address;
  vaultBalanceRaw: bigint;
  vaultBalanceFormatted: string;
  validator: Address;
  amountRaw: bigint;
  amountFormatted: string;
  minValidationScore: number;
  finalScore: number;
  createdAt: bigint;
  deadline: bigint;
  resolvedAt: bigint;
  schemaHash: Hex;
  requestHash: Hex;
  deliveryHash: Hex;
  factored: boolean;
  factoredTo: Address;
  factorPurchasePriceRaw: bigint;
  factorPurchasePriceFormatted: string;
  history: Array<{
    timestamp: bigint;
    actor: Address;
    amountRaw: bigint;
    amountFormatted: string;
    validationScore: number;
    action: string;
    referenceHash: Hex;
  }>;
}

export async function inspectSLANoteOnChain(params: {
  client: PublicClient;
  slaNote: Address;
  noteId: bigint;
  tusd8?: Address;
}): Promise<SLANoteInspection> {
  const slaNote = getAddress(params.slaNote);
  const token = getAddress(params.tusd8 ?? TUSD8_ADDRESS);

  const [note, currentOwner, rawHistory] = await Promise.all([
    params.client.readContract({
      address: slaNote,
      abi: QlearSLANoteAbi,
      functionName: "getNote",
      args: [params.noteId],
    }),
    params.client
      .readContract({
        address: slaNote,
        abi: QlearSLANoteAbi,
        functionName: "ownerOf",
        args: [params.noteId],
      })
      .catch(() => zeroAddress),
    params.client.readContract({
      address: slaNote,
      abi: QlearSLANoteAbi,
      functionName: "getNoteHistory",
      args: [params.noteId],
    }),
  ]);

  const vaultBalanceRaw = await params.client.readContract({
    address: token,
    abi: erc20Abi,
    functionName: "balanceOf",
    args: [note.vault],
  });

  return {
    noteId: note.noteId,
    orderId: note.orderId,
    status: decodeNoteStatus(note.status),
    currentOwner,
    buyer: note.buyer,
    refundRecipient: note.refundRecipient,
    initialVendor: note.initialVendor,
    vendorAgentId: note.vendorAgentId,
    payeeHandle: note.payeeHandle,
    vault: note.vault,
    vaultBalanceRaw,
    vaultBalanceFormatted: formatTusd8(vaultBalanceRaw),
    validator: note.validator,
    amountRaw: note.amount,
    amountFormatted: formatTusd8(note.amount),
    minValidationScore: Number(note.minValidationScore),
    finalScore: Number(note.finalScore),
    createdAt: note.createdAt,
    deadline: note.deadline,
    resolvedAt: note.resolvedAt,
    schemaHash: note.schemaHash,
    requestHash: note.requestHash,
    deliveryHash: note.deliveryHash,
    factored: note.factored,
    factoredTo: note.factoredTo,
    factorPurchasePriceRaw: note.factorPurchasePrice,
    factorPurchasePriceFormatted: formatTusd8(note.factorPurchasePrice),
    history: rawHistory.map((h) => ({
      timestamp: h.timestamp,
      actor: h.actor,
      amountRaw: h.amount,
      amountFormatted: formatTusd8(h.amount),
      validationScore: Number(h.validationScore),
      action: h.action,
      referenceHash: h.referenceHash,
    })),
  };
}

export interface OpenSLAOrderTxOutcome {
  txHash: Hash;
  gasUsed: bigint;
  blocked: boolean;
  noteId: bigint;
  vaultAddress: Address;
  violationReason: PolicyViolationLabel;
  strikes?: number;
  maxStrikes?: number;
  agentLockedOut: boolean;
}

/**
 * Submits `QlearHybridTreasury.openSLAOrder(params)` as a legacy transaction and parses either
 * the emitted `SLAOrderOpened` event or the non-reverting `PaymentBlocked` / `AgentLockedOut` strike events.
 */
export async function submitOpenSLAOrder(params: {
  publicClient: PublicClient;
  walletClient: WalletClient;
  treasury: Address;
  order: SLAOrderParams;
}): Promise<OpenSLAOrderTxOutcome> {
  const treasury = getAddress(params.treasury);
  const data = encodeFunctionData({
    abi: QlearHybridTreasuryAbi,
    functionName: "openSLAOrder",
    args: [
      {
        orderId: params.order.orderId,
        payeeHandle: params.order.payeeHandle,
        vendorWallet: getAddress(params.order.vendorWallet),
        amount: params.order.amount,
        minValidationScore: params.order.minValidationScore,
        slaDeadline: params.order.slaDeadline,
        schemaHash: params.order.schemaHash,
        validator: getAddress(params.order.validator),
        orderURI: params.order.orderURI,
      },
    ],
  });

  const { hash, receipt } = await sendLegacyTransaction({
    publicClient: params.publicClient,
    walletClient: params.walletClient,
    request: { to: treasury, data },
    waitForReceipt: true,
  });

  if (!receipt) {
    throw new Error(`Transaction ${hash} did not return a receipt.`);
  }

  let noteId = 0n;
  let vaultAddress: Address = zeroAddress;
  let blocked = false;
  let violationReason: PolicyViolationLabel = "None";
  let strikes: number | undefined;
  let maxStrikes: number | undefined;
  let agentLockedOut = false;

  for (const log of receipt.logs) {
    if (log.address.toLowerCase() !== treasury.toLowerCase()) continue;
    try {
      const decoded = decodeEventLog({
        abi: QlearHybridTreasuryAbi,
        data: log.data,
        topics: log.topics,
      });
      if (decoded.eventName === "SLAOrderOpened") {
        noteId = decoded.args.noteId;
        vaultAddress = decoded.args.vault;
      } else if (decoded.eventName === "PaymentBlocked") {
        blocked = true;
        violationReason = decodePolicyViolation(decoded.args.reason);
        strikes = Number(decoded.args.strikes);
        maxStrikes = Number(decoded.args.maxStrikes);
      } else if (decoded.eventName === "AgentLockedOut") {
        agentLockedOut = true;
      }
    } catch {
      // Ignore unrelated logs.
    }
  }

  return {
    txHash: hash,
    gasUsed: receipt.gasUsed,
    blocked,
    noteId,
    vaultAddress,
    violationReason,
    strikes,
    maxStrikes,
    agentLockedOut,
  };
}

export async function submitValidationResponseOnChain(params: {
  publicClient: PublicClient;
  walletClient: WalletClient;
  registry8004: Address;
  requestHash: Hex;
  score: number;
  responseURI: string;
  responseHash: Hex;
  tag?: string;
}): Promise<{ txHash: Hash; gasUsed: bigint }> {
  const data = encodeFunctionData({
    abi: QlearERC8004RegistryAbi,
    functionName: "validationResponse",
    args: [
      params.requestHash,
      params.score,
      params.responseURI,
      params.responseHash,
      params.tag ?? "sla-v1",
    ],
  });

  const { hash, receipt } = await sendLegacyTransaction({
    publicClient: params.publicClient,
    walletClient: params.walletClient,
    request: {
      to: getAddress(params.registry8004),
      data,
    },
    waitForReceipt: true,
  });

  return {
    txHash: hash,
    gasUsed: receipt?.gasUsed ?? 0n,
  };
}

export async function claimTimeoutChargebackOnChain(params: {
  publicClient: PublicClient;
  walletClient: WalletClient;
  slaNote: Address;
  noteId: bigint;
}): Promise<{ txHash: Hash; gasUsed: bigint }> {
  const data = encodeFunctionData({
    abi: QlearSLANoteAbi,
    functionName: "claimTimeoutChargeback",
    args: [params.noteId],
  });

  const { hash, receipt } = await sendLegacyTransaction({
    publicClient: params.publicClient,
    walletClient: params.walletClient,
    request: {
      to: getAddress(params.slaNote),
      data,
    },
    waitForReceipt: true,
  });

  return {
    txHash: hash,
    gasUsed: receipt?.gasUsed ?? 0n,
  };
}

export { QlearTreasuryFactoryAbi };
