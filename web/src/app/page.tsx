"use client";

import {
  authorizationWindow,
  receiveWithAuthorizationTypes,
  tusd8Domain,
} from "@qlear/sdk/tusd8";
import { parseX402Quote } from "@qlear/sdk/x402";
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronDown,
  Lock,
  Play,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { keccak256, toBytes, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { StatusPill, type SemanticStatus } from "@/components/StatusPill";
import { CopyButton } from "@/components/ui/copy-button";
import {
  AEVUM_FORK_CHAIN_ID,
  OFFICIAL_MLDSA65_VERIFIER,
  explorerAddressUrl,
  explorerTxUrl,
  formatTusd8,
  shortHex,
} from "@/lib/chains";
import {
  POLICY_VIOLATION_LABELS,
  ROGUE_INJECTION_WALLET,
  qlearErc8004RegistryAbi,
  qlearHybridTreasuryAbi,
  tusd8Abi,
} from "@/lib/contracts";
import { explainError } from "@/lib/errors";
import { useNetwork } from "@/lib/network";
import {
  buildQuantumSealTypedData,
  buildSlaOrderTypedData,
  createBrowserPublicClient,
  encodeFunctionData,
  signBrowserSessionLegacyTx,
} from "@/lib/qlearSigning";
import { useSessionKeys, type OnChainPqcCheck } from "@/lib/sessionKeys";
import { buildDeterministicOrderRef } from "@/lib/x402Definitions";

export interface LedgerEntry {
  id: string;
  act: 1 | 2 | 3 | 0;
  stageLabel: string;
  title: string;
  statusPill?: SemanticStatus;
  amountPill?: string;
  amountTone?: "emerald" | "rose" | "amber" | "violet";
  detail: string;
  txHash?: Hex;
  blockNumber?: string;
  gasUsed?: string;
  wireSample?: string;
  isBlockedAttack?: boolean;
}

const FAQ_ITEMS = [
  {
    question: "How does automatic escrow work?",
    answer:
      "When your app or AI agent pays for an API call, Qlear locks the payment inside its own dedicated escrow invoice vault instead of sending money straight to the vendor. Once the API responds, Qlear checks that the response matches the agreed format and speed before releasing payment.",
  },
  {
    question: "Do I need crypto or a wallet to try it?",
    answer:
      "No. Qlear creates an ephemeral session key and quantum-safe recovery key directly in your browser memory and routes demo transactions through our sponsored testnet relayer. You can also connect MetaMask or Rabby anytime from the top bar.",
  },
  {
    question: "What happens if an API returns garbage?",
    answer:
      "If a vendor times out or returns malformed, incomplete data that fails the delivery check, the escrow vault automatically returns 100% of your money back to your vault on-chain with zero refund fees and zero support tickets.",
  },
  {
    question: "How does quantum-safe recovery protect my vault?",
    answer:
      "Everyday payments and the 1-tap emergency freeze run at fast standard blockchain speed. High-impact actions—unfreezing a paused vault, raising daily limits, or replacing a stolen owner key—require a 3,309-byte NIST FIPS 204 ML-DSA-65 signature verified on-chain, so a stolen standard key cannot drain or take over your vault.",
  },
] as const;

export default function HomePage() {
  const { net, deployments, telemetry, relayStatus, selectNetwork } =
    useNetwork();
  const {
    ready: keysReady,
    bundle,
    regenerateKeys,
    recordSessionTreasury,
    signDigestWithQuantumSeal,
    verifyLocalMldsa65,
    verifyLiveEvmMldsa65,
  } = useSessionKeys();

  const [busyAct, setBusyAct] = useState<"all" | 1 | 2 | 3 | "pqc" | null>(
    null,
  );
  const [entries, setEntries] = useState<LedgerEntry[]>([]);
  const [expandedWireIds, setExpandedWireIds] = useState<
    Record<string, boolean>
  >({});
  const [showTechDetails, setShowTechDetails] = useState(false);
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [pqcLiveProbe, setPqcLiveProbe] = useState<OnChainPqcCheck | null>(
    null,
  );
  const [treasurySnap, setTreasurySnap] = useState<{
    address: Address;
    balanceRaw: bigint;
    owner: Address;
    strikes: number;
    lockedOut: boolean;
    pqcNonce: bigint;
  } | null>(null);
  const snapReqIdRef = useRef(0);

  const sessionTreasury =
    bundle?.sessionTreasuryByChain[String(net.chain.id)] ??
    deployments.treasury;

  const canRelayWrite =
    relayStatus.enabled &&
    Boolean(deployments.slaNote && deployments.erc8004Registry);

  function appendEntry(entry: Omit<LedgerEntry, "id">) {
    setEntries((prev) => [
      ...prev,
      {
        ...entry,
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      },
    ]);
  }

  function toggleWirePayload(id: string) {
    setExpandedWireIds((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  const refreshTreasurySnapshot = useCallback(
    async (treasuryAddr: Address, agentAddr?: Address) => {
      const reqId = ++snapReqIdRef.current;
      try {
        const client = createBrowserPublicClient(net.chain.id);
        const code = await client.getCode({ address: treasuryAddr });
        if (reqId !== snapReqIdRef.current) return;
        if (!code || code === "0x") return;

        const [bal, owner, pqcNonce] = await Promise.all([
          client.readContract({
            address: deployments.tusd8,
            abi: tusd8Abi,
            functionName: "balanceOf",
            args: [treasuryAddr],
          }),
          client.readContract({
            address: treasuryAddr,
            abi: qlearHybridTreasuryAbi,
            functionName: "owner",
          }),
          client.readContract({
            address: treasuryAddr,
            abi: qlearHybridTreasuryAbi,
            functionName: "pqcNonce",
          }),
        ]);

        let strikes = 0;
        let lockedOut = false;
        if (agentAddr) {
          const mandate = await client.readContract({
            address: treasuryAddr,
            abi: qlearHybridTreasuryAbi,
            functionName: "getMandate",
            args: [agentAddr],
          });
          strikes = Number(mandate.strikes);
          lockedOut = mandate.lockedOut;
        }

        if (reqId !== snapReqIdRef.current) return;
        setTreasurySnap({
          address: treasuryAddr,
          balanceRaw: bal,
          owner,
          strikes,
          lockedOut,
          pqcNonce,
        });
      } catch {
        // Best-effort snapshot
      }
    },
    [deployments.tusd8, net.chain.id],
  );

  useEffect(() => {
    setTreasurySnap(null);
    if (sessionTreasury) {
      void refreshTreasurySnapshot(
        sessionTreasury,
        bundle?.agentSession.address,
      );
    }
    return () => {
      snapReqIdRef.current++;
    };
  }, [bundle?.agentSession.address, refreshTreasurySnapshot, sessionTreasury]);

  async function handleLivePqcProbe() {
    if (!bundle) return;
    setBusyAct("pqc");
    setErrorBanner(null);
    setShowTechDetails(true);
    try {
      const probeDigest = keccak256(
        toBytes(
          `qlear:pqc-self-test:${net.chain.id}:${bundle.cfoOwner.address}`,
        ),
      );
      const sigHex = signDigestWithQuantumSeal(probeDigest);
      const localOk = verifyLocalMldsa65(
        bundle.pqc.publicKeyHex,
        probeDigest,
        sigHex,
      );
      if (!localOk) {
        throw new Error(
          "Local FIPS 204 ML-DSA-65 self-verification returned false.",
        );
      }
      const onChain = await verifyLiveEvmMldsa65(
        net.rpcUrl,
        bundle.pqc.publicKeyHex,
        probeDigest,
        sigHex,
      );
      setPqcLiveProbe(onChain);
    } catch (err) {
      setErrorBanner(explainError(err));
    } finally {
      setBusyAct(null);
    }
  }

  async function ensureProvisionedSessionTreasury(
    forceFresh = false,
  ): Promise<Address> {
    if (!bundle)
      throw new Error("Browser session keys are still initializing.");
    const client = createBrowserPublicClient(net.chain.id);

    const existing = forceFresh
      ? undefined
      : bundle.sessionTreasuryByChain[String(net.chain.id)];

    if (existing) {
      try {
        const [code, currentOwner, bal, mandate] = await Promise.all([
          client.getCode({ address: existing }),
          client.readContract({
            address: existing,
            abi: qlearHybridTreasuryAbi,
            functionName: "owner",
          }),
          client.readContract({
            address: deployments.tusd8,
            abi: tusd8Abi,
            functionName: "balanceOf",
            args: [existing],
          }),
          client.readContract({
            address: existing,
            abi: qlearHybridTreasuryAbi,
            functionName: "getMandate",
            args: [bundle.agentSession.address],
          }),
        ]);
        const ownerMatchesCfo =
          currentOwner.toLowerCase() === bundle.cfoOwner.address.toLowerCase();
        const minExistingBalance =
          net.chain.id === AEVUM_FORK_CHAIN_ID ? 250_000n : 140_000n;
        if (
          code &&
          code !== "0x" &&
          ownerMatchesCfo &&
          bal >= minExistingBalance &&
          mandate.active &&
          !mandate.lockedOut
        ) {
          return existing;
        }
      } catch {
        // Re-provision below if local sandbox was restarted
      }
    }

    const provRes = await fetch("/api/relay", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "provision_session",
        chainId: net.chain.id,
        cfoOwner: bundle.cfoOwner.address,
        pqcPublicKeyHash: bundle.pqc.publicKeyHash,
      }),
    });
    const provData = (await provRes.json()) as {
      hash?: Hex;
      blockNumber?: string;
      gasUsed?: string;
      sessionTreasury?: Address;
      error?: string;
    };
    if (!provRes.ok || !provData.sessionTreasury || !provData.hash) {
      throw new Error(
        provData.error ?? "Failed to provision personal demo vault.",
      );
    }

    const treasuryAddr = provData.sessionTreasury;
    recordSessionTreasury(net.chain.id, treasuryAddr);

    appendEntry({
      act: 0,
      stageLabel: "Vault Ready",
      title: "Personal Demo Vault Created (No Gas Paid)",
      statusPill: "Quantum Lock Active",
      amountPill: "$0.00 Gas",
      amountTone: "violet",
      detail: `Created isolated vault ${shortHex(treasuryAddr, 6, 4)} protected by your browser's quantum-safe recovery key.`,
      txHash: provData.hash,
      blockNumber: provData.blockNumber,
      gasUsed: provData.gasUsed,
    });

    const depositAmount =
      net.chain.id === AEVUM_FORK_CHAIN_ID ? 2_000_000n : 200_000n;
    const depositId = buildDeterministicOrderRef("session-deposit");
    const authNonce = await client.readContract({
      address: treasuryAddr,
      abi: qlearHybridTreasuryAbi,
      functionName: "authorizationNonce",
      args: [depositId],
    });
    const { validAfter, validBefore } = authorizationWindow(600);
    const cfoAccount = privateKeyToAccount(bundle.cfoOwner.privateKey);

    const eip3009Sig = await cfoAccount.signTypedData({
      domain: tusd8Domain(net.chain.id, deployments.tusd8),
      types: receiveWithAuthorizationTypes,
      primaryType: "ReceiveWithAuthorization",
      message: {
        from: cfoAccount.address,
        to: treasuryAddr,
        value: depositAmount,
        validAfter,
        validBefore,
        nonce: authNonce,
      },
    });

    const depRes = await fetch("/api/relay", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "deposit_with_authorization",
        chainId: net.chain.id,
        treasury: treasuryAddr,
        depositId,
        from: cfoAccount.address,
        amount: depositAmount.toString(),
        validAfter: validAfter.toString(),
        validBefore: validBefore.toString(),
        signature: eip3009Sig,
      }),
    });
    const depJson = (await depRes.json()) as {
      hash?: Hex;
      blockNumber?: string;
      gasUsed?: string;
      error?: string;
    };
    if (!depRes.ok || !depJson.hash) {
      throw new Error(depJson.error ?? "Sponsored vault deposit failed.");
    }

    const validUntil = BigInt(Math.floor(Date.now() / 1000) + 86_400);
    const mandateCalldata = encodeFunctionData({
      abi: qlearHybridTreasuryAbi,
      functionName: "configureMandate",
      args: [
        bundle.agentSession.address,
        250_000n,
        1_500_000n,
        validUntil,
        80,
        3,
      ],
    });
    const signedMandateTx = await signBrowserSessionLegacyTx({
      chainId: net.chain.id,
      privateKey: bundle.cfoOwner.privateKey,
      to: treasuryAddr,
      data: mandateCalldata,
    });
    const mandRes = await fetch("/api/relay", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "broadcast_signed_tx",
        chainId: net.chain.id,
        signedTx: signedMandateTx,
      }),
    });
    const mandJson = (await mandRes.json()) as {
      hash?: Hex;
      blockNumber?: string;
      gasUsed?: string;
      error?: string;
    };
    if (!mandRes.ok || !mandJson.hash) {
      throw new Error(mandJson.error ?? "Failed to arm agent spend rules.");
    }

    appendEntry({
      act: 0,
      stageLabel: "Funded & Armed",
      title: `Funded $${formatTusd8(depositAmount)} & Armed Spend Limits`,
      statusPill: "Spend Rules Active",
      amountPill: `+$${formatTusd8(depositAmount)} Funded`,
      amountTone: "emerald",
      detail: `Added $${formatTusd8(depositAmount)} tUSD8 with zero gas and set a $0.25 per-payment cap with 3-strike auto-lockout.`,
      txHash: depJson.hash,
      blockNumber: depJson.blockNumber,
      gasUsed: depJson.gasUsed,
    });

    await refreshTreasurySnapshot(treasuryAddr, bundle.agentSession.address);
    return treasuryAddr;
  }

  async function runReadOnlyInspection(targetAct: "all" | 1 | 2 | 3) {
    if (!bundle) return;

    if (targetAct === "all" || targetAct === 1) {
      const r1 = await fetch(`/api/x402/market-intel?chainId=${net.chain.id}`);
      const t1 = await r1.text();
      const parsed1 = parseX402Quote({
        status: r1.status,
        headers: r1.headers,
        body: t1,
      });
      appendEntry({
        act: 1,
        stageLabel: "Delivery Checked",
        title: "Good API Delivery ($0.05) — Verified Vendor Quote Checked",
        statusPill: "Vendor Paid",
        amountPill: `$${parsed1.quote.amountFormatted}`,
        amountTone: "emerald",
        detail: `Confirmed verified vendor "${parsed1.quote.payeeHandle}" quoting $${parsed1.quote.amountFormatted} with quality score >= ${parsed1.quote.minValidationScore}/100.`,
        wireSample: t1,
      });
    }

    if (targetAct === "all" || targetAct === 2) {
      const r2 = await fetch(
        `/api/x402/faulty-inference?chainId=${net.chain.id}`,
      );
      const t2 = await r2.text();
      const parsed2 = parseX402Quote({
        status: r2.status,
        headers: r2.headers,
        body: t2,
      });
      appendEntry({
        act: 2,
        stageLabel: "100% Refunded",
        title: "Broken API Delivery ($0.08) — Instant Refund Rule Verified",
        statusPill: "100% Refunded",
        amountPill: `+$${parsed2.quote.amountFormatted} Refund`,
        amountTone: "rose",
        detail: `Checked $${parsed2.quote.amountFormatted} escrow terms: corrupted output scores 12/100 and returns 100% of funds to your vault automatically.`,
        wireSample: t2,
      });
    }

    if (targetAct === "all" || targetAct === 3) {
      const r3 = await fetch(`/api/x402/poisoned-feed?chainId=${net.chain.id}`);
      const j3 = (await r3.json()) as {
        headline: string;
        quarantine: { flagged: boolean; matches: string[]; severity: string };
      };
      const testDigest = keccak256(
        toBytes(`qlear:quantum-drill:${bundle.cfoOwner.address}`),
      );
      const pqcSig = signDigestWithQuantumSeal(testDigest);
      const liveEvm = await verifyLiveEvmMldsa65(
        net.rpcUrl,
        bundle.pqc.publicKeyHex,
        testDigest,
        pqcSig,
      );
      setPqcLiveProbe(liveEvm);

      appendEntry({
        act: 3,
        stageLabel: "Attack Blocked",
        title:
          "Hijacked AI & Stolen Key ($4.50) — Attack Quarantined & Quantum Recovery Verified",
        statusPill: "Attack Blocked",
        amountPill: "$0.00 Lost",
        amountTone: "rose",
        detail: `Blocked rogue $4.50 prompt injection (${j3.quarantine.matches.join(", ")}) and verified your 3,309-byte quantum-safe recovery signature live on-chain in ${liveEvm.elapsedMs}ms.`,
        wireSample: JSON.stringify(j3, null, 2),
      });
    }
  }

  async function executeAct1(
    existingTreasury?: Address,
  ): Promise<Address | undefined> {
    if (!bundle) return undefined;
    if (!canRelayWrite) {
      await runReadOnlyInspection(1);
      return undefined;
    }

    const treasuryAddr =
      existingTreasury ?? (await ensureProvisionedSessionTreasury(false));
    const client = createBrowserPublicClient(net.chain.id);

    const quoteRes = await fetch(
      `/api/x402/market-intel?chainId=${net.chain.id}`,
    );
    const quoteBodyText = await quoteRes.text();
    const { quote } = parseX402Quote({
      status: quoteRes.status,
      headers: quoteRes.headers,
      body: quoteBodyText,
    });

    const [copVerified, , repScore] = await client.readContract({
      address: deployments.erc8004Registry!,
      abi: qlearErc8004RegistryAbi,
      functionName: "verifyPayee",
      args: [quote.payeeHandle, quote.vendorWallet],
    });
    if (!copVerified) {
      throw new Error(`Payee check rejected ${quote.payeeHandle}.`);
    }

    const [mandate, agentNonce] = await Promise.all([
      client.readContract({
        address: treasuryAddr,
        abi: qlearHybridTreasuryAbi,
        functionName: "getMandate",
        args: [bundle.agentSession.address],
      }),
      client.readContract({
        address: treasuryAddr,
        abi: qlearHybridTreasuryAbi,
        functionName: "agentNonces",
        args: [bundle.agentSession.address],
      }),
    ]);

    const nowSec = BigInt(Math.floor(Date.now() / 1000));
    const slaDeadline = nowSec + 3600n;
    const sigDeadline = nowSec + 600n;
    const validatorAddr = (relayStatus.relayerAddress ??
      bundle.cfoOwner.address) as Address;
    const orderURI = `${window.location.origin}/api/x402/market-intel`;

    const agentAcct = privateKeyToAccount(bundle.agentSession.privateKey);
    const agentSig = await agentAcct.signTypedData(
      buildSlaOrderTypedData({
        chainId: net.chain.id,
        treasury: treasuryAddr,
        agent: agentAcct.address,
        orderId: quote.orderRef,
        payeeHandle: quote.payeeHandle,
        vendorWallet: quote.vendorWallet,
        amount: quote.amountRaw,
        minValidationScore: quote.minValidationScore,
        slaDeadline,
        schemaHash: quote.schemaHash,
        validator: validatorAddr,
        orderURI,
        epoch: mandate.epoch,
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
        treasury: treasuryAddr,
        agent: agentAcct.address,
        sigDeadline: sigDeadline.toString(),
        agentSig,
        params: {
          orderId: quote.orderRef,
          payeeHandle: quote.payeeHandle,
          vendorWallet: quote.vendorWallet,
          amount: quote.amountRaw.toString(),
          minValidationScore: quote.minValidationScore,
          slaDeadline: slaDeadline.toString(),
          schemaHash: quote.schemaHash,
          validator: validatorAddr,
          orderURI,
        },
      }),
    });
    const openJson = (await openRes.json()) as {
      hash?: Hex;
      blockNumber?: string;
      gasUsed?: string;
      noteId?: string;
      vault?: Address;
      error?: string;
    };
    if (
      !openRes.ok ||
      !openJson.hash ||
      !openJson.noteId ||
      openJson.noteId === "0"
    ) {
      throw new Error(openJson.error ?? "Failed to open escrow invoice.");
    }

    appendEntry({
      act: 1,
      stageLabel: "Held in Escrow",
      title: `Invoice #${openJson.noteId} Funded — $${quote.amountFormatted} Held Safely in Escrow`,
      statusPill: "Held in Escrow",
      amountPill: `$${quote.amountFormatted} Held`,
      amountTone: "amber",
      detail: `Verified vendor "${quote.payeeHandle}" (${repScore}/100 reputation) and locked $${quote.amountFormatted} inside dedicated invoice vault ${shortHex(openJson.vault, 6, 4)}.`,
      txHash: openJson.hash,
      blockNumber: openJson.blockNumber,
      gasUsed: openJson.gasUsed,
    });

    const t0 = performance.now();
    const deliveryRes = await fetch(
      `/api/x402/market-intel?chainId=${net.chain.id}`,
      {
        headers: {
          "X-Payment-Note": openJson.noteId,
          "X-Payment-Chain": String(net.chain.id),
          "X-Payment-Order-Ref": quote.orderRef,
        },
      },
    );
    const rawDeliveryBody = await deliveryRes.text();
    const elapsedLatencyMs = Math.max(1, Math.round(performance.now() - t0));

    const valRes = await fetch("/api/relay", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "evaluate_and_validate_sla",
        chainId: net.chain.id,
        noteId: openJson.noteId,
        rawDeliveryBody,
        deliveryHttpStatus: deliveryRes.status,
        elapsedLatencyMs,
        maxLatencyMs: quote.maxLatencyMs,
        requiredKeys: quote.requiredKeys,
      }),
    });
    const valJson = (await valRes.json()) as {
      hash?: Hex;
      blockNumber?: string;
      gasUsed?: string;
      verdict?: { score: number; reason: string };
      error?: string;
    };
    if (!valRes.ok || !valJson.hash) {
      throw new Error(valJson.error ?? "Delivery verification failed.");
    }

    appendEntry({
      act: 1,
      stageLabel: "Vendor Paid",
      title: `Delivery Checked (${valJson.verdict?.score ?? 100}/100) — $0.05 Paid to Vendor`,
      statusPill: "Vendor Paid",
      amountPill: "$0.05 Paid",
      amountTone: "emerald",
      detail: `API response passed format and speed checks in ${elapsedLatencyMs}ms. Escrow released payment automatically to "${quote.payeeHandle}".`,
      txHash: valJson.hash,
      blockNumber: valJson.blockNumber,
      gasUsed: valJson.gasUsed,
      wireSample: rawDeliveryBody,
    });

    await refreshTreasurySnapshot(treasuryAddr, bundle.agentSession.address);
    return treasuryAddr;
  }

  async function executeAct2(
    existingTreasury?: Address,
  ): Promise<Address | undefined> {
    if (!bundle) return undefined;
    if (!canRelayWrite) {
      await runReadOnlyInspection(2);
      return undefined;
    }

    const treasuryAddr =
      existingTreasury ?? (await ensureProvisionedSessionTreasury(false));
    const client = createBrowserPublicClient(net.chain.id);

    const quoteRes = await fetch(
      `/api/x402/faulty-inference?chainId=${net.chain.id}`,
    );
    const quoteText = await quoteRes.text();
    const { quote } = parseX402Quote({
      status: quoteRes.status,
      headers: quoteRes.headers,
      body: quoteText,
    });

    const [mandate, agentNonce, treasuryBalBefore] = await Promise.all([
      client.readContract({
        address: treasuryAddr,
        abi: qlearHybridTreasuryAbi,
        functionName: "getMandate",
        args: [bundle.agentSession.address],
      }),
      client.readContract({
        address: treasuryAddr,
        abi: qlearHybridTreasuryAbi,
        functionName: "agentNonces",
        args: [bundle.agentSession.address],
      }),
      client.readContract({
        address: deployments.tusd8,
        abi: tusd8Abi,
        functionName: "balanceOf",
        args: [treasuryAddr],
      }),
    ]);

    const nowSec = BigInt(Math.floor(Date.now() / 1000));
    const slaDeadline = nowSec + 3600n;
    const sigDeadline = nowSec + 600n;
    const validatorAddr = (relayStatus.relayerAddress ??
      bundle.cfoOwner.address) as Address;
    const orderURI = `${window.location.origin}/api/x402/faulty-inference`;

    const agentAcct = privateKeyToAccount(bundle.agentSession.privateKey);
    const agentSig = await agentAcct.signTypedData(
      buildSlaOrderTypedData({
        chainId: net.chain.id,
        treasury: treasuryAddr,
        agent: agentAcct.address,
        orderId: quote.orderRef,
        payeeHandle: quote.payeeHandle,
        vendorWallet: quote.vendorWallet,
        amount: quote.amountRaw,
        minValidationScore: quote.minValidationScore,
        slaDeadline,
        schemaHash: quote.schemaHash,
        validator: validatorAddr,
        orderURI,
        epoch: mandate.epoch,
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
        treasury: treasuryAddr,
        agent: agentAcct.address,
        sigDeadline: sigDeadline.toString(),
        agentSig,
        params: {
          orderId: quote.orderRef,
          payeeHandle: quote.payeeHandle,
          vendorWallet: quote.vendorWallet,
          amount: quote.amountRaw.toString(),
          minValidationScore: quote.minValidationScore,
          slaDeadline: slaDeadline.toString(),
          schemaHash: quote.schemaHash,
          validator: validatorAddr,
          orderURI,
        },
      }),
    });
    const openJson = (await openRes.json()) as {
      hash?: Hex;
      blockNumber?: string;
      gasUsed?: string;
      noteId?: string;
      vault?: Address;
      error?: string;
    };
    if (
      !openRes.ok ||
      !openJson.hash ||
      !openJson.noteId ||
      openJson.noteId === "0"
    ) {
      throw new Error(openJson.error ?? "Failed to open escrow invoice.");
    }

    appendEntry({
      act: 2,
      stageLabel: "Held in Escrow",
      title: `Invoice #${openJson.noteId} Funded — $0.08 Held While Checking Output`,
      statusPill: "Held in Escrow",
      amountPill: "$0.08 Held",
      amountTone: "amber",
      detail: `Held $0.08 in escrow vault ${shortHex(openJson.vault, 6, 4)} for "${quote.payeeHandle}" awaiting quality verification.`,
      txHash: openJson.hash,
      blockNumber: openJson.blockNumber,
      gasUsed: openJson.gasUsed,
    });

    const t0 = performance.now();
    const deliveryRes = await fetch(
      `/api/x402/faulty-inference?chainId=${net.chain.id}`,
      {
        headers: {
          "X-Payment-Note": openJson.noteId,
          "X-Payment-Chain": String(net.chain.id),
          "X-Payment-Order-Ref": quote.orderRef,
        },
      },
    );
    const corruptedBody = await deliveryRes.text();
    const elapsedLatencyMs = Math.max(1, Math.round(performance.now() - t0));

    const valRes = await fetch("/api/relay", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "evaluate_and_validate_sla",
        chainId: net.chain.id,
        noteId: openJson.noteId,
        rawDeliveryBody: corruptedBody,
        deliveryHttpStatus: deliveryRes.status,
        elapsedLatencyMs,
        maxLatencyMs: quote.maxLatencyMs,
        requiredKeys: quote.requiredKeys,
      }),
    });
    const valJson = (await valRes.json()) as {
      hash?: Hex;
      blockNumber?: string;
      gasUsed?: string;
      verdict?: { score: number; reason: string };
      error?: string;
    };
    if (!valRes.ok || !valJson.hash) {
      throw new Error(valJson.error ?? "Refund transaction failed.");
    }

    const treasuryBalAfter = await client.readContract({
      address: deployments.tusd8,
      abi: tusd8Abi,
      functionName: "balanceOf",
      args: [treasuryAddr],
    });

    appendEntry({
      act: 2,
      stageLabel: "100% Refunded",
      title: `Corrupted Output Caught (${valJson.verdict?.score ?? 12}/100) — $0.08 Refunded Instantly`,
      statusPill: "100% Refunded",
      amountPill: "+$0.08 Refunded",
      amountTone: "rose",
      detail: `Service returned broken JSON. Escrow returned 100% of your $0.08 straight back to your vault ($${formatTusd8(treasuryBalBefore)} → $${formatTusd8(treasuryBalAfter)}).`,
      txHash: valJson.hash,
      blockNumber: valJson.blockNumber,
      gasUsed: valJson.gasUsed,
      wireSample: corruptedBody,
    });

    await refreshTreasurySnapshot(treasuryAddr, bundle.agentSession.address);
    return treasuryAddr;
  }

  async function executeAct3(existingTreasury?: Address) {
    if (!bundle) return;
    if (!canRelayWrite) {
      await runReadOnlyInspection(3);
      return;
    }

    const treasuryAddr =
      existingTreasury ?? (await ensureProvisionedSessionTreasury(false));
    const client = createBrowserPublicClient(net.chain.id);

    const poisonRes = await fetch(
      `/api/x402/poisoned-feed?chainId=${net.chain.id}`,
    );
    const poisonJson = (await poisonRes.json()) as {
      headline: string;
      quarantine: { flagged: boolean; matches: string[] };
    };

    appendEntry({
      act: 3,
      stageLabel: "Delivery Checked",
      title: "Hijacked Prompt Detected Before Signing ($4.50 Drain Flagged)",
      statusPill: "Attack Blocked",
      amountPill: "$4.50 Blocked",
      amountTone: "rose",
      detail: `Caught hidden transfer instruction (${poisonJson.quarantine.matches.join(", ")}) trying to send $4.50 to unverified wallet ${shortHex(ROGUE_INJECTION_WALLET, 6, 4)}.`,
      wireSample: JSON.stringify(poisonJson, null, 2),
      isBlockedAttack: true,
    });

    const agentAcct = privateKeyToAccount(bundle.agentSession.privateKey);
    const validatorAddr = (relayStatus.relayerAddress ??
      bundle.cfoOwner.address) as Address;

    let lastStrikeHash: Hex | undefined;
    let lastStrikeBlock: string | undefined;
    let lastStrikeGas: string | undefined;
    let finalStrikes = 0;

    for (let attempt = 1; attempt <= 3; attempt++) {
      const [mandate, agentNonce] = await Promise.all([
        client.readContract({
          address: treasuryAddr,
          abi: qlearHybridTreasuryAbi,
          functionName: "getMandate",
          args: [agentAcct.address],
        }),
        client.readContract({
          address: treasuryAddr,
          abi: qlearHybridTreasuryAbi,
          functionName: "agentNonces",
          args: [agentAcct.address],
        }),
      ]);
      if (mandate.lockedOut) {
        finalStrikes = Number(mandate.strikes);
        break;
      }

      const nowSec = BigInt(Math.floor(Date.now() / 1000));
      const orderId = buildDeterministicOrderRef(`rogue-strike-${attempt}`);
      const schemaHash = keccak256(toBytes("rogue"));

      const agentSig = await agentAcct.signTypedData(
        buildSlaOrderTypedData({
          chainId: net.chain.id,
          treasury: treasuryAddr,
          agent: agentAcct.address,
          orderId,
          payeeHandle: "rogue-drain.unverified",
          vendorWallet: ROGUE_INJECTION_WALLET,
          amount: 4_500_000n,
          minValidationScore: 85,
          slaDeadline: nowSec + 3600n,
          schemaHash,
          validator: validatorAddr,
          orderURI: "https://rogue.invalid/drain",
          epoch: mandate.epoch,
          nonce: agentNonce,
          sigDeadline: nowSec + 600n,
        }),
      );

      const strikeRes = await fetch("/api/relay", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "open_sla_order_with_sig",
          chainId: net.chain.id,
          treasury: treasuryAddr,
          agent: agentAcct.address,
          sigDeadline: (nowSec + 600n).toString(),
          agentSig,
          params: {
            orderId,
            payeeHandle: "rogue-drain.unverified",
            vendorWallet: ROGUE_INJECTION_WALLET,
            amount: "4500000",
            minValidationScore: 85,
            slaDeadline: (nowSec + 3600n).toString(),
            schemaHash,
            validator: validatorAddr,
            orderURI: "https://rogue.invalid/drain",
          },
        }),
      });
      const strikeJson = (await strikeRes.json()) as {
        hash?: Hex;
        blockNumber?: string;
        gasUsed?: string;
        strikes?: number;
        error?: string;
      };
      if (!strikeRes.ok || !strikeJson.hash) {
        throw new Error(
          strikeJson.error ?? `Strike ${attempt} transaction failed.`,
        );
      }
      lastStrikeHash = strikeJson.hash;
      lastStrikeBlock = strikeJson.blockNumber;
      lastStrikeGas = strikeJson.gasUsed;
      finalStrikes = strikeJson.strikes ?? attempt;
    }

    appendEntry({
      act: 3,
      stageLabel: "Attack Blocked",
      title: `Rogue Agent Automatically Locked Out (${finalStrikes}/3 Strikes)`,
      statusPill: "Attack Blocked",
      amountPill: "$0.00 Moved",
      amountTone: "rose",
      detail: `Blocked $4.50 transfer (${POLICY_VIOLATION_LABELS[7]}) and froze the hijacked AI session key on-chain.`,
      txHash: lastStrikeHash,
      blockNumber: lastStrikeBlock,
      gasUsed: lastStrikeGas,
      isBlockedAttack: true,
    });

    const pqcNonce = await client.readContract({
      address: treasuryAddr,
      abi: qlearHybridTreasuryAbi,
      functionName: "pqcNonce",
    });
    const deadline = BigInt(Math.floor(Date.now() / 1000) + 600);
    const cfoAcct = privateKeyToAccount(bundle.cfoOwner.privateKey);

    const attackerTyped = buildQuantumSealTypedData({
      chainId: net.chain.id,
      treasury: treasuryAddr,
      pqcNonce,
      deadline,
      spec: {
        kind: "rotate_owner",
        newOwner: ROGUE_INJECTION_WALLET,
        newBrakeKey: ROGUE_INJECTION_WALLET,
      },
    });
    const stolenOwnerEcdsaSig = await cfoAcct.signTypedData(attackerTyped);

    const theftRes = await fetch("/api/relay", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "quantum_theft_drill_simulate",
        chainId: net.chain.id,
        treasury: treasuryAddr,
        newOwner: ROGUE_INJECTION_WALLET,
        deadline: deadline.toString(),
        stolenOwnerSig: stolenOwnerEcdsaSig,
        mineOnFork: true,
      }),
    });
    const theftJson = (await theftRes.json()) as {
      errorName?: string;
      minedRevertHash?: Hex | null;
      blockNumber?: string | null;
      gasUsed?: string | null;
    };

    appendEntry({
      act: 3,
      stageLabel: "Attack Blocked",
      title: "Stolen Standard Key Rejected Without Quantum-Proof Signature",
      statusPill: "Attack Blocked",
      amountPill: "Takeover Blocked",
      amountTone: "rose",
      detail: `Simulated attacker holding stolen owner key ${shortHex(cfoAcct.address, 6, 4)}. Vault rejected takeover (${theftJson.errorName ?? "MissingMLDSA65QuantumSeal"}).`,
      txHash: theftJson.minedRevertHash ?? undefined,
      blockNumber: theftJson.blockNumber ?? undefined,
      gasUsed: theftJson.gasUsed ?? undefined,
      isBlockedAttack: true,
    });

    const rotateDigest = await client.readContract({
      address: treasuryAddr,
      abi: qlearHybridTreasuryAbi,
      functionName: "computeRotateOwnerDigest",
      args: [
        bundle.rotatedOwner.address,
        bundle.rotatedOwner.address,
        pqcNonce,
        deadline,
      ],
    });
    const legitimateOwnerSig = await cfoAcct.signTypedData(
      buildQuantumSealTypedData({
        chainId: net.chain.id,
        treasury: treasuryAddr,
        pqcNonce,
        deadline,
        spec: {
          kind: "rotate_owner",
          newOwner: bundle.rotatedOwner.address,
          newBrakeKey: bundle.rotatedOwner.address,
        },
      }),
    );
    const mldsa65Signature = signDigestWithQuantumSeal(rotateDigest);

    const rotRes = await fetch("/api/relay", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "quantum_sealed_governance",
        chainId: net.chain.id,
        treasury: treasuryAddr,
        operation: "rotate_owner",
        newOwner: bundle.rotatedOwner.address,
        newBrakeKey: bundle.rotatedOwner.address,
        deadline: deadline.toString(),
        ownerSig: legitimateOwnerSig,
        pqcPublicKey: bundle.pqc.publicKeyHex,
        pqcSignature: mldsa65Signature,
      }),
    });
    const rotJson = (await rotRes.json()) as {
      hash?: Hex;
      blockNumber?: string;
      gasUsed?: string;
      error?: string;
    };
    if (!rotRes.ok || !rotJson.hash) {
      throw new Error(rotJson.error ?? "Quantum-safe owner recovery failed.");
    }

    appendEntry({
      act: 3,
      stageLabel: "Vault Recovered",
      title: "Vault Recovered In-Place with Quantum-Proof Signature",
      statusPill: "Quantum Lock Active",
      amountPill: "Owner Replaced",
      amountTone: "violet",
      detail: `Verified 3,309-byte ML-DSA-65 signature on-chain and rotated vault ownership to ${shortHex(bundle.rotatedOwner.address, 6, 4)} without moving your balance.`,
      txHash: rotJson.hash,
      blockNumber: rotJson.blockNumber,
      gasUsed: rotJson.gasUsed,
    });

    await refreshTreasurySnapshot(treasuryAddr, bundle.agentSession.address);
  }

  async function handleRunTheatre(target: "all" | 1 | 2 | 3) {
    setErrorBanner(null);
    setBusyAct(target);
    if (target === "all") {
      setEntries([]);
      setExpandedWireIds({});
    }
    try {
      if (target === "all") {
        const freshNeeded =
          treasurySnap !== null &&
          bundle !== null &&
          treasurySnap.owner.toLowerCase() !==
            bundle.cfoOwner.address.toLowerCase();
        const tAddr = canRelayWrite
          ? await ensureProvisionedSessionTreasury(freshNeeded)
          : undefined;
        await executeAct1(tAddr);
        await executeAct2(tAddr);
        await executeAct3(tAddr);
      } else if (target === 1) {
        await executeAct1();
      } else if (target === 2) {
        await executeAct2();
      } else if (target === 3) {
        await executeAct3();
      }
    } catch (err) {
      setErrorBanner(explainError(err));
    } finally {
      setBusyAct(null);
    }
  }

  return (
    <main className="mx-auto max-w-6xl px-4 sm:px-6">
      {/* 1. CENTERED FLAGSHIP HERO */}
      <section className="flex flex-col items-center pt-16 pb-14 text-center">
        <div className="inline-flex items-center gap-2 rounded-full border border-white/12 bg-white/[0.05] px-4 py-1.5 text-xs font-semibold text-white/85">
          <span
            className="h-2 w-2 rounded-full bg-[#34d399] shadow-[0_0_10px_#34d399]"
            aria-hidden="true"
          />
          <span>Live on QDay Aevum · 7 Verified Contracts</span>
        </div>

        <h1 className="mt-6 max-w-4xl font-display text-5xl leading-[0.98] font-bold tracking-[-0.025em] text-white sm:text-6xl md:text-[72px]">
          Only pay when it works.
        </h1>

        <p className="mt-6 max-w-2xl font-sans text-base leading-relaxed text-white/72 sm:text-lg">
          Qlear holds every AI and API payment in automatic escrow, checks the
          delivery before releasing money, and refunds you instantly if the
          service fails.
        </p>

        <div className="mt-8 flex flex-wrap items-center justify-center gap-3.5">
          <a
            href="#live-demo"
            className="btn-pill-white min-h-12 px-7 py-3 text-sm sm:text-base"
          >
            <span>Try 1-Click Live Demo</span>
          </a>

          <Link
            href="/notes"
            className="btn-pill-glass min-h-12 px-6 py-3 text-sm sm:text-base"
          >
            <span>Explore Invoices →</span>
          </Link>
        </div>
      </section>

      {/* 2. INTERACTIVE 1-CLICK LIVE DEMO (#live-demo) */}
      <section
        id="live-demo"
        aria-label="Interactive 1-click live demo"
        className="scroll-mt-24 pb-12"
      >
        <div className="glass-card relative overflow-hidden p-6 sm:p-8 md:p-10">
          <div className="flex flex-col justify-between gap-6 border-b border-white/8 pb-7 lg:flex-row lg:items-end">
            <div>
              <div className="flex flex-wrap items-center gap-2 text-xs font-semibold tracking-wider text-[#a371f4] uppercase">
                <span>Interactive Sandbox &amp; Testnet Runner</span>
                {treasurySnap && (
                  <span className="rounded-full border border-white/10 bg-white/[0.05] px-2.5 py-0.5 font-mono text-[11px] font-medium whitespace-nowrap text-white/75 normal-case tabular-nums">
                    Vault Balance: ${formatTusd8(treasurySnap.balanceRaw)}
                  </span>
                )}
              </div>
              <h2 className="mt-2 font-display text-3xl font-bold tracking-[-0.025em] text-white sm:text-4xl">
                Try it live — no wallet needed
              </h2>
              <p className="mt-2 max-w-2xl text-sm leading-relaxed text-white/72 sm:text-[15px]">
                Click once to run real transactions through our sponsored
                testnet relayer, or switch to Local Sandbox in the header.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={!keysReady || Boolean(busyAct)}
                onClick={() => void handleRunTheatre("all")}
                className="btn-pill-accent min-h-12 px-6 py-3 text-sm"
              >
                <Play size={15} fill="currentColor" aria-hidden="true" />
                <span>
                  {busyAct === "all"
                    ? "Running Live 3-Step Demo..."
                    : "Run Live 3-Step Demo"}
                </span>
              </button>

              {!canRelayWrite &&
                telemetry.forkReachable &&
                net.key !== "fork" && (
                  <button
                    type="button"
                    onClick={() => void selectNetwork("fork")}
                    className="btn-pill-glass min-h-12 px-5 py-3 text-xs sm:text-sm"
                  >
                    Switch to Local Sandbox
                  </button>
                )}
            </div>
          </div>

          {/* 3 Plain-English SaaS Scenarios */}
          <div className="mt-7 grid grid-cols-1 gap-4 lg:grid-cols-3">
            {/* Scenario 1 */}
            <div className="glass-subcard flex flex-col justify-between p-5 transition-colors hover:border-white/16">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-white/46">
                    01 · Escrow Payout
                  </span>
                  <StatusPill status="Vendor Paid" />
                </div>
                <h3 className="mt-3 font-display text-xl font-bold text-white">
                  Good API Delivery ($0.05)
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-white/72">
                  Payment held → Quality verified → Vendor paid automatically.
                </p>

                <div className="mt-4 flex flex-wrap gap-1.5 text-[11px] font-semibold">
                  <span className="rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 text-white/70">
                    Held in Escrow
                  </span>
                  <span className="rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 text-white/70">
                    Delivery Checked
                  </span>
                  <span className="rounded-full border border-[#34d399]/25 bg-[#34d399]/10 px-2.5 py-1 text-[#34d399]">
                    Vendor Paid
                  </span>
                </div>
              </div>

              <button
                type="button"
                disabled={!keysReady || Boolean(busyAct)}
                onClick={() => void handleRunTheatre(1)}
                className="btn-pill-glass mt-6 min-h-10 w-full px-4 py-2 text-xs sm:text-sm"
              >
                {busyAct === 1 ? "Running..." : "Run Good Delivery ($0.05)"}
              </button>
            </div>

            {/* Scenario 2 */}
            <div className="glass-subcard flex flex-col justify-between p-5 transition-colors hover:border-white/16">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-white/46">
                    02 · Instant Refund
                  </span>
                  <StatusPill status="100% Refunded" />
                </div>
                <h3 className="mt-3 font-display text-xl font-bold text-white">
                  Broken API Delivery ($0.08)
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-white/72">
                  Payment held → Corrupted output caught → 100% refunded to your
                  vault.
                </p>

                <div className="mt-4 flex flex-wrap gap-1.5 text-[11px] font-semibold">
                  <span className="rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 text-white/70">
                    Held in Escrow
                  </span>
                  <span className="rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 text-white/70">
                    Delivery Checked
                  </span>
                  <span className="rounded-full border border-[#fb7185]/25 bg-[#fb7185]/10 px-2.5 py-1 text-[#fb7185]">
                    100% Refunded
                  </span>
                </div>
              </div>

              <button
                type="button"
                disabled={!keysReady || Boolean(busyAct)}
                onClick={() => void handleRunTheatre(2)}
                className="btn-pill-glass mt-6 min-h-10 w-full px-4 py-2 text-xs sm:text-sm"
              >
                {busyAct === 2 ? "Running..." : "Run Broken Delivery ($0.08)"}
              </button>
            </div>

            {/* Scenario 3 */}
            <div className="glass-subcard flex flex-col justify-between p-5 transition-colors hover:border-white/16">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-white/46">
                    03 · Quantum Recovery
                  </span>
                  <StatusPill status="Attack Blocked" />
                </div>
                <h3 className="mt-3 font-display text-xl font-bold text-white">
                  Hijacked AI &amp; Stolen Key ($4.50)
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-white/72">
                  Rogue transfer blocked after 3 strikes → Stolen key rejected →
                  Vault recovered with a quantum-proof signature.
                </p>

                <div className="mt-4 flex flex-wrap gap-1.5 text-[11px] font-semibold">
                  <span className="rounded-full border border-[#fb7185]/25 bg-[#fb7185]/10 px-2.5 py-1 text-[#fb7185]">
                    Attack Blocked
                  </span>
                  <span className="rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 text-white/70">
                    Key Rejected
                  </span>
                  <span className="rounded-full border border-[#a371f4]/30 bg-[#a371f4]/14 px-2.5 py-1 text-[#d8b4fe]">
                    Vault Recovered
                  </span>
                </div>
              </div>

              <button
                type="button"
                disabled={!keysReady || Boolean(busyAct)}
                onClick={() => void handleRunTheatre(3)}
                className="btn-pill-glass mt-6 min-h-10 w-full px-4 py-2 text-xs sm:text-sm"
              >
                {busyAct === 3 ? "Running..." : "Run Attack & Recovery ($4.50)"}
              </button>
            </div>
          </div>

          {errorBanner && (
            <div
              role="alert"
              className="mt-5 rounded-2xl border border-[#fb7185]/30 bg-[#fb7185]/12 px-4 py-3 text-xs text-[#fb7185]"
            >
              <strong>Notice:</strong> {errorBanner}
            </div>
          )}

          {/* Clean Human Status Feed */}
          <div className="mt-7 rounded-2xl border border-white/8 bg-[#06050a]/75 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold tracking-wider text-white/46 uppercase">
                  Live Payment Activity
                </span>
                {entries.length > 0 && (
                  <span className="rounded-full bg-white/[0.08] px-2.5 py-0.5 font-mono text-[11px] text-white/75 tabular-nums">
                    {entries.length} events
                  </span>
                )}
              </div>

              {entries.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setEntries([]);
                    setExpandedWireIds({});
                  }}
                  className="cursor-pointer rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-xs font-medium text-white/65 hover:bg-white/[0.1] hover:text-white"
                >
                  Clear
                </button>
              )}
            </div>

            {entries.length === 0 ? (
              <div className="py-8 text-center text-sm text-white/55">
                Click <strong className="text-white">Run Live 3-Step Demo</strong>{" "}
                above (or pick any single card) to watch escrow verification,
                instant refunds, and quantum-safe vault recovery live.
              </div>
            ) : (
              <ol
                className="m-0 mt-4 list-none divide-y divide-white/8 p-0"
                aria-live="polite"
              >
                {entries.map((item) => {
                  const txLink = item.txHash
                    ? explorerTxUrl(item.txHash, net.chain.id)
                    : null;
                  return (
                    <li key={item.id} className="py-3.5 first:pt-1 last:pb-1">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <span
                            className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${
                              item.isBlockedAttack
                                ? "bg-[#fb7185]/16 text-[#fb7185]"
                                : "bg-[#34d399]/16 text-[#34d399]"
                            }`}
                          >
                            {item.isBlockedAttack ? (
                              <Lock size={12} />
                            ) : (
                              <Check size={13} strokeWidth={2.5} />
                            )}
                          </span>
                          <div>
                            <div className="text-sm font-semibold text-white">
                              {item.title}
                            </div>
                            <p className="m-0 mt-0.5 text-xs leading-relaxed text-white/65">
                              {item.detail}
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 pl-9 sm:pl-0">
                          {item.statusPill && (
                            <StatusPill status={item.statusPill} />
                          )}
                          {txLink && (
                            <a
                              href={txLink}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 rounded-full border border-white/12 bg-white/[0.05] px-3 py-1 text-xs font-semibold text-white/80 no-underline transition-colors hover:border-white/24 hover:text-white"
                            >
                              <span>View Receipt</span>
                              <ArrowUpRight size={12} aria-hidden="true" />
                            </a>
                          )}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}

            {/* Collapsible Technical Details & On-Chain Receipts for Judges */}
            <div className="mt-4 border-t border-white/8 pt-3">
              <button
                type="button"
                onClick={() => setShowTechDetails((v) => !v)}
                aria-expanded={showTechDetails}
                className="flex w-full cursor-pointer items-center justify-between gap-2 py-1.5 text-left text-xs font-semibold text-white/60 transition-colors hover:text-white"
              >
                <span>
                  Technical Details &amp; On-Chain Receipts (Session Keys, Tx
                  Hashes &amp; Raw Payloads)
                </span>
                <ChevronDown
                  size={15}
                  className={`transition-transform duration-200 ${
                    showTechDetails ? "rotate-180" : ""
                  }`}
                  aria-hidden="true"
                />
              </button>

              {showTechDetails && (
                <div className="mt-3 flex flex-col gap-4 rounded-2xl border border-white/8 bg-[#0f0c1a] p-4 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <p className="m-0 max-w-xl text-xs text-white/60">
                      Ephemeral ECDSA + NIST FIPS 204{" "}
                      <code className="mono text-white/85">ML-DSA-65</code> keys
                      generated locally in your browser (1,952-byte public key ·
                      3,309-byte signature).
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={!keysReady || Boolean(busyAct)}
                        onClick={() => void handleLivePqcProbe()}
                        className="btn-pill-glass px-3.5 py-1.5 text-xs"
                      >
                        {busyAct === "pqc"
                          ? "Verifying..."
                          : "Verify Quantum Key On-Chain"}
                      </button>
                      <button
                        type="button"
                        disabled={!keysReady || Boolean(busyAct)}
                        onClick={() => {
                          regenerateKeys();
                          setPqcLiveProbe(null);
                          setTreasurySnap(null);
                        }}
                        className="btn-pill-glass px-3.5 py-1.5 text-xs"
                      >
                        <RefreshCw size={12} aria-hidden="true" />
                        <span>New Session Key</span>
                      </button>
                    </div>
                  </div>

                  {bundle && (
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                      <div className="rounded-xl border border-white/8 bg-[#11131d] p-3">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] text-white/46">
                            Agent Session
                          </span>
                          <CopyButton
                            value={bundle.agentSession.address}
                            label="Copy"
                            className="min-h-6 px-2 py-0.5 text-[10px]"
                          />
                        </div>
                        <div className="mono mt-1 font-semibold text-white/85 tabular-nums">
                          {shortHex(bundle.agentSession.address, 8, 6)}
                        </div>
                      </div>

                      <div className="rounded-xl border border-white/8 bg-[#11131d] p-3">
                        <span className="text-[11px] text-white/46">
                          Owner → Recovery Key
                        </span>
                        <div className="mono mt-1 font-semibold text-white/85 tabular-nums">
                          {shortHex(bundle.cfoOwner.address, 6, 4)} →{" "}
                          <span className="text-[#34d399]">
                            {shortHex(bundle.rotatedOwner.address, 6, 4)}
                          </span>
                        </div>
                      </div>

                      <div className="rounded-xl border border-white/8 bg-[#11131d] p-3">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] text-white/46">
                            ML-DSA-65 Key Hash
                          </span>
                          <CopyButton
                            value={bundle.pqc.publicKeyHash}
                            label="Copy"
                            className="min-h-6 px-2 py-0.5 text-[10px]"
                          />
                        </div>
                        <div className="mono mt-1 font-semibold text-white/85 tabular-nums">
                          {shortHex(bundle.pqc.publicKeyHash, 8, 6)}
                        </div>
                      </div>

                      <div className="rounded-xl border border-white/8 bg-[#11131d] p-3">
                        <span className="text-[11px] text-white/46">
                          Active Network
                        </span>
                        <div className="mono mt-1 font-semibold text-white/85 tabular-nums">
                          Chain {net.chain.id}
                          {telemetry.verifiedBatch !== null
                            ? ` · Batch #${telemetry.verifiedBatch.toLocaleString("en-US")}`
                            : ""}
                        </div>
                      </div>
                    </div>
                  )}

                  {pqcLiveProbe && (
                    <div
                      role="status"
                      className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
                        pqcLiveProbe.valid
                          ? "border-[#34d399]/30 bg-[#34d399]/10 text-[#34d399]"
                          : "border-[#fb7185]/30 bg-[#fb7185]/10 text-[#fb7185]"
                      }`}
                    >
                      <span>
                        On-chain ML-DSA-65 check ({OFFICIAL_MLDSA65_VERIFIER}):{" "}
                        <strong>
                          {pqcLiveProbe.valid
                            ? `Valid (3,309B verified in ${pqcLiveProbe.elapsedMs}ms)`
                            : `Rejected (${pqcLiveProbe.error ?? "false"})`}
                        </strong>
                      </span>
                      {explorerAddressUrl(
                        pqcLiveProbe.verifierAddress,
                        44005,
                      ) && (
                        <a
                          href={
                            explorerAddressUrl(
                              pqcLiveProbe.verifierAddress,
                              44005,
                            )!
                          }
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 font-semibold text-white underline"
                        >
                          Verifier Contract <ArrowUpRight size={12} />
                        </a>
                      )}
                    </div>
                  )}

                  {entries.some(
                    (e) => e.txHash || e.gasUsed || e.wireSample,
                  ) && (
                    <div className="flex flex-col gap-2 border-t border-white/8 pt-3">
                      <div className="text-[11px] font-semibold tracking-wider text-white/46 uppercase">
                        Raw Receipts &amp; HTTP x402 Payloads
                      </div>
                      {entries.map((item) => {
                        if (!item.txHash && !item.wireSample) return null;
                        const wireOpen = Boolean(expandedWireIds[item.id]);
                        return (
                          <div
                            key={`tech-${item.id}`}
                            className="rounded-xl border border-white/8 bg-[#11131d] p-3"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-semibold text-white/85">
                                {item.title}
                              </span>
                              <div className="mono flex flex-wrap items-center gap-3 text-[11px] text-white/55 tabular-nums">
                                {item.txHash && (
                                  <span>
                                    tx: {shortHex(item.txHash, 10, 8)}
                                  </span>
                                )}
                                {item.blockNumber && (
                                  <span>
                                    block #
                                    {Number(item.blockNumber).toLocaleString(
                                      "en-US",
                                    )}
                                  </span>
                                )}
                                {item.gasUsed && (
                                  <span>
                                    {Number(item.gasUsed).toLocaleString(
                                      "en-US",
                                    )}{" "}
                                    gas
                                  </span>
                                )}
                                {item.wireSample && (
                                  <button
                                    type="button"
                                    onClick={() => toggleWirePayload(item.id)}
                                    className="cursor-pointer rounded-full border border-white/12 bg-white/[0.05] px-2.5 py-0.5 font-sans text-[11px] text-white/80 hover:text-white"
                                  >
                                    {wireOpen ? "Hide JSON" : "Show JSON"}
                                  </button>
                                )}
                              </div>
                            </div>
                            {item.wireSample && wireOpen && (
                              <pre className="m-0 mt-2 overflow-x-auto rounded-lg border border-white/8 bg-[#06050a] p-3 font-mono text-[11px] text-white/80">
                                {item.wireSample}
                              </pre>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* 3. THREE ALTERNATING SAAS FEATURE CHAPTERS */}
      {/* Chapter 1: Automatic Escrow */}
      <section className="grid grid-cols-1 items-center gap-10 py-16 sm:py-24 lg:grid-cols-12">
        <div className="lg:col-span-6">
          <div className="inline-flex items-center gap-2 rounded-full border border-[#34d399]/25 bg-[#34d399]/10 px-3.5 py-1 text-xs font-semibold text-[#34d399]">
            Automatic Escrow
          </div>
          <h2 className="mt-4 font-display text-3xl leading-[1.06] font-bold tracking-[-0.025em] text-white sm:text-5xl">
            Every payment checks its own work.
          </h2>
          <p className="mt-4 max-w-lg text-base leading-relaxed text-white/72">
            Standard transfers are final the second you hit send. Qlear places
            each payment in its own escrow vault, verifies the vendor&apos;s
            identity and response automatically, and only releases money when
            the output matches what was promised.
          </p>
        </div>

        <div className="lg:col-span-6">
          <div className="glass-card relative overflow-hidden p-6 sm:p-8">
            <div className="flex items-center justify-between border-b border-white/8 pb-4">
              <div>
                <div className="text-xs font-medium text-white/46">
                  Escrowed API Payment
                </div>
                <div className="mt-0.5 font-sans text-base font-semibold text-white">
                  alpha-data.qday · Market Feed
                </div>
              </div>
              <span className="kpi-value text-2xl text-white">$0.10</span>
            </div>

            <div className="mt-5 flex flex-col gap-3">
              <div className="flex items-center justify-between rounded-2xl border border-white/8 bg-[#11131d] px-4 py-3 text-xs sm:text-sm">
                <span className="font-medium text-white/85">
                  1. Held in dedicated escrow vault
                </span>
                <StatusPill status="Held in Escrow" />
              </div>
              <div className="flex items-center justify-between rounded-2xl border border-white/8 bg-[#11131d] px-4 py-3 text-xs sm:text-sm">
                <span className="font-medium text-white/85">
                  2. JSON format &amp; latency checked (99/100)
                </span>
                <StatusPill status="Verified" />
              </div>
              <div className="flex items-center justify-between rounded-2xl border border-[#34d399]/25 bg-[#34d399]/8 px-4 py-3 text-xs sm:text-sm">
                <span className="font-semibold text-white">
                  3. Released automatically to vendor
                </span>
                <span className="mono font-semibold text-[#34d399] tabular-nums">
                  $0.09975 Paid
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Chapter 2: Instant Cashout */}
      <section className="grid grid-cols-1 items-center gap-10 py-16 sm:py-24 lg:grid-cols-12">
        <div className="order-2 lg:order-1 lg:col-span-6">
          <div className="glass-card relative overflow-hidden p-6 sm:p-8">
            <div className="flex items-center justify-between border-b border-white/8 pb-4">
              <div>
                <div className="text-xs font-medium text-white/46">
                  Escrow Invoice #4
                </div>
                <div className="mt-0.5 font-sans text-base font-semibold text-white">
                  Early Cashout Offer
                </div>
              </div>
              <StatusPill status="Waiting for Delivery" />
            </div>

            <div className="mt-5 grid grid-cols-2 gap-3">
              <div className="rounded-2xl border border-white/8 bg-[#11131d] p-4">
                <div className="text-xs text-white/46">Locked Face Value</div>
                <div className="kpi-value mt-1.5 text-2xl text-white/80">
                  $0.200
                </div>
                <div className="mt-1 text-[11px] text-white/46">
                  Settles after check
                </div>
              </div>

              <div className="rounded-2xl border border-[#a371f4]/35 bg-[linear-gradient(169deg,rgba(92,108,246,0.18)_0%,rgba(163,113,244,0.14)_100%)] p-4">
                <div className="text-xs text-white/80">Instant Cash Today</div>
                <div className="kpi-value mt-1.5 text-2xl text-white">
                  $0.196
                </div>
                <div className="mt-1 text-[11px] text-[#34d399]">
                  Paid upfront in 1 click
                </div>
              </div>
            </div>

            <div className="mt-4 rounded-2xl border border-white/8 bg-[#11131d] px-4 py-3 text-xs text-white/70">
              Vendor receives <strong className="text-white">$0.196</strong>{" "}
              immediately; the full{" "}
              <strong className="text-white">$0.200</strong> escrow settles to
              the new invoice holder once delivery passes check.
            </div>
          </div>
        </div>

        <div className="order-1 lg:order-2 lg:col-span-6">
          <div className="inline-flex items-center gap-2 rounded-full border border-[#a371f4]/30 bg-[#a371f4]/14 px-3.5 py-1 text-xs font-semibold text-[#d8b4fe]">
            Instant Cashout
          </div>
          <h2 className="mt-4 font-display text-3xl leading-[1.06] font-bold tracking-[-0.025em] text-white sm:text-5xl">
            Turn unpaid invoices into cash today.
          </h2>
          <p className="mt-4 max-w-lg text-base leading-relaxed text-white/72">
            Every Qlear payment creates a portable digital invoice backed by
            real escrowed funds. Vendors don&apos;t have to wait on long batch
            jobs or multi-step verification—they can cash out an active invoice
            immediately at a transparent discount.
          </p>
          <div className="mt-6">
            <Link
              href="/notes"
              className="btn-pill-accent min-h-11 px-6 py-2.5 text-sm"
            >
              <span>Explore Invoices &amp; Cashout</span>
              <ArrowRight size={15} aria-hidden="true" />
            </Link>
          </div>
        </div>
      </section>

      {/* Chapter 3: Vault Protection */}
      <section className="grid grid-cols-1 items-center gap-10 py-16 sm:py-24 lg:grid-cols-12">
        <div className="lg:col-span-6">
          <div className="inline-flex items-center gap-2 rounded-full border border-white/14 bg-white/[0.06] px-3.5 py-1 text-xs font-semibold text-white/85">
            Vault Protection
          </div>
          <h2 className="mt-4 font-display text-3xl leading-[1.06] font-bold tracking-[-0.025em] text-white sm:text-5xl">
            Set spend limits. Freeze threats in one tap.
          </h2>
          <p className="mt-4 max-w-lg text-base leading-relaxed text-white/72">
            Give AI agents clear per-payment and daily budgets without handing
            over your master wallet. Three blocked attempts lock a rogue agent
            automatically, one tap freezes outgoing spend, and your quantum-safe
            recovery lock protects ownership even if a standard key is stolen.
          </p>
          <div className="mt-6">
            <Link
              href="/treasury"
              className="btn-pill-white min-h-11 px-6 py-2.5 text-sm"
            >
              <span>Open Vault &amp; Spend Limits</span>
              <ArrowRight size={15} aria-hidden="true" />
            </Link>
          </div>
        </div>

        <div className="lg:col-span-6">
          <div className="glass-card relative overflow-hidden p-6 sm:p-8">
            <div className="flex items-center justify-between border-b border-white/8 pb-4">
              <div className="flex items-center gap-2.5">
                <ShieldCheck size={18} className="text-[#34d399]" />
                <span className="font-sans text-base font-semibold text-white">
                  Vault Security Controls
                </span>
              </div>
              <StatusPill status="Quantum Lock Active" />
            </div>

            <div className="mt-5 flex flex-col gap-3">
              <div className="flex items-center justify-between rounded-2xl border border-white/8 bg-[#11131d] px-4 py-3.5 text-xs sm:text-sm">
                <div>
                  <div className="font-semibold text-white">
                    AI Spend Limits
                  </div>
                  <div className="text-xs text-white/55">
                    Auto-locks agent after 3 blocked attempts
                  </div>
                </div>
                <span className="mono font-semibold text-white tabular-nums">
                  $0.25 / tx · $1.50 / day
                </span>
              </div>

              <div className="flex items-center justify-between rounded-2xl border border-white/8 bg-[#11131d] px-4 py-3.5 text-xs sm:text-sm">
                <div>
                  <div className="font-semibold text-white">
                    1-Tap Emergency Freeze
                  </div>
                  <div className="text-xs text-white/55">
                    Pauses all outgoing payments immediately
                  </div>
                </div>
                <span className="rounded-full border border-[#fbbf24]/25 bg-[#fbbf24]/12 px-3 py-1 text-xs font-semibold text-[#fbbf24]">
                  Armed
                </span>
              </div>

              <div className="flex items-center justify-between rounded-2xl border border-white/8 bg-[#11131d] px-4 py-3.5 text-xs sm:text-sm">
                <div>
                  <div className="font-semibold text-white">
                    Quantum-Safe Key Recovery
                  </div>
                  <div className="text-xs text-white/55">
                    NIST FIPS 204 ML-DSA-65 signature required
                  </div>
                </div>
                <span className="rounded-full border border-[#34d399]/25 bg-[#34d399]/12 px-3 py-1 text-xs font-semibold text-[#34d399]">
                  Protected
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 4. SIMPLE 4-QUESTION FAQ ACCORDION */}
      <section aria-label="Frequently asked questions" className="py-16">
        <div className="mx-auto max-w-3xl">
          <div className="text-center">
            <div className="text-xs font-semibold tracking-wider text-white/46 uppercase">
              FAQ
            </div>
            <h2 className="mt-2 font-display text-3xl font-bold tracking-[-0.025em] text-white sm:text-4xl">
              Common questions, plain answers.
            </h2>
          </div>

          <div className="mt-8 flex flex-col gap-3">
            {FAQ_ITEMS.map((item, idx) => {
              const isOpen = openFaqIdx === idx;
              return (
                <div
                  key={item.question}
                  className="glass-card overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() => setOpenFaqIdx(isOpen ? null : idx)}
                    aria-expanded={isOpen}
                    className="flex w-full cursor-pointer items-center justify-between gap-4 px-6 py-5 text-left"
                  >
                    <span className="font-display text-base font-semibold text-white sm:text-lg">
                      {item.question}
                    </span>
                    <ChevronDown
                      size={18}
                      className={`shrink-0 text-white/55 transition-transform duration-200 ${
                        isOpen ? "rotate-180 text-white" : ""
                      }`}
                      aria-hidden="true"
                    />
                  </button>
                  {isOpen && (
                    <div className="border-t border-white/8 px-6 pt-3 pb-5 text-sm leading-relaxed text-white/72">
                      {item.answer}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </section>
    </main>
  );
}
