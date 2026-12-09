"use client";

import {
  ML_DSA_65_PUBLIC_KEY_BYTES,
  ML_DSA_65_SIGNATURE_BYTES,
  signMLDSA65Hex,
  verifyMLDSA65,
} from "@qlear/sdk/pqc";
import { ArrowUpRight, ChevronDown, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { isHex, stringToHex, type Address } from "viem";
import { GuidedNextStepBar } from "@/components/GuidedNextStepBar";
import { StatusPill, type SemanticStatus } from "@/components/StatusPill";
import { VChevronDivider } from "@/components/VChevronDivider";
import { CopyButton } from "@/components/ui/copy-button";
import { SegmentedToggleButton } from "@/components/ui/segmented-toggle-button";
import { TerminalLogCard } from "@/components/ui/terminal-log-card";
import {
  AEVUM_BUNDLER_URL,
  AEVUM_CHAIN_ID,
  ENTRYPOINT_V07,
  KERNEL_FACTORY_V31,
  OFFICIAL_ERC8004_IDENTITY,
  OFFICIAL_MLDSA65_VERIFIER,
  TUSD8_ADDRESS,
  aevumRpcUrl,
  explorerAddressUrl,
  explorerTxUrl,
  shortHex,
} from "@/lib/chains";
import { tusd8Abi } from "@/lib/contracts";
import { useNetwork } from "@/lib/network";
import { createBrowserPublicClient } from "@/lib/qlearSigning";
import { useSessionKeys } from "@/lib/sessionKeys";

interface ContractAuditRow {
  label: string;
  address: Address | undefined;
  deployed: boolean | null;
  detail: string;
}

export default function DevelopersAndProofPage() {
  const { net, deployments, telemetry } = useNetwork();
  const { bundle, verifyLiveEvmMldsa65 } = useSessionKeys();

  const [messageText, setMessageText] = useState(
    "QLEAR_QUANTUM_SEAL::CHAIN=44005::ACTION=ROTATE_OWNER::NONCE=1",
  );
  const [pubKeyHex, setPubKeyHex] = useState<string>("");
  const [sigHex, setSigHex] = useState<string>("");
  const [cleanSigHex, setCleanSigHex] = useState<string>("");
  const [cleanPubKeyHex, setCleanPubKeyHex] = useState<string>("");
  const [cleanMessageText, setCleanMessageText] = useState<string>("");
  const [showRawHexDrawer, setShowRawHexDrawer] = useState(false);
  const [evmVerifyState, setEvmVerifyState] = useState<{
    busy: boolean;
    valid: boolean | null;
    rawWord: string | null;
    elapsedMs: number | null;
    error?: string;
  }>({ busy: false, valid: null, rawWord: null, elapsedMs: null });

  const [activeTabIdx, setActiveTabIdx] = useState(0);
  const [auditRows, setAuditRows] = useState<ContractAuditRow[]>([]);
  const [auditing, setAuditing] = useState(false);

  const [txQuery, setTxQuery] = useState("");
  const [txResult, setTxResult] = useState<{
    busy: boolean;
    found: boolean;
    status?: string;
    blockNumber?: bigint;
    gasUsed?: bigint;
    to?: string | null;
    logCount?: number;
    batchNumber?: number | null;
    finality?: SemanticStatus;
    error?: string;
  } | null>(null);

  const [originSample, setOriginSample] = useState("http://localhost:3000");

  const networkDisplayLabel =
    net.key === "fork"
      ? `Local Sandbox ${net.chain.id}`
      : `Chain ${net.chain.id}`;

  const referenceTabs = useMemo(
    () =>
      [
        `Verified Contracts (${networkDisplayLabel})`,
        "SDK & MCP Quickstart",
        "Receipt & Finality Lookup",
      ] as const,
    [networkDisplayLabel],
  );

  useEffect(() => {
    setOriginSample(window.location.origin);
  }, []);

  useEffect(() => {
    if (!bundle || pubKeyHex) return;
    const msgHex = stringToHex(messageText);
    const sig = signMLDSA65Hex(msgHex, bundle.pqc.secretKey, {
      deterministic: true,
    });
    setPubKeyHex(bundle.pqc.publicKeyHex);
    setCleanPubKeyHex(bundle.pqc.publicKeyHex);
    setSigHex(sig);
    setCleanSigHex(sig);
    setCleanMessageText(messageText);
  }, [bundle, messageText, pubKeyHex]);

  const localVerification = useMemo(() => {
    if (!pubKeyHex || !sigHex) {
      return {
        valid: false,
        pkBytes: 0,
        sigBytes: 0,
        reason: "Generating 1,952-byte ML-DSA-65 keypair in browser...",
      };
    }
    if (!isHex(pubKeyHex) || !isHex(sigHex)) {
      return {
        valid: false,
        pkBytes: 0,
        sigBytes: 0,
        reason: "Invalid hexadecimal string (must start with 0x).",
      };
    }
    const pkBytes = (pubKeyHex.length - 2) / 2;
    const sigBytes = (sigHex.length - 2) / 2;
    const msgHex = stringToHex(messageText);
    const ok = verifyMLDSA65(pubKeyHex, msgHex, sigHex);

    let reason = "Authentic NIST FIPS 204 ML-DSA-65 signature verified.";
    if (!ok) {
      if (pkBytes !== ML_DSA_65_PUBLIC_KEY_BYTES) {
        reason = `Public key length is ${pkBytes}B (expected ${ML_DSA_65_PUBLIC_KEY_BYTES}B).`;
      } else if (sigBytes !== ML_DSA_65_SIGNATURE_BYTES) {
        reason = `Signature length is ${sigBytes}B (expected ${ML_DSA_65_SIGNATURE_BYTES}B).`;
      } else if (messageText !== cleanMessageText) {
        reason = "Message modified after signing — signature rejected.";
      } else if (pubKeyHex !== cleanPubKeyHex) {
        reason = "Public key modified — signature rejected.";
      } else {
        reason = "1 byte tampered — forged signature rejected immediately.";
      }
    }

    return { valid: ok, pkBytes, sigBytes, reason };
  }, [cleanMessageText, cleanPubKeyHex, messageText, pubKeyHex, sigHex]);

  function handleSignFresh() {
    if (!bundle) return;
    const msgHex = stringToHex(messageText);
    const sig = signMLDSA65Hex(msgHex, bundle.pqc.secretKey, {
      deterministic: true,
    });
    setPubKeyHex(bundle.pqc.publicKeyHex);
    setCleanPubKeyHex(bundle.pqc.publicKeyHex);
    setSigHex(sig);
    setCleanSigHex(sig);
    setCleanMessageText(messageText);
    setEvmVerifyState({
      busy: false,
      valid: null,
      rawWord: null,
      elapsedMs: null,
    });
  }

  function flipHexByteAtOffset(hexStr: string, charOffset = 18): string {
    if (!hexStr.startsWith("0x") || hexStr.length <= charOffset + 2)
      return hexStr;
    const currentChar = hexStr[charOffset].toLowerCase();
    const flipped = currentChar === "a" ? "b" : "a";
    return `${hexStr.slice(0, charOffset)}${flipped}${hexStr.slice(charOffset + 1)}`;
  }

  async function runEvmCheckWithTuple(pk: string, msg: string, sig: string) {
    if (!isHex(pk) || !isHex(sig)) {
      setEvmVerifyState({
        busy: false,
        valid: false,
        rawWord: null,
        elapsedMs: 0,
        error: "Inputs are not valid 0x hex.",
      });
      return;
    }
    setEvmVerifyState({
      busy: true,
      valid: null,
      rawWord: null,
      elapsedMs: null,
    });
    const res = await verifyLiveEvmMldsa65(
      net.rpcUrl,
      pk,
      stringToHex(msg),
      sig,
    );
    setEvmVerifyState({
      busy: false,
      valid: res.valid,
      rawWord: res.rawWord,
      elapsedMs: res.elapsedMs,
      error: res.error,
    });
  }

  function handleTamperSignatureAndVerify() {
    const forged = flipHexByteAtOffset(sigHex, 24);
    setSigHex(forged);
    void runEvmCheckWithTuple(pubKeyHex, messageText, forged);
  }

  function handleTamperMessage() {
    const nextMsg = messageText.includes("ATTACKER")
      ? messageText.replace("ATTACKER", "DRAIN")
      : `${messageText}::TO=0xATTACKER`;
    setMessageText(nextMsg);
    setEvmVerifyState({
      busy: false,
      valid: null,
      rawWord: null,
      elapsedMs: null,
    });
  }

  function handleTamperPubKey() {
    setPubKeyHex((prev) => flipHexByteAtOffset(prev, 24));
    setEvmVerifyState({
      busy: false,
      valid: null,
      rawWord: null,
      elapsedMs: null,
    });
  }

  function handleRestoreValid() {
    if (!cleanSigHex || !cleanPubKeyHex) return;
    setMessageText(cleanMessageText);
    setPubKeyHex(cleanPubKeyHex);
    setSigHex(cleanSigHex);
    void runEvmCheckWithTuple(cleanPubKeyHex, cleanMessageText, cleanSigHex);
  }

  async function handleVerifyOnLiveEvm() {
    await runEvmCheckWithTuple(pubKeyHex, messageText, sigHex);
  }

  const fetchAuditRows = useCallback(async (): Promise<ContractAuditRow[]> => {
    const client = createBrowserPublicClient(net.chain.id);
    const targets: {
      label: string;
      address: Address | undefined;
      role: string;
    }[] = [
      {
        label: "Official tUSD8 (EIP-3009)",
        address: deployments.tusd8 ?? TUSD8_ADDRESS,
        role: "6-decimal settlement token",
      },
      {
        label: "eth-act/ml-dsa-fv v3 Verifier",
        address: OFFICIAL_MLDSA65_VERIFIER,
        role: "FIPS 204 ML-DSA-65 on-chain verifier",
      },
      {
        label: "Official Aevum ERC-8004 Identity",
        address: OFFICIAL_ERC8004_IDENTITY,
        role: "Identity registry bridge",
      },
      {
        label: "ERC-4337 EntryPoint v0.7",
        address: ENTRYPOINT_V07,
        role: `Bundler: ${AEVUM_BUNDLER_URL}`,
      },
      {
        label: "ZeroDev KernelFactory v3.1",
        address: KERNEL_FACTORY_V31,
        role: "Smart account factory",
      },
      {
        label: "QlearSLANote (Escrow Invoices)",
        address: deployments.slaNote,
        role: "ERC-721 + ERC-6551 self-custodying invoices",
      },
      {
        label: "QlearERC8004Registry (Delivery Verifier)",
        address: deployments.erc8004Registry,
        role: "Payee confirmation & automatic refund oracle",
      },
      {
        label: "QlearHybridTreasury (Smart Vault)",
        address:
          bundle?.sessionTreasuryByChain[String(net.chain.id)] ??
          deployments.treasury,
        role: "3-strike spend limits + ML-DSA-65 recovery lock",
      },
    ];

    return Promise.all(
      targets.map(async (item): Promise<ContractAuditRow> => {
        if (!item.address) {
          return {
            label: item.label,
            address: undefined,
            deployed: false,
            detail: `${item.role} (not configured on ${net.shortLabel})`,
          };
        }
        try {
          const code = await client.getCode({ address: item.address });
          const hasCode = Boolean(code && code !== "0x");
          let extra = item.role;
          if (
            hasCode &&
            item.address.toLowerCase() ===
              (deployments.tusd8 ?? TUSD8_ADDRESS).toLowerCase()
          ) {
            const dec = await client.readContract({
              address: item.address,
              abi: tusd8Abi,
              functionName: "decimals",
            });
            extra = `Verified decimals() == ${dec} · ${((code!.length - 2) / 2).toLocaleString("en-US")} bytes`;
          } else if (hasCode) {
            extra = `${item.role} · ${((code!.length - 2) / 2).toLocaleString("en-US")} bytes`;
          } else {
            extra = `No bytecode at address on ${net.shortLabel}`;
          }
          return {
            label: item.label,
            address: item.address,
            deployed: hasCode,
            detail: extra,
          };
        } catch {
          return {
            label: item.label,
            address: item.address,
            deployed: null,
            detail: `RPC unreachable on ${net.shortLabel}`,
          };
        }
      }),
    );
  }, [
    bundle?.sessionTreasuryByChain,
    deployments,
    net.chain.id,
    net.shortLabel,
  ]);

  const runLiveContractAudit = useCallback(async () => {
    setAuditing(true);
    const rows = await fetchAuditRows();
    setAuditRows(rows);
    setAuditing(false);
  }, [fetchAuditRows]);

  useEffect(() => {
    let cancelled = false;
    setAuditing(true);
    void fetchAuditRows().then((rows) => {
      if (!cancelled) {
        setAuditRows(rows);
        setAuditing(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [fetchAuditRows]);

  async function handleInspectReceipt() {
    const trimmed = txQuery.trim();
    if (!isHex(trimmed) || trimmed.length !== 66) {
      setTxResult({
        busy: false,
        found: false,
        error: "Enter a 66-character (0x + 64 hex) transaction hash.",
      });
      return;
    }
    setTxResult({ busy: true, found: false });
    try {
      const client = createBrowserPublicClient(net.chain.id);
      const receipt = await client.getTransactionReceipt({ hash: trimmed });

      let batchNum: number | null = null;
      let finality: SemanticStatus = "Sequenced";
      if (net.chain.id === AEVUM_CHAIN_ID) {
        const blockHex = `0x${receipt.blockNumber.toString(16)}`;
        const res = await fetch(aevumRpcUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            method: "zkevm_batchNumberByBlockNumber",
            params: [blockHex],
          }),
        }).catch(() => null);
        const json = res ? ((await res.json()) as { result?: string }) : null;
        if (json?.result) {
          batchNum = Number(BigInt(json.result));
          if (
            telemetry.verifiedBatch !== null &&
            batchNum <= telemetry.verifiedBatch
          ) {
            finality = "Abelian ZK-Verified";
          } else if (
            telemetry.virtualBatch !== null &&
            batchNum <= telemetry.virtualBatch
          ) {
            finality = "Virtual Batch";
          }
        }
      }

      setTxResult({
        busy: false,
        found: true,
        status: receipt.status,
        blockNumber: receipt.blockNumber,
        gasUsed: receipt.gasUsed,
        to: receipt.to,
        logCount: receipt.logs.length,
        batchNumber: batchNum,
        finality,
      });
    } catch (err) {
      setTxResult({
        busy: false,
        found: false,
        error: `Receipt not found on ${net.shortLabel}: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  }

  const curlSnippet = `# 1. Request HTTP 402 escrow quote (returns price, vendor handle, and schemaHash)
curl -i "${originSample}/api/x402/market-intel?chainId=${net.chain.id}"

# 2. Retry with funded Escrow Invoice ID (verified on-chain before delivery)
curl -i "${originSample}/api/x402/market-intel?chainId=${net.chain.id}" \\
  -H "X-Payment-Note: 1" \\
  -H "X-Payment-Chain: ${net.chain.id}"

# 3. Test broken delivery (auto-refund) & prompt-injection quarantine endpoints
curl -s "${originSample}/api/x402/faulty-inference?chainId=${net.chain.id}" | jq .
curl -s "${originSample}/api/x402/poisoned-feed?chainId=${net.chain.id}" | jq .`;

  const sellerSdkSnippet = `import {
  buildX402SlaHeaders,
  buildX402SlaQuote,
  quoteReceivableFactorTerms,
  verifyX402SlaNoteOnChain,
} from "@qlear/sdk";

// 1. Return HTTP 402 SLA quote + X-Payment-* headers (Next.js / Hono / Express / Workers)
const quoteBody = buildX402SlaQuote({
  amount: "0.05",
  payeeHandle: "alpha-data.qday",
  vendorWallet: "0x05FEBF08ed08B393390dbd827Ba902b0602d35c9",
  requiredKeys: ["venue", "pair", "midPriceUsd"],
});
const headers = buildX402SlaHeaders(quoteBody);

// 2. Gate delivery on Funded ERC-6551 escrow + ERC-8004 payee match
const check = await verifyX402SlaNoteOnChain({
  headers: req.headers,
  expectedPayeeHandle: "alpha-data.qday",
  minAmountRaw: 50_000n,
});

// 3. Quote actuarial receivable factoring terms from live ERC-8004 reputation
const factorTerms = await quoteReceivableFactorTerms({ noteId: 4n });`;

  const mcpToolsList = [
    "qlear_verify_payee",
    "qlear_get_mandate_status",
    "qlear_pay_x402_sla",
    "qlear_inspect_sla_note",
    "qlear_resolve_or_chargeback",
    "qlear_check_finality",
    "qlear_quote_factor_note",
  ] as const;

  const mcpSnippet = JSON.stringify(
    {
      mcpServers: {
        qlear: {
          command: "node",
          args: ["./packages/qlear-mcp/dist/cli.js"],
          env: {
            QLEAR_RPC_URL: net.rpcUrl,
            QLEAR_CHAIN_ID: String(net.chain.id),
            QLEAR_TREASURY_ADDRESS:
              deployments.treasury ??
              "0x0000000000000000000000000000000000000000",
            QLEAR_SLA_NOTE_ADDRESS:
              deployments.slaNote ??
              "0x0000000000000000000000000000000000000000",
            QLEAR_REGISTRY_8004_ADDRESS:
              deployments.erc8004Registry ??
              "0x0000000000000000000000000000000000000000",
            QLEAR_AGENT_ADDRESS: "0xAe0aFC0A7c97249656E2d724603985B8816900FF",
          },
        },
      },
    },
    null,
    2,
  );

  const deployedCount = auditRows.filter((r) => r.deployed).length;

  return (
    <main className="mx-auto flex max-w-6xl flex-col gap-6 px-4 pt-10 pb-8 sm:px-6">
      {/* Luminous Two-Tone Page Header */}
      <section className="max-w-2xl">
        <div className="inline-flex items-center gap-2.5">
          <span className="font-display text-base font-bold text-white">
            Qlear <span className="text-[#6ee763]">Proof</span>
          </span>
          <span className="rounded-full bg-[#22c55e]/20 px-2.5 py-0.5 text-[11px] font-semibold text-[#6ee763]">
            HTTP x402 &amp; MCP
          </span>
        </div>
        <h1 className="mt-3 font-display text-4xl leading-[1.02] font-bold tracking-[-0.03em] text-white sm:text-5xl">
          Developers &amp;{" "}
          <span className="text-[#6ee763]">on-chain proof.</span>
        </h1>
        <p className="mt-3 text-base leading-relaxed text-white/72">
          Verify quantum-safe signatures directly against {networkDisplayLabel},
          audit every deployed Qlear contract from your browser, and drop
          automatic escrow into any HTTP API or AI agent.
        </p>
      </section>

      {/* Section 1: Interactive Test Quantum Signature Tampering with Live Lattice Ring */}
      <section className="glass-card relative flex flex-col gap-6 overflow-hidden p-6 sm:p-8">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-12 right-10 h-48 w-64 rounded-full opacity-55 blur-[64px]"
          style={{
            background: localVerification.valid
              ? "radial-gradient(circle, rgba(110,231,99,0.46) 0%, rgba(133,128,255,0.22) 55%, rgba(5,4,9,0) 80%)"
              : "radial-gradient(circle, rgba(251,113,133,0.48) 0%, rgba(5,4,9,0) 78%)",
          }}
        />
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-5 border-b border-white/8 pb-5">
          <div className="flex items-center gap-5">
            <div className="relative flex h-24 w-24 shrink-0 items-center justify-center">
              <svg
                viewBox="0 0 110 110"
                className="h-full w-full -rotate-90"
                aria-hidden="true"
              >
                <circle
                  cx="55"
                  cy="55"
                  r="44"
                  fill="none"
                  stroke="rgba(255,255,255,0.08)"
                  strokeWidth="4"
                />
                <circle
                  cx="55"
                  cy="55"
                  r="44"
                  fill="none"
                  stroke={localVerification.valid ? "#6ee763" : "#fb7185"}
                  strokeWidth="4.5"
                  strokeLinecap="round"
                  strokeDasharray={
                    localVerification.valid ? "262 276" : "180 276"
                  }
                  style={{
                    filter: localVerification.valid
                      ? "drop-shadow(0 0 8px rgba(110,231,99,0.65))"
                      : "drop-shadow(0 0 8px rgba(251,113,133,0.65))",
                  }}
                />
              </svg>
              <span
                className={`mono text-xs font-bold ${
                  localVerification.valid ? "text-[#6ee763]" : "text-[#fb7185]"
                }`}
              >
                {localVerification.valid ? "VALID" : "FORGED"}
              </span>
            </div>

            <div className="max-w-xl">
              <div className="text-xs font-semibold text-[#c7d2fe]">
                NIST FIPS 204 ML-DSA-65 Live Verifier
              </div>
              <h2 className="mt-1 font-display text-2xl font-bold text-white sm:text-3xl">
                Test Quantum Signature Tampering
              </h2>
              <p className="m-0 mt-1.5 text-sm leading-relaxed text-white/70">
                Check a real 3,309-byte quantum-safe signature on{" "}
                {networkDisplayLabel}, flip a single byte to simulate an
                attacker&apos;s forgery, and see both browser and blockchain
                verification reject it immediately.
              </p>
            </div>
          </div>

          <span
            role="status"
            aria-live="polite"
            className={`rounded-full border px-4 py-1.5 font-sans text-xs font-semibold ${
              localVerification.valid
                ? "border-[#6ee763]/30 bg-[#6ee763]/12 text-[#6ee763]"
                : "border-[#fb7185]/30 bg-[#fb7185]/12 text-[#fb7185]"
            }`}
          >
            {localVerification.valid
              ? "Authentic Signature"
              : "Tampering Detected — Rejected"}
          </span>
        </div>

        {/* 3-Step Interactive Verifier */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="glass-subcard flex flex-col justify-between gap-4 p-5">
            <div>
              <div className="text-xs font-semibold text-white/46">Step 1</div>
              <h3 className="mt-1 font-display text-lg font-bold text-white">
                Verify Authentic Signature
              </h3>
              <p className="m-0 mt-1.5 text-xs leading-relaxed text-white/65">
                Calls the live {networkDisplayLabel} ML-DSA-65 verifier contract
                with your 1,952-byte public key and 3,309-byte signature.
              </p>
            </div>
            <button
              type="button"
              disabled={evmVerifyState.busy}
              onClick={() => void handleVerifyOnLiveEvm()}
              className="btn-pill-white min-h-10 w-full px-4 py-2 text-xs sm:text-sm"
            >
              {evmVerifyState.busy
                ? "Verifying..."
                : `Verify on ${networkDisplayLabel}`}
            </button>
          </div>

          <div className="glass-subcard flex flex-col justify-between gap-4 p-5">
            <div>
              <div className="text-xs font-semibold text-[#fb7185]">Step 2</div>
              <h3 className="mt-1 font-display text-lg font-bold text-white">
                Flip 1 Byte (Simulate Forgery)
              </h3>
              <p className="m-0 mt-1.5 text-xs leading-relaxed text-white/65">
                Alters 1 byte out of 3,309 and re-runs verification so you can
                watch the on-chain result flip from valid to rejected.
              </p>
            </div>
            <button
              type="button"
              disabled={evmVerifyState.busy}
              onClick={handleTamperSignatureAndVerify}
              className="inline-flex min-h-10 w-full cursor-pointer items-center justify-center rounded-full border border-[#fb7185]/35 bg-[#fb7185]/14 px-4 py-2 font-sans text-xs font-semibold text-[#fb7185] transition-colors hover:bg-[#fb7185]/22 disabled:opacity-45 sm:text-sm"
            >
              Flip 1 Byte &amp; Re-Check
            </button>
          </div>

          <div className="glass-subcard flex flex-col justify-between gap-4 p-5">
            <div>
              <div className="text-xs font-semibold text-[#34d399]">Step 3</div>
              <h3 className="mt-1 font-display text-lg font-bold text-white">
                Restore Valid Signature
              </h3>
              <p className="m-0 mt-1.5 text-xs leading-relaxed text-white/65">
                Restores the original 3,309-byte signature and confirms both
                checks return true again.
              </p>
            </div>
            <button
              type="button"
              disabled={evmVerifyState.busy}
              onClick={handleRestoreValid}
              className="btn-pill-glass min-h-10 w-full px-4 py-2 text-xs sm:text-sm"
            >
              Restore Valid Signature
            </button>
          </div>
        </div>

        {/* Dual Verification Results */}
        <div className="grid grid-cols-1 gap-3.5 text-xs md:grid-cols-2">
          <div
            className={`rounded-2xl border p-4 ${
              localVerification.valid
                ? "border-[#34d399]/28 bg-[#34d399]/8 text-white"
                : "border-[#fb7185]/30 bg-[#fb7185]/10 text-white"
            }`}
          >
            <div className="flex items-center justify-between font-semibold">
              <span>In-Browser Lattice Check</span>
              <span
                className={`mono ${
                  localVerification.valid ? "text-[#34d399]" : "text-[#fb7185]"
                }`}
              >
                {localVerification.valid ? "VALID (true)" : "REJECTED (false)"}
              </span>
            </div>
            <p className="m-0 mt-1.5 text-white/75">{localVerification.reason}</p>
          </div>

          <div
            className={`rounded-2xl border p-4 ${
              evmVerifyState.valid === false
                ? "border-[#fb7185]/30 bg-[#fb7185]/10 text-white"
                : evmVerifyState.valid === true
                  ? "border-[#34d399]/28 bg-[#34d399]/8 text-white"
                  : "border-white/10 bg-[#11131d] text-white"
            }`}
          >
            <div className="flex items-center justify-between font-semibold">
              <span>
                On-Chain Verifier ({shortHex(OFFICIAL_MLDSA65_VERIFIER, 6, 4)})
              </span>
              <span
                className={`mono ${
                  evmVerifyState.valid === true
                    ? "text-[#34d399]"
                    : evmVerifyState.valid === false
                      ? "text-[#fb7185]"
                      : "text-white/55"
                }`}
              >
                {evmVerifyState.valid === null
                  ? "Click Step 1 to query RPC"
                  : evmVerifyState.valid
                    ? "VALID (0x...0001)"
                    : "REJECTED (0x...0000)"}
              </span>
            </div>
            <p className="mono m-0 mt-1.5 break-all text-[11px] text-white/65 tabular-nums">
              {evmVerifyState.valid === null
                ? `pk: 1,952 bytes · sig: 3,309 bytes`
                : evmVerifyState.error
                  ? `Rejected: ${evmVerifyState.error} (${evmVerifyState.elapsedMs}ms)`
                  : `Return word: ${evmVerifyState.rawWord} (${evmVerifyState.elapsedMs}ms)`}
            </p>
          </div>
        </div>

        {/* Collapsible Raw Hex Editor */}
        <div className="border-t border-white/8 pt-3">
          <button
            type="button"
            onClick={() => setShowRawHexDrawer((v) => !v)}
            aria-expanded={showRawHexDrawer}
            className="flex w-full cursor-pointer items-center justify-between py-1 text-left text-xs font-semibold text-white/55 hover:text-white"
          >
            <span>
              Inspect or Edit Raw Key &amp; Signature Hex (5,261 Bytes)
            </span>
            <ChevronDown
              size={15}
              className={`transition-transform duration-200 ${
                showRawHexDrawer ? "rotate-180" : ""
              }`}
            />
          </button>

          {showRawHexDrawer && (
            <div className="mt-3 flex flex-col gap-3.5 rounded-2xl border border-white/8 bg-[#11131d] p-4 text-xs">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleTamperMessage}
                  className="btn-pill-glass px-3.5 py-1.5 text-xs"
                >
                  Tamper Message
                </button>
                <button
                  type="button"
                  onClick={handleTamperPubKey}
                  className="btn-pill-glass px-3.5 py-1.5 text-xs"
                >
                  Tamper Public Key
                </button>
                <button
                  type="button"
                  onClick={handleSignFresh}
                  className="btn-pill-glass px-3.5 py-1.5 text-xs"
                >
                  Re-Sign Message
                </button>
              </div>

              <label className="font-medium text-white/75">
                Signed Message
                <input
                  type="text"
                  value={messageText}
                  onChange={(e) => setMessageText(e.target.value)}
                  className="input-ledger mono mt-1.5"
                />
              </label>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <label
                      htmlFor="pqc-pubkey-input"
                      className="font-medium text-white/75"
                    >
                      Public Key (1,952 bytes)
                    </label>
                    {pubKeyHex && (
                      <CopyButton
                        value={pubKeyHex}
                        label="Copy"
                        className="min-h-6 px-2 py-0.5 text-[10px]"
                      />
                    )}
                  </div>
                  <textarea
                    id="pqc-pubkey-input"
                    rows={3}
                    value={pubKeyHex}
                    onChange={(e) => setPubKeyHex(e.target.value.trim())}
                    className="input-ledger mono text-[11px]"
                  />
                </div>

                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <label
                      htmlFor="pqc-sig-input"
                      className="font-medium text-white/75"
                    >
                      Signature (3,309 bytes)
                    </label>
                    {sigHex && (
                      <CopyButton
                        value={sigHex}
                        label="Copy"
                        className="min-h-6 px-2 py-0.5 text-[10px]"
                      />
                    )}
                  </div>
                  <textarea
                    id="pqc-sig-input"
                    rows={3}
                    value={sigHex}
                    onChange={(e) => setSigHex(e.target.value.trim())}
                    className="input-ledger mono text-[11px]"
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      </section>

      <VChevronDivider />

      {/* Section 2: Clean Tabbed Reference */}
      <section className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <SegmentedToggleButton
            aria-label="Developer tabs"
            options={referenceTabs}
            activeIndex={activeTabIdx}
            onChange={(idx) => setActiveTabIdx(idx)}
          />

          <span className="text-xs font-medium text-white/55">
            {deployedCount}/{auditRows.length || 8} live contracts verified on{" "}
            {networkDisplayLabel}
          </span>
        </div>

        {/* Tab 0: Dynamically Labeled Verified Contracts Table */}
        {activeTabIdx === 0 && (
          <div className="glass-card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/8 px-6 py-4">
              <div>
                <h2 className="m-0 font-display text-lg font-bold text-white">
                  Verified Contracts · {networkDisplayLabel}
                </h2>
                <p className="m-0 mt-0.5 text-xs text-white/55">
                  Checked live in your browser against{" "}
                  <code className="mono text-white/80">{net.rpcUrl}</code>
                </p>
              </div>
              <button
                type="button"
                disabled={auditing}
                onClick={() => void runLiveContractAudit()}
                className="btn-pill-glass min-h-9 px-3.5 py-1.5 text-xs"
              >
                <RefreshCw
                  size={12}
                  className={auditing ? "animate-spin" : ""}
                />
                <span>{auditing ? "Checking..." : "Re-Check RPC"}</span>
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-white/8 text-[11px] font-semibold tracking-wider text-white/46 uppercase">
                    <th className="px-6 py-3">Contract</th>
                    <th className="px-6 py-3">Address</th>
                    <th className="px-6 py-3">Live Status</th>
                  </tr>
                </thead>
                <tbody>
                  {auditRows.map((row) => {
                    const href = row.address
                      ? explorerAddressUrl(row.address, AEVUM_CHAIN_ID)
                      : null;
                    return (
                      <tr
                        key={row.label}
                        className="border-b border-white/6 last:border-b-0"
                      >
                        <td className="px-6 py-3.5 font-semibold text-white">
                          {row.label}
                        </td>
                        <td className="mono px-6 py-3.5 text-xs tabular-nums">
                          {row.address ? (
                            href ? (
                              <a
                                href={href}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 text-[#d8b4fe] no-underline hover:underline"
                              >
                                <span>{shortHex(row.address, 8, 6)}</span>
                                <ArrowUpRight size={12} />
                              </a>
                            ) : (
                              <span className="text-white/80">
                                {shortHex(row.address, 8, 6)}
                              </span>
                            )
                          ) : (
                            <span className="text-white/40">unset</span>
                          )}
                        </td>
                        <td className="px-6 py-3.5 text-xs text-white/72">
                          <span
                            className={`mr-2 inline-block h-2 w-2 rounded-full ${
                              row.deployed ? "bg-[#34d399]" : "bg-[#fb7185]"
                            }`}
                          />
                          {row.detail}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Tab 1: SDK & MCP Quickstart */}
        {activeTabIdx === 1 && (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <TerminalLogCard
              title="HTTP x402 Escrow Handshake (curl)"
              status={`Live HTTP 402 quotes and on-chain escrow verification on ${networkDisplayLabel}`}
              headerRight={
                <CopyButton value={curlSnippet} label="Copy curl" />
              }
            >
              <pre className="m-0 text-xs leading-relaxed break-all whitespace-pre-wrap text-white/85">
                {curlSnippet}
              </pre>
            </TerminalLogCard>

            <TerminalLogCard
              title="@qlear/mcp: 7 Tools (Claude & Cursor Config)"
              status="7 tools for payee verification, mandate checks, x402 checkout, note inspection, chargebacks, finality, and factor quoting"
              headerRight={
                <CopyButton value={mcpSnippet} label="Copy JSON" />
              }
            >
              <div className="mb-3 flex flex-wrap gap-1.5">
                {mcpToolsList.map((toolName) => (
                  <span
                    key={toolName}
                    className="mono rounded-full border border-white/12 bg-white/5 px-2.5 py-0.5 text-[11px] text-[#d8b4fe]"
                  >
                    {toolName}
                  </span>
                ))}
              </div>
              <pre className="m-0 text-xs leading-relaxed break-all whitespace-pre-wrap text-white/85">
                {mcpSnippet}
              </pre>
            </TerminalLogCard>

            <div className="lg:col-span-2">
              <TerminalLogCard
                title="Two-Sided Seller x402 Paywall & Factor Quoter (@qlear/sdk)"
                status="Framework-agnostic x402-sla/1.0 HTTP 402 quotes, Funded ERC-6551 note gating, and ERC-8004 receivable factor pricing"
                headerRight={
                  <CopyButton value={sellerSdkSnippet} label="Copy TS" />
                }
              >
                <pre className="m-0 text-xs leading-relaxed break-all whitespace-pre-wrap text-white/85">
                  {sellerSdkSnippet}
                </pre>
              </TerminalLogCard>
            </div>
          </div>
        )}

        {/* Tab 2: Receipt & Finality Lookup */}
        {activeTabIdx === 2 && (
          <div className="glass-card flex flex-col gap-4 p-6">
            <div>
              <h2 className="m-0 font-display text-xl font-bold text-white">
                Transaction Receipt &amp; Finality Lookup
              </h2>
              <p className="m-0 mt-1 text-xs text-white/65">
                Paste any {networkDisplayLabel} transaction hash to verify its
                execution status, gas used, and Abelian ZK finality stage live
                from RPC.
              </p>
            </div>

            <div className="flex flex-col gap-2.5 sm:flex-row">
              <input
                type="text"
                placeholder="0x... (66-character transaction hash)"
                value={txQuery}
                onChange={(e) => setTxQuery(e.target.value)}
                className="input-ledger mono text-xs tabular-nums"
              />
              <button
                type="button"
                disabled={txResult?.busy}
                onClick={() => void handleInspectReceipt()}
                className="btn-pill-white min-h-11 shrink-0 px-6 py-2.5 text-sm"
              >
                {txResult?.busy ? "Checking..." : "Lookup Receipt"}
              </button>
            </div>

            {txResult && !txResult.busy && (
              <div
                className={`rounded-2xl border p-4 text-xs ${
                  txResult.found
                    ? "border-white/10 bg-[#11131d] text-white"
                    : "border-[#fb7185]/30 bg-[#fb7185]/12 text-[#fb7185]"
                }`}
              >
                {txResult.found ? (
                  <dl className="flex flex-col gap-2">
                    <div className="flex items-center justify-between">
                      <dt className="text-white/55">Status</dt>
                      <dd className="mono font-semibold text-[#34d399] uppercase">
                        {txResult.status}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between">
                      <dt className="text-white/55">Block &amp; Gas</dt>
                      <dd className="mono tabular-nums">
                        #{txResult.blockNumber?.toLocaleString("en-US")} ·{" "}
                        {txResult.gasUsed?.toLocaleString("en-US")} gas
                      </dd>
                    </div>
                    <div className="flex items-center justify-between">
                      <dt className="text-white/55">Contract &amp; Events</dt>
                      <dd className="mono tabular-nums">
                        {shortHex(txResult.to, 8, 6)} · {txResult.logCount}{" "}
                        events
                      </dd>
                    </div>
                    <div className="flex items-center justify-between">
                      <dt className="text-white/55">Finality Stage</dt>
                      <dd>
                        {txResult.finality && (
                          <StatusPill status={txResult.finality} />
                        )}
                      </dd>
                    </div>
                    {explorerTxUrl(txQuery.trim(), net.chain.id) && (
                      <div className="pt-1 text-right">
                        <a
                          href={explorerTxUrl(txQuery.trim(), net.chain.id)!}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 font-semibold text-white underline"
                        >
                          Open in Explorer <ArrowUpRight size={12} />
                        </a>
                      </div>
                    )}
                  </dl>
                ) : (
                  <span>{txResult.error}</span>
                )}
              </div>
            )}
          </div>
        )}
      </section>

      <GuidedNextStepBar
        nextTitle="Try 1-Click Live Demo"
        nextHref="/#live-demo"
        description="Ready to see automatic escrow, instant refunds, and quantum-safe recovery run end to end? Jump back to the 1-click live demo on the home page."
      />
    </main>
  );
}
