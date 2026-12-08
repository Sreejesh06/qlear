"use client";

import {
  forwardRef,
  type ComponentPropsWithoutRef,
  type ReactNode,
} from "react";

import { cn } from "@/lib/cn";

export type TerminalLogCardProps = Readonly<
  {
    title?: string;
    status?: ReactNode;
    headerRight?: ReactNode;
  } & ComponentPropsWithoutRef<"div">
>;

export const TerminalLogCard = forwardRef<HTMLDivElement, TerminalLogCardProps>(
  (
    {
      className,
      title = "qlear-sdk",
      status,
      headerRight,
      children,
      ...props
    },
    ref,
  ) => (
    <div
      ref={ref}
      className={cn(
        "w-full overflow-hidden rounded-[24px] border border-white/10 bg-[#0f0c1a] font-mono text-xs text-white/88 shadow-[0_18px_44px_rgba(0,0,0,0.4)]",
        className,
      )}
      {...props}
    >
      <div className="flex items-center justify-between gap-3 border-b border-white/8 bg-[#11131d] px-5 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex gap-1.5" aria-hidden="true">
            <span className="h-2.5 w-2.5 rounded-full bg-[#fb7185]/80" />
            <span className="h-2.5 w-2.5 rounded-full bg-[#fbbf24]/80" />
            <span className="h-2.5 w-2.5 rounded-full bg-[#34d399]/80" />
          </div>
          <span className="truncate font-sans text-xs font-semibold text-white/80">
            {title}
          </span>
        </div>

        {headerRight && <div className="flex items-center gap-2">{headerRight}</div>}
      </div>

      <div className="p-5 leading-relaxed">{children}</div>

      {status && (
        <div className="border-t border-white/8 bg-white/[0.02] px-5 py-2.5 font-sans text-xs text-white/50">
          {status}
        </div>
      )}
    </div>
  ),
);

TerminalLogCard.displayName = "TerminalLogCard";
