import type { Metadata } from "next";
import {
  Azeret_Mono,
  Bricolage_Grotesque,
  Schibsted_Grotesk,
} from "next/font/google";
import type { ReactNode } from "react";
import { Footer } from "@/components/Footer";
import { Header } from "@/components/Header";
import { Providers } from "./providers";
import "./globals.css";

const bricolageGrotesque = Bricolage_Grotesque({
  subsets: ["latin"],
  weight: ["600", "700", "800"],
  variable: "--font-bricolage",
  display: "swap",
});

const schibstedGrotesk = Schibsted_Grotesk({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-schibsted",
  display: "swap",
});

const azeretMono = Azeret_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-azeret",
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "Qlear · Only Pay When It Works",
    template: "%s · Qlear",
  },
  description:
    "Qlear holds every AI and API payment in automatic escrow, checks the delivery before releasing money, and refunds you instantly if the service fails.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="en"
      className={`${bricolageGrotesque.variable} ${schibstedGrotesk.variable} ${azeretMono.variable}`}
    >
      <body className="luminous-sky-shell flex min-h-screen flex-col text-white">
        <Providers>
          <Header />
          <div className="flex-1">{children}</div>
          <Footer />
        </Providers>
      </body>
    </html>
  );
}
