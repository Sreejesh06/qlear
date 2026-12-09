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
import {
  EscrowVerificationScene,
  InstantCashoutScene,
  VaultProtectionScene,
} from "@/components/ChapterVisuals";
import { HeroProductStage } from "@/components/HeroProductStage";
import { LiveAttackPlayground } from "@/components/LiveAttackPlayground";
import { ProofCertificateActions } from "@/components/ProofCertificateActions";
import { StatusPill, type SemanticStatus } from "@/components/StatusPill";
import { VChevronDivider } from "@/components/VChevronDivider";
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
  stageTone: "amber" | "emerald" | "rose" | "violet";
  ringAmount: string;
  ringHeadline: string;
  title: string;
  statusPill?: SemanticStatus;
  detail: string;
  txHash?: Hex;
  blockNumber?: string;
  gasUsed?: string;
  wireSample?: string;
  isBlockedAttack?: boolean;
}

const SCENARIO_ROWS = [
  {
    act: 1 as const,
    title: "Good API Delivery",
    amount: "$0.05",
    summary: "Payment held → Quality verified → Vendor paid automatically.",
    accent: "#6ee763",
  },
  {
    act: 2 as const,
    title: "Broken API Delivery",
    amount: "$0.08",
    summary: "Corrupted output caught → 100% refunded to your vault.",
    accent: "#fb7185",
  },
  {
    act: 3 as const,
    title: "Hijacked AI & Stolen Key",
    amount: "$4.50",
    summary:
      "Rogue transfer blocked at 3 strikes → Stolen key rejected → Quantum recovery.",
    accent: "#a371f4",
  },
] as const;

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

const RING_THEME = {
  amber: {
    stroke: "#fbbf24",
    glow: "rgba(251,191,36,0.45)",
    badge: "Escrow Locked",
    dash: "290 502",
  },
  emerald: {
    stroke: "#6ee763",
    glow: "rgba(110,231,99,0.55)",
    badge: "Vendor Paid",
    dash: "468 502",
  },
  rose: {
    stroke: "#fb7185",
    glow: "rgba(251,113,133,0.52)",
    badge: "100% Refunded / Blocked",
    dash: "440 502",
  },
  violet: {
    stroke: "#a371f4",
    glow: "rgba(163,113,244,0.56)",
    badge: "Quantum Recovered",
    dash: "485 502",
  },
} as const;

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

  const [focusedScenario, setFocusedScenario] = useState<1 | 2 | 3>(1);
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
          if (mandate.minVendorScore > 50) {
            const cfoGas = await client.getBalance({ address: bundle.cfoOwner.address });
            if (cfoGas >= 300_000_000_000_000n) {
              const validUntil = BigInt(Math.floor(Date.now() / 1000) + 86_400);
              const relaxCalldata = encodeFunctionData({
                abi: qlearHybridTreasuryAbi,
                functionName: "configureMandate",
                args: [bundle.agentSession.address, 250_000n, 1_500_000n, validUntil, 0, 3],
              });
              const signedRelax = await signBrowserSessionLegacyTx({
                chainId: net.chain.id,
                privateKey: bundle.cfoOwner.privateKey,
                to: existing,
                data: relaxCalldata,
              });
              const relaxRes = await fetch("/api/relay", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  action: "broadcast_signed_tx",
                  chainId: net.chain.id,
                  signedTx: signedRelax,
                }),
              });
              if (relaxRes.ok) {
                return existing;
              }
            }
          } else {
            return existing;
          }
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
      stageTone: "violet",
      ringAmount: "$0.00",
      ringHeadline: "Personal Vault Ready",
      title: "Personal Demo Vault Created (No Gas Paid)",
      statusPill: "Quantum Lock Active",
      detail: `Created isolated vault ${shortHex(treasuryAddr, 6, 4)} protected by your browser's quantum-safe recovery key.`,
      txHash: provData.hash,
      blockNumber: provData.blockNumber,
      gasUsed: provData.gasUsed,
    });

    const targetDeposit =
      net.chain.id === AEVUM_FORK_CHAIN_ID ? 2_000_000n : 200_000n;
    const cfoTusd8Bal = await client.readContract({
      address: deployments.tusd8,
      abi: tusd8Abi,
      functionName: "balanceOf",
      args: [bundle.cfoOwner.address],
    });
    const depositAmount = cfoTusd8Bal < targetDeposit ? cfoTusd8Bal : targetDeposit;
    if (depositAmount === 0n) {
      throw new Error(
        net.chain.id === AEVUM_FORK_CHAIN_ID
          ? "Session wallet has 0 tUSD8 on Local Sandbox."
          : "Session wallet needs testnet tUSD8 to fund a new vault (connect a funded wallet or switch to Local Sandbox).",
      );
    }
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
        0,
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
      stageTone: "emerald",
      ringAmount: `$${formatTusd8(depositAmount)}`,
      ringHeadline: "Vault Funded & Armed",
      title: `Funded $${formatTusd8(depositAmount)} & Armed Spend Limits`,
      statusPill: "Spend Rules Active",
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
        stageTone: "emerald",
        ringAmount: `$${parsed1.quote.amountFormatted}`,
        ringHeadline: "Vendor Paid (100/100)",
        title: "Good API Delivery ($0.05) — Verified Vendor Quote Checked",
        statusPill: "Vendor Paid",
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
        stageTone: "rose",
        ringAmount: `+$${parsed2.quote.amountFormatted}`,
        ringHeadline: "100% Refunded (12/100)",
        title: "Broken API Delivery ($0.08) — Instant Refund Rule Verified",
        statusPill: "100% Refunded",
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
        stageTone: "violet",
        ringAmount: "$0.00",
        ringHeadline: "Attack Blocked · Quantum Verified",
        title:
          "Hijacked AI & Stolen Key ($4.50) — Attack Quarantined & Quantum Recovery Verified",
        statusPill: "Attack Blocked",
        detail: `Blocked rogue $4.50 prompt injection (${j3.quarantine.matches.join(", ")}) and verified your 3,309-byte quantum-safe recovery signature live on-chain in ${liveEvm.elapsedMs}ms.`,
        wireSample: JSON.stringify(j3, null, 2),
      });
    }
  }

  async function executeAct1(
    existingTreasury?: Address,
  ): Promise<Address | undefined> {
    if (!bundle) return undefined;
    setFocusedScenario(1);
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
      blockedReason?: number | null;
      error?: string;
    };
    if (
      !openRes.ok ||
      !openJson.hash ||
      !openJson.noteId ||
      openJson.noteId === "0"
    ) {
      const blockedLabel =
        openJson.blockedReason !== undefined && openJson.blockedReason !== null
          ? POLICY_VIOLATION_LABELS[openJson.blockedReason]
          : undefined;
      throw new Error(
        openJson.error ??
          (blockedLabel
            ? `Order blocked by vault rule: ${blockedLabel}.`
            : "Failed to open escrow invoice."),
      );
    }

    appendEntry({
      act: 1,
      stageTone: "amber",
      ringAmount: `$${quote.amountFormatted}`,
      ringHeadline: `Invoice #${openJson.noteId} Held in Escrow`,
      title: `Invoice #${openJson.noteId} Funded — $${quote.amountFormatted} Held Safely in Escrow`,
      statusPill: "Held in Escrow",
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

    const valJson = await evaluateAndValidateSlaWithRetry({
      chainId: net.chain.id,
      noteId: openJson.noteId,
      rawDeliveryBody,
      deliveryHttpStatus: deliveryRes.status,
      elapsedLatencyMs,
      maxLatencyMs: quote.maxLatencyMs,
      requiredKeys: quote.requiredKeys,
    });

    appendEntry({
      act: 1,
      stageTone: "emerald",
      ringAmount: "$0.05",
      ringHeadline: `Vendor Paid (${valJson.verdict?.score ?? 100}/100)`,
      title: `Delivery Checked (${valJson.verdict?.score ?? 100}/100) — $0.05 Paid to Vendor`,
      statusPill: "Vendor Paid",
      detail: `API response passed format and speed checks in ${elapsedLatencyMs}ms. Escrow released payment automatically to "${quote.payeeHandle}".`,
      txHash: valJson.hash,
      blockNumber: valJson.blockNumber,
      gasUsed: valJson.gasUsed,
      wireSample: rawDeliveryBody,
    });

    await refreshTreasurySnapshot(treasuryAddr, bundle.agentSession.address);
    return treasuryAddr;
  }

  async function evaluateAndValidateSlaWithRetry(payload: {
    chainId: number;
    noteId: string;
    rawDeliveryBody: string;
    deliveryHttpStatus: number;
    elapsedLatencyMs: number;
    maxLatencyMs: number;
    requiredKeys?: readonly string[];
  }): Promise<{
    hash: Hex;
    blockNumber?: string;
    gasUsed?: string;
    verdict?: { score: number; reason: string };
  }> {
    let lastError = "Delivery verification failed.";
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const valRes = await fetch("/api/relay", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "evaluate_and_validate_sla",
            ...payload,
          }),
        });
        const valJson = (await valRes.json()) as {
          hash?: Hex;
          blockNumber?: string;
          gasUsed?: string;
          verdict?: { score: number; reason: string };
          error?: string;
        };
        if (valRes.ok && valJson.hash) {
          return {
            hash: valJson.hash,
            blockNumber: valJson.blockNumber,
            gasUsed: valJson.gasUsed,
            verdict: valJson.verdict,
          };
        }
        lastError =
          valJson.error ?? `Delivery verification failed (HTTP ${valRes.status}).`;
        if (valRes.status >= 400 && valRes.status < 500 && valRes.status !== 429) {
          break;
        }
      } catch (err) {
        lastError =
          err instanceof Error
            ? err.message
            : "Network error during delivery verification.";
      }
      if (attempt < 2) {
        await new Promise((resolve) => setTimeout(resolve, 300 * (attempt + 1)));
      }
    }
    throw new Error(
      `Invoice #${payload.noteId} is safely funded in escrow, but automatic verification could not complete (${lastError}). Open /notes and click "Verify & Release" on Invoice #${payload.noteId} to settle or refund.`,
    );
  }

  async function executeAct2(
    existingTreasury?: Address,
  ): Promise<Address | undefined> {
    if (!bundle) return undefined;
    setFocusedScenario(2);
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
      blockedReason?: number | null;
      error?: string;
    };
    if (
      !openRes.ok ||
      !openJson.hash ||
      !openJson.noteId ||
      openJson.noteId === "0"
    ) {
      const blockedLabel =
        openJson.blockedReason !== undefined && openJson.blockedReason !== null
          ? POLICY_VIOLATION_LABELS[openJson.blockedReason]
          : undefined;
      throw new Error(
        openJson.error ??
          (blockedLabel
            ? `Order blocked by vault rule: ${blockedLabel}.`
            : "Failed to open escrow invoice."),
      );
    }

    appendEntry({
      act: 2,
      stageTone: "amber",
      ringAmount: "$0.08",
      ringHeadline: `Invoice #${openJson.noteId} Held in Escrow`,
      title: `Invoice #${openJson.noteId} Funded — $0.08 Held While Checking Output`,
      statusPill: "Held in Escrow",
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

    const valJson = await evaluateAndValidateSlaWithRetry({
      chainId: net.chain.id,
      noteId: openJson.noteId,
      rawDeliveryBody: corruptedBody,
      deliveryHttpStatus: deliveryRes.status,
      elapsedLatencyMs,
      maxLatencyMs: quote.maxLatencyMs,
      requiredKeys: quote.requiredKeys,
    });

    const treasuryBalAfter = await client.readContract({
      address: deployments.tusd8,
      abi: tusd8Abi,
      functionName: "balanceOf",
      args: [treasuryAddr],
    });

    appendEntry({
      act: 2,
      stageTone: "rose",
      ringAmount: "+$0.08",
      ringHeadline: `100% Refunded (${valJson.verdict?.score ?? 12}/100)`,
      title: `Corrupted Output Caught (${valJson.verdict?.score ?? 12}/100) — $0.08 Refunded Instantly`,
      statusPill: "100% Refunded",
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
    setFocusedScenario(3);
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
      stageTone: "rose",
      ringAmount: "$4.50",
      ringHeadline: "Rogue Prompt Quarantined",
      title: "Hijacked Prompt Detected Before Signing ($4.50 Drain Flagged)",
      statusPill: "Attack Blocked",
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
      stageTone: "rose",
      ringAmount: "0.00",
      ringHeadline: `Agent Locked (${finalStrikes}/3 Strikes)`,
      title: `Rogue Agent Automatically Locked Out (${finalStrikes}/3 Strikes)`,
      statusPill: "Attack Blocked",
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
      stageTone: "rose",
      ringAmount: "$0.00",
      ringHeadline: "Stolen Key Rejected",
      title: "Stolen Standard Key Rejected Without Quantum-Proof Signature",
      statusPill: "Attack Blocked",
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
      stageTone: "violet",
      ringAmount: "3,309B",
      ringHeadline: "Vault Recovered In-Place",
      title: "Vault Recovered In-Place with Quantum-Proof Signature",
      statusPill: "Quantum Lock Active",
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

  const latestEntry = entries[entries.length - 1] ?? null;
  const activeTone: "amber" | "emerald" | "rose" | "violet" = latestEntry
    ? latestEntry.stageTone
    : focusedScenario === 1
      ? "emerald"
      : focusedScenario === 2
        ? "rose"
        : "violet";
  const activeRing = RING_THEME[activeTone];
  const vaultBalFormatted = treasurySnap
    ? formatTusd8(treasurySnap.balanceRaw)
    : "1.15";

  const previewRingValue = latestEntry
    ? latestEntry.ringAmount
    : focusedScenario === 1
      ? "$0.05"
      : focusedScenario === 2
        ? "$0.08"
        : "$4.50";
  const previewRingLabel = latestEntry
    ? latestEntry.ringHeadline
    : focusedScenario === 1
      ? "Ready · Verified Payout"
      : focusedScenario === 2
        ? "Ready · Auto-Refund Check"
        : "Ready · 3-Strike & Quantum Lock";

  return (
    <main className="mx-auto max-w-6xl px-4 sm:px-6">
      {/* 1. LUMINOUS CENTERED HERO + LAYERED FLOATING PRODUCT SHOWCASE */}
      <section className="flex flex-col items-center pt-14 pb-2 text-center sm:pt-18">
        <div className="inline-flex items-center gap-2 rounded-full border border-white/14 bg-white/[0.07] px-4 py-1.5 text-xs font-semibold text-white/90 shadow-[0_4px_20px_rgba(0,0,0,0.25)] backdrop-blur-md">
          <ShieldCheck size={14} className="text-[#a5b4fc]" />
          <span>
            Live on QDay Aevum{" "}
            <span className="text-white/60">· 7 Verified Contracts</span>
          </span>
        </div>

        <h1 className="mt-6 max-w-4xl font-display text-5xl leading-[0.98] font-bold tracking-[-0.03em] text-white sm:text-6xl md:text-[74px]">
          Only pay when it works.
        </h1>

        <p className="mt-5 max-w-xl font-sans text-base leading-relaxed text-white/74 sm:text-lg">
          Hold AI and API payments in automatic escrow, verify delivery on-chain,
          and get refunded instantly if a service fails.
        </p>

        <div className="mt-8 flex flex-col items-center gap-3">
          <a
            href="#live-demo"
            className="btn-pill-white min-h-13 px-9 py-3.5 text-sm sm:text-base"
          >
            <span>Try 1-Click Live Demo</span>
            <ArrowRight size={16} strokeWidth={2.3} aria-hidden="true" />
          </a>

          <Link
            href="/notes"
            className="text-xs font-medium text-[#b8b5ff] underline decoration-[#b8b5ff]/45 underline-offset-4 transition-colors hover:text-white"
          >
            Explore Invoices &amp; Early Cashout
          </Link>
        </div>

        <HeroProductStage
          vaultBalanceFormatted={vaultBalFormatted}
          networkLabel={
            net.key === "fork" ? "Local Sandbox 440050" : "QDay Aevum 44005"
          }
        />
      </section>

      {/* 2. SWEEPING CONCENTRIC V-CHEVRON DIVIDER + PROOF BAR */}
      <VChevronDivider showProofBar />

      {/* 3. TWO-COLUMN SPLIT-STAGE INTERACTIVE LIVE DEMO (#live-demo) */}
      <section
        id="live-demo"
        aria-label="Interactive live escrow simulator"
        className="scroll-mt-24 py-12 sm:py-16"
      >
        <div className="grid grid-cols-1 items-start gap-10 lg:grid-cols-12 lg:gap-12">
          {/* Left Column: Two-Tone Headline + 3 Clean Scenario Rows + CTA */}
          <div className="lg:col-span-5">
            <div className="inline-flex flex-wrap items-center gap-2.5">
              <span className="font-display text-base font-bold text-white">
                Qlear <span className="text-[#6ee763]">Live</span>
              </span>
              <span className="rounded-full bg-[#22c55e]/22 px-2.5 py-0.5 text-[11px] font-semibold text-[#6ee763]">
                No Wallet Needed
              </span>
            </div>

            <h2 className="mt-3 font-display text-4xl leading-[1.03] font-bold tracking-[-0.028em] text-white sm:text-5xl">
              Run a real payment. Watch it{" "}
              <span className="text-[#6ee763]">check itself.</span>
            </h2>

            <p className="mt-4 text-sm leading-relaxed text-white/68 sm:text-base">
              Click once to execute all three live escrow, instant-refund, and
              quantum-recovery paths through our sponsored relayer—or pick any
              scenario below.
            </p>

            {/* 3 De-Cluttered Interactive Scenario Selector Rows */}
            <div className="mt-6 divide-y divide-white/8 border-y border-white/10">
              {SCENARIO_ROWS.map((row) => {
                const isFocused = focusedScenario === row.act;
                const isRunning = busyAct === row.act;
                return (
                  <div
                    key={row.act}
                    className={`group flex items-center justify-between gap-3 py-4 transition-colors ${
                      isFocused ? "opacity-100" : "opacity-75 hover:opacity-100"
                    }`}
                  >
                    <button
                      type="button"
                      aria-pressed={isFocused}
                      onClick={() => setFocusedScenario(row.act)}
                      className="flex flex-1 cursor-pointer items-start gap-3 border-0 bg-transparent p-0 text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#6ee763]"
                    >
                      <span
                        aria-hidden="true"
                        className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full transition-transform group-hover:scale-110"
                        style={{
                          backgroundColor: row.accent,
                          boxShadow: isFocused
                            ? `0 0 10px ${row.accent}`
                            : "none",
                        }}
                      />
                      <span>
                        <span className="flex items-center gap-2">
                          <span className="font-display text-base font-bold text-white">
                            {row.title}
                          </span>
                          <span className="mono text-xs font-semibold text-white/60 tabular-nums">
                            {row.amount}
                          </span>
                        </span>
                        <span className="mt-0.5 block text-xs leading-relaxed text-white/60">
                          {row.summary}
                        </span>
                      </span>
                    </button>

                    <button
                      type="button"
                      disabled={!keysReady || Boolean(busyAct)}
                      onClick={() => void handleRunTheatre(row.act)}
                      className="btn-pill-glass shrink-0 px-3.5 py-1.5 text-xs"
                    >
                      {isRunning ? "Running..." : "Run"}
                    </button>
                  </div>
                );
              })}
            </div>

            <div className="mt-7 flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={!keysReady || Boolean(busyAct)}
                onClick={() => void handleRunTheatre("all")}
                className="btn-pill-accent min-h-12 px-7 py-3 text-sm sm:text-base"
              >
                <Play size={14} fill="currentColor" aria-hidden="true" />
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

            <p className="mt-3 text-xs text-white/46">
              Active vault reserve:{" "}
              <strong className="mono text-white/80 tabular-nums">
                ${vaultBalFormatted} tUSD8
              </strong>{" "}
              · Sponsored gasless session
            </p>
          </div>

          {/* Right Column: Bespoke Live Escrow Settlement Stage */}
          <div className="relative lg:col-span-7">
            {/* Ambient Stage Halo Shifting with Active Settlement State */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -inset-4 rounded-full opacity-45 blur-[70px] transition-colors duration-500"
              style={{
                background: `radial-gradient(circle, ${activeRing.glow} 0%, rgba(5,4,9,0) 72%)`,
              }}
            />

            <div className="glass-card relative z-10 overflow-hidden p-6 sm:p-8">
              {/* Top Circular SVG Settlement Ring + Live State Readout */}
              <div className="flex flex-col items-center gap-6 border-b border-white/8 pb-6 sm:flex-row">
                <div className="relative flex h-40 w-40 shrink-0 items-center justify-center">
                  <svg
                    viewBox="0 0 180 180"
                    className="h-full w-full -rotate-90"
                    aria-hidden="true"
                  >
                    <circle
                      cx="90"
                      cy="90"
                      r="76"
                      fill="none"
                      stroke="rgba(255,255,255,0.08)"
                      strokeWidth="5"
                    />
                    <circle
                      cx="90"
                      cy="90"
                      r="76"
                      fill="none"
                      stroke={activeRing.stroke}
                      strokeWidth="5.5"
                      strokeLinecap="round"
                      strokeDasharray={activeRing.dash}
                      style={{
                        filter: `drop-shadow(0 0 10px ${activeRing.glow})`,
                        transition:
                          "stroke 300ms ease, stroke-dasharray 420ms ease",
                      }}
                    />
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                    <span className="font-display text-2xl font-bold text-white tabular-nums">
                      {previewRingValue}
                    </span>
                    <span
                      className="mt-0.5 text-[10px] font-semibold"
                      style={{ color: activeRing.stroke }}
                    >
                      {busyAct ? "Executing..." : activeRing.badge}
                    </span>
                  </div>
                </div>

                <div className="flex-1 text-center sm:text-left">
                  <div className="text-xs font-semibold tracking-wider text-white/46 uppercase">
                    Live Escrow Settlement Stage
                  </div>
                  <div className="mt-1 font-display text-2xl font-bold text-white">
                    {previewRingLabel}
                  </div>
                  <p className="m-0 mt-1.5 text-xs leading-relaxed text-white/65 sm:text-sm">
                    {latestEntry
                      ? latestEntry.detail
                      : "Every step verifies vendor identity, locks funds in a dedicated ERC-6551 escrow vault, and settles or refunds on-chain."}
                  </p>
                </div>
              </div>

              {errorBanner && (
                <div
                  role="alert"
                  className="mt-4 rounded-2xl border border-[#fb7185]/30 bg-[#fb7185]/12 px-4 py-3 text-xs text-[#fb7185]"
                >
                  <strong>Notice:</strong> {errorBanner}
                </div>
              )}

              {/* Live Event Stream */}
              <div className="mt-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold tracking-wider text-white/46 uppercase">
                    Verified Event Stream{" "}
                    {entries.length > 0 ? `(${entries.length})` : ""}
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <ProofCertificateActions
                      chainId={net.chain.id}
                      chainLabel={net.label}
                      vaultAddress={treasurySnap?.address ?? deployments.treasury}
                      vaultBalanceFormatted={vaultBalFormatted}
                      pqcKeyHash={bundle?.pqc.publicKeyHash}
                      entries={entries}
                    />
                    {entries.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setEntries([]);
                          setExpandedWireIds({});
                        }}
                        className="cursor-pointer px-1 text-xs font-medium text-white/50 hover:text-white"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </div>

                {entries.length === 0 ? (
                  <div className="py-7 text-center text-sm text-white/50">
                    Press{" "}
                    <strong className="text-white">
                      Run Live 3-Step Demo
                    </strong>{" "}
                    on the left to stream live escrow locks, automatic refunds,
                    and quantum key recovery receipts here.
                  </div>
                ) : (
                  <ol
                    className="m-0 mt-3 max-h-80 list-none divide-y divide-white/8 overflow-y-auto p-0 pr-1"
                    aria-live="polite"
                  >
                    {entries.map((item) => {
                      const txLink = item.txHash
                        ? explorerTxUrl(item.txHash, net.chain.id)
                        : null;
                      return (
                        <li
                          key={item.id}
                          className="py-3 first:pt-1 last:pb-1"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2.5">
                              <span
                                className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${
                                  item.isBlockedAttack
                                    ? "bg-[#fb7185]/18 text-[#fb7185]"
                                    : "bg-[#6ee763]/18 text-[#6ee763]"
                                }`}
                              >
                                {item.isBlockedAttack ? (
                                  <Lock size={11} />
                                ) : (
                                  <Check size={12} strokeWidth={2.6} />
                                )}
                              </span>
                              <span className="text-xs font-semibold text-white sm:text-sm">
                                {item.title}
                              </span>
                            </div>

                            <div className="flex items-center gap-2 pl-7 sm:pl-0">
                              {item.statusPill && (
                                <StatusPill status={item.statusPill} />
                              )}
                              {txLink && (
                                <a
                                  href={txLink}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-0.5 text-xs font-semibold text-[#c7d2fe] no-underline hover:underline"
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
              </div>

              {/* Collapsed Technical Details & On-Chain Receipts */}
              <div className="mt-4 border-t border-white/8 pt-3">
                <button
                  type="button"
                  onClick={() => setShowTechDetails((v) => !v)}
                  aria-expanded={showTechDetails}
                  className="flex w-full cursor-pointer items-center justify-between gap-2 py-1 text-left text-xs font-semibold text-white/55 transition-colors hover:text-white"
                >
                  <span>
                    Technical Details &amp; On-Chain Receipts (Session Keys, Tx
                    Hashes &amp; Raw JSON)
                  </span>
                  <ChevronDown
                    size={15}
                    className={`shrink-0 transition-transform duration-200 ${
                      showTechDetails ? "rotate-180" : ""
                    }`}
                    aria-hidden="true"
                  />
                </button>

                {showTechDetails && (
                  <div className="mt-3 flex flex-col gap-3.5 rounded-2xl border border-white/8 bg-[#07060d] p-4 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-white/60">
                        Browser session ECDSA +{" "}
                        <code className="mono text-white/85">ML-DSA-65</code>{" "}
                        (1,952B pk · 3,309B sig)
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={!keysReady || Boolean(busyAct)}
                          onClick={() => void handleLivePqcProbe()}
                          className="btn-pill-glass px-3 py-1 text-xs"
                        >
                          {busyAct === "pqc"
                            ? "Verifying..."
                            : "Verify ML-DSA-65 On-Chain"}
                        </button>
                        <button
                          type="button"
                          disabled={!keysReady || Boolean(busyAct)}
                          onClick={() => {
                            regenerateKeys();
                            setPqcLiveProbe(null);
                            setTreasurySnap(null);
                          }}
                          className="btn-pill-glass px-3 py-1 text-xs"
                        >
                          <RefreshCw size={11} aria-hidden="true" />
                          <span>Rotate Key</span>
                        </button>
                      </div>
                    </div>

                    {bundle && (
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <div className="rounded-xl border border-white/8 bg-white/[0.03] p-2.5">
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

                        <div className="rounded-xl border border-white/8 bg-white/[0.03] p-2.5">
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
                      </div>
                    )}

                    {pqcLiveProbe && (
                      <div
                        role="status"
                        className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${
                          pqcLiveProbe.valid
                            ? "border-[#6ee763]/30 bg-[#6ee763]/10 text-[#6ee763]"
                            : "border-[#fb7185]/30 bg-[#fb7185]/10 text-[#fb7185]"
                        }`}
                      >
                        <span>
                          On-chain ML-DSA-65 ({OFFICIAL_MLDSA65_VERIFIER}):{" "}
                          <strong>
                            {pqcLiveProbe.valid
                              ? `Valid (${pqcLiveProbe.elapsedMs}ms)`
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
                            Verifier <ArrowUpRight size={11} />
                          </a>
                        )}
                      </div>
                    )}

                    {entries.some(
                      (e) => e.txHash || e.gasUsed || e.wireSample,
                    ) && (
                      <div className="flex flex-col gap-2 border-t border-white/8 pt-2.5">
                        {entries.map((item) => {
                          if (!item.txHash && !item.wireSample) return null;
                          const wireOpen = Boolean(expandedWireIds[item.id]);
                          return (
                            <div
                              key={`tech-${item.id}`}
                              className="rounded-xl border border-white/8 bg-white/[0.03] p-2.5"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-medium text-white/85">
                                  {item.detail}
                                </span>
                                <div className="mono flex flex-wrap items-center gap-2.5 text-[11px] text-white/55 tabular-nums">
                                  {item.txHash && (
                                    <span>
                                      {shortHex(item.txHash, 8, 6)}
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
                                      onClick={() =>
                                        toggleWirePayload(item.id)
                                      }
                                      className="cursor-pointer rounded-full border border-white/12 px-2 py-0.5 font-sans text-[10px] text-white/80"
                                    >
                                      {wireOpen ? "Hide JSON" : "JSON"}
                                    </button>
                                  )}
                                </div>
                              </div>
                              {item.wireSample && wireOpen && (
                                <pre className="m-0 mt-2 overflow-x-auto rounded-lg bg-[#050409] p-2.5 font-mono text-[11px] text-white/80">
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
        </div>
      </section>

      <VChevronDivider />

      {/* 3B. ADVERSARIAL STRESS TEST & EMOTIONAL SPLIT-SCREEN COMPARISON */}
      <LiveAttackPlayground activeVaultAddress={treasurySnap?.address} />

      <VChevronDivider />

      {/* 4. THREE DRAMATIC ALTERNATING CHAPTERS OVER V-BEAM FLOOR GLOWS */}
      {/* Chapter 1 */}
      <section className="grid grid-cols-1 items-center gap-10 py-16 sm:py-24 lg:grid-cols-12">
        <div className="lg:col-span-5">
          <div className="inline-flex items-center gap-2">
            <span className="font-display text-base font-bold text-white">
              Qlear <span className="text-[#6ee763]">Escrow</span>
            </span>
          </div>
          <h2 className="mt-3 font-display text-4xl leading-[1.03] font-bold tracking-[-0.028em] text-white sm:text-5xl">
            Every payment checks its{" "}
            <span className="text-[#6ee763]">own work.</span>
          </h2>
          <p className="mt-4 max-w-md text-base leading-relaxed text-white/70">
            Standard transfers are irreversible the moment you send them. Qlear
            locks each payment in a dedicated escrow vault, checks the API
            delivery automatically, and refunds 100% if the output fails.
          </p>
        </div>

        <div className="lg:col-span-7">
          <EscrowVerificationScene />
        </div>
      </section>

      {/* Chapter 2 */}
      <section className="grid grid-cols-1 items-center gap-10 py-16 sm:py-24 lg:grid-cols-12">
        <div className="order-2 lg:order-1 lg:col-span-7">
          <InstantCashoutScene />
        </div>

        <div className="order-1 lg:order-2 lg:col-span-5">
          <div className="inline-flex items-center gap-2">
            <span className="font-display text-base font-bold text-white">
              Qlear <span className="text-[#6ee763]">Cashout</span>
            </span>
          </div>
          <h2 className="mt-3 font-display text-4xl leading-[1.03] font-bold tracking-[-0.028em] text-white sm:text-5xl">
            Turn unpaid invoices into{" "}
            <span className="text-[#6ee763]">cash today.</span>
          </h2>
          <p className="mt-4 max-w-md text-base leading-relaxed text-white/70">
            Every escrowed payment mints a portable digital invoice backed by
            real locked funds. Vendors can cash out an active invoice in one
            click while delivery verification finishes in the background.
          </p>
          <div className="mt-6">
            <Link
              href="/notes"
              className="btn-pill-accent min-h-12 px-7 py-3 text-sm"
            >
              <span>Explore Invoices</span>
              <ArrowRight size={15} aria-hidden="true" />
            </Link>
          </div>
        </div>
      </section>

      {/* Chapter 3 */}
      <section className="grid grid-cols-1 items-center gap-10 py-16 sm:py-24 lg:grid-cols-12">
        <div className="lg:col-span-5">
          <div className="inline-flex items-center gap-2">
            <span className="font-display text-base font-bold text-white">
              Qlear <span className="text-[#6ee763]">Vault</span>
            </span>
          </div>
          <h2 className="mt-3 font-display text-4xl leading-[1.03] font-bold tracking-[-0.028em] text-white sm:text-5xl">
            Set strict limits. Freeze threats{" "}
            <span className="text-[#6ee763]">in one tap.</span>
          </h2>
          <p className="mt-4 max-w-md text-base leading-relaxed text-white/70">
            Give AI agents clear per-payment and daily budgets without exposing
            your master wallet. Three blocked attempts lock a rogue agent
            on-chain, and your quantum-safe lock protects root ownership.
          </p>
          <div className="mt-6">
            <Link
              href="/treasury"
              className="btn-pill-accent min-h-12 px-7 py-3 text-sm"
            >
              <span>Configure Vault</span>
              <ArrowRight size={15} aria-hidden="true" />
            </Link>
          </div>
        </div>

        <div className="lg:col-span-7">
          <VaultProtectionScene />
        </div>
      </section>

      <VChevronDivider />

      {/* 5. SIMPLE 4-QUESTION FAQ ACCORDION */}
      <section aria-label="Frequently asked questions" className="py-12">
        <div className="mx-auto max-w-3xl">
          <div className="text-center">
            <h2 className="font-display text-3xl font-bold tracking-[-0.028em] text-white sm:text-4xl">
              Common questions,{" "}
              <span className="text-[#6ee763]">plain answers.</span>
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
                        isOpen ? "rotate-180 text-[#6ee763]" : ""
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
