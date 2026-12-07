import type { Metadata } from "next";
import { Geist, Geist_Mono, Instrument_Serif } from "next/font/google";
import type { ReactNode } from "react";
import { Header } from "@/components/Header";
import { FineGrainPattern } from "@/components/ui/fine-grain-pattern";
import { GraphPaperPattern } from "@/components/ui/graph-paper-pattern";
import { Providers } from "./providers";
import "./globals.css";

const instrumentSerif = Instrument_Serif({
  subsets: ["latin"],
  weight: "400",
  style: ["normal", "italic"],
  variable: "--font-instrument-serif",
  display: "swap",
});

const geistSans = Geist({
  subsets: ["latin"],
  variable: "--font-geist-sans",
  display: "swap",
});

const geistMono = Geist_Mono({
  subsets: ["latin"],
  variable: "--font-geist-mono",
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
    <html
      lang="en"
      className={`${instrumentSerif.variable} ${geistSans.variable} ${geistMono.variable}`}
    >
      <body className="min-h-screen bg-[#474747] text-[#e0e0ce]">
        <GraphPaperPattern className="min-h-screen">
          <FineGrainPattern className="flex min-h-screen flex-col">
            <Providers>
              <Header />
              <div className="flex-1">{children}</div>
              <footer className="border-t border-[#e0e0ce]/16 bg-[#000000] py-5 text-xs text-[#e0e0ce]/72">
                <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 md:px-6">
                  <div className="flex items-center gap-2.5">
                    <span className="font-display text-base text-[#e0e0ce]">
                      Qlear
                    </span>
                    <span className="text-[#e0e0ce]/35">/</span>
                    <span>
                      QDay Aevum Testnet (Chain 44005 · Shanghai EVM · 6-decimal tUSD8)
                    </span>
                  </div>
                  <span className="mono text-[#f2af29] tabular-nums">
                    ERC-6551 · ERC-8004 · ERC-4337 · NIST FIPS 204 ML-DSA-65
                  </span>
                </div>
              </footer>
            </Providers>
          </FineGrainPattern>
        </GraphPaperPattern>
      </body>
    </html>
  );
}
