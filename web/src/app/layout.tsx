import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import type { ReactNode } from "react";
import { Header } from "@/components/Header";
import { Providers } from "./providers";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-jetbrains",
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "Qlear · Programmable SLA Clearing & Post-Quantum Treasury",
    template: "%s · Qlear on QDay Aevum",
  },
  description:
    "ERC-6551 self-custodying SLA clearing notes, ERC-8004 validation chargebacks, and FIPS 204 ML-DSA-65 hybrid post-quantum treasuries for tUSD8 on QDay Aevum (Chain 44005).",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${jetbrainsMono.variable}`}>
      <body className="min-h-screen flex flex-col">
        <Providers>
          <Header />
          <div className="flex-1">{children}</div>
          <footer className="border-t border-slate-200 bg-white py-4 text-xs text-slate-500">
            <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-4 sm:px-6">
              <span>
                Qlear Clearing Plane · QDay Aevum Testnet (Chain 44005 · Shanghai EVM · 6-decimal tUSD8)
              </span>
              <span className="mono tabular-nums">
                ERC-6551 · ERC-8004 · ERC-4337 · NIST FIPS 204 ML-DSA-65
              </span>
            </div>
          </footer>
        </Providers>
      </body>
    </html>
  );
}
