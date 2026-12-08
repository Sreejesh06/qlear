export function VChevronDivider({
  showProofBar = false,
}: {
  showProofBar?: boolean;
}) {
  return (
    <div className="relative w-full overflow-hidden py-4 select-none">
      {showProofBar && (
        <div className="relative z-10 mx-auto mb-2 flex max-w-5xl flex-wrap items-center justify-center gap-x-6 gap-y-2.5 px-4 text-xs text-white/65 sm:justify-between">
          <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2">
            <span className="inline-flex items-center gap-2">
              <span className="rounded-md border border-white/14 bg-white/[0.06] px-2 py-0.5 font-mono text-[11px] font-semibold text-white">
                7/7
              </span>
              <span>Verified Contracts</span>
            </span>

            <span className="hidden h-3.5 w-px bg-white/14 sm:inline-block" />

            <span className="inline-flex items-center gap-2">
              <span className="rounded-md border border-white/14 bg-white/[0.06] px-2 py-0.5 font-mono text-[11px] font-semibold text-white">
                CHAIN 44005
              </span>
              <span>QDay Aevum Live</span>
            </span>
          </div>

          <div className="inline-flex flex-wrap items-center gap-3 rounded-full border border-white/10 bg-[#0b0a14]/80 px-4 py-1.5 text-xs backdrop-blur-md">
            <span className="text-white/55">Post-Quantum Security</span>
            <span className="font-semibold text-white">FIPS 204 ML-DSA-65</span>
            <span className="text-white/25">|</span>
            <span className="mono text-[11px] font-semibold text-[#6ee763]">
              EIP-3009 Gasless
            </span>
          </div>
        </div>
      )}

      {/* Concentric Architectural V-Chevron Hairlines */}
      <svg
        viewBox="0 0 1440 160"
        fill="none"
        preserveAspectRatio="none"
        aria-hidden="true"
        className="pointer-events-none mx-auto block h-24 w-full max-w-7xl opacity-85 sm:h-32"
      >
        <path
          d="M -40 8 L 650 132 Q 720 145 790 132 L 1480 8"
          stroke="rgba(255,255,255,0.08)"
          strokeWidth="1"
        />
        <path
          d="M 40 4 L 664 114 Q 720 125 776 114 L 1400 4"
          stroke="rgba(139,132,255,0.12)"
          strokeWidth="1"
        />
        <path
          d="M 130 2 L 678 96 Q 720 106 762 96 L 1310 2"
          stroke="rgba(255,255,255,0.05)"
          strokeWidth="1"
        />
      </svg>
    </div>
  );
}
