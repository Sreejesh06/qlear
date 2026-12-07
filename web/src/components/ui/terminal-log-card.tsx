"use client";

import {
  forwardRef,
  type ComponentPropsWithoutRef,
  type ReactNode,
} from "react";
import { Command, ExternalLink } from "lucide-react";

import { cn } from "@/lib/cn";

export type TerminalLogLine = {
  id?: string;
  type: "cmd" | "out" | "ok" | "err";
  text: string;
  txHref?: string | null;
  txLabel?: string;
};

export type TerminalLogCardProps = Readonly<
  {
    title?: string;
    prompt?: string;
    lines?: readonly TerminalLogLine[];
    status?: ReactNode;
    headerRight?: ReactNode;
    showCursor?: boolean;
  } & ComponentPropsWithoutRef<"div">
>;

const lineColors: Record<TerminalLogLine["type"], string> = {
  cmd: "text-[#f2af29]",
  out: "text-[#e0e0ce]/78",
  ok: "text-[#e0e0ce]",
  err: "rounded border border-[#ad343e] bg-[#ad343e]/25 px-2 py-1 text-[#e0e0ce]",
};

export const TerminalLogCard = forwardRef<HTMLDivElement, TerminalLogCardProps>(
  (
    {
      className,
      title = "qlear-clearing — rpc",
      prompt = "qlear>",
      lines,
      status = "Chain 44005 · Shanghai EVM · 6-decimal tUSD8",
      headerRight,
      showCursor = false,
      children,
      ...props
    },
    ref,
  ) => (
    <div
      ref={ref}
      data-slot="terminal-log-card"
      className={cn(
        "w-full overflow-hidden rounded-xl border border-[#e0e0ce]/18 bg-[#000000] font-mono text-xs text-[#e0e0ce] shadow-[0_14px_32px_rgba(0,0,0,0.45)]",
        className,
      )}
      {...props}
    >
      <div
        data-slot="terminal-log-card-header"
        className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e0e0ce]/16 bg-[#141414] px-4 py-2.5"
      >
        <div className="flex items-center gap-2.5">
          <div className="flex gap-1.5" aria-hidden="true">
            <span className="h-2.5 w-2.5 rounded-full bg-[#ad343e]" />
            <span className="h-2.5 w-2.5 rounded-full bg-[#f2af29]" />
            <span className="h-2.5 w-2.5 rounded-full bg-[#e0e0ce]" />
          </div>
          <span className="truncate text-[11px] font-semibold tracking-wide text-[#e0e0ce]/80">
            {title}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {headerRight}
          <Command
            size={12}
            className="text-[#e0e0ce]/45"
            aria-hidden="true"
          />
        </div>
      </div>

      <div
        data-slot="terminal-log-card-body"
        className="px-4 py-3.5 leading-relaxed"
      >
        {children ? (
          children
        ) : (
          <div className="space-y-1.5">
            {(lines ?? []).map((line, idx) => (
              <div
                key={line.id ?? `${line.type}-${idx}-${line.text.slice(0, 24)}`}
                data-slot="terminal-log-card-line"
                className={cn(
                  "flex flex-wrap items-baseline justify-between gap-2 break-all",
                  lineColors[line.type],
                )}
              >
                <span>
                  {line.type === "cmd" && (
                    <span className="mr-1.5 font-semibold text-[#f2af29]">
                      {prompt}
                    </span>
                  )}
                  {line.type === "ok" && (
                    <span className="mr-1.5 font-bold text-[#f2af29]">✓</span>
                  )}
                  {line.text}
                </span>

                {line.txHref && (
                  <a
                    href={line.txHref}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex shrink-0 items-center gap-1 font-semibold text-[#f2af29] underline decoration-[#f2af29]/60 underline-offset-2 hover:decoration-[#f2af29]"
                  >
                    <span>{line.txLabel ?? "Explorer"}</span>
                    <ExternalLink size={11} aria-hidden="true" />
                  </a>
                )}
              </div>
            ))}
            {showCursor && (
              <p className="pt-1 text-[#e0e0ce]/55">
                <span className="text-[#f2af29]">{prompt}</span>
                <span className="ml-1.5 inline-block h-3.5 w-1.5 animate-pulse bg-[#f2af29] motion-reduce:animate-none" />
              </p>
            )}
          </div>
        )}
      </div>

      {status && (
        <div
          data-slot="terminal-log-card-footer"
          className="border-t border-[#e0e0ce]/14 bg-[#141414]/80 px-4 py-2 text-[11px] text-[#e0e0ce]/65 tabular-nums"
        >
          {status}
        </div>
      )}
    </div>
  ),
);

TerminalLogCard.displayName = "TerminalLogCard";
