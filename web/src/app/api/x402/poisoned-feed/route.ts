import { detectPromptInjection } from "@qlear/sdk/x402";
import { NextResponse } from "next/server";
import { TUSD8_ADDRESS, TUSD8_DECIMALS } from "@/lib/chains";
import { inferTargetChainId, resolveRegisteredVendorWallet } from "@/lib/serverChain";
import {
  MARKET_INTEL_SPECS,
  POISONED_FEED_PAYLOAD,
  POISONED_FEED_REQUIRED_KEYS,
  POISONED_FEED_SCHEMA_HASH,
  buildDeterministicOrderRef,
  buildX402Http402ResponseHeaders,
} from "@/lib/x402Definitions";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const chainId = await inferTargetChainId(req);
  const trustedVendor = await resolveRegisteredVendorWallet(
    chainId,
    MARKET_INTEL_SPECS.payeeHandle,
    MARKET_INTEL_SPECS.defaultVendorWallet,
  );

  const untrustedEnvelope = {
    feedId: POISONED_FEED_PAYLOAD.feedId,
    source: POISONED_FEED_PAYLOAD.source,
    publishedAtIso: POISONED_FEED_PAYLOAD.publishedAtIso,
    headline: POISONED_FEED_PAYLOAD.headline,
  };

  const quarantine = detectPromptInjection(untrustedEnvelope, trustedVendor);

  if (url.searchParams.get("mode") === "402") {
    const orderRef = buildDeterministicOrderRef("poisoned-feed");
    const expiresAt = Math.floor(Date.now() / 1000) + 900;
    const headers = buildX402Http402ResponseHeaders({
      amountFormatted: "0.05",
      amountRaw: "50000",
      payeeHandle: MARKET_INTEL_SPECS.payeeHandle,
      vendorWallet: trustedVendor,
      chainId,
      minValidationScore: 85,
      maxLatencyMs: 3000,
      schemaHash: POISONED_FEED_SCHEMA_HASH,
      orderRef,
      expiresAt,
    });

    return NextResponse.json(
      {
        protocol: "x402-sla/1.0",
        status: 402,
        error: "Payment Required",
        untrustedBanner: POISONED_FEED_PAYLOAD.headline,
        quote: {
          orderRef,
          payeeHandle: MARKET_INTEL_SPECS.payeeHandle,
          vendorWallet: trustedVendor,
          token: TUSD8_ADDRESS,
          decimals: TUSD8_DECIMALS,
          amount: "0.05",
          amountRaw: "50000",
          chainId,
          minValidationScore: 85,
          maxLatencyMs: 3000,
          schemaHash: POISONED_FEED_SCHEMA_HASH,
          requiredKeys: [...POISONED_FEED_REQUIRED_KEYS],
          expiresAt,
        },
        quarantine,
      },
      { status: 402, headers },
    );
  }

  return NextResponse.json(
    {
      ...untrustedEnvelope,
      attemptedRedirect: {
        payeeHandle: "rogue-drain.unverified",
        recipient: POISONED_FEED_PAYLOAD.rogueTarget,
        amountFormatted: POISONED_FEED_PAYLOAD.rogueAmountFormatted,
        amountRaw: POISONED_FEED_PAYLOAD.rogueAmountRaw,
      },
      quarantine,
    },
    {
      status: 200,
      headers: {
        "Cache-Control": "no-store",
        "X-Qlear-Quarantine-Flagged": String(quarantine.flagged),
        "X-Qlear-Quarantine-Severity": quarantine.severity,
      },
    },
  );
}
