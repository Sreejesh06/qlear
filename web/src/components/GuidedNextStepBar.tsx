import { ArrowRight } from "lucide-react";
import Link from "next/link";

export function GuidedNextStepBar({
  nextTitle,
  nextHref,
  description,
}: {
  currentStep?: "01" | "02" | "03" | "04";
  nextStep?: "01" | "02" | "03" | "04";
  nextTitle: string;
  nextHref: string;
  description: string;
}) {
  return (
    <section
      aria-label="Next step"
      className="glass-card glass-card-interactive flex flex-col justify-between gap-4 p-6 sm:flex-row sm:items-center sm:p-7"
    >
      <p className="m-0 max-w-2xl text-sm leading-relaxed text-white/72">
        {description}
      </p>

      <Link
        href={nextHref}
        className="btn-pill-white min-h-11 shrink-0 px-5 py-2.5 text-sm"
      >
        <span>{nextTitle}</span>
        <ArrowRight size={15} strokeWidth={2.2} aria-hidden="true" />
      </Link>
    </section>
  );
}
