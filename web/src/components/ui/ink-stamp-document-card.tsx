"use client";

import {
  forwardRef,
  type ComponentPropsWithoutRef,
  type ReactNode,
} from "react";
import { FileText } from "lucide-react";

import { cn } from "@/lib/cn";

export type InkStampTone = "settled" | "crimson" | "escrowed";

export type InkStampMetaRow = Readonly<{
  label: string;
  value: ReactNode;
}>;

export type InkStampDocumentCardProps = Readonly<
  {
    title?: string;
    reference?: string;
    subtitle?: string;
    amountLabel?: string;
    rows?: readonly InkStampMetaRow[];
    stampLabel?: string;
    stampTone?: InkStampTone;
    status?: ReactNode;
    actions?: ReactNode;
    selected?: boolean;
  } & ComponentPropsWithoutRef<"div">
>;

const STAMP_STYLE: Record<InkStampTone, string> = {
  settled:
    "border-2 border-[#000000] bg-[#f2af29] text-[#000000] shadow-[0_2px_0_rgba(0,0,0,0.35)]",
  crimson:
    "border-2 border-[#ad343e] bg-[#ad343e] text-[#e0e0ce] shadow-[0_2px_0_rgba(0,0,0,0.3)]",
  escrowed:
    "border-2 border-[#000000] bg-[#d5d5c1] text-[#000000] shadow-[0_2px_0_rgba(0,0,0,0.22)]",
};

export const InkStampDocumentCard = forwardRef<
  HTMLDivElement,
  InkStampDocumentCardProps
>(
  (
    {
      className,
      title = "SLA Clearing Note",
      reference = "ERC-6551 · NOTE",
      subtitle,
      amountLabel,
      rows = [],
      stampLabel = "SETTLED",
      stampTone = "settled",
      status,
      actions,
      selected = false,
      children,
      ...props
    },
    ref,
  ) => {
    return (
      <div
        ref={ref}
        data-slot="ink-stamp-document-card"
        className={cn(
          "relative overflow-hidden rounded-xl border bg-[#e0e0ce] p-5 font-sans text-[#000000] transition-[border-color,box-shadow] duration-200 motion-reduce:transition-none",
          selected
            ? "border-[#f2af29] shadow-[0_0_0_2px_#f2af29,0_12px_28px_rgba(0,0,0,0.34)]"
            : "border-[#000000]/22 shadow-[0_8px_20px_rgba(0,0,0,0.24)]",
          className,
        )}
        {...props}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="font-mono text-[10px] font-bold tracking-[0.16em] text-[#474747] uppercase">
              {reference}
            </p>
            <h3 className="mt-1.5 font-display text-[21px] leading-snug font-bold tracking-[-0.025em] text-[#000000]">
              {title}
            </h3>
            {subtitle && (
              <p className="mt-0.5 font-mono text-xs text-[#474747]">
                {subtitle}
              </p>
            )}
          </div>

          <div className="flex shrink-0 flex-col items-end gap-2">
            {amountLabel ? (
              <span className="rounded-md border border-[#000000]/22 bg-[#d5d5c1] px-2.5 py-1 font-mono text-sm font-bold text-[#000000] tabular-nums">
                {amountLabel}
              </span>
            ) : (
              <div className="flex size-9 items-center justify-center rounded-lg border border-[#000000]/16 bg-[#d5d5c1] text-[#000000]">
                <FileText size={16} aria-hidden="true" />
              </div>
            )}
          </div>
        </div>

        {rows.length > 0 && (
          <dl className="mt-4 space-y-1.5 text-xs">
            {rows.map((row) => (
              <div
                key={row.label}
                className="flex items-baseline justify-between gap-3"
              >
                <dt className="font-sans text-[#474747]">{row.label}</dt>
                <dd className="font-mono font-semibold text-[#000000] tabular-nums">
                  {row.value}
                </dd>
              </div>
            ))}
          </dl>
        )}

        {children && <div className="mt-4">{children}</div>}

        <div className="mt-4 h-px bg-[#000000]/18" />

        <div className="mt-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 font-sans text-xs font-semibold text-[#474747]">
            {status}
          </div>

          <div
            data-layer="ink-stamp"
            className={cn(
              "shrink-0 -rotate-12 rounded px-2.5 py-1 text-center select-none",
              STAMP_STYLE[stampTone],
            )}
            aria-hidden="true"
          >
            <p className="font-mono text-[10px] font-bold tracking-[0.2em] uppercase">
              {stampLabel}
            </p>
          </div>
        </div>

        {actions && <div className="mt-4">{actions}</div>}
      </div>
    );
  },
);

InkStampDocumentCard.displayName = "InkStampDocumentCard";
