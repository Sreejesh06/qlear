"use client";

import { authorizationWindow, receiveWithAuthorizationTypes, tusd8Domain } from "@qlear/sdk/tusd8";
import { useCallback, useEffect, useState } from "react";
import { keccak256, toBytes, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { useAccount, useConfig } from "wagmi";
import { waitForTransactionReceipt, writeContract } from "wagmi/actions";
import { ExternalLinkIcon, RefreshIcon } from "@/components/Icons";
import { StatusPill, type SemanticStatus } from "@/components/StatusPill";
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

async function classifyFinalityStage(
  resolvedAt: bigint,
  virtualBatch: number | null,
  verifiedBatch: number | null,
): Promise<SemanticStatus> {
  if (resolvedAt === 0n) return "Sequenced";
  // Check live batch number on Aevum RPC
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
    if (verifiedBatch !== null && headBatch !== null && verifiedBatch >= headBatch - 2) {
      return "Abelian ZK-Verified";
    }
    if (virtualBatch !== null && verifiedBatch !== null && virtualBatch >= verifiedBatch) {
      return "Virtual Batch";
    }
  } catch {
    // Fallback to telemetry snapshot
  }
  if (verifiedBatch !== null && verifiedBatch > 0) return "Abelian ZK-Verified";
  return "Sequenced";
}

export default function SLANotesAndFactoringPage() {
  const { net, deployments, relayStatus, telemetry } = useNetwork();
  const { bundle, recordSessionTreasury } = useSessionKeys();
  const { address: walletAddr, isConnected, chainId: walletChainId } = useAccount();
  const wagmiConfig = useConfig();

  const [notes, setNotes] = useState<HydratedNote[]>([]);
  const [selectedNoteId, setSelectedNoteId] = useState<bigint | null>(null);
  const [loading, setLoading] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<{
    kind: "good" | "bad";
    text: string;
    txHash?: Hex;
  } | null>(null);
  const [customFactorPrice, setCustomFactorPrice] = useState("0.198");

  const loadNotes = useCallback(async () => {
    if (!deployments.slaNote) {
      setNotes([]);
      return;
    }
    setLoading(true);
    try {
      const client = createBrowserPublicClient(net.chain.id);
      const total = await client.readContract({
        address: deployments.slaNote,
        abi: qlearSlaNoteAbi,
        functionName: "totalNotes",
      });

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

      setNotes(loaded);
      if (loaded.length > 0 && selectedNoteId === null) {
        setSelectedNoteId(loaded[0].noteId);
      }
    } catch {
      setNotes([]);
    } finally {
      setLoading(false);
    }
  }, [
    deployments.slaNote,
    deployments.tusd8,
    net.chain.id,
    selectedNoteId,
    telemetry.verifiedBatch,
    telemetry.virtualBatch,
  ]);

  useEffect(() => {
    void loadNotes();
  }, [loadNotes]);

  const selectedNote =
    notes.find((n) => n.noteId === selectedNoteId) ?? notes[0] ?? null;

  useEffect(() => {
    if (selectedNote && selectedNote.status === 1) {
      const discounted = (selectedNote.amount * 99n) / 100n;
      setCustomFactorPrice(formatTusd8(discounted, 3).replace(/,/g, ""));
    }
  }, [selectedNote]);

  /** Mint a fresh 0.20 tUSD8 Funded SLA Note ready for Receivable Factoring demonstration */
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
        const code = await client.getCode({ address: activeTreasury }).catch(() => undefined);
        const owner = code && code !== "0x"
          ? await client
              .readContract({
                address: activeTreasury,
                abi: qlearHybridTreasuryAbi,
                functionName: "owner",
              })
              .catch(() => null)
          : null;
        if (!owner || owner.toLowerCase() !== bundle.cfoOwner.address.toLowerCase()) {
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
          throw new Error(provJson.error ?? "Failed to provision session treasury.");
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
      if (bal < 300_000n) {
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
            value: 1_000_000n,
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
            amount: "1000000",
            validAfter: validAfter.toString(),
            validBefore: validBefore.toString(),
            signature: sig,
          }),
        });
        const depJson = (await depRes.json()) as { hash?: Hex; error?: string };
        if (!depRes.ok || !depJson.hash) {
          throw new Error(depJson.error ?? "Failed to deposit tUSD8 into treasury.");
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
          args: [bundle.agentSession.address, 500_000n, 2_000_000n, validUntil, 80, 3],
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
      const amount = 200_000n; // 0.20 tUSD8 (6 decimals)
      const validator = (relayStatus.relayerAddress ?? bundle.cfoOwner.address) as Address;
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
        throw new Error(openJson.error ?? "Failed to mint funded SLA Note.");
      }

      setSelectedNoteId(BigInt(openJson.noteId));
      setActionMessage({
        kind: "good",
        text: `Minted SLA Note #${openJson.noteId} with 0.20 tUSD8 locked in ERC-6551 Vault ${shortHex(openJson.vault, 8, 6)}. Ready for 1-Click Receivable Factoring.`,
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
          `Factor purchase price must be > 0 and <= face value (${formatTusd8(note.amount)} tUSD8).`,
        );
      }

      // If connected browser wallet owns the Note directly on target chain, call factorNote directly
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
        await waitForTransactionReceipt(wagmiConfig, { hash, chainId: net.chain.id });
        setActionMessage({
          kind: "good",
          text: `Factored SLA Note #${note.noteId.toString()} for ${formatTusd8(priceRaw, 3)} tUSD8.`,
          txHash: hash,
        });
        await loadNotes();
        return;
      }

      // 1-Click Institutional Factor Desk execution via EIP-3009 factorNoteWithAuthorization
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
        purchasePriceRaw?: string;
        error?: string;
      };
      if (!res.ok || !json.hash) {
        throw new Error(json.error ?? "Receivable factoring failed.");
      }

      setActionMessage({
        kind: "good",
        text: `Factored SLA Note #${note.noteId.toString()} in 1 tx: Factor ${shortHex(json.factor, 6, 4)} paid ${formatTusd8(priceRaw, 3)} tUSD8 immediately to vendor; full ${formatTusd8(note.amount)} tUSD8 escrow remains locked in ERC-6551 Vault until ERC-8004 validation.`,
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
      const delivRes = await fetch(`/api/x402/market-intel?chainId=${net.chain.id}`, {
        headers: {
          "X-Payment-Note": note.noteId.toString(),
          "X-Payment-Chain": String(net.chain.id),
        },
        cache: "no-store",
      });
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
        throw new Error(valJson.error ?? "ERC-8004 validation settlement failed.");
      }

      setActionMessage({
        kind: "good",
        text: `ERC-8004 scored ${valJson.verdict?.score ?? 100}/100: ERC-6551 Vault settled ${formatTusd8(note.amount)} tUSD8 directly to current Note holder ${shortHex(note.currentOwner, 8, 6)}.`,
        txHash: valJson.hash,
      });
      await loadNotes();
    } catch (err) {
      setActionMessage({ kind: "bad", text: explainError(err) });
    } finally {
      setBusyAction(null);
    }
  }

  function statusPillForNote(status: number): SemanticStatus {
    if (status === 1) return "Funded in ERC-6551 Vault";
    if (status === 2) return "Validated & Settled";
    if (status === 3) return "Auto-Chargeback Refunded";
    return "Sequenced";
  }

  return (
    <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8 flex flex-col gap-6">
      <section className="ledger-card p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="max-w-2xl">
            <div className="text-xs font-semibold uppercase tracking-wider text-blue-700">
              ERC-721 + ERC-6551 Programmable Receivables
            </div>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-950">
              SLA Clearing Notes &amp; Receivable Factoring Desk
            </h1>
            <p className="mt-1.5 text-sm text-slate-600">
              Every invoice or <code className="mono">x402</code> agent order mints an{" "}
              <code className="mono">ERC-721</code> SLA Note owning a deterministic{" "}
              <code className="mono">ERC-6551</code> Token-Bound Vault. Vendors waiting on delivery validation can factor funded Notes for immediate working capital; upon passing{" "}
              <code className="mono">ERC-8004</code> validation, principal settles to <code className="mono">ownerOf(noteId)</code>.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {relayStatus.enabled && (
              <button
                type="button"
                disabled={Boolean(busyAction)}
                onClick={() => void handleMintReceivableNote()}
                className="btn-primary text-xs"
              >
                {busyAction === "mint"
                  ? "Minting Funded Note..."
                  : "+ Open 0.20 tUSD8 SLA Note"}
              </button>
            )}
            <button
              type="button"
              disabled={loading}
              onClick={() => void loadNotes()}
              className="btn-secondary text-xs"
            >
              <RefreshIcon size={13} />
              <span>{loading ? "Refreshing..." : "Refresh Ledger"}</span>
            </button>
          </div>
        </div>
      </section>

      {actionMessage && (
        <div
          role={actionMessage.kind === "bad" ? "alert" : "status"}
          className={`rounded-lg border p-4 text-xs sm:text-sm flex flex-wrap items-center justify-between gap-3 ${
            actionMessage.kind === "good"
              ? "border-emerald-300 bg-emerald-50 text-emerald-950"
              : "border-red-300 bg-red-50 text-red-950"
          }`}
        >
          <span>{actionMessage.text}</span>
          {actionMessage.txHash && (
            <span className="mono text-xs font-semibold tabular-nums">
              {explorerTxUrl(actionMessage.txHash, net.chain.id) ? (
                <a
                  href={explorerTxUrl(actionMessage.txHash, net.chain.id)!}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 underline"
                >
                  {shortHex(actionMessage.txHash, 8, 6)}
                  <ExternalLinkIcon size={11} />
                </a>
              ) : (
                <span>Tx: {shortHex(actionMessage.txHash, 10, 8)}</span>
              )}
            </span>
          )}
        </div>
      )}

      {/* Notes Table + Selected Note Inspector */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="ledger-card lg:col-span-7 overflow-hidden">
          <div className="border-b border-slate-200 px-5 py-3.5 flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-950">
              Minted SLA Clearing Notes ({notes.length})
            </h2>
            <span className="mono text-xs text-slate-500 tabular-nums">
              {deployments.slaNote
                ? shortHex(deployments.slaNote, 8, 6)
                : "QlearSLANote not deployed"}
            </span>
          </div>

          {notes.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              {deployments.slaNote
                ? "No SLA Notes minted yet on this network. Click '+ Open 0.20 tUSD8 SLA Note' above or run the 3-Act Theatre on Overview."
                : `QlearSLANote is not deployed on ${net.label}. Run 'make fork && make deploy-fork' or switch networks.`}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                    <th className="px-2.5 py-2.5">Note</th>
                    <th className="px-2.5 py-2.5">Payee</th>
                    <th className="px-2.5 py-2.5 text-right">tUSD8</th>
                    <th className="px-2.5 py-2.5">Clearing Status</th>
                    <th className="px-2.5 py-2.5 text-right">ERC-8004</th>
                  </tr>
                </thead>
                <tbody>
                  {notes.map((n) => {
                    const selected = selectedNote?.noteId === n.noteId;
                    return (
                      <tr
                        key={n.noteId.toString()}
                        onClick={() => setSelectedNoteId(n.noteId)}
                        className={`cursor-pointer border-b border-slate-100 transition-colors ${
                          selected ? "bg-blue-50/70" : "hover:bg-slate-50"
                        }`}
                      >
                        <td className="px-2.5 py-3 mono font-bold text-slate-950 tabular-nums whitespace-nowrap">
                          #{n.noteId.toString()}
                          {n.factored && (
                            <span className="ml-1 rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-800">
                              Factored
                            </span>
                          )}
                        </td>
                        <td className="px-2.5 py-3 mono text-slate-800 whitespace-nowrap">
                          {n.payeeHandle}
                        </td>
                        <td className="px-2.5 py-3 text-right mono font-semibold text-slate-950 tabular-nums whitespace-nowrap">
                          {formatTusd8(n.amount)}
                        </td>
                        <td className="px-2.5 py-3 whitespace-nowrap">
                          <StatusPill status={statusPillForNote(n.status)} />
                        </td>
                        <td className="px-2.5 py-3 text-right mono tabular-nums text-slate-700 whitespace-nowrap">
                          <div>
                            {n.status === 1
                              ? `>= ${n.minValidationScore}/100`
                              : `${n.finalScore}/100`}
                          </div>
                          <div className="text-[10px] text-slate-500">
                            {n.finalityStage}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Right Column: Deterministic ERC-6551 Vault & Receivable Factoring Desk */}
        <section className="ledger-card lg:col-span-5 p-5 flex flex-col gap-4">
          {selectedNote ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    SLA Clearing Note #{selectedNote.noteId.toString()}
                  </div>
                  <div className="mt-0.5 mono text-lg font-bold text-slate-950 tabular-nums">
                    {formatTusd8(selectedNote.amount)} tUSD8
                  </div>
                </div>
                <StatusPill status={statusPillForNote(selectedNote.status)} />
              </div>

              <dl className="grid grid-cols-1 gap-2 text-xs">
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500">ERC-6551 Token-Bound Vault</dt>
                  <dd className="mono font-semibold text-slate-900 tabular-nums">
                    {explorerAddressUrl(selectedNote.vault, AEVUM_CHAIN_ID) &&
                    net.chain.id === AEVUM_CHAIN_ID ? (
                      <a
                        href={explorerAddressUrl(selectedNote.vault, AEVUM_CHAIN_ID)!}
                        target="_blank"
                        rel="noreferrer"
                        className="text-blue-700 hover:underline"
                      >
                        {shortHex(selectedNote.vault, 8, 6)}
                      </a>
                    ) : (
                      shortHex(selectedNote.vault, 8, 6)
                    )}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500">Live Vault tUSD8 Balance</dt>
                  <dd className="mono font-bold text-slate-950 tabular-nums">
                    {formatTusd8(selectedNote.vaultBalance)} tUSD8
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500">Initial Verified Vendor</dt>
                  <dd className="mono text-slate-800 tabular-nums">
                    {selectedNote.payeeHandle} ({shortHex(selectedNote.initialVendor, 6, 4)})
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500">Current Note Holder (ownerOf)</dt>
                  <dd className="mono font-semibold text-slate-900 tabular-nums">
                    {shortHex(selectedNote.currentOwner, 8, 6)}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500">Chargeback Refund Treasury</dt>
                  <dd className="mono text-slate-800 tabular-nums">
                    {shortHex(selectedNote.refundRecipient, 8, 6)}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500">ERC-8004 Request Hash</dt>
                  <dd className="mono text-slate-700 tabular-nums">
                    {shortHex(selectedNote.requestHash, 10, 6)}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-slate-500">Abelian Finality Stage</dt>
                  <dd>
                    <StatusPill status={selectedNote.finalityStage} />
                  </dd>
                </div>
              </dl>

              {/* Interactive 1-Click Receivable Factoring Box */}
              <div className="ledger-panel p-3.5 flex flex-col gap-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-950">
                    1-Click Receivable Factoring (factorNote)
                  </span>
                  <span className="mono text-[11px] text-slate-600">EIP-3009 / ERC-721</span>
                </div>

                {selectedNote.status === 1 ? (
                  <>
                    <p className="text-xs text-slate-600">
                      Assign this funded Note NFT to an institutional liquidity factor at a discount. The vendor receives immediate{" "}
                      <code className="mono">tUSD8</code>; the locked escrow inside the{" "}
                      <code className="mono">ERC-6551</code> vault settles directly to the factor once{" "}
                      <code className="mono">ERC-8004</code> validates delivery.
                    </p>

                    {!selectedNote.factored ? (
                      <div className="flex flex-col gap-2">
                        <label className="text-xs font-medium text-slate-700">
                          Factor Purchase Price (tUSD8, 6 dec)
                          <input
                            type="text"
                            value={customFactorPrice}
                            onChange={(e) => setCustomFactorPrice(e.target.value)}
                            className="input-ledger mono mt-1 tabular-nums"
                          />
                        </label>
                        <button
                          type="button"
                          disabled={Boolean(busyAction) || !relayStatus.enabled}
                          onClick={() => void handleFactorNote(selectedNote)}
                          className="btn-primary w-full text-xs"
                        >
                          {busyAction === "factor"
                            ? "Executing Atomic Receivable Factoring..."
                            : `Factor Note #${selectedNote.noteId.toString()} for ${customFactorPrice} tUSD8`}
                        </button>
                      </div>
                    ) : (
                      <div className="rounded border border-indigo-200 bg-indigo-50 p-2.5 text-xs text-indigo-950">
                        <strong>Already Factored:</strong> Sold to{" "}
                        <span className="mono">{shortHex(selectedNote.factoredTo, 8, 6)}</span> for{" "}
                        <strong className="mono tabular-nums">
                          {formatTusd8(selectedNote.factorPurchasePrice, 3)} tUSD8
                        </strong>
                        . Click below to run <code className="mono">ERC-8004</code> validation and settle full face value (
                        <span className="mono">{formatTusd8(selectedNote.amount)} tUSD8</span>) to the factor.
                      </div>
                    )}

                    <button
                      type="button"
                      disabled={Boolean(busyAction) || !relayStatus.enabled}
                      onClick={() => void handleValidateAndSettleNote(selectedNote)}
                      className="btn-secondary w-full text-xs"
                    >
                      {busyAction === "settle"
                        ? "Submitting ERC-8004 Validation..."
                        : `Validate (100/100) & Settle ${formatTusd8(selectedNote.amount)} tUSD8 to Note Holder`}
                    </button>
                  </>
                ) : (
                  <p className="text-xs text-slate-600">
                    This Note is already finalized (
                    <strong>
                      {selectedNote.status === 2
                        ? "Validated & Settled"
                        : "Auto-Chargeback Refunded"}
                    </strong>
                    ). Open a new 0.20 tUSD8 SLA Note above to run live 1-click receivable factoring.
                  </p>
                )}
              </div>

              {/* Immutable ERC-6551 Vault History Log */}
              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-slate-600 mb-2">
                  ERC-6551 Vault Audit History ({selectedNote.history.length})
                </div>
                <div className="flex flex-col gap-2">
                  {selectedNote.history.map((entry, idx) => (
                    <div
                      key={`${entry.action}-${idx}`}
                      className="rounded-md border border-slate-200 bg-white p-2.5 text-xs"
                    >
                      <div className="flex items-center justify-between font-semibold text-slate-900">
                        <span className="mono">{entry.action}</span>
                        <span className="mono tabular-nums">
                          {formatTusd8(entry.amount, 3)} tUSD8
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap justify-between gap-2 text-[11px] text-slate-500 mono tabular-nums">
                        <span>Actor: {shortHex(entry.actor, 6, 4)}</span>
                        <span>
                          {entry.validationScore > 0
                            ? `Score: ${entry.validationScore}/100`
                            : `Ref: ${shortHex(entry.referenceHash, 6, 4)}`}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </>
          ) : (
            <div className="py-10 text-center text-xs text-slate-500">
              Select a minted SLA Clearing Note to inspect its deterministic ERC-6551 Token-Bound Vault and Receivable Factoring controls.
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
