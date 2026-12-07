"use client";

import {
  forwardRef,
  useState,
  type ComponentPropsWithoutRef,
  type KeyboardEvent,
} from "react";

import { cn } from "@/lib/cn";

export type SegmentedToggleButtonProps = Readonly<
  {
    options?: readonly string[];
    activeIndex?: number;
    defaultIndex?: number;
    disabled?: boolean;
    tone?: "gold" | "parchment";
    onChange?: (index: number, value: string) => void;
  } & Omit<ComponentPropsWithoutRef<"div">, "onChange">
>;

const SEGMENT_MOTION =
  "transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none";

const LABEL_MOTION =
  "transition-[color,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none";

function segmentGridClass(count: number): string {
  if (count <= 2) return "grid-cols-2";
  if (count === 3) return "grid-cols-3";
  if (count === 4) return "grid-cols-4";
  return "grid-cols-5";
}

function indicatorWidthClass(count: number): string {
  if (count <= 2) return "w-[calc((100%-0.75rem)/2)]";
  if (count === 3) return "w-[calc((100%-1rem)/3)]";
  if (count === 4) return "w-[calc((100%-1.25rem)/4)]";
  return "w-[calc((100%-1.5rem)/5)]";
}

function indicatorTransform(active: number): string {
  if (active <= 0) return "translate3d(0, 0, 0)";
  return `translate3d(calc(${active * 100}% + ${active * 0.25}rem), 0, 0)`;
}

export const SegmentedToggleButton = forwardRef<
  HTMLDivElement,
  SegmentedToggleButtonProps
>(
  (
    {
      className,
      options = ["Chain 44005", "Fork 440050"],
      activeIndex,
      defaultIndex = 0,
      disabled = false,
      tone = "gold",
      onChange,
      ...props
    },
    ref,
  ) => {
    const [uncontrolledActive, setUncontrolledActive] = useState(defaultIndex);
    const current = activeIndex ?? uncontrolledActive;
    const count = options.length;
    const safeActive = Math.min(Math.max(current, 0), Math.max(count - 1, 0));

    const select = (index: number) => {
      if (disabled) return;
      if (activeIndex === undefined) {
        setUncontrolledActive(index);
      }
      onChange?.(index, options[index] ?? "");
    };

    const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
      if (disabled || count <= 1) return;
      if (event.key === "ArrowRight") {
        event.preventDefault();
        select((safeActive + 1) % count);
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        select((safeActive - 1 + count) % count);
      }
    };

    return (
      <div
        ref={ref}
        role="tablist"
        onKeyDown={handleKeyDown}
        data-slot="segmented-toggle-button"
        className={cn(
          "relative inline-grid w-fit gap-1 rounded-lg border border-[#e0e0ce]/18 bg-[#000000] p-1 font-sans text-xs font-semibold select-none",
          "shadow-[inset_0_2px_4px_rgba(0,0,0,0.85),0_1px_0_rgba(224,224,206,0.08)]",
          disabled && "opacity-55",
          segmentGridClass(count),
          className,
        )}
        {...props}
      >
        <span
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute top-1 bottom-1 left-1 rounded-md",
            tone === "gold" ? "bg-[#f2af29]" : "bg-[#e0e0ce]",
            "shadow-[0_2px_4px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.4),inset_0_-1px_2px_rgba(0,0,0,0.2)]",
            SEGMENT_MOTION,
            indicatorWidthClass(count),
          )}
          style={{ transform: indicatorTransform(safeActive) }}
        />

        {options.map((option, index) => (
          <button
            key={option}
            type="button"
            role="tab"
            disabled={disabled}
            aria-selected={safeActive === index}
            tabIndex={safeActive === index ? 0 : -1}
            onClick={() => select(index)}
            className={cn(
              "relative z-10 min-w-22 cursor-pointer rounded-md px-3 py-1.5 text-center whitespace-nowrap ring-0 outline-none focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#f2af29] disabled:cursor-not-allowed",
              LABEL_MOTION,
              safeActive === index
                ? "text-[#000000]"
                : "text-[#e0e0ce]/75 hover:text-[#e0e0ce]",
            )}
          >
            {option}
          </button>
        ))}
      </div>
    );
  },
);

SegmentedToggleButton.displayName = "SegmentedToggleButton";
