import type { Metadata } from "next";
import { Azeret_Mono, Besley, Schibsted_Grotesk } from "next/font/google";
import type { ReactNode } from "react";
import { Header } from "@/components/Header";
import { FineGrainPattern } from "@/components/ui/fine-grain-pattern";
import { GraphPaperPattern } from "@/components/ui/graph-paper-pattern";
import { Providers } from "./providers";
import "./globals.css";

const besley = Besley({
  subsets: ["latin"],
  weight: ["500", "600", "700", "800"],
  style: ["normal", "italic"],
  variable: "--font-besley",
  display: "swap",
});

const schibstedGrotesk = Schibsted_Grotesk({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  variable: "--font-schibsted",
  display: "swap",
});

const azeretMono = Azeret_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-azeret",
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "Qlear · Programmable Escrow & Post-Quantum Vault",
    template: "%s · Qlear on QDay Aevum",
  },
  description:
    "Hold AI and vendor payments in ERC-6551 escrow notes, settle or auto-refund on ERC-8004 delivery checks, and protect vault keys with NIST FIPS 204 ML-DSA-65 on QDay Aevum (Chain 44005).",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="en"
      className={`${besley.variable} ${schibstedGrotesk.variable} ${azeretMono.variable}`}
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
                    <span className="font-display text-base font-extrabold text-[#e0e0ce]">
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
