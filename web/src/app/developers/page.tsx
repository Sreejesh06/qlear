"use client";

import {
  ML_DSA_65_PUBLIC_KEY_BYTES,
  ML_DSA_65_SIGNATURE_BYTES,
  signMLDSA65Hex,
  verifyMLDSA65,
} from "@qlear/sdk/pqc";
import { useCallback, useEffect, useMemo, useState } from "react";
import { isHex, stringToHex, type Address } from "viem";
import { ExternalLinkIcon, RefreshIcon } from "@/components/Icons";
import { StatusPill, type SemanticStatus } from "@/components/StatusPill";
import { AnnotatedText } from "@/components/ui/annotated-text";
import { CinderLatchButton } from "@/components/ui/cinder-latch-button";
import { CopyButton } from "@/components/ui/copy-button";
import { InsetButton } from "@/components/ui/inset-button";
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

  // 1. Live ML-DSA-65 Tamper Lab State
  const [messageText, setMessageText] = useState(
    "QLEAR_QUANTUM_SEAL::CHAIN=44005::ACTION=ROTATE_OWNER::NONCE=1",
  );
  const [pubKeyHex, setPubKeyHex] = useState<string>("");
  const [sigHex, setSigHex] = useState<string>("");
  const [cleanSigHex, setCleanSigHex] = useState<string>("");
  const [cleanPubKeyHex, setCleanPubKeyHex] = useState<string>("");
  const [cleanMessageText, setCleanMessageText] = useState<string>("");
  const [evmVerifyState, setEvmVerifyState] = useState<{
    busy: boolean;
    valid: boolean | null;
    rawWord: string | null;
    elapsedMs: number | null;
    error?: string;
  }>({ busy: false, valid: null, rawWord: null, elapsedMs: null });

  // 2. Live On-Chain Contract & Bytecode Audit State
  const [auditRows, setAuditRows] = useState<ContractAuditRow[]>([]);
  const [auditing, setAuditing] = useState(false);

  // 3. Live Transaction Receipt & Abelian Finality Inspector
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

  useEffect(() => {
    setOriginSample(window.location.origin);
  }, []);

  // Initialize ML-DSA-65 signature lab once browser keypair is ready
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

  // Real-time in-browser NIST FIPS 204 verification on every edit
  const localVerification = useMemo(() => {
    if (!pubKeyHex || !sigHex) {
      return {
        valid: false,
        pkBytes: 0,
        sigBytes: 0,
        reason: "Initializing keypair...",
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

    let reason = "Valid NIST FIPS 204 ML-DSA-65 lattice signature.";
    if (!ok) {
      if (pkBytes !== ML_DSA_65_PUBLIC_KEY_BYTES) {
        reason = `Public key byte length is ${pkBytes}B (expected ${ML_DSA_65_PUBLIC_KEY_BYTES}B).`;
      } else if (sigBytes !== ML_DSA_65_SIGNATURE_BYTES) {
        reason = `Signature byte length is ${sigBytes}B (expected ${ML_DSA_65_SIGNATURE_BYTES}B).`;
      } else if (messageText !== cleanMessageText) {
        reason =
          "Message digest modified after signing — lattice verification rejected.";
      } else if (pubKeyHex !== cleanPubKeyHex) {
        reason = "Public key bytes tampered — lattice verification rejected.";
      } else {
        reason = "Signature bytes tampered — lattice verification rejected.";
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

  function handleTamperSignature() {
    setSigHex((prev) => flipHexByteAtOffset(prev, 24));
    setEvmVerifyState({
      busy: false,
      valid: null,
      rawWord: null,
      elapsedMs: null,
    });
  }

  function handleTamperMessage() {
    setMessageText((prev) =>
      prev.includes("ATTACKER")
        ? prev.replace("ATTACKER", "DRAIN")
        : `${prev}::TO=0xATTACKER`,
    );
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
    setEvmVerifyState({
      busy: false,
      valid: null,
      rawWord: null,
      elapsedMs: null,
    });
  }

  async function handleVerifyOnLiveEvm() {
    if (!isHex(pubKeyHex) || !isHex(sigHex)) {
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
      pubKeyHex,
      stringToHex(messageText),
      sigHex,
    );
    setEvmVerifyState({
      busy: false,
      valid: res.valid,
      rawWord: res.rawWord,
      elapsedMs: res.elapsedMs,
      error: res.error,
    });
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

  return (
    <main className="mx-auto flex max-w-7xl flex-col gap-6 px-4 py-6 md:px-6 md:py-8">
      {/* Section 1: Interactive NIST FIPS 204 ML-DSA-65 Tamper & Live EVM Verifier */}
      <section className="console-chassis relative flex flex-col gap-4 overflow-hidden p-5 md:p-6">
        <div
          aria-hidden="true"
          className="absolute inset-x-0 top-0 h-[2px] bg-[#f2af29]"
        />
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#e0e0ce]/16 pb-4">
          <div className="max-w-2xl">
            <div className="mono text-[11px] font-semibold tracking-wider text-[#f2af29] uppercase">
              Interactive Post-Quantum Cryptography Lab
            </div>
            <h1 className="mt-1 font-display text-3xl leading-tight font-normal text-[#e0e0ce] md:text-4xl">
              Live{" "}
              <AnnotatedText variant="underline" color="text-[#f2af29]">
                NIST FIPS 204 ML-DSA-65
              </AnnotatedText>{" "}
              Verifier &amp; On-Chain Evidence
            </h1>
            <p className="mt-2 text-sm text-[#e0e0ce]/76">
              Tamper with any character of the signed governance message,
              1,952-byte public key, or 3,309-byte signature below to watch
              browser FIPS 204 verification and live Chain {net.chain.id} EVM{" "}
              <code className="mono text-[#f2af29]">eth_call</code> (
              <code className="mono text-[#e0e0ce]">0x3066c6...9919</code>) flip
              from <code className="mono text-[#f2af29]">true</code> to{" "}
              <code className="mono text-[#e0e0ce]">false</code>.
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
            Browser FIPS 204 Verify:{" "}
            {localVerification.valid ? "TRUE (VALID)" : "FALSE (REJECTED)"}
          </div>
        </div>

        {/* Tamper Controls */}
        <div className="flex flex-wrap items-center gap-2">
          <InsetButton
            variant="obsidian"
            size="sm"
            onClick={handleTamperSignature}
          >
            Tamper 1 Signature Byte
          </InsetButton>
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
            variant="parchment"
            size="sm"
            onClick={handleRestoreValid}
          >
            Restore Original Valid Tuple
          </InsetButton>
          <InsetButton variant="obsidian" size="sm" onClick={handleSignFresh}>
            Re-Sign Current Message
          </InsetButton>
          <CinderLatchButton
            disabled={evmVerifyState.busy}
            onClick={() => void handleVerifyOnLiveEvm()}
            className="ml-auto px-4 py-2 text-xs"
          >
            {evmVerifyState.busy
              ? "Calling 0x3066c6...9919..."
              : `Verify Tuple on Chain ${net.chain.id} EVM (eth_call)`}
          </CinderLatchButton>
        </div>

        {/* Diagnostic Status Banner */}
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
            <div className="mt-1 text-[#e0e0ce]/85">
              {localVerification.reason}
            </div>
            <div className="mono mt-1 text-[11px] text-[#e0e0ce]/65 tabular-nums">
              Public Key: {localVerification.pkBytes.toLocaleString("en-US")}{" "}
              bytes · Signature:{" "}
              {localVerification.sigBytes.toLocaleString("en-US")} bytes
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
              On-Chain <code className="mono">eth-act/ml-dsa-fv</code>{" "}
              Staticcall (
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
                  ? "click 'Verify Tuple on Chain EVM' above"
                  : String(evmVerifyState.valid)}
              </span>
            </div>
            {evmVerifyState.valid !== null && (
              <div className="mono mt-1 text-[11px] break-all text-[#e0e0ce]/85 tabular-nums">
                {evmVerifyState.error
                  ? `Rejected: ${evmVerifyState.error} (${evmVerifyState.elapsedMs}ms)`
                  : `Return Word: ${evmVerifyState.rawWord} (${evmVerifyState.elapsedMs}ms)`}
              </div>
            )}
          </div>
        </div>

        {/* Editable Cryptographic Inputs */}
        <div className="grid grid-cols-1 gap-3 text-xs">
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
      </section>

      {/* Section 2: Live On-Chain Bytecode & Receipt Verifier */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="console-chassis overflow-hidden lg:col-span-7">
          <div className="flex items-center justify-between border-b border-[#e0e0ce]/16 bg-[#000000] px-5 py-3.5">
            <div>
              <h2 className="font-display text-xl font-normal text-[#e0e0ce]">
                Live RPC Contract &amp; Platform Integration Verifier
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
                      <td className="px-4 py-2.5 font-semibold text-[#e0e0ce]">
                        {row.label}
                      </td>
                      <td className="mono px-4 py-2.5 tabular-nums">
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
                      <td className="px-4 py-2.5 text-[#e0e0ce]/80">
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
        </section>

        {/* Transaction Receipt & Abelian Finality Lookup */}
        <section className="console-chassis flex flex-col gap-3.5 p-5 lg:col-span-5">
          <div>
            <h2 className="font-display text-xl font-normal text-[#e0e0ce]">
              Receipt &amp; Abelian Finality Inspector
            </h2>
            <p className="mt-0.5 text-xs text-[#e0e0ce]/72">
              Paste any Chain {net.chain.id} transaction hash to re-read its
              receipt, gas cost, log count, and{" "}
              <code className="mono text-[#f2af29]">
                zkevm_verifiedBatchNumber
              </code>{" "}
              Abelian L1 settlement status directly from RPC.
            </p>
          </div>

          <div className="flex gap-2">
            <input
              type="text"
              placeholder="0x... transaction hash"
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
              {txResult?.busy ? "Reading..." : "Verify"}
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
                      {shortHex(txResult.to, 8, 6)} · {txResult.logCount} events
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
                        Open in Aevum Explorer <ExternalLinkIcon size={11} />
                      </a>
                    </div>
                  )}
                </dl>
              ) : (
                <span>{txResult.error}</span>
              )}
            </div>
          )}

          <div className="console-track mt-auto p-3.5 text-xs text-[#e0e0ce]/76">
            <div className="font-bold text-[#f2af29]">
              ERC-4337 Bundler Integration Notes (Aevum Chain 44005)
            </div>
            <ul className="mt-1.5 flex list-disc flex-col gap-1 pl-4">
              <li>
                Pre-deploy Kernel v3.1 account via{" "}
                <code className="mono text-[#e0e0ce]">KernelFactory</code> tx
                when <code className="mono text-[#e0e0ce]">getCode == 0x</code>{" "}
                so <code className="mono text-[#e0e0ce]">UserOperation</code>{" "}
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
        </section>
      </div>

      {/* Section 3: Copy-Pasteable HTTP x402 curl & @qlear/mcp Config */}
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
    </main>
  );
}
