"use client";

import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import Lenis from "lenis";
import { ArrowRight, ArrowUpRight, Shield } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ExternalLinkIcon } from "@/components/Icons";
import { StatusPill } from "@/components/StatusPill";
import { ClearingEngineStage } from "@/components/landing/ClearingEngineStage";
import { CinderLatchButton } from "@/components/ui/cinder-latch-button";
import { InkStampDocumentCard } from "@/components/ui/ink-stamp-document-card";
import { InsetButton } from "@/components/ui/inset-button";
import { TerminalLogCard } from "@/components/ui/terminal-log-card";
import {
  AEVUM_CHAIN_ID,
  DEFAULT_AEVUM_DEPLOYMENTS,
  OFFICIAL_MLDSA65_VERIFIER,
  TUSD8_ADDRESS,
  explorerAddressUrl,
  formatTusd8,
  shortHex,
} from "@/lib/chains";
import { qlearHybridTreasuryAbi, qlearSlaNoteAbi, tusd8Abi } from "@/lib/contracts";
import { useNetwork } from "@/lib/network";
import { createBrowserPublicClient } from "@/lib/qlearSigning";

gsap.registerPlugin(ScrollTrigger);

interface LiveLandingMetrics {
  totalNotes: number;
  totalFundedFormatted: string;
  vaultReserveFormatted: string;
  pqcNonce: number;
}

function requireDeploymentAddress(addr: `0x${string}` | undefined): `0x${string}` {
  if (!addr) {
    throw new Error("Missing embedded Chain 44005 deployment address");
  }
  return addr;
}

const VERIFIED_CONTRACTS = [
  {
    code: "01",
    name: "QlearSLANote",
    role: "ERC-721 Escrow Notes & Factoring",
    address: requireDeploymentAddress(DEFAULT_AEVUM_DEPLOYMENTS.slaNote),
  },
  {
    code: "02",
    name: "QlearHybridTreasury",
    role: "3-Strike Mandates + ML-DSA-65 Lock",
    address: requireDeploymentAddress(DEFAULT_AEVUM_DEPLOYMENTS.treasury),
  },
  {
    code: "03",
    name: "QlearERC8004Registry",
    role: "Payee Confirmation & SLA Verifier",
    address: requireDeploymentAddress(DEFAULT_AEVUM_DEPLOYMENTS.erc8004Registry),
  },
  {
    code: "04",
    name: "QlearERC6551Registry",
    role: "Deterministic Note Vault Registry",
    address: requireDeploymentAddress(DEFAULT_AEVUM_DEPLOYMENTS.erc6551Registry),
  },
  {
    code: "05",
    name: "QlearNoteAccountImpl",
    role: "Self-Custodying ERC-6551 Vault",
    address: requireDeploymentAddress(DEFAULT_AEVUM_DEPLOYMENTS.noteAccountImpl),
  },
  {
    code: "06",
    name: "EthActMLDSA65Adapter",
    role: "FIPS 204 Lattice Verifier Adapter",
    address: requireDeploymentAddress(DEFAULT_AEVUM_DEPLOYMENTS.pqcVerifier),
  },
  {
    code: "07",
    name: "QlearTreasuryFactory",
    role: "Gasless Session Vault Factory",
    address: requireDeploymentAddress(DEFAULT_AEVUM_DEPLOYMENTS.treasuryFactory),
  },
] as const;

export default function QlearMotionLandingPage() {
  const { telemetry } = useNetwork();
  const rootRef = useRef<HTMLElement | null>(null);

  const [reducedMotion, setReducedMotion] = useState(false);
  const [freezePhaseParam, setFreezePhaseParam] = useState<number | null>(null);
  const [metrics, setMetrics] = useState<LiveLandingMetrics>({
    totalNotes: 4,
    totalFundedFormatted: "0.43",
    vaultReserveFormatted: "1.15",
    pqcNonce: 2,
  });

  // Fetch live Chain 44005 protocol figures
  useEffect(() => {
    const slaNoteAddr = DEFAULT_AEVUM_DEPLOYMENTS.slaNote;
    const treasuryAddr = DEFAULT_AEVUM_DEPLOYMENTS.treasury;
    if (!slaNoteAddr || !treasuryAddr) return;

    let cancelled = false;
    const client = createBrowserPublicClient(AEVUM_CHAIN_ID);
    void Promise.all([
      client.readContract({
        address: slaNoteAddr,
        abi: qlearSlaNoteAbi,
        functionName: "totalNotes",
      }),
      client.readContract({
        address: slaNoteAddr,
        abi: qlearSlaNoteAbi,
        functionName: "totalFunded",
      }),
      client.readContract({
        address: TUSD8_ADDRESS,
        abi: tusd8Abi,
        functionName: "balanceOf",
        args: [treasuryAddr],
      }),
      client.readContract({
        address: treasuryAddr,
        abi: qlearHybridTreasuryAbi,
        functionName: "pqcNonce",
      }),
    ])
      .then(([totalNotes, totalFunded, vaultBal, pqcNonce]) => {
        if (cancelled) return;
        setMetrics({
          totalNotes: Number(totalNotes),
          totalFundedFormatted: formatTusd8(totalFunded, 2),
          vaultReserveFormatted: formatTusd8(vaultBal, 2),
          pqcNonce: Number(pqcNonce),
        });
      })
      .catch(() => {
        // Retain verified Chain 44005 baseline snapshot
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // Initialize GSAP + ScrollTrigger + Lenis choreography with reduced-motion & ?t= / ?phase= hooks
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const prefersReduced = mq.matches;
    setReducedMotion(prefersReduced);

    const params = new URLSearchParams(window.location.search);
    const rawT = params.get("t");
    const freezeSec =
      rawT !== null && !Number.isNaN(Number.parseFloat(rawT))
        ? Number.parseFloat(rawT)
        : null;
    const rawPhase = params.get("phase");
    if (rawPhase !== null && !Number.isNaN(Number.parseInt(rawPhase, 10))) {
      setFreezePhaseParam(Number.parseInt(rawPhase, 10));
    }

    const root = rootRef.current;
    if (!root) return;

    let lenis: Lenis | undefined;
    const onTick = (time: number) => {
      lenis?.raf(time * 1000);
    };

    if (!prefersReduced && freezeSec === null) {
      lenis = new Lenis({
        lerp: 0.085,
        smoothWheel: true,
        wheelMultiplier: 0.92,
      });
      lenis.on("scroll", ScrollTrigger.update);
      gsap.ticker.add(onTick);
      gsap.ticker.lagSmoothing(0);
    }

    const cleanups: (() => void)[] = [];

    const ctx = gsap.context(() => {
      if (prefersReduced) {
        gsap.set(
          "[data-hero-ruler], [data-hero-line], [data-hero-copy], [data-hero-ctas], [data-hero-stage], [data-chapter-reveal], [data-kpi-card]",
          { clearProps: "all", autoAlpha: 1 },
        );
        gsap.set("[data-svg-draw]", { strokeDashoffset: 0 });
        return;
      }

      // 1. Master Hero Entrance Choreography
      const heroTl = gsap.timeline({ defaults: { ease: "power4.out" } });

      gsap.set("[data-hero-underline]", {
        strokeDasharray: 1,
        strokeDashoffset: 1,
      });

      heroTl
        .fromTo(
          "[data-hero-ruler]",
          { y: -10, autoAlpha: 0 },
          { y: 0, autoAlpha: 1, duration: 0.52, ease: "power3.out" },
          0,
        )
        .fromTo(
          "[data-hero-line]",
          { yPercent: 112 },
          { yPercent: 0, duration: 0.88, stagger: 0.095 },
          0.08,
        )
        .to(
          "[data-hero-underline]",
          { strokeDashoffset: 0, duration: 0.72, ease: "power3.out" },
          0.52,
        )
        .fromTo(
          "[data-hero-copy]",
          { y: 18, autoAlpha: 0 },
          { y: 0, autoAlpha: 1, duration: 0.68, ease: "power3.out" },
          0.34,
        )
        .fromTo(
          "[data-hero-ctas]",
          { y: 16, autoAlpha: 0 },
          { y: 0, autoAlpha: 1, duration: 0.62, ease: "power3.out" },
          0.46,
        )
        .fromTo(
          "[data-hero-stage]",
          { clipPath: "inset(0 0 100% 0)", autoAlpha: 0.4 },
          {
            clipPath: "inset(0 0 0% 0)",
            autoAlpha: 1,
            duration: 0.92,
            ease: "power4.out",
          },
          0.16,
        );

      if (freezeSec !== null) {
        heroTl.pause();
        heroTl.seek(Math.max(0, freezeSec));
      }

      // 2. Scroll-Triggered Live Proof Strip Stagger
      gsap.fromTo(
        "[data-kpi-card]",
        { y: 24, autoAlpha: 0 },
        {
          y: 0,
          autoAlpha: 1,
          duration: 0.72,
          stagger: 0.065,
          ease: "power3.out",
          scrollTrigger: {
            trigger: "[data-kpi-strip]",
            start: "top 86%",
            once: true,
          },
        },
      );

      // 3. Swiss Numbered Chapter Reveals, Numeral Parallax & SVG Blueprint Draw-Ons
      gsap.utils.toArray<HTMLElement>("[data-chapter-row]").forEach((row) => {
        const reveals = row.querySelectorAll("[data-chapter-reveal]");
        const draws = row.querySelectorAll("[data-svg-draw]");
        const numeral = row.querySelector("[data-chapter-numeral]");

        if (draws.length > 0) {
          gsap.set(draws, { strokeDasharray: 1, strokeDashoffset: 1 });
          gsap.to(draws, {
            strokeDashoffset: 0,
            duration: 1.05,
            stagger: 0.14,
            ease: "power3.out",
            scrollTrigger: {
              trigger: row,
              start: "top 80%",
              once: true,
            },
          });
        }

        if (reveals.length > 0) {
          gsap.fromTo(
            reveals,
            { y: 28, autoAlpha: 0 },
            {
              y: 0,
              autoAlpha: 1,
              duration: 0.82,
              stagger: 0.08,
              ease: "power3.out",
              scrollTrigger: {
                trigger: row,
                start: "top 82%",
                once: true,
              },
            },
          );
        }

        if (numeral && freezeSec === null) {
          gsap.fromTo(
            numeral,
            { y: -14 },
            {
              y: 16,
              ease: "none",
              scrollTrigger: {
                trigger: row,
                start: "top bottom",
                end: "bottom top",
                scrub: 1.0,
              },
            },
          );
        }
      });

      // 4. Desktop quickTo Magnetic Keycaps
      if (
        freezeSec === null &&
        !window.matchMedia("(pointer: coarse)").matches
      ) {
        gsap.utils
          .toArray<HTMLElement>("[data-magnetic]")
          .forEach((element) => {
            const strength = Number(element.dataset.magnetic || 0.15);
            const xTo = gsap.quickTo(element, "x", {
              duration: 0.42,
              ease: "power3.out",
            });
            const yTo = gsap.quickTo(element, "y", {
              duration: 0.42,
              ease: "power3.out",
            });

            const onMove = (event: PointerEvent) => {
              const rect = element.getBoundingClientRect();
              const x = (event.clientX - rect.left - rect.width / 2) * strength;
              const y = (event.clientY - rect.top - rect.height / 2) * strength;
              xTo(x);
              yTo(y);
            };
            const onLeave = () => {
              xTo(0);
              yTo(0);
            };

            element.addEventListener("pointermove", onMove);
            element.addEventListener("pointerleave", onLeave);
            cleanups.push(() => {
              element.removeEventListener("pointermove", onMove);
              element.removeEventListener("pointerleave", onLeave);
            });
          });
      }

      ScrollTrigger.refresh();
    }, root);

    return () => {
      cleanups.forEach((fn) => fn());
      ctx.revert();
      gsap.ticker.remove(onTick);
      lenis?.destroy();
    };
  }, []);

  return (
    <main
      ref={rootRef}
      className="mx-auto flex max-w-7xl flex-col gap-10 px-4 py-6 md:px-6 md:py-10"
    >
      {/* ACT I: Asymmetric Industrial Field-Instrument Spec-Sheet Hero */}
      <section
        aria-label="Qlear programmable clearinghouse specification"
        className="overflow-hidden rounded-2xl border border-[#e0e0ce]/22 bg-[#141414] shadow-[0_24px_56px_rgba(0,0,0,0.48)]"
      >
        {/* Top Metadata Ruler Strip */}
        <div
          data-hero-ruler
          className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1.5 border-b border-[#e0e0ce]/16 bg-[#000000] px-4 py-2.5 font-mono text-[11px] text-[#e0e0ce]/75 md:px-6"
        >
          <div className="flex items-center gap-2">
            <span className="inline-block h-2 w-2 rounded-full bg-[#f2af29]" />
            <span className="font-bold tracking-wider text-[#e0e0ce]">
              QLEAR SPEC // REV 44005
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 tabular-nums">
            <span>
              ASSET: <strong className="text-[#f2af29]">6-DEC tUSD8</strong>
            </span>
            <span>
              DEPLOY BLOCK: <strong className="text-[#e0e0ce]">#5,168,304</strong>
            </span>
            <span>
              ROOT SEAL:{" "}
              <strong className="text-[#f2af29]">
                NIST ML-DSA-65 (3,309 B)
              </strong>
            </span>
          </div>
        </div>

        {/* Asymmetric 7 / 5 Chamber Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12">
          {/* Left Chamber: Monumental Kinetic Editorial Poster */}
          <div className="flex flex-col justify-between border-b border-[#e0e0ce]/16 p-6 md:p-9 lg:col-span-7 lg:border-r lg:border-b-0">
            <div>
              <div className="mb-5 flex flex-wrap items-center gap-2">
                <span className="rounded bg-[#f2af29] px-2.5 py-0.5 font-mono text-xs font-bold text-[#000000]">
                  00 · PRODUCT ARCHITECTURE
                </span>
                <StatusPill status="Quantum Seal Active" />
                <StatusPill status="Abelian ZK-Verified" />
              </div>

              <h1
                aria-label="Every payment earns its release or returns home."
                className="font-display text-[38px] leading-[1.06] font-extrabold tracking-[-0.035em] text-[#e0e0ce] md:text-[56px] lg:text-[62px]"
              >
                <span
                  aria-hidden="true"
                  className="block overflow-hidden pb-1"
                >
                  <span data-hero-line className="block will-change-transform">
                    Every payment
                  </span>
                </span>
                <span
                  aria-hidden="true"
                  className="block overflow-hidden pb-1"
                >
                  <span data-hero-line className="block will-change-transform">
                    earns its release
                  </span>
                </span>
                <span
                  aria-hidden="true"
                  className="block overflow-hidden pb-2"
                >
                  <span
                    data-hero-line
                    className="relative inline-block will-change-transform"
                  >
                    <span className="text-[#f2af29]">or returns home.</span>
                    <svg
                      viewBox="0 0 260 12"
                      fill="none"
                      preserveAspectRatio="none"
                      aria-hidden="true"
                      className="pointer-events-none absolute -bottom-1 left-0 h-3 w-full"
                    >
                      <path
                        data-hero-underline
                        pathLength={1}
                        d="M 3 8 C 72 3, 188 3, 257 7"
                        stroke="#f2af29"
                        strokeWidth="3"
                        strokeLinecap="round"
                      />
                    </svg>
                  </span>
                </span>
              </h1>

              <p
                data-hero-copy
                className="mt-6 max-w-[54ch] font-sans text-base leading-relaxed text-[#e0e0ce]/82 md:text-[17px]"
              >
                Autonomous AI agents and paid APIs cannot operate safely on
                one-way stablecoin transfers. Qlear holds every 6-decimal{" "}
                <code className="rounded border border-[#e0e0ce]/20 bg-[#000000] px-1.5 py-0.5 text-xs text-[#f2af29]">
                  tUSD8
                </code>{" "}
                payment inside a self-custodying{" "}
                <code className="rounded border border-[#e0e0ce]/20 bg-[#000000] px-1.5 py-0.5 text-xs text-[#f2af29]">
                  ERC-6551
                </code>{" "}
                escrow note on QDay Aevum, verifies delivery on-chain via{" "}
                <code className="rounded border border-[#e0e0ce]/20 bg-[#000000] px-1.5 py-0.5 text-xs text-[#f2af29]">
                  ERC-8004
                </code>
                , and seals root vault keys with a 3,309-byte{" "}
                <code className="rounded border border-[#e0e0ce]/20 bg-[#000000] px-1.5 py-0.5 text-xs text-[#f2af29]">
                  ML-DSA-65
                </code>{" "}
                lattice proof.
              </p>
            </div>

            {/* Tactile Hardware Keycap Action Row */}
            <div
              data-hero-ctas
              className="mt-8 flex flex-col gap-5 border-t border-[#e0e0ce]/16 pt-6"
            >
              <div className="flex flex-wrap items-stretch gap-3">
                <div data-magnetic="0.14" className="inline-flex">
                  <Link
                    href="/"
                    className="group flex min-h-16 items-center gap-4 rounded-xl border border-[#000000]/40 bg-[#f2af29] px-5 py-3 text-[#000000] no-underline shadow-[inset_0_1px_0_rgba(255,255,255,0.45),0_12px_28px_rgba(0,0,0,0.4)] transition-[filter] duration-200 hover:brightness-105"
                  >
                    <div className="flex flex-col">
                      <span className="font-mono text-[10px] font-bold tracking-[0.18em] uppercase">
                        &gt;&gt;&gt; STAGE 01
                      </span>
                      <span className="mt-0.5 font-sans text-base font-extrabold tracking-tight">
                        Launch Live 3-Step Demo
                      </span>
                    </div>
                    <ArrowRight
                      size={18}
                      strokeWidth={2.5}
                      aria-hidden="true"
                      className="relative left-0 transition-[left] duration-200 group-hover:left-1 motion-reduce:transition-none"
                    />
                  </Link>
                </div>

                <div data-magnetic="0.12" className="inline-flex">
                  <Link href="/notes" className="inline-flex no-underline">
                    <CinderLatchButton className="min-h-16 px-5">
                      <Shield size={16} className="text-[#f2af29]" />
                      <span>Inspect Chain 44005 Notes</span>
                    </CinderLatchButton>
                  </Link>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 font-mono text-xs text-[#e0e0ce]/65">
                <span>
                  ZERO WALLET EXTENSION REQUIRED · IN-BROWSER SESSION KEY
                </span>
                <Link
                  href="/developers"
                  className="inline-flex items-center gap-1 font-bold text-[#f2af29] no-underline hover:underline"
                >
                  <span>3,309B Forgery Lab</span>
                  <ArrowUpRight size={13} aria-hidden="true" />
                </Link>
              </div>
            </div>
          </div>

          {/* Right Chamber: Self-Playing 4-Phase Mechanical Clearing Instrument */}
          <div data-hero-stage className="lg:col-span-5">
            <ClearingEngineStage
              initialPhaseParam={freezePhaseParam}
              reducedMotion={reducedMotion}
            />
          </div>
        </div>
      </section>

      {/* ACT II: Live On-Chain Proof Ledger Strip (Chain 44005 Verified Telemetry) */}
      <section
        data-kpi-strip
        aria-label="Live QDay Aevum Chain 44005 clearing metrics"
        className="grid grid-cols-2 gap-3 md:grid-cols-4"
      >
        <div
          data-kpi-card
          className="relative overflow-hidden rounded-xl border border-[#e0e0ce]/18 bg-[#000000] p-4 md:p-5"
        >
          <div
            aria-hidden="true"
            className="absolute inset-x-0 top-0 h-[2px] bg-[#f2af29]"
          />
          <div className="font-mono text-[10px] font-bold tracking-[0.16em] text-[#e0e0ce]/60 uppercase">
            VERIFIED CONTRACTS
          </div>
          <div className="kpi-value mt-2 text-[23px] leading-none text-[#f2af29] md:text-[38px]">
            7 / 7
          </div>
          <div className="mt-1.5 font-sans text-xs text-[#e0e0ce]/70">
            Blockscout source-verified on Chain 44005
          </div>
        </div>

        <div
          data-kpi-card
          className="relative overflow-hidden rounded-xl border border-[#e0e0ce]/18 bg-[#000000] p-4 md:p-5"
        >
          <div
            aria-hidden="true"
            className="absolute inset-x-0 top-0 h-[2px] bg-[#e0e0ce]"
          />
          <div className="font-mono text-[10px] font-bold tracking-[0.16em] text-[#e0e0ce]/60 uppercase">
            LIVE VAULT RESERVE
          </div>
          <div className="kpi-value mt-2 text-[23px] leading-none text-[#e0e0ce] md:text-[38px]">
            {metrics.vaultReserveFormatted}
          </div>
          <div className="mt-1.5 font-sans text-xs text-[#e0e0ce]/70">
            6-decimal tUSD8 · Quantum Nonce #{metrics.pqcNonce}
          </div>
        </div>

        <div
          data-kpi-card
          className="relative overflow-hidden rounded-xl border border-[#e0e0ce]/18 bg-[#000000] p-4 md:p-5"
        >
          <div
            aria-hidden="true"
            className="absolute inset-x-0 top-0 h-[2px] bg-[#ad343e]"
          />
          <div className="font-mono text-[10px] font-bold tracking-[0.16em] text-[#e0e0ce]/60 uppercase">
            ESCROW NOTES MINTED
          </div>
          <div className="kpi-value mt-2 text-[23px] leading-none text-[#e0e0ce] md:text-[38px]">
            {String(metrics.totalNotes).padStart(2, "0")}
          </div>
          <div className="mt-1.5 font-sans text-xs text-[#e0e0ce]/70">
            {metrics.totalFundedFormatted} tUSD8 cleared &amp; conserved
          </div>
        </div>

        <div
          data-kpi-card
          className="relative overflow-hidden rounded-xl border border-[#e0e0ce]/18 bg-[#000000] p-4 md:p-5"
        >
          <div
            aria-hidden="true"
            className="absolute inset-x-0 top-0 h-[2px] bg-[#f2af29]"
          />
          <div className="font-mono text-[10px] font-bold tracking-[0.16em] text-[#e0e0ce]/60 uppercase">
            ABELIAN ZK BATCH
          </div>
          <div className="kpi-value mt-2 text-[23px] leading-none text-[#f2af29] md:text-[38px]">
            {telemetry.verifiedBatch !== null
              ? `#${telemetry.verifiedBatch.toLocaleString("en-US")}`
              : "#702,297"}
          </div>
          <div className="mt-1.5 font-sans text-xs text-[#e0e0ce]/70">
            Post-quantum L1 settlement anchor
          </div>
        </div>
      </section>

      {/* ACT III: Swiss Numbered Architecture Chapters (01 — 04) */}
      <section
        aria-label="Four-layer clearinghouse architecture"
        className="overflow-hidden rounded-2xl border border-[#e0e0ce]/20 bg-[#141414]"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e0e0ce]/16 bg-[#000000] px-5 py-4 md:px-8">
          <div>
            <span className="font-mono text-xs font-bold tracking-wider text-[#f2af29] uppercase">
              ARCHITECTURAL ANATOMY // 04 LAYERS
            </span>
            <h2 className="mt-1 font-display text-2xl font-extrabold text-[#e0e0ce] md:text-3xl">
              Why irreversible transfers fail autonomous commerce
            </h2>
          </div>
          <span className="font-mono text-xs text-[#e0e0ce]/60">
            SHANGHAI EVM · ZERO CANCUN OPCODES
          </span>
        </div>

        {/* CHAPTER 01 */}
        <article
          data-chapter-row
          className="grid grid-cols-1 items-start gap-6 border-b border-[#e0e0ce]/16 p-6 md:p-8 lg:grid-cols-12"
        >
          <div className="lg:col-span-2">
            <span
              data-chapter-numeral
              className="kpi-value inline-block text-[54px] leading-none text-[#f2af29] md:text-[68px]"
            >
              01
            </span>
            <div className="mt-1 font-mono text-[11px] font-bold tracking-wider text-[#e0e0ce]/55 uppercase">
              ERC-721 + ERC-6551
            </div>
          </div>

          <div data-chapter-reveal className="flex flex-col gap-3 lg:col-span-5">
            <h3 className="font-display text-2xl leading-snug font-bold text-[#e0e0ce] md:text-[28px]">
              Self-Custodying Escrow Invoices &amp; 1-Tx Receivable Cashout
            </h3>
            <p className="max-w-[50ch] text-sm leading-relaxed text-[#e0e0ce]/80 md:text-[15px]">
              Instead of pooling buyer funds inside a monolithic escrow
              honeypot, every Qlear order mints an{" "}
              <code className="mono text-[#f2af29]">ERC-721</code> SLA Clearing
              Note that deploys and owns its own deterministic{" "}
              <code className="mono text-[#e0e0ce]">ERC-6551</code> Token-Bound
              Vault. Vendors needing immediate liquidity sell the Note NFT via
              atomic{" "}
              <code className="mono text-[#f2af29]">
                factorNoteWithAuthorization
              </code>
              ; when delivery passes verification, principal settles directly to{" "}
              <code className="mono text-[#e0e0ce]">ownerOf(noteId)</code>.
            </p>
            <div className="pt-2">
              <Link href="/notes" className="inline-flex no-underline">
                <InsetButton variant="gold" size="md">
                  <span>Open 02 · Invoices &amp; Early Cashout</span>
                  <ArrowRight size={14} aria-hidden="true" />
                </InsetButton>
              </Link>
            </div>
          </div>

          <div data-chapter-reveal className="lg:col-span-5">
            <InkStampDocumentCard
              reference="CHAIN 44005 · NOTE #2 (FACTORED)"
              title="alpha-data.qday"
              subtitle="ERC-6551 Vault 0x742C...c36D"
              amountLabel="0.20 tUSD8"
              rows={[
                { label: "Upfront Factor Cashout", value: "0.198 tUSD8 (1 tx)" },
                { label: "ERC-8004 Final Score", value: "98 / 100 (Verified)" },
                { label: "Settled To Factor", value: "0x4f41...681E" },
              ]}
              status="Abelian ZK-Verified"
              stampLabel="FACTORED · SETTLED"
              stampTone="settled"
            />
          </div>
        </article>

        {/* CHAPTER 02 */}
        <article
          data-chapter-row
          className="grid grid-cols-1 items-start gap-6 border-b border-[#e0e0ce]/16 p-6 md:p-8 lg:grid-cols-12"
        >
          <div className="lg:col-span-2">
            <span
              data-chapter-numeral
              className="kpi-value inline-block text-[54px] leading-none text-[#ad343e] md:text-[68px]"
            >
              02
            </span>
            <div className="mt-1 font-mono text-[11px] font-bold tracking-wider text-[#e0e0ce]/55 uppercase">
              ERC-8004 ORACLE
            </div>
          </div>

          <div data-chapter-reveal className="flex flex-col gap-3 lg:col-span-5">
            <h3 className="font-display text-2xl leading-snug font-bold text-[#e0e0ce] md:text-[28px]">
              Confirmation of Payee &amp; Automatic On-Chain Chargebacks
            </h3>
            <p className="max-w-[50ch] text-sm leading-relaxed text-[#e0e0ce]/80 md:text-[15px]">
              Before a single micro-unit of{" "}
              <code className="mono text-[#f2af29]">tUSD8</code> leaves your
              vault,{" "}
              <code className="mono text-[#e0e0ce]">
                QlearERC8004Registry.verifyPayee
              </code>{" "}
              confirms the vendor handle, destination wallet, and minimum
              reputation score. After HTTP delivery, deterministic schema and
              latency checks score the payload{" "}
              <code className="mono text-[#e0e0ce]">0–100</code>: passing scores
              disburse funds minus a{" "}
              <code className="mono text-[#f2af29]">25 bps</code> clearing fee,
              while failures refund{" "}
              <code className="mono text-[#e0e0ce]">100%</code> of principal
              back to your vault with zero human arbitration.
            </p>
            <div className="pt-2">
              <Link href="/" className="inline-flex no-underline">
                <InsetButton variant="crimson" size="md">
                  <span>Test Scenario 02 Chargeback Refund</span>
                  <ArrowRight size={14} aria-hidden="true" />
                </InsetButton>
              </Link>
            </div>
          </div>

          <div data-chapter-reveal className="lg:col-span-5">
            <div className="overflow-hidden rounded-xl border border-[#e0e0ce]/18 bg-[#000000] p-4">
              <div className="mb-3 flex items-center justify-between font-mono text-[11px] text-[#e0e0ce]/65">
                <span>VERDICT ROUTING SCHEMATIC</span>
                <span className="text-[#f2af29]">0% FEE ON REFUND</span>
              </div>

              <svg
                viewBox="0 0 360 132"
                className="block h-auto w-full"
                role="img"
                aria-label="ERC-8004 validation branching to vendor settlement or automatic buyer refund"
              >
                <rect
                  x="10"
                  y="44"
                  width="98"
                  height="44"
                  rx="7"
                  fill="#141414"
                  stroke="rgba(224,224,206,0.3)"
                />
                <text
                  x="59"
                  y="63"
                  textAnchor="middle"
                  fill="#e0e0ce"
                  fontSize="9"
                  fontFamily="var(--font-mono)"
                  fontWeight="700"
                >
                  ERC-8004
                </text>
                <text
                  x="59"
                  y="77"
                  textAnchor="middle"
                  fill="#f2af29"
                  fontSize="8.5"
                  fontFamily="var(--font-mono)"
                >
                  SCHEMA CHECK
                </text>

                {/* Upper Branch: >= 85/100 */}
                <path
                  data-svg-draw
                  pathLength={1}
                  d="M 108 56 C 154 56, 156 26, 208 26"
                  fill="none"
                  stroke="#f2af29"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                />
                <rect
                  x="208"
                  y="8"
                  width="142"
                  height="38"
                  rx="7"
                  fill="#f2af29"
                />
                <text
                  x="279"
                  y="24"
                  textAnchor="middle"
                  fill="#000000"
                  fontSize="8.5"
                  fontFamily="var(--font-mono)"
                  fontWeight="700"
                >
                  SCORE &gt;= 85 / 100
                </text>
                <text
                  x="279"
                  y="37"
                  textAnchor="middle"
                  fill="#000000"
                  fontSize="8"
                  fontFamily="var(--font-mono)"
                >
                  INSTANT VENDOR PAYOUT
                </text>

                {/* Lower Branch: < 85/100 */}
                <path
                  data-svg-draw
                  pathLength={1}
                  d="M 108 76 C 154 76, 156 104, 208 104"
                  fill="none"
                  stroke="#ad343e"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                />
                <rect
                  x="208"
                  y="85"
                  width="142"
                  height="38"
                  rx="7"
                  fill="#ad343e"
                />
                <text
                  x="279"
                  y="101"
                  textAnchor="middle"
                  fill="#e0e0ce"
                  fontSize="8.5"
                  fontFamily="var(--font-mono)"
                  fontWeight="700"
                >
                  SCORE 12 / 100 (BREACH)
                </text>
                <text
                  x="279"
                  y="114"
                  textAnchor="middle"
                  fill="#e0e0ce"
                  fontSize="8"
                  fontFamily="var(--font-mono)"
                >
                  100% BUYER CHARGEBACK
                </text>
              </svg>
            </div>
          </div>
        </article>

        {/* CHAPTER 03 */}
        <article
          data-chapter-row
          className="grid grid-cols-1 items-start gap-6 border-b border-[#e0e0ce]/16 p-6 md:p-8 lg:grid-cols-12"
        >
          <div className="lg:col-span-2">
            <span
              data-chapter-numeral
              className="kpi-value inline-block text-[54px] leading-none text-[#f2af29] md:text-[68px]"
            >
              03
            </span>
            <div className="mt-1 font-mono text-[11px] font-bold tracking-wider text-[#e0e0ce]/55 uppercase">
              FIPS 204 ML-DSA-65
            </div>
          </div>

          <div data-chapter-reveal className="flex flex-col gap-3 lg:col-span-5">
            <h3 className="font-display text-2xl leading-snug font-bold text-[#e0e0ce] md:text-[28px]">
              Two-Speed Hybrid Post-Quantum Vault Sovereignty
            </h3>
            <p className="max-w-[50ch] text-sm leading-relaxed text-[#e0e0ce]/80 md:text-[15px]">
              Verifying lattice signatures on every{" "}
              <code className="mono text-[#e0e0ce]">0.05 tUSD8</code> API call
              would waste millions of gas. Qlear separates{" "}
              <strong className="text-[#e0e0ce]">Plane I</strong> (gasless{" "}
              <code className="mono">EIP-3009</code> deposits, scoped 3-strike
              agent mandates, and the{" "}
              <code className="mono text-[#e0e0ce]">29,953</code>-gas{" "}
              <code className="mono">triggerBrake()</code> freeze switch) from{" "}
              <strong className="text-[#f2af29]">Plane II</strong>: unfreezing,
              lifting daily ceilings, clearing lockouts, and rotating a stolen
              ECDSA owner key require an on-chain verified 3,309-byte{" "}
              <code className="mono text-[#f2af29]">ML-DSA-65</code> signature
              via{" "}
              <code className="mono">{shortHex(OFFICIAL_MLDSA65_VERIFIER, 8, 4)}</code>.
            </p>
            <div className="pt-2">
              <Link href="/treasury" className="inline-flex no-underline">
                <InsetButton variant="obsidian" size="md">
                  <span>Configure 03 · Vault &amp; Quantum Lock</span>
                  <ArrowRight size={14} aria-hidden="true" />
                </InsetButton>
              </Link>
            </div>
          </div>

          <div data-chapter-reveal className="flex flex-col gap-3 lg:col-span-5">
            <div className="rounded-xl border border-[#e0e0ce]/18 bg-[#1f1f1f] p-4">
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs font-bold text-[#e0e0ce]">
                  PLANE I · CLASSICAL EDGE
                </span>
                <span className="rounded bg-[#000000] px-2 py-0.5 font-mono text-[11px] font-bold text-[#e0e0ce]">
                  29,953 GAS BRAKE
                </span>
              </div>
              <p className="mt-1.5 text-xs text-[#e0e0ce]/75">
                EIP-3009 deposits · Per-tx &amp; daily caps · 3-strike
                non-reverting lockout · Instant freeze brake
              </p>
            </div>

            <div className="rounded-xl border border-[#f2af29]/55 bg-[#000000] p-4">
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs font-bold text-[#f2af29]">
                  PLANE II · ML-DSA-65 ROOT SEAL
                </span>
                <span className="rounded bg-[#f2af29] px-2 py-0.5 font-mono text-[11px] font-bold text-[#000000]">
                  1,952B PK + 3,309B SIG
                </span>
              </div>
              <p className="mt-1.5 text-xs text-[#e0e0ce]/80">
                Unfreeze vault · Reset 3-strike lockout · Change daily ceiling ·
                Rotate compromised ECDSA owner key in-place
              </p>
            </div>
          </div>
        </article>

        {/* CHAPTER 04 */}
        <article
          data-chapter-row
          className="grid grid-cols-1 items-start gap-6 p-6 md:p-8 lg:grid-cols-12"
        >
          <div className="lg:col-span-2">
            <span
              data-chapter-numeral
              className="kpi-value inline-block text-[54px] leading-none text-[#e0e0ce] md:text-[68px]"
            >
              04
            </span>
            <div className="mt-1 font-mono text-[11px] font-bold tracking-wider text-[#e0e0ce]/55 uppercase">
              HTTP x402 + MCP
            </div>
          </div>

          <div data-chapter-reveal className="flex flex-col gap-3 lg:col-span-5">
            <h3 className="font-display text-2xl leading-snug font-bold text-[#e0e0ce] md:text-[28px]">
              Drop-In HTTP x402 Checkout, Prompt Quarantine &amp; @qlear/mcp
            </h3>
            <p className="max-w-[50ch] text-sm leading-relaxed text-[#e0e0ce]/80 md:text-[15px]">
              Any HTTP endpoint becomes SLA-escrowed by returning{" "}
              <code className="mono text-[#f2af29]">402 Payment Required</code>{" "}
              with typed <code className="mono">X-Payment-*</code> headers and a{" "}
              <code className="mono">schemaHash</code>. On the client side,{" "}
              <code className="mono text-[#e0e0ce]">@qlear/sdk</code> and the
              6-tool <code className="mono text-[#f2af29]">@qlear/mcp</code>{" "}
              server quarantine prompt-injection strings before signing, verify
              on-chain Note funding, and track Abelian L1 ZK-finality batches.
            </p>
            <div className="pt-2">
              <Link href="/developers" className="inline-flex no-underline">
                <InsetButton variant="parchment" size="md">
                  <span>Explore 04 · Forgery Lab &amp; SDK Docs</span>
                  <ArrowRight size={14} aria-hidden="true" />
                </InsetButton>
              </Link>
            </div>
          </div>

          <div data-chapter-reveal className="lg:col-span-5">
            <TerminalLogCard
              title="x402-escrow-handshake — qlear-sdk"
              prompt="$"
              lines={[
                {
                  type: "cmd",
                  text: "GET /api/x402/market-intel -> HTTP 402 (0.05 tUSD8 · minScore 85)",
                },
                {
                  type: "ok",
                  text: "ERC-8004 verifyPayee('alpha-data.qday') -> 96/100 verified",
                },
                {
                  type: "ok",
                  text: "Minted ERC-6551 SLA Note #1 -> X-Payment-Note: 1",
                },
                {
                  type: "ok",
                  text: "HTTP 200 schemaHash matched -> 100/100 settled on Chain 44005",
                },
              ]}
              status="ERC-4337 EntryPoint v0.7 & Kernel v3.1 compatible"
            />
          </div>
        </article>
      </section>

      {/* ACT IV: Archival Bone-Parchment Chain 44005 Registry Sheet & Console Launch Dock */}
      <section
        aria-label="Blockscout-verified Chain 44005 registry certificate"
        className="relative overflow-hidden rounded-2xl border-2 border-[#000000]/30 bg-[#e0e0ce] p-6 text-[#000000] shadow-[0_22px_50px_rgba(0,0,0,0.42)] md:p-9"
      >
        <div className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-[#000000]/20 pb-6">
          <div className="max-w-2xl">
            <div className="font-mono text-xs font-bold tracking-[0.18em] text-[#474747] uppercase">
              ARCHIVAL DEPLOYMENT CERTIFICATE // QDAY AEVUM CHAIN 44005
            </div>
            <h2 className="mt-1.5 font-display text-3xl leading-tight font-extrabold text-[#000000] md:text-4xl">
              All 7 Qlear Contracts Deployed &amp; Source-Verified Live
            </h2>
            <p className="mt-2 max-w-[58ch] font-sans text-sm text-[#474747] md:text-[15px]">
              Every address below is live on{" "}
              <code className="mono font-bold text-[#000000]">
                https://rpc-test.qday.info
              </code>{" "}
              starting at block{" "}
              <code className="mono font-bold text-[#000000]">#5,168,304</code>.
              Click any contract to inspect its verified Solidity source on
              Blockscout, or jump straight into any stage of the console.
            </p>
          </div>

          <div className="shrink-0 -rotate-6 rounded-md border-2 border-[#000000] bg-[#f2af29] px-3.5 py-1.5 font-mono text-xs font-bold tracking-[0.2em] text-[#000000] uppercase shadow-[0_3px_0_#000000]">
            7/7 VERIFIED
          </div>
        </div>

        <div className="mt-6 grid grid-cols-1 gap-2.5 md:grid-cols-2 lg:grid-cols-4">
          {VERIFIED_CONTRACTS.map((c) => {
            const url = explorerAddressUrl(c.address, AEVUM_CHAIN_ID);
            return (
              <a
                key={c.code}
                href={url ? `${url}#code` : "#"}
                target="_blank"
                rel="noreferrer"
                className="group flex flex-col justify-between rounded-xl border border-[#000000]/20 bg-[#d5d5c1] p-3.5 text-[#000000] no-underline transition-colors hover:border-[#000000] hover:bg-[#e0e0ce]"
              >
                <div>
                  <div className="flex items-center justify-between font-mono text-[10px] font-bold text-[#474747]">
                    <span>CONTRACT {c.code}</span>
                    <ExternalLinkIcon size={11} />
                  </div>
                  <div className="mt-1 font-sans text-sm font-extrabold text-[#000000]">
                    {c.name}
                  </div>
                  <div className="mt-0.5 font-sans text-xs text-[#474747]">
                    {c.role}
                  </div>
                </div>
                <div className="mt-3 border-t border-[#000000]/14 pt-2 font-mono text-xs font-bold text-[#000000] tabular-nums group-hover:underline">
                  {shortHex(c.address, 8, 6)}
                </div>
              </a>
            );
          })}

          {/* 8th slot: Official Selectorless ML-DSA-65 Predeploy Verifier */}
          <a
            href={`${explorerAddressUrl(OFFICIAL_MLDSA65_VERIFIER, AEVUM_CHAIN_ID)}`}
            target="_blank"
            rel="noreferrer"
            className="group flex flex-col justify-between rounded-xl border border-[#000000] bg-[#000000] p-3.5 text-[#e0e0ce] no-underline"
          >
            <div>
              <div className="flex items-center justify-between font-mono text-[10px] font-bold text-[#f2af29]">
                <span>FIPS 204 VERIFIER</span>
                <ExternalLinkIcon size={11} />
              </div>
              <div className="mt-1 font-sans text-sm font-extrabold text-[#e0e0ce]">
                eth-act/ml-dsa-fv v3
              </div>
              <div className="mt-0.5 font-sans text-xs text-[#e0e0ce]/70">
                23,422B on-chain lattice verifier
              </div>
            </div>
            <div className="mt-3 border-t border-[#e0e0ce]/18 pt-2 font-mono text-xs font-bold text-[#f2af29] tabular-nums group-hover:underline">
              {shortHex(OFFICIAL_MLDSA65_VERIFIER, 8, 6)}
            </div>
          </a>
        </div>

        {/* Bottom 4-Stage Console Entry Dock */}
        <div className="mt-7 flex flex-wrap items-center justify-between gap-4 border-t-2 border-[#000000]/20 pt-6">
          <div className="font-sans text-sm font-bold text-[#000000]">
            Enter the live 4-stage clearinghouse console:
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              href="/"
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border-2 border-[#000000] bg-[#000000] px-4 py-2 font-sans text-xs font-bold text-[#f2af29] no-underline hover:bg-[#141414]"
            >
              <span className="font-mono">01</span>
              <span>Pay &amp; Verify Demo</span>
              <ArrowRight size={14} aria-hidden="true" />
            </Link>
            <Link
              href="/notes"
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-[#000000]/30 bg-[#d5d5c1] px-4 py-2 font-sans text-xs font-bold text-[#000000] no-underline hover:border-[#000000]"
            >
              <span className="font-mono">02</span>
              <span>Invoices &amp; Cashout</span>
            </Link>
            <Link
              href="/treasury"
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-[#000000]/30 bg-[#d5d5c1] px-4 py-2 font-sans text-xs font-bold text-[#000000] no-underline hover:border-[#000000]"
            >
              <span className="font-mono">03</span>
              <span>Vault &amp; Rules</span>
            </Link>
            <Link
              href="/developers"
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-[#000000]/30 bg-[#d5d5c1] px-4 py-2 font-sans text-xs font-bold text-[#000000] no-underline hover:border-[#000000]"
            >
              <span className="font-mono">04</span>
              <span>Proof &amp; SDK</span>
            </Link>
          </div>
        </div>
      </section>
    </main>
  );
}
