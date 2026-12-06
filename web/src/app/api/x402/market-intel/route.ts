import { NextResponse } from "next/server";
import { isHex, type Hex } from "viem";
import { TUSD8_ADDRESS, TUSD8_DECIMALS } from "@/lib/chains";
import {
  getPublicClientForChain,
  inferTargetChainId,
  resolveRegisteredVendorWallet,
  verifyPaymentNoteOnChain,
} from "@/lib/serverChain";
import {
  MARKET_INTEL_SPECS,
  buildDeterministicOrderRef,
  buildX402Http402ResponseHeaders,
} from "@/lib/x402Definitions";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const chainId = await inferTargetChainId(req);
  const vendorWallet = await resolveRegisteredVendorWallet(
    chainId,
    MARKET_INTEL_SPECS.payeeHandle,
    MARKET_INTEL_SPECS.defaultVendorWallet,
  );

  const paymentNoteHeader = req.headers.get("x-payment-note");
  const requestedOrderRef =
    req.headers.get("x-payment-order-ref") ?? url.searchParams.get("orderRef");
  const orderRef: Hex =
    requestedOrderRef && isHex(requestedOrderRef) && requestedOrderRef.length === 66
      ? requestedOrderRef
      : buildDeterministicOrderRef("market-intel");

  const expiresAt = Math.floor(Date.now() / 1000) + 900;

  if (!paymentNoteHeader) {
    const headers = buildX402Http402ResponseHeaders({
      amountFormatted: MARKET_INTEL_SPECS.amountFormatted,
      amountRaw: MARKET_INTEL_SPECS.amountRaw,
      payeeHandle: MARKET_INTEL_SPECS.payeeHandle,
      vendorWallet,
      chainId,
      minValidationScore: MARKET_INTEL_SPECS.minValidationScore,
      maxLatencyMs: MARKET_INTEL_SPECS.maxLatencyMs,
      schemaHash: MARKET_INTEL_SPECS.schemaHash,
      orderRef,
      expiresAt,
    });

    return NextResponse.json(
      {
        protocol: "x402-sla/1.0",
        status: 402,
        error: "Payment Required",
        quote: {
          orderRef,
          payeeHandle: MARKET_INTEL_SPECS.payeeHandle,
          vendorWallet,
          token: TUSD8_ADDRESS,
          decimals: TUSD8_DECIMALS,
          amount: MARKET_INTEL_SPECS.amountFormatted,
          amountRaw: MARKET_INTEL_SPECS.amountRaw,
          currency: "tUSD8",
          chainId,
          minValidationScore: MARKET_INTEL_SPECS.minValidationScore,
          maxLatencyMs: MARKET_INTEL_SPECS.maxLatencyMs,
          schemaHash: MARKET_INTEL_SPECS.schemaHash,
          requiredKeys: MARKET_INTEL_SPECS.requiredKeys,
          expiresAt,
        },
      },
      { status: 402, headers },
    );
  }

  const verification = await verifyPaymentNoteOnChain({
    chainId,
    noteHeader: paymentNoteHeader,
    expectedPayeeHandle: MARKET_INTEL_SPECS.payeeHandle,
    minAmountRaw: BigInt(MARKET_INTEL_SPECS.amountRaw),
  });

  if (!verification.verified) {
    const headers = buildX402Http402ResponseHeaders({
      amountFormatted: MARKET_INTEL_SPECS.amountFormatted,
      amountRaw: MARKET_INTEL_SPECS.amountRaw,
      payeeHandle: MARKET_INTEL_SPECS.payeeHandle,
      vendorWallet,
      chainId,
      minValidationScore: MARKET_INTEL_SPECS.minValidationScore,
      maxLatencyMs: MARKET_INTEL_SPECS.maxLatencyMs,
      schemaHash: MARKET_INTEL_SPECS.schemaHash,
      orderRef,
      expiresAt,
    });
    return NextResponse.json(
      {
        protocol: "x402-sla/1.0",
        status: 402,
        error: "OnChainNoteVerificationFailed",
        detail: verification.error,
        quote: {
          orderRef,
          payeeHandle: MARKET_INTEL_SPECS.payeeHandle,
          vendorWallet,
          token: TUSD8_ADDRESS,
          decimals: TUSD8_DECIMALS,
          amount: MARKET_INTEL_SPECS.amountFormatted,
          amountRaw: MARKET_INTEL_SPECS.amountRaw,
          chainId,
          minValidationScore: MARKET_INTEL_SPECS.minValidationScore,
          maxLatencyMs: MARKET_INTEL_SPECS.maxLatencyMs,
          schemaHash: MARKET_INTEL_SPECS.schemaHash,
          requiredKeys: MARKET_INTEL_SPECS.requiredKeys,
          expiresAt,
        },
      },
      { status: 402, headers },
    );
  }

  let headBlock = 4_390_000;
  try {
    const bn = await getPublicClientForChain(chainId).getBlockNumber();
    headBlock = Number(bn);
  } catch {
    // Keep last known block floor if transient RPC timeout occurs during response construction
  }

  // Institutional order-book payload matching MARKET_INTEL_REQUIRED_KEYS & MARKET_INTEL_SCHEMA_HASH
  const payload = {
    venue: "QDay-Aevum-Institutional-CLOB",
    pair: "QDAY/tUSD8",
    midPriceUsd: "1.482500",
    spreadBps: 4.2,
    depthUsd: "1845000.00",
    asOfBlock: headBlock,
    attestationId: `alpha-sla-note-${verification.noteId?.toString() ?? "1"}`,
  };

  return NextResponse.json(payload, {
    status: 200,
    headers: {
      "Cache-Control": "no-store",
      "X-SLA-Note-Verified": "true",
      "X-SLA-Note-Id": String(verification.noteId),
      "X-SLA-Vault-Address": verification.vault ?? "",
      "X-SLA-Schema-Hash": MARKET_INTEL_SPECS.schemaHash,
    },
  });
}
