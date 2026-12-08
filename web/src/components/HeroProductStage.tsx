"use client";

import { Lock, ShieldCheck, Sparkles, Wifi } from "lucide-react";

export function HeroProductStage({
  vaultBalanceFormatted,
  networkLabel,
}: {
  vaultBalanceFormatted: string;
  networkLabel: string;
}) {
  const [wholePart, decPart = "00"] = vaultBalanceFormatted.split(".");

  return (
    <div
      aria-label="Qlear escrow vault, active escrow card, and quantum shield showcase"
      className="relative mx-auto mt-12 w-full max-w-5xl px-2 pt-4 pb-2 select-none sm:mt-14"
    >
      {/* Dual Luminous Radial Halos Behind the Hardware Stage */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-8 left-[6%] h-72 w-80 rounded-full opacity-80 blur-[84px] sm:h-96 sm:w-[440px]"
        style={{
          background:
            "radial-gradient(circle, rgba(99,91,255,0.68) 0%, rgba(139,92,246,0.34) 52%, rgba(5,4,9,0) 78%)",
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-4 right-[4%] h-72 w-72 rounded-full opacity-85 blur-[82px] sm:h-96 sm:w-96"
        style={{
          background:
            "radial-gradient(circle, rgba(110,231,99,0.62) 0%, rgba(34,197,94,0.28) 52%, rgba(5,4,9,0) 76%)",
        }}
      />

      {/* Layered 3-Plane Stage Container */}
      <div className="relative mx-auto flex min-h-[320px] max-w-4xl items-end justify-center overflow-hidden rounded-b-[28px] border-b border-white/10 pt-2 sm:min-h-[390px]">
        {/* PLANE 1 (CENTERPIECE BACK): Anodized Bezel Vault Command Tablet */}
        <div className="relative z-10 w-[92%] max-w-[650px] rounded-t-[30px] border-2 border-[#7b6ef6]/40 bg-[linear-gradient(180deg,#151624_0%,#0a0b12_38%,#07070c_100%)] p-3 pb-0 shadow-[0_-18px_60px_rgba(88,72,229,0.34),inset_0_1px_1px_rgba(255,255,255,0.28)] sm:rounded-t-[36px] sm:p-4 sm:pb-0">
          <div className="overflow-hidden rounded-t-[22px] border border-white/8 bg-[#0b0c13] px-4 pt-3.5 pb-8 sm:rounded-t-[26px] sm:px-7 sm:pt-4 sm:pb-10">
            {/* Command Top Bar */}
            <div className="flex items-center justify-between border-b border-white/6 pb-3">
              <div className="flex items-center gap-2">
                <span className="flex h-5 w-5 items-center justify-center rounded-md bg-[linear-gradient(169deg,#635bff_0%,#a371f4_100%)]">
                  <span className="h-2 w-2 rounded-full bg-white" />
                </span>
                <span className="mono text-xs font-semibold text-white/80 tabular-nums">
                  ${vaultBalanceFormatted}
                </span>
              </div>

              {/* Colorful Mini Instrument Dock */}
              <div className="flex items-center gap-2">
                <span className="flex h-6 w-6 items-center justify-center rounded-lg border border-[#6ee763]/35 bg-[#6ee763]/14 text-[#6ee763]">
                  <ShieldCheck size={13} />
                </span>
                <span className="flex h-6 w-6 items-center justify-center rounded-lg border border-[#8580ff]/35 bg-[#8580ff]/16 text-[#c7d2fe]">
                  <Sparkles size={13} />
                </span>
                <span className="flex h-6 w-6 items-center justify-center rounded-lg border border-[#fbbf24]/35 bg-[#fbbf24]/14 text-[#fbbf24]">
                  <Lock size={12} />
                </span>
              </div>

              <span className="hidden rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-0.5 text-[10px] font-semibold text-white/60 sm:inline-block">
                {networkLabel}
              </span>
            </div>

            {/* Glowing Multi-Segment Circular Vault Ring Gauge */}
            <div className="relative mx-auto mt-5 flex h-52 w-52 items-center justify-center sm:mt-6 sm:h-64 sm:w-64">
              <svg
                viewBox="0 0 240 240"
                className="h-full w-full -rotate-90"
                aria-hidden="true"
              >
                {/* Base Track */}
                <circle
                  cx="120"
                  cy="120"
                  r="98"
                  fill="none"
                  stroke="rgba(255,255,255,0.07)"
                  strokeWidth="4.5"
                />
                {/* Emerald Verified Settlement Arc */}
                <circle
                  cx="120"
                  cy="120"
                  r="98"
                  fill="none"
                  stroke="#6ee763"
                  strokeWidth="5"
                  strokeLinecap="round"
                  strokeDasharray="245 616"
                  strokeDashoffset="0"
                  style={{
                    filter: "drop-shadow(0 0 8px rgba(110,231,99,0.55))",
                  }}
                />
                {/* Amber Active Escrow Arc */}
                <circle
                  cx="120"
                  cy="120"
                  r="98"
                  fill="none"
                  stroke="#fbbf24"
                  strokeWidth="5"
                  strokeLinecap="round"
                  strokeDasharray="170 616"
                  strokeDashoffset="-258"
                  style={{
                    filter: "drop-shadow(0 0 7px rgba(251,191,36,0.45))",
                  }}
                />
                {/* Indigo Quantum Protected Reserve Arc */}
                <circle
                  cx="120"
                  cy="120"
                  r="98"
                  fill="none"
                  stroke="#8580ff"
                  strokeWidth="5"
                  strokeLinecap="round"
                  strokeDasharray="162 616"
                  strokeDashoffset="-442"
                  style={{
                    filter: "drop-shadow(0 0 8px rgba(133,128,255,0.55))",
                  }}
                />
              </svg>

              <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                <div className="font-display text-3xl font-bold tracking-tight text-white tabular-nums sm:text-4xl">
                  <span className="mr-0.5 text-xl font-medium text-white/55">
                    $
                  </span>
                  {wholePart}
                  <span className="text-xl font-semibold text-white/55">
                    .{decPart}
                  </span>
                </div>
                <span className="mt-1 text-xs font-medium text-white/50">
                  Protected Vault Reserve
                </span>
                <span className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-[#6ee763]/28 bg-[#6ee763]/10 px-2.5 py-0.5 text-[10px] font-semibold text-[#6ee763]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#6ee763]" />
                  100% Refund Armed
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* PLANE 2 (FOREGROUND LEFT): Overlapping Quantum Shield Device Module */}
        <div className="absolute bottom-0 left-1 z-20 hidden w-48 rounded-t-[26px] border-2 border-[#6e64e8]/45 bg-[linear-gradient(180deg,#1a1738_0%,#0c0b1a_100%)] p-2.5 pb-0 shadow-[0_20px_50px_rgba(0,0,0,0.75)] sm:left-3 md:block lg:w-52">
          <div className="rounded-t-[19px] border border-white/8 bg-[linear-gradient(180deg,#1b1742_0%,#0d0c1d_100%)] px-3.5 pt-3 pb-6">
            <div className="flex items-center justify-between text-[10px] font-semibold text-white/55">
              <span>9:41</span>
              <span className="text-[#c7d2fe]">ML-DSA-65</span>
            </div>

            <div className="relative mx-auto mt-4 flex h-32 w-32 items-center justify-center">
              <svg
                viewBox="0 0 140 140"
                className="h-full w-full -rotate-90"
                aria-hidden="true"
              >
                <circle
                  cx="70"
                  cy="70"
                  r="56"
                  fill="none"
                  stroke="rgba(255,255,255,0.08)"
                  strokeWidth="3.5"
                />
                <circle
                  cx="70"
                  cy="70"
                  r="56"
                  fill="none"
                  stroke="#a371f4"
                  strokeWidth="4"
                  strokeLinecap="round"
                  strokeDasharray="276 352"
                  style={{
                    filter: "drop-shadow(0 0 6px rgba(163,113,244,0.6))",
                  }}
                />
                <circle
                  cx="70"
                  cy="70"
                  r="56"
                  fill="none"
                  stroke="#fbbf24"
                  strokeWidth="4"
                  strokeLinecap="round"
                  strokeDasharray="58 352"
                  strokeDashoffset="-286"
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="mono text-sm font-bold text-white">
                  3,309B
                </span>
                <span className="mt-0.5 text-[10px] text-white/55">
                  Quantum Lock
                </span>
              </div>
            </div>

            <div className="mt-2 rounded-xl border border-white/8 bg-white/[0.04] px-2.5 py-1.5 text-center text-[10px] font-semibold text-[#c7d2fe]">
              3-Strike Lockout Armed
            </div>
          </div>
        </div>

        {/* PLANE 3 (FOREGROUND RIGHT): Verifier Phone + Specular Brushed-Metal V-Cut Emerald Escrow Card */}
        <div className="absolute right-1 bottom-0 z-20 hidden items-end sm:right-3 md:flex">
          {/* Specular Metallic V-Cut Emerald Escrow Card (Overlapping Left of Phone) */}
          <div className="relative z-30 -mr-10 mb-0 flex h-44 w-36 flex-col justify-between overflow-hidden rounded-t-2xl border border-white/22 bg-[linear-gradient(155deg,#252730_0%,#15171d_48%,#0e1014_100%)] p-3.5 shadow-[0_18px_44px_rgba(0,0,0,0.8)]">
            {/* Top Metallic Row */}
            <div className="relative z-10 flex items-center justify-between text-white/60">
              <Wifi size={13} className="rotate-90" />
              <span className="mono text-[9px] font-semibold tracking-widest text-white/55 uppercase">
                ESCROW
              </span>
            </div>

            {/* EMV Metallic Chip */}
            <div className="relative z-10 my-auto flex items-center justify-between">
              <svg
                width="24"
                height="18"
                viewBox="0 0 28 20"
                fill="none"
                aria-hidden="true"
              >
                <rect
                  x="0.75"
                  y="0.75"
                  width="26.5"
                  height="18.5"
                  rx="3.5"
                  fill="rgba(255,255,255,0.16)"
                  stroke="rgba(255,255,255,0.38)"
                  strokeWidth="1.2"
                />
                <path
                  d="M9 1V19M19 1V19M1 7H9M19 7H27M1 13H9M19 13H27"
                  stroke="rgba(255,255,255,0.32)"
                  strokeWidth="1"
                />
              </svg>
              <span className="mono text-[10px] font-bold text-[#6ee763]">
                99/100
              </span>
            </div>

            {/* Vivid V-Cut Electric-Green Bottom Half */}
            <svg
              viewBox="0 0 160 110"
              preserveAspectRatio="none"
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 h-24 w-full"
            >
              <defs>
                <linearGradient
                  id="hero-card-emerald"
                  x1="0"
                  y1="0"
                  x2="160"
                  y2="110"
                  gradientUnits="userSpaceOnUse"
                >
                  <stop offset="0%" stopColor="#7cf36e" />
                  <stop offset="55%" stopColor="#38c958" />
                  <stop offset="100%" stopColor="#15803d" />
                </linearGradient>
              </defs>
              <path
                d="M 0 16 L 68 48 Q 80 54 92 48 L 160 16 L 160 110 L 0 110 Z"
                fill="url(#hero-card-emerald)"
              />
            </svg>

            <div className="relative z-10 pt-4">
              <div className="mono text-[10px] font-bold tracking-wider text-[#050409] uppercase">
                QLEAR NOTE #4
              </div>
            </div>
          </div>

          {/* Sleek Dark Escrow Phone Frame */}
          <div className="relative z-20 w-48 rounded-t-[26px] border-2 border-[#6ee763]/35 bg-[linear-gradient(180deg,#172124_0%,#0c1016_100%)] p-2.5 pb-0 shadow-[0_20px_54px_rgba(0,0,0,0.82)] lg:w-52">
            <div className="rounded-t-[19px] border border-white/8 bg-[#0e121a] px-3.5 pt-3 pb-6">
              <div className="flex items-center justify-between text-[10px] font-semibold text-white/55">
                <span>9:41</span>
                <span className="h-2 w-2 rounded-full bg-[#6ee763]" />
              </div>

              <div className="relative mx-auto mt-4 flex h-32 w-32 items-center justify-center">
                <svg
                  viewBox="0 0 140 140"
                  className="h-full w-full -rotate-90"
                  aria-hidden="true"
                >
                  <circle
                    cx="70"
                    cy="70"
                    r="56"
                    fill="none"
                    stroke="rgba(255,255,255,0.08)"
                    strokeWidth="4"
                  />
                  <circle
                    cx="70"
                    cy="70"
                    r="56"
                    fill="none"
                    stroke="#6ee763"
                    strokeWidth="4.5"
                    strokeLinecap="round"
                    strokeDasharray="320 352"
                    style={{
                      filter: "drop-shadow(0 0 8px rgba(110,231,99,0.75))",
                    }}
                  />
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                  <div className="font-display text-2xl font-bold text-white tabular-nums">
                    <span className="text-xs text-white/55">$</span>0.10
                  </div>
                  <span className="text-[10px] font-semibold text-[#6ee763]">
                    Verified
                  </span>
                </div>
              </div>

              <div className="mt-2 rounded-xl border border-[#6ee763]/25 bg-[#6ee763]/10 px-2.5 py-1.5 text-center text-[10px] font-semibold text-[#6ee763]">
                Auto-Released to Vendor
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
