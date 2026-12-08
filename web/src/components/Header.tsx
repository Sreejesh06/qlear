"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAccount } from "wagmi";
import {
  AEVUM_CHAIN_ID,
  TUSD8_ADDRESS,
  explorerAddressUrl,
} from "@/lib/chains";
import { useNetwork } from "@/lib/network";
import { ConnectWalletButton } from "./ConnectWalletButton";
import { ExternalLinkIcon } from "./Icons";
import { InsetButton } from "./ui/inset-button";
import { SegmentedToggleButton } from "./ui/segmented-toggle-button";

export const CONSOLE_STAGES = [
  { step: "01", href: "/", label: "Pay & Verify" },
  { step: "02", href: "/notes", label: "Invoices & Cashout" },
  { step: "03", href: "/treasury", label: "Vault & Rules" },
  { step: "04", href: "/developers", label: "Proof & SDK" },
] as const;

export const LIFECYCLE_STAGES = [
  { step: "00", href: "/landing", label: "Story" },
  ...CONSOLE_STAGES,
] as const;

export function Header() {
  const pathname = usePathname();
  const {
    net,
    availableNetworks,
    deployments,
    telemetry,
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

  const tusd8Href = explorerAddressUrl(
    deployments.tusd8 ?? TUSD8_ADDRESS,
    AEVUM_CHAIN_ID,
  );

  const activeNetIdx = Math.max(
    0,
    availableNetworks.findIndex((item) => item.key === net.key),
  );

  const networkToggleLabels = availableNetworks.map((n) =>
    n.key === "fork" ? "Local Sandbox" : "Live Testnet",
  );

  const connectedNetworkLabel =
    net.key === "fork"
      ? "Local Sandbox (440050)"
      : "QDay Aevum (44005)";

  return (
    <header className="border-b border-[#e0e0ce]/16 bg-[#000000] text-[#e0e0ce]">
      {/* Row 1: Brand + 4-Stage Guided Product Lifecycle + Network / Wallet */}
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 md:px-6">
        <div className="flex items-center gap-6">
          <Link
            href="/"
            className="flex items-center gap-3 text-[#e0e0ce] no-underline"
          >
            <span
              className="flex h-8 w-8 items-center justify-center rounded-md border border-[#f2af29] bg-[#000000] font-mono text-xs font-bold text-[#e0e0ce]"
              aria-hidden="true"
            >
              Q8
            </span>
            <div className="flex flex-col">
              <span className="font-display text-2xl leading-none font-extrabold tracking-[-0.03em] text-[#e0e0ce]">
                Qlear
              </span>
              <span className="mt-0.5 font-sans text-[11px] font-medium text-[#e0e0ce]/68">
                Escrow &amp; Quantum Vault
              </span>
            </div>
          </Link>

          <nav
            aria-label="Product lifecycle navigation"
            className="hidden items-center gap-1 lg:flex"
          >
            {LIFECYCLE_STAGES.map((item) => {
              const active =
                item.href === "/"
                  ? pathname === "/"
                  : pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2 font-sans text-sm no-underline transition-colors ${
                    active
                      ? "border-[#f2af29] font-bold text-[#e0e0ce]"
                      : "border-transparent font-medium text-[#e0e0ce]/72 hover:border-[#e0e0ce]/25 hover:text-[#e0e0ce]"
                  }`}
                >
                  <span
                    className={`font-mono text-xs font-bold ${
                      active ? "text-[#f2af29]" : "text-[#e0e0ce]/50"
                    }`}
                  >
                    {item.step}
                  </span>
                  <span className="text-[#e0e0ce]/35">·</span>
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {availableNetworks.length > 1 ? (
            <SegmentedToggleButton
              aria-label="Target Aevum network"
              options={networkToggleLabels}
              activeIndex={activeNetIdx}
              disabled={Boolean(switchingTo)}
              onChange={(idx) => {
                const target = availableNetworks[idx];
                if (target) void selectNetwork(target.key);
              }}
            />
          ) : (
            <span className="hidden items-center gap-1.5 rounded-lg border border-[#e0e0ce]/18 bg-[#141414] px-3 py-1.5 font-sans text-xs font-semibold text-[#e0e0ce] md:inline-flex">
              <span
                className="h-2 w-2 rounded-full bg-[#f2af29]"
                aria-hidden="true"
              />
              <span>Live Testnet</span>
            </span>
          )}
          <ConnectWalletButton />
        </div>
      </div>

      {/* Mobile / Tablet Lifecycle Bar */}
      <nav
        aria-label="Mobile product lifecycle navigation"
        className="flex gap-2 overflow-x-auto border-t border-[#e0e0ce]/12 bg-[#000000] px-4 py-2 lg:hidden"
      >
        {LIFECYCLE_STAGES.map((item) => {
          const active =
            item.href === "/"
              ? pathname === "/"
              : pathname.startsWith(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={`inline-flex items-center gap-1 border-b-2 px-2.5 py-1.5 font-sans text-xs font-semibold whitespace-nowrap no-underline ${
                active
                  ? "border-[#f2af29] text-[#f2af29]"
                  : "border-transparent text-[#e0e0ce]/75 hover:text-[#e0e0ce]"
              }`}
            >
              <span className="font-mono font-bold">{item.step}</span>
              <span>·</span>
              <span>{item.label}</span>
            </Link>
          );
        })}
      </nav>

      {/* Row 2: Calm 3-Indicator Network Telemetry Strip */}
      <div className="border-t border-[#e0e0ce]/14 bg-[#141414]">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-6 gap-y-1.5 px-4 py-2 text-xs text-[#e0e0ce]/76 md:px-6">
          <span className="inline-flex items-center gap-2 font-sans">
            <span
              className="h-2 w-2 shrink-0 rounded-full bg-[#f2af29]"
              aria-hidden="true"
            />
            <span>
              Connected:{" "}
              <strong className="font-semibold text-[#e0e0ce]">
                {connectedNetworkLabel}
              </strong>{" "}
              · Block{" "}
              <strong className="mono font-semibold text-[#e0e0ce] tabular-nums">
                {telemetry.blockNumber !== null
                  ? `#${telemetry.blockNumber.toLocaleString("en-US")}`
                  : "syncing..."}
              </strong>
            </span>
          </span>

          <div className="flex flex-wrap items-center gap-x-6 gap-y-1">
            <span className="inline-flex items-center gap-1 font-sans">
              Asset:{" "}
              {tusd8Href ? (
                <a
                  href={tusd8Href}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-mono font-semibold text-[#f2af29] underline decoration-[#f2af29]/55 underline-offset-2 hover:decoration-[#f2af29]"
                >
                  <span>6-dec tUSD8</span>
                  <ExternalLinkIcon size={11} />
                </a>
              ) : (
                <strong className="mono text-[#e0e0ce]">6-dec tUSD8</strong>
              )}
            </span>

            <span className="font-sans">
              Abelian Finalized Batch{" "}
              <strong className="mono font-semibold text-[#f2af29] tabular-nums">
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
              Qlear is set to{" "}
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
              Switch Wallet to{" "}
              {net.key === "fork" ? "Local Sandbox" : "Live Testnet"}
            </InsetButton>
          </div>
        </div>
      )}
    </header>
  );
}
