"use client";

import {
  forwardRef,
  useEffect,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { ArrowRight, Lock } from "lucide-react";

import { cn } from "@/lib/cn";

const PAD = 4;
const KNOB = 44;

export type SlideToConfirmButtonProps = Readonly<
  {
    label?: string;
    confirmedLabel?: string;
    confirmed?: boolean;
    disabled?: boolean;
    onConfirm?: () => void;
  } & Omit<ComponentPropsWithoutRef<"div">, "onConfirm">
>;

export const SlideToConfirmButton = forwardRef<
  HTMLDivElement,
  SlideToConfirmButtonProps
>(
  (
    {
      className,
      label = "Slide to engage 29,953-gas brake",
      confirmedLabel = "Emergency Brake Engaged",
      confirmed: controlledConfirmed,
      disabled = false,
      onConfirm,
      ...props
    },
    ref,
  ) => {
    const trackRef = useRef<HTMLDivElement>(null);
    const draggingRef = useRef(false);
    const [x, setX] = useState(0);
    const [internalConfirmed, setInternalConfirmed] = useState(false);

    const isConfirmed = controlledConfirmed ?? internalConfirmed;

    const maxX = () => {
      const track = trackRef.current;
      if (!track) return 0;
      return Math.max(0, track.offsetWidth - KNOB - PAD * 2);
    };

    useEffect(() => {
      if (!isConfirmed) {
        setX(0);
      } else {
        setX(maxX());
      }
    }, [isConfirmed]);

    const commitConfirm = () => {
      if (isConfirmed || disabled) return;
      setX(maxX());
      if (controlledConfirmed === undefined) {
        setInternalConfirmed(true);
      }
      onConfirm?.();
    };

    const handleDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
      if (isConfirmed || disabled) return;
      draggingRef.current = true;
      event.currentTarget.setPointerCapture(event.pointerId);
    };

    const handleMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
      if (!draggingRef.current || isConfirmed || disabled) return;
      const track = trackRef.current;
      if (!track) return;
      const rect = track.getBoundingClientRect();
      const next = Math.min(
        Math.max(event.clientX - rect.left - PAD - KNOB / 2, 0),
        maxX(),
      );
      setX(next);
    };

    const handleUp = () => {
      if (!draggingRef.current) return;
      draggingRef.current = false;
      const limit = maxX();
      if (limit > 0 && x >= limit - 6) {
        commitConfirm();
      } else {
        setX(0);
      }
    };

    const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
      if (isConfirmed || disabled) return;
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        commitConfirm();
      }
    };

    const limit = maxX();
    const progress = limit > 0 ? x / limit : 0;

    return (
      <div
        ref={ref}
        data-slot="slide-to-confirm-button"
        className={cn(
          "w-full font-sans select-none",
          disabled && !isConfirmed && "opacity-50",
        )}
        {...props}
      >
        <div
          ref={trackRef}
          className={cn(
            "relative isolate h-13 w-full transform-gpu overflow-hidden rounded-full border p-1 transition-[background-color,border-color,box-shadow] duration-300 motion-reduce:transition-none",
            isConfirmed
              ? "border-[#e0e0ce]/35 bg-[#ad343e] shadow-[inset_0_2px_5px_rgba(0,0,0,0.45)]"
              : "border-[#e0e0ce]/20 bg-[#000000] shadow-[inset_0_2px_6px_rgba(0,0,0,0.85)]",
            className,
          )}
        >
          <span
            aria-hidden="true"
            className={cn(
              "pointer-events-none absolute inset-0 flex items-center justify-center pr-3 pl-12 text-xs font-semibold tracking-wide transition-colors duration-200 motion-reduce:transition-none",
              isConfirmed ? "text-[#e0e0ce]" : "text-[#e0e0ce]/80",
            )}
            style={{ opacity: isConfirmed ? 1 : Math.max(0.18, 1 - progress * 1.25) }}
          >
            {isConfirmed ? confirmedLabel : label}
          </span>

          <button
            type="button"
            aria-label={isConfirmed ? confirmedLabel : `${label} (press Enter or slide right)`}
            disabled={isConfirmed || disabled}
            onPointerDown={handleDown}
            onPointerMove={handleMove}
            onPointerUp={handleUp}
            onPointerCancel={handleUp}
            onKeyDown={handleKeyDown}
            className={cn(
              "absolute top-1 left-1 flex size-11 touch-none items-center justify-center rounded-full bg-[#e0e0ce] text-[#000000] ring-0 outline-none will-change-transform",
              "shadow-[0_2px_5px_rgba(0,0,0,0.55),inset_0_1.5px_0_rgba(255,255,255,0.6),inset_0_-2px_3px_rgba(0,0,0,0.18)]",
              "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2af29]",
              isConfirmed
                ? "cursor-default text-[#ad343e]"
                : "cursor-grab active:cursor-grabbing active:bg-[#d5d5c1]",
              draggingRef.current
                ? "transition-[box-shadow,background-color] duration-150 ease-out motion-reduce:transition-none"
                : "transition-[transform,box-shadow,background-color] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none",
            )}
            style={{ transform: `translate3d(${x}px, 0, 0)` }}
          >
            {isConfirmed ? (
              <Lock size={17} strokeWidth={2.4} aria-hidden="true" />
            ) : (
              <ArrowRight size={18} strokeWidth={2.5} aria-hidden="true" />
            )}
          </button>
        </div>
      </div>
    );
  },
);

SlideToConfirmButton.displayName = "SlideToConfirmButton";
