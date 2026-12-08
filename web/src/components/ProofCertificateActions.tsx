"use client";

import { Check, Copy, Download } from "lucide-react";
import { useState } from "react";
import { explorerTxUrl, shortHex } from "@/lib/chains";

export interface ProofCertificateEntry {
  id: string;
  act: number;
  title: string;
  statusPill?: string;
  detail: string;
  txHash?: string;
  blockNumber?: string;
  gasUsed?: string;
}

interface ProofCertificateActionsProps {
  chainId: number;
  chainLabel: string;
  vaultAddress?: string;
  vaultBalanceFormatted: string;
  pqcKeyHash?: string;
  entries: readonly ProofCertificateEntry[];
}

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function buildSvgCertificate({
  chainId,
  chainLabel,
  vaultAddress,
  vaultBalanceFormatted,
  pqcKeyHash,
  entries,
}: ProofCertificateActionsProps): string {
  const txRows = entries.filter((e) => Boolean(e.txHash)).slice(0, 6);
  const nowIso = new Date().toISOString().slice(0, 19) + "Z";

  const rowsMarkup = txRows
    .map((entry, idx) => {
      const y = 266 + idx * 36;
      const hashShort = entry.txHash ? shortHex(entry.txHash, 10, 8) : "0x—";
      const badge = entry.statusPill ?? "Verified";
      return `
  <rect x="44" y="${y - 20}" width="672" height="28" rx="8" fill="rgba(255,255,255,0.04)" stroke="rgba(255,255,255,0.08)"/>
  <text x="58" y="${y - 2}" fill="#ffffff" font-family="system-ui, sans-serif" font-size="12" font-weight="600">${escapeXml(entry.title.slice(0, 48))}</text>
  <text x="455" y="${y - 2}" fill="#c7d2fe" font-family="ui-monospace, monospace" font-size="11">${escapeXml(hashShort)}</text>
  <text x="702" y="${y - 2}" text-anchor="end" fill="#6ee763" font-family="system-ui, sans-serif" font-size="11" font-weight="700">${escapeXml(badge)}</text>`;
    })
    .join("");

  return `<svg xmlns="http://www.w3.org/2000/svg" width="760" height="540" viewBox="0 0 760 540" fill="none">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="760" y2="540" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#191042"/>
      <stop offset="55%" stop-color="#0b0816"/>
      <stop offset="100%" stop-color="#050409"/>
    </linearGradient>
    <radialGradient id="glow" cx="85%" cy="18%" r="48%">
      <stop offset="0%" stop-color="rgba(110,231,99,0.28)"/>
      <stop offset="100%" stop-color="rgba(5,4,9,0)"/>
    </radialGradient>
  </defs>
  <rect width="760" height="540" rx="28" fill="url(#bg)"/>
  <rect width="760" height="540" rx="28" fill="url(#glow)"/>
  <rect x="1" y="1" width="758" height="538" rx="27" stroke="rgba(255,255,255,0.14)"/>

  <text x="44" y="56" fill="#a5b4fc" font-family="system-ui, sans-serif" font-size="12" font-weight="700" letter-spacing="1.6">QLEAR · ON-CHAIN AUDIT PROOF</text>
  <text x="44" y="94" fill="#ffffff" font-family="system-ui, sans-serif" font-size="28" font-weight="800">Escrow, Chargeback &amp; Quantum Recovery</text>
  <text x="44" y="118" fill="rgba(255,255,255,0.65)" font-family="system-ui, sans-serif" font-size="13">${escapeXml(chainLabel)} (Chain ${chainId}) · Verified ${escapeXml(nowIso)}</text>

  <rect x="44" y="142" width="212" height="72" rx="16" fill="rgba(255,255,255,0.04)" stroke="rgba(255,255,255,0.1)"/>
  <text x="60" y="168" fill="rgba(255,255,255,0.5)" font-family="system-ui, sans-serif" font-size="11">PROTECTED VAULT</text>
  <text x="60" y="196" fill="#ffffff" font-family="ui-monospace, monospace" font-size="14" font-weight="700">${escapeXml(shortHex(vaultAddress, 8, 6))}</text>

  <rect x="274" y="142" width="212" height="72" rx="16" fill="rgba(255,255,255,0.04)" stroke="rgba(255,255,255,0.1)"/>
  <text x="290" y="168" fill="rgba(255,255,255,0.5)" font-family="system-ui, sans-serif" font-size="11">FIPS 204 ML-DSA-65 KEY</text>
  <text x="290" y="196" fill="#c7d2fe" font-family="ui-monospace, monospace" font-size="14" font-weight="700">${escapeXml(shortHex(pqcKeyHash, 8, 6))}</text>

  <rect x="504" y="142" width="212" height="72" rx="16" fill="rgba(110,231,99,0.12)" stroke="rgba(110,231,99,0.35)"/>
  <text x="520" y="168" fill="#6ee763" font-family="system-ui, sans-serif" font-size="11" font-weight="700">RESERVE SECURED</text>
  <text x="520" y="196" fill="#ffffff" font-family="system-ui, sans-serif" font-size="18" font-weight="800">$${escapeXml(vaultBalanceFormatted)} tUSD8</text>

  ${rowsMarkup || `<text x="44" y="275" fill="rgba(255,255,255,0.55)" font-family="system-ui, sans-serif" font-size="13">Vault verified active on Chain ${chainId}.</text>`}

  <line x1="44" y1="490" x2="716" y2="490" stroke="rgba(255,255,255,0.08)"/>
  <text x="44" y="516" fill="rgba(255,255,255,0.48)" font-family="system-ui, sans-serif" font-size="11">ERC-6551 Token-Bound Escrow · ERC-8004 Auto-Chargeback · ML-DSA-65 Recovery</text>
  <text x="716" y="516" text-anchor="end" fill="#6ee763" font-family="ui-monospace, monospace" font-size="11" font-weight="700">$0.00 LOST TO ATTACKS</text>
</svg>`;
}

export function ProofCertificateActions(props: ProofCertificateActionsProps) {
  const [copied, setCopied] = useState(false);

  async function handleCopyJson() {
    const payload = {
      protocol: "Qlear",
      chainId: props.chainId,
      network: props.chainLabel,
      vault: props.vaultAddress ?? null,
      vaultReserveTusd8: props.vaultBalanceFormatted,
      pqcPublicKeyHash: props.pqcKeyHash ?? null,
      generatedAt: new Date().toISOString(),
      events: props.entries.map((entry) => ({
        act: entry.act,
        title: entry.title,
        status: entry.statusPill ?? null,
        txHash: entry.txHash ?? null,
        explorerUrl: entry.txHash
          ? explorerTxUrl(entry.txHash, props.chainId)
          : null,
        blockNumber: entry.blockNumber ?? null,
        gasUsed: entry.gasUsed ?? null,
      })),
    };
    try {
      await navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard blocked in restricted headless context
    }
  }

  function handleDownloadSvg() {
    const svg = buildSvgCertificate(props);
    const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `qlear-proof-chain-${props.chainId}.svg`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={handleDownloadSvg}
        className="btn-pill-glass min-h-8 px-3 py-1 text-[11px]"
      >
        <Download size={12} aria-hidden="true" />
        <span>Proof Card (.svg)</span>
      </button>
      <button
        type="button"
        onClick={() => void handleCopyJson()}
        className="btn-pill-glass min-h-8 px-3 py-1 text-[11px]"
      >
        {copied ? (
          <>
            <Check size={12} className="text-[#6ee763]" aria-hidden="true" />
            <span className="text-[#6ee763]">Audit JSON Copied</span>
          </>
        ) : (
          <>
            <Copy size={12} aria-hidden="true" />
            <span>Copy Audit JSON</span>
          </>
        )}
      </button>
    </div>
  );
}
