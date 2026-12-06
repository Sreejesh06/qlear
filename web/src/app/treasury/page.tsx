"use client";

import { authorizationWindow, receiveWithAuthorizationTypes, tusd8Domain } from "@qlear/sdk/tusd8";
import { useCallback, useEffect, useState } from "react";
import { isAddress, keccak256, toBytes, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { ExternalLinkIcon, LockIcon, RefreshIcon, ShieldIcon } from "@/components/Icons";
import { StatusPill } from "@/components/StatusPill";
import {
  explorerTxUrl,
  formatTusd8,
  parseTusd8,
  shortHex,
} from "@/lib/chains";
import {
  DEFAULT_ALPHA_VENDOR_WALLET,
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
  createBrowserPublicClient,
  encodeFunctionData,
  signBrowserSessionLegacyTx,
} from "@/lib/qlearSigning";
import { useSessionKeys } from "@/lib/sessionKeys";
import { MARKET_INTEL_SCHEMA_HASH } from "@/lib/x402Definitions";

interface TreasuryStateSnapshot {
  address: Address;
  owner: Address;
  brakeKey: Address;
  pqcPublicKeyHash: Hex;
  pqcNonce: bigint;
  frozen: boolean;
  balanceRaw: bigint;
  dailyCeiling: bigint;
  spentToday: bigint;
  totalDeposited: bigint;
  totalOrderFunded: bigint;
  totalChargebacks: bigint;
  mandate: {
    maxPerTx: bigint;
    dailyCap: bigint;
    spentToday: bigint;
    validUntil: bigint;
    minVendorScore: number;
    maxStrikes: number;
    strikes: number;
    epoch: bigint;
    active: boolean;
    lockedOut: boolean;
  } | null;
}

export default function HybridTreasuryPage() {
  const { net, deployments, relayStatus } = useNetwork();
  const {
    bundle,
    recordSessionTreasury,
    signDigestWithQuantumSeal,
  } = useSessionKeys();

  const [snap, setSnap] = useState<TreasuryStateSnapshot | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    kind: "good" | "bad";
    text: string;
    txHash?: Hex;
  } | null>(null);

  // Deposit inputs
  const [depositAmountStr, setDepositAmountStr] = useState("1.00");

  // Mandate inputs
  const [maxPerTxStr, setMaxPerTxStr] = useState("0.25");
  const [dailyCapStr, setDailyCapStr] = useState("1.50");
  const [minScoreStr, setMinScoreStr] = useState("80");

  // Live checkOrder() preflight inputs
  const [preflightHandle, setPreflightHandle] = useState("alpha-data.qday");
  const [preflightWallet, setPreflightWallet] = useState<string>(DEFAULT_ALPHA_VENDOR_WALLET);
  const [preflightAmount, setPreflightAmount] = useState("0.05");
  const [preflightResult, setPreflightResult] = useState<{
    allowed: boolean;
    reasonCode: number;
    reasonLabel: string;
    currentStrikes: number;
    remainingDailyBudget: bigint;
  } | null>(null);

  // Quantum rotation target input
  const [rotationTarget, setRotationTarget] = useState("");

  useEffect(() => {
    if (bundle && !rotationTarget) {
      setRotationTarget(bundle.rotatedOwner.address);
    }
  }, [bundle, rotationTarget]);

  const activeTreasuryAddr =
    bundle?.sessionTreasuryByChain[String(net.chain.id)] ?? deployments.treasury ?? null;

  const loadTreasuryState = useCallback(async () => {
    if (!activeTreasuryAddr) {
      setSnap(null);
      return;
    }
    try {
      const client = createBrowserPublicClient(net.chain.id);
      const code = await client.getCode({ address: activeTreasuryAddr });
      if (!code || code === "0x") {
        setSnap(null);
        return;
      }

      const [
        owner,
        brakeKey,
        pqcPublicKeyHash,
        pqcNonce,
        frozen,
        balanceRaw,
        dailyCeiling,
        spentToday,
        totalDeposited,
        totalOrderFunded,
        totalChargebacks,
      ] = await Promise.all([
        client.readContract({
          address: activeTreasuryAddr,
          abi: qlearHybridTreasuryAbi,
          functionName: "owner",
        }),
        client.readContract({
          address: activeTreasuryAddr,
          abi: qlearHybridTreasuryAbi,
          functionName: "brakeKey",
        }),
        client.readContract({
          address: activeTreasuryAddr,
          abi: qlearHybridTreasuryAbi,
          functionName: "pqcPublicKeyHash",
        }),
        client.readContract({
          address: activeTreasuryAddr,
          abi: qlearHybridTreasuryAbi,
          functionName: "pqcNonce",
        }),
        client.readContract({
          address: activeTreasuryAddr,
          abi: qlearHybridTreasuryAbi,
          functionName: "frozen",
        }),
        client.readContract({
          address: deployments.tusd8,
          abi: tusd8Abi,
          functionName: "balanceOf",
          args: [activeTreasuryAddr],
        }),
        client.readContract({
          address: activeTreasuryAddr,
          abi: qlearHybridTreasuryAbi,
          functionName: "treasuryDailyCeiling",
        }),
        client.readContract({
          address: activeTreasuryAddr,
          abi: qlearHybridTreasuryAbi,
          functionName: "globalSpentToday",
        }),
        client.readContract({
          address: activeTreasuryAddr,
          abi: qlearHybridTreasuryAbi,
          functionName: "totalDeposited",
        }),
        client.readContract({
          address: activeTreasuryAddr,
          abi: qlearHybridTreasuryAbi,
          functionName: "totalOrderFunded",
        }),
        client.readContract({
          address: activeTreasuryAddr,
          abi: qlearHybridTreasuryAbi,
          functionName: "totalChargebacksReceived",
        }),
      ]);

      let mandateObj: TreasuryStateSnapshot["mandate"] = null;
      if (bundle?.agentSession.address) {
        const m = await client.readContract({
          address: activeTreasuryAddr,
          abi: qlearHybridTreasuryAbi,
          functionName: "getMandate",
          args: [bundle.agentSession.address],
        });
        mandateObj = {
          maxPerTx: m.maxPerTx,
          dailyCap: m.dailyCap,
          spentToday: m.spentToday,
          validUntil: m.validUntil,
          minVendorScore: Number(m.minVendorScore),
          maxStrikes: Number(m.maxStrikes),
          strikes: Number(m.strikes),
          epoch: m.epoch,
          active: m.active,
          lockedOut: m.lockedOut,
        };
      }

      // Sync alpha vendor wallet from on-chain registry if available
      if (deployments.erc8004Registry) {
        const [prof] = await client
          .readContract({
            address: deployments.erc8004Registry,
            abi: qlearErc8004RegistryAbi,
            functionName: "resolveHandle",
            args: ["alpha-data.qday"],
          })
          .catch(() => [{ wallet: DEFAULT_ALPHA_VENDOR_WALLET }]);
        setPreflightWallet((prev) =>
          prev === DEFAULT_ALPHA_VENDOR_WALLET ? prof.wallet : prev,
        );
      }

      setSnap({
        address: activeTreasuryAddr,
        owner,
        brakeKey,
        pqcPublicKeyHash,
        pqcNonce,
        frozen,
        balanceRaw,
        dailyCeiling,
        spentToday,
        totalDeposited,
        totalOrderFunded,
        totalChargebacks,
        mandate: mandateObj,
      });
    } catch {
      setSnap(null);
    }
  }, [
    activeTreasuryAddr,
    bundle?.agentSession.address,
    deployments.erc8004Registry,
    deployments.tusd8,
    net.chain.id,
  ]);

  useEffect(() => {
    void loadTreasuryState();
  }, [loadTreasuryState]);

  /** Resolves which browser ephemeral ECDSA key currently controls `snap.owner` */
  function resolveActiveOwnerPrivateKey(): Hex {
    if (!bundle) throw new Error("Browser session keys not ready.");
    if (
      snap &&
      snap.owner.toLowerCase() === bundle.rotatedOwner.address.toLowerCase()
    ) {
      return bundle.rotatedOwner.privateKey;
    }
    return bundle.cfoOwner.privateKey;
  }

  async function handleProvisionIsolatedTreasury() {
    if (!bundle) return;
    setFeedback(null);
    setBusy("provision");
    try {
      const res = await fetch("/api/relay", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "provision_session",
          chainId: net.chain.id,
          cfoOwner: bundle.cfoOwner.address,
          pqcPublicKeyHash: bundle.pqc.publicKeyHash,
        }),
      });
      const json = (await res.json()) as {
        hash?: Hex;
        sessionTreasury?: Address;
        error?: string;
      };
      if (!res.ok || !json.sessionTreasury || !json.hash) {
        throw new Error(json.error ?? "Failed to deploy isolated session treasury.");
      }
      recordSessionTreasury(net.chain.id, json.sessionTreasury);
      setFeedback({
        kind: "good",
        text: `Deployed isolated QlearHybridTreasury ${shortHex(json.sessionTreasury, 8, 6)} bound to your browser ML-DSA-65 public key hash.`,
        txHash: json.hash,
      });
      await loadTreasuryState();
    } catch (err) {
      setFeedback({ kind: "bad", text: explainError(err) });
    } finally {
      setBusy(null);
    }
  }

  async function handleGaslessDeposit() {
    if (!bundle || !snap) return;
    setFeedback(null);
    setBusy("deposit");
    try {
      const amountRaw = parseTusd8(depositAmountStr);
      if (amountRaw <= 0n) throw new Error("Deposit amount must be > 0 tUSD8.");

      const ownerKey = resolveActiveOwnerPrivateKey();
      const ownerAcct = privateKeyToAccount(ownerKey);

      if (net.chain.id === 440050) {
        await fetch("/api/relay", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "fork_faucet",
            chainId: net.chain.id,
            recipient: ownerAcct.address,
            amountRaw: amountRaw.toString(),
          }),
        });
      }

      const client = createBrowserPublicClient(net.chain.id);
      const depositId = keccak256(toBytes(`qlear:console-dep:${Date.now()}`));
      const nonce = await client.readContract({
        address: snap.address,
        abi: qlearHybridTreasuryAbi,
        functionName: "authorizationNonce",
        args: [depositId],
      });
      const { validAfter, validBefore } = authorizationWindow(600);
      const sig = await ownerAcct.signTypedData({
        domain: tusd8Domain(net.chain.id, deployments.tusd8),
        types: receiveWithAuthorizationTypes,
        primaryType: "ReceiveWithAuthorization",
        message: {
          from: ownerAcct.address,
          to: snap.address,
          value: amountRaw,
          validAfter,
          validBefore,
          nonce,
        },
      });

      const res = await fetch("/api/relay", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "deposit_with_authorization",
          chainId: net.chain.id,
          treasury: snap.address,
          depositId,
          from: ownerAcct.address,
          amount: amountRaw.toString(),
          validAfter: validAfter.toString(),
          validBefore: validBefore.toString(),
          signature: sig,
        }),
      });
      const json = (await res.json()) as { hash?: Hex; error?: string };
      if (!res.ok || !json.hash) {
        throw new Error(json.error ?? "Gasless EIP-3009 deposit failed.");
      }

      setFeedback({
        kind: "good",
        text: `Deposited ${formatTusd8(amountRaw)} tUSD8 via order-bound EIP-3009 ReceiveWithAuthorization (0 buyer gas).`,
        txHash: json.hash,
      });
      await loadTreasuryState();
    } catch (err) {
      setFeedback({ kind: "bad", text: explainError(err) });
    } finally {
      setBusy(null);
    }
  }

  async function handleConfigureMandate() {
    if (!bundle || !snap) return;
    setFeedback(null);
    setBusy("mandate");
    try {
      const maxPerTx = parseTusd8(maxPerTxStr);
      const dailyCap = parseTusd8(dailyCapStr);
      const minScore = Number(minScoreStr);
      if (maxPerTx <= 0n || dailyCap < maxPerTx || minScore < 0 || minScore > 100) {
        throw new Error("Check mandate bounds: 0 < maxPerTx <= dailyCap and minScore 0..100.");
      }
      const ownerKey = resolveActiveOwnerPrivateKey();
      const ownerAcct = privateKeyToAccount(ownerKey);

      if (net.chain.id === 440050) {
        await fetch("/api/relay", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "fork_faucet",
            chainId: net.chain.id,
            recipient: ownerAcct.address,
            amountRaw: "100000",
          }),
        });
      }

      const validUntil = BigInt(Math.floor(Date.now() / 1000) + 86_400);
      const data = encodeFunctionData({
        abi: qlearHybridTreasuryAbi,
        functionName: "configureMandate",
        args: [bundle.agentSession.address, maxPerTx, dailyCap, validUntil, minScore, 3],
      });
      const signedTx = await signBrowserSessionLegacyTx({
        chainId: net.chain.id,
        privateKey: ownerKey,
        to: snap.address,
        data,
      });

      const res = await fetch("/api/relay", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "broadcast_signed_tx",
          chainId: net.chain.id,
          signedTx,
        }),
      });
      const json = (await res.json()) as { hash?: Hex; error?: string };
      if (!res.ok || !json.hash) {
        throw new Error(json.error ?? "Configure mandate failed.");
      }

      setFeedback({
        kind: "good",
        text: `Configured mandate for ${shortHex(bundle.agentSession.address, 6, 4)}: maxPerTx=${formatTusd8(maxPerTx)} tUSD8, dailyCap=${formatTusd8(dailyCap)} tUSD8, minScore=${minScore}.`,
        txHash: json.hash,
      });
      await loadTreasuryState();
    } catch (err) {
      setFeedback({ kind: "bad", text: explainError(err) });
    } finally {
      setBusy(null);
    }
  }

  async function handleCheckOrderPreflight() {
    if (!bundle || !snap) return;
    setFeedback(null);
    setBusy("preflight");
    try {
      if (!isAddress(preflightWallet.trim())) {
        throw new Error("Enter a valid 0x payee wallet address for preflight.");
      }
      const amountRaw = parseTusd8(preflightAmount);
      const client = createBrowserPublicClient(net.chain.id);
      const nowSec = BigInt(Math.floor(Date.now() / 1000));
      const orderId = keccak256(toBytes(`qlear:preflight:${Date.now()}`));

      const [allowed, reason, currentStrikes, remainingDailyBudget] =
        await client.readContract({
          address: snap.address,
          abi: qlearHybridTreasuryAbi,
          functionName: "checkOrder",
          args: [
            bundle.agentSession.address,
            {
              orderId,
              payeeHandle: preflightHandle.trim(),
              vendorWallet: preflightWallet.trim() as Address,
              amount: amountRaw,
              minValidationScore: 85,
              slaDeadline: nowSec + 3600n,
              schemaHash: MARKET_INTEL_SCHEMA_HASH,
              validator: bundle.cfoOwner.address,
              orderURI: "https://qlear.qday.info/preflight",
            },
          ],
        });

      const code = Number(reason);
      setPreflightResult({
        allowed,
        reasonCode: code,
        reasonLabel: POLICY_VIOLATION_LABELS[code] ?? `Violation(${code})`,
        currentStrikes: Number(currentStrikes),
        remainingDailyBudget,
      });
    } catch (err) {
      setFeedback({ kind: "bad", text: explainError(err) });
    } finally {
      setBusy(null);
    }
  }

  async function handleTriggerFastBrake() {
    if (!bundle || !snap) return;
    setFeedback(null);
    setBusy("brake");
    try {
      const ownerKey = resolveActiveOwnerPrivateKey();
      const ownerAcct = privateKeyToAccount(ownerKey);
      if (net.chain.id === 440050) {
        await fetch("/api/relay", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "fork_faucet",
            chainId: net.chain.id,
            recipient: ownerAcct.address,
            amountRaw: "100000",
          }),
        });
      }

      const data = encodeFunctionData({
        abi: qlearHybridTreasuryAbi,
        functionName: "triggerBrake",
      });
      const signedTx = await signBrowserSessionLegacyTx({
        chainId: net.chain.id,
        privateKey: ownerKey,
        to: snap.address,
        data,
      });
      const res = await fetch("/api/relay", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "broadcast_signed_tx",
          chainId: net.chain.id,
          signedTx,
        }),
      });
      const json = (await res.json()) as { hash?: Hex; gasUsed?: string; error?: string };
      if (!res.ok || !json.hash) {
        throw new Error(json.error ?? "Failed to trigger ECDSA emergency brake.");
      }

      setFeedback({
        kind: "good",
        text: `ECDSA Emergency Brake triggered (${json.gasUsed ? `${Number(json.gasUsed).toLocaleString("en-US")} gas` : "~50k gas"}). All outgoing agent payments are frozen until an ML-DSA-65 Quantum-Sealed unfreeze.`,
        txHash: json.hash,
      });
      await loadTreasuryState();
    } catch (err) {
      setFeedback({ kind: "bad", text: explainError(err) });
    } finally {
      setBusy(null);
    }
  }

  async function handleQuantumUnfreeze() {
    if (!bundle || !snap) return;
    setFeedback(null);
    setBusy("unfreeze");
    try {
      const client = createBrowserPublicClient(net.chain.id);
      const ownerAcct = privateKeyToAccount(resolveActiveOwnerPrivateKey());
      const deadline = BigInt(Math.floor(Date.now() / 1000) + 900);
      const digest = await client.readContract({
        address: snap.address,
        abi: qlearHybridTreasuryAbi,
        functionName: "computeUnfreezeDigest",
        args: [snap.pqcNonce, deadline],
      });
      const ownerSig = await ownerAcct.signTypedData(
        buildQuantumSealTypedData({
          chainId: net.chain.id,
          treasury: snap.address,
          pqcNonce: snap.pqcNonce,
          deadline,
          spec: { kind: "unfreeze", treasury: snap.address },
        }),
      );
      const pqcSignature = signDigestWithQuantumSeal(digest);

      const res = await fetch("/api/relay", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "quantum_sealed_governance",
          operation: "unfreeze",
          chainId: net.chain.id,
          treasury: snap.address,
          deadline: deadline.toString(),
          ownerSig,
          pqcPublicKey: bundle.pqc.publicKeyHex,
          pqcSignature,
        }),
      });
      const json = (await res.json()) as { hash?: Hex; gasUsed?: string; error?: string };
      if (!res.ok || !json.hash) {
        throw new Error(json.error ?? "Quantum-sealed unfreeze failed.");
      }

      setFeedback({
        kind: "good",
        text: `Verified 3,309-byte ML-DSA-65 Quantum Seal on-chain (${Number(json.gasUsed ?? 0).toLocaleString("en-US")} gas): Treasury unfrozen.`,
        txHash: json.hash,
      });
      await loadTreasuryState();
    } catch (err) {
      setFeedback({ kind: "bad", text: explainError(err) });
    } finally {
      setBusy(null);
    }
  }

  async function handleQuantumRotateOwner() {
    if (!bundle || !snap) return;
    setFeedback(null);
    setBusy("rotate");
    try {
      if (!isAddress(rotationTarget.trim())) {
        throw new Error("Enter a valid 0x replacement ECDSA owner address.");
      }
      const nextOwner = rotationTarget.trim() as Address;
      const client = createBrowserPublicClient(net.chain.id);
      const ownerAcct = privateKeyToAccount(resolveActiveOwnerPrivateKey());
      const deadline = BigInt(Math.floor(Date.now() / 1000) + 900);

      const digest = await client.readContract({
        address: snap.address,
        abi: qlearHybridTreasuryAbi,
        functionName: "computeRotateOwnerDigest",
        args: [nextOwner, nextOwner, snap.pqcNonce, deadline],
      });
      const ownerSig = await ownerAcct.signTypedData(
        buildQuantumSealTypedData({
          chainId: net.chain.id,
          treasury: snap.address,
          pqcNonce: snap.pqcNonce,
          deadline,
          spec: { kind: "rotate_owner", newOwner: nextOwner, newBrakeKey: nextOwner },
        }),
      );
      const pqcSignature = signDigestWithQuantumSeal(digest);

      const res = await fetch("/api/relay", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "quantum_sealed_governance",
          operation: "rotate_owner",
          chainId: net.chain.id,
          treasury: snap.address,
          newOwner: nextOwner,
          newBrakeKey: nextOwner,
          deadline: deadline.toString(),
          ownerSig,
          pqcPublicKey: bundle.pqc.publicKeyHex,
          pqcSignature,
        }),
      });
      const json = (await res.json()) as { hash?: Hex; error?: string };
      if (!res.ok || !json.hash) {
        throw new Error(json.error ?? "Quantum-sealed key rotation failed.");
      }

      setFeedback({
        kind: "good",
        text: `In-place Phase 4 key rotation complete: ECDSA owner rotated to ${shortHex(nextOwner, 8, 6)} under ML-DSA-65 Quantum Seal without moving treasury reserves.`,
        txHash: json.hash,
      });
      await loadTreasuryState();
    } catch (err) {
      setFeedback({ kind: "bad", text: explainError(err) });
    } finally {
      setBusy(null);
    }
  }

  async function handleResetStrikesWithQuantumSeal() {
    if (!bundle || !snap) return;
    setFeedback(null);
    setBusy("reset-strikes");
    try {
      const client = createBrowserPublicClient(net.chain.id);
      const ownerAcct = privateKeyToAccount(resolveActiveOwnerPrivateKey());
      const deadline = BigInt(Math.floor(Date.now() / 1000) + 900);
      const digest = await client.readContract({
        address: snap.address,
        abi: qlearHybridTreasuryAbi,
        functionName: "computeResetStrikesDigest",
        args: [bundle.agentSession.address, snap.pqcNonce, deadline],
      });
      const ownerSig = await ownerAcct.signTypedData(
        buildQuantumSealTypedData({
          chainId: net.chain.id,
          treasury: snap.address,
          pqcNonce: snap.pqcNonce,
          deadline,
          spec: { kind: "reset_strikes", agent: bundle.agentSession.address },
        }),
      );
      const pqcSignature = signDigestWithQuantumSeal(digest);

      const res = await fetch("/api/relay", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "quantum_sealed_governance",
          operation: "reset_strikes",
          chainId: net.chain.id,
          treasury: snap.address,
          agent: bundle.agentSession.address,
          deadline: deadline.toString(),
          ownerSig,
          pqcPublicKey: bundle.pqc.publicKeyHex,
          pqcSignature,
        }),
      });
      const json = (await res.json()) as { hash?: Hex; error?: string };
      if (!res.ok || !json.hash) {
        throw new Error(json.error ?? "Quantum-sealed strike reset failed.");
      }

      setFeedback({
        kind: "good",
        text: `Agent ${shortHex(bundle.agentSession.address, 6, 4)} 3-strike lockout cleared under ML-DSA-65 Quantum Seal.`,
        txHash: json.hash,
      });
      await loadTreasuryState();
    } catch (err) {
      setFeedback({ kind: "bad", text: explainError(err) });
    } finally {
      setBusy(null);
    }
  }

  const sessionBoundToBrowserPqc =
    Boolean(snap && bundle) &&
    snap!.pqcPublicKeyHash.toLowerCase() === bundle!.pqc.publicKeyHash.toLowerCase();

  return (
    <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8 flex flex-col gap-6">
      <section className="ledger-card p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="max-w-2xl">
            <div className="text-xs font-semibold uppercase tracking-wider text-teal-800">
              QDay Level-2 Hybrid Post-Quantum Control Plane
            </div>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-950">
              Hybrid Post-Quantum Treasury &amp; Agent Mandates
            </h1>
            <p className="mt-1.5 text-sm text-slate-600">
              Fast edge transactions (<code className="mono">EIP-3009</code> deposits, scoped agent mandates, and the ~50k-gas{" "}
              <code className="mono">triggerBrake()</code> freeze) run at standard EVM speed, while unfreezing, raising ceilings, clearing 3-strike lockouts, and rotating compromised ECDSA keys require a 3,309-byte{" "}
              <code className="mono">NIST FIPS 204 ML-DSA-65</code> signature.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {relayStatus.enabled && !sessionBoundToBrowserPqc && (
              <button
                type="button"
                disabled={Boolean(busy)}
                onClick={() => void handleProvisionIsolatedTreasury()}
                className="btn-primary text-xs"
              >
                <ShieldIcon size={14} />
                <span>
                  {busy === "provision"
                    ? "Deploying Session Treasury..."
                    : "Deploy Session Treasury (Bound to Browser ML-DSA-65)"}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void loadTreasuryState()}
              className="btn-secondary text-xs"
            >
              <RefreshIcon size={13} />
              <span>Refresh State</span>
            </button>
          </div>
        </div>

        {snap ? (
          <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4 border-t border-slate-200 pt-5">
            <div className="ledger-panel p-3">
              <div className="text-xs text-slate-500">Treasury Reserve (6 dec)</div>
              <div className="mt-1 mono text-base font-bold text-slate-950 tabular-nums">
                {formatTusd8(snap.balanceRaw)} tUSD8
              </div>
              <div className="mt-0.5 mono text-[11px] text-slate-500">
                {shortHex(snap.address, 8, 6)}
              </div>
            </div>

            <div className="ledger-panel p-3">
              <div className="text-xs text-slate-500">Control Plane Status</div>
              <div className="mt-1">
                <StatusPill
                  status={snap.frozen ? "Treasury Frozen" : "Quantum Seal Active"}
                />
              </div>
              <div className="mt-1 mono text-[11px] text-slate-500 tabular-nums">
                PQC Nonce: #{snap.pqcNonce.toString()}
              </div>
            </div>

            <div className="ledger-panel p-3">
              <div className="text-xs text-slate-500">Active ECDSA Owner</div>
              <div className="mt-1 mono text-sm font-bold text-slate-950 tabular-nums">
                {shortHex(snap.owner, 8, 6)}
              </div>
              <div className="mt-0.5 mono text-[11px] text-slate-500">
                Brake: {shortHex(snap.brakeKey, 6, 4)}
              </div>
            </div>

            <div className="ledger-panel p-3">
              <div className="text-xs text-slate-500">Chargebacks Credited</div>
              <div className="mt-1 mono text-base font-bold text-emerald-800 tabular-nums">
                {formatTusd8(snap.totalChargebacks)} tUSD8
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                Daily Ceiling: {formatTusd8(snap.dailyCeiling, 0)} tUSD8
              </div>
            </div>
          </div>
        ) : (
          <div className="mt-4 rounded-lg border border-dashed border-slate-300 p-5 text-center text-xs text-slate-600">
            {relayStatus.enabled
              ? "Click 'Deploy Session Treasury' above to instantiate an isolated QlearHybridTreasury bound to your browser's ML-DSA-65 public key."
              : `No deployed QlearHybridTreasury detected on ${net.label}. Start 'make fork && make deploy-fork' or switch networks.`}
          </div>
        )}
      </section>

      {feedback && (
        <div
          role={feedback.kind === "bad" ? "alert" : "status"}
          className={`rounded-lg border p-4 text-xs sm:text-sm flex flex-wrap items-center justify-between gap-2 ${
            feedback.kind === "good"
              ? "border-emerald-300 bg-emerald-50 text-emerald-950"
              : "border-red-300 bg-red-50 text-red-950"
          }`}
        >
          <span>{feedback.text}</span>
          {feedback.txHash && (
            <span className="mono text-xs font-semibold tabular-nums">
              {explorerTxUrl(feedback.txHash, net.chain.id) ? (
                <a
                  href={explorerTxUrl(feedback.txHash, net.chain.id)!}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 underline"
                >
                  {shortHex(feedback.txHash, 8, 6)}
                  <ExternalLinkIcon size={11} />
                </a>
              ) : (
                <span>Tx: {shortHex(feedback.txHash, 10, 8)}</span>
              )}
            </span>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Left Column: Gasless EIP-3009 Funding + Agent Mandate Configuration */}
        <div className="flex flex-col gap-6">
          <section className="ledger-card p-5 flex flex-col gap-3.5">
            <div>
              <h2 className="text-base font-bold text-slate-950">
                1. Gasless EIP-3009 Treasury Deposit
              </h2>
              <p className="text-xs text-slate-600">
                Signs <code className="mono">ReceiveWithAuthorization</code> bound to{" "}
                <code className="mono">authorizationNonce(depositId)</code> to prevent front-running.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                type="text"
                value={depositAmountStr}
                onChange={(e) => setDepositAmountStr(e.target.value)}
                aria-label="Deposit amount in tUSD8"
                className="input-ledger mono tabular-nums sm:max-w-44"
              />
              <button
                type="button"
                disabled={!snap || !relayStatus.enabled || Boolean(busy)}
                onClick={() => void handleGaslessDeposit()}
                className="btn-primary flex-1 text-xs"
              >
                {busy === "deposit"
                  ? "Submitting EIP-3009 Deposit..."
                  : `Sign & Deposit ${depositAmountStr} tUSD8 (0 Gas)`}
              </button>
            </div>
          </section>

          <section className="ledger-card p-5 flex flex-col gap-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-950">
                  2. Scoped Agent Session Mandate
                </h2>
                <p className="text-xs text-slate-600">
                  Agent: <span className="mono">{shortHex(bundle?.agentSession.address, 8, 6)}</span>
                </p>
              </div>
              {snap?.mandate && (
                <StatusPill
                  status={
                    snap.mandate.lockedOut
                      ? "Agent Locked Out (3/3 Strikes)"
                      : snap.mandate.active
                        ? "Mandate Active"
                        : "Sequenced"
                  }
                />
              )}
            </div>

            <div className="grid grid-cols-3 gap-2.5 text-xs">
              <label className="font-medium text-slate-700">
                Max / Tx (tUSD8)
                <input
                  type="text"
                  value={maxPerTxStr}
                  onChange={(e) => setMaxPerTxStr(e.target.value)}
                  className="input-ledger mono mt-1 tabular-nums"
                />
              </label>
              <label className="font-medium text-slate-700">
                Daily Cap (tUSD8)
                <input
                  type="text"
                  value={dailyCapStr}
                  onChange={(e) => setDailyCapStr(e.target.value)}
                  className="input-ledger mono mt-1 tabular-nums"
                />
              </label>
              <label className="font-medium text-slate-700">
                Min CoP Score
                <input
                  type="text"
                  value={minScoreStr}
                  onChange={(e) => setMinScoreStr(e.target.value)}
                  className="input-ledger mono mt-1 tabular-nums"
                />
              </label>
            </div>

            <button
              type="button"
              disabled={
                !snap ||
                !relayStatus.enabled ||
                Boolean(busy) ||
                Boolean(snap.mandate?.lockedOut)
              }
              onClick={() => void handleConfigureMandate()}
              className="btn-secondary w-full text-xs"
            >
              {snap?.mandate?.lockedOut
                ? "Locked Out (3/3 Strikes) — Reset via ML-DSA-65 Quantum Seal"
                : busy === "mandate"
                  ? "Updating Mandate..."
                  : "Configure Scoped Agent Mandate"}
            </button>
          </section>

          {/* Live checkOrder() On-Chain Preflight Tester */}
          <section className="ledger-card p-5 flex flex-col gap-3.5">
            <div>
              <h2 className="text-base font-bold text-slate-950">
                3. Live <code className="mono">checkOrder()</code> On-Chain Preflight
              </h2>
              <p className="text-xs text-slate-600">
                Executes a zero-gas <code className="mono">eth_call</code> against{" "}
                <code className="mono">QlearHybridTreasury.checkOrder</code> to test Confirmation of Payee &amp; spend caps.
              </p>
            </div>

            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setPreflightHandle("alpha-data.qday");
                  setPreflightWallet(DEFAULT_ALPHA_VENDOR_WALLET);
                  setPreflightAmount("0.05");
                }}
                className="btn-secondary min-h-7 px-2.5 py-1 text-[11px]"
              >
                Preset: Valid (0.05 tUSD8)
              </button>
              <button
                type="button"
                onClick={() => {
                  setPreflightHandle("alpha-data.qday");
                  setPreflightWallet(DEFAULT_ALPHA_VENDOR_WALLET);
                  setPreflightAmount("0.90");
                }}
                className="btn-secondary min-h-7 px-2.5 py-1 text-[11px]"
              >
                Preset: Over Per-Tx Cap (0.90 tUSD8)
              </button>
              <button
                type="button"
                onClick={() => {
                  setPreflightHandle("rogue-drain.unverified");
                  setPreflightWallet(ROGUE_INJECTION_WALLET);
                  setPreflightAmount("4.50");
                }}
                className="btn-secondary min-h-7 px-2.5 py-1 text-[11px]"
              >
                Preset: Unverified Payee (0xdEAD...bEEF)
              </button>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 text-xs">
              <label className="font-medium text-slate-700">
                ERC-8004 Payee Handle
                <input
                  type="text"
                  value={preflightHandle}
                  onChange={(e) => setPreflightHandle(e.target.value)}
                  className="input-ledger mono mt-1"
                />
              </label>
              <label className="font-medium text-slate-700">
                Amount (tUSD8, 6 dec)
                <input
                  type="text"
                  value={preflightAmount}
                  onChange={(e) => setPreflightAmount(e.target.value)}
                  className="input-ledger mono mt-1 tabular-nums"
                />
              </label>
            </div>

            <label className="text-xs font-medium text-slate-700">
              Vendor Wallet Address
              <input
                type="text"
                value={preflightWallet}
                onChange={(e) => setPreflightWallet(e.target.value)}
                className="input-ledger mono mt-1 tabular-nums"
              />
            </label>

            <button
              type="button"
              disabled={!snap || Boolean(busy)}
              onClick={() => void handleCheckOrderPreflight()}
              className="btn-secondary w-full text-xs"
            >
              {busy === "preflight"
                ? "Querying checkOrder() on RPC..."
                : "Run checkOrder() Preflight via eth_call"}
            </button>

            {preflightResult && (
              <div
                role="status"
                className={`rounded-md border p-3 text-xs ${
                  preflightResult.allowed
                    ? "border-emerald-200 bg-emerald-50 text-emerald-950"
                    : "border-amber-300 bg-amber-50 text-amber-950"
                }`}
              >
                <div className="font-bold">
                  Preflight Verdict:{" "}
                  {preflightResult.allowed ? "ALLOWED" : `BLOCKED — ${preflightResult.reasonLabel}`}
                </div>
                <div className="mt-1 mono text-[11px] tabular-nums">
                  Current Strikes: {preflightResult.currentStrikes}/3 · Remaining Daily Budget:{" "}
                  {formatTusd8(preflightResult.remainingDailyBudget)} tUSD8
                </div>
              </div>
            )}
          </section>
        </div>

        {/* Right Column: ECDSA Fast-Freeze Brake & NIST FIPS 204 ML-DSA-65 Quantum Control Plane */}
        <div className="flex flex-col gap-6">
          <section className="ledger-card p-5 flex flex-col gap-3.5">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-950">
                4. Fast ECDSA Emergency Brake (~50k gas)
              </h2>
              {snap?.frozen && <StatusPill status="Treasury Frozen" />}
            </div>
            <p className="text-xs text-slate-600">
              <code className="mono">brakeKey</code> can freeze outgoing payments immediately without burning 3.7M lattice verification gas, and holds zero spending or unfreezing authority.
            </p>
            <button
              type="button"
              disabled={!snap || snap.frozen || !relayStatus.enabled || Boolean(busy)}
              onClick={() => void handleTriggerFastBrake()}
              className="btn-danger w-full text-xs"
            >
              <LockIcon size={14} />
              <span>
                {snap?.frozen
                  ? "Treasury Already Frozen"
                  : busy === "brake"
                    ? "Triggering Emergency Brake..."
                    : "Trigger ECDSA Fast-Freeze Brake (triggerBrake)"}
              </span>
            </button>
          </section>

          <section className="ledger-card p-5 flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-slate-950">
                  5. ML-DSA-65 Quantum-Sealed Governance
                </h2>
                <p className="text-xs text-slate-600">
                  Requires ECDSA owner authorization PLUS a valid 3,309-byte{" "}
                  <code className="mono">ML-DSA-65</code> signature matching{" "}
                  <code className="mono">pqcPublicKeyHash</code>.
                </p>
              </div>
              <StatusPill status="Quantum Seal Active" />
            </div>

            {!sessionBoundToBrowserPqc && snap && (
              <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
                Currently inspecting the genesis treasury ({shortHex(snap.address, 6, 4)}). Click{" "}
                <strong>Deploy Session Treasury</strong> at the top to bind a treasury directly to your browser&apos;s generated 1,952-byte ML-DSA-65 keypair.
              </div>
            )}

            <div className="ledger-panel p-3.5 flex flex-col gap-2.5">
              <div className="text-xs font-bold text-slate-900">
                Unfreeze Treasury (unfreezeWithQuantumSeal)
              </div>
              <p className="text-xs text-slate-600">
                Signs <code className="mono">computeUnfreezeDigest(pqcNonce, deadline)</code> with your 4,032-byte ML-DSA-65 secret key in-browser and verifies on-chain.
              </p>
              <button
                type="button"
                disabled={
                  !snap ||
                  !snap.frozen ||
                  !sessionBoundToBrowserPqc ||
                  !relayStatus.enabled ||
                  Boolean(busy)
                }
                onClick={() => void handleQuantumUnfreeze()}
                className="btn-primary w-full text-xs"
              >
                {busy === "unfreeze"
                  ? "Verifying 3,309B ML-DSA-65 Seal On-Chain..."
                  : "Sign ML-DSA-65 Seal & Unfreeze Treasury"}
              </button>
            </div>

            <div className="ledger-panel p-3.5 flex flex-col gap-2.5">
              <div className="text-xs font-bold text-slate-900">
                In-Place ECDSA Owner Rotation (rotateOwnerWithQuantumSeal)
              </div>
              <p className="text-xs text-slate-600">
                Replaces a compromised or expiring ECDSA <code className="mono">owner</code> and{" "}
                <code className="mono">brakeKey</code> in-place without migrating treasury balances (QDay Phase 4 PQC lifecycle).
              </p>
              <label className="text-xs font-medium text-slate-700">
                New ECDSA Owner Address
                <input
                  type="text"
                  value={rotationTarget}
                  onChange={(e) => setRotationTarget(e.target.value)}
                  className="input-ledger mono mt-1 tabular-nums"
                />
              </label>
              <button
                type="button"
                disabled={
                  !snap ||
                  !sessionBoundToBrowserPqc ||
                  !relayStatus.enabled ||
                  Boolean(busy)
                }
                onClick={() => void handleQuantumRotateOwner()}
                className="btn-secondary w-full text-xs"
              >
                {busy === "rotate"
                  ? "Verifying ML-DSA-65 Key Rotation On-Chain..."
                  : "Sign Hybrid ECDSA + ML-DSA-65 & Rotate Owner"}
              </button>
            </div>

            <div className="ledger-panel p-3.5 flex flex-col gap-2.5">
              <div className="text-xs font-bold text-slate-900">
                Clear Agent 3-Strike Lockout (resetAgentStrikesWithQuantumSeal)
              </div>
              <p className="text-xs text-slate-600">
                A compromised ECDSA <code className="mono">owner</code> key alone cannot re-arm a locked-out agent; clearing strikes requires an ML-DSA-65 signature.
              </p>
              <button
                type="button"
                disabled={
                  !snap ||
                  !sessionBoundToBrowserPqc ||
                  !relayStatus.enabled ||
                  Boolean(busy)
                }
                onClick={() => void handleResetStrikesWithQuantumSeal()}
                className="btn-secondary w-full text-xs"
              >
                {busy === "reset-strikes"
                  ? "Verifying ML-DSA-65 Strike Reset..."
                  : "Reset Agent Strikes with ML-DSA-65 Seal"}
              </button>
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}
