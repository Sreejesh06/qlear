"use client";

import {
  authorizationWindow,
  receiveWithAuthorizationTypes,
  tusd8Domain,
} from "@qlear/sdk/tusd8";
import {
  ArrowUpRight,
  ChevronDown,
  Lock,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { isAddress, keccak256, toBytes, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { GuidedNextStepBar } from "@/components/GuidedNextStepBar";
import { StatusPill } from "@/components/StatusPill";
import { VChevronDivider } from "@/components/VChevronDivider";
import { CopyButton } from "@/components/ui/copy-button";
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

const SPEND_PRESETS = [
  { label: "Starter AI", maxPerTx: "0.10", dailyCap: "0.50", minScore: "85" },
  { label: "Growth API", maxPerTx: "0.25", dailyCap: "1.50", minScore: "80" },
  { label: "Enterprise", maxPerTx: "1.00", dailyCap: "5.00", minScore: "90" },
] as const;

export default function VaultAndSpendLimitsPage() {
  const { net, deployments, relayStatus, telemetry, selectNetwork } =
    useNetwork();
  const { bundle, recordSessionTreasury, signDigestWithQuantumSeal } =
    useSessionKeys();

  const [snap, setSnap] = useState<TreasuryStateSnapshot | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmFreezeArmed, setConfirmFreezeArmed] = useState(false);
  const [showTechVaultIds, setShowTechVaultIds] = useState(false);
  const [feedback, setFeedback] = useState<{
    kind: "good" | "bad";
    text: string;
    txHash?: Hex;
  } | null>(null);

  const [depositAmountStr, setDepositAmountStr] = useState("0.50");
  const [maxPerTxStr, setMaxPerTxStr] = useState("0.25");
  const [dailyCapStr, setDailyCapStr] = useState("1.50");
  const [minScoreStr, setMinScoreStr] = useState("80");

  const [preflightHandle, setPreflightHandle] = useState("alpha-data.qday");
  const [resolvedAlphaWallet, setResolvedAlphaWallet] = useState<Address>(
    DEFAULT_ALPHA_VENDOR_WALLET,
  );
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

  const [ceilingStr, setCeilingStr] = useState("15.00");
  const [rotationTarget, setRotationTarget] = useState("");
  const loadReqIdRef = useRef(0);

  useEffect(() => {
    setFeedback(null);
    setPreflightResult(null);
    setConfirmFreezeArmed(false);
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
        setResolvedAlphaWallet(prof.wallet);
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
        throw new Error(json.error ?? "Failed to create personal vault.");
      }
      recordSessionTreasury(net.chain.id, json.sessionTreasury);
      setFeedback({
        kind: "good",
        text: `Personal Vault ${shortHex(json.sessionTreasury, 6, 4)} created with zero gas and linked to your browser's quantum-safe recovery lock.`,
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
      if (amountRaw <= 0n) throw new Error("Deposit amount must be > 0.");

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
      if (net.chain.id !== 440050) {
        const ownerTusd8Bal = await client.readContract({
          address: deployments.tusd8,
          abi: tusd8Abi,
          functionName: "balanceOf",
          args: [ownerAcct.address],
        });
        if (ownerTusd8Bal < amountRaw) {
          throw new Error(
            `Session wallet holds $${formatTusd8(ownerTusd8Bal)} tUSD8 on Live Testnet. Choose a smaller top-up or connect your MetaMask wallet.`,
          );
        }
      }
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
        throw new Error(json.error ?? "Gasless deposit failed.");
      }

      setFeedback({
        kind: "good",
        text: `Added $${formatTusd8(amountRaw)} to your vault with zero gas fees.`,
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
          "Check spend limit values: Max per payment must be <= Daily Cap, and Min Quality Score between 0 and 100.",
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
        throw new Error(json.error ?? "Failed to update spend limits.");
      }

      setFeedback({
        kind: "good",
        text: `Updated spend limits: $${formatTusd8(maxPerTx)} per payment, $${formatTusd8(dailyCap)} daily cap, min vendor score ${minScore}/100.`,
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
        throw new Error("Enter a valid 0x vendor wallet address.");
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
        reasonLabel: POLICY_VIOLATION_LABELS[code] ?? `Blocked (${code})`,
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
        throw new Error(json.error ?? "Failed to freeze vault.");
      }

      setConfirmFreezeArmed(false);
      setFeedback({
        kind: "good",
        text: "Vault frozen immediately. All outgoing payments are paused until you unlock with your Quantum Recovery Lock.",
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
      const json = (await res.json()) as { hash?: Hex; error?: string };
      if (!res.ok || !json.hash) {
        throw new Error(json.error ?? "Quantum unlock failed.");
      }

      setFeedback({
        kind: "good",
        text: "Quantum-proof recovery signature verified on-chain: your vault is active again.",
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
        throw new Error("Daily ceiling must be greater than $0.");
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
        throw new Error(json.error ?? "Daily cap update failed.");
      }

      setFeedback({
        kind: "good",
        text: `Updated vault daily ceiling to $${formatTusd8(newCeiling)} with quantum-safe verification.`,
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
        throw new Error("Enter a valid 0x replacement owner address.");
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
        throw new Error(json.error ?? "Owner key replacement failed.");
      }

      setFeedback({
        kind: "good",
        text: `Replaced vault owner key in-place with ${shortHex(nextOwner, 6, 4)} using your Quantum Recovery Lock.`,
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
        throw new Error(json.error ?? "Agent strike reset failed.");
      }

      setFeedback({
        kind: "good",
        text: "Cleared 3-strike lockout on your AI agent with quantum-safe approval.",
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
    <main className="mx-auto flex max-w-6xl flex-col gap-6 px-4 pt-10 pb-8 sm:px-6">
      {/* Luminous Two-Tone Header + Circular Vault Reserve Band */}
      <section className="flex flex-col gap-7">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="max-w-2xl">
            <div className="inline-flex items-center gap-2.5">
              <span className="font-display text-base font-bold text-white">
                Qlear <span className="text-[#6ee763]">Vault</span>
              </span>
              <span className="rounded-full bg-[#22c55e]/20 px-2.5 py-0.5 text-[11px] font-semibold text-[#6ee763]">
                FIPS 204 Protected
              </span>
            </div>
            <h1 className="mt-3 font-display text-4xl leading-[1.02] font-bold tracking-[-0.03em] text-white sm:text-5xl">
              Vault &amp;{" "}
              <span className="text-[#6ee763]">spend limits.</span>
            </h1>
            <p className="mt-3 text-base leading-relaxed text-white/72">
              Give AI agents scoped per-payment and daily caps, freeze outgoing
              spend in one tap if something looks wrong, and protect vault
              ownership behind a quantum-safe recovery lock.
            </p>
          </div>

          <button
            type="button"
            onClick={() => void loadTreasuryState()}
            className="btn-pill-glass min-h-11 px-4 py-2.5 text-xs sm:text-sm"
          >
            <RefreshCw size={14} aria-hidden="true" />
            <span>Refresh</span>
          </button>
        </div>

        {/* Personal Vault Banner */}
        {!sessionBoundToBrowserPqc && (
          <div className="glass-card relative flex flex-wrap items-center justify-between gap-4 overflow-hidden border-[#8580ff]/35 p-6">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-10 right-10 h-40 w-56 rounded-full opacity-55 blur-[60px]"
              style={{
                background:
                  "radial-gradient(circle, rgba(133,128,255,0.5) 0%, rgba(110,231,99,0.2) 60%, rgba(5,4,9,0) 80%)",
              }}
            />
            <div className="relative z-10 max-w-xl">
              <div className="font-display text-lg font-bold text-white">
                {snap
                  ? "Viewing Shared Demo Vault"
                  : "Create Your Own Personal Vault"}
              </div>
              <p className="m-0 mt-1 text-sm leading-relaxed text-white/70">
                {relayStatus.enabled
                  ? "Deploy an isolated vault linked to your browser's quantum-safe recovery key in one click—with zero gas fees—to test deposits, spend caps, and emergency freeze."
                  : telemetry.forkReachable && net.key !== "fork"
                    ? "You can test payment rules for free below right now, or switch to Local Sandbox to create a personal vault and run live freeze and recovery transactions."
                    : "You can test payment rules for free below right now against the live Chain 44005 vault."}
              </p>
            </div>

            {relayStatus.enabled ? (
              <button
                type="button"
                disabled={Boolean(busy)}
                onClick={() => void handleProvisionIsolatedTreasury()}
                className="btn-pill-accent relative z-10 min-h-11 px-6 py-2.5 text-sm"
              >
                <ShieldCheck size={16} aria-hidden="true" />
                <span>
                  {busy === "provision"
                    ? "Creating Personal Vault..."
                    : "Create Personal Vault (No Gas Needed)"}
                </span>
              </button>
            ) : (
              telemetry.forkReachable &&
              net.key !== "fork" && (
                <button
                  type="button"
                  onClick={() => void selectNetwork("fork")}
                  className="btn-pill-white relative z-10 min-h-11 px-5 py-2.5 text-sm"
                >
                  Switch to Local Sandbox
                </button>
              )
            )}
          </div>
        )}

        {/* Unified Circular Vault Ring + Metrics Strip */}
        {snap && (
          <div className="glass-card relative overflow-hidden p-6 sm:p-7">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-10 left-12 h-44 w-60 rounded-full opacity-50 blur-[64px]"
              style={{
                background: snap.frozen
                  ? "radial-gradient(circle, rgba(251,113,133,0.45) 0%, rgba(5,4,9,0) 76%)"
                  : "radial-gradient(circle, rgba(110,231,99,0.45) 0%, rgba(99,91,255,0.25) 55%, rgba(5,4,9,0) 80%)",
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
                      stroke={snap.frozen ? "#fb7185" : "#6ee763"}
                      strokeWidth="4.5"
                      strokeLinecap="round"
                      strokeDasharray="248 308"
                      style={{
                        filter: snap.frozen
                          ? "drop-shadow(0 0 8px rgba(251,113,133,0.6))"
                          : "drop-shadow(0 0 8px rgba(110,231,99,0.6))",
                      }}
                    />
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                    <span className="font-display text-lg font-bold text-white tabular-nums">
                      ${formatTusd8(snap.balanceRaw)}
                    </span>
                    <span className="text-[10px] text-white/50">Balance</span>
                  </div>
                </div>

                <div>
                  <div className="text-xs font-semibold tracking-wider text-white/46 uppercase">
                    Vault Reserve
                  </div>
                  <div
                    className={`mt-1 font-display text-2xl font-bold ${
                      snap.frozen ? "text-[#fb7185]" : "text-[#6ee763]"
                    }`}
                  >
                    {snap.frozen ? "Frozen" : "Protected"}
                  </div>
                  <p className="m-0 mt-0.5 text-xs text-white/55">
                    {snap.mandate?.lockedOut
                      ? "Agent locked (3/3 strikes)"
                      : "Quantum recovery lock armed"}
                  </p>
                </div>
              </div>

              <div className="grid w-full grid-cols-3 gap-4 border-t border-white/8 pt-4 lg:w-auto lg:min-w-[420px] lg:border-t-0 lg:border-l lg:pt-0 lg:pl-8">
                <div>
                  <div className="text-xs font-medium text-white/46">
                    Daily Cap
                  </div>
                  <div className="kpi-value mt-1.5 text-xl text-white sm:text-2xl">
                    ${formatTusd8(snap.dailyCeiling, 0)}
                  </div>
                  <div className="mt-0.5 text-[11px] text-white/46">
                    Spent: ${formatTusd8(snap.spentToday)}
                  </div>
                </div>

                <div>
                  <div className="text-xs font-medium text-white/46">
                    Auto-Refunded
                  </div>
                  <div className="kpi-value mt-1.5 text-xl text-[#6ee763] sm:text-2xl">
                    ${formatTusd8(snap.totalChargebacks)}
                  </div>
                  <div className="mt-0.5 text-[11px] text-white/46">
                    From failed APIs
                  </div>
                </div>

                <div>
                  <div className="text-xs font-medium text-white/46">
                    Security Status
                  </div>
                  <div
                    className={`mt-1.5 font-display text-xl font-bold sm:text-2xl ${
                      snap.frozen ? "text-[#fb7185]" : "text-white"
                    }`}
                  >
                    {snap.frozen ? "Frozen" : "Active"}
                  </div>
                  <div className="mt-0.5 text-[11px] text-white/46">
                    Nonce #{snap.pqcNonce.toString()}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </section>

      <VChevronDivider />

      {feedback && (
        <div
          role={feedback.kind === "bad" ? "alert" : "status"}
          className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-5 py-3.5 text-sm ${
            feedback.kind === "good"
              ? "border-[#34d399]/30 bg-[#34d399]/10 text-white"
              : "border-[#fb7185]/30 bg-[#fb7185]/12 text-[#fb7185]"
          }`}
        >
          <span>{feedback.text}</span>
          {feedback.txHash && explorerTxUrl(feedback.txHash, net.chain.id) && (
            <a
              href={explorerTxUrl(feedback.txHash, net.chain.id)!}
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

      {/* 2-Column Workspace */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
        {/* Left Column: Everyday Spend Controls */}
        <div className="flex flex-col gap-5">
          {/* Top Up Balance */}
          <section className="glass-card flex flex-col gap-4 p-6">
            <div>
              <div className="text-xs font-semibold text-white/46">
                Add Funds
              </div>
              <h2 className="mt-1 font-display text-xl font-bold text-white">
                Top Up Vault (No Gas Needed)
              </h2>
              <p className="m-0 mt-1 text-xs leading-relaxed text-white/65">
                Signs a gasless authorization so funds move into your vault
                without needing native gas tokens.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {(["0.20", "0.50", "1.00"] as const).map((amt) => (
                <button
                  key={amt}
                  type="button"
                  onClick={() => setDepositAmountStr(amt)}
                  className={`cursor-pointer rounded-full px-3.5 py-1.5 font-mono text-xs font-semibold transition-colors ${
                    depositAmountStr === amt
                      ? "bg-white text-[#06050a]"
                      : "border border-white/12 bg-white/[0.05] text-white/75 hover:text-white"
                  }`}
                >
                  ${amt}
                </button>
              ))}
            </div>

            <div className="flex flex-col gap-2.5 sm:flex-row">
              <input
                type="text"
                value={depositAmountStr}
                onChange={(e) => setDepositAmountStr(e.target.value)}
                aria-label="Deposit amount"
                className="input-ledger mono tabular-nums sm:max-w-36"
              />
              <button
                type="button"
                disabled={
                  !snap ||
                  !relayStatus.enabled ||
                  !sessionBoundToBrowserPqc ||
                  Boolean(busy)
                }
                onClick={() => void handleGaslessDeposit()}
                className="btn-pill-white min-h-11 flex-1 px-5 py-2.5 text-sm disabled:cursor-not-allowed disabled:opacity-45"
              >
                {busy === "deposit"
                  ? "Adding Funds..."
                  : `Add $${depositAmountStr} to Vault`}
              </button>
            </div>
            {!sessionBoundToBrowserPqc && (
              <p className="m-0 text-xs text-white/60">
                Viewing Shared Demo Vault. Click{" "}
                <strong className="text-white">
                  Create Personal Vault (No Gas Needed)
                </strong>{" "}
                above to enable top-ups.
              </p>
            )}
          </section>

          {/* Quick Spend Presets & Limits */}
          <section className="glass-card flex flex-col gap-4 p-6">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className="text-xs font-semibold text-white/46">
                  AI Agent Spend Rules
                </div>
                <h2 className="mt-1 font-display text-xl font-bold text-white">
                  Per-Payment &amp; Daily Limits
                </h2>
                <p className="m-0 mt-1 text-xs leading-relaxed text-white/65">
                  Pick a quick preset or set custom limits. Three blocked
                  attempts automatically lock the agent.
                </p>
              </div>
              {snap?.mandate && (
                <StatusPill
                  status={
                    snap.mandate.lockedOut
                      ? "Agent Locked Out (3/3 Strikes)"
                      : snap.mandate.active
                        ? "Spend Rules Active"
                        : "Not Armed"
                  }
                />
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              {SPEND_PRESETS.map((preset) => {
                const isCurrent =
                  maxPerTxStr === preset.maxPerTx &&
                  dailyCapStr === preset.dailyCap;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => {
                      setMaxPerTxStr(preset.maxPerTx);
                      setDailyCapStr(preset.dailyCap);
                      setMinScoreStr(preset.minScore);
                    }}
                    className={`cursor-pointer rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                      isCurrent
                        ? "bg-white text-[#06050a]"
                        : "border border-white/12 bg-white/[0.05] text-white/75 hover:text-white"
                    }`}
                  >
                    {preset.label} (${preset.maxPerTx}/tx)
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-3 gap-2.5 text-xs">
              <label className="font-medium text-white/75">
                Max / Payment
                <input
                  type="text"
                  value={maxPerTxStr}
                  onChange={(e) => setMaxPerTxStr(e.target.value)}
                  className="input-ledger mono mt-1.5 tabular-nums"
                />
              </label>
              <label className="font-medium text-white/75">
                Daily Cap
                <input
                  type="text"
                  value={dailyCapStr}
                  onChange={(e) => setDailyCapStr(e.target.value)}
                  className="input-ledger mono mt-1.5 tabular-nums"
                />
              </label>
              <label className="font-medium text-white/75">
                Min Quality
                <input
                  type="text"
                  value={minScoreStr}
                  onChange={(e) => setMinScoreStr(e.target.value)}
                  className="input-ledger mono mt-1.5 tabular-nums"
                />
              </label>
            </div>

            <button
              type="button"
              disabled={
                !snap ||
                !relayStatus.enabled ||
                !sessionBoundToBrowserPqc ||
                Boolean(busy) ||
                Boolean(snap.mandate?.lockedOut)
              }
              onClick={() => void handleConfigureMandate()}
              className="btn-pill-glass min-h-11 w-full px-5 py-2.5 text-sm disabled:cursor-not-allowed disabled:opacity-45"
            >
              {snap?.mandate?.lockedOut
                ? "Agent Locked — Clear Lockout Under Quantum Recovery Lock"
                : busy === "mandate"
                  ? "Saving Limits..."
                  : "Save Spend Limits"}
            </button>
            {!sessionBoundToBrowserPqc && (
              <p className="m-0 text-xs text-white/60">
                Viewing Shared Demo Vault. Click{" "}
                <strong className="text-white">
                  Create Personal Vault (No Gas Needed)
                </strong>{" "}
                above to configure spend limits.
              </p>
            )}
          </section>

          {/* Free Rule Simulator */}
          <section className="glass-card flex flex-col gap-4 p-6">
            <div>
              <div className="text-xs font-semibold text-white/46">
                Dry-Run Simulator
              </div>
              <h2 className="mt-1 font-display text-xl font-bold text-white">
                Test a Payment Rule for Free
              </h2>
              <p className="m-0 mt-1 text-xs leading-relaxed text-white/65">
                Check whether your vault would approve or block a payment right
                now—costs zero gas and requires no wallet.
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  setPreflightHandle("alpha-data.qday");
                  setPreflightWallet(resolvedAlphaWallet);
                  setPreflightAmount("0.05");
                }}
                className="btn-pill-glass px-3 py-1.5 text-xs"
              >
                Verified Vendor ($0.05)
              </button>
              <button
                type="button"
                onClick={() => {
                  setPreflightHandle("alpha-data.qday");
                  setPreflightWallet(resolvedAlphaWallet);
                  setPreflightAmount("0.90");
                }}
                className="btn-pill-glass px-3 py-1.5 text-xs"
              >
                Over Cap ($0.90)
              </button>
              <button
                type="button"
                onClick={() => {
                  setPreflightHandle("rogue-drain.unverified");
                  setPreflightWallet(ROGUE_INJECTION_WALLET);
                  setPreflightAmount("4.50");
                }}
                className="btn-pill-glass px-3 py-1.5 text-xs"
              >
                Unverified Wallet ($4.50)
              </button>
            </div>

            <div className="grid grid-cols-1 gap-2.5 text-xs sm:grid-cols-2">
              <label className="font-medium text-white/75">
                Vendor Handle
                <input
                  type="text"
                  value={preflightHandle}
                  onChange={(e) => setPreflightHandle(e.target.value)}
                  className="input-ledger mono mt-1.5"
                />
              </label>
              <label className="font-medium text-white/75">
                Amount ($)
                <input
                  type="text"
                  value={preflightAmount}
                  onChange={(e) => setPreflightAmount(e.target.value)}
                  className="input-ledger mono mt-1.5 tabular-nums"
                />
              </label>
            </div>

            <label className="text-xs font-medium text-white/75">
              Vendor Wallet Address
              <input
                type="text"
                value={preflightWallet}
                onChange={(e) => setPreflightWallet(e.target.value)}
                className="input-ledger mono mt-1.5 tabular-nums"
              />
            </label>

            {!sessionBoundToBrowserPqc && (
              <p className="m-0 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-[11px] leading-relaxed text-white/65">
                Previewing Shared Demo Vault: click{" "}
                <strong className="text-white">
                  Create Personal Vault (No Gas Needed)
                </strong>{" "}
                above to arm active spend limits for your browser session key.
              </p>
            )}

            <button
              type="button"
              disabled={!snap || Boolean(busy)}
              onClick={() => void handleCheckOrderPreflight()}
              className="btn-pill-white min-h-11 w-full px-5 py-2.5 text-sm"
            >
              {busy === "preflight"
                ? "Checking..."
                : "Test Payment Rule (Free)"}
            </button>

            {preflightResult && (
              <div
                role="status"
                className={`rounded-2xl border p-4 text-xs ${
                  preflightResult.allowed
                    ? "border-[#34d399]/30 bg-[#34d399]/10 text-[#34d399]"
                    : "border-[#fb7185]/30 bg-[#fb7185]/12 text-[#fb7185]"
                }`}
              >
                <div className="flex items-center justify-between font-semibold">
                  <span>
                    {preflightResult.allowed
                      ? "Approved — Within Spend Limits"
                      : `Blocked — ${preflightResult.reasonLabel}`}
                  </span>
                  <span className="mono tabular-nums">
                    Strikes: {preflightResult.currentStrikes}/3
                  </span>
                </div>
                <div className="mt-1 text-white/70">
                  Remaining daily budget:{" "}
                  <strong className="mono text-white">
                    ${formatTusd8(preflightResult.remainingDailyBudget)}
                  </strong>
                </div>
              </div>
            )}
          </section>

          {/* Clean Tactile Freeze Vault Control */}
          <section className="glass-card flex flex-col gap-4 p-6">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-xs font-semibold text-[#fb7185]">
                  Emergency Brake
                </div>
                <h2 className="mt-1 font-display text-xl font-bold text-white">
                  Freeze Vault
                </h2>
              </div>
              {snap?.frozen && <StatusPill status="Vault Frozen" />}
            </div>

            <p className="m-0 text-xs leading-relaxed text-white/65">
              Pauses every outgoing payment immediately. Once frozen, only your
              Quantum Recovery Lock can unfreeze the vault.
            </p>

            {snap?.frozen ? (
              <div className="rounded-2xl border border-[#fb7185]/30 bg-[#fb7185]/10 px-4 py-3 text-xs font-semibold text-[#fb7185]">
                Vault is currently frozen. Use{" "}
                <strong className="text-white">Unfreeze Vault</strong> under
                Quantum Recovery Lock to resume payments.
              </div>
            ) : !confirmFreezeArmed ? (
              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  disabled={
                    !snap ||
                    !relayStatus.enabled ||
                    !sessionBoundToBrowserPqc ||
                    Boolean(busy)
                  }
                  onClick={() => setConfirmFreezeArmed(true)}
                  className="inline-flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-full border border-[#fb7185]/35 bg-[#fb7185]/14 px-5 py-2.5 font-sans text-sm font-semibold text-[#fb7185] transition-colors hover:bg-[#fb7185]/22 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <Lock size={15} aria-hidden="true" />
                  <span>Freeze Vault</span>
                </button>
                {!sessionBoundToBrowserPqc && (
                  <p className="m-0 text-xs text-white/60">
                    Viewing Shared Demo Vault. Click{" "}
                    <strong className="text-white">
                      Create Personal Vault (No Gas Needed)
                    </strong>{" "}
                    above to test emergency freeze.
                  </p>
                )}
              </div>
            ) : (
              <div className="flex flex-col gap-2.5 rounded-2xl border border-[#fb7185]/35 bg-[#fb7185]/10 p-3.5">
                <span className="text-xs font-semibold text-white">
                  Confirm emergency freeze? Outgoing AI payments will pause
                  immediately.
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={Boolean(busy)}
                    onClick={() => void handleTriggerFastBrake()}
                    className="inline-flex min-h-10 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-full bg-[#fb7185] px-4 py-2 font-sans text-xs font-semibold text-[#06050a] hover:opacity-90 disabled:opacity-50"
                  >
                    {busy === "brake"
                      ? "Freezing Vault..."
                      : "Yes, Freeze Vault Now"}
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(busy)}
                    onClick={() => setConfirmFreezeArmed(false)}
                    className="btn-pill-glass min-h-10 px-4 py-2 text-xs"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </section>
        </div>

        {/* Right Column: Quantum Recovery Lock */}
        <div className="flex flex-col gap-5">
          <section className="glass-card flex flex-col gap-5 p-6 sm:p-7">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/8 pb-5">
              <div>
                <div className="text-xs font-semibold text-[#d8b4fe]">
                  NIST FIPS 204 ML-DSA-65 Protection
                </div>
                <h2 className="mt-1 font-display text-2xl font-bold text-white">
                  Quantum Recovery Lock
                </h2>
                <p className="m-0 mt-2 text-sm leading-relaxed text-white/70">
                  High-impact changes require your browser&apos;s quantum-safe
                  recovery signature so a stolen standard key can never unfreeze
                  your vault, raise limits, or take ownership.
                </p>
              </div>
              <StatusPill status="Quantum Lock Active" />
            </div>

            {/* 1. Unfreeze Vault */}
            <div className="glass-subcard flex flex-col gap-3 p-4">
              <div className="flex items-center justify-between">
                <h3 className="m-0 font-sans text-sm font-semibold text-white">
                  Unfreeze Vault
                </h3>
                <span className="text-xs text-white/46">3,309B Proof</span>
              </div>
              <p className="m-0 text-xs leading-relaxed text-white/65">
                Resume outgoing payments on a frozen vault by signing with your
                quantum-safe recovery key.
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
                className="btn-pill-accent min-h-10 w-full px-4 py-2 text-xs sm:text-sm"
              >
                {busy === "unfreeze"
                  ? "Verifying Quantum Signature..."
                  : "Unfreeze Vault"}
              </button>
            </div>

            {/* 2. Clear Agent Lockout */}
            <div className="glass-subcard flex flex-col gap-3 p-4">
              <div className="flex items-center justify-between">
                <h3 className="m-0 font-sans text-sm font-semibold text-white">
                  Clear 3-Strike Agent Lockout
                </h3>
                <span className="text-xs text-white/46">
                  {snap?.mandate ? `${snap.mandate.strikes}/3 strikes` : "0/3"}
                </span>
              </div>
              <p className="m-0 text-xs leading-relaxed text-white/65">
                Reset strike counters and re-enable an AI agent after reviewing
                blocked payment attempts.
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
                className="btn-pill-glass min-h-10 w-full px-4 py-2 text-xs sm:text-sm"
              >
                {busy === "reset-strikes"
                  ? "Resetting Agent..."
                  : "Reset Agent Lockout"}
              </button>
            </div>

            {/* 3. Update Daily Ceiling */}
            <div className="glass-subcard flex flex-col gap-3 p-4">
              <h3 className="m-0 font-sans text-sm font-semibold text-white">
                Change Global Daily Cap
              </h3>
              <p className="m-0 text-xs leading-relaxed text-white/65">
                Prevent an attacker from lifting daily withdrawal limits without
                your quantum-safe signature.
              </p>
              <div className="flex flex-wrap gap-2">
                {(["5.00", "15.00", "50.00"] as const).map((cap) => (
                  <button
                    key={cap}
                    type="button"
                    onClick={() => setCeilingStr(cap)}
                    className={`cursor-pointer rounded-full px-3 py-1 font-mono text-xs font-semibold ${
                      ceilingStr === cap
                        ? "bg-white text-[#06050a]"
                        : "border border-white/12 bg-white/[0.05] text-white/75"
                    }`}
                  >
                    ${cap}/day
                  </button>
                ))}
              </div>
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  type="text"
                  value={ceilingStr}
                  onChange={(e) => setCeilingStr(e.target.value)}
                  aria-label="New daily cap"
                  className="input-ledger mono tabular-nums sm:max-w-32"
                />
                <button
                  type="button"
                  disabled={
                    !snap ||
                    !sessionBoundToBrowserPqc ||
                    !relayStatus.enabled ||
                    Boolean(busy)
                  }
                  onClick={() => void handleQuantumUpdateCeiling()}
                  className="btn-pill-glass min-h-10 flex-1 px-4 py-2 text-xs sm:text-sm"
                >
                  {busy === "ceiling"
                    ? "Updating..."
                    : `Set Daily Cap to $${ceilingStr}`}
                </button>
              </div>
            </div>

            {/* 4. Recover & Replace Owner Key */}
            <div className="glass-subcard flex flex-col gap-3 p-4">
              <h3 className="m-0 font-sans text-sm font-semibold text-white">
                Recover &amp; Replace Owner Key
              </h3>
              <p className="m-0 text-xs leading-relaxed text-white/65">
                Swap out a compromised daily key in-place without moving your
                vault balance.
              </p>
              <label className="text-xs font-medium text-white/75">
                New Owner Wallet Address
                <input
                  type="text"
                  value={rotationTarget}
                  onChange={(e) => setRotationTarget(e.target.value)}
                  className="input-ledger mono mt-1.5 tabular-nums"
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
                className="btn-pill-white min-h-10 w-full px-4 py-2 text-xs sm:text-sm"
              >
                {busy === "rotate"
                  ? "Replacing Owner Key..."
                  : "Replace Owner Key In-Place"}
              </button>
            </div>

            {/* Collapsible Technical Vault Metadata */}
            {snap && (
              <div className="border-t border-white/8 pt-2">
                <button
                  type="button"
                  onClick={() => setShowTechVaultIds((v) => !v)}
                  aria-expanded={showTechVaultIds}
                  className="flex w-full cursor-pointer items-center justify-between py-1 text-left text-xs font-semibold text-white/50 hover:text-white"
                >
                  <span>Technical Vault Addresses &amp; Quantum Nonce</span>
                  <ChevronDown
                    size={15}
                    className={`transition-transform duration-200 ${
                      showTechVaultIds ? "rotate-180" : ""
                    }`}
                  />
                </button>

                {showTechVaultIds && (
                  <div className="mt-3 flex flex-col gap-2 rounded-2xl border border-white/8 bg-[#11131d] p-4 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-white/50">Vault Contract</span>
                      <div className="flex items-center gap-2">
                        <span className="mono text-white/85">
                          {shortHex(snap.address, 8, 6)}
                        </span>
                        <CopyButton
                          value={snap.address}
                          label="Copy"
                          className="min-h-6 px-2 py-0.5 text-[10px]"
                        />
                      </div>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-white/50">Current Owner</span>
                      <span className="mono text-white/85">
                        {shortHex(snap.owner, 8, 6)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-white/50">ML-DSA-65 Key Hash</span>
                      <span className="mono text-white/85">
                        {shortHex(snap.pqcPublicKeyHash, 8, 6)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-white/50">Quantum Nonce</span>
                      <span className="mono text-white/85">
                        #{snap.pqcNonce.toString()}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      </div>

      <GuidedNextStepBar
        nextTitle="Open Developers & Proof"
        nextHref="/developers"
        description={`Next: test quantum signature tampering live against Chain ${net.chain.id}, inspect all deployed contracts, and grab SDK & MCP snippets.`}
      />
    </main>
  );
}
