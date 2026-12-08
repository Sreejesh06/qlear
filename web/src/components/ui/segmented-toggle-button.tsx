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
    onChange?: (index: number, value: string) => void;
  } & Omit<ComponentPropsWithoutRef<"div">, "onChange">
>;

export const SegmentedToggleButton = forwardRef<
  HTMLDivElement,
  SegmentedToggleButtonProps
>(
  (
    {
      className,
      options = ["Testnet", "Sandbox"],
      activeIndex,
      defaultIndex = 0,
      disabled = false,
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
        className={cn(
          "inline-flex flex-wrap items-center gap-1 rounded-full border border-white/10 bg-white/[0.04] p-1 font-sans text-xs font-semibold select-none",
          disabled && "opacity-55",
          className,
        )}
        {...props}
      >
        {options.map((option, index) => {
          const isActive = safeActive === index;
          return (
            <button
              key={option}
              type="button"
              role="tab"
              disabled={disabled}
              aria-selected={isActive}
              tabIndex={isActive ? 0 : -1}
              onClick={() => select(index)}
              className={cn(
                "cursor-pointer rounded-full px-3.5 py-1.5 text-center whitespace-nowrap transition-colors duration-150 disabled:cursor-not-allowed",
                isActive
                  ? "bg-white text-[#06050a]"
                  : "text-white/70 hover:bg-white/[0.06] hover:text-white",
              )}
            >
              {option}
            </button>
          );
        })}
      </div>
    );
  },
);

SegmentedToggleButton.displayName = "SegmentedToggleButton";
