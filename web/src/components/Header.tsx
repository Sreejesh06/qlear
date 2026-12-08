"use client";

import { Menu, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { useAccount } from "wagmi";
import { useNetwork } from "@/lib/network";
import { ConnectWalletButton } from "./ConnectWalletButton";

export const NAV_ITEMS = [
  { href: "/", label: "Home" },
  { href: "/notes", label: "Invoices" },
  { href: "/treasury", label: "Vault" },
  { href: "/developers", label: "Developers" },
] as const;

export const CONSOLE_STAGES = [
  { step: "01", href: "/", label: "Home" },
  { step: "02", href: "/notes", label: "Invoices" },
  { step: "03", href: "/treasury", label: "Vault" },
  { step: "04", href: "/developers", label: "Developers" },
] as const;

export function Header() {
  const pathname = usePathname();
  const {
    net,
    availableNetworks,
    switchingTo,
    switchError,
    selectNetwork,
  } = useNetwork();
  const { isConnected, chainId } = useAccount();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [pathname]);

  const wrongWalletChain =
    isConnected &&
    chainId !== undefined &&
    chainId !== net.chain.id &&
    !switchingTo;

  return (
    <header className="sticky top-0 z-40 px-4 pt-4">
      <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 rounded-full border border-white/12 bg-[#0d0924]/72 px-4 py-2 shadow-[0_18px_48px_rgba(4,3,12,0.55)] backdrop-blur-xl">
        {/* Left: Crisp Geometric Mark + Wordmark */}
        <Link
          href="/"
          className="inline-flex items-center gap-2.5 text-white no-underline"
        >
          <span
            aria-hidden="true"
            className="flex h-8 w-8 items-center justify-center rounded-full border border-white/15 bg-[linear-gradient(169deg,#5c6cf6_0%,#a371f4_100%)] shadow-[0_4px_14px_rgba(92,108,246,0.38)]"
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              aria-hidden="true"
            >
              <path
                d="M12 3.5L19.5 7.8V16.2L12 20.5L4.5 16.2V7.8L12 3.5Z"
                stroke="#ffffff"
                strokeWidth="2.1"
                strokeLinejoin="round"
              />
              <circle cx="12" cy="12" r="2.4" fill="#ffffff" />
            </svg>
          </span>
          <span className="font-display text-lg font-bold tracking-[-0.025em] text-white">
            Qlear
          </span>
        </Link>

        {/* Center: 4 Plain-English Navigation Links */}
        <nav
          aria-label="Primary navigation"
          className="hidden items-center gap-1 md:flex"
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
                className={`rounded-full px-3.5 py-1.5 font-sans text-sm font-medium no-underline transition-colors ${
                  active
                    ? "bg-white/[0.1] font-semibold text-white"
                    : "text-white/70 hover:bg-white/[0.05] hover:text-white"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        {/* Right: Compact Network Pill + Crisp White Connect Wallet Pill + Mobile Toggle */}
        <div className="flex items-center gap-2">
          {availableNetworks.length > 1 ? (
            <div
              role="group"
              aria-label="Select network mode"
              className="hidden items-center rounded-full border border-white/10 bg-white/[0.04] p-0.5 text-xs font-semibold sm:inline-flex"
            >
              {availableNetworks.map((item) => {
                const isSelected = item.key === net.key;
                const label = item.key === "fork" ? "Sandbox" : "Testnet";
                return (
                  <button
                    key={item.key}
                    type="button"
                    disabled={Boolean(switchingTo)}
                    onClick={() => void selectNetwork(item.key)}
                    aria-pressed={isSelected}
                    className={`cursor-pointer rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                      isSelected
                        ? "bg-white/[0.14] text-white"
                        : "text-white/55 hover:text-white"
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          ) : (
            <span className="hidden items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.05] px-3 py-1 font-sans text-xs font-semibold text-white/80 sm:inline-flex">
              <span
                className="h-1.5 w-1.5 rounded-full bg-[#34d399]"
                aria-hidden="true"
              />
              <span>Testnet</span>
            </span>
          )}

          <ConnectWalletButton />

          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            aria-expanded={mobileMenuOpen}
            aria-label={mobileMenuOpen ? "Close menu" : "Open menu"}
            className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-white/12 bg-white/[0.06] text-white transition-colors hover:bg-white/[0.12] md:hidden"
          >
            {mobileMenuOpen ? <X size={16} /> : <Menu size={16} />}
          </button>
        </div>
      </div>

      {/* Clean Mobile Slide-Down Pill Menu */}
      {mobileMenuOpen && (
        <div className="mx-auto mt-2 max-w-5xl rounded-[24px] border border-white/12 bg-[#0f0c1a]/96 p-4 shadow-[0_20px_50px_rgba(0,0,0,0.65)] backdrop-blur-xl md:hidden">
          <nav aria-label="Mobile navigation" className="flex flex-col gap-1">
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
                  className={`rounded-2xl px-4 py-2.5 font-sans text-sm font-semibold no-underline transition-colors ${
                    active
                      ? "bg-white/[0.1] text-white"
                      : "text-white/72 hover:bg-white/[0.05] hover:text-white"
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>

          {availableNetworks.length > 1 && (
            <div className="mt-3 flex items-center justify-between border-t border-white/10 pt-3">
              <span className="text-xs font-medium text-white/55">
                Environment
              </span>
              <div className="inline-flex items-center rounded-full border border-white/10 bg-white/[0.04] p-0.5">
                {availableNetworks.map((item) => {
                  const isSelected = item.key === net.key;
                  const label = item.key === "fork" ? "Sandbox" : "Testnet";
                  return (
                    <button
                      key={item.key}
                      type="button"
                      disabled={Boolean(switchingTo)}
                      onClick={() => void selectNetwork(item.key)}
                      aria-pressed={isSelected}
                      className={`cursor-pointer rounded-full px-3 py-1 text-xs font-semibold ${
                        isSelected
                          ? "bg-white text-[#06050a]"
                          : "text-white/65"
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Compact Wallet Switch Notices (Shown Only During Wallet Action / Chain Mismatch) */}
      {switchingTo && (
        <div
          role="status"
          className="mx-auto mt-2 max-w-5xl rounded-full border border-white/12 bg-[#0f0c1a]/95 px-4 py-2 text-center text-xs text-white/80 backdrop-blur-xl"
        >
          Confirm network switch to{" "}
          <strong className="text-white">{switchingTo.label}</strong> in your
          browser wallet.
        </div>
      )}

      {switchError && !switchingTo && (
        <div
          role="alert"
          className="mx-auto mt-2 max-w-5xl rounded-full border border-[#fb7185]/30 bg-[#fb7185]/14 px-4 py-2 text-center text-xs text-[#fb7185] backdrop-blur-xl"
        >
          {switchError}
        </div>
      )}

      {wrongWalletChain && (
        <div
          role="alert"
          className="mx-auto mt-2 flex max-w-5xl flex-wrap items-center justify-between gap-2 rounded-full border border-[#fb7185]/30 bg-[#0f0c1a]/95 px-4 py-2 text-xs text-white/85 backdrop-blur-xl"
        >
          <span>
            Your wallet is on another network. Switch to{" "}
            <strong className="text-white">
              {net.key === "fork" ? "Local Sandbox" : "QDay Aevum Testnet"}
            </strong>{" "}
            to sign directly.
          </span>
          <button
            type="button"
            onClick={() => void selectNetwork(net.key)}
            className="btn-pill-white px-3.5 py-1 text-xs"
          >
            Switch Network
          </button>
        </div>
      )}
    </header>
  );
}
