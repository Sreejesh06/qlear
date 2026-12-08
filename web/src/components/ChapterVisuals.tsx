"use client";

import { Check, Loader2, Lock, ShieldAlert, ShieldCheck, Wifi } from "lucide-react";
import { useState } from "react";
import { ROGUE_INJECTION_WALLET } from "@/lib/contracts";
import { useNetwork } from "@/lib/network";

/**
 * Chapter 1 Visual: Floating Verification Ring + Delivery Check Phone over Emerald V-Beam Floor Glow
 */
export function EscrowVerificationScene() {
  return (
    <div className="relative mx-auto flex min-h-[370px] w-full max-w-lg items-end justify-center overflow-hidden pb-6 select-none">
      {/* V-Shaped Emerald Floor Light Beam */}
      <svg
        viewBox="0 0 520 210"
        fill="none"
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-52 w-full"
      >
        <defs>
          <radialGradient
            id="vbeam-emerald"
            cx="50%"
            cy="88%"
            r="62%"
            fx="50%"
            fy="88%"
          >
            <stop offset="0%" stopColor="rgba(110,231,99,0.52)" />
            <stop offset="48%" stopColor="rgba(52,211,153,0.18)" />
            <stop offset="100%" stopColor="rgba(5,4,9,0)" />
          </radialGradient>
        </defs>
        <path
          d="M 24 44 L 236 184 Q 260 198 284 184 L 496 44 L 440 16 L 260 132 L 80 16 Z"
          fill="url(#vbeam-emerald)"
        />
        <path
          d="M 38 56 L 238 186 Q 260 199 282 186 L 482 56"
          stroke="rgba(110,231,99,0.55)"
          strokeWidth="1.6"
        />
      </svg>

      {/* Layered Floating Verifier Frame + Overlapping Metallic Escrow Card */}
      <div className="relative z-10 flex items-end justify-center">
        {/* Back/Left Angled Dark Device Frame */}
        <div className="w-56 -rotate-2 rounded-[28px] border-2 border-white/16 bg-[linear-gradient(180deg,#151923_0%,#0b0d14_100%)] p-3 shadow-[0_26px_60px_rgba(0,0,0,0.85)] sm:w-60">
          <div className="rounded-[21px] border border-white/8 bg-[#0c1018] p-4">
            <div className="flex items-center justify-between text-[10px] font-semibold text-white/50">
              <span>alpha-data.qday</span>
              <span className="rounded-full bg-[#6ee763]/16 px-2 py-0.5 text-[#6ee763]">
                Live Check
              </span>
            </div>

            {/* Neon Green Circular Verification Ring */}
            <div className="relative mx-auto my-4 flex h-36 w-36 items-center justify-center">
              <svg
                viewBox="0 0 150 150"
                className="h-full w-full -rotate-90"
                aria-hidden="true"
              >
                <circle
                  cx="75"
                  cy="75"
                  r="60"
                  fill="none"
                  stroke="rgba(255,255,255,0.08)"
                  strokeWidth="4.5"
                />
                <circle
                  cx="75"
                  cy="75"
                  r="60"
                  fill="none"
                  stroke="#6ee763"
                  strokeWidth="5"
                  strokeLinecap="round"
                  strokeDasharray="368 377"
                  style={{
                    filter: "drop-shadow(0 0 10px rgba(110,231,99,0.72))",
                  }}
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="font-display text-3xl font-bold text-white tabular-nums">
                  <span className="text-base text-white/55">$</span>0.10
                </span>
                <span className="mt-0.5 text-[11px] font-semibold text-[#6ee763]">
                  99/100 Passed
                </span>
              </div>
            </div>

            <div className="space-y-1.5 text-[11px]">
              <div className="flex items-center justify-between rounded-xl bg-white/[0.04] px-2.5 py-1.5 text-white/80">
                <span>JSON Schema</span>
                <span className="inline-flex items-center gap-1 font-semibold text-[#6ee763]">
                  <Check size={11} strokeWidth={2.8} /> Matched
                </span>
              </div>
              <div className="flex items-center justify-between rounded-xl bg-white/[0.04] px-2.5 py-1.5 text-white/80">
                <span>Payout Released</span>
                <span className="mono font-semibold text-white">$0.09975</span>
              </div>
            </div>
          </div>
        </div>

        {/* Overlapping Foreground Brushed-Metal & V-Cut Emerald Escrow Card */}
        <div className="relative z-20 -ml-10 mb-3 flex h-52 w-36 rotate-3 flex-col justify-between overflow-hidden rounded-2xl border border-white/25 bg-[linear-gradient(155deg,#2a2d37_0%,#15171e_48%,#0d0f14_100%)] p-4 shadow-[0_24px_50px_rgba(0,0,0,0.88)] sm:w-40">
          <div className="relative z-10 flex items-center justify-between text-white/60">
            <Wifi size={14} className="rotate-90" />
            <span className="mono text-[9px] font-bold tracking-widest uppercase">
              AUTO-ESCROW
            </span>
          </div>

          <svg
            viewBox="0 0 160 130"
            preserveAspectRatio="none"
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-32 w-full"
          >
            <defs>
              <linearGradient
                id="ch1-card-green"
                x1="0"
                y1="0"
                x2="160"
                y2="130"
                gradientUnits="userSpaceOnUse"
              >
                <stop offset="0%" stopColor="#7ef470" />
                <stop offset="55%" stopColor="#39c858" />
                <stop offset="100%" stopColor="#16793a" />
              </linearGradient>
            </defs>
            <path
              d="M 0 18 L 68 54 Q 80 60 92 54 L 160 18 L 160 130 L 0 130 Z"
              fill="url(#ch1-card-green)"
            />
          </svg>

          <div className="relative z-10 mt-auto flex items-end justify-between pt-6">
            <div>
              <div className="mono text-[9px] font-bold text-[#050409]/75 uppercase">
                RELEASED
              </div>
              <div className="font-display text-lg font-bold text-[#050409] tabular-nums">
                $0.10
              </div>
            </div>
            <div className="h-6 w-8 rounded border border-[#050409]/30 bg-white/35" />
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Chapter 2 Visual: Tilted Metallic $0.200 -> $0.196 Receivable Cashout Card over Violet-Emerald V-Beam Glow
 */
export function InstantCashoutScene() {
  return (
    <div className="relative mx-auto flex min-h-[370px] w-full max-w-lg items-end justify-center overflow-hidden pb-6 select-none">
      {/* V-Shaped Violet-Indigo Floor Light Beam */}
      <svg
        viewBox="0 0 520 210"
        fill="none"
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-52 w-full"
      >
        <defs>
          <radialGradient
            id="vbeam-violet"
            cx="50%"
            cy="88%"
            r="62%"
            fx="50%"
            fy="88%"
          >
            <stop offset="0%" stopColor="rgba(139,132,255,0.55)" />
            <stop offset="50%" stopColor="rgba(163,113,244,0.2)" />
            <stop offset="100%" stopColor="rgba(5,4,9,0)" />
          </radialGradient>
        </defs>
        <path
          d="M 24 44 L 236 184 Q 260 198 284 184 L 496 44 L 440 16 L 260 132 L 80 16 Z"
          fill="url(#vbeam-violet)"
        />
        <path
          d="M 38 56 L 238 186 Q 260 199 282 186 L 482 56"
          stroke="rgba(139,132,255,0.55)"
          strokeWidth="1.6"
        />
      </svg>

      {/* Angled Receivable Factoring Showcase */}
      <div className="relative z-10 flex flex-col items-center gap-3 sm:w-96">
        <div className="w-full -rotate-1 rounded-[28px] border-2 border-[#8580ff]/40 bg-[linear-gradient(165deg,#191636_0%,#0c0b18_60%,#090812_100%)] p-6 shadow-[0_28px_65px_rgba(0,0,0,0.86)]">
          <div className="flex items-center justify-between">
            <span className="mono text-xs font-semibold text-[#c7d2fe]">
              INVOICE #4 · ERC-6551
            </span>
            <span className="rounded-full border border-[#6ee763]/30 bg-[#6ee763]/14 px-3 py-0.5 text-[11px] font-semibold text-[#6ee763]">
              1-Click Cashout
            </span>
          </div>

          <div className="mt-5 grid grid-cols-2 gap-3">
            <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
              <div className="text-[11px] text-white/50">Escrowed Invoice</div>
              <div className="font-display mt-1 text-2xl font-bold text-white/75 tabular-nums">
                $0.200
              </div>
              <div className="mt-1 text-[10px] text-white/45">
                Settles on delivery
              </div>
            </div>

            <div className="rounded-2xl border border-[#6ee763]/40 bg-[linear-gradient(160deg,rgba(110,231,99,0.2)_0%,rgba(22,163,74,0.12)_100%)] p-4">
              <div className="text-[11px] font-semibold text-[#6ee763]">
                Paid Today
              </div>
              <div className="font-display mt-1 text-2xl font-bold text-white tabular-nums">
                $0.196
              </div>
              <div className="mt-1 text-[10px] text-[#6ee763]">
                Instant upfront cash
              </div>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/8 bg-[#06050c]/80 px-4 py-2.5 text-xs">
            <span className="text-white/65">Settlement</span>
            <span className="mono font-semibold text-white">
              Atomic · 0 Wait Days
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Chapter 3 Visual: Interactive Vault Shield + Key Leak Today vs Quantum Era (Shor's) Live Rejection Check
 */
export function VaultProtectionScene() {
  const { net, deployments } = useNetwork();
  const [threatMode, setThreatMode] = useState<"phishing" | "quantum">(
    "quantum",
  );
  const [checking, setChecking] = useState(false);
  const [liveProof, setLiveProof] = useState<{
    ok: boolean;
    message: string;
    ms: number;
  } | null>(null);

  async function verifyLiveQuantumRejection() {
    if (!deployments.treasury) return;
    setChecking(true);
    const t0 = performance.now();
    try {
      const res = await fetch("/api/relay", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "quantum_theft_drill_simulate",
          chainId: net.chain.id,
          treasury: deployments.treasury,
          newOwner: ROGUE_INJECTION_WALLET,
          deadline: String(Math.floor(Date.now() / 1000) + 600),
          stolenOwnerSig: "0x",
          mineOnFork: false,
        }),
      });
      const data = (await res.json()) as {
        rejected?: boolean;
        errorName?: string;
        error?: string;
      };
      const ms = Math.max(1, Math.round(performance.now() - t0));
      if (res.ok && data.rejected) {
        setLiveProof({
          ok: true,
          message: `Reverted on Chain ${net.chain.id}: ${data.errorName ?? "MissingMLDSA65QuantumSeal"}`,
          ms,
        });
      } else {
        setLiveProof({
          ok: false,
          message: data.error ?? "Check failed.",
          ms,
        });
      }
    } catch {
      setLiveProof({
        ok: false,
        message: "RPC check temporarily unavailable.",
        ms: 0,
      });
    } finally {
      setChecking(false);
    }
  }

  return (
    <div className="relative mx-auto flex min-h-[390px] w-full max-w-lg items-end justify-center overflow-hidden pb-6 select-none">
      {/* V-Shaped Emerald + Indigo Floor Light Beam */}
      <svg
        viewBox="0 0 520 210"
        fill="none"
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-52 w-full"
      >
        <defs>
          <radialGradient
            id="vbeam-shield"
            cx="50%"
            cy="88%"
            r="62%"
            fx="50%"
            fy="88%"
          >
            <stop offset="0%" stopColor="rgba(110,231,99,0.44)" />
            <stop offset="52%" stopColor="rgba(99,91,255,0.24)" />
            <stop offset="100%" stopColor="rgba(5,4,9,0)" />
          </radialGradient>
        </defs>
        <path
          d="M 24 44 L 236 184 Q 260 198 284 184 L 496 44 L 440 16 L 260 132 L 80 16 Z"
          fill="url(#vbeam-shield)"
        />
        <path
          d="M 38 56 L 238 186 Q 260 199 282 186 L 482 56"
          stroke="rgba(110,231,99,0.48)"
          strokeWidth="1.6"
        />
      </svg>

      {/* Floating Vault Command Hardware Module */}
      <div className="relative z-10 w-full max-w-sm rounded-[28px] border-2 border-white/16 bg-[linear-gradient(180deg,#161829_0%,#0a0b14_100%)] p-5 shadow-[0_28px_65px_rgba(0,0,0,0.88)]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/8 pb-3.5">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#6ee763]/16 text-[#6ee763]">
              <ShieldCheck size={15} />
            </span>
            <span className="font-display text-base font-bold text-white">
              Vault Guardrails
            </span>
          </div>
          <div
            className="inline-flex rounded-full border border-white/12 bg-[#07060d] p-0.5 text-[10px] font-semibold"
            role="group"
            aria-label="Threat model selector"
          >
            <button
              type="button"
              onClick={() => setThreatMode("phishing")}
              className={`cursor-pointer rounded-full px-2.5 py-1 transition-colors ${
                threatMode === "phishing"
                  ? "bg-white text-[#06050a]"
                  : "text-white/60 hover:text-white"
              }`}
            >
              Key Leak Today
            </button>
            <button
              type="button"
              onClick={() => setThreatMode("quantum")}
              className={`cursor-pointer rounded-full px-2.5 py-1 transition-colors ${
                threatMode === "quantum"
                  ? "bg-[#6ee763] text-[#050409]"
                  : "text-white/60 hover:text-white"
              }`}
            >
              Quantum Era
            </button>
          </div>
        </div>

        <div className="mt-4 space-y-2.5">
          <div className="rounded-2xl border border-[#fb7185]/25 bg-[#fb7185]/[0.07] px-3.5 py-2.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 font-semibold text-[#fb7185]">
                <ShieldAlert size={12} aria-hidden="true" />
                {threatMode === "phishing"
                  ? "If ECDSA Owner Key Is Stolen"
                  : "If Shor's Algorithm Cracks ECDSA"}
              </span>
              <span className="mono text-[10px] text-[#fb7185]">
                Legacy Fails
              </span>
            </div>
            <div className="mt-1 text-[11px] text-white/65">
              {threatMode === "phishing"
                ? "Standard multisigs and EOAs lose root control immediately. Qlear blocks sweep/rotate calls on-chain."
                : "secp256k1 signatures become forgeable. Qlear freezes root state behind 3,309B FIPS 204 ML-DSA-65 lattices."}
            </div>
          </div>

          <div className="flex items-center justify-between rounded-2xl border border-white/8 bg-white/[0.03] px-3.5 py-2.5 text-xs">
            <div>
              <div className="font-semibold text-white">1-Tap Freeze Brake</div>
              <div className="text-[11px] text-white/50">
                Halts outgoing spend in 29,953 gas
              </div>
            </div>
            <span className="inline-flex items-center gap-1 rounded-full bg-[#fbbf24]/15 px-2.5 py-0.5 text-[11px] font-semibold text-[#fbbf24]">
              <Lock size={10} /> Ready
            </span>
          </div>

          <div className="rounded-2xl border border-[#6ee763]/30 bg-[#6ee763]/10 px-3.5 py-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="font-semibold text-white">
                  Quantum Recovery Lock
                </div>
                <div className="text-[11px] text-white/65">
                  3,309-byte ML-DSA-65 signature required
                </div>
              </div>
              <button
                type="button"
                disabled={checking}
                onClick={() => void verifyLiveQuantumRejection()}
                className="cursor-pointer rounded-full bg-white px-3 py-1 text-[11px] font-semibold text-[#06050a] transition-colors hover:bg-white/90 disabled:opacity-50"
              >
                {checking ? (
                  <span className="inline-flex items-center gap-1">
                    <Loader2 size={10} className="animate-spin" /> Testing
                  </span>
                ) : (
                  "Verify Live"
                )}
              </button>
            </div>
            {liveProof && (
              <div
                role="status"
                className={`mono mt-2 rounded-xl px-2.5 py-1.5 text-[10px] ${
                  liveProof.ok
                    ? "bg-[#050409]/70 text-[#6ee763]"
                    : "bg-[#fb7185]/15 text-[#fb7185]"
                }`}
              >
                {liveProof.message} ({liveProof.ms}ms)
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
