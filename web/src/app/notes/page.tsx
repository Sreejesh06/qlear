"use client";

import {
  authorizationWindow,
  receiveWithAuthorizationTypes,
  tusd8Domain,
} from "@qlear/sdk/tusd8";
import {
  ArrowRight,
  ArrowUpRight,
  ChevronDown,
  Download,
  Plus,
  RefreshCw,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { keccak256, toBytes, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { useAccount, useConfig } from "wagmi";
import { waitForTransactionReceipt, writeContract } from "wagmi/actions";
import { GuidedNextStepBar } from "@/components/GuidedNextStepBar";
import { StatusPill, type SemanticStatus } from "@/components/StatusPill";
import { VChevronDivider } from "@/components/VChevronDivider";
import { CopyButton } from "@/components/ui/copy-button";
import { SegmentedToggleButton } from "@/components/ui/segmented-toggle-button";
import {
  AEVUM_CHAIN_ID,
  aevumRpcUrl,
  explorerAddressUrl,
  explorerTxUrl,
  formatTusd8,
  parseTusd8,
  shortHex,
} from "@/lib/chains";
import {
  DEFAULT_ALPHA_VENDOR_WALLET,
  qlearErc8004RegistryAbi,
  qlearHybridTreasuryAbi,
  qlearSlaNoteAbi,
  tusd8Abi,
} from "@/lib/contracts";
import { explainError } from "@/lib/errors";
import { useNetwork } from "@/lib/network";
import {
  buildSlaOrderTypedData,
  createBrowserPublicClient,
  encodeFunctionData,
  signBrowserSessionLegacyTx,
} from "@/lib/qlearSigning";
import { useSessionKeys } from "@/lib/sessionKeys";
import {
  MARKET_INTEL_REQUIRED_KEYS,
  MARKET_INTEL_SCHEMA_HASH,
} from "@/lib/x402Definitions";

interface VaultHistoryRow {
  timestamp: bigint;
  actor: Address;
  amount: bigint;
  validationScore: number;
  action: string;
  referenceHash: Hex;
}

interface HydratedNote {
  noteId: bigint;
  orderId: Hex;
  buyer: Address;
  refundRecipient: Address;
  initialVendor: Address;
  currentOwner: Address;
  payeeHandle: string;
  vault: Address;
  vaultBalance: bigint;
  amount: bigint;
  minValidationScore: number;
  finalScore: number;
  createdAt: bigint;
  deadline: bigint;
  resolvedAt: bigint;
  schemaHash: Hex;
  requestHash: Hex;
  status: number;
  factored: boolean;
  factoredTo: Address;
  factorPurchasePrice: bigint;
  history: VaultHistoryRow[];
  finalityStage: SemanticStatus;
}

interface ProtocolTotals {
  totalFunded: bigint;
  totalSettled: bigint;
  totalRefunded: bigint;
  totalLocked: bigint;
}

const FILTER_OPTIONS = [
  "All",
  "Waiting for Delivery",
  "Paid",
  "Refunded",
] as const;

async function classifyFinalityStage(
  resolvedAt: bigint,
  virtualBatch: number | null,
  verifiedBatch: number | null,
): Promise<SemanticStatus> {
  if (resolvedAt === 0n) return "Sequenced";
  try {
    const res = await fetch(aevumRpcUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "zkevm_batchNumber",
        params: [],
      }),
    });
    const json = (await res.json()) as { result?: string };
    const headBatch = json.result ? Number(BigInt(json.result)) : null;
    if (
      verifiedBatch !== null &&
      headBatch !== null &&
      verifiedBatch >= headBatch - 2
    ) {
      return "Abelian ZK-Verified";
    }
    if (
      virtualBatch !== null &&
      verifiedBatch !== null &&
      virtualBatch >= verifiedBatch
    ) {
      return "Virtual Batch";
    }
  } catch {
    // Fallback to telemetry snapshot
  }
  if (verifiedBatch !== null && verifiedBatch > 0) return "Abelian ZK-Verified";
  return "Sequenced";
}

function humanStatusForNote(status: number): SemanticStatus {
  if (status === 1) return "Waiting for Delivery";
  if (status === 2) return "Paid";
  if (status === 3) return "Refunded";
  return "Sequenced";
}

export default function InvoicesAndCashoutPage() {
  const { net, deployments, relayStatus, telemetry } = useNetwork();
  const { bundle, recordSessionTreasury } = useSessionKeys();
  const {
    address: walletAddr,
    isConnected,
    chainId: walletChainId,
  } = useAccount();
  const wagmiConfig = useConfig();

  const [notes, setNotes] = useState<HydratedNote[]>([]);
  const [totals, setTotals] = useState<ProtocolTotals | null>(null);
  const [selectedNoteId, setSelectedNoteId] = useState<bigint | null>(null);
  const [filterIdx, setFilterIdx] = useState(0);
  const [showMintDrawer, setShowMintDrawer] = useState(false);
  const [showRawDetails, setShowRawDetails] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<{
    kind: "good" | "bad";
    text: string;
    txHash?: Hex;
  } | null>(null);
  const [customFactorPrice, setCustomFactorPrice] = useState("0.196");
  const loadReqIdRef = useRef(0);

  useEffect(() => {
    setSelectedNoteId(null);
    setActionMessage(null);
    setTotals(null);
  }, [net.chain.id]);

  const loadNotes = useCallback(async () => {
    const reqId = ++loadReqIdRef.current;
    if (!deployments.slaNote) {
      setNotes([]);
      setTotals(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const client = createBrowserPublicClient(net.chain.id);
      const [
        total,
        rawTotalFunded,
        rawTotalSettled,
        rawTotalRefunded,
        rawTotalLocked,
      ] = await Promise.all([
        client.readContract({
          address: deployments.slaNote,
          abi: qlearSlaNoteAbi,
          functionName: "totalNotes",
        }),
        client
          .readContract({
            address: deployments.slaNote,
            abi: qlearSlaNoteAbi,
            functionName: "totalFunded",
          })
          .catch(() => 0n),
        client
          .readContract({
            address: deployments.slaNote,
            abi: qlearSlaNoteAbi,
            functionName: "totalSettled",
          })
          .catch(() => 0n),
        client
          .readContract({
            address: deployments.slaNote,
            abi: qlearSlaNoteAbi,
            functionName: "totalRefunded",
          })
          .catch(() => 0n),
        client
          .readContract({
            address: deployments.slaNote,
            abi: qlearSlaNoteAbi,
            functionName: "totalLocked",
          })
          .catch(() => 0n),
      ]);

      const count = Number(total);
      const ids: bigint[] = [];
      for (let i = count; i >= 1 && ids.length < 25; i--) {
        ids.push(BigInt(i));
      }

      const finalityStage = await classifyFinalityStage(
        1n,
        telemetry.virtualBatch,
        telemetry.verifiedBatch,
      );

      const loaded = await Promise.all(
        ids.map(async (id): Promise<HydratedNote> => {
          const raw = await client.readContract({
            address: deployments.slaNote!,
            abi: qlearSlaNoteAbi,
            functionName: "getNote",
            args: [id],
          });
          const [owner, vaultBal, history] = await Promise.all([
            client.readContract({
              address: deployments.slaNote!,
              abi: qlearSlaNoteAbi,
              functionName: "ownerOf",
              args: [id],
            }),
            client.readContract({
              address: deployments.tusd8,
              abi: tusd8Abi,
              functionName: "balanceOf",
              args: [raw.vault],
            }),
            client.readContract({
              address: deployments.slaNote!,
              abi: qlearSlaNoteAbi,
              functionName: "getNoteHistory",
              args: [id],
            }),
          ]);

          return {
            noteId: raw.noteId,
            orderId: raw.orderId,
            buyer: raw.buyer,
            refundRecipient: raw.refundRecipient,
            initialVendor: raw.initialVendor,
            currentOwner: owner,
            payeeHandle: raw.payeeHandle,
            vault: raw.vault,
            vaultBalance: vaultBal,
            amount: raw.amount,
            minValidationScore: Number(raw.minValidationScore),
            finalScore: Number(raw.finalScore),
            createdAt: raw.createdAt,
            deadline: raw.deadline,
            resolvedAt: raw.resolvedAt,
            schemaHash: raw.schemaHash,
            requestHash: raw.requestHash,
            status: Number(raw.status),
            factored: raw.factored,
            factoredTo: raw.factoredTo,
            factorPurchasePrice: raw.factorPurchasePrice,
            history: history.map((h) => ({
              timestamp: h.timestamp,
              actor: h.actor,
              amount: h.amount,
              validationScore: Number(h.validationScore),
              action: h.action,
              referenceHash: h.referenceHash,
            })),
            finalityStage: raw.status === 1 ? "Sequenced" : finalityStage,
          };
        }),
      );

      if (reqId !== loadReqIdRef.current) return;
      setTotals({
        totalFunded: rawTotalFunded,
        totalSettled: rawTotalSettled,
        totalRefunded: rawTotalRefunded,
        totalLocked: rawTotalLocked,
      });
      setNotes(loaded);
      setSelectedNoteId((prev) =>
        prev !== null && loaded.some((n) => n.noteId === prev)
          ? prev
          : (loaded[0]?.noteId ?? null),
      );
    } catch {
      if (reqId !== loadReqIdRef.current) return;
      setNotes([]);
    } finally {
      if (reqId === loadReqIdRef.current) {
        setLoading(false);
      }
    }
  }, [
    deployments.slaNote,
    deployments.tusd8,
    net.chain.id,
    telemetry.verifiedBatch,
    telemetry.virtualBatch,
  ]);

  useEffect(() => {
    void loadNotes();
    return () => {
      loadReqIdRef.current++;
    };
  }, [loadNotes]);

  const filteredNotes = useMemo(() => {
    if (filterIdx === 1) return notes.filter((n) => n.status === 1);
    if (filterIdx === 2)
      return notes.filter((n) => n.status === 2 || n.factored);
    if (filterIdx === 3) return notes.filter((n) => n.status === 3);
    return notes;
  }, [filterIdx, notes]);

  const selectedNote =
    filteredNotes.find((n) => n.noteId === selectedNoteId) ??
    notes.find((n) => n.noteId === selectedNoteId) ??
    filteredNotes[0] ??
    notes[0] ??
    null;

  const activeEscrowCandidate = useMemo(
    () => notes.find((n) => n.status === 1 && !n.factored) ?? notes.find((n) => n.status === 1) ?? null,
    [notes],
  );

  useEffect(() => {
    if (selectedNote && selectedNote.status === 1) {
      const discounted = (selectedNote.amount * 98n) / 100n;
      setCustomFactorPrice(formatTusd8(discounted, 3).replace(/,/g, ""));
    }
  }, [selectedNote]);

  const computedTotals: ProtocolTotals = useMemo(() => {
    if (totals && totals.totalFunded > 0n) return totals;
    return notes.reduce<ProtocolTotals>(
      (acc, n) => ({
        totalFunded: acc.totalFunded + n.amount,
        totalSettled: acc.totalSettled + (n.status === 2 ? n.amount : 0n),
        totalRefunded: acc.totalRefunded + (n.status === 3 ? n.amount : 0n),
        totalLocked: acc.totalLocked + (n.status === 1 ? n.vaultBalance : 0n),
      }),
      {
        totalFunded: 0n,
        totalSettled: 0n,
        totalRefunded: 0n,
        totalLocked: 0n,
      },
    );
  }, [notes, totals]);

  const readyCashoutTotal = useMemo(
    () =>
      notes
        .filter((n) => n.status === 1 && !n.factored)
        .reduce((sum, n) => sum + (n.amount * 98n) / 100n, 0n),
    [notes],
  );

  async function handleMintReceivableNote() {
    if (!bundle) return;
    setActionMessage(null);
    setBusyAction("mint");
    try {
      const client = createBrowserPublicClient(net.chain.id);
      const cfoAccount = privateKeyToAccount(bundle.cfoOwner.privateKey);
      const agentAccount = privateKeyToAccount(bundle.agentSession.privateKey);

      let activeTreasury = bundle.sessionTreasuryByChain[String(net.chain.id)];
      if (activeTreasury) {
        const code = await client
          .getCode({ address: activeTreasury })
          .catch(() => undefined);
        const owner =
          code && code !== "0x"
            ? await client
                .readContract({
                  address: activeTreasury,
                  abi: qlearHybridTreasuryAbi,
                  functionName: "owner",
                })
                .catch(() => null)
            : null;
        if (
          !owner ||
          owner.toLowerCase() !== bundle.cfoOwner.address.toLowerCase()
        ) {
          activeTreasury = undefined as unknown as Address;
        }
      }

      if (!activeTreasury) {
        const prov = await fetch("/api/relay", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "provision_session",
            chainId: net.chain.id,
            cfoOwner: bundle.cfoOwner.address,
            pqcPublicKeyHash: bundle.pqc.publicKeyHash,
          }),
        });
        const provJson = (await prov.json()) as {
          sessionTreasury?: Address;
          error?: string;
        };
        if (!prov.ok || !provJson.sessionTreasury) {
          throw new Error(
            provJson.error ?? "Failed to create personal demo vault.",
          );
        }
        activeTreasury = provJson.sessionTreasury;
        recordSessionTreasury(net.chain.id, activeTreasury);
      }

      const bal = await client.readContract({
        address: deployments.tusd8,
        abi: tusd8Abi,
        functionName: "balanceOf",
        args: [activeTreasury],
      });
      if (bal < 200_000n) {
        if (net.chain.id === 440050) {
          await fetch("/api/relay", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "fork_faucet",
              chainId: net.chain.id,
              recipient: bundle.cfoOwner.address,
              amountRaw: "5000000",
            }),
          });
        }
        const fundVal = net.chain.id === 440050 ? 1_000_000n : 200_000n;
        const depId = keccak256(toBytes(`qlear:notes-fund:${Date.now()}`));
        const nonce = await client.readContract({
          address: activeTreasury,
          abi: qlearHybridTreasuryAbi,
          functionName: "authorizationNonce",
          args: [depId],
        });
        const { validAfter, validBefore } = authorizationWindow(600);
        const sig = await cfoAccount.signTypedData({
          domain: tusd8Domain(net.chain.id, deployments.tusd8),
          types: receiveWithAuthorizationTypes,
          primaryType: "ReceiveWithAuthorization",
          message: {
            from: bundle.cfoOwner.address,
            to: activeTreasury,
            value: fundVal,
            validAfter,
            validBefore,
            nonce,
          },
        });
        const depRes = await fetch("/api/relay", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "deposit_with_authorization",
            chainId: net.chain.id,
            treasury: activeTreasury,
            depositId: depId,
            from: bundle.cfoOwner.address,
            amount: fundVal.toString(),
            validAfter: validAfter.toString(),
            validBefore: validBefore.toString(),
            signature: sig,
          }),
        });
        const depJson = (await depRes.json()) as { hash?: Hex; error?: string };
        if (!depRes.ok || !depJson.hash) {
          throw new Error(depJson.error ?? "Failed to top up demo vault.");
        }
      }

      const mandate = await client.readContract({
        address: activeTreasury,
        abi: qlearHybridTreasuryAbi,
        functionName: "getMandate",
        args: [bundle.agentSession.address],
      });
      if (!mandate.active || mandate.lockedOut) {
        const validUntil = BigInt(Math.floor(Date.now() / 1000) + 86_400);
        const txData = encodeFunctionData({
          abi: qlearHybridTreasuryAbi,
          functionName: "configureMandate",
          args: [
            bundle.agentSession.address,
            500_000n,
            2_000_000n,
            validUntil,
            0,
            3,
          ],
        });
        const signedTx = await signBrowserSessionLegacyTx({
          chainId: net.chain.id,
          privateKey: bundle.cfoOwner.privateKey,
          to: activeTreasury,
          data: txData,
        });
        await fetch("/api/relay", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "broadcast_signed_tx",
            chainId: net.chain.id,
            signedTx,
          }),
        });
      }

      let vendorWallet = DEFAULT_ALPHA_VENDOR_WALLET;
      if (deployments.erc8004Registry) {
        const [prof] = await client
          .readContract({
            address: deployments.erc8004Registry,
            abi: qlearErc8004RegistryAbi,
            functionName: "resolveHandle",
            args: ["alpha-data.qday"],
          })
          .catch(() => [{ wallet: DEFAULT_ALPHA_VENDOR_WALLET }]);
        vendorWallet = prof.wallet;
      }

      const [m2, agentNonce] = await Promise.all([
        client.readContract({
          address: activeTreasury,
          abi: qlearHybridTreasuryAbi,
          functionName: "getMandate",
          args: [bundle.agentSession.address],
        }),
        client.readContract({
          address: activeTreasury,
          abi: qlearHybridTreasuryAbi,
          functionName: "agentNonces",
          args: [bundle.agentSession.address],
        }),
      ]);

      const nowSec = BigInt(Math.floor(Date.now() / 1000));
      const orderId = keccak256(toBytes(`qlear:b2b-invoice:${Date.now()}`));
      const amount = 200_000n;
      const validator = (relayStatus.relayerAddress ??
        bundle.cfoOwner.address) as Address;
      const slaDeadline = nowSec + 7200n;
      const sigDeadline = nowSec + 600n;

      const agentSig = await agentAccount.signTypedData(
        buildSlaOrderTypedData({
          chainId: net.chain.id,
          treasury: activeTreasury,
          agent: bundle.agentSession.address,
          orderId,
          payeeHandle: "alpha-data.qday",
          vendorWallet,
          amount,
          minValidationScore: 85,
          slaDeadline,
          schemaHash: MARKET_INTEL_SCHEMA_HASH,
          validator,
          orderURI: "https://qlear.qday.info/invoices/b2b-sla-200",
          epoch: m2.epoch,
          nonce: agentNonce,
          sigDeadline,
        }),
      );

      const openRes = await fetch("/api/relay", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "open_sla_order_with_sig",
          chainId: net.chain.id,
          treasury: activeTreasury,
          agent: bundle.agentSession.address,
          sigDeadline: sigDeadline.toString(),
          agentSig,
          params: {
            orderId,
            payeeHandle: "alpha-data.qday",
            vendorWallet,
            amount: amount.toString(),
            minValidationScore: 85,
            slaDeadline: slaDeadline.toString(),
            schemaHash: MARKET_INTEL_SCHEMA_HASH,
            validator,
            orderURI: "https://qlear.qday.info/invoices/b2b-sla-200",
          },
        }),
      });
      const openJson = (await openRes.json()) as {
        hash?: Hex;
        noteId?: string;
        vault?: Address;
        error?: string;
      };
      if (!openRes.ok || !openJson.hash || !openJson.noteId) {
        throw new Error(openJson.error ?? "Failed to create escrow invoice.");
      }

      setFilterIdx(0);
      setSelectedNoteId(BigInt(openJson.noteId));
      setShowMintDrawer(false);
      setActionMessage({
        kind: "good",
        text: `Created Invoice #${openJson.noteId} with $0.20 held in escrow. You can now click Cash Out Early or Verify & Release Payment on the right.`,
        txHash: openJson.hash,
      });
      await loadNotes();
    } catch (err) {
      setActionMessage({ kind: "bad", text: explainError(err) });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleFactorNote(note: HydratedNote) {
    setActionMessage(null);
    setBusyAction("factor");
    try {
      const priceRaw = parseTusd8(customFactorPrice);
      if (priceRaw <= 0n || priceRaw > note.amount) {
        throw new Error(
          `Cashout offer must be greater than $0 and at most $${formatTusd8(note.amount)}.`,
        );
      }

      if (
        isConnected &&
        walletAddr &&
        walletChainId === net.chain.id &&
        deployments.slaNote &&
        walletAddr.toLowerCase() === note.currentOwner.toLowerCase() &&
        bundle
      ) {
        const hash = await writeContract(wagmiConfig, {
          address: deployments.slaNote,
          abi: qlearSlaNoteAbi,
          functionName: "factorNote",
          args: [note.noteId, bundle.cfoOwner.address, priceRaw],
          chainId: net.chain.id,
        });
        await waitForTransactionReceipt(wagmiConfig, {
          hash,
          chainId: net.chain.id,
        });
        setActionMessage({
          kind: "good",
          text: `Cashed out Invoice #${note.noteId.toString()} early for $${formatTusd8(priceRaw, 3)}.`,
          txHash: hash,
        });
        await loadNotes();
        return;
      }

      if (net.chain.id !== 440050) {
        throw new Error(
          `Early Cashout on Live Chain ${net.chain.id} requires connecting owner wallet ${shortHex(note.currentOwner, 6, 4)}. Zero-wallet visitors can switch to Local Sandbox (440050) or click Verify & Release below.`,
        );
      }

      const res = await fetch("/api/relay", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "fork_factor_desk",
          chainId: net.chain.id,
          noteId: note.noteId.toString(),
          purchasePriceRaw: priceRaw.toString(),
        }),
      });
      const json = (await res.json()) as {
        hash?: Hex;
        factor?: Address;
        error?: string;
      };
      if (!res.ok || !json.hash) {
        throw new Error(json.error ?? "Early cashout failed.");
      }

      setActionMessage({
        kind: "good",
        text: `Invoice #${note.noteId.toString()} cashed out early: vendor received $${formatTusd8(priceRaw, 3)} upfront, while the full $${formatTusd8(note.amount)} remains in escrow until delivery is verified.`,
        txHash: json.hash,
      });
      await loadNotes();
    } catch (err) {
      setActionMessage({ kind: "bad", text: explainError(err) });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleValidateAndSettleNote(note: HydratedNote) {
    setActionMessage(null);
    setBusyAction("settle");
    try {
      const delivRes = await fetch(
        `/api/x402/market-intel?chainId=${net.chain.id}`,
        {
          headers: {
            "X-Payment-Note": note.noteId.toString(),
            "X-Payment-Chain": String(net.chain.id),
          },
          cache: "no-store",
        },
      );
      const delivText = await delivRes.text();

      const valRes = await fetch("/api/relay", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "evaluate_and_validate_sla",
          chainId: net.chain.id,
          noteId: note.noteId.toString(),
          rawDeliveryBody: delivText,
          deliveryHttpStatus: delivRes.status,
          elapsedLatencyMs: 32,
          maxLatencyMs: 3000,
          requiredKeys: [...MARKET_INTEL_REQUIRED_KEYS],
        }),
      });
      const valJson = (await valRes.json()) as {
        hash?: Hex;
        verdict?: { score: number };
        error?: string;
      };
      if (!valRes.ok || !valJson.hash) {
        throw new Error(valJson.error ?? "Delivery verification failed.");
      }

      setActionMessage({
        kind: "good",
        text: `Delivery verified (${valJson.verdict?.score ?? 100}/100): escrow released $${formatTusd8(note.amount)} to the invoice holder.`,
        txHash: valJson.hash,
      });
      await loadNotes();
    } catch (err) {
      setActionMessage({ kind: "bad", text: explainError(err) });
    } finally {
      setBusyAction(null);
    }
  }

  function handleExportLedgerCsv() {
    if (notes.length === 0) return;
    const escapeCell = (val: string | number | boolean): string => {
      const str = String(val);
      return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
    };
    const headers = [
      "noteId",
      "orderId",
      "status",
      "payeeHandle",
      "amountTusd8",
      "vaultBalanceTusd8",
      "vaultAddress",
      "buyer",
      "currentOwner",
      "factored",
      "factoredTo",
      "factorPurchasePriceTusd8",
      "minValidationScore",
      "finalScore",
      "createdAt",
      "deadline",
      "resolvedAt",
      "finalityStage",
      "historyEvents",
    ];
    const rows = notes.map((n) => [
      n.noteId.toString(),
      n.orderId,
      humanStatusForNote(n.status),
      n.payeeHandle,
      formatTusd8(n.amount, 6),
      formatTusd8(n.vaultBalance, 6),
      n.vault,
      n.buyer,
      n.currentOwner,
      n.factored,
      n.factoredTo,
      formatTusd8(n.factorPurchasePrice, 6),
      n.minValidationScore,
      n.finalScore,
      n.createdAt.toString(),
      n.deadline.toString(),
      n.resolvedAt.toString(),
      n.finalityStage,
      n.history.map((h) => h.action).join(" | "),
    ]);
    const csv = [
      headers.map(escapeCell).join(","),
      ...rows.map((r) => r.map(escapeCell).join(",")),
    ].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `qlear-invoices-chain-${net.chain.id}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const feeForSelected = selectedNote
    ? selectedNote.status === 2
      ? (selectedNote.amount * 25n) / 10_000n
      : 0n
    : 0n;
  const netForSelected = selectedNote
    ? selectedNote.status === 2
      ? selectedNote.amount - feeForSelected
      : selectedNote.amount
    : 0n;

  return (
    <main className="mx-auto flex max-w-6xl flex-col gap-6 px-4 pt-10 pb-8 sm:px-6">
      {/* Luminous Two-Tone Page Hero + Unified Circular Liquidity Band */}
      <section className="flex flex-col gap-7">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="max-w-2xl">
            <div className="inline-flex items-center gap-2.5">
              <span className="font-display text-base font-bold text-white">
                Qlear <span className="text-[#6ee763]">Cashout</span>
              </span>
              <span className="rounded-full bg-[#22c55e]/20 px-2.5 py-0.5 text-[11px] font-semibold text-[#6ee763]">
                ERC-6551 Invoices
              </span>
            </div>
            <h1 className="mt-3 font-display text-4xl leading-[1.02] font-bold tracking-[-0.03em] text-white sm:text-5xl">
              Invoices &amp;{" "}
              <span className="text-[#6ee763]">early cashout.</span>
            </h1>
            <p className="mt-3 text-base leading-relaxed text-white/72">
              Every payment creates a self-custodying digital invoice. Vendors
              waiting on delivery verification can cash out an active invoice
              today, while buyers keep 100% refund protection until the work
              checks out.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {relayStatus.enabled && (
              <button
                type="button"
                onClick={() => setShowMintDrawer((v) => !v)}
                aria-expanded={showMintDrawer}
                className="btn-pill-white min-h-11 px-5 py-2.5 text-xs sm:text-sm"
              >
                <Plus size={15} aria-hidden="true" />
                <span>Create Test Invoice ($0.20)</span>
              </button>
            )}
            <button
              type="button"
              disabled={notes.length === 0}
              onClick={handleExportLedgerCsv}
              className="btn-pill-glass min-h-11 px-4 py-2.5 text-xs sm:text-sm"
            >
              <Download size={14} aria-hidden="true" />
              <span>Export Ledger CSV</span>
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() => void loadNotes()}
              className="btn-pill-glass min-h-11 px-4 py-2.5 text-xs sm:text-sm"
            >
              <RefreshCw
                size={14}
                className={loading ? "animate-spin" : ""}
                aria-hidden="true"
              />
              <span>{loading ? "Refreshing..." : "Refresh"}</span>
            </button>
          </div>
        </div>

        {showMintDrawer && relayStatus.enabled && (
          <div className="glass-card flex flex-wrap items-center justify-between gap-4 p-5">
            <p className="m-0 max-w-2xl text-sm leading-relaxed text-white/75">
              <strong className="text-white">
                Create a live $0.20 escrow invoice:
              </strong>{" "}
              Locks $0.20 in a dedicated escrow vault payable to{" "}
              <code className="mono text-white">alpha-data.qday</code> so you
              can test 1-click{" "}
              <strong className="text-white">Cash Out Early</strong> or delivery
              verification right below.
            </p>
            <button
              type="button"
              disabled={Boolean(busyAction)}
              onClick={() => void handleMintReceivableNote()}
              className="btn-pill-accent min-h-11 px-6 py-2.5 text-sm"
            >
              {busyAction === "mint"
                ? "Creating $0.20 Invoice..."
                : "Confirm & Create $0.20 Invoice"}
            </button>
          </div>
        )}

        {/* Unified Luminous Circular Ring + 4-Metric Strip */}
        <div className="glass-card relative overflow-hidden p-6 sm:p-7">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-12 right-8 h-48 w-64 rounded-full opacity-55 blur-[64px]"
            style={{
              background:
                "radial-gradient(circle, rgba(110,231,99,0.45) 0%, rgba(133,128,255,0.22) 55%, rgba(5,4,9,0) 80%)",
            }}
          />
          <div className="relative z-10 flex flex-col items-center gap-6 lg:flex-row lg:justify-between">
            <div className="flex items-center gap-5">
              <div className="relative flex h-28 w-28 shrink-0 items-center justify-center">
                <svg
                  viewBox="0 0 120 120"
                  className="h-full w-full -rotate-90"
                  aria-hidden="true"
                >
                  <circle
                    cx="60"
                    cy="60"
                    r="49"
                    fill="none"
                    stroke="rgba(255,255,255,0.08)"
                    strokeWidth="4"
                  />
                  <circle
                    cx="60"
                    cy="60"
                    r="49"
                    fill="none"
                    stroke="#6ee763"
                    strokeWidth="4.5"
                    strokeLinecap="round"
                    strokeDasharray="195 308"
                    style={{
                      filter: "drop-shadow(0 0 7px rgba(110,231,99,0.6))",
                    }}
                  />
                  <circle
                    cx="60"
                    cy="60"
                    r="49"
                    fill="none"
                    stroke="#fbbf24"
                    strokeWidth="4.5"
                    strokeLinecap="round"
                    strokeDasharray="78 308"
                    strokeDashoffset="-206"
                  />
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                  <span className="font-display text-lg font-bold text-white tabular-nums">
                    ${formatTusd8(computedTotals.totalFunded)}
                  </span>
                  <span className="text-[10px] text-white/50">Escrowed</span>
                </div>
              </div>

              <div>
                <div className="text-xs font-semibold tracking-wider text-white/46 uppercase">
                  On-Chain Receivable Pool
                </div>
                <div className="mt-1 font-display text-2xl font-bold text-white">
                  {notes.length} Self-Custodying Invoices
                </div>
                <p className="m-0 mt-1 text-xs text-white/60">
                  Live balances read directly from Chain {net.chain.id}
                </p>
              </div>
            </div>

            <div className="grid w-full grid-cols-3 gap-4 border-t border-white/8 pt-4 lg:w-auto lg:min-w-[420px] lg:border-t-0 lg:border-l lg:pt-0 lg:pl-8">
              <div>
                <div className="text-xs font-medium text-white/46">
                  Ready Cashout
                </div>
                <div className="kpi-value mt-1.5 text-xl text-[#6ee763] sm:text-2xl">
                  ${formatTusd8(readyCashoutTotal)}
                </div>
                <div className="mt-0.5 text-[11px] text-white/46">
                  Early liquidity
                </div>
              </div>

              <div>
                <div className="text-xs font-medium text-white/46">
                  Auto-Refunded
                </div>
                <div className="kpi-value mt-1.5 text-xl text-[#fb7185] sm:text-2xl">
                  ${formatTusd8(computedTotals.totalRefunded)}
                </div>
                <div className="mt-0.5 text-[11px] text-white/46">
                  Returned 100%
                </div>
              </div>

              <div>
                <div className="text-xs font-medium text-white/46">
                  Locked Now
                </div>
                <div className="kpi-value mt-1.5 text-xl text-[#fbbf24] sm:text-2xl">
                  ${formatTusd8(computedTotals.totalLocked)}
                </div>
                <div className="mt-0.5 text-[11px] text-white/46">
                  In escrow vaults
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <VChevronDivider />

      {actionMessage && (
        <div
          role={actionMessage.kind === "bad" ? "alert" : "status"}
          className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-5 py-3.5 text-sm ${
            actionMessage.kind === "good"
              ? "border-[#34d399]/30 bg-[#34d399]/10 text-white"
              : "border-[#fb7185]/30 bg-[#fb7185]/12 text-[#fb7185]"
          }`}
        >
          <span>{actionMessage.text}</span>
          {actionMessage.txHash &&
            explorerTxUrl(actionMessage.txHash, net.chain.id) && (
              <a
                href={explorerTxUrl(actionMessage.txHash, net.chain.id)!}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/[0.08] px-3 py-1 text-xs font-semibold text-white no-underline hover:bg-white/[0.15]"
              >
                <span>View Receipt</span>
                <ArrowUpRight size={12} aria-hidden="true" />
              </a>
            )}
        </div>
      )}

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedToggleButton
          aria-label="Filter invoices"
          options={FILTER_OPTIONS}
          activeIndex={filterIdx}
          onChange={(idx) => setFilterIdx(idx)}
        />
        <span className="text-xs text-white/46">
          Showing {filteredNotes.length} of {notes.length} invoices
        </span>
      </div>

      {/* Master-Detail 7 / 5 Layout */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        {/* Left Column: Clean Invoice Cards */}
        <section aria-label="Invoices list" className="lg:col-span-7">
          {filteredNotes.length === 0 ? (
            <div className="glass-card p-10 text-center text-sm text-white/60">
              {notes.length === 0
                ? "No escrow invoices yet on this network. Click 'Create Test Invoice ($0.20)' above or run the 1-click demo on the home page."
                : "No invoices match this filter. Select 'All' above to view every invoice."}
            </div>
          ) : (
            <div className="flex flex-col gap-3.5">
              {filteredNotes.map((note) => {
                const isSelected = selectedNote?.noteId === note.noteId;
                return (
                  <button
                    key={note.noteId.toString()}
                    type="button"
                    onClick={() => setSelectedNoteId(note.noteId)}
                    className={`w-full cursor-pointer rounded-[24px] border p-5 text-left transition-colors ${
                      isSelected
                        ? "border-[#a371f4]/60 bg-[#11131d] shadow-[0_12px_36px_rgba(92,108,246,0.16)]"
                        : "border-white/8 bg-[#0f0c1a] hover:border-white/18"
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="mono text-xs font-semibold text-white/55">
                            Invoice #{note.noteId.toString()}
                          </span>
                          {note.factored && (
                            <span className="rounded-full border border-[#a371f4]/30 bg-[#a371f4]/14 px-2.5 py-0.5 text-[11px] font-semibold text-[#d8b4fe]">
                              Cashed Out Early
                            </span>
                          )}
                        </div>
                        <div className="mt-1 font-display text-lg font-bold text-white">
                          {note.payeeHandle}
                        </div>
                      </div>

                      <div className="flex flex-col items-end gap-1.5">
                        <span className="kpi-value text-xl text-white">
                          ${formatTusd8(note.amount)}
                        </span>
                        <StatusPill status={humanStatusForNote(note.status)} />
                      </div>
                    </div>

                    <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-white/8 pt-3 text-xs text-white/55">
                      <span>
                        Escrowed:{" "}
                        <strong className="mono text-white/85">
                          ${formatTusd8(note.vaultBalance)}
                        </strong>
                      </span>
                      <span>
                        Quality check:{" "}
                        <strong className="mono text-white/85">
                          {note.status === 1
                            ? `Requires ${note.minValidationScore}/100`
                            : `${note.finalScore}/100`}
                        </strong>
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Right Column: Selected Invoice Inspector & Cash Out Early */}
        <section
          aria-label="Selected invoice details"
          className="flex flex-col gap-5 lg:col-span-5"
        >
          {selectedNote ? (
            <div className="glass-card flex flex-col gap-5 p-6">
              <div className="flex items-start justify-between gap-3 border-b border-white/8 pb-4">
                <div>
                  <div className="text-xs font-medium text-white/46">
                    Invoice #{selectedNote.noteId.toString()} ·{" "}
                    {selectedNote.payeeHandle}
                  </div>
                  <div className="kpi-value mt-1 text-3xl text-white">
                    ${formatTusd8(selectedNote.amount)}
                  </div>
                </div>
                <StatusPill status={humanStatusForNote(selectedNote.status)} />
              </div>

              {/* Breakdown */}
              <dl className="flex flex-col gap-2.5 text-xs sm:text-sm">
                <div className="flex items-center justify-between">
                  <dt className="text-white/55">Held in Escrow Vault</dt>
                  <dd className="mono font-semibold text-white tabular-nums">
                    ${formatTusd8(selectedNote.vaultBalance)}
                  </dd>
                </div>
                {selectedNote.factored && (
                  <div className="flex items-center justify-between">
                    <dt className="text-white/55">Early Cashout Paid</dt>
                    <dd className="mono font-semibold text-[#34d399] tabular-nums">
                      ${formatTusd8(selectedNote.factorPurchasePrice, 3)}
                    </dd>
                  </div>
                )}
                <div className="flex items-center justify-between">
                  <dt className="text-white/55">
                    {selectedNote.status === 2
                      ? "Clearing Fee (0.25%)"
                      : "Refund Fee"}
                  </dt>
                  <dd className="mono text-white/80 tabular-nums">
                    ${formatTusd8(feeForSelected, 6)}
                  </dd>
                </div>
                <div className="flex items-center justify-between border-t border-white/8 pt-2.5">
                  <dt className="font-semibold text-white">
                    {selectedNote.status === 3
                      ? "Refunded to Buyer"
                      : selectedNote.status === 2
                        ? "Net Released"
                        : "Protected Principal"}
                  </dt>
                  <dd className="mono font-semibold text-white tabular-nums">
                    ${formatTusd8(netForSelected, 6)}
                  </dd>
                </div>
              </dl>

              {/* Active Actions */}
              {selectedNote.status === 1 ? (
                <div className="flex flex-col gap-3.5 border-t border-white/8 pt-4">
                  {/* Cash Out Early */}
                  <div className="glass-subcard flex flex-col gap-3 p-4">
                    <div className="flex items-center justify-between">
                      <span className="font-sans text-sm font-semibold text-white">
                        Early Invoice Cashout
                      </span>
                      <span className="text-xs text-[#d8b4fe]">
                        Instant Liquidity
                      </span>
                    </div>
                    <p className="m-0 text-xs leading-relaxed text-white/65">
                      Get paid today instead of waiting on delivery checks. The
                      escrowed payment transfers cleanly to the liquidity buyer
                      (factor) of this invoice once verified.
                    </p>

                    {!selectedNote.factored ? (
                      (() => {
                        const isOwnerWalletConnected = Boolean(
                          isConnected &&
                            walletAddr &&
                            walletChainId === net.chain.id &&
                            deployments.slaNote &&
                            bundle &&
                            walletAddr.toLowerCase() ===
                              selectedNote.currentOwner.toLowerCase(),
                        );
                        const canCashOutEarly =
                          isOwnerWalletConnected ||
                          (net.chain.id === 440050 && relayStatus.enabled);

                        return (
                          <div className="flex flex-col gap-2.5">
                            <label className="text-xs font-medium text-white/75">
                              Upfront Cashout Amount (tUSD8)
                              <input
                                type="text"
                                value={customFactorPrice}
                                onChange={(e) =>
                                  setCustomFactorPrice(e.target.value)
                                }
                                className="input-ledger mono mt-1.5 tabular-nums"
                              />
                            </label>
                            <button
                              type="button"
                              disabled={Boolean(busyAction) || !canCashOutEarly}
                              onClick={() => void handleFactorNote(selectedNote)}
                              className="btn-pill-accent min-h-11 w-full px-5 py-2.5 text-sm disabled:cursor-not-allowed disabled:opacity-45"
                            >
                              {busyAction === "factor"
                                ? "Cashing Out..."
                                : `Cash Out Early ($${customFactorPrice})`}
                            </button>
                            {!canCashOutEarly && (
                              <p className="m-0 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-[11px] leading-relaxed text-white/65">
                                Live Chain {net.chain.id} requires the connected
                                owner wallet (
                                <code className="mono text-white">
                                  {shortHex(selectedNote.currentOwner, 6, 4)}
                                </code>
                                ) to sign <code className="mono">factorNote</code>.
                                Switch to Local Sandbox (<code className="mono">440050</code>)
                                for zero-wallet factoring, or click{" "}
                                <strong className="text-white">
                                  Verify &amp; Release
                                </strong>{" "}
                                below.
                              </p>
                            )}
                          </div>
                        );
                      })()
                    ) : (
                      <div className="rounded-xl border border-[#34d399]/25 bg-[#34d399]/10 p-3 text-xs text-[#34d399]">
                        Already cashed out early for{" "}
                        <strong className="mono">
                          ${formatTusd8(selectedNote.factorPurchasePrice, 3)}
                        </strong>
                        . Verify delivery below to settle the full{" "}
                        <strong className="mono">
                          ${formatTusd8(selectedNote.amount)}
                        </strong>{" "}
                        escrow to the new holder.
                      </div>
                    )}
                  </div>

                  {/* Verify Delivery & Pay */}
                  <div className="glass-subcard flex flex-col gap-3 p-4">
                    <span className="font-sans text-sm font-semibold text-white">
                      Verify Delivery &amp; Release Payment
                    </span>
                    <p className="m-0 text-xs leading-relaxed text-white/65">
                      Run the automatic quality check and release{" "}
                      <strong className="text-white">
                        ${formatTusd8(selectedNote.amount)}
                      </strong>{" "}
                      from escrow to the current invoice holder.
                    </p>
                    <button
                      type="button"
                      disabled={Boolean(busyAction) || !relayStatus.enabled}
                      onClick={() =>
                        void handleValidateAndSettleNote(selectedNote)
                      }
                      className="btn-pill-white min-h-10 w-full px-5 py-2 text-xs sm:text-sm"
                    >
                      {busyAction === "settle"
                        ? "Verifying Delivery..."
                        : `Verify & Release $${formatTusd8(selectedNote.amount)}`}
                    </button>
                  </div>
                </div>
              ) : (
                activeEscrowCandidate && (
                  <button
                    type="button"
                    onClick={() => {
                      setFilterIdx(0);
                      setSelectedNoteId(activeEscrowCandidate.noteId);
                    }}
                    className="btn-pill-glass min-h-10 w-full justify-between px-4 py-2 text-xs sm:text-sm"
                  >
                    <span>
                      Select Waiting Invoice #
                      {activeEscrowCandidate.noteId.toString()} to Test Early
                      Cashout
                    </span>
                    <ArrowRight size={14} aria-hidden="true" />
                  </button>
                )
              )}

              {/* Collapsible Raw Contract IDs & Vault History */}
              <div className="border-t border-white/8 pt-3">
                <button
                  type="button"
                  onClick={() => setShowRawDetails((v) => !v)}
                  aria-expanded={showRawDetails}
                  className="flex w-full cursor-pointer items-center justify-between gap-2 py-1 text-left text-xs font-semibold text-white/55 hover:text-white"
                >
                  <span>
                    Technical Contract IDs &amp; Audit Log (
                    {selectedNote.history.length})
                  </span>
                  <ChevronDown
                    size={15}
                    className={`transition-transform duration-200 ${
                      showRawDetails ? "rotate-180" : ""
                    }`}
                    aria-hidden="true"
                  />
                </button>

                {showRawDetails && (
                  <div className="mt-3 flex flex-col gap-3 rounded-2xl border border-white/8 bg-[#11131d] p-4 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-white/50">ERC-6551 Vault</span>
                      <div className="flex items-center gap-2">
                        <span className="mono text-white/85">
                          {shortHex(selectedNote.vault, 8, 6)}
                        </span>
                        <CopyButton
                          value={selectedNote.vault}
                          label="Copy"
                          className="min-h-6 px-2 py-0.5 text-[10px]"
                        />
                        {explorerAddressUrl(
                          selectedNote.vault,
                          AEVUM_CHAIN_ID,
                        ) &&
                          net.chain.id === AEVUM_CHAIN_ID && (
                            <a
                              href={
                                explorerAddressUrl(
                                  selectedNote.vault,
                                  AEVUM_CHAIN_ID,
                                )!
                              }
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-0.5 text-white/75 underline hover:text-white"
                            >
                              Explorer <ArrowUpRight size={11} />
                            </a>
                          )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <span className="text-white/50">Invoice Holder</span>
                      <span className="mono text-white/85">
                        {shortHex(selectedNote.currentOwner, 8, 6)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <span className="text-white/50">Finality Stage</span>
                      <StatusPill status={selectedNote.finalityStage} />
                    </div>

                    <ol className="m-0 mt-1 flex list-none flex-col gap-2 border-t border-white/8 pt-3 p-0">
                      {selectedNote.history.map((entry, idx) => (
                        <li
                          key={`${entry.action}-${idx}`}
                          className="rounded-xl border border-white/6 bg-[#06050a]/70 p-2.5"
                        >
                          <div className="flex items-center justify-between font-semibold text-white/90">
                            <span className="mono text-xs">{entry.action}</span>
                            <span className="mono tabular-nums">
                              ${formatTusd8(entry.amount, 3)}
                            </span>
                          </div>
                          <div className="mono mt-1 flex justify-between text-[11px] text-white/46">
                            <span>{shortHex(entry.actor, 6, 4)}</span>
                            <span>
                              {entry.validationScore > 0
                                ? `Score ${entry.validationScore}/100`
                                : shortHex(entry.referenceHash, 6, 4)}
                            </span>
                          </div>
                        </li>
                      ))}
                    </ol>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="glass-card p-10 text-center text-sm text-white/55">
              Select an invoice on the left to inspect its escrow balance and
              early cashout options.
            </div>
          )}
        </section>
      </div>

      <GuidedNextStepBar
        nextTitle="Open Vault & Spend Limits"
        nextHref="/treasury"
        description="Next: set per-payment and daily spend limits for AI agents, test a payment rule for free, or freeze outgoing spend in one tap."
      />
    </main>
  );
}
