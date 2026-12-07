"use client";

import {
  forwardRef,
  type ComponentPropsWithoutRef,
  type ReactNode,
} from "react";

import { cn } from "@/lib/cn";

export type InsetButtonVariant = "obsidian" | "parchment" | "gold" | "crimson";
export type InsetButtonSize = "sm" | "md" | "lg";

export type InsetButtonProps = Readonly<
  {
    children: ReactNode;
    variant?: InsetButtonVariant;
    size?: InsetButtonSize;
  } & ComponentPropsWithoutRef<"button">
>;

const SIZE: Record<InsetButtonSize, string> = {
  sm: "min-h-8 gap-1.5 rounded-lg px-3 py-1.5 text-xs",
  md: "min-h-10 gap-2 rounded-lg px-4 py-2 text-xs md:text-sm",
  lg: "min-h-11 gap-2.5 rounded-xl px-5 py-2.5 text-sm",
};

const VARIANT: Record<InsetButtonVariant, string> = {
  obsidian: cn(
    "border border-[#e0e0ce]/18 bg-[#1f1f1f] text-[#e0e0ce]",
    "shadow-[inset_0_2px_5px_rgba(0,0,0,0.65),inset_0_-1px_1px_rgba(224,224,206,0.08)]",
    "hover:border-[#f2af29]/55 hover:bg-[#292929]",
    "active:shadow-[inset_0_3px_8px_rgba(0,0,0,0.78),inset_0_-1px_1px_rgba(224,224,206,0.05)]",
  ),
  parchment: cn(
    "border border-[#000000]/22 bg-[#e0e0ce] text-[#000000]",
    "shadow-[inset_0_2px_4px_rgba(0,0,0,0.12),inset_0_-1px_1px_rgba(255,255,255,0.42)]",
    "hover:border-[#000000]/40 hover:bg-[#d5d5c1]",
    "active:shadow-[inset_0_3px_6px_rgba(0,0,0,0.2),inset_0_-1px_1px_rgba(255,255,255,0.28)]",
  ),
  gold: cn(
    "border border-[#000000]/35 bg-[#f2af29] text-[#000000]",
    "shadow-[inset_0_1px_0_rgba(255,255,255,0.38),inset_0_-2px_4px_rgba(0,0,0,0.24)]",
    "hover:brightness-105",
    "active:shadow-[inset_0_3px_6px_rgba(0,0,0,0.28)]",
  ),
  crimson: cn(
    "border border-[#e0e0ce]/26 bg-[#ad343e] text-[#e0e0ce]",
    "shadow-[inset_0_2px_5px_rgba(0,0,0,0.34),inset_0_-1px_1px_rgba(224,224,206,0.16)]",
    "hover:brightness-110",
    "active:shadow-[inset_0_3px_7px_rgba(0,0,0,0.5)]",
  ),
};

export const InsetButton = forwardRef<HTMLButtonElement, InsetButtonProps>(
  (
    {
      className,
      children,
      variant = "obsidian",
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
        data-slot="inset-button"
        data-variant={variant}
        data-size={size}
        className={cn(
          "inline-flex cursor-pointer items-center justify-center font-sans font-semibold ring-0 outline-none select-none",
          "transition-[background-color,box-shadow,color,border-color,filter] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none",
          "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2af29]",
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
