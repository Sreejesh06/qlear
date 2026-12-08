"use client";

import { gsap } from "gsap";
import { Pause, Play } from "lucide-react";
import { useEffect, useRef, useState } from "react";

export interface EnginePhaseSpec {
  index: string;
  code: string;
  modeTag: string;
  tone: "gold" | "crimson";
  headline: string;
  summary: string;
  vaultDialDeg: number;
  scoreLabel: string;
  voucherTitle: string;
  voucherAmount: string;
  voucherDetail: string;
  stampText: string;
  railMode: "forward-settle" | "reverse-refund" | "tripwire-block" | "pqc-rotate";
}

export const ENGINE_PHASES: readonly EnginePhaseSpec[] = [
  {
    index: "01",
    code: "01_ESCROW_SETTLEMENT",
    modeTag: "ERC-6551 -> ERC-8004",
    tone: "gold",
    headline: "Verified API delivery releases escrowed tUSD8",
    summary:
      "Buyer locks 0.05 tUSD8 inside Note #1's ERC-6551 vault. ERC-8004 confirms JSON schema & latency at 100/100 and releases net principal to alpha-data.qday.",
    vaultDialDeg: 0,
    scoreLabel: "100 / 100",
    voucherTitle: "NOTE #1 · ALPHA-DATA.QDAY",
    voucherAmount: "0.049875 tUSD8",
    voucherDetail: "0.050000 principal - 25 bps fee -> vendor wallet",
    stampText: "SETTLED · 100/100",
    railMode: "forward-settle",
  },
  {
    index: "02",
    code: "02_AUTO_CHARGEBACK",
    modeTag: "SCHEMA BREACH -> REFUND",
    tone: "crimson",
    headline: "Malformed JSON triggers automatic 100% vault refund",
    summary:
      "Vendor returns truncated JSON failing schemaHash. ERC-8004 scores 12/100, locks the vendor gate, and returns 0.08 tUSD8 from Note #3 back to the buyer vault.",
    vaultDialDeg: -90,
    scoreLabel: "12 / 100",
    voucherTitle: "NOTE #3 · FAULTY-INFERENCE.QDAY",
    voucherAmount: "+0.080000 tUSD8",
    voucherDetail: "0% fee charged on breach -> returned to buyer vault",
    stampText: "100% REFUNDED",
    railMode: "reverse-refund",
  },
  {
    index: "03",
    code: "03_3STRIKE_TRIPWIRE",
    modeTag: "PROMPT INJECTION DEFENSE",
    tone: "crimson",
    headline: "3 blocked drain attempts lock out a hijacked agent",
    summary:
      "Poisoned instructions try to send 4.50 tUSD8 to unverified 0xdEAD...bEEF. Three non-reverting strikes persist on-chain and lock the session key with 0.00 tUSD8 lost.",
    vaultDialDeg: -180,
    scoreLabel: "3 / 3 STRIKES",
    voucherTitle: "MANDATE TRIPWIRE · SESSION KEY",
    voucherAmount: "0.000000 tUSD8",
    voucherDetail: "UnverifiedPayee blocked x3 -> AgentLockedOut emitted",
    stampText: "AGENT LOCKED",
    railMode: "tripwire-block",
  },
  {
    index: "04",
    code: "04_MLDSA65_ROTATION",
    modeTag: "NIST FIPS 204 LATTICE SEAL",
    tone: "gold",
    headline: "3,309-byte ML-DSA-65 seal rotates a stolen ECDSA key",
    summary:
      "Stolen classical ECDSA owner key reverts with MissingMLDSA65QuantumSeal. Hybrid ECDSA + ML-DSA-65 proof rotates vault ownership in-place without moving funds.",
    vaultDialDeg: 90,
    scoreLabel: "0x...0001 VALID",
    voucherTitle: "ROOT VAULT · QUANTUM SEAL #2",
    voucherAmount: "1.150000 tUSD8",
    voucherDetail: "Owner rotated 0x05FE... -> 0xFC44... in-place",
    stampText: "QUANTUM SEALED",
    railMode: "pqc-rotate",
  },
] as const;

const PHASE_DURATION_SEC = 4.0;

export function ClearingEngineStage({
  initialPhaseParam,
  reducedMotion,
}: {
  initialPhaseParam: number | null;
  reducedMotion: boolean;
}) {
  const [activeIdx, setActiveIdx] = useState<number>(() => {
    if (
      initialPhaseParam !== null &&
      initialPhaseParam >= 0 &&
      initialPhaseParam < ENGINE_PHASES.length
    ) {
      return initialPhaseParam;
    }
    return 0;
  });
  const [paused, setPaused] = useState<boolean>(
    () => initialPhaseParam !== null || reducedMotion,
  );
  const [hoverHold, setHoverHold] = useState(false);
  const [inView, setInView] = useState(true);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const inRailRef = useRef<SVGPathElement | null>(null);
  const outRailRef = useRef<SVGPathElement | null>(null);
  const refundRailRef = useRef<SVGPathElement | null>(null);
  const rotorRef = useRef<SVGGElement | null>(null);
  const voucherRef = useRef<HTMLDivElement | null>(null);
  const stampRef = useRef<HTMLDivElement | null>(null);
  const progressRefs = useRef<(HTMLSpanElement | null)[]>([]);

  useEffect(() => {
    if (reducedMotion) {
      setPaused(true);
    }
  }, [reducedMotion]);

  useEffect(() => {
    if (
      initialPhaseParam !== null &&
      initialPhaseParam >= 0 &&
      initialPhaseParam < ENGINE_PHASES.length
    ) {
      setActiveIdx(initialPhaseParam);
      setPaused(true);
    }
  }, [initialPhaseParam]);

  useEffect(() => {
    const node = stageRef.current;
    if (!node || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) setInView(entry.isIntersecting);
      },
      { threshold: 0.2 },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  // Choreograph SVG schematic, rotor dial, voucher slide, and ink-stamp strike on phase change
  useEffect(() => {
    const phase = ENGINE_PHASES[activeIdx] ?? ENGINE_PHASES[0];
    const root = stageRef.current;
    if (!root) return;

    const ctx = gsap.context(() => {
      const inRail = inRailRef.current;
      const outRail = outRailRef.current;
      const refundRail = refundRailRef.current;
      const rotor = rotorRef.current;
      const voucher = voucherRef.current;
      const stamp = stampRef.current;

      if (reducedMotion || initialPhaseParam !== null) {
        if (inRail) gsap.set(inRail, { strokeDashoffset: 0, opacity: 1 });
        if (outRail) {
          gsap.set(outRail, {
            strokeDashoffset:
              phase.railMode === "forward-settle" ||
              phase.railMode === "pqc-rotate"
                ? 0
                : 1,
            opacity:
              phase.railMode === "forward-settle" ||
              phase.railMode === "pqc-rotate"
                ? 1
                : 0.2,
          });
        }
        if (refundRail) {
          gsap.set(refundRail, {
            strokeDashoffset: phase.railMode === "reverse-refund" ? 0 : 1,
            opacity: phase.railMode === "reverse-refund" ? 1 : 0.16,
          });
        }
        if (rotor) {
          gsap.set(rotor, {
            rotation: phase.vaultDialDeg,
            svgOrigin: "190 82",
          });
        }
        if (voucher) gsap.set(voucher, { y: 0, autoAlpha: 1 });
        if (stamp) gsap.set(stamp, { scale: 1, rotation: -8, autoAlpha: 1 });
        return;
      }

      const tl = gsap.timeline({ defaults: { ease: "power3.out" } });

      if (inRail) {
        gsap.set(inRail, { strokeDasharray: 1, strokeDashoffset: 1, opacity: 1 });
        tl.to(inRail, { strokeDashoffset: 0, duration: 0.52 }, 0);
      }

      if (rotor) {
        tl.to(
          rotor,
          {
            rotation: phase.vaultDialDeg,
            svgOrigin: "190 82",
            duration: 0.68,
            ease: "expo.out",
          },
          0.14,
        );
      }

      if (outRail) {
        const activeForward =
          phase.railMode === "forward-settle" ||
          phase.railMode === "pqc-rotate";
        gsap.set(outRail, {
          strokeDasharray: 1,
          strokeDashoffset: 1,
          opacity: activeForward ? 1 : 0.18,
        });
        if (activeForward) {
          tl.to(outRail, { strokeDashoffset: 0, duration: 0.5 }, 0.36);
        }
      }

      if (refundRail) {
        const activeRefund = phase.railMode === "reverse-refund";
        gsap.set(refundRail, {
          strokeDasharray: 1,
          strokeDashoffset: 1,
          opacity: activeRefund ? 1 : 0.14,
        });
        if (activeRefund) {
          tl.to(refundRail, { strokeDashoffset: 0, duration: 0.54 }, 0.38);
        }
      }

      if (voucher) {
        tl.fromTo(
          voucher,
          { y: 12, autoAlpha: 0.01 },
          { y: 0, autoAlpha: 1, duration: 0.44, ease: "power3.out" },
          0.2,
        );
      }

      if (stamp) {
        tl.fromTo(
          stamp,
          { scale: 1.24, rotation: -2, autoAlpha: 0 },
          {
            scale: 1,
            rotation: -8,
            autoAlpha: 1,
            duration: 0.34,
            ease: "power4.out",
          },
          0.52,
        );
      }
    }, root);

    return () => ctx.revert();
  }, [activeIdx, initialPhaseParam, reducedMotion]);

  // Single auto-advance progress playhead
  useEffect(() => {
    progressRefs.current.forEach((bar, idx) => {
      if (!bar) return;
      gsap.killTweensOf(bar);
      gsap.set(bar, {
        scaleX: idx === activeIdx && (paused || hoverHold || reducedMotion) ? 1 : 0,
        transformOrigin: "left center",
      });
    });

    if (paused || hoverHold || reducedMotion || !inView) return;

    const activeBar = progressRefs.current[activeIdx];
    if (!activeBar) return;

    const tween = gsap.fromTo(
      activeBar,
      { scaleX: 0, transformOrigin: "left center" },
      {
        scaleX: 1,
        duration: PHASE_DURATION_SEC,
        ease: "none",
        onComplete: () => {
          setActiveIdx((prev) => (prev + 1) % ENGINE_PHASES.length);
        },
      },
    );

    return () => {
      tween.kill();
    };
  }, [activeIdx, hoverHold, inView, paused, reducedMotion]);

  const current = ENGINE_PHASES[activeIdx] ?? ENGINE_PHASES[0];
  const isCrimson = current.tone === "crimson";
  const accentHex = isCrimson ? "#ad343e" : "#f2af29";

  return (
    <div
      ref={stageRef}
      onMouseEnter={() => setHoverHold(true)}
      onMouseLeave={() => setHoverHold(false)}
      onFocusCapture={() => setHoverHold(true)}
      onBlurCapture={() => setHoverHold(false)}
      className="flex h-full flex-col justify-between bg-[#000000] text-[#e0e0ce]"
    >
      {/* Instrument Chamber Header */}
      <div className="flex items-center justify-between gap-2 border-b border-[#e0e0ce]/16 bg-[#141414] px-4 py-2.5">
        <div className="flex items-center gap-2">
          <span
            className="inline-block h-2 w-2 rounded-full"
            style={{ backgroundColor: accentHex }}
            aria-hidden="true"
          />
          <span className="font-mono text-[11px] font-bold tracking-wider text-[#e0e0ce]">
            CLEARING_INSTRUMENT // {current.index}
          </span>
        </div>

        <button
          type="button"
          onClick={() => setPaused((p) => !p)}
          aria-label={
            paused
              ? "Resume clearing instrument playback"
              : "Pause clearing instrument playback"
          }
          className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-[#e0e0ce]/22 bg-[#000000] px-2.5 py-1 font-mono text-[10px] font-bold tracking-wider text-[#e0e0ce] uppercase hover:border-[#f2af29]"
        >
          {paused ? (
            <>
              <Play size={10} aria-hidden="true" className="text-[#f2af29]" />
              <span>Play</span>
            </>
          ) : (
            <>
              <Pause size={10} aria-hidden="true" className="text-[#f2af29]" />
              <span>Auto</span>
            </>
          )}
        </button>
      </div>

      {/* Live Vector Clearing Circuit & Mechanical ERC-6551 Rotor */}
      <div className="relative border-b border-[#e0e0ce]/16 bg-[#000000] px-4 py-4">
        <div className="mb-2 flex items-center justify-between font-mono text-[10px] text-[#e0e0ce]/60">
          <span>{current.modeTag}</span>
          <span
            className="rounded px-2 py-0.5 font-bold"
            style={{
              backgroundColor: isCrimson ? "#ad343e" : "#f2af29",
              color: isCrimson ? "#e0e0ce" : "#000000",
            }}
          >
            {current.scoreLabel}
          </span>
        </div>

        <svg
          viewBox="0 0 380 164"
          className="block h-auto w-full select-none"
          role="img"
          aria-label={`Clearing schematic for ${current.headline}`}
        >
          {/* Subtle architectural blueprint ticks */}
          <line
            x1="12"
            y1="82"
            x2="368"
            y2="82"
            stroke="rgba(224,224,206,0.10)"
            strokeDasharray="3 4"
          />
          <line
            x1="190"
            y1="14"
            x2="190"
            y2="150"
            stroke="rgba(224,224,206,0.10)"
            strokeDasharray="3 4"
          />

          {/* Base inactive tracks */}
          <path
            d="M 78 82 L 146 82"
            fill="none"
            stroke="rgba(224,224,206,0.18)"
            strokeWidth="2"
          />
          <path
            d="M 234 82 L 302 82"
            fill="none"
            stroke="rgba(224,224,206,0.18)"
            strokeWidth="2"
          />
          <path
            d="M 190 126 C 190 148, 46 148, 46 112"
            fill="none"
            stroke="rgba(224,224,206,0.14)"
            strokeWidth="2"
          />

          {/* Active Animated Inbound Rail */}
          <path
            ref={inRailRef}
            pathLength={1}
            d="M 78 82 L 146 82"
            fill="none"
            stroke={
              current.railMode === "tripwire-block" ? "#ad343e" : "#f2af29"
            }
            strokeWidth="3"
            strokeLinecap="round"
          />

          {/* Active Animated Outbound Settlement / Rotation Rail */}
          <path
            ref={outRailRef}
            pathLength={1}
            d="M 234 82 L 302 82"
            fill="none"
            stroke="#f2af29"
            strokeWidth="3"
            strokeLinecap="round"
          />

          {/* Active Animated Chargeback Refund Return Rail */}
          <path
            ref={refundRailRef}
            pathLength={1}
            d="M 190 126 C 190 148, 46 148, 46 112"
            fill="none"
            stroke="#ad343e"
            strokeWidth="3"
            strokeLinecap="round"
          />

          {/* Node 1: Buyer / Agent Vault */}
          <rect
            x="14"
            y="54"
            width="64"
            height="56"
            rx="8"
            fill="#141414"
            stroke={
              current.railMode === "reverse-refund"
                ? "#ad343e"
                : "rgba(224,224,206,0.34)"
            }
            strokeWidth="1.5"
          />
          <text
            x="46"
            y="76"
            textAnchor="middle"
            fill="#e0e0ce"
            fontSize="9"
            fontFamily="var(--font-mono)"
            fontWeight="700"
          >
            VAULT
          </text>
          <text
            x="46"
            y="92"
            textAnchor="middle"
            fill="#f2af29"
            fontSize="8.5"
            fontFamily="var(--font-mono)"
          >
            tUSD8
          </text>

          {/* Center Node: Mechanical ERC-6551 Note Vault Rotor */}
          <circle
            cx="190"
            cy="82"
            r="44"
            fill="#141414"
            stroke={accentHex}
            strokeWidth="1.75"
          />
          <circle
            cx="190"
            cy="82"
            r="35"
            fill="#000000"
            stroke="rgba(224,224,206,0.22)"
            strokeWidth="1"
          />
          <g ref={rotorRef}>
            <line
              x1="190"
              y1="47"
              x2="190"
              y2="56"
              stroke={accentHex}
              strokeWidth="2.5"
              strokeLinecap="round"
            />
            <line
              x1="190"
              y1="108"
              x2="190"
              y2="117"
              stroke="rgba(224,224,206,0.45)"
              strokeWidth="2"
              strokeLinecap="round"
            />
            <line
              x1="155"
              y1="82"
              x2="164"
              y2="82"
              stroke="rgba(224,224,206,0.45)"
              strokeWidth="2"
              strokeLinecap="round"
            />
            <line
              x1="216"
              y1="82"
              x2="225"
              y2="82"
              stroke={accentHex}
              strokeWidth="2.5"
              strokeLinecap="round"
            />
          </g>
          <text
            x="190"
            y="79"
            textAnchor="middle"
            fill="#e0e0ce"
            fontSize="8.5"
            fontFamily="var(--font-mono)"
            fontWeight="700"
          >
            {current.railMode === "pqc-rotate" ? "ML-DSA-65" : "ERC-6551"}
          </text>
          <text
            x="190"
            y="92"
            textAnchor="middle"
            fill={accentHex}
            fontSize="8"
            fontFamily="var(--font-mono)"
            fontWeight="700"
          >
            {current.railMode === "pqc-rotate"
              ? "3,309 B"
              : current.railMode === "tripwire-block"
                ? "LOCKED"
                : "ESCROW"}
          </text>

          {/* Node 3: Payee / Target Key */}
          <rect
            x="302"
            y="54"
            width="64"
            height="56"
            rx="8"
            fill="#141414"
            stroke={
              current.railMode === "forward-settle" ||
              current.railMode === "pqc-rotate"
                ? "#f2af29"
                : "rgba(224,224,206,0.22)"
            }
            strokeWidth="1.5"
          />
          <text
            x="334"
            y="76"
            textAnchor="middle"
            fill="#e0e0ce"
            fontSize="8.5"
            fontFamily="var(--font-mono)"
            fontWeight="700"
          >
            {current.railMode === "pqc-rotate" ? "NEW KEY" : "VENDOR"}
          </text>
          <text
            x="334"
            y="92"
            textAnchor="middle"
            fill={
              current.railMode === "forward-settle" ||
              current.railMode === "pqc-rotate"
                ? "#f2af29"
                : "rgba(224,224,206,0.5)"
            }
            fontSize="8"
            fontFamily="var(--font-mono)"
          >
            {current.railMode === "pqc-rotate"
              ? "0xFC44"
              : current.railMode === "forward-settle"
                ? "PAID"
                : "GATED"}
          </text>
        </svg>

        {/* Bone-Parchment Mechanical Clearing Voucher Output */}
        <div
          ref={voucherRef}
          className="relative mt-1 rounded-lg border border-[#000000]/25 bg-[#e0e0ce] p-3.5 text-[#000000] shadow-[0_8px_20px_rgba(0,0,0,0.4)]"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="font-mono text-[10px] font-bold tracking-wider text-[#474747] uppercase">
                {current.voucherTitle}
              </div>
              <div className="kpi-value mt-1 text-xl leading-none text-[#000000]">
                {current.voucherAmount}
              </div>
            </div>

            <div
              ref={stampRef}
              className={`shrink-0 rounded border-2 px-2 py-0.5 font-mono text-[10px] font-bold tracking-wider uppercase ${
                isCrimson
                  ? "border-[#ad343e] bg-[#ad343e] text-[#e0e0ce]"
                  : "border-[#000000] bg-[#f2af29] text-[#000000]"
              }`}
            >
              {current.stampText}
            </div>
          </div>
          <div className="mt-2 border-t border-dashed border-[#000000]/25 pt-1.5 font-mono text-[11px] text-[#474747]">
            {current.voucherDetail}
          </div>
        </div>
      </div>

      {/* Phase Narrative + 4-Row Hardware Index Selector */}
      <div className="flex flex-1 flex-col justify-between p-4">
        <div className="mb-3">
          <h2 className="font-sans text-base font-bold text-[#e0e0ce]">
            {current.headline}
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-[#e0e0ce]/74">
            {current.summary}
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Clearing instrument states"
          className="flex flex-col gap-1 border-t border-[#e0e0ce]/14 pt-3"
        >
          {ENGINE_PHASES.map((phase, idx) => {
            const active = idx === activeIdx;
            const rowCrimson = phase.tone === "crimson";
            return (
              <button
                key={phase.code}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setActiveIdx(idx);
                  setPaused(true);
                }}
                className={`relative flex w-full cursor-pointer items-center justify-between overflow-hidden rounded px-2.5 py-1.5 text-left font-mono text-[11px] transition-colors outline-none focus-visible:outline-2 focus-visible:outline-[#f2af29] ${
                  active
                    ? rowCrimson
                      ? "bg-[#ad343e] font-bold text-[#e0e0ce]"
                      : "bg-[#f2af29] font-bold text-[#000000]"
                    : "bg-[#141414] text-[#e0e0ce]/72 hover:bg-[#1f1f1f] hover:text-[#e0e0ce]"
                }`}
              >
                <span className="relative z-10 truncate">
                  {active ? ">>> " : "    "}
                  {phase.code}
                </span>
                <span className="relative z-10 ml-2 shrink-0 text-[10px] opacity-85">
                  {phase.scoreLabel}
                </span>

                <span
                  ref={(el) => {
                    progressRefs.current[idx] = el;
                  }}
                  aria-hidden="true"
                  className={`pointer-events-none absolute inset-x-0 bottom-0 h-[2px] ${
                    rowCrimson ? "bg-[#e0e0ce]" : "bg-[#000000]"
                  }`}
                  style={{ transform: "scaleX(0)" }}
                />
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
