"use client";

import {
  ML_DSA_65_PUBLIC_KEY_BYTES,
  ML_DSA_65_SIGNATURE_BYTES,
  signMLDSA65Hex,
  verifyMLDSA65,
} from "@qlear/sdk/pqc";
import { ChevronDown } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { isHex, stringToHex, type Address } from "viem";
import { GuidedNextStepBar } from "@/components/GuidedNextStepBar";
import { ExternalLinkIcon, RefreshIcon } from "@/components/Icons";
import { StatusPill, type SemanticStatus } from "@/components/StatusPill";
import { AnnotatedText } from "@/components/ui/annotated-text";
import { CinderLatchButton } from "@/components/ui/cinder-latch-button";
import { CopyButton } from "@/components/ui/copy-button";
import { InsetButton } from "@/components/ui/inset-button";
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

export default function DevelopersAndVerifierPage() {
  const { net, deployments, telemetry } = useNetwork();
  const { bundle, verifyLiveEvmMldsa65 } = useSessionKeys();

  // 1. Guided ML-DSA-65 Forgery Experiment State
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

  // 2. Tabbed Reference State
  const [activeTabIdx, setActiveTabIdx] = useState(0);

  // 3. Live On-Chain Contract & Bytecode Audit State
  const [auditRows, setAuditRows] = useState<ContractAuditRow[]>([]);
  const [auditing, setAuditing] = useState(false);

  // 4. Live Transaction Receipt & Abelian Finality Inspector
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

  const referenceTabs = useMemo(
    () =>
      [
        `Verified Chain ${net.chain.id} Contracts (8)`,
        "Receipt & Finality Lookup",
        "HTTP x402 curl & @qlear/mcp Config",
      ] as const,
    [net.chain.id],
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
        reason: "Generating 1,952-byte ML-DSA-65 lattice keypair...",
      };
    }
    if (!isHex(pubKeyHex) || !isHex(sigHex)) {
      return {
        valid: false,
        pkBytes: 0,
        sigBytes: 0,
        reason:
          "Malformed hexadecimal input (must start with 0x and contain even hex digits).",
      };
    }
    const pkBytes = (pubKeyHex.length - 2) / 2;
    const sigBytes = (sigHex.length - 2) / 2;
    const msgHex = stringToHex(messageText);
    const ok = verifyMLDSA65(pubKeyHex, msgHex, sigHex);

    let reason = "Authentic NIST FIPS 204 ML-DSA-65 lattice signature.";
    if (!ok) {
      if (pkBytes !== ML_DSA_65_PUBLIC_KEY_BYTES) {
        reason = `Public key byte length is ${pkBytes}B (expected ${ML_DSA_65_PUBLIC_KEY_BYTES}B).`;
      } else if (sigBytes !== ML_DSA_65_SIGNATURE_BYTES) {
        reason = `Signature byte length is ${sigBytes}B (expected ${ML_DSA_65_SIGNATURE_BYTES}B).`;
      } else if (messageText !== cleanMessageText) {
        reason =
          "Message modified after signing — lattice verification rejected.";
      } else if (pubKeyHex !== cleanPubKeyHex) {
        reason =
          "Public key bytes modified — lattice verification rejected.";
      } else {
        reason =
          "1 byte of signature forged — lattice verification rejected.";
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
        role: "6-decimal settlement asset",
      },
      {
        label: "eth-act/ml-dsa-fv v3 Verifier",
        address: OFFICIAL_MLDSA65_VERIFIER,
        role: "Selectorless FIPS 204 ML-DSA-65 verifier",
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
        role: "Smart account factory (pre-deploy before UserOp)",
      },
      {
        label: "QlearSLANote (ERC-721 + ERC-6551)",
        address: deployments.slaNote,
        role: "Self-custodying SLA Clearing Notes",
      },
      {
        label: "QlearERC8004Registry (CoP + Validation)",
        address: deployments.erc8004Registry,
        role: "Payee confirmation & SLA chargeback oracle",
      },
      {
        label: "QlearHybridTreasury",
        address:
          bundle?.sessionTreasuryByChain[String(net.chain.id)] ??
          deployments.treasury,
        role: "3-strike session mandates + ML-DSA-65 root seal",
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
            extra = `Verified decimals() == ${dec} · ${(code!.length - 2) / 2} bytes bytecode`;
          } else if (hasCode) {
            extra = `${item.role} · ${((code!.length - 2) / 2).toLocaleString("en-US")} bytes bytecode`;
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
        error: "Enter a 32-byte (0x + 64 hex chars) transaction hash.",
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

  const curlSnippet = `# 1. Request x402 SLA Quote (returns HTTP 402 + typed X-Payment-* headers & schemaHash)
curl -i "${originSample}/api/x402/market-intel?chainId=${net.chain.id}"

# 2. Re-request with funded ERC-6551 SLA Note ID (verified on-chain before delivery)
curl -i "${originSample}/api/x402/market-intel?chainId=${net.chain.id}" \\
  -H "X-Payment-Note: 1" \\
  -H "X-Payment-Chain: ${net.chain.id}"

# 3. Inspect Faulty Vendor Breach & Prompt-Injection Quarantine endpoints
curl -s "${originSample}/api/x402/faulty-inference?chainId=${net.chain.id}" | jq .
curl -s "${originSample}/api/x402/poisoned-feed?chainId=${net.chain.id}" | jq .`;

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
            QLEAR_ERC8004_ADDRESS:
              deployments.erc8004Registry ??
              "0x0000000000000000000000000000000000000000",
          },
        },
      },
    },
    null,
    2,
  );

  const deployedCount = auditRows.filter((r) => r.deployed).length;

  return (
    <main className="mx-auto flex max-w-7xl flex-col gap-6 px-4 py-6 md:px-6 md:py-8">
      {/* Section 1: Guided Step 1 -> Step 2 -> Step 3 Post-Quantum Signature Forgery Experiment */}
      <section className="console-chassis relative flex flex-col gap-5 overflow-hidden p-5 md:p-6">
        <div
          aria-hidden="true"
          className="absolute inset-x-0 top-0 h-[2px] bg-[#f2af29]"
        />
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#e0e0ce]/16 pb-4">
          <div className="max-w-2xl">
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <span className="rounded bg-[#f2af29] px-2.5 py-0.5 font-mono text-xs font-bold text-[#000000]">
                04 · PROOF &amp; SDK
              </span>
              <span className="mono text-xs text-[#e0e0ce]/65">
                Live Chain {net.chain.id} Lattice Verifier (0x3066c6...9919)
              </span>
            </div>
            <h1 className="font-display text-3xl leading-[1.14] font-extrabold tracking-[-0.03em] text-[#e0e0ce] md:text-[38px]">
              Post-Quantum{" "}
              <AnnotatedText variant="underline" color="text-[#f2af29]">
                Signature Lab
              </AnnotatedText>{" "}
              &amp; Developer Integration
            </h1>
            <p className="mt-2.5 max-w-[60ch] text-[15px] leading-relaxed text-[#e0e0ce]/80">
              Prove how Qlear blocks forged post-quantum vault signatures in 3
              clicks: verify a real 3,309-byte{" "}
              <code className="mono text-[#f2af29]">NIST ML-DSA-65</code>{" "}
              signature live on Chain {net.chain.id}, flip a single byte to
              simulate an attacker&apos;s forgery, and watch both browser and
              on-chain EVM verification reject it immediately.
            </p>
          </div>

          <div
            role="status"
            aria-live="polite"
            className={`mono rounded-lg border px-4 py-2.5 text-xs font-bold tabular-nums ${
              localVerification.valid
                ? "border-[#000000]/35 bg-[#f2af29] text-[#000000]"
                : "border-[#e0e0ce]/30 bg-[#ad343e] text-[#e0e0ce]"
            }`}
          >
            FIPS 204 Status:{" "}
            {localVerification.valid ? "TRUE (VALID)" : "FALSE (FORGERY BLOCKED)"}
          </div>
        </div>

        {/* Step 1 -> Step 2 -> Step 3 Guided Forgery Experiment */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {/* Step 1 */}
          <div className="flex flex-col justify-between gap-3 rounded-xl border border-[#e0e0ce]/16 bg-[#000000] p-4">
            <div>
              <span className="font-mono text-xs font-bold text-[#f2af29]">
                STEP 1 · VERIFY ON-CHAIN
              </span>
              <h2 className="mt-1 font-sans text-base font-bold text-[#e0e0ce]">
                Check Signature on Chain {net.chain.id}
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-[#e0e0ce]/72">
                Sends your 1,952-byte public key + 3,309-byte signature to the
                on-chain lattice verifier via free{" "}
                <code className="mono">eth_call</code>.
              </p>
            </div>
            <CinderLatchButton
              disabled={evmVerifyState.busy}
              onClick={() => void handleVerifyOnLiveEvm()}
              className="w-full px-4 py-2.5 text-xs"
            >
              {evmVerifyState.busy
                ? "Verifying on EVM..."
                : `Step 1: Verify on Chain ${net.chain.id}`}
            </CinderLatchButton>
          </div>

          {/* Step 2 */}
          <div className="flex flex-col justify-between gap-3 rounded-xl border border-[#e0e0ce]/16 bg-[#000000] p-4">
            <div>
              <span className="font-mono text-xs font-bold text-[#f2af29]">
                STEP 2 · SIMULATE FORGERY
              </span>
              <h2 className="mt-1 font-sans text-base font-bold text-[#e0e0ce]">
                Flip 1 Byte of the Signature
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-[#e0e0ce]/72">
                Mutates 1 byte out of 3,309 and re-queries Chain {net.chain.id}{" "}
                so you see the return word flip from{" "}
                <code className="mono text-[#f2af29]">0x...0001</code> to{" "}
                <code className="mono">0x...0000</code>.
              </p>
            </div>
            <InsetButton
              variant="crimson"
              size="md"
              disabled={evmVerifyState.busy}
              onClick={handleTamperSignatureAndVerify}
              className="w-full"
            >
              Step 2: Flip 1 Byte &amp; Re-Verify
            </InsetButton>
          </div>

          {/* Step 3 */}
          <div className="flex flex-col justify-between gap-3 rounded-xl border border-[#e0e0ce]/16 bg-[#000000] p-4">
            <div>
              <span className="font-mono text-xs font-bold text-[#f2af29]">
                STEP 3 · RESTORE CLEAN PROOF
              </span>
              <h2 className="mt-1 font-sans text-base font-bold text-[#e0e0ce]">
                Restore Valid Lattice Tuple
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-[#e0e0ce]/72">
                Restores the authentic 3,309-byte signature and confirms both
                browser and Chain {net.chain.id} EVM return{" "}
                <code className="mono text-[#f2af29]">true</code> again.
              </p>
            </div>
            <InsetButton
              variant="parchment"
              size="md"
              disabled={evmVerifyState.busy}
              onClick={handleRestoreValid}
              className="w-full"
            >
              Step 3: Restore Valid Tuple
            </InsetButton>
          </div>
        </div>

        {/* Live Dual Verification Readout + Compact 2-Line Tuple Preview */}
        <div className="grid grid-cols-1 gap-3 text-xs md:grid-cols-2">
          <div
            className={`rounded-lg border p-3.5 ${
              localVerification.valid
                ? "border-[#f2af29]/55 bg-[#000000] text-[#e0e0ce]"
                : "border-[#ad343e] bg-[#ad343e] text-[#e0e0ce]"
            }`}
          >
            <div className="font-bold">
              In-Browser <code className="mono">@noble/post-quantum</code> (
              <code className="mono">ml_dsa65.verify</code>):{" "}
              <span
                className={`mono ${
                  localVerification.valid ? "text-[#f2af29]" : "text-[#e0e0ce]"
                }`}
              >
                {String(localVerification.valid)}
              </span>
            </div>
            <div className="mt-1 text-[#e0e0ce]/88">
              {localVerification.reason}
            </div>
            <div className="mono mt-1 text-[11px] text-[#e0e0ce]/68 tabular-nums">
              Message: &quot;{messageText.slice(0, 52)}
              {messageText.length > 52 ? "..." : ""}&quot;
            </div>
          </div>

          <div
            className={`rounded-lg border p-3.5 ${
              evmVerifyState.valid === false
                ? "border-[#ad343e] bg-[#ad343e] text-[#e0e0ce]"
                : "border-[#e0e0ce]/18 bg-[#000000] text-[#e0e0ce]"
            }`}
          >
            <div className="font-bold">
              Chain {net.chain.id} EVM Staticcall (
              <span className="mono text-[#f2af29]">
                {shortHex(OFFICIAL_MLDSA65_VERIFIER, 8, 6)}
              </span>
              ):{" "}
              <span
                className={`mono ${
                  evmVerifyState.valid === true
                    ? "text-[#f2af29]"
                    : "text-[#e0e0ce]"
                }`}
              >
                {evmVerifyState.valid === null
                  ? "Click Step 1 above to run eth_call"
                  : String(evmVerifyState.valid)}
              </span>
            </div>
            <div className="mono mt-1 text-[11px] break-all text-[#e0e0ce]/85 tabular-nums">
              {evmVerifyState.valid === null
                ? `pk: ${pubKeyHex ? shortHex(pubKeyHex, 14, 10) : "..."} (1,952B) · sig: ${sigHex ? shortHex(sigHex, 14, 10) : "..."} (3,309B)`
                : evmVerifyState.error
                  ? `Rejected: ${evmVerifyState.error} (${evmVerifyState.elapsedMs}ms)`
                  : `Return Word: ${evmVerifyState.rawWord} (${evmVerifyState.elapsedMs}ms)`}
            </div>
          </div>
        </div>

        {/* Collapsible Raw Lattice Hex Editor (5,261 bytes) */}
        <div className="overflow-hidden rounded-xl border border-[#e0e0ce]/16 bg-[#000000]">
          <button
            type="button"
            onClick={() => setShowRawHexDrawer((v) => !v)}
            aria-expanded={showRawHexDrawer}
            className="flex w-full cursor-pointer flex-wrap items-center justify-between gap-2 px-4 py-3 text-left transition-colors hover:bg-[#141414]"
          >
            <span className="font-sans text-xs font-bold text-[#e0e0ce]">
              Inspect / Edit Raw Lattice Hex (5,261 bytes: 1,952B Public Key +
              3,309B Signature)
            </span>
            <span className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold text-[#f2af29]">
              <span>{showRawHexDrawer ? "Hide Hex" : "Open Editor"}</span>
              <ChevronDown
                size={14}
                className={`transition-transform duration-200 motion-reduce:transition-none ${
                  showRawHexDrawer ? "rotate-180" : ""
                }`}
                aria-hidden="true"
              />
            </span>
          </button>

          {showRawHexDrawer && (
            <div className="flex flex-col gap-3 border-t border-[#e0e0ce]/14 p-4 text-xs">
              <div className="flex flex-wrap gap-2">
                <InsetButton
                  variant="obsidian"
                  size="sm"
                  onClick={handleTamperMessage}
                >
                  Tamper Message Payload
                </InsetButton>
                <InsetButton
                  variant="obsidian"
                  size="sm"
                  onClick={handleTamperPubKey}
                >
                  Tamper Public Key Byte
                </InsetButton>
                <InsetButton
                  variant="obsidian"
                  size="sm"
                  onClick={handleSignFresh}
                >
                  Re-Sign Current Message
                </InsetButton>
              </div>

              <label className="font-semibold text-[#e0e0ce]/85">
                Signed Governance Message (UTF-8)
                <input
                  type="text"
                  value={messageText}
                  onChange={(e) => setMessageText(e.target.value)}
                  className="input-ledger mono mt-1"
                />
              </label>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div className="flex flex-col gap-1">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="pqc-pubkey-input"
                      className="font-semibold text-[#e0e0ce]/85"
                    >
                      ML-DSA-65 Public Key (1,952 bytes hex)
                    </label>
                    {pubKeyHex && (
                      <CopyButton
                        value={pubKeyHex}
                        label="Copy Key"
                        className="min-h-6 px-2 py-0.5 text-[10px]"
                      />
                    )}
                  </div>
                  <textarea
                    id="pqc-pubkey-input"
                    rows={4}
                    value={pubKeyHex}
                    onChange={(e) => setPubKeyHex(e.target.value.trim())}
                    className="input-ledger mono text-[11px] leading-snug"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="pqc-sig-input"
                      className="font-semibold text-[#e0e0ce]/85"
                    >
                      ML-DSA-65 Detached Signature (3,309 bytes hex)
                    </label>
                    {sigHex && (
                      <CopyButton
                        value={sigHex}
                        label="Copy Sig"
                        className="min-h-6 px-2 py-0.5 text-[10px]"
                      />
                    )}
                  </div>
                  <textarea
                    id="pqc-sig-input"
                    rows={4}
                    value={sigHex}
                    onChange={(e) => setSigHex(e.target.value.trim())}
                    className="input-ledger mono text-[11px] leading-snug"
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Section 2: Clean Tabbed Developer Reference */}
      <section
        aria-label="Developer verification and integration reference"
        className="flex flex-col gap-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="overflow-x-auto">
            <SegmentedToggleButton
              aria-label="Developer reference tabs"
              options={referenceTabs}
              activeIndex={activeTabIdx}
              onChange={(idx) => setActiveTabIdx(idx)}
            />
          </div>

          <span className="mono text-xs text-[#e0e0ce] tabular-nums">
            {deployedCount}/{auditRows.length || 8} Live Contracts Verified on{" "}
            {net.key === "fork" ? "Local Sandbox" : "Chain 44005"}
          </span>
        </div>

        {/* Tab 0: Verified Chain 44005 Contracts (8) */}
        {activeTabIdx === 0 && (
          <div className="console-chassis overflow-hidden">
            <div className="flex items-center justify-between border-b border-[#e0e0ce]/16 bg-[#000000] px-5 py-3.5">
              <div>
                <h2 className="font-sans text-base font-bold text-[#e0e0ce]">
                  Live RPC Bytecode &amp; Platform Integration Matrix
                </h2>
                <p className="text-xs text-[#e0e0ce]/65">
                  Directly queries{" "}
                  <code className="mono text-[#f2af29]">{net.rpcUrl}</code> from
                  your browser.
                </p>
              </div>
              <InsetButton
                variant="obsidian"
                size="sm"
                disabled={auditing}
                onClick={() => void runLiveContractAudit()}
              >
                <RefreshIcon size={13} />
                <span>{auditing ? "Checking..." : "Re-Verify"}</span>
              </InsetButton>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[#e0e0ce]/16 bg-[#000000] text-[11px] font-semibold tracking-wider text-[#e0e0ce]/65 uppercase">
                    <th className="px-4 py-2.5">Component</th>
                    <th className="px-4 py-2.5">Address</th>
                    <th className="px-4 py-2.5">Live RPC State</th>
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
                        className="border-b border-[#e0e0ce]/10"
                      >
                        <td className="px-4 py-3 font-semibold text-[#e0e0ce]">
                          {row.label}
                        </td>
                        <td className="mono px-4 py-3 tabular-nums">
                          {row.address ? (
                            href ? (
                              <a
                                href={href}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-0.5 text-[#f2af29] underline decoration-[#f2af29]/55 underline-offset-2 hover:decoration-[#f2af29]"
                              >
                                {shortHex(row.address, 8, 6)}
                                <ExternalLinkIcon size={10} />
                              </a>
                            ) : (
                              shortHex(row.address, 8, 6)
                            )
                          ) : (
                            <span className="text-[#e0e0ce]/45">unset</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-[#e0e0ce]/82">
                          <span
                            className={`mr-1.5 inline-block h-2 w-2 rounded-full ${
                              row.deployed ? "bg-[#f2af29]" : "bg-[#ad343e]"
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

        {/* Tab 1: Receipt & Finality Lookup */}
        {activeTabIdx === 1 && (
          <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
            <div className="console-chassis flex flex-col gap-3.5 p-5 lg:col-span-7">
              <div>
                <h2 className="font-sans text-lg font-bold text-[#e0e0ce]">
                  Transaction Receipt &amp; Abelian Finality Lookup
                </h2>
                <p className="mt-0.5 text-xs text-[#e0e0ce]/74">
                  Paste any Chain {net.chain.id} transaction hash to re-read its
                  receipt, gas cost, log count, and{" "}
                  <code className="mono text-[#f2af29]">
                    zkevm_verifiedBatchNumber
                  </code>{" "}
                  Abelian L1 finality stage directly from RPC.
                </p>
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="0x... (66-character transaction hash)"
                  value={txQuery}
                  onChange={(e) => setTxQuery(e.target.value)}
                  className="input-ledger mono text-xs tabular-nums"
                />
                <InsetButton
                  variant="gold"
                  size="md"
                  disabled={txResult?.busy}
                  onClick={() => void handleInspectReceipt()}
                  className="shrink-0"
                >
                  {txResult?.busy ? "Reading..." : "Inspect Receipt"}
                </InsetButton>
              </div>

              {txResult && !txResult.busy && (
                <div
                  className={`rounded-lg border p-3.5 text-xs ${
                    txResult.found
                      ? "border-[#e0e0ce]/18 bg-[#000000] text-[#e0e0ce]"
                      : "border-[#ad343e] bg-[#ad343e] text-[#e0e0ce]"
                  }`}
                >
                  {txResult.found ? (
                    <dl className="flex flex-col gap-1.5">
                      <div className="flex items-center justify-between">
                        <dt className="text-[#e0e0ce]/65">Execution Status</dt>
                        <dd className="mono font-bold text-[#f2af29] uppercase">
                          {txResult.status}
                        </dd>
                      </div>
                      <div className="flex items-center justify-between">
                        <dt className="text-[#e0e0ce]/65">Block / Gas Used</dt>
                        <dd className="mono tabular-nums">
                          #{txResult.blockNumber?.toLocaleString("en-US")} ·{" "}
                          {txResult.gasUsed?.toLocaleString("en-US")} gas
                        </dd>
                      </div>
                      <div className="flex items-center justify-between">
                        <dt className="text-[#e0e0ce]/65">Target / Logs</dt>
                        <dd className="mono tabular-nums">
                          {shortHex(txResult.to, 8, 6)} · {txResult.logCount}{" "}
                          events
                        </dd>
                      </div>
                      <div className="flex items-center justify-between pt-1">
                        <dt className="text-[#e0e0ce]/65">Finality Stage</dt>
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
                            className="inline-flex items-center gap-1 font-semibold text-[#f2af29] underline"
                          >
                            Open in Aevum Explorer{" "}
                            <ExternalLinkIcon size={11} />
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

            <div className="console-chassis p-5 text-xs text-[#e0e0ce]/80 lg:col-span-5">
              <h3 className="font-sans text-base font-bold text-[#f2af29]">
                ERC-4337 Bundler Integration Notes (Chain 44005)
              </h3>
              <ul className="mt-2.5 flex list-disc flex-col gap-2 pl-4 leading-relaxed">
                <li>
                  Pre-deploy Kernel v3.1 account via{" "}
                  <code className="mono text-[#e0e0ce]">KernelFactory</code> tx
                  when{" "}
                  <code className="mono text-[#e0e0ce]">getCode == 0x</code> so{" "}
                  <code className="mono text-[#e0e0ce]">UserOperation</code>{" "}
                  sends empty{" "}
                  <code className="mono text-[#e0e0ce]">initCode</code> (avoids
                  ERC-7562 unstaked-factory rejection).
                </li>
                <li>
                  Price{" "}
                  <code className="mono text-[#e0e0ce]">
                    maxPriorityFeePerGas
                  </code>{" "}
                  from{" "}
                  <code className="mono text-[#e0e0ce]">
                    rundler_maxPriorityFeePerGas
                  </code>{" "}
                  (~1 gwei) with a non-Python{" "}
                  <code className="mono text-[#e0e0ce]">User-Agent</code>, never
                  from the 7-wei block base fee.
                </li>
              </ul>
            </div>
          </div>
        )}

        {/* Tab 2: HTTP x402 curl & @qlear/mcp Config */}
        {activeTabIdx === 2 && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <TerminalLogCard
              title="x402-sla-endpoints — curl"
              status={`Live HTTP 402 quotes, on-chain Note verification, and prompt-injection quarantine on Chain ${net.chain.id}`}
              headerRight={
                <CopyButton
                  value={curlSnippet}
                  label="Copy curl"
                  className="min-h-7 px-2.5 py-1 text-[11px]"
                />
              }
            >
              <pre className="m-0 text-xs leading-relaxed break-all whitespace-pre-wrap text-[#e0e0ce]">
                {curlSnippet}
              </pre>
            </TerminalLogCard>

            <TerminalLogCard
              title="@qlear/mcp — claude_desktop_config.json"
              status="Exposes 6 quarantined SLA payment, CoP verification, chargeback, and finality tools over stdio MCP"
              headerRight={
                <CopyButton
                  value={mcpSnippet}
                  label="Copy JSON"
                  className="min-h-7 px-2.5 py-1 text-[11px]"
                />
              }
            >
              <pre className="m-0 text-xs leading-relaxed break-all whitespace-pre-wrap text-[#e0e0ce]">
                {mcpSnippet}
              </pre>
            </TerminalLogCard>
          </div>
        )}
      </section>

      <GuidedNextStepBar
        currentStep="04"
        nextStep="01"
        nextTitle="Back to 01 · Run Live Demo"
        nextHref="/"
        description="Ready to see all 4 layers working together? Jump back to 01 · Pay & Verify to run the 3-step live escrow, refund, and post-quantum rotation demo."
      />
    </main>
  );
}
