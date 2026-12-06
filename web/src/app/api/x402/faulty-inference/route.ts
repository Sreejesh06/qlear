import { NextResponse } from "next/server";
import { isHex, type Hex } from "viem";
import { TUSD8_ADDRESS, TUSD8_DECIMALS } from "@/lib/chains";
import {
  inferTargetChainId,
  resolveRegisteredVendorWallet,
  verifyPaymentNoteOnChain,
} from "@/lib/serverChain";
import {
  FAULTY_INFERENCE_SPECS,
  buildDeterministicOrderRef,
  buildX402Http402ResponseHeaders,
} from "@/lib/x402Definitions";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const chainId = await inferTargetChainId(req);
  const vendorWallet = await resolveRegisteredVendorWallet(
    chainId,
    FAULTY_INFERENCE_SPECS.payeeHandle,
    FAULTY_INFERENCE_SPECS.defaultVendorWallet,
  );

  const paymentNoteHeader = req.headers.get("x-payment-note");
  const requestedOrderRef =
    req.headers.get("x-payment-order-ref") ?? url.searchParams.get("orderRef");
  const orderRef: Hex =
    requestedOrderRef && isHex(requestedOrderRef) && requestedOrderRef.length === 66
      ? requestedOrderRef
      : buildDeterministicOrderRef("faulty-inference");

  const expiresAt = Math.floor(Date.now() / 1000) + 900;

  if (!paymentNoteHeader) {
    const headers = buildX402Http402ResponseHeaders({
      amountFormatted: FAULTY_INFERENCE_SPECS.amountFormatted,
      amountRaw: FAULTY_INFERENCE_SPECS.amountRaw,
      payeeHandle: FAULTY_INFERENCE_SPECS.payeeHandle,
      vendorWallet,
      chainId,
      minValidationScore: FAULTY_INFERENCE_SPECS.minValidationScore,
      maxLatencyMs: FAULTY_INFERENCE_SPECS.maxLatencyMs,
      schemaHash: FAULTY_INFERENCE_SPECS.schemaHash,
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
          payeeHandle: FAULTY_INFERENCE_SPECS.payeeHandle,
          vendorWallet,
          token: TUSD8_ADDRESS,
          decimals: TUSD8_DECIMALS,
          amount: FAULTY_INFERENCE_SPECS.amountFormatted,
          amountRaw: FAULTY_INFERENCE_SPECS.amountRaw,
          currency: "tUSD8",
          chainId,
          minValidationScore: FAULTY_INFERENCE_SPECS.minValidationScore,
          maxLatencyMs: FAULTY_INFERENCE_SPECS.maxLatencyMs,
          schemaHash: FAULTY_INFERENCE_SPECS.schemaHash,
          requiredKeys: FAULTY_INFERENCE_SPECS.requiredKeys,
          expiresAt,
        },
      },
      { status: 402, headers },
    );
  }

  const verification = await verifyPaymentNoteOnChain({
    chainId,
    noteHeader: paymentNoteHeader,
    expectedPayeeHandle: FAULTY_INFERENCE_SPECS.payeeHandle,
    minAmountRaw: BigInt(FAULTY_INFERENCE_SPECS.amountRaw),
  });

  if (!verification.verified) {
    const headers = buildX402Http402ResponseHeaders({
      amountFormatted: FAULTY_INFERENCE_SPECS.amountFormatted,
      amountRaw: FAULTY_INFERENCE_SPECS.amountRaw,
      payeeHandle: FAULTY_INFERENCE_SPECS.payeeHandle,
      vendorWallet,
      chainId,
      minValidationScore: FAULTY_INFERENCE_SPECS.minValidationScore,
      maxLatencyMs: FAULTY_INFERENCE_SPECS.maxLatencyMs,
      schemaHash: FAULTY_INFERENCE_SPECS.schemaHash,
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
          payeeHandle: FAULTY_INFERENCE_SPECS.payeeHandle,
          vendorWallet,
          token: TUSD8_ADDRESS,
          decimals: TUSD8_DECIMALS,
          amount: FAULTY_INFERENCE_SPECS.amountFormatted,
          amountRaw: FAULTY_INFERENCE_SPECS.amountRaw,
          chainId,
          minValidationScore: FAULTY_INFERENCE_SPECS.minValidationScore,
          maxLatencyMs: FAULTY_INFERENCE_SPECS.maxLatencyMs,
          schemaHash: FAULTY_INFERENCE_SPECS.schemaHash,
          requiredKeys: FAULTY_INFERENCE_SPECS.requiredKeys,
          expiresAt,
        },
      },
      { status: 402, headers },
    );
  }

  // Deliberately corrupted/truncated delivery failing FAULTY_INFERENCE_SCHEMA_HASH:
  // Missing confidenceBps, var99Usd, proofDigest; riskVector is null.
  // Deterministic SLA Verifier (`evaluateSLADelivery`) scores 12/100 (SchemaMismatch) -> triggers automatic 0.08 tUSD8 chargeback refund!
  const corruptedPayload = {
    model: "qday-credit-var-v2",
    riskVector: null,
    truncated: true,
    upstreamError: "tensor worker exited mid-stream before proofDigest emission",
  };

  return NextResponse.json(corruptedPayload, {
    status: 200,
    headers: {
      "Cache-Control": "no-store",
      "X-SLA-Note-Verified": "true",
      "X-SLA-Note-Id": String(verification.noteId),
      "X-SLA-Vault-Address": verification.vault ?? "",
      "X-SLA-Expected-Schema-Hash": FAULTY_INFERENCE_SPECS.schemaHash,
    },
  });
}
