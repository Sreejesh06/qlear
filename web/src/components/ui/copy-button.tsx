"use client";

import {
  forwardRef,
  useEffect,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
} from "react";
import { Check, Copy } from "lucide-react";

import { cn } from "@/lib/cn";

export type CopyButtonProps = Readonly<
  {
    value: string;
    label?: string;
    copiedLabel?: string;
    variant?: "obsidian" | "parchment";
    resetMs?: number;
  } & ComponentPropsWithoutRef<"button">
>;

const ICON_LAYER =
  "absolute inset-0 grid place-items-center transition-opacity ease-out motion-reduce:transition-none";

const LABEL_LAYER =
  "col-start-1 row-start-1 text-left transition-opacity ease-out motion-reduce:transition-none";

export const CopyButton = forwardRef<HTMLButtonElement, CopyButtonProps>(
  (
    {
      className,
      value,
      label = "Copy",
      copiedLabel = "Copied",
      variant = "obsidian",
      resetMs = 1600,
      onClick,
      ...props
    },
    ref,
  ) => {
    const [copied, setCopied] = useState(false);
    const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    useEffect(() => {
      return () => {
        if (timerRef.current !== null) {
          globalThis.clearTimeout(timerRef.current);
        }
      };
    }, []);

    const handleClick = async (event: React.MouseEvent<HTMLButtonElement>) => {
      onClick?.(event);
      try {
        await navigator.clipboard.writeText(value);
      } catch {
        // Clipboard unavailable in restricted context; preserve visual feedback.
      }
      setCopied(true);
      if (timerRef.current !== null) globalThis.clearTimeout(timerRef.current);
      timerRef.current = globalThis.setTimeout(() => setCopied(false), resetMs);
    };

    const isParchment = variant === "parchment";

    return (
      <button
        ref={ref}
        type="button"
        data-slot="copy-button"
        data-copied={copied}
        onClick={handleClick}
        className={cn(
          "inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 font-sans text-xs font-semibold ring-0 outline-none select-none",
          "transition-[background-color,box-shadow,color,border-color] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none",
          "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2af29]",
          isParchment
            ? cn(
                "border border-[#000000]/22 bg-[#e0e0ce] text-[#000000]",
                "shadow-[0_1px_2px_rgba(0,0,0,0.14),inset_0_-2px_3px_rgba(0,0,0,0.1)]",
                "hover:bg-[#d5d5c1] active:shadow-[inset_0_2px_4px_rgba(0,0,0,0.18)]",
              )
            : cn(
                "border border-[#e0e0ce]/18 bg-[#1f1f1f]",
                "shadow-[0_1px_2px_rgba(0,0,0,0.45),inset_0_-2px_3px_rgba(0,0,0,0.5)]",
                "hover:border-[#f2af29]/55 hover:bg-[#292929] active:shadow-[inset_0_2px_5px_rgba(0,0,0,0.72)]",
                copied ? "text-[#f2af29]" : "text-[#e0e0ce]",
              ),
          className,
        )}
        {...props}
      >
        <span className="relative size-3.5 shrink-0">
          <span
            aria-hidden="true"
            className={cn(
              ICON_LAYER,
              copied ? "opacity-0 duration-150" : "opacity-100 duration-200",
            )}
          >
            <Copy size={12} strokeWidth={2.1} />
          </span>
          <span
            aria-hidden="true"
            className={cn(
              ICON_LAYER,
              copied ? "opacity-100 duration-200" : "opacity-0 duration-150",
            )}
          >
            <Check size={13} strokeWidth={2.6} />
          </span>
        </span>

        <span className="grid">
          <span
            aria-hidden={copied}
            className={cn(
              LABEL_LAYER,
              copied ? "opacity-0 duration-150" : "opacity-100 duration-200",
            )}
          >
            {label}
          </span>
          <span
            aria-hidden={!copied}
            className={cn(
              LABEL_LAYER,
              copied ? "opacity-100 duration-200" : "opacity-0 duration-150",
            )}
          >
            {copiedLabel}
          </span>
        </span>

        <span className="sr-only" aria-live="polite">
          {copied ? copiedLabel : ""}
        </span>
      </button>
    );
  },
);

CopyButton.displayName = "CopyButton";
