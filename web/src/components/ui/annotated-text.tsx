import { forwardRef, type ReactNode } from "react";

import { cn } from "@/lib/cn";

function RoughFilters() {
  return (
    <svg className="absolute h-0 w-0" aria-hidden="true">
      <defs>
        <filter id="hd-rough" x="-30%" y="-30%" width="160%" height="160%">
          <feTurbulence
            type="fractalNoise"
            baseFrequency={0.045}
            numOctaves={2}
            seed={4}
            result="n"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="n"
            scale={2.2}
            xChannelSelector="R"
            yChannelSelector="G"
          />
        </filter>
        <filter id="hd-rough-soft" x="-30%" y="-30%" width="160%" height="160%">
          <feTurbulence
            type="fractalNoise"
            baseFrequency={0.035}
            numOctaves={2}
            seed={11}
            result="n2"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="n2"
            scale={1.3}
            xChannelSelector="R"
            yChannelSelector="G"
          />
        </filter>
      </defs>
    </svg>
  );
}

function WavyDecoration({ className }: Readonly<{ className?: string }>) {
  return (
    <svg
      className={className}
      viewBox="0 0 140 14"
      fill="none"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <path
        d="M2,6 Q5.5,3 9,6 T17,6 T25,6 T33,6 T41,6 T49,6 T57,6 T65,6 T73,6 T81,6 T89,6 T97,6 T105,6 T113,6 T121,6 T129,6 T137,6"
        stroke="currentColor"
        strokeWidth={2.2}
        strokeLinecap="round"
        fill="none"
        filter="url(#hd-rough-soft)"
      />
    </svg>
  );
}

function UnderlineDecoration({ className }: Readonly<{ className?: string }>) {
  return (
    <svg
      className={className}
      viewBox="0 0 140 10"
      fill="none"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <path
        d="M3,6 C40,3 100,3 137,5"
        stroke="currentColor"
        strokeWidth={2.5}
        strokeLinecap="round"
        fill="none"
        filter="url(#hd-rough-soft)"
      />
    </svg>
  );
}

function DoubleUnderlineDecoration({
  className,
}: Readonly<{ className?: string }>) {
  return (
    <svg
      className={className}
      viewBox="0 0 140 16"
      fill="none"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <path
        d="M3,5 C40,2 100,2 137,4"
        stroke="currentColor"
        strokeWidth={2.2}
        strokeLinecap="round"
        fill="none"
        filter="url(#hd-rough-soft)"
      />
      <path
        d="M5,12 C42,9 98,10 135,11"
        stroke="currentColor"
        strokeWidth={1.8}
        strokeLinecap="round"
        fill="none"
        opacity={0.8}
        filter="url(#hd-rough-soft)"
      />
    </svg>
  );
}

function BracketDecoration({ className }: Readonly<{ className?: string }>) {
  return (
    <svg
      className={className}
      viewBox="0 0 160 60"
      fill="none"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <path
        d="M18,6 C9,7 6,12 6,30 C6,48 9,53 18,54"
        stroke="currentColor"
        strokeWidth={2.6}
        strokeLinecap="round"
        fill="none"
        filter="url(#hd-rough)"
      />
      <path
        d="M142,6 C151,7 154,12 154,30 C154,48 151,53 142,54"
        stroke="currentColor"
        strokeWidth={2.6}
        strokeLinecap="round"
        fill="none"
        filter="url(#hd-rough)"
      />
    </svg>
  );
}

const annotationStyles = {
  underline: {
    wrapper: "relative inline-block whitespace-nowrap",
    Decoration: UnderlineDecoration,
    decorationClassName:
      "pointer-events-none absolute bottom-[-0.2em] left-[-1%] h-[0.38em] w-[102%]",
    defaultColor: "text-[#f2af29]",
  },
  doubleUnderline: {
    wrapper: "relative inline-block whitespace-nowrap",
    Decoration: DoubleUnderlineDecoration,
    decorationClassName:
      "pointer-events-none absolute bottom-[-0.32em] left-[-1%] h-[0.5em] w-[102%]",
    defaultColor: "text-[#f2af29]",
  },
  wavy: {
    wrapper: "relative inline-block whitespace-nowrap",
    Decoration: WavyDecoration,
    decorationClassName:
      "pointer-events-none absolute bottom-[-0.28em] left-[-2%] h-[0.5em] w-[104%]",
    defaultColor: "text-[#f2af29]",
  },
  bracket: {
    wrapper: "relative inline-block px-[0.3em] whitespace-nowrap",
    Decoration: BracketDecoration,
    decorationClassName:
      "pointer-events-none absolute inset-y-[-0.18em] left-[-0.12em] h-[calc(100%+0.36em)] w-[calc(100%+0.24em)]",
    defaultColor: "text-[#ad343e]",
  },
} as const;

export type AnnotationVariant = keyof typeof annotationStyles;

export type AnnotatedTextProps = Readonly<{
  children: ReactNode;
  variant?: AnnotationVariant;
  color?: string;
  className?: string;
}>;

export const AnnotatedText = forwardRef<HTMLSpanElement, AnnotatedTextProps>(
  ({ children, variant = "underline", color, className }, ref) => {
    const resolvedVariant: AnnotationVariant =
      variant in annotationStyles ? variant : "underline";
    const style = annotationStyles[resolvedVariant];
    const Decoration = style.Decoration;
    const decorationClass = cn(
      style.decorationClassName,
      color ?? style.defaultColor,
    );

    return (
      <>
        <RoughFilters />
        <span
          ref={ref}
          data-slot="annotated-text"
          className={cn(style.wrapper, "text-inherit", className)}
        >
          {children}
          <Decoration className={decorationClass} />
        </span>
      </>
    );
  },
);

AnnotatedText.displayName = "AnnotatedText";
