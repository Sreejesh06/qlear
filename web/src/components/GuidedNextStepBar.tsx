import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { LIFECYCLE_STAGES } from "./Header";

export function GuidedNextStepBar({
  currentStep,
  nextStep,
  nextTitle,
  nextHref,
  description,
}: {
  currentStep: "01" | "02" | "03" | "04";
  nextStep: "01" | "02" | "03" | "04";
  nextTitle: string;
  nextHref: string;
  description: string;
}) {
  return (
    <section
      aria-label="Guided next step"
      className="relative overflow-hidden rounded-xl border border-[#e0e0ce]/20 bg-[#000000] p-5 shadow-[0_12px_28px_rgba(0,0,0,0.38)]"
    >
      <div
        aria-hidden="true"
        className="absolute inset-x-0 top-0 h-[2px] bg-[#f2af29]"
      />

      <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
        <div>
          <div className="flex flex-wrap items-center gap-1.5">
            {LIFECYCLE_STAGES.map((stage) => {
              const isCurrent = stage.step === currentStep;
              return (
                <span
                  key={stage.step}
                  className={`rounded px-2 py-0.5 font-mono text-[11px] font-bold ${
                    isCurrent
                      ? "bg-[#f2af29] text-[#000000]"
                      : "border border-[#e0e0ce]/16 bg-[#141414] text-[#e0e0ce]/55"
                  }`}
                >
                  {stage.step}
                </span>
              );
            })}
            <span className="ml-1 font-mono text-xs font-semibold text-[#f2af29]">
              Stage {currentStep} of 04
            </span>
          </div>
          <p className="mt-2 max-w-[60ch] font-sans text-sm text-[#e0e0ce]/80">
            {description}
          </p>
        </div>

        <Link
          href={nextHref}
          className="relative inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl border border-[#000000]/35 bg-[#f2af29] px-5 py-2.5 font-sans text-sm font-bold text-[#000000] no-underline shadow-[inset_0_1px_0_rgba(255,255,255,0.38),0_6px_16px_rgba(0,0,0,0.35)] transition-[filter] duration-150 hover:brightness-105 active:top-[1px] motion-reduce:transition-none"
        >
          <span className="font-mono text-xs font-bold">{currentStep}</span>
          <ArrowRight size={15} strokeWidth={2.5} aria-hidden="true" />
          <span>{nextTitle}</span>
        </Link>
      </div>
    </section>
  );
}
