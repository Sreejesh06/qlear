import {
  forwardRef,
  type ComponentPropsWithoutRef,
  type ReactNode,
} from "react";
import { QrCode } from "lucide-react";

import { cn } from "@/lib/cn";

export type ThermalReceiptItem = Readonly<{
  name: string;
  price: string;
}>;

export type ThermalReceiptCardProps = Readonly<
  {
    storeName?: string;
    storeAddress?: string;
    orderId?: string;
    date?: string;
    heroKpiLabel?: string;
    heroKpiValue?: string;
    items?: readonly ThermalReceiptItem[];
    subtotalLabel?: string;
    subtotal?: string;
    taxLabel?: string;
    tax?: string;
    totalLabel?: string;
    total?: string;
    stampBadge?: string;
    stampTone?: "settled" | "crimson" | "neutral";
    footer?: ReactNode;
  } & ComponentPropsWithoutRef<"div">
>;

const defaultItems: readonly ThermalReceiptItem[] = [
  { name: "SLA Principal (tUSD8)", price: "0.050000" },
  { name: "ERC-8004 Verdict", price: "100 / 100" },
];

export const ThermalReceiptCard = forwardRef<
  HTMLDivElement,
  ThermalReceiptCardProps
>(
  (
    {
      className,
      storeName = "QLEAR CLEARING VOUCHER",
      storeAddress = "QDay Aevum Chain 44005 · ERC-6551",
      orderId = "NOTE #1",
      date = "ABELIAN ZK-VERIFIED",
      heroKpiLabel,
      heroKpiValue,
      items = defaultItems,
      subtotalLabel = "Escrow Principal",
      subtotal = "0.050000 tUSD8",
      taxLabel = "Clearing Fee (25 bps)",
      tax = "0.000125 tUSD8",
      totalLabel = "NET DISBURSED",
      total = "0.049875 tUSD8",
      stampBadge,
      stampTone = "settled",
      footer = "Deterministic ERC-6551 Token-Bound Vault Proof",
      ...props
    },
    ref,
  ) => (
    <div
      ref={ref}
      data-slot="thermal-receipt-card"
      className={cn("w-full py-2 font-mono tabular-nums", className)}
      {...props}
    >
      <div className="relative border-x border-[#000000]/18 bg-[#e0e0ce] px-5 py-5 text-[#000000] shadow-[0_12px_28px_rgba(0,0,0,0.34)]">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-2 right-0 left-0 h-2"
          style={{
            background:
              "radial-gradient(circle at 8px 0, transparent 6px, #e0e0ce 6px)",
            backgroundSize: "16px 8px",
          }}
        />

        <div data-slot="thermal-receipt-card-header" className="text-center">
          <p className="text-xs font-bold tracking-[0.16em] text-[#000000] uppercase">
            {storeName}
          </p>
          <p className="mt-1 font-sans text-xs leading-snug text-[#474747]">
            {storeAddress}
          </p>
          <p className="mt-1 text-[11px] font-semibold text-[#474747]">
            {orderId} · {date}
          </p>
          {stampBadge && (
            <div className="mt-2.5 flex justify-center">
              <span
                className={cn(
                  "inline-block rounded px-2.5 py-0.5 text-[10px] font-bold tracking-[0.16em] uppercase",
                  stampTone === "crimson"
                    ? "border border-[#ad343e] bg-[#ad343e] text-[#e0e0ce]"
                    : stampTone === "settled"
                      ? "border border-[#000000] bg-[#f2af29] text-[#000000]"
                      : "border border-[#000000]/25 bg-[#d5d5c1] text-[#000000]",
                )}
              >
                {stampBadge}
              </span>
            </div>
          )}
        </div>

        {heroKpiValue && (
          <div className="mt-3.5 rounded-lg border border-[#000000]/18 bg-[#d5d5c1] px-3.5 py-3 text-center">
            {heroKpiLabel && (
              <div className="font-sans text-[11px] font-semibold tracking-wider text-[#474747] uppercase">
                {heroKpiLabel}
              </div>
            )}
            <div className="mt-1 font-mono text-[30px] leading-none font-bold tracking-[-0.03em] text-[#000000] tabular-nums md:text-[32px]">
              {heroKpiValue}
            </div>
          </div>
        )}

        <div
          data-slot="thermal-receipt-card-divider"
          className="my-3.5 border-t border-dashed border-[#000000]/28"
        />

        <div data-slot="thermal-receipt-card-items" className="space-y-1.5">
          {items.map((item) => (
            <div
              key={item.name}
              className="flex items-baseline justify-between gap-3 text-xs"
            >
              <span className="min-w-0 truncate font-sans text-[#474747]">
                {item.name}
              </span>
              <span className="shrink-0 font-semibold text-[#000000]">
                {item.price}
              </span>
            </div>
          ))}
        </div>

        <div className="my-3.5 border-t border-dashed border-[#000000]/28" />

        <div className="space-y-1 text-xs">
          <div className="flex justify-between gap-2 text-[#474747]">
            <span className="font-sans">{subtotalLabel}</span>
            <span className="font-medium text-[#000000]">{subtotal}</span>
          </div>
          <div className="flex justify-between gap-2 text-[#474747]">
            <span className="font-sans">{taxLabel}</span>
            <span className="font-medium text-[#000000]">{tax}</span>
          </div>
          <div className="flex justify-between gap-2 border-t border-[#000000]/16 pt-2 text-sm font-bold text-[#000000]">
            <span className="font-sans">{totalLabel}</span>
            <span>{total}</span>
          </div>
        </div>

        <div className="mt-4 flex items-center justify-between gap-3 border-t border-dashed border-[#000000]/22 pt-3">
          <div className="min-w-0 font-sans text-[11px] leading-snug text-[#474747]">
            {footer}
          </div>
          <QrCode
            size={30}
            className="shrink-0 text-[#000000]"
            aria-hidden="true"
          />
        </div>

        <div
          aria-hidden="true"
          className="pointer-events-none absolute right-0 -bottom-2 left-0 h-2"
          style={{
            background:
              "radial-gradient(circle at 8px 8px, transparent 6px, #e0e0ce 6px)",
            backgroundSize: "16px 8px",
          }}
        />
      </div>
    </div>
  ),
);

ThermalReceiptCard.displayName = "ThermalReceiptCard";
