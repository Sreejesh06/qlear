"use client";

import {
  authorizationWindow,
  receiveWithAuthorizationTypes,
  tusd8Domain,
} from "@qlear/sdk/tusd8";
import { useCallback, useEffect, useRef, useState } from "react";
import { isAddress, keccak256, toBytes, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { GuidedNextStepBar } from "@/components/GuidedNextStepBar";
import {
  ExternalLinkIcon,
  LockIcon,
  RefreshIcon,
  ShieldIcon,
} from "@/components/Icons";
import { StatusPill } from "@/components/StatusPill";
import { AnnotatedText } from "@/components/ui/annotated-text";
import { CinderLatchButton } from "@/components/ui/cinder-latch-button";
import { CopyButton } from "@/components/ui/copy-button";
import { InsetButton } from "@/components/ui/inset-button";
import { SlideToConfirmButton } from "@/components/ui/slide-to-confirm-button";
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
  const { net, deployments, relayStatus, telemetry, selectNetwork } =
    useNetwork();
  const { bundle, recordSessionTreasury, signDigestWithQuantumSeal } =
    useSessionKeys();

  const [snap, setSnap] = useState<TreasuryStateSnapshot | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    kind: "good" | "bad";
    text: string;
    txHash?: Hex;
  } | null>(null);

  // Deposit inputs
  const [depositAmountStr, setDepositAmountStr] = useState("0.50");

  // Mandate inputs
  const [maxPerTxStr, setMaxPerTxStr] = useState("0.25");
  const [dailyCapStr, setDailyCapStr] = useState("1.50");
  const [minScoreStr, setMinScoreStr] = useState("80");

  // Live checkOrder() preflight inputs
  const [preflightHandle, setPreflightHandle] = useState("alpha-data.qday");
  const [preflightWallet, setPreflightWallet] = useState<string>(
    DEFAULT_ALPHA_VENDOR_WALLET,
  );
  const [preflightAmount, setPreflightAmount] = useState("0.05");
  const [preflightResult, setPreflightResult] = useState<{
    allowed: boolean;
    reasonCode: number;
    reasonLabel: string;
    currentStrikes: number;
    remainingDailyBudget: bigint;
  } | null>(null);

  // Sovereignty plane inputs
  const [ceilingStr, setCeilingStr] = useState("15.00");
  const [rotationTarget, setRotationTarget] = useState("");
  const loadReqIdRef = useRef(0);

  useEffect(() => {
    setFeedback(null);
    setPreflightResult(null);
  }, [net.chain.id]);

  useEffect(() => {
    if (bundle && !rotationTarget) {
      setRotationTarget(bundle.rotatedOwner.address);
    }
  }, [bundle, rotationTarget]);

  const activeTreasuryAddr =
    bundle?.sessionTreasuryByChain[String(net.chain.id)] ??
    deployments.treasury ??
    null;

  const loadTreasuryState = useCallback(async () => {
    const reqId = ++loadReqIdRef.current;
    if (!activeTreasuryAddr) {
      setSnap(null);
      return;
    }
    try {
      const client = createBrowserPublicClient(net.chain.id);
      const code = await client.getCode({ address: activeTreasuryAddr });
      if (reqId !== loadReqIdRef.current) return;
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

      if (deployments.erc8004Registry) {
        const [prof] = await client
          .readContract({
            address: deployments.erc8004Registry,
            abi: qlearErc8004RegistryAbi,
            functionName: "resolveHandle",
            args: ["alpha-data.qday"],
          })
          .catch(() => [{ wallet: DEFAULT_ALPHA_VENDOR_WALLET }]);
        if (reqId !== loadReqIdRef.current) return;
        setPreflightWallet((prev) =>
          prev === DEFAULT_ALPHA_VENDOR_WALLET ? prof.wallet : prev,
        );
      }

      if (reqId !== loadReqIdRef.current) return;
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
      if (reqId !== loadReqIdRef.current) return;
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
    setSnap(null);
    void loadTreasuryState();
    return () => {
      loadReqIdRef.current++;
    };
  }, [loadTreasuryState]);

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
        throw new Error(
          json.error ?? "Failed to create personal demo vault.",
        );
      }
      recordSessionTreasury(net.chain.id, json.sessionTreasury);
      setFeedback({
        kind: "good",
        text: `Personal Demo Vault ${shortHex(json.sessionTreasury, 8, 6)} created and bound to your browser's ML-DSA-65 post-quantum key. All controls below are now unlocked.`,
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
      if (amountRaw <= 0n)
        throw new Error("Deposit amount must be > 0 tUSD8.");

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
        text: `Added ${formatTusd8(amountRaw)} tUSD8 to your vault via EIP-3009 ReceiveWithAuthorization (0 gas paid by depositor).`,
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
      if (
        maxPerTx <= 0n ||
        dailyCap < maxPerTx ||
        minScore < 0 ||
        minScore > 100
      ) {
        throw new Error(
          "Check spending rule bounds: 0 < Max/Tx <= Daily Cap and Min Vendor Score 0..100.",
        );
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
        args: [
          bundle.agentSession.address,
          maxPerTx,
          dailyCap,
          validUntil,
          minScore,
          3,
        ],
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
        text: `Saved AI spending rules for agent ${shortHex(bundle.agentSession.address, 6, 4)}: ${formatTusd8(maxPerTx)} tUSD8/tx limit, ${formatTusd8(dailyCap)} tUSD8/day limit, min vendor score ${minScore}.`,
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
        throw new Error(
          "Enter a valid 0x payee wallet address for simulation.",
        );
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
    if (!bundle || !snap || snap.frozen) return;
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
      const json = (await res.json()) as {
        hash?: Hex;
        gasUsed?: string;
        error?: string;
      };
      if (!res.ok || !json.hash) {
        throw new Error(
          json.error ?? "Failed to trigger ECDSA emergency brake.",
        );
      }

      setFeedback({
        kind: "good",
        text: `Emergency Freeze engaged (${json.gasUsed ? `${Number(json.gasUsed).toLocaleString("en-US")} gas` : "29,953 gas"}). All outgoing AI payments are paused until you sign an ML-DSA-65 post-quantum unlock on the right.`,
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
      const json = (await res.json()) as {
        hash?: Hex;
        gasUsed?: string;
        error?: string;
      };
      if (!res.ok || !json.hash) {
        throw new Error(json.error ?? "Quantum-sealed unfreeze failed.");
      }

      setFeedback({
        kind: "good",
        text: `Verified 3,309-byte ML-DSA-65 signature on-chain (${Number(json.gasUsed ?? 0).toLocaleString("en-US")} gas): Vault unlocked.`,
        txHash: json.hash,
      });
      await loadTreasuryState();
    } catch (err) {
      setFeedback({ kind: "bad", text: explainError(err) });
    } finally {
      setBusy(null);
    }
  }

  async function handleQuantumUpdateCeiling() {
    if (!bundle || !snap) return;
    setFeedback(null);
    setBusy("ceiling");
    try {
      const newCeiling = parseTusd8(ceilingStr);
      if (newCeiling <= 0n) {
        throw new Error("Daily ceiling must be greater than 0 tUSD8.");
      }
      const client = createBrowserPublicClient(net.chain.id);
      const ownerAcct = privateKeyToAccount(resolveActiveOwnerPrivateKey());
      const deadline = BigInt(Math.floor(Date.now() / 1000) + 900);
      const digest = await client.readContract({
        address: snap.address,
        abi: qlearHybridTreasuryAbi,
        functionName: "computeUpdateCeilingDigest",
        args: [newCeiling, snap.pqcNonce, deadline],
      });
      const ownerSig = await ownerAcct.signTypedData(
        buildQuantumSealTypedData({
          chainId: net.chain.id,
          treasury: snap.address,
          pqcNonce: snap.pqcNonce,
          deadline,
          spec: { kind: "update_ceiling", newCeiling },
        }),
      );
      const pqcSignature = signDigestWithQuantumSeal(digest);

      const res = await fetch("/api/relay", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "quantum_sealed_governance",
          operation: "update_ceiling",
          chainId: net.chain.id,
          treasury: snap.address,
          newCeiling: newCeiling.toString(),
          deadline: deadline.toString(),
          ownerSig,
          pqcPublicKey: bundle.pqc.publicKeyHex,
          pqcSignature,
        }),
      });
      const json = (await res.json()) as { hash?: Hex; error?: string };
      if (!res.ok || !json.hash) {
        throw new Error(
          json.error ?? "Quantum-sealed daily ceiling update failed.",
        );
      }

      setFeedback({
        kind: "good",
        text: `Changed daily vault spending ceiling to ${formatTusd8(newCeiling)} tUSD8 with ML-DSA-65 Quantum Seal.`,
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
          spec: {
            kind: "rotate_owner",
            newOwner: nextOwner,
            newBrakeKey: nextOwner,
          },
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
        text: `Replaced vault owner key in-place with ${shortHex(nextOwner, 8, 6)} under ML-DSA-65 Quantum Seal without moving vault balances.`,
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
        text: `Cleared 3-strike lockout on agent ${shortHex(bundle.agentSession.address, 6, 4)} using ML-DSA-65 Quantum Seal.`,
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
    snap!.pqcPublicKeyHash.toLowerCase() ===
      bundle!.pqc.publicKeyHash.toLowerCase();

  return (
    <main className="mx-auto flex max-w-7xl flex-col gap-6 px-4 py-6 md:px-6 md:py-8">
      {/* Header + 4 Oversized 28px Azeret Mono KPI Cards */}
      <section className="console-chassis relative overflow-hidden p-5 md:p-6">
        <div
          aria-hidden="true"
          className="absolute inset-x-0 top-0 h-[2px] bg-[#f2af29]"
        />
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <span className="rounded bg-[#f2af29] px-2.5 py-0.5 font-mono text-xs font-bold text-[#000000]">
                03 · VAULT &amp; RULES
              </span>
              <span className="mono text-xs text-[#e0e0ce]/65">
                Fast Everyday Rules + NIST FIPS 204 ML-DSA-65 Root Seal
              </span>
            </div>
            <h1 className="font-display text-3xl leading-[1.14] font-extrabold tracking-[-0.03em] text-[#e0e0ce] md:text-[38px]">
              Vault Balance, AI Spending Rules &amp;{" "}
              <AnnotatedText variant="underline" color="text-[#f2af29]">
                Quantum Lock
              </AnnotatedText>
            </h1>
            <p className="mt-2.5 max-w-[60ch] text-[15px] leading-relaxed text-[#e0e0ce]/80">
              Everyday actions — adding funds, setting AI agent limits, and
              flipping the 29,953-gas Emergency Freeze Switch — run at normal
              EVM speed. High-stakes changes like unlocking a frozen vault,
              raising daily ceilings, or replacing a stolen owner key require a
              3,309-byte{" "}
              <code className="mono text-[#f2af29]">ML-DSA-65</code>{" "}
              post-quantum signature.
            </p>
          </div>

          <InsetButton
            variant="obsidian"
            size="md"
            onClick={() => void loadTreasuryState()}
          >
            <RefreshIcon size={13} />
            <span>Refresh Vault</span>
          </InsetButton>
        </div>

        {/* Inviting Personal Demo Vault Banner when viewing shared genesis vault */}
        {!sessionBoundToBrowserPqc && (
          <div className="mt-5 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#f2af29]/55 bg-[#000000] p-4">
            <div className="max-w-[62ch]">
              <div className="font-sans text-sm font-bold text-[#f2af29]">
                {snap
                  ? `Viewing Shared Public Vault (${shortHex(snap.address, 6, 4)})`
                  : "Create Your Own Quantum-Sealed Demo Vault"}
              </div>
              <p className="mt-1 text-xs leading-relaxed text-[#e0e0ce]/80">
                {relayStatus.enabled
                  ? "Deploy a personal vault bound to your browser's ML-DSA-65 post-quantum key in 1 click (zero gas) so you can add funds, test the Emergency Freeze Switch, and sign real lattice unlocks."
                  : telemetry.forkReachable && net.key !== "fork"
                    ? "You can run free payment simulations against the live Chain 44005 vault below right now, or switch to Local Sandbox (440050) to create a personal demo vault and mine live ML-DSA-65 transactions."
                    : "You can run free payment dry-runs against the live Chain 44005 vault right now. Connect a funded wallet or start Local Sandbox (440050) to deploy a personal vault."}
              </p>
            </div>

            {relayStatus.enabled ? (
              <CinderLatchButton
                disabled={Boolean(busy)}
                onClick={() => void handleProvisionIsolatedTreasury()}
              >
                <ShieldIcon size={15} className="text-[#f2af29]" />
                <span>
                  {busy === "provision"
                    ? "Creating Personal Vault..."
                    : "Create Personal Demo Vault (Gasless)"}
                </span>
              </CinderLatchButton>
            ) : (
              telemetry.forkReachable &&
              net.key !== "fork" && (
                <InsetButton
                  variant="gold"
                  size="md"
                  onClick={() => void selectNetwork("fork")}
                >
                  Switch to Local Sandbox
                </InsetButton>
              )
            )}
          </div>
        )}

        {/* 4 Oversized 28px Azeret Mono KPI Cards */}
        {snap && (
          <div className="mt-5 grid grid-cols-2 gap-3 border-t border-[#e0e0ce]/14 pt-5 lg:grid-cols-4">
            <div className="relative overflow-hidden rounded-lg border border-[#e0e0ce]/16 bg-[#000000] p-4">
              <div
                aria-hidden="true"
                className="absolute inset-x-0 top-0 h-[2px] bg-[#f2af29]"
              />
              <div className="flex items-center justify-between gap-2">
                <span className="font-sans text-xs font-medium text-[#e0e0ce]/65">
                  Vault Balance
                </span>
                <CopyButton
                  value={snap.address}
                  label="Copy"
                  className="min-h-6 px-2 py-0.5 text-[10px]"
                />
              </div>
              <div className="kpi-value mt-1.5 text-[24px] leading-none text-[#e0e0ce] md:text-[28px]">
                {formatTusd8(snap.balanceRaw)}
              </div>
              <div className="mono mt-1 text-[11px] text-[#e0e0ce]/55">
                tUSD8 · {shortHex(snap.address, 6, 4)}
              </div>
            </div>

            <div className="relative overflow-hidden rounded-lg border border-[#e0e0ce]/16 bg-[#000000] p-4">
              <div
                aria-hidden="true"
                className={`absolute inset-x-0 top-0 h-[2px] ${
                  snap.frozen ? "bg-[#ad343e]" : "bg-[#f2af29]"
                }`}
              />
              <div className="font-sans text-xs font-medium text-[#e0e0ce]/65">
                Vault Lock State
              </div>
              <div
                className={`kpi-value mt-1.5 text-[24px] leading-none md:text-[28px] ${
                  snap.frozen ? "text-[#e0e0ce]" : "text-[#f2af29]"
                }`}
              >
                {snap.frozen ? "FROZEN" : "ACTIVE"}
              </div>
              <div className="mono mt-1 text-[11px] text-[#e0e0ce]/60 tabular-nums">
                Quantum Nonce #{snap.pqcNonce.toString()}
              </div>
            </div>

            <div className="relative overflow-hidden rounded-lg border border-[#e0e0ce]/16 bg-[#000000] p-4">
              <div
                aria-hidden="true"
                className="absolute inset-x-0 top-0 h-[2px] bg-[#f2af29]"
              />
              <div className="font-sans text-xs font-medium text-[#e0e0ce]/65">
                Chargebacks Returned
              </div>
              <div className="kpi-value mt-1.5 text-[24px] leading-none text-[#f2af29] md:text-[28px]">
                {formatTusd8(snap.totalChargebacks)}
              </div>
              <div className="mono mt-1 text-[11px] text-[#e0e0ce]/55">
                tUSD8 auto-refunded to vault
              </div>
            </div>

            <div className="relative overflow-hidden rounded-lg border border-[#e0e0ce]/16 bg-[#000000] p-4">
              <div
                aria-hidden="true"
                className="absolute inset-x-0 top-0 h-[2px] bg-[#e0e0ce]/50"
              />
              <div className="font-sans text-xs font-medium text-[#e0e0ce]/65">
                Daily Ceiling
              </div>
              <div className="kpi-value mt-1.5 text-[24px] leading-none text-[#e0e0ce] md:text-[28px]">
                {formatTusd8(snap.dailyCeiling, 0)}
              </div>
              <div className="mono mt-1 text-[11px] text-[#e0e0ce]/55">
                tUSD8 · Owner {shortHex(snap.owner, 6, 4)}
              </div>
            </div>
          </div>
        )}
      </section>

      {feedback && (
        <div
          role={feedback.kind === "bad" ? "alert" : "status"}
          className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border p-4 text-xs md:text-sm ${
            feedback.kind === "good"
              ? "border-[#f2af29] bg-[#141414] text-[#e0e0ce]"
              : "border-[#ad343e] bg-[#ad343e] text-[#e0e0ce]"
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
                  className="inline-flex items-center gap-1 text-[#f2af29] underline"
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

      {/* Clean 2-Column Workflow */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
        {/* Left Column: Everyday Controls — Fast Standard Gas */}
        <div className="flex flex-col gap-5">
          <div className="flex items-center justify-between px-1">
            <span className="font-mono text-xs font-bold tracking-wider text-[#e0e0ce] uppercase">
              Everyday Controls — Fast Standard Gas
            </span>
            <span className="mono text-[11px] text-[#e0e0ce]/65">
              ECDSA / EIP-3009
            </span>
          </div>

          {/* 01 · Add Funds */}
          <section className="console-chassis flex flex-col gap-3.5 p-5">
            <div>
              <span className="font-mono text-xs font-bold text-[#f2af29]">
                01 · ADD FUNDS (ZERO GAS VIA EIP-3009)
              </span>
              <h2 className="mt-1 font-sans text-lg font-bold text-[#e0e0ce]">
                Top Up Vault Balance
              </h2>
              <p className="mt-0.5 text-xs text-[#e0e0ce]/74">
                Signs an order-bound{" "}
                <code className="mono text-[#f2af29]">
                  ReceiveWithAuthorization
                </code>{" "}
                voucher so funds move into your vault without spending gas from
                your wallet.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-xs text-[#e0e0ce]/60">
                Quick amount:
              </span>
              {(["0.20", "0.50", "1.00"] as const).map((amt) => (
                <InsetButton
                  key={amt}
                  variant={depositAmountStr === amt ? "gold" : "obsidian"}
                  size="sm"
                  onClick={() => setDepositAmountStr(amt)}
                  className="min-h-7 px-2.5 py-1 font-mono text-xs"
                >
                  {amt} tUSD8
                </InsetButton>
              ))}
            </div>

            <div className="flex flex-col gap-2.5 md:flex-row">
              <input
                type="text"
                value={depositAmountStr}
                onChange={(e) => setDepositAmountStr(e.target.value)}
                aria-label="Deposit amount in tUSD8"
                className="input-ledger mono tabular-nums md:max-w-40"
              />
              <InsetButton
                variant="gold"
                size="md"
                disabled={!snap || !relayStatus.enabled || Boolean(busy)}
                onClick={() => void handleGaslessDeposit()}
                className="flex-1"
              >
                {busy === "deposit"
                  ? "Adding Funds..."
                  : `Add ${depositAmountStr} tUSD8 (0 Gas)`}
              </InsetButton>
            </div>
          </section>

          {/* 02 · Set AI Spending Guardrails */}
          <section className="console-chassis flex flex-col gap-3.5 p-5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <span className="font-mono text-xs font-bold text-[#f2af29]">
                  02 · SET AI SPENDING GUARDRAILS
                </span>
                <h2 className="mt-1 font-sans text-lg font-bold text-[#e0e0ce]">
                  Agent Per-Payment &amp; Daily Limits
                </h2>
                <p className="mt-0.5 text-xs text-[#e0e0ce]/74">
                  Agent{" "}
                  <span className="mono text-[#f2af29]">
                    {shortHex(bundle?.agentSession.address, 6, 4)}
                  </span>{" "}
                  automatically locks out after 3 blocked attempts.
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

            <div className="flex flex-wrap gap-1.5">
              <InsetButton
                variant="obsidian"
                size="sm"
                onClick={() => {
                  setMaxPerTxStr("0.10");
                  setDailyCapStr("0.50");
                  setMinScoreStr("85");
                }}
              >
                Micro-API 0.10/tx
              </InsetButton>
              <InsetButton
                variant="obsidian"
                size="sm"
                onClick={() => {
                  setMaxPerTxStr("0.25");
                  setDailyCapStr("1.50");
                  setMinScoreStr("80");
                }}
              >
                Standard Agent 0.25/tx
              </InsetButton>
              <InsetButton
                variant="obsidian"
                size="sm"
                onClick={() => {
                  setMaxPerTxStr("1.00");
                  setDailyCapStr("5.00");
                  setMinScoreStr("90");
                }}
              >
                Procurement 1.00/tx
              </InsetButton>
            </div>

            <div className="grid grid-cols-3 gap-2.5 text-xs">
              <label className="font-medium text-[#e0e0ce]/82">
                Max / Tx (tUSD8)
                <input
                  type="text"
                  value={maxPerTxStr}
                  onChange={(e) => setMaxPerTxStr(e.target.value)}
                  className="input-ledger mono mt-1 tabular-nums"
                />
              </label>
              <label className="font-medium text-[#e0e0ce]/82">
                Daily Cap (tUSD8)
                <input
                  type="text"
                  value={dailyCapStr}
                  onChange={(e) => setDailyCapStr(e.target.value)}
                  className="input-ledger mono mt-1 tabular-nums"
                />
              </label>
              <label className="font-medium text-[#e0e0ce]/82">
                Min Vendor Score
                <input
                  type="text"
                  value={minScoreStr}
                  onChange={(e) => setMinScoreStr(e.target.value)}
                  className="input-ledger mono mt-1 tabular-nums"
                />
              </label>
            </div>

            <InsetButton
              variant="obsidian"
              size="md"
              disabled={
                !snap ||
                !relayStatus.enabled ||
                Boolean(busy) ||
                Boolean(snap.mandate?.lockedOut)
              }
              onClick={() => void handleConfigureMandate()}
              className="w-full"
            >
              {snap?.mandate?.lockedOut
                ? "Agent Locked (3/3 Strikes) — Reset on Right with Quantum Seal"
                : busy === "mandate"
                  ? "Saving Guardrails..."
                  : "Save AI Spending Guardrails"}
            </InsetButton>
          </section>

          {/* 03 · Dry-Run a Payment Check (Free Simulation) */}
          <section className="console-chassis flex flex-col gap-3.5 p-5">
            <div>
              <span className="font-mono text-xs font-bold text-[#f2af29]">
                03 · DRY-RUN A PAYMENT CHECK (FREE SIMULATION)
              </span>
              <h2 className="mt-1 font-sans text-lg font-bold text-[#e0e0ce]">
                Test If the Vault Would Allow or Block a Payment
              </h2>
              <p className="mt-0.5 text-xs text-[#e0e0ce]/74">
                Calls <code className="mono text-[#f2af29]">checkOrder()</code>{" "}
                read-only on-chain (works anytime with zero gas or wallet).
              </p>
            </div>

            <div className="flex flex-wrap gap-1.5">
              <InsetButton
                variant="obsidian"
                size="sm"
                onClick={() => {
                  setPreflightHandle("alpha-data.qday");
                  setPreflightWallet(DEFAULT_ALPHA_VENDOR_WALLET);
                  setPreflightAmount("0.05");
                }}
              >
                Valid Vendor (0.05)
              </InsetButton>
              <InsetButton
                variant="obsidian"
                size="sm"
                onClick={() => {
                  setPreflightHandle("alpha-data.qday");
                  setPreflightWallet(DEFAULT_ALPHA_VENDOR_WALLET);
                  setPreflightAmount("0.90");
                }}
              >
                Over Cap (0.90)
              </InsetButton>
              <InsetButton
                variant="obsidian"
                size="sm"
                onClick={() => {
                  setPreflightHandle("rogue-drain.unverified");
                  setPreflightWallet(ROGUE_INJECTION_WALLET);
                  setPreflightAmount("4.50");
                }}
              >
                Rogue Wallet (0xdEAD...bEEF)
              </InsetButton>
            </div>

            <div className="grid grid-cols-1 gap-2.5 text-xs md:grid-cols-2">
              <label className="font-medium text-[#e0e0ce]/82">
                Vendor Handle (ERC-8004)
                <input
                  type="text"
                  value={preflightHandle}
                  onChange={(e) => setPreflightHandle(e.target.value)}
                  className="input-ledger mono mt-1"
                />
              </label>
              <label className="font-medium text-[#e0e0ce]/82">
                Amount (tUSD8, 6 dec)
                <input
                  type="text"
                  value={preflightAmount}
                  onChange={(e) => setPreflightAmount(e.target.value)}
                  className="input-ledger mono mt-1 tabular-nums"
                />
              </label>
            </div>

            <label className="text-xs font-medium text-[#e0e0ce]/82">
              Destination Wallet Address
              <input
                type="text"
                value={preflightWallet}
                onChange={(e) => setPreflightWallet(e.target.value)}
                className="input-ledger mono mt-1 tabular-nums"
              />
            </label>

            <InsetButton
              variant="gold"
              size="md"
              disabled={!snap || Boolean(busy)}
              onClick={() => void handleCheckOrderPreflight()}
              className="w-full"
            >
              {busy === "preflight"
                ? "Simulating Payment On-Chain..."
                : "Simulate Payment Check (Free eth_call)"}
            </InsetButton>

            {preflightResult && (
              <div
                role="status"
                className={`rounded-lg border p-3.5 text-xs ${
                  preflightResult.allowed
                    ? "border-[#f2af29] bg-[#000000] text-[#e0e0ce]"
                    : "border-[#ad343e] bg-[#000000] text-[#e0e0ce]"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span
                    className={`rounded px-2 py-0.5 font-mono text-xs font-bold ${
                      preflightResult.allowed
                        ? "bg-[#f2af29] text-[#000000]"
                        : "bg-[#ad343e] text-[#e0e0ce]"
                    }`}
                  >
                    {preflightResult.allowed
                      ? "PASS · ALLOWED"
                      : `BLOCK · ${preflightResult.reasonLabel}`}
                  </span>
                  <span className="mono text-[11px] text-[#e0e0ce]/75 tabular-nums">
                    Strikes: {preflightResult.currentStrikes}/3
                  </span>
                </div>
                <div className="mono mt-2 text-[11px] text-[#e0e0ce]/75 tabular-nums">
                  Remaining Daily Agent Budget:{" "}
                  {formatTusd8(preflightResult.remainingDailyBudget)} tUSD8
                </div>
              </div>
            )}
          </section>

          {/* 04 · Emergency Freeze Switch */}
          <section className="console-chassis relative flex flex-col gap-3.5 overflow-hidden p-5">
            <div
              aria-hidden="true"
              className="absolute inset-x-0 top-0 h-[2px] bg-[#ad343e]"
            />
            <div className="flex items-center justify-between">
              <div>
                <span className="font-mono text-xs font-bold text-[#f2af29]">
                  04 · EMERGENCY FREEZE SWITCH (29,953 GAS)
                </span>
                <h2 className="mt-1 font-sans text-lg font-bold text-[#e0e0ce]">
                  Instant Outgoing Payment Brake
                </h2>
              </div>
              {snap?.frozen && <StatusPill status="Treasury Frozen" />}
            </div>
            <p className="text-xs leading-relaxed text-[#e0e0ce]/76">
              Pauses every outgoing AI payment in 29,953 gas. The brake key can
              only freeze — it can never spend funds or unlock the vault.
            </p>

            <SlideToConfirmButton
              confirmed={Boolean(snap?.frozen)}
              disabled={
                !snap || snap.frozen || !relayStatus.enabled || Boolean(busy)
              }
              label={
                busy === "brake"
                  ? "Engaging Emergency Freeze..."
                  : "Slide to freeze all outgoing payments"
              }
              confirmedLabel="Vault Frozen — Unlock with ML-DSA-65 Seal"
              onConfirm={() => void handleTriggerFastBrake()}
            />

            <InsetButton
              variant="crimson"
              size="sm"
              disabled={
                !snap || snap.frozen || !relayStatus.enabled || Boolean(busy)
              }
              onClick={() => void handleTriggerFastBrake()}
              className="w-full"
            >
              <LockIcon size={13} />
              <span>
                {snap?.frozen
                  ? "Vault Is Frozen"
                  : busy === "brake"
                    ? "Freezing Vault..."
                    : "Engage Emergency Freeze Switch"}
              </span>
            </InsetButton>
          </section>
        </div>

        {/* Right Column: Post-Quantum Vault Lock — NIST ML-DSA-65 */}
        <div className="flex flex-col gap-5">
          <div className="flex items-center justify-between px-1">
            <span className="font-mono text-xs font-bold tracking-wider text-[#f2af29] uppercase">
              Post-Quantum Vault Lock — NIST ML-DSA-65
            </span>
            <span className="mono text-[11px] text-[#e0e0ce]/65">
              3,309-Byte Lattice Proof
            </span>
          </div>

          <section className="relative flex flex-col gap-4 overflow-hidden rounded-xl border border-[#f2af29]/45 bg-[#000000] p-5 text-[#e0e0ce] shadow-[0_18px_36px_rgba(0,0,0,0.45)] md:p-6">
            <div
              aria-hidden="true"
              className="absolute inset-x-0 top-0 h-[2px] bg-[#f2af29]"
            />

            <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#e0e0ce]/16 pb-4">
              <div>
                <h2 className="font-sans text-xl font-bold text-[#e0e0ce]">
                  Root Vault Overrides (Hybrid ECDSA + ML-DSA-65)
                </h2>
                <p className="mt-1 max-w-[54ch] text-xs leading-relaxed text-[#e0e0ce]/74">
                  Every action below verifies a full 1,952-byte{" "}
                  <code className="mono text-[#f2af29]">ML-DSA-65</code> public
                  key and 3,309-byte lattice signature on-chain — so a stolen or
                  quantum-broken ECDSA key alone is powerless.
                </p>
              </div>
              <StatusPill status="Quantum Seal Active" />
            </div>

            {/* Action 1: Unlock Frozen Vault */}
            <div className="flex flex-col gap-2.5 rounded-lg border border-[#e0e0ce]/16 bg-[#141414] p-4">
              <div className="flex items-center justify-between">
                <h3 className="font-sans text-sm font-bold text-[#e0e0ce]">
                  Unlock Frozen Vault
                </h3>
                <code className="mono text-[11px] text-[#f2af29]">
                  unfreezeWithQuantumSeal
                </code>
              </div>
              <p className="text-xs leading-relaxed text-[#e0e0ce]/74">
                Even if an attacker steals your classical ECDSA owner key, they
                cannot unfreeze a paused vault without your 3,309-byte ML-DSA-65
                lattice signature.
              </p>
              <CinderLatchButton
                disabled={
                  !snap ||
                  !snap.frozen ||
                  !sessionBoundToBrowserPqc ||
                  !relayStatus.enabled ||
                  Boolean(busy)
                }
                onClick={() => void handleQuantumUnfreeze()}
                className="w-full"
              >
                {busy === "unfreeze"
                  ? "Verifying 3,309B ML-DSA-65 Seal On-Chain..."
                  : "Sign ML-DSA-65 Seal & Unlock Vault"}
              </CinderLatchButton>
            </div>

            {/* Action 2: Reset Locked Agent */}
            <div className="flex flex-col gap-2.5 rounded-lg border border-[#e0e0ce]/16 bg-[#141414] p-4">
              <div className="flex items-center justify-between">
                <h3 className="font-sans text-sm font-bold text-[#e0e0ce]">
                  Reset Locked Agent
                </h3>
                <code className="mono text-[11px] text-[#f2af29]">
                  resetAgentStrikesWithQuantumSeal
                </code>
              </div>
              <p className="text-xs leading-relaxed text-[#e0e0ce]/74">
                After 3 blocked rogue payments, an AI agent is locked out
                on-chain. Re-arming it requires a post-quantum seal so a
                compromised classical key cannot clear its own strikes.
              </p>
              <InsetButton
                variant="gold"
                size="md"
                disabled={
                  !snap ||
                  !sessionBoundToBrowserPqc ||
                  !relayStatus.enabled ||
                  Boolean(busy)
                }
                onClick={() => void handleResetStrikesWithQuantumSeal()}
                className="w-full"
              >
                {busy === "reset-strikes"
                  ? "Verifying ML-DSA-65 Strike Reset..."
                  : "Sign ML-DSA-65 Seal & Reset Agent Strikes"}
              </InsetButton>
            </div>

            {/* Action 3: Change Daily Ceiling */}
            <div className="flex flex-col gap-2.5 rounded-lg border border-[#e0e0ce]/16 bg-[#141414] p-4">
              <div className="flex items-center justify-between">
                <h3 className="font-sans text-sm font-bold text-[#e0e0ce]">
                  Change Daily Ceiling
                </h3>
                <code className="mono text-[11px] text-[#f2af29]">
                  updateTreasuryCeilingWithQuantumSeal
                </code>
              </div>
              <p className="text-xs leading-relaxed text-[#e0e0ce]/74">
                Raising or tightening the vault&apos;s global daily{" "}
                <code className="mono">tUSD8</code> cap requires hybrid ECDSA +
                ML-DSA-65 approval, preventing a stolen key from lifting outflow
                limits.
              </p>
              <div className="flex flex-wrap gap-1.5">
                {(["5.00", "15.00", "50.00"] as const).map((cap) => (
                  <InsetButton
                    key={cap}
                    variant={ceilingStr === cap ? "gold" : "obsidian"}
                    size="sm"
                    onClick={() => setCeilingStr(cap)}
                    className="min-h-7 px-2.5 py-1 font-mono text-xs"
                  >
                    {cap} tUSD8
                  </InsetButton>
                ))}
              </div>
              <div className="flex flex-col gap-2 md:flex-row">
                <input
                  type="text"
                  value={ceilingStr}
                  onChange={(e) => setCeilingStr(e.target.value)}
                  aria-label="New daily ceiling in tUSD8"
                  className="input-ledger mono tabular-nums md:max-w-36"
                />
                <InsetButton
                  variant="obsidian"
                  size="md"
                  disabled={
                    !snap ||
                    !sessionBoundToBrowserPqc ||
                    !relayStatus.enabled ||
                    Boolean(busy)
                  }
                  onClick={() => void handleQuantumUpdateCeiling()}
                  className="flex-1"
                >
                  {busy === "ceiling"
                    ? "Verifying ML-DSA-65 Ceiling Seal..."
                    : `Update Ceiling to ${ceilingStr} tUSD8`}
                </InsetButton>
              </div>
            </div>

            {/* Action 4: Replace Stolen Owner Key In-Place */}
            <div className="flex flex-col gap-2.5 rounded-lg border border-[#e0e0ce]/16 bg-[#141414] p-4">
              <div className="flex items-center justify-between">
                <h3 className="font-sans text-sm font-bold text-[#e0e0ce]">
                  Replace Stolen Owner Key In-Place
                </h3>
                <code className="mono text-[11px] text-[#f2af29]">
                  rotateOwnerWithQuantumSeal
                </code>
              </div>
              <p className="text-xs leading-relaxed text-[#e0e0ce]/74">
                If your daily ECDSA key is ever exposed, sign once with your
                ML-DSA-65 root key to swap in a fresh owner address immediately
                — without moving a single <code className="mono">tUSD8</code>.
              </p>
              <label className="text-xs font-medium text-[#e0e0ce]/82">
                Replacement ECDSA Owner Address
                <input
                  type="text"
                  value={rotationTarget}
                  onChange={(e) => setRotationTarget(e.target.value)}
                  className="input-ledger mono mt-1 tabular-nums"
                />
              </label>
              <CinderLatchButton
                disabled={
                  !snap ||
                  !sessionBoundToBrowserPqc ||
                  !relayStatus.enabled ||
                  Boolean(busy)
                }
                onClick={() => void handleQuantumRotateOwner()}
                className="w-full"
              >
                {busy === "rotate"
                  ? "Verifying ML-DSA-65 Key Rotation On-Chain..."
                  : "Sign ML-DSA-65 Seal & Replace Owner Key"}
              </CinderLatchButton>
            </div>
          </section>
        </div>
      </div>

      <GuidedNextStepBar
        currentStep="03"
        nextStep="04"
        nextTitle="Continue to 04 · Proof & SDK"
        nextHref="/developers"
        description={`Next: run the 3-step ML-DSA-65 signature forgery experiment on Chain ${net.chain.id}, verify deployed bytecode, and copy HTTP x402 / MCP integration snippets.`}
      />
    </main>
  );
}
