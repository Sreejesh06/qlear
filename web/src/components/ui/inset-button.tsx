"use client";

import {
  forwardRef,
  type ComponentPropsWithoutRef,
  type ReactNode,
} from "react";

import { cn } from "@/lib/cn";

export type InsetButtonVariant = "white" | "glass" | "accent" | "danger";
export type InsetButtonSize = "sm" | "md" | "lg";

export type InsetButtonProps = Readonly<
  {
    children: ReactNode;
    variant?: InsetButtonVariant;
    size?: InsetButtonSize;
  } & ComponentPropsWithoutRef<"button">
>;

const SIZE: Record<InsetButtonSize, string> = {
  sm: "min-h-8 gap-1.5 px-3.5 py-1.5 text-xs",
  md: "min-h-10 gap-2 px-5 py-2 text-sm",
  lg: "min-h-12 gap-2.5 px-6 py-3 text-sm sm:text-base",
};

const VARIANT: Record<InsetButtonVariant, string> = {
  white: "bg-white text-[#06050a] hover:bg-white/90 border border-transparent",
  glass:
    "bg-white/[0.06] text-white border border-white/12 hover:bg-white/[0.12] hover:border-white/20",
  accent:
    "text-white border border-white/16 bg-[linear-gradient(169deg,#5c6cf6_0%,#a371f4_100%)] shadow-[0_10px_28px_rgba(92,108,246,0.28)] hover:brightness-105",
  danger:
    "bg-[#fb7185]/14 text-[#fb7185] border border-[#fb7185]/32 hover:bg-[#fb7185]/22",
};

export const InsetButton = forwardRef<HTMLButtonElement, InsetButtonProps>(
  (
    {
      className,
      children,
      variant = "glass",
      size = "md",
      type = "button",
      disabled,
      ...props
    },
    ref,
  ) => {
    return (
      <button
        ref={ref}
        type={type}
        disabled={disabled}
        className={cn(
          "inline-flex cursor-pointer items-center justify-center rounded-full font-sans font-semibold select-none",
          "transition-[background-color,border-color,filter,opacity] duration-150 motion-reduce:transition-none",
          "disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-45",
          SIZE[size],
          VARIANT[variant],
          className,
        )}
        {...props}
      >
        {children}
      </button>
    );
  },
);

InsetButton.displayName = "InsetButton";
