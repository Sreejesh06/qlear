"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAccount } from "wagmi";
import {
  AEVUM_CHAIN_ID,
  TUSD8_ADDRESS,
  explorerAddressUrl,
  shortHex,
} from "@/lib/chains";
import { useNetwork } from "@/lib/network";
import { ConnectWalletButton } from "./ConnectWalletButton";
import { ExternalLinkIcon } from "./Icons";
import { StatusPill, type SemanticStatus } from "./StatusPill";

const NAV_ITEMS = [
  { href: "/", label: "Overview & Judge Theatre" },
  { href: "/notes", label: "SLA Notes & Factoring" },
  { href: "/treasury", label: "Hybrid PQC Treasury" },
  { href: "/developers", label: "Verifier & Docs" },
];

export function Header() {
  const pathname = usePathname();
  const {
    net,
    availableNetworks,
    deployments,
    telemetry,
    relayStatus,
    switchingTo,
    switchError,
    selectNetwork,
  } = useNetwork();
  const { isConnected, chainId } = useAccount();

  const wrongWalletChain =
    isConnected && chainId !== undefined && chainId !== net.chain.id && !switchingTo;

  const modeBadge: SemanticStatus =
    net.key === "fork"
      ? "Local Fork 440050"
      : relayStatus.enabled || (isConnected && chainId === AEVUM_CHAIN_ID)
        ? "Live Chain 44005"
        : "Read-Only RPC Inspection";

  const tusd8Href = explorerAddressUrl(deployments.tusd8 ?? TUSD8_ADDRESS, AEVUM_CHAIN_ID);

  return (
    <header className="border-b border-slate-200 bg-white">
      {/* Primary Navigation Row */}
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <div className="flex items-center gap-6">
          <Link
            href="/"
            className="flex items-center gap-2.5 text-slate-950 no-underline"
          >
            <span
              className="flex h-7 w-7 items-center justify-center rounded-md bg-slate-900 font-mono text-xs font-bold text-white"
              aria-hidden="true"
            >
              Q8
            </span>
            <div className="flex flex-col">
              <span className="text-base font-bold leading-none tracking-tight">
                Qlear
              </span>
              <span className="text-[11px] font-medium text-slate-500">
                SLA Clearing &amp; PQC Treasury
              </span>
            </div>
          </Link>

          <nav
            aria-label="Primary navigation"
            className="hidden lg:flex items-center gap-1"
          >
            {NAV_ITEMS.map((item) => {
              const active =
                item.href === "/"
                  ? pathname === "/"
                  : pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={`rounded-md px-3 py-1.5 text-sm font-medium no-underline transition-colors ${
                    active
                      ? "bg-slate-100 text-slate-950 font-semibold"
                      : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {availableNetworks.length > 1 && (
            <div
              role="radiogroup"
              aria-label="Target Aevum network"
              className="inline-flex rounded-lg border border-slate-300 bg-slate-100 p-0.5"
            >
              {availableNetworks.map((item) => {
                const checked = item.key === net.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    role="radio"
                    aria-checked={checked}
                    disabled={Boolean(switchingTo)}
                    onClick={() => void selectNetwork(item.key)}
                    className={`rounded-md px-2.5 py-1 text-xs font-semibold cursor-pointer transition-colors ${
                      checked
                        ? "bg-white text-slate-950 shadow-xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    {item.shortLabel}
                  </button>
                );
              })}
            </div>
          )}
          <ConnectWalletButton />
        </div>
      </div>

      {/* Mobile / Tablet Navigation Bar */}
      <nav
        aria-label="Mobile navigation"
        className="flex lg:hidden overflow-x-auto border-t border-slate-100 px-4 py-2 gap-1.5"
      >
        {NAV_ITEMS.map((item) => {
          const active =
            item.href === "/"
              ? pathname === "/"
              : pathname.startsWith(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={`whitespace-nowrap rounded-md px-2.5 py-1.5 text-xs font-semibold no-underline ${
                active
                  ? "bg-slate-900 text-white"
                  : "bg-slate-100 text-slate-700"
              }`}
            >
              {item.label}
            </Link>
          );
        })}
      </nav>

      {/* Live Network & Abelian ZK-Finality Telemetry Bar */}
      <div className="border-t border-slate-200 bg-slate-50">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-6 gap-y-1.5 px-4 py-2 text-xs text-slate-600 sm:px-6">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <StatusPill status={modeBadge} />
            <span className="mono tabular-nums">
              Network:{" "}
              <strong className="text-slate-900">
                {net.chain.id} ({net.hexChainId})
              </strong>
            </span>
            <span className="mono tabular-nums">
              Block:{" "}
              <strong className="text-slate-900">
                {telemetry.blockNumber !== null
                  ? telemetry.blockNumber.toLocaleString("en-US")
                  : "syncing..."}
              </strong>
            </span>
            <span className="mono tabular-nums inline-flex items-center gap-1">
              tUSD8 (6 dec):{" "}
              {tusd8Href ? (
                <a
                  href={tusd8Href}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-0.5 font-semibold text-blue-700 hover:underline"
                >
                  {shortHex(deployments.tusd8 ?? TUSD8_ADDRESS, 6, 4)}
                  <ExternalLinkIcon size={11} />
                </a>
              ) : (
                <strong className="text-slate-900">
                  {shortHex(deployments.tusd8 ?? TUSD8_ADDRESS, 6, 4)}
                </strong>
              )}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="mono tabular-nums">
              Virtual Batch:{" "}
              <strong className="text-slate-900">
                {telemetry.virtualBatch !== null
                  ? `#${telemetry.virtualBatch.toLocaleString("en-US")}`
                  : "—"}
              </strong>
            </span>
            <span className="mono tabular-nums">
              Abelian ZK-Verified Batch:{" "}
              <strong className="text-emerald-800">
                {telemetry.verifiedBatch !== null
                  ? `#${telemetry.verifiedBatch.toLocaleString("en-US")}`
                  : "—"}
              </strong>
            </span>
          </div>
        </div>
      </div>

      {/* Wallet Switch Alerts */}
      {switchingTo && (
        <div
          role="status"
          className="border-t border-blue-200 bg-blue-50 px-4 py-2 text-xs text-blue-900"
        >
          <div className="mx-auto max-w-7xl">
            Confirm chain switch to{" "}
            <strong className="mono">
              {switchingTo.label} ({switchingTo.hexChainId})
            </strong>{" "}
            in your browser wallet.
          </div>
        </div>
      )}

      {switchError && !switchingTo && (
        <div
          role="alert"
          className="border-t border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900"
        >
          <div className="mx-auto max-w-7xl">{switchError}</div>
        </div>
      )}

      {wrongWalletChain && (
        <div
          role="alert"
          className="border-t border-amber-300 bg-amber-50 px-4 py-2 text-xs text-amber-950"
        >
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2">
            <span>
              Connected wallet is on Chain{" "}
              <strong className="mono tabular-nums">{chainId}</strong>, while console is set to{" "}
              <strong className="mono tabular-nums">
                {net.label} ({net.hexChainId})
              </strong>
              .
            </span>
            <button
              type="button"
              className="btn-secondary min-h-7 px-2.5 py-1 text-xs"
              onClick={() => void selectNetwork(net.key)}
            >
              Switch Wallet to {net.shortLabel}
            </button>
          </div>
        </div>
      )}
    </header>
  );
}
