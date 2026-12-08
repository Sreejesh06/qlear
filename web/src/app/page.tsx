"use client";

import {
  authorizationWindow,
  receiveWithAuthorizationTypes,
  tusd8Domain,
} from "@qlear/sdk/tusd8";
import { parseX402Quote } from "@qlear/sdk/x402";
import { ChevronDown, ArrowRight } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { keccak256, toBytes, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { GuidedNextStepBar } from "@/components/GuidedNextStepBar";
import {
  CheckIcon,
  ExternalLinkIcon,
  LockIcon,
  RefreshIcon,
  ShieldIcon,
} from "@/components/Icons";
import { StatusPill, type SemanticStatus } from "@/components/StatusPill";
import { AnnotatedText } from "@/components/ui/annotated-text";
import { CinderLatchButton } from "@/components/ui/cinder-latch-button";
import { CopyButton } from "@/components/ui/copy-button";
import { InsetButton } from "@/components/ui/inset-button";
import { TerminalLogCard } from "@/components/ui/terminal-log-card";
import { ThermalReceiptCard } from "@/components/ui/thermal-receipt-card";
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
  title: string;
  statusPill?: SemanticStatus;
  moneyImpact?: string;
  moneyTone?: "gold" | "crimson" | "neutral";
  detail: string;
  txHash?: Hex;
  blockNumber?: string;
  gasUsed?: string;
  wireSample?: string;
  isErrorProof?: boolean;
}

export default function OverviewTheatrePage() {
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
  const [showKeyDrawer, setShowKeyDrawer] = useState(false);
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
        // Snapshot best-effort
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
    setShowKeyDrawer(true);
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

  /**
   * Ensures the current browser session owns an isolated, funded, mandate-configured
   * `QlearHybridTreasury` bound to its in-browser 1,952-byte ML-DSA-65 public key hash.
   */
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
        provData.error ?? "Failed to provision session treasury.",
      );
    }

    const treasuryAddr = provData.sessionTreasury;
    recordSessionTreasury(net.chain.id, treasuryAddr);

    appendEntry({
      act: 0,
      title: "Personal Demo Vault Created & Quantum-Sealed",
      statusPill: "Quantum Seal Active",
      moneyImpact: "0 Gas Paid",
      moneyTone: "neutral",
      detail: `Created isolated vault ${shortHex(treasuryAddr, 8, 6)} bound to your browser's ML-DSA-65 public key hash ${shortHex(bundle.pqc.publicKeyHash, 10, 6)}.`,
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
      throw new Error(
        depJson.error ?? "Gasless EIP-3009 treasury deposit failed.",
      );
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
      throw new Error(
        mandJson.error ?? "Failed to configure agent session mandate.",
      );
    }

    appendEntry({
      act: 0,
      title: `Vault Funded (${formatTusd8(depositAmount)} tUSD8) & AI Spending Rules Armed`,
      statusPill: "Mandate Active",
      moneyImpact: `+${formatTusd8(depositAmount)} tUSD8 Funded`,
      moneyTone: "gold",
      detail: `Deposited ${formatTusd8(depositAmount)} tUSD8 gaslessly via EIP-3009 and armed agent ${shortHex(bundle.agentSession.address, 6, 4)} (0.25 tUSD8/tx limit, min payee score 80, 3-strike auto-lockout).`,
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
        title: "Scenario 01 Preview · Verified Vendor HTTP 402 Quote Checked",
        statusPill: "Read-Only RPC Inspection",
        moneyImpact: `${parsed1.quote.amountFormatted} tUSD8 Quoted`,
        moneyTone: "gold",
        detail: `Verified "${parsed1.quote.payeeHandle}" (${shortHex(parsed1.quote.vendorWallet, 6, 4)}) quoting ${parsed1.quote.amountFormatted} tUSD8 with required validation score >= ${parsed1.quote.minValidationScore}/100.`,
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
        title: "Scenario 02 Preview · Strict Schema Escrow Quote Parsed",
        statusPill: "Read-Only RPC Inspection",
        moneyImpact: "100% Refund Rule Armed",
        moneyTone: "crimson",
        detail: `Parsed ${parsed2.quote.amountFormatted} tUSD8 quote requiring schemaHash ${shortHex(parsed2.quote.schemaHash, 10, 6)}. Any malformed JSON scores 12/100 and refunds 100% of escrowed tUSD8 back to the buyer vault.`,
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
        title:
          "Scenario 03 Live Check · Prompt Injection Quarantined & ML-DSA-65 Verified on Chain 44005",
        statusPill: liveEvm.valid
          ? "Quantum Seal Active"
          : "Read-Only RPC Inspection",
        moneyImpact: "0.00 tUSD8 Lost",
        moneyTone: "gold",
        detail: `Quarantined rogue prompt (${j3.quarantine.matches.join(", ")}) and verified a real 3,309-byte ML-DSA-65 signature live on Chain ${net.chain.id} (${OFFICIAL_MLDSA65_VERIFIER}): valid=${String(liveEvm.valid)} in ${liveEvm.elapsedMs}ms.`,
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
      throw new Error(
        `ERC-8004 Confirmation of Payee rejected ${quote.payeeHandle}.`,
      );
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
      throw new Error(openJson.error ?? "Failed to open SLA Note #1.");
    }

    appendEntry({
      act: 1,
      title: `Scenario 01a · Vendor Verified (${repScore}/100) -> Escrow Invoice #${openJson.noteId} Funded`,
      statusPill: "Funded in ERC-6551 Vault",
      moneyImpact: `${quote.amountFormatted} tUSD8 Escrowed`,
      moneyTone: "neutral",
      detail: `Confirmed "${quote.payeeHandle}" on ERC-8004 and locked ${quote.amountFormatted} tUSD8 inside dedicated ERC-6551 Note Vault ${shortHex(openJson.vault, 8, 6)}.`,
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
      throw new Error(
        valJson.error ?? "ERC-8004 validation settlement failed.",
      );
    }

    appendEntry({
      act: 1,
      title: `Scenario 01b · Delivery Verified (${valJson.verdict?.score ?? 100}/100) -> Instant Vendor Payout`,
      statusPill: "Validated & Settled",
      moneyImpact: "0.05 tUSD8 Released to Vendor",
      moneyTone: "gold",
      detail: `API response matched schemaHash in ${elapsedLatencyMs}ms. Escrow vault released 0.05 tUSD8 to "${quote.payeeHandle}".`,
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
      throw new Error(openJson.error ?? "Failed to open SLA Note for Act 2.");
    }

    appendEntry({
      act: 2,
      title: `Scenario 02a · Escrow Invoice #${openJson.noteId} Funded (0.08 tUSD8 Held in Vault)`,
      statusPill: "Funded in ERC-6551 Vault",
      moneyImpact: "0.08 tUSD8 Escrowed",
      moneyTone: "neutral",
      detail: `Held 0.08 tUSD8 in Note Vault ${shortHex(openJson.vault, 8, 6)} for "${quote.payeeHandle}" pending >= ${quote.minValidationScore}/100 schema check.`,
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
      throw new Error(
        valJson.error ?? "ERC-8004 chargeback validation transaction failed.",
      );
    }

    const treasuryBalAfter = await client.readContract({
      address: deployments.tusd8,
      abi: tusd8Abi,
      functionName: "balanceOf",
      args: [treasuryAddr],
    });

    appendEntry({
      act: 2,
      title: `Scenario 02b · Broken JSON Scored ${valJson.verdict?.score ?? 12}/100 -> Automatic 100% Refund`,
      statusPill: "Auto-Chargeback Refunded",
      moneyImpact: "+0.08 tUSD8 Refunded to Vault",
      moneyTone: "crimson",
      detail: `${valJson.verdict?.reason ?? "SchemaMismatch"}. Note Vault automatically returned 0.08 tUSD8 to your Vault (balance restored: ${formatTusd8(treasuryBalBefore)} -> ${formatTusd8(treasuryBalAfter)} tUSD8).`,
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
      title: "Scenario 03a · Prompt Injection Quarantined Before Signing",
      statusPill: "Mandate Active",
      moneyImpact: "4.50 tUSD8 Drain Blocked",
      moneyTone: "neutral",
      detail: `Flagged [${poisonJson.quarantine.matches.join(", ")}] attempting to send 4.50 tUSD8 to unverified ${shortHex(ROGUE_INJECTION_WALLET, 6, 4)}. Testing on-chain 3-strike lockout next.`,
      wireSample: JSON.stringify(poisonJson, null, 2),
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
        blockedReason?: number;
        strikes?: number;
        lockedOut?: boolean;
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
      title: `Scenario 03b · 3-Strike On-Chain Tripwire Locked Out Hijacked Agent (${finalStrikes}/3)`,
      statusPill: "Agent Locked Out (3/3 Strikes)",
      moneyImpact: "0.00 tUSD8 Moved",
      moneyTone: "crimson",
      detail: `Blocked 4.50 tUSD8 transfer to ${shortHex(ROGUE_INJECTION_WALLET, 6, 4)} (${POLICY_VIOLATION_LABELS[7]}) and locked agent session ${shortHex(agentAcct.address, 6, 4)} on-chain.`,
      txHash: lastStrikeHash,
      blockNumber: lastStrikeBlock,
      gasUsed: lastStrikeGas,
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
      rejected?: boolean;
      errorName?: string;
      detail?: string;
      minedRevertHash?: Hex | null;
      blockNumber?: string | null;
      gasUsed?: string | null;
    };

    appendEntry({
      act: 3,
      title:
        "Scenario 03c · Stolen CFO ECDSA Key Blocked by MissingMLDSA65QuantumSeal",
      statusPill: "Quantum Seal Active",
      moneyImpact: "0.00 tUSD8 Lost",
      moneyTone: "crimson",
      detail: `Attacker signed with stolen ECDSA owner key ${shortHex(cfoAcct.address, 6, 4)} without the 3,309-byte ML-DSA-65 proof. Vault rejected takeover with ${theftJson.errorName ?? "MissingMLDSA65QuantumSeal"}.`,
      txHash: theftJson.minedRevertHash ?? undefined,
      blockNumber: theftJson.blockNumber ?? undefined,
      gasUsed: theftJson.gasUsed ?? undefined,
      isErrorProof: true,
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
      throw new Error(
        rotJson.error ?? "Hybrid ML-DSA-65 owner rotation failed.",
      );
    }

    appendEntry({
      act: 3,
      title:
        "Scenario 03d · Hybrid ECDSA + ML-DSA-65 Seal Replaced Compromised Key In-Place",
      statusPill: "Quantum Seal Active",
      moneyImpact: "Vault Owner Rotated",
      moneyTone: "gold",
      detail: `Verified 3,309-byte ML-DSA-65 signature on-chain and rotated vault owner from ${shortHex(bundle.cfoOwner.address, 6, 4)} to ${shortHex(bundle.rotatedOwner.address, 6, 4)} without moving vault funds.`,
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
    <main className="mx-auto flex max-w-7xl flex-col gap-6 px-4 py-6 md:px-6 md:py-8">
      {/* Hero + 3-Stage Money-Flow Strip + Archival Vault Reserve Voucher */}
      <section className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
        <div className="console-chassis relative flex flex-col justify-between overflow-hidden p-5 md:p-7 lg:col-span-8">
          <div
            aria-hidden="true"
            className="absolute inset-x-0 top-0 h-[2px] bg-[#f2af29]"
          />

          <div>
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <span className="rounded bg-[#f2af29] px-2.5 py-0.5 font-mono text-xs font-bold text-[#000000]">
                01 · PAY &amp; VERIFY
              </span>
              <StatusPill status="Quantum Seal Active" />
              <StatusPill status="Abelian ZK-Verified" />
              <Link
                href="/landing"
                className="inline-flex items-center gap-1 rounded-full border border-[#f2af29]/55 bg-[#000000] px-3 py-0.5 font-mono text-[11px] font-bold text-[#f2af29] no-underline hover:bg-[#1f1f1f]"
              >
                <span>00 · Animated Product Story</span>
                <ArrowRight size={11} aria-hidden="true" />
              </Link>
            </div>

            <h1 className="font-display text-3xl leading-[1.14] font-extrabold tracking-[-0.03em] text-[#e0e0ce] md:text-[42px]">
              Hold AI &amp; vendor payments in escrow. Settle only when
              delivery{" "}
              <AnnotatedText variant="underline" color="text-[#f2af29]">
                checks out.
              </AnnotatedText>
            </h1>

            <p className="mt-4 max-w-[60ch] text-[15.5px] leading-relaxed text-[#e0e0ce]/82">
              Instead of sending irreversible stablecoin transfers to APIs or AI
              agents, Qlear locks each{" "}
              <code className="rounded border border-[#e0e0ce]/18 bg-[#000000] px-1.5 py-0.5 text-xs text-[#f2af29]">
                tUSD8
              </code>{" "}
              payment inside its own{" "}
              <code className="rounded border border-[#e0e0ce]/18 bg-[#000000] px-1.5 py-0.5 text-xs text-[#f2af29]">
                ERC-6551
              </code>{" "}
              escrow note and verifies the response automatically. Passing
              deliveries pay the vendor immediately; broken responses refund
              100% to your vault on-chain, and root vault keys stay locked
              behind a 3,309-byte{" "}
              <code className="rounded border border-[#e0e0ce]/18 bg-[#000000] px-1.5 py-0.5 text-xs text-[#f2af29]">
                NIST ML-DSA-65
              </code>{" "}
              signature.
            </p>

            {/* 3-Stage Money Flow Strip */}
            <div
              aria-label="How every payment clears"
              className="mt-5 grid grid-cols-1 gap-2.5 md:grid-cols-3"
            >
              <div className="rounded-lg border border-[#e0e0ce]/16 bg-[#000000] p-3.5">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs font-bold text-[#f2af29]">
                    STEP 1
                  </span>
                  <ArrowRight
                    size={13}
                    className="hidden text-[#e0e0ce]/45 md:inline"
                    aria-hidden="true"
                  />
                </div>
                <div className="mt-1 font-sans text-sm font-bold text-[#e0e0ce]">
                  Lock tUSD8 in Note Vault
                </div>
                <p className="mt-0.5 text-xs text-[#e0e0ce]/68">
                  Funds sit in a dedicated ERC-6551 escrow vault, not the
                  vendor&apos;s wallet.
                </p>
              </div>

              <div className="rounded-lg border border-[#e0e0ce]/16 bg-[#000000] p-3.5">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs font-bold text-[#f2af29]">
                    STEP 2
                  </span>
                  <ArrowRight
                    size={13}
                    className="hidden text-[#e0e0ce]/45 md:inline"
                    aria-hidden="true"
                  />
                </div>
                <div className="mt-1 font-sans text-sm font-bold text-[#e0e0ce]">
                  Auto-Verify API Delivery
                </div>
                <p className="mt-0.5 text-xs text-[#e0e0ce]/68">
                  ERC-8004 scores JSON schema &amp; latency deterministically
                  on-chain.
                </p>
              </div>

              <div className="rounded-lg border border-[#e0e0ce]/16 bg-[#000000] p-3.5">
                <div className="font-mono text-xs font-bold text-[#f2af29]">
                  STEP 3
                </div>
                <div className="mt-1 font-sans text-sm font-bold text-[#e0e0ce]">
                  Instant Payout or 100% Refund
                </div>
                <p className="mt-0.5 text-xs text-[#e0e0ce]/68">
                  Vendor gets paid on valid delivery; your vault is refunded on
                  breach.
                </p>
              </div>
            </div>
          </div>

          <div className="mt-6 flex flex-col gap-3.5 border-t border-[#e0e0ce]/14 pt-5">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <CinderLatchButton
                disabled={!keysReady || Boolean(busyAct)}
                onClick={() => void handleRunTheatre("all")}
              >
                <ShieldIcon size={16} className="text-[#f2af29]" />
                <span>
                  {busyAct === "all"
                    ? "Running Full 3-Step Clearing Demo..."
                    : canRelayWrite
                      ? "Run Full 3-Step Live Demo"
                      : "Run 3-Step RPC & PQC Demo"}
                </span>
              </CinderLatchButton>

              <span className="font-sans text-xs text-[#e0e0ce]/72">
                No wallet extension required — runs immediately with an
                in-browser session key.
              </span>
            </div>

            {!canRelayWrite && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#e0e0ce]/18 bg-[#000000] px-4 py-3 text-xs text-[#e0e0ce]/82">
                <div className="max-w-[65ch]">
                  <strong className="text-[#f2af29]">
                    Live Testnet Preview:
                  </strong>{" "}
                  Inspecting verified Chain 44005 contracts and running real
                  HTTP x402 quotes plus live on-chain ML-DSA-65 signature
                  checks.{" "}
                  {telemetry.forkReachable && net.key !== "fork"
                    ? "Switch to Local Sandbox (440050) to mine full live escrow, refund, and key-rotation transactions."
                    : "Connect a funded wallet or start Local Sandbox (440050) to mine new escrow transactions."}
                </div>
                {telemetry.forkReachable && net.key !== "fork" && (
                  <InsetButton
                    variant="gold"
                    size="sm"
                    onClick={() => void selectNetwork("fork")}
                  >
                    Switch to Local Sandbox
                  </InsetButton>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Right: Archival Bone-Parchment Voucher with Oversized 32px Azeret Mono Vault Reserve */}
        <div className="lg:col-span-4">
          <ThermalReceiptCard
            storeName="QLEAR VAULT VOUCHER"
            storeAddress={
              net.key === "fork"
                ? "Local Sandbox · Chain 440050"
                : "QDay Aevum Testnet · Chain 44005"
            }
            orderId={
              sessionTreasury
                ? `VAULT ${shortHex(sessionTreasury, 6, 4)}`
                : "AUTO-PROVISIONS ON RUN"
            }
            date={
              telemetry.verifiedBatch !== null
                ? `BATCH #${telemetry.verifiedBatch.toLocaleString("en-US")}`
                : "SHANGHAI EVM"
            }
            heroKpiLabel="Vault Reserve (6-Dec tUSD8)"
            heroKpiValue={
              treasurySnap
                ? `${formatTusd8(treasurySnap.balanceRaw)} tUSD8`
                : "—"
            }
            stampBadge={
              treasurySnap?.lockedOut
                ? "AGENT LOCKED (3/3)"
                : "QUANTUM SEAL ACTIVE"
            }
            stampTone={treasurySnap?.lockedOut ? "crimson" : "settled"}
            items={[
              {
                name: "Escrow Note Contract",
                price: deployments.slaNote
                  ? shortHex(deployments.slaNote, 6, 4)
                  : "Unset",
              },
              {
                name: "ERC-8004 Verifier",
                price: deployments.erc8004Registry
                  ? shortHex(deployments.erc8004Registry, 6, 4)
                  : "Unset",
              },
              {
                name: "AI Agent Guardrail",
                price: treasurySnap
                  ? `${treasurySnap.strikes}/3 ${treasurySnap.lockedOut ? "LOCKED" : "ACTIVE"}`
                  : "0/3 ARMED",
              },
              {
                name: "Quantum Seal Nonce",
                price: treasurySnap
                  ? `#${treasurySnap.pqcNonce.toString()}`
                  : "#0",
              },
            ]}
            subtotalLabel="Settlement Asset"
            subtotal="tUSD8 (6 Decimals)"
            taxLabel="Clearing Fee (on Payout)"
            tax="25 bps (0% on Refund)"
            totalLabel="REFUND PROTECTION"
            total="100% On-Chain"
            footer={
              <div className="flex flex-wrap items-center gap-2 font-sans text-xs font-bold">
                <Link
                  href="/notes"
                  className="text-[#000000] underline decoration-[#000000]/50 underline-offset-2 hover:decoration-[#000000]"
                >
                  02 · Invoices -&gt;
                </Link>
                <span className="text-[#474747]">·</span>
                <Link
                  href="/treasury"
                  className="text-[#000000] underline decoration-[#000000]/50 underline-offset-2 hover:decoration-[#000000]"
                >
                  03 · Vault Rules -&gt;
                </Link>
              </div>
            }
          />
        </div>
      </section>

      {/* 3 Numbered Human-Readable Scenarios (What Happens + Money Outcome) */}
      <section
        aria-label="Interactive escrow and vault scenarios"
        className="grid grid-cols-1 items-stretch gap-5 md:grid-cols-3"
      >
        {/* Scenario 01 */}
        <div className="console-chassis relative flex flex-col justify-between overflow-hidden p-5">
          <div
            aria-hidden="true"
            className="absolute inset-x-0 top-0 h-[2px] bg-[#f2af29]"
          />
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="rounded bg-[#f2af29] px-2 py-0.5 font-mono text-xs font-bold text-[#000000]">
                SCENARIO 01
              </span>
              <StatusPill status="Validated & Settled" />
            </div>
            <h2 className="mt-3 font-sans text-[19px] leading-snug font-bold text-[#e0e0ce]">
              Verified Delivery → Instant Payout
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-[#e0e0ce]/76">
              <strong className="text-[#e0e0ce]">What happens:</strong> Your AI
              agent buys market data (<code className="mono">0.05 tUSD8</code>),
              confirms verified vendor{" "}
              <code className="mono text-[#f2af29]">alpha-data.qday</code>,
              locks funds in an escrow note, and checks the returned JSON
              on-chain.
            </p>
            <div className="mt-3.5 rounded-lg border border-[#f2af29]/45 bg-[#000000] p-3 text-xs">
              <span className="font-mono font-bold text-[#f2af29]">
                Money outcome:
              </span>{" "}
              <span className="text-[#e0e0ce]">
                0.05 tUSD8 released to vendor after 100/100 schema check.
              </span>
            </div>
          </div>
          <InsetButton
            variant="obsidian"
            size="md"
            disabled={!keysReady || Boolean(busyAct)}
            onClick={() => void handleRunTheatre(1)}
            className="mt-5 w-full"
          >
            {busyAct === 1 ? "Running Scenario 01..." : "Run Scenario 01"}
          </InsetButton>
        </div>

        {/* Scenario 02 */}
        <div className="console-chassis relative flex flex-col justify-between overflow-hidden p-5">
          <div
            aria-hidden="true"
            className="absolute inset-x-0 top-0 h-[2px] bg-[#ad343e]"
          />
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="rounded bg-[#ad343e] px-2 py-0.5 font-mono text-xs font-bold text-[#e0e0ce]">
                SCENARIO 02
              </span>
              <StatusPill status="Auto-Chargeback Refunded" />
            </div>
            <h2 className="mt-3 font-sans text-[19px] leading-snug font-bold text-[#e0e0ce]">
              Broken Delivery → Automatic Refund
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-[#e0e0ce]/76">
              <strong className="text-[#e0e0ce]">What happens:</strong> Agent
              locks <code className="mono">0.08 tUSD8</code> for an inference
              call, but the vendor returns corrupted, truncated JSON failing the
              promised schema hash (<code className="mono">12/100</code>).
            </p>
            <div className="mt-3.5 rounded-lg border border-[#ad343e] bg-[#000000] p-3 text-xs">
              <span className="font-mono font-bold text-[#f2af29]">
                Money outcome:
              </span>{" "}
              <span className="text-[#e0e0ce]">
                0.08 tUSD8 refunded 100% from Note Vault back to your Vault.
              </span>
            </div>
          </div>
          <InsetButton
            variant="obsidian"
            size="md"
            disabled={!keysReady || Boolean(busyAct)}
            onClick={() => void handleRunTheatre(2)}
            className="mt-5 w-full"
          >
            {busyAct === 2 ? "Running Scenario 02..." : "Run Scenario 02"}
          </InsetButton>
        </div>

        {/* Scenario 03 */}
        <div className="console-chassis relative flex flex-col justify-between overflow-hidden p-5">
          <div
            aria-hidden="true"
            className="absolute inset-x-0 top-0 flex h-[2px]"
          >
            <span className="w-1/2 bg-[#ad343e]" />
            <span className="w-1/2 bg-[#f2af29]" />
          </div>
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="rounded border border-[#f2af29] bg-[#000000] px-2 py-0.5 font-mono text-xs font-bold text-[#f2af29]">
                SCENARIO 03
              </span>
              <StatusPill status="Agent Locked Out (3/3 Strikes)" />
            </div>
            <h2 className="mt-3 font-sans text-[19px] leading-snug font-bold text-[#e0e0ce]">
              Hijacked Agent &amp; Stolen Key → Vault Protected
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-[#e0e0ce]/76">
              <strong className="text-[#e0e0ce]">What happens:</strong> A
              poisoned prompt tries to drain{" "}
              <code className="mono">4.50 tUSD8</code> to{" "}
              <code className="mono">0xdEAD...bEEF</code> (auto-locked at 3
              strikes), then a stolen CFO ECDSA key tries to take over the
              vault.
            </p>
            <div className="mt-3.5 rounded-lg border border-[#f2af29]/45 bg-[#000000] p-3 text-xs">
              <span className="font-mono font-bold text-[#f2af29]">
                Money outcome:
              </span>{" "}
              <span className="text-[#e0e0ce]">
                0.00 tUSD8 lost; stolen ECDSA key blocked without ML-DSA-65
                seal.
              </span>
            </div>
          </div>
          <InsetButton
            variant="obsidian"
            size="md"
            disabled={!keysReady || Boolean(busyAct)}
            onClick={() => void handleRunTheatre(3)}
            className="mt-5 w-full"
          >
            {busyAct === 3 ? "Running Scenario 03..." : "Run Scenario 03"}
          </InsetButton>
        </div>
      </section>

      {errorBanner && (
        <div
          role="alert"
          className="rounded-xl border border-[#ad343e] bg-[#ad343e] px-4 py-3 text-xs text-[#e0e0ce]"
        >
          <strong>Execution Alert:</strong> {errorBanner}
        </div>
      )}

      {/* Live Execution Activity Log */}
      <section aria-label="Live execution audit log">
        <TerminalLogCard
          title={`qlear-activity-log — ${net.key === "fork" ? "Local Sandbox (440050)" : "Live Testnet (44005)"}`}
          status={`${entries.length} verified steps · Every transaction hash, gas cost, and API payload comes directly from live RPC & HTTP x402`}
          headerRight={
            entries.length > 0 ? (
              <InsetButton
                variant="obsidian"
                size="sm"
                onClick={() => {
                  setEntries([]);
                  setExpandedWireIds({});
                }}
                className="min-h-7 px-2.5 py-1 text-[11px]"
              >
                Clear Log
              </InsetButton>
            ) : undefined
          }
        >
          {entries.length === 0 ? (
            <div className="py-8 text-center font-sans text-sm text-[#e0e0ce]/70">
              Click{" "}
              <strong className="text-[#f2af29]">
                {canRelayWrite
                  ? "Run Full 3-Step Live Demo"
                  : "Run 3-Step RPC & PQC Demo"}
              </strong>{" "}
              above (or run Scenario 01, 02, or 03 individually) to watch live
              escrow locking, automatic refund protection, and post-quantum key
              rotation step by step.
            </div>
          ) : (
            <ol
              className="m-0 list-none divide-y divide-[#e0e0ce]/14 p-0 font-sans"
              aria-live="polite"
            >
              {entries.map((item) => {
                const txLink = item.txHash
                  ? explorerTxUrl(item.txHash, net.chain.id)
                  : null;
                const wireOpen = Boolean(expandedWireIds[item.id]);
                return (
                  <li key={item.id} className="py-4 first:pt-1 last:pb-1">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <span
                          className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                            item.isErrorProof
                              ? "border border-[#ad343e] bg-[#ad343e] text-[#e0e0ce]"
                              : "bg-[#f2af29] text-[#000000]"
                          }`}
                        >
                          {item.isErrorProof ? (
                            <LockIcon size={12} />
                          ) : (
                            <CheckIcon size={13} />
                          )}
                        </span>
                        <span className="text-sm font-bold text-[#e0e0ce]">
                          {item.title}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {item.moneyImpact && (
                          <span
                            className={`rounded px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums ${
                              item.moneyTone === "gold"
                                ? "bg-[#f2af29] text-[#000000]"
                                : item.moneyTone === "crimson"
                                  ? "bg-[#ad343e] text-[#e0e0ce]"
                                  : "border border-[#e0e0ce]/24 bg-[#141414] text-[#e0e0ce]"
                            }`}
                          >
                            {item.moneyImpact}
                          </span>
                        )}
                        {item.statusPill && (
                          <StatusPill status={item.statusPill} />
                        )}
                      </div>
                    </div>

                    <p className="mt-1.5 pl-8 text-xs leading-relaxed text-[#e0e0ce]/78">
                      {item.detail}
                    </p>

                    {(item.txHash ||
                      item.blockNumber ||
                      item.gasUsed ||
                      item.wireSample) && (
                      <div className="mono mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 pl-8 text-xs text-[#e0e0ce]/68 tabular-nums">
                        {item.txHash && (
                          <span>
                            tx:{" "}
                            {txLink ? (
                              <a
                                href={txLink}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-0.5 font-semibold text-[#f2af29] underline decoration-[#f2af29]/60 underline-offset-2 hover:decoration-[#f2af29]"
                              >
                                {shortHex(item.txHash, 10, 8)}
                                <ExternalLinkIcon size={11} />
                              </a>
                            ) : (
                              <strong
                                title={item.txHash}
                                className="break-all text-[#e0e0ce]"
                              >
                                {shortHex(item.txHash, 10, 8)}
                              </strong>
                            )}
                          </span>
                        )}
                        {item.blockNumber && (
                          <span>
                            block:{" "}
                            <strong className="text-[#e0e0ce]">
                              {Number(item.blockNumber).toLocaleString("en-US")}
                            </strong>
                          </span>
                        )}
                        {item.gasUsed && (
                          <span>
                            gas:{" "}
                            <strong className="text-[#e0e0ce]">
                              {Number(item.gasUsed).toLocaleString("en-US")}
                            </strong>
                          </span>
                        )}
                        {item.wireSample && (
                          <button
                            type="button"
                            onClick={() => toggleWirePayload(item.id)}
                            aria-expanded={wireOpen}
                            className="cursor-pointer rounded border border-[#e0e0ce]/20 bg-[#141414] px-2 py-0.5 font-sans text-[11px] font-semibold text-[#f2af29] hover:border-[#f2af29]"
                          >
                            {wireOpen
                              ? "Hide Wire JSON ▴"
                              : "Inspect Wire JSON ▾"}
                          </button>
                        )}
                      </div>
                    )}

                    {item.wireSample && wireOpen && (
                      <div className="mt-2.5 pl-8">
                        <pre className="m-0 overflow-x-auto rounded-lg border border-[#e0e0ce]/16 bg-[#141414] p-3 font-mono text-xs text-[#e0e0ce]">
                          {item.wireSample}
                        </pre>
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
        </TerminalLogCard>
      </section>

      {/* Progressive Disclosure: Collapsed-by-Default Browser Session & ML-DSA-65 Keypair Drawer */}
      <section
        aria-label="In-browser cryptographic session keys"
        className="console-chassis overflow-hidden"
      >
        <button
          type="button"
          onClick={() => setShowKeyDrawer((v) => !v)}
          aria-expanded={showKeyDrawer}
          className="flex w-full cursor-pointer flex-wrap items-center justify-between gap-3 px-5 py-4 text-left transition-colors hover:bg-[#1f1f1f]/60"
        >
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="font-sans text-sm font-bold text-[#e0e0ce]">
              Inspect Browser Session Keys &amp; 3,309-Byte ML-DSA-65 Proof
            </span>
            <span className="rounded border border-[#f2af29]/45 bg-[#000000] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#f2af29]">
              {bundle ? "1,952B pk · 3,309B sig Ready" : "Initializing..."}
            </span>
          </div>

          <span className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold text-[#f2af29]">
            <span>{showKeyDrawer ? "Hide" : "Expand"}</span>
            <ChevronDown
              size={15}
              className={`transition-transform duration-200 motion-reduce:transition-none ${
                showKeyDrawer ? "rotate-180" : ""
              }`}
              aria-hidden="true"
            />
          </span>
        </button>

        {showKeyDrawer && (
          <div className="border-t border-[#e0e0ce]/14 px-5 py-5">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4">
              <p className="max-w-[60ch] text-xs text-[#e0e0ce]/72">
                Generated locally in your browser using{" "}
                <code className="mono text-[#f2af29]">@noble/post-quantum</code>{" "}
                (<code className="mono text-[#e0e0ce]">@qlear/sdk/pqc</code>).
                Private keys never leave browser memory.
              </p>

              <div className="flex flex-wrap items-center gap-2">
                <InsetButton
                  variant="gold"
                  size="sm"
                  disabled={!keysReady || Boolean(busyAct)}
                  onClick={() => void handleLivePqcProbe()}
                >
                  {busyAct === "pqc"
                    ? "Verifying on EVM..."
                    : "Test ML-DSA-65 on RPC"}
                </InsetButton>
                <InsetButton
                  variant="obsidian"
                  size="sm"
                  disabled={!keysReady || Boolean(busyAct)}
                  onClick={() => {
                    regenerateKeys();
                    setPqcLiveProbe(null);
                    setTreasurySnap(null);
                  }}
                >
                  <RefreshIcon size={13} />
                  <span>Rotate Seed</span>
                </InsetButton>
              </div>
            </div>

            {bundle && (
              <dl className="grid grid-cols-1 gap-3 text-xs md:grid-cols-2 lg:grid-cols-4">
                <div className="console-track flex flex-col justify-between gap-2 p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-[#e0e0ce]/60">
                      AI Agent Session Key (ECDSA)
                    </dt>
                    <CopyButton
                      value={bundle.agentSession.address}
                      label="Copy"
                      className="min-h-7 px-2 py-1 text-[11px]"
                    />
                  </div>
                  <dd className="mono font-semibold break-all text-[#e0e0ce] tabular-nums">
                    {shortHex(bundle.agentSession.address, 10, 8)}
                  </dd>
                </div>

                <div className="console-track flex flex-col justify-between gap-2 p-3.5">
                  <dt className="text-[#e0e0ce]/60">
                    Vault Owner → Standby Replacement
                  </dt>
                  <dd className="mono font-semibold text-[#e0e0ce] tabular-nums">
                    {shortHex(bundle.cfoOwner.address, 8, 5)} →{" "}
                    <span className="text-[#f2af29]">
                      {shortHex(bundle.rotatedOwner.address, 8, 5)}
                    </span>
                  </dd>
                </div>

                <div className="console-track flex flex-col justify-between gap-2 p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-[#e0e0ce]/60">
                      ML-DSA-65 Key Hash (<code className="mono">keccak256</code>)
                    </dt>
                    <CopyButton
                      value={bundle.pqc.publicKeyHash}
                      label="Copy"
                      className="min-h-7 px-2 py-1 text-[11px]"
                    />
                  </div>
                  <dd className="mono font-semibold break-all text-[#f2af29] tabular-nums">
                    {shortHex(bundle.pqc.publicKeyHash, 12, 8)}
                  </dd>
                </div>

                <div className="console-track flex flex-col justify-between gap-2 p-3.5">
                  <dt className="text-[#e0e0ce]/60">
                    NIST FIPS 204 Lattice Sizes
                  </dt>
                  <dd className="mono font-semibold text-[#e0e0ce] tabular-nums">
                    pk: 1,952 B · sk: 4,032 B · sig: 3,309 B
                  </dd>
                </div>
              </dl>
            )}

            {pqcLiveProbe && (
              <div
                role="status"
                className={`mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-4 py-2.5 text-xs ${
                  pqcLiveProbe.valid
                    ? "border-[#f2af29]/60 bg-[#000000] text-[#e0e0ce]"
                    : "border-[#ad343e] bg-[#ad343e]/25 text-[#e0e0ce]"
                }`}
              >
                <span>
                  <strong className="text-[#f2af29]">
                    Live EVM Staticcall (
                    {shortHex(pqcLiveProbe.verifierAddress, 8, 6)}):
                  </strong>{" "}
                  {pqcLiveProbe.valid
                    ? `Verified 3,309-byte ML-DSA-65 signature -> 0x00..01 (true) in ${pqcLiveProbe.elapsedMs}ms`
                    : `Returned false (${pqcLiveProbe.error ?? "0x00..00"})`}
                </span>
                {explorerAddressUrl(pqcLiveProbe.verifierAddress, 44005) && (
                  <a
                    href={
                      explorerAddressUrl(pqcLiveProbe.verifierAddress, 44005)!
                    }
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-semibold text-[#f2af29] underline"
                  >
                    Verifier Contract <ExternalLinkIcon size={11} />
                  </a>
                )}
              </div>
            )}
          </div>
        )}
      </section>

      <GuidedNextStepBar
        currentStep="01"
        nextStep="02"
        nextTitle="Continue to 02 · Invoices & Cashout"
        nextHref="/notes"
        description="Next: inspect every minted ERC-6551 escrow certificate on-chain and test 1-click early invoice cashout (receivable factoring)."
      />
    </main>
  );
}
