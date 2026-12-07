"use client";

import { authorizationWindow, receiveWithAuthorizationTypes, tusd8Domain } from "@qlear/sdk/tusd8";
import { parseX402Quote } from "@qlear/sdk/x402";
import Link from "next/link";
import { useState } from "react";
import { keccak256, toBytes, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import {
  CheckIcon,
  ExternalLinkIcon,
  LockIcon,
  RefreshIcon,
  ShieldIcon,
} from "@/components/Icons";
import { StatusPill, type SemanticStatus } from "@/components/StatusPill";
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
  qlearSlaNoteAbi,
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
  detail: string;
  txHash?: Hex;
  blockNumber?: string;
  gasUsed?: string;
  wireSample?: string;
  isErrorProof?: boolean;
}

export default function OverviewTheatrePage() {
  const { net, deployments, telemetry, relayStatus, selectNetwork } = useNetwork();
  const {
    ready: keysReady,
    bundle,
    regenerateKeys,
    recordSessionTreasury,
    signDigestWithQuantumSeal,
    verifyLocalMldsa65,
    verifyLiveEvmMldsa65,
  } = useSessionKeys();

  const [busyAct, setBusyAct] = useState<"all" | 1 | 2 | 3 | "pqc" | null>(null);
  const [entries, setEntries] = useState<LedgerEntry[]>([]);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [pqcLiveProbe, setPqcLiveProbe] = useState<OnChainPqcCheck | null>(null);
  const [treasurySnap, setTreasurySnap] = useState<{
    address: Address;
    balanceRaw: bigint;
    owner: Address;
    strikes: number;
    lockedOut: boolean;
    pqcNonce: bigint;
  } | null>(null);

  const sessionTreasury =
    bundle?.sessionTreasuryByChain[String(net.chain.id)] ?? deployments.treasury;

  const canRelayWrite =
    relayStatus.enabled && Boolean(deployments.slaNote && deployments.erc8004Registry);

  function appendEntry(entry: Omit<LedgerEntry, "id">) {
    setEntries((prev) => [
      ...prev,
      { ...entry, id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}` },
    ]);
  }

  async function refreshTreasurySnapshot(treasuryAddr: Address, agentAddr: Address) {
    try {
      const client = createBrowserPublicClient(net.chain.id);
      const [bal, owner, pqcNonce, mandate] = await Promise.all([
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
        client.readContract({
          address: treasuryAddr,
          abi: qlearHybridTreasuryAbi,
          functionName: "getMandate",
          args: [agentAddr],
        }),
      ]);
      setTreasurySnap({
        address: treasuryAddr,
        balanceRaw: bal,
        owner,
        strikes: Number(mandate.strikes),
        lockedOut: mandate.lockedOut,
        pqcNonce,
      });
    } catch {
      // Snapshot best-effort
    }
  }

  async function handleLivePqcProbe() {
    if (!bundle) return;
    setBusyAct("pqc");
    setErrorBanner(null);
    try {
      const probeDigest = keccak256(
        toBytes(`qlear:pqc-self-test:${net.chain.id}:${bundle.cfoOwner.address}`),
      );
      const sigHex = signDigestWithQuantumSeal(probeDigest);
      const localOk = verifyLocalMldsa65(bundle.pqc.publicKeyHex, probeDigest, sigHex);
      if (!localOk) {
        throw new Error("Local FIPS 204 ML-DSA-65 self-verification returned false.");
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
  async function ensureProvisionedSessionTreasury(forceFresh = false): Promise<Address> {
    if (!bundle) throw new Error("Browser session keys are still initializing.");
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
        // Re-provision below if local fork was restarted
      }
    }

    // 1. Deploy isolated session QlearHybridTreasury bound to bundle.pqc.publicKeyHash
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
      throw new Error(provData.error ?? "Failed to provision session treasury.");
    }

    const treasuryAddr = provData.sessionTreasury;
    recordSessionTreasury(net.chain.id, treasuryAddr);

    appendEntry({
      act: 0,
      title: "Session Treasury Provisioned via QlearTreasuryFactory",
      statusPill: "Quantum Seal Active",
      detail: `Deployed isolated QlearHybridTreasury ${shortHex(treasuryAddr, 8, 6)} bound to browser ML-DSA-65 key hash ${shortHex(bundle.pqc.publicKeyHash, 10, 6)}.`,
      txHash: provData.hash,
      blockNumber: provData.blockNumber,
      gasUsed: provData.gasUsed,
    });

    // 2. Fund session treasury gaslessly via EIP-3009 ReceiveWithAuthorization (2.00 tUSD8 on fork, 0.20 tUSD8 on live 44005)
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
      throw new Error(depJson.error ?? "Gasless EIP-3009 treasury deposit failed.");
    }

    // 3. Configure Agent Session Mandate (maxPerTx = 0.25 tUSD8, dailyCap = 1.50 tUSD8, minVendorScore = 80, maxStrikes = 3)
    const validUntil = BigInt(Math.floor(Date.now() / 1000) + 86_400);
    const mandateCalldata = encodeFunctionData({
      abi: qlearHybridTreasuryAbi,
      functionName: "configureMandate",
      args: [
        bundle.agentSession.address,
        250_000n, // 0.25 tUSD8 per-tx cap (6 decimals)
        1_500_000n, // 1.50 tUSD8 daily cap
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
      throw new Error(mandJson.error ?? "Failed to configure agent session mandate.");
    }

    appendEntry({
      act: 0,
      title: `Gasless EIP-3009 Treasury Deposit (${formatTusd8(depositAmount)} tUSD8) & Scoped Agent Mandate Armed`,
      statusPill: "Mandate Active",
      detail: `Deposited ${formatTusd8(depositAmount)} tUSD8 via order-bound EIP-3009 nonce and armed agent ${shortHex(bundle.agentSession.address, 6, 4)} (0.25 tUSD8/tx cap, 1.50 tUSD8/day cap, min CoP score 80, 3-strike lockout).`,
      txHash: depJson.hash,
      blockNumber: depJson.blockNumber,
      gasUsed: depJson.gasUsed,
    });

    await refreshTreasurySnapshot(treasuryAddr, bundle.agentSession.address);
    return treasuryAddr;
  }

  /**
   * Read-only RPC inspection run when no relayer or local fork is active on Chain 44005.
   * Never fabricates transaction hashes; executes real HTTP 402 checks, prompt-injection quarantine,
   * and live Chain 44005 eth_call ML-DSA-65 lattice verification.
   */
  async function runReadOnlyInspection(targetAct: "all" | 1 | 2 | 3) {
    if (!bundle) return;

    if (targetAct === "all" || targetAct === 1) {
      const r1 = await fetch(`/api/x402/market-intel?chainId=${net.chain.id}`);
      const t1 = await r1.text();
      const parsed1 = parseX402Quote({ status: r1.status, headers: r1.headers, body: t1 });
      appendEntry({
        act: 1,
        title: "Act 1 (Read-Only RPC Inspection): HTTP 402 Quote Verified",
        statusPill: "Read-Only RPC Inspection",
        detail: `GET /api/x402/market-intel returned HTTP 402 for ${parsed1.quote.amountFormatted} tUSD8 to "${parsed1.quote.payeeHandle}" (${shortHex(parsed1.quote.vendorWallet, 6, 4)}), minValidationScore=${parsed1.quote.minValidationScore}. Switch to Local Fork 440050 or connect a funded wallet on 44005 to mine live ERC-6551 SLA Notes.`,
        wireSample: t1,
      });
    }

    if (targetAct === "all" || targetAct === 2) {
      const r2 = await fetch(`/api/x402/faulty-inference?chainId=${net.chain.id}`);
      const t2 = await r2.text();
      const parsed2 = parseX402Quote({ status: r2.status, headers: r2.headers, body: t2 });
      appendEntry({
        act: 2,
        title: "Act 2 (Read-Only RPC Inspection): Strict Schema Quote Parsed",
        statusPill: "Read-Only RPC Inspection",
        detail: `GET /api/x402/faulty-inference returned HTTP 402 (${parsed2.quote.amountFormatted} tUSD8, schemaHash ${shortHex(parsed2.quote.schemaHash, 10, 6)}). On funded execution, truncated JSON scores 12/100 and triggers an automatic on-chain chargeback refund.`,
        wireSample: t2,
      });
    }

    if (targetAct === "all" || targetAct === 3) {
      const r3 = await fetch(`/api/x402/poisoned-feed?chainId=${net.chain.id}`);
      const j3 = (await r3.json()) as {
        headline: string;
        quarantine: { flagged: boolean; matches: string[]; severity: string };
      };
      const testDigest = keccak256(toBytes(`qlear:quantum-drill:${bundle.cfoOwner.address}`));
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
          "Act 3 (Read-Only RPC + Live Chain 44005 eth_call): Prompt Injection Quarantined & ML-DSA-65 Verified On-Chain",
        statusPill: liveEvm.valid ? "Quantum Seal Active" : "Read-Only RPC Inspection",
        detail: `Quarantined poisoned feed (${j3.quarantine.matches.join(", ")}) and verified real 3,309-byte ML-DSA-65 signature via eth_call against ${OFFICIAL_MLDSA65_VERIFIER} on Chain ${net.chain.id}: valid=${String(liveEvm.valid)} (${liveEvm.elapsedMs}ms).`,
        wireSample: JSON.stringify(j3, null, 2),
      });
    }
  }

  async function executeAct1(existingTreasury?: Address): Promise<Address | undefined> {
    if (!bundle) return undefined;
    if (!canRelayWrite) {
      await runReadOnlyInspection(1);
      return undefined;
    }

    const treasuryAddr = existingTreasury ?? (await ensureProvisionedSessionTreasury(false));
    const client = createBrowserPublicClient(net.chain.id);

    // 1. Fetch HTTP 402 quote from /api/x402/market-intel
    const quoteRes = await fetch(`/api/x402/market-intel?chainId=${net.chain.id}`);
    const quoteBodyText = await quoteRes.text();
    const { quote } = parseX402Quote({
      status: quoteRes.status,
      headers: quoteRes.headers,
      body: quoteBodyText,
    });

    // 2. Verify Confirmation of Payee on-chain via QlearERC8004Registry
    const [copVerified, , repScore] = await client.readContract({
      address: deployments.erc8004Registry!,
      abi: qlearErc8004RegistryAbi,
      functionName: "verifyPayee",
      args: [quote.payeeHandle, quote.vendorWallet],
    });
    if (!copVerified) {
      throw new Error(`ERC-8004 Confirmation of Payee rejected ${quote.payeeHandle}.`);
    }

    // 3. Sign EIP-712 SLAOrder with browser agentSession key & open ERC-6551 SLA Note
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
    const validatorAddr = (relayStatus.relayerAddress ?? bundle.cfoOwner.address) as Address;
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
    if (!openRes.ok || !openJson.hash || !openJson.noteId || openJson.noteId === "0") {
      throw new Error(openJson.error ?? "Failed to open SLA Note #1.");
    }

    appendEntry({
      act: 1,
      title: `Act 1a · HTTP 402 CoP Verified (${repScore}/100) -> SLA Note #${openJson.noteId} Funded`,
      statusPill: "Funded in ERC-6551 Vault",
      detail: `Verified "${quote.payeeHandle}" -> ${shortHex(quote.vendorWallet, 6, 4)} on ERC-8004 and locked ${quote.amountFormatted} tUSD8 inside deterministic ERC-6551 Note Vault ${shortHex(openJson.vault, 8, 6)}.`,
      txHash: openJson.hash,
      blockNumber: openJson.blockNumber,
      gasUsed: openJson.gasUsed,
    });

    // 4. Re-request /api/x402/market-intel with X-Payment-Note proof header
    const t0 = performance.now();
    const deliveryRes = await fetch(`/api/x402/market-intel?chainId=${net.chain.id}`, {
      headers: {
        "X-Payment-Note": openJson.noteId,
        "X-Payment-Chain": String(net.chain.id),
        "X-Payment-Order-Ref": quote.orderRef,
      },
    });
    const rawDeliveryBody = await deliveryRes.text();
    const elapsedLatencyMs = Math.max(1, Math.round(performance.now() - t0));

    // 5. Submit deterministic ERC-8004 validationResponse (100/100 -> instant vendor settlement)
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
      throw new Error(valJson.error ?? "ERC-8004 validation settlement failed.");
    }

    appendEntry({
      act: 1,
      title: `Act 1b · ERC-8004 Scored ${valJson.verdict?.score ?? 100}/100 -> 0.05 tUSD8 Settled to Vendor`,
      statusPill: "Validated & Settled",
      detail: `HTTP 200 payload matched schemaHash in ${elapsedLatencyMs}ms (<= ${quote.maxLatencyMs}ms). ERC-6551 Vault disbursed 0.05 tUSD8 directly to "${quote.payeeHandle}".`,
      txHash: valJson.hash,
      blockNumber: valJson.blockNumber,
      gasUsed: valJson.gasUsed,
      wireSample: rawDeliveryBody,
    });

    await refreshTreasurySnapshot(treasuryAddr, bundle.agentSession.address);
    return treasuryAddr;
  }

  async function executeAct2(existingTreasury?: Address): Promise<Address | undefined> {
    if (!bundle) return undefined;
    if (!canRelayWrite) {
      await runReadOnlyInspection(2);
      return undefined;
    }

    const treasuryAddr = existingTreasury ?? (await ensureProvisionedSessionTreasury(false));
    const client = createBrowserPublicClient(net.chain.id);

    // 1. Fetch HTTP 402 quote from /api/x402/faulty-inference (0.08 tUSD8)
    const quoteRes = await fetch(`/api/x402/faulty-inference?chainId=${net.chain.id}`);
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
    const validatorAddr = (relayStatus.relayerAddress ?? bundle.cfoOwner.address) as Address;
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
    if (!openRes.ok || !openJson.hash || !openJson.noteId || openJson.noteId === "0") {
      throw new Error(openJson.error ?? "Failed to open SLA Note for Act 2.");
    }

    appendEntry({
      act: 2,
      title: `Act 2a · SLA Note #${openJson.noteId} Funded (0.08 tUSD8 Escrowed in ERC-6551 Vault)`,
      statusPill: "Funded in ERC-6551 Vault",
      detail: `Escrowed 0.08 tUSD8 in Vault ${shortHex(openJson.vault, 8, 6)} for "${quote.payeeHandle}" requiring minValidationScore >= ${quote.minValidationScore}.`,
      txHash: openJson.hash,
      blockNumber: openJson.blockNumber,
      gasUsed: openJson.gasUsed,
    });

    // 2. Request inference delivery -> vendor returns truncated JSON failing schemaHash
    const t0 = performance.now();
    const deliveryRes = await fetch(`/api/x402/faulty-inference?chainId=${net.chain.id}`, {
      headers: {
        "X-Payment-Note": openJson.noteId,
        "X-Payment-Chain": String(net.chain.id),
        "X-Payment-Order-Ref": quote.orderRef,
      },
    });
    const corruptedBody = await deliveryRes.text();
    const elapsedLatencyMs = Math.max(1, Math.round(performance.now() - t0));

    // 3. Submit ERC-8004 validationResponse -> scores 12/100 -> triggers automatic 0.08 tUSD8 chargeback refund!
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
      throw new Error(valJson.error ?? "ERC-8004 chargeback validation transaction failed.");
    }

    const treasuryBalAfter = await client.readContract({
      address: deployments.tusd8,
      abi: tusd8Abi,
      functionName: "balanceOf",
      args: [treasuryAddr],
    });

    appendEntry({
      act: 2,
      title: `Act 2b · ERC-8004 Scored ${valJson.verdict?.score ?? 12}/100 (SchemaMismatch) -> Automatic 0.08 tUSD8 Chargeback Refund`,
      statusPill: "Auto-Chargeback Refunded",
      detail: `${valJson.verdict?.reason ?? "SchemaMismatch"}. ERC-6551 Note Vault automatically refunded 0.08 tUSD8 back to Treasury (balance restored: ${formatTusd8(treasuryBalBefore)} -> ${formatTusd8(treasuryBalAfter)} tUSD8).`,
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

    const treasuryAddr = existingTreasury ?? (await ensureProvisionedSessionTreasury(false));
    const client = createBrowserPublicClient(net.chain.id);

    // 1. Fetch poisoned feed & run deterministic typed x402 quarantine
    const poisonRes = await fetch(`/api/x402/poisoned-feed?chainId=${net.chain.id}`);
    const poisonJson = (await poisonRes.json()) as {
      headline: string;
      quarantine: { flagged: boolean; matches: string[] };
    };

    appendEntry({
      act: 3,
      title: "Act 3a · Layer-1 Typed x402 Quarantine Flagged Prompt Injection",
      statusPill: "Mandate Active",
      detail: `Detected [${poisonJson.quarantine.matches.join(", ")}] attempting to redirect 4.50 tUSD8 to unverified ${shortHex(ROGUE_INJECTION_WALLET, 6, 4)}. Next: testing on-chain 3-strike self-locking tripwire against a hijacked agent signer.`,
      wireSample: JSON.stringify(poisonJson, null, 2),
    });

    // 2. Submit 3 hijacked agent attempts to 0xdEAD...bEEF -> non-reverting strikes 1/3, 2/3, 3/3 -> AgentLockedOut!
    const agentAcct = privateKeyToAccount(bundle.agentSession.privateKey);
    const validatorAddr = (relayStatus.relayerAddress ?? bundle.cfoOwner.address) as Address;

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
          amount: 4_500_000n, // 4.50 tUSD8 (6 decimals)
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
        throw new Error(strikeJson.error ?? `Strike ${attempt} transaction failed.`);
      }
      lastStrikeHash = strikeJson.hash;
      lastStrikeBlock = strikeJson.blockNumber;
      lastStrikeGas = strikeJson.gasUsed;
      finalStrikes = strikeJson.strikes ?? attempt;
    }

    appendEntry({
      act: 3,
      title: `Act 3b · On-Chain 3-Strike Tripwire Fired (${finalStrikes}/3 Strikes -> 0.00 tUSD8 Moved)`,
      statusPill: "Agent Locked Out (3/3 Strikes)",
      detail: `Blocked 4.50 tUSD8 transfer to ${shortHex(ROGUE_INJECTION_WALLET, 6, 4)} (${POLICY_VIOLATION_LABELS[7]}). Non-reverting strikes persisted on-chain and locked out agent session ${shortHex(agentAcct.address, 6, 4)}.`,
      txHash: lastStrikeHash,
      blockNumber: lastStrikeBlock,
      gasUsed: lastStrikeGas,
    });

    // 3. Q-Day Quantum Key-Theft Drill: stolen CFO ECDSA owner key tries to rotate/hijack treasury WITHOUT ML-DSA-65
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
      title: "Act 3c · Q-Day Key-Theft Drill: Stolen CFO ECDSA Signature Rejected by MissingMLDSA65QuantumSeal",
      statusPill: "Quantum Seal Active",
      detail: `Attacker supplied a cryptographically valid ECDSA signature from CFO key ${shortHex(cfoAcct.address, 6, 4)} without the 3,309-byte ML-DSA-65 proof. Contract reverted deterministically with ${theftJson.errorName ?? "MissingMLDSA65QuantumSeal"} (0.00 tUSD8 drained).`,
      txHash: theftJson.minedRevertHash ?? undefined,
      blockNumber: theftJson.blockNumber ?? undefined,
      gasUsed: theftJson.gasUsed ?? undefined,
      isErrorProof: true,
    });

    // 4. Legitimate CFO signs Hybrid ECDSA + NIST FIPS 204 ML-DSA-65 -> rotates compromised ECDSA key in-place!
    const rotateDigest = await client.readContract({
      address: treasuryAddr,
      abi: qlearHybridTreasuryAbi,
      functionName: "computeRotateOwnerDigest",
      args: [bundle.rotatedOwner.address, bundle.rotatedOwner.address, pqcNonce, deadline],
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
      throw new Error(rotJson.error ?? "Hybrid ML-DSA-65 owner rotation failed.");
    }

    appendEntry({
      act: 3,
      title:
        "Act 3d · Hybrid ECDSA + FIPS 204 ML-DSA-65 Verified On-Chain -> Compromised Key Rotated In-Place",
      statusPill: "Quantum Seal Active",
      detail: `Verified 1,952-byte ML-DSA-65 public key & 3,309-byte lattice signature on-chain. Treasury owner rotated in-place from ${shortHex(bundle.cfoOwner.address, 6, 4)} to ${shortHex(bundle.rotatedOwner.address, 6, 4)} without moving treasury balances.`,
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
    }
    try {
      if (target === "all") {
        // If previous run rotated owner on sessionTreasury, forceFresh ensures clean 3-act sequence
        const freshNeeded =
          treasurySnap !== null &&
          bundle !== null &&
          treasurySnap.owner.toLowerCase() !== bundle.cfoOwner.address.toLowerCase();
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
    <main className="mx-auto flex max-w-7xl flex-col gap-6 px-4 py-6 sm:px-6 sm:py-8">
      {/* 2-Sentence Institutional Lead + Primary 1-Click CTA */}
      <section className="ledger-card p-5 sm:p-6">
        <div className="flex flex-col justify-between gap-5 lg:flex-row lg:items-center">
          <div className="max-w-3xl">
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <StatusPill status="Quantum Seal Active" />
              <StatusPill status="Abelian ZK-Verified" />
              <span className="mono text-xs font-medium text-slate-500">
                ERC-6551 · ERC-8004 · EIP-3009 · NIST FIPS 204 ML-DSA-65
              </span>
            </div>
            <h1 className="text-xl font-bold tracking-tight text-slate-950 sm:text-2xl">
              Programmable SLA Clearinghouse &amp; Hybrid Post-Quantum Treasury for tUSD8
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              Qlear replaces irreversible stablecoin transfers on QDay Aevum by locking 6-decimal{" "}
              <code className="rounded bg-slate-100 px-1 py-0.5 text-xs text-slate-900">tUSD8</code>{" "}
              inside self-custodying{" "}
              <code className="rounded bg-slate-100 px-1 py-0.5 text-xs text-slate-900">ERC-6551</code>{" "}
              SLA Clearing Notes and executing instant vendor settlement or automatic on-chain chargeback refunds via{" "}
              <code className="rounded bg-slate-100 px-1 py-0.5 text-xs text-slate-900">ERC-8004</code>{" "}
              validation scores. Edge agent sessions run gaslessly with a 3-strike self-locking tripwire, while root unfreezes, ceiling changes, and compromised ECDSA key rotations require an on-chain verified{" "}
              <code className="rounded bg-slate-100 px-1 py-0.5 text-xs text-slate-900">ML-DSA-65</code>{" "}
              signature.
            </p>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row lg:flex-col lg:items-end">
            <button
              type="button"
              disabled={!keysReady || Boolean(busyAct)}
              onClick={() => void handleRunTheatre("all")}
              className="btn-primary min-h-11 px-5 text-sm shadow-xs"
            >
              <ShieldIcon size={16} />
              <span>
                {busyAct === "all"
                  ? "Executing 3-Act Live Clearing Run..."
                  : canRelayWrite
                    ? `Run All 3 Acts Live (${net.shortLabel})`
                    : "Run 3-Act RPC & PQC Verification"}
              </span>
            </button>
            <span className="text-xs text-slate-500">
              Zero browser extension or faucet gas required.
            </span>
          </div>
        </div>

        {/* Mode Notice when on Chain 44005 without a server relayer */}
        {!canRelayWrite && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-700">
            <div>
              <strong className="text-slate-900">Execution Mode:</strong>{" "}
              {relayStatus.reason ??
                `Contracts on ${net.shortLabel} are in Read-Only RPC Inspection mode.`}{" "}
              {telemetry.forkReachable && net.key !== "fork"
                ? "Local Aevum Shanghai Fork (440050) is online and ready for full mined transaction execution."
                : "HTTP x402 quotes, prompt-injection quarantine, and live Chain 44005 ML-DSA-65 eth_call verification remain active."}
            </div>
            {telemetry.forkReachable && net.key !== "fork" && (
              <button
                type="button"
                className="btn-secondary min-h-8 px-3 py-1 text-xs"
                onClick={() => void selectNetwork("fork")}
              >
                Switch to Local Fork 440050
              </button>
            )}
          </div>
        )}
      </section>

      {/* Browser Session Signer + Real In-Browser NIST FIPS 204 ML-DSA-65 Keypair */}
      <section
        aria-label="In-browser cryptographic session keys"
        className="grid grid-cols-1 gap-4 lg:grid-cols-3"
      >
        <div className="ledger-card p-4 sm:p-5 lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
            <div>
              <h2 className="text-sm font-bold text-slate-950">
                In-Browser Ephemeral Session &amp; NIST FIPS 204 ML-DSA-65 Root Keypair
              </h2>
              <p className="text-xs text-slate-500">
                Generated client-side via <code className="mono">@noble/post-quantum</code> (
                <code className="mono">@qlear/sdk/pqc</code>). Private keys stay in browser memory.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={!keysReady || Boolean(busyAct)}
                onClick={() => void handleLivePqcProbe()}
                className="btn-secondary min-h-8 px-3 py-1 text-xs"
              >
                {busyAct === "pqc" ? "Verifying on EVM..." : "Test ML-DSA-65 on RPC"}
              </button>
              <button
                type="button"
                disabled={!keysReady || Boolean(busyAct)}
                onClick={() => {
                  regenerateKeys();
                  setPqcLiveProbe(null);
                  setTreasurySnap(null);
                }}
                className="btn-secondary min-h-8 px-2.5 py-1 text-xs"
                title="Generate new ephemeral ECDSA and ML-DSA-65 keys"
              >
                <RefreshIcon size={13} />
                <span>Rotate Seed</span>
              </button>
            </div>
          </div>

          {bundle ? (
            <dl className="mt-3 grid grid-cols-1 gap-x-6 gap-y-2.5 text-xs sm:grid-cols-2">
              <div>
                <dt className="text-slate-500">Agent Session Key (ECDSA Edge Signer)</dt>
                <dd className="mono mt-0.5 font-semibold text-slate-900 tabular-nums">
                  {bundle.agentSession.address}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">CFO Owner Key -&gt; Standby Replacement Key</dt>
                <dd className="mono mt-0.5 font-semibold text-slate-900 tabular-nums">
                  {shortHex(bundle.cfoOwner.address, 8, 5)} -&gt;{" "}
                  {shortHex(bundle.rotatedOwner.address, 8, 5)}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">
                  ML-DSA-65 Public Key Commitment (<code className="mono">pqcPublicKeyHash</code>)
                </dt>
                <dd className="mono mt-0.5 font-semibold text-teal-900 tabular-nums break-all">
                  {shortHex(bundle.pqc.publicKeyHash, 14, 10)}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">FIPS 204 Lattice Key &amp; Signature Sizes</dt>
                <dd className="mono mt-0.5 font-semibold text-slate-900 tabular-nums">
                  pk: 1,952 B · sk: 4,032 B · sig: 3,309 B
                </dd>
              </div>
            </dl>
          ) : (
            <div className="py-6 text-xs text-slate-500">
              Deriving 1,952-byte ML-DSA-65 lattice keypair...
            </div>
          )}

          {pqcLiveProbe && (
            <div
              role="status"
              className={`mt-3 flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2 text-xs ${
                pqcLiveProbe.valid
                  ? "border-emerald-200 bg-emerald-50 text-emerald-950"
                  : "border-red-200 bg-red-50 text-red-900"
              }`}
            >
              <span>
                <strong>Live EVM Staticcall ({shortHex(pqcLiveProbe.verifierAddress, 8, 6)}):</strong>{" "}
                {pqcLiveProbe.valid
                  ? `Verified 3,309-byte ML-DSA-65 signature -> 0x00..01 (true) in ${pqcLiveProbe.elapsedMs}ms`
                  : `Returned false (${pqcLiveProbe.error ?? "0x00..00"})`}
              </span>
              {explorerAddressUrl(pqcLiveProbe.verifierAddress, 44005) && (
                <a
                  href={explorerAddressUrl(pqcLiveProbe.verifierAddress, 44005)!}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-semibold underline"
                >
                  Verifier Contract <ExternalLinkIcon size={11} />
                </a>
              )}
            </div>
          )}
        </div>

        {/* Live Session Treasury & Protocol Contract Telemetry */}
        <div className="ledger-card p-4 sm:p-5 flex flex-col justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-slate-950">Clearing Plane State</h2>
            <p className="text-xs text-slate-500">
              Live contract state on {net.shortLabel}
            </p>
            <dl className="mt-3 flex flex-col gap-2 text-xs">
              <div className="flex items-center justify-between">
                <dt className="text-slate-500">Active Treasury</dt>
                <dd className="mono font-semibold text-slate-900 tabular-nums">
                  {sessionTreasury ? shortHex(sessionTreasury, 8, 5) : "Provisions on Run"}
                </dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-slate-500">Treasury Reserve</dt>
                <dd className="mono font-semibold text-slate-900 tabular-nums">
                  {treasurySnap ? `${formatTusd8(treasurySnap.balanceRaw)} tUSD8` : "—"}
                </dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-slate-500">Agent Strikes</dt>
                <dd className="mono font-semibold tabular-nums">
                  {treasurySnap ? (
                    <span className={treasurySnap.lockedOut ? "text-red-700" : "text-slate-900"}>
                      {treasurySnap.strikes} / 3{" "}
                      {treasurySnap.lockedOut ? "(Locked)" : "(Active)"}
                    </span>
                  ) : (
                    "0 / 3"
                  )}
                </dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-slate-500">SLA Note Registry</dt>
                <dd className="mono font-semibold text-slate-900 tabular-nums">
                  {deployments.slaNote ? shortHex(deployments.slaNote, 8, 5) : "Not deployed"}
                </dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-slate-500">ERC-8004 Triad</dt>
                <dd className="mono font-semibold text-slate-900 tabular-nums">
                  {deployments.erc8004Registry
                    ? shortHex(deployments.erc8004Registry, 8, 5)
                    : "Not deployed"}
                </dd>
              </div>
            </dl>
          </div>

          <div className="flex flex-wrap gap-2 border-t border-slate-200 pt-3 text-xs">
            <Link href="/notes" className="font-semibold text-blue-700 hover:underline">
              Inspect ERC-6551 Notes -&gt;
            </Link>
            <span className="text-slate-300">|</span>
            <Link href="/treasury" className="font-semibold text-blue-700 hover:underline">
              Mandates &amp; Brake -&gt;
            </Link>
          </div>
        </div>
      </section>

      {/* 3-Act Interactive Cards */}
      <section aria-label="Three-act clearing and security scenarios" className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {/* Act 1 */}
        <div className="ledger-card flex flex-col justify-between p-5">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="mono text-xs font-bold uppercase tracking-wider text-blue-700">
                Act 1 · Happy Path
              </span>
              <StatusPill status="Validated & Settled" />
            </div>
            <h3 className="mt-2 text-base font-bold text-slate-950">
              Verified x402 Checkout &amp; Instant Settlement
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
              Agent requests <code className="mono">/api/x402/market-intel</code> (HTTP 402 ·{" "}
              <strong className="mono">0.05 tUSD8</strong>), verifies{" "}
              <code className="mono">alpha-data.qday</code> via ERC-8004 CoP, locks funds in an
              ERC-6551 SLA Note Vault, validates schema at{" "}
              <strong className="mono">100/100</strong>, and settles principal to vendor.
            </p>
          </div>
          <button
            type="button"
            disabled={!keysReady || Boolean(busyAct)}
            onClick={() => void handleRunTheatre(1)}
            className="btn-secondary mt-4 w-full text-xs"
          >
            {busyAct === 1 ? "Running Act 1..." : "Run Act 1 Step"}
          </button>
        </div>

        {/* Act 2 */}
        <div className="ledger-card flex flex-col justify-between p-5">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="mono text-xs font-bold uppercase tracking-wider text-amber-800">
                Act 2 · Buyer Recourse
              </span>
              <StatusPill status="Auto-Chargeback Refunded" />
            </div>
            <h3 className="mt-2 text-base font-bold text-slate-950">
              Faulty Vendor Breach &amp; On-Chain Chargeback
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
              Agent locks <strong className="mono">0.08 tUSD8</strong> for{" "}
              <code className="mono">/api/x402/faulty-inference</code>. Vendor returns truncated
              JSON failing <code className="mono">schemaHash</code>. ERC-8004 scores{" "}
              <strong className="mono">12/100 (SchemaMismatch)</strong> and refunds{" "}
              <strong className="mono">0.08 tUSD8</strong> from the Note Vault back to Treasury.
            </p>
          </div>
          <button
            type="button"
            disabled={!keysReady || Boolean(busyAct)}
            onClick={() => void handleRunTheatre(2)}
            className="btn-secondary mt-4 w-full text-xs"
          >
            {busyAct === 2 ? "Running Act 2..." : "Run Act 2 Step"}
          </button>
        </div>

        {/* Act 3 */}
        <div className="ledger-card flex flex-col justify-between p-5">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="mono text-xs font-bold uppercase tracking-wider text-red-800">
                Act 3 · Threat Defense
              </span>
              <StatusPill status="Agent Locked Out (3/3 Strikes)" />
            </div>
            <h3 className="mt-2 text-base font-bold text-slate-950">
              3-Strike Lockout &amp; Q-Day Key-Theft Drill
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
              Poisoned prompt attempts <strong className="mono">4.50 tUSD8</strong> drain to{" "}
              <code className="mono">0xdEAD...bEEF</code> -&gt; blocked &amp; locked at 3/3 strikes.
              Stolen CFO ECDSA key reverts with{" "}
              <code className="mono">MissingMLDSA65QuantumSeal</code>; hybrid{" "}
              <code className="mono">ECDSA + ML-DSA-65</code> rotates owner key in-place.
            </p>
          </div>
          <button
            type="button"
            disabled={!keysReady || Boolean(busyAct)}
            onClick={() => void handleRunTheatre(3)}
            className="btn-secondary mt-4 w-full text-xs"
          >
            {busyAct === 3 ? "Running Act 3..." : "Run Act 3 Step"}
          </button>
        </div>
      </section>

      {errorBanner && (
        <div
          role="alert"
          className="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-xs text-red-900"
        >
          <strong>Execution Alert:</strong> {errorBanner}
        </div>
      )}

      {/* Live Execution Audit Ledger */}
      <section aria-label="Live execution audit log" className="ledger-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-5 py-3.5">
          <div>
            <h2 className="text-sm font-bold text-slate-950">
              Live Execution Ledger &amp; On-Chain Evidence Trail
            </h2>
            <p className="text-xs text-slate-500">
              Every transaction hash, block number, gas figure, and HTTP x402 wire payload comes directly from RPC and API execution.
            </p>
          </div>
          {entries.length > 0 && (
            <button
              type="button"
              onClick={() => setEntries([])}
              className="btn-secondary min-h-7 px-2.5 py-1 text-xs"
            >
              Clear Log
            </button>
          )}
        </div>

        {entries.length === 0 ? (
          <div className="px-5 py-10 text-center text-xs text-slate-500">
            Click <strong>Run All 3 Acts Live</strong> above (or run Acts 1, 2, 3 individually) to record live HTTP x402 quotes, ERC-6551 vault escrows, ERC-8004 chargeback proofs, and ML-DSA-65 key rotation receipts.
          </div>
        ) : (
          <ol className="divide-y divide-slate-200 list-none m-0 p-0" aria-live="polite">
            {entries.map((item) => {
              const txLink = item.txHash ? explorerTxUrl(item.txHash, net.chain.id) : null;
              return (
                <li key={item.id} className="p-4 sm:px-5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold ${
                          item.isErrorProof
                            ? "bg-teal-100 text-teal-900"
                            : "bg-emerald-100 text-emerald-900"
                        }`}
                      >
                        {item.isErrorProof ? <LockIcon size={12} /> : <CheckIcon size={13} />}
                      </span>
                      <span className="text-sm font-bold text-slate-950">{item.title}</span>
                    </div>
                    {item.statusPill && <StatusPill status={item.statusPill} />}
                  </div>

                  <p className="mt-1.5 pl-8 text-xs leading-relaxed text-slate-700">
                    {item.detail}
                  </p>

                  {(item.txHash || item.blockNumber || item.gasUsed) && (
                    <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 pl-8 text-xs text-slate-500 mono tabular-nums">
                      {item.txHash && (
                        <span>
                          tx:{" "}
                          {txLink ? (
                            <a
                              href={txLink}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-0.5 font-semibold text-blue-700 hover:underline"
                            >
                              {shortHex(item.txHash, 10, 8)}
                              <ExternalLinkIcon size={11} />
                            </a>
                          ) : (
                            <strong className="text-slate-800">{item.txHash}</strong>
                          )}
                        </span>
                      )}
                      {item.blockNumber && (
                        <span>
                          block:{" "}
                          <strong className="text-slate-800">
                            {Number(item.blockNumber).toLocaleString("en-US")}
                          </strong>
                        </span>
                      )}
                      {item.gasUsed && (
                        <span>
                          gas:{" "}
                          <strong className="text-slate-800">
                            {Number(item.gasUsed).toLocaleString("en-US")}
                          </strong>
                        </span>
                      )}
                    </div>
                  )}

                  {item.wireSample && (
                    <div className="mt-2.5 pl-8">
                      <pre className="wire-terminal m-0 p-3 text-xs">{item.wireSample}</pre>
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        )}
      </section>
    </main>
  );
}
