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
    resetMs?: number;
  } & ComponentPropsWithoutRef<"button">
>;

export const CopyButton = forwardRef<HTMLButtonElement, CopyButtonProps>(
  (
    {
      className,
      value,
      label = "Copy",
      copiedLabel = "Copied",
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
        // Clipboard unavailable in restricted context
      }
      setCopied(true);
      if (timerRef.current !== null) globalThis.clearTimeout(timerRef.current);
      timerRef.current = globalThis.setTimeout(() => setCopied(false), resetMs);
    };

    return (
      <button
        ref={ref}
        type="button"
        data-slot="copy-button"
        data-copied={copied}
        onClick={handleClick}
        className={cn(
          "inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.06] px-3 py-1 font-sans text-xs font-semibold select-none",
          "transition-colors duration-150 hover:border-white/20 hover:bg-white/[0.12]",
          copied ? "text-[#34d399]" : "text-white/85",
          className,
        )}
        {...props}
      >
        {copied ? (
          <Check size={12} strokeWidth={2.5} aria-hidden="true" />
        ) : (
          <Copy size={12} strokeWidth={2} aria-hidden="true" />
        )}
        <span>{copied ? copiedLabel : label}</span>
      </button>
    );
  },
);

CopyButton.displayName = "CopyButton";
