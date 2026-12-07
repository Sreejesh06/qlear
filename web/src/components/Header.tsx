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
import { InsetButton } from "./ui/inset-button";
import { SegmentedToggleButton } from "./ui/segmented-toggle-button";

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
    isConnected &&
    chainId !== undefined &&
    chainId !== net.chain.id &&
    !switchingTo;

  const modeBadge: SemanticStatus =
    net.key === "fork"
      ? "Local Fork 440050"
      : relayStatus.enabled || (isConnected && chainId === AEVUM_CHAIN_ID)
        ? "Live Chain 44005"
        : "Read-Only RPC Inspection";

  const tusd8Href = explorerAddressUrl(
    deployments.tusd8 ?? TUSD8_ADDRESS,
    AEVUM_CHAIN_ID,
  );

  const activeNetIdx = Math.max(
    0,
    availableNetworks.findIndex((item) => item.key === net.key),
  );

  return (
    <header className="border-b border-[#e0e0ce]/16 bg-[#000000] text-[#e0e0ce]">
      {/* Primary Command Bar */}
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 md:px-6">
        <div className="flex items-center gap-7">
          <Link
            href="/"
            className="flex items-center gap-3 text-[#e0e0ce] no-underline"
          >
            <span
              className="flex h-8 w-8 items-center justify-center rounded-md border border-[#f2af29] bg-[#000000] font-mono text-xs font-bold text-[#e0e0ce] shadow-[inset_0_0_0_1px_rgba(242,175,41,0.2)]"
              aria-hidden="true"
            >
              Q8
            </span>
            <div className="flex flex-col">
              <span className="font-display text-2xl leading-none font-normal tracking-tight text-[#e0e0ce]">
                Qlear
              </span>
              <span className="mt-0.5 font-mono text-[10px] tracking-wider text-[#e0e0ce]/60 uppercase">
                SLA Clearing &amp; PQC Treasury
              </span>
            </div>
          </Link>

          <nav
            aria-label="Primary navigation"
            className="hidden items-center gap-1 lg:flex"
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
                  className={`border-b-2 px-3 py-2 text-sm font-medium no-underline transition-colors ${
                    active
                      ? "border-[#f2af29] font-semibold text-[#e0e0ce]"
                      : "border-transparent text-[#e0e0ce]/70 hover:border-[#e0e0ce]/25 hover:text-[#e0e0ce]"
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {availableNetworks.length > 1 ? (
            <SegmentedToggleButton
              aria-label="Target Aevum network"
              options={availableNetworks.map((n) => n.shortLabel)}
              activeIndex={activeNetIdx}
              disabled={Boolean(switchingTo)}
              onChange={(idx) => {
                const target = availableNetworks[idx];
                if (target) void selectNetwork(target.key);
              }}
            />
          ) : (
            <span className="hidden rounded-lg border border-[#e0e0ce]/18 bg-[#141414] px-3 py-1.5 font-mono text-xs font-semibold text-[#f2af29] tabular-nums md:inline-flex">
              {net.shortLabel} · 44005
            </span>
          )}
          <ConnectWalletButton />
        </div>
      </div>

      {/* Mobile / Tablet Navigation Strip */}
      <nav
        aria-label="Mobile navigation"
        className="flex gap-2 overflow-x-auto border-t border-[#e0e0ce]/12 bg-[#000000] px-4 py-2 lg:hidden"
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
              className={`border-b-2 px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap no-underline ${
                active
                  ? "border-[#f2af29] text-[#f2af29]"
                  : "border-transparent text-[#e0e0ce]/72 hover:text-[#e0e0ce]"
              }`}
            >
              {item.label}
            </Link>
          );
        })}
      </nav>

      {/* Live Network & Abelian ZK-Finality Telemetry Strip */}
      <div className="border-t border-[#e0e0ce]/14 bg-[#141414]">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-6 gap-y-1.5 px-4 py-2 text-xs text-[#e0e0ce]/74 md:px-6">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <StatusPill status={modeBadge} />
            <span className="mono tabular-nums">
              Network:{" "}
              <strong className="text-[#e0e0ce]">
                {net.chain.id} ({net.hexChainId})
              </strong>
            </span>
            <span className="mono tabular-nums">
              Block:{" "}
              <strong className="text-[#e0e0ce]">
                {telemetry.blockNumber !== null
                  ? telemetry.blockNumber.toLocaleString("en-US")
                  : "syncing..."}
              </strong>
            </span>
            <span className="mono inline-flex items-center gap-1 tabular-nums">
              tUSD8 (6 dec):{" "}
              {tusd8Href ? (
                <a
                  href={tusd8Href}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-0.5 font-semibold text-[#f2af29] underline decoration-[#f2af29]/55 underline-offset-2 hover:decoration-[#f2af29]"
                >
                  {shortHex(deployments.tusd8 ?? TUSD8_ADDRESS, 6, 4)}
                  <ExternalLinkIcon size={11} />
                </a>
              ) : (
                <strong className="text-[#e0e0ce]">
                  {shortHex(deployments.tusd8 ?? TUSD8_ADDRESS, 6, 4)}
                </strong>
              )}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="mono tabular-nums">
              Virtual Batch:{" "}
              <strong className="text-[#e0e0ce]">
                {telemetry.virtualBatch !== null
                  ? `#${telemetry.virtualBatch.toLocaleString("en-US")}`
                  : "—"}
              </strong>
            </span>
            <span className="mono tabular-nums">
              Abelian ZK-Verified Batch:{" "}
              <strong className="text-[#f2af29]">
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
          className="border-t border-[#f2af29]/45 bg-[#141414] px-4 py-2 text-xs text-[#e0e0ce]"
        >
          <div className="mx-auto max-w-7xl">
            Confirm chain switch to{" "}
            <strong className="mono text-[#f2af29]">
              {switchingTo.label} ({switchingTo.hexChainId})
            </strong>{" "}
            in your browser wallet.
          </div>
        </div>
      )}

      {switchError && !switchingTo && (
        <div
          role="alert"
          className="border-t border-[#ad343e] bg-[#ad343e]/25 px-4 py-2 text-xs text-[#e0e0ce]"
        >
          <div className="mx-auto max-w-7xl">{switchError}</div>
        </div>
      )}

      {wrongWalletChain && (
        <div
          role="alert"
          className="border-t border-[#ad343e] bg-[#ad343e] px-4 py-2 text-xs text-[#e0e0ce]"
        >
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2">
            <span>
              Connected wallet is on Chain{" "}
              <strong className="mono tabular-nums">{chainId}</strong>, while
              console is set to{" "}
              <strong className="mono tabular-nums">
                {net.label} ({net.hexChainId})
              </strong>
              .
            </span>
            <InsetButton
              variant="parchment"
              size="sm"
              onClick={() => void selectNetwork(net.key)}
            >
              Switch Wallet to {net.shortLabel}
            </InsetButton>
          </div>
        </div>
      )}
    </header>
  );
}
