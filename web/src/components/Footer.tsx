import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import {
  AEVUM_CHAIN_ID,
  DEFAULT_AEVUM_DEPLOYMENTS,
  OFFICIAL_MLDSA65_VERIFIER,
  TUSD8_ADDRESS,
  explorerAddressUrl,
  shortHex,
} from "@/lib/chains";

const VERIFIED_CONTRACTS = [
  { label: "Escrow Invoices (QlearSLANote)", address: DEFAULT_AEVUM_DEPLOYMENTS.slaNote },
  { label: "Smart Vault (QlearHybridTreasury)", address: DEFAULT_AEVUM_DEPLOYMENTS.treasury },
  { label: "Delivery Verifier (QlearERC8004Registry)", address: DEFAULT_AEVUM_DEPLOYMENTS.erc8004Registry },
  { label: "Invoice Vault Registry (ERC-6551)", address: DEFAULT_AEVUM_DEPLOYMENTS.erc6551Registry },
  { label: "Invoice Vault Account", address: DEFAULT_AEVUM_DEPLOYMENTS.noteAccountImpl },
  { label: "Quantum Seal Adapter", address: DEFAULT_AEVUM_DEPLOYMENTS.pqcVerifier },
  { label: "Personal Vault Factory", address: DEFAULT_AEVUM_DEPLOYMENTS.treasuryFactory },
] as const;

export function Footer() {
  const tusd8Url = explorerAddressUrl(TUSD8_ADDRESS, AEVUM_CHAIN_ID);
  const pqcUrl = explorerAddressUrl(OFFICIAL_MLDSA65_VERIFIER, AEVUM_CHAIN_ID);

  return (
    <footer className="mt-20 border-t border-white/8 bg-[#06050a] py-14 text-sm text-white/60">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <div className="grid grid-cols-1 gap-10 md:grid-cols-12">
          {/* Brand Column */}
          <div className="md:col-span-4">
            <Link
              href="/"
              className="inline-flex items-center gap-2.5 text-white no-underline"
            >
              <span
                aria-hidden="true"
                className="flex h-7 w-7 items-center justify-center rounded-full bg-[linear-gradient(169deg,#5c6cf6_0%,#a371f4_100%)]"
              >
                <span className="h-2.5 w-2.5 rounded-full bg-white" />
              </span>
              <span className="font-display text-lg font-bold tracking-[-0.025em] text-white">
                Qlear
              </span>
            </Link>
            <p className="mt-3 max-w-xs text-sm leading-relaxed text-white/55">
              Automatic escrow, instant delivery verification, early invoice
              cashout, and quantum-safe vault protection for AI and API
              payments.
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-2 text-xs text-white/46">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.03] px-3 py-1">
                <span className="h-1.5 w-1.5 rounded-full bg-[#34d399]" />
                Live on QDay Aevum (44005)
              </span>
            </div>
          </div>

          {/* Product Navigation */}
          <div className="md:col-span-3">
            <div className="text-xs font-semibold tracking-wider text-white/46 uppercase">
              Product
            </div>
            <ul className="mt-3 flex list-none flex-col gap-2.5 p-0">
              <li>
                <Link
                  href="/"
                  className="text-sm text-white/72 no-underline transition-colors hover:text-white"
                >
                  Home &amp; 1-Click Demo
                </Link>
              </li>
              <li>
                <Link
                  href="/notes"
                  className="text-sm text-white/72 no-underline transition-colors hover:text-white"
                >
                  Invoices &amp; Early Cashout
                </Link>
              </li>
              <li>
                <Link
                  href="/treasury"
                  className="text-sm text-white/72 no-underline transition-colors hover:text-white"
                >
                  Vault &amp; Spend Limits
                </Link>
              </li>
              <li>
                <Link
                  href="/developers"
                  className="text-sm text-white/72 no-underline transition-colors hover:text-white"
                >
                  Developers &amp; Proof
                </Link>
              </li>
            </ul>
          </div>

          {/* 7 Verified Contracts on Blockscout */}
          <div className="md:col-span-5">
            <div className="text-xs font-semibold tracking-wider text-white/46 uppercase">
              7 Verified Contracts on QDay Aevum Explorer
            </div>
            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {VERIFIED_CONTRACTS.map((item) => {
                const url = item.address
                  ? explorerAddressUrl(item.address, AEVUM_CHAIN_ID)
                  : null;
                return (
                  <a
                    key={item.label}
                    href={url ? `${url}#code` : "#"}
                    target="_blank"
                    rel="noreferrer"
                    className="group flex items-center justify-between gap-2 rounded-xl border border-white/8 bg-[#0f0c1a] px-3 py-2 text-xs text-white/75 no-underline transition-colors hover:border-white/18 hover:text-white"
                  >
                    <span className="truncate font-medium">{item.label}</span>
                    <span className="mono inline-flex shrink-0 items-center gap-0.5 text-[11px] text-white/46 group-hover:text-white">
                      {shortHex(item.address, 4, 4)}
                      <ArrowUpRight size={11} aria-hidden="true" />
                    </span>
                  </a>
                );
              })}

              {pqcUrl && (
                <a
                  href={pqcUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="group flex items-center justify-between gap-2 rounded-xl border border-white/8 bg-[#0f0c1a] px-3 py-2 text-xs text-white/75 no-underline transition-colors hover:border-white/18 hover:text-white"
                >
                  <span className="truncate font-medium">
                    FIPS 204 ML-DSA-65 Verifier
                  </span>
                  <span className="mono inline-flex shrink-0 items-center gap-0.5 text-[11px] text-white/46 group-hover:text-white">
                    {shortHex(OFFICIAL_MLDSA65_VERIFIER, 4, 4)}
                    <ArrowUpRight size={11} aria-hidden="true" />
                  </span>
                </a>
              )}
            </div>
          </div>
        </div>

        <div className="mt-10 flex flex-wrap items-center justify-between gap-3 border-t border-white/8 pt-6 text-xs text-white/46">
          <span>
            Qlear · Programmable Escrow &amp; Quantum-Safe Vault on QDay Aevum
          </span>
          <div className="flex flex-wrap items-center gap-4">
            {tusd8Url && (
              <a
                href={tusd8Url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-white/55 no-underline hover:text-white"
              >
                <span>Settlement Token: tUSD8 (6 decimals)</span>
                <ArrowUpRight size={12} aria-hidden="true" />
              </a>
            )}
          </div>
        </div>
      </div>
    </footer>
  );
}
