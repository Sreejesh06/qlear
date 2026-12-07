"use client";

import {
  forwardRef,
  type ComponentPropsWithoutRef,
  type ReactNode,
} from "react";

import { cn } from "@/lib/cn";

export type CinderLatchButtonProps = Readonly<
  {
    children?: ReactNode;
  } & ComponentPropsWithoutRef<"button">
>;

const CINDER_SHELL =
  "linear-gradient(180deg, #262626 0%, #121212 52%, #000000 100%)";
const CINDER_EMBER =
  "radial-gradient(circle 96px at 50% 118%, rgba(242,175,41,0.52), rgba(173,52,62,0.28), transparent 74%)";
const CINDER_FACE =
  "linear-gradient(180deg, rgba(224,224,206,0.12) 0%, rgba(224,224,206,0.02) 30%, rgba(0,0,0,0.28) 100%)";

export const CinderLatchButton = forwardRef<
  HTMLButtonElement,
  CinderLatchButtonProps
>(
  (
    { children = "Execute", className, type = "button", disabled, ...props },
    ref,
  ) => {
    return (
      <button
        ref={ref}
        type={type}
        disabled={disabled}
        data-slot="cinder-latch-button"
        className={cn(
          "relative isolate inline-flex cursor-pointer items-center justify-center gap-2.5 overflow-hidden rounded-[14px] border border-[#f2af29]/38 px-5 py-3 text-sm ring-0 outline-none select-none",
          "font-sans font-semibold tracking-tight text-[#e0e0ce]",
          "shadow-[0_1px_0_rgba(224,224,206,0.14),0_12px_26px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(242,175,41,0.22)]",
          "transition-[transform,box-shadow,filter,border-color] duration-200 ease-out",
          "hover:border-[#f2af29]/75 hover:brightness-110 active:[transform:translateY(1px)] active:brightness-95",
          "motion-reduce:transition-none motion-reduce:hover:brightness-100 motion-reduce:active:[transform:none]",
          "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2af29]",
          "disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50",
          className,
        )}
        style={{ background: CINDER_SHELL }}
        {...props}
      >
        <span
          aria-hidden="true"
          data-layer="cinder-ember"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-[74%]"
          style={{ background: CINDER_EMBER }}
        />

        <span
          aria-hidden="true"
          data-layer="cinder-groove"
          className="pointer-events-none absolute inset-x-4 top-[calc(50%-0.5px)] h-px bg-[#e0e0ce]/10"
        />

        <span
          aria-hidden="true"
          data-layer="cinder-face-sheen"
          className="pointer-events-none absolute inset-0"
          style={{ background: CINDER_FACE }}
        />

        <span
          data-layer="cinder-label"
          className="relative z-10 inline-flex items-center justify-center gap-2"
        >
          {children}
        </span>
      </button>
    );
  },
);

CinderLatchButton.displayName = "CinderLatchButton";
