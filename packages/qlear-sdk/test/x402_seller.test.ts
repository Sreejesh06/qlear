import { keccak256, toBytes, zeroAddress, type Address, type Hex, type PublicClient } from "viem";
import { describe, expect, it } from "vitest";
import {
  AEVUM_CHAIN_ID,
  AEVUM_QLEAR_DEPLOYMENT,
  buildX402SlaHeaders,
  buildX402SlaQuote,
  computeSchemaHash,
  createQlearPublicClient,
  deriveFactorAuthorizationNonce,
  parsePaymentNoteId,
  parseX402Quote,
  quoteReceivableFactorTerms,
  TUSD8_ADDRESS,
  verifyX402SlaNoteOnChain,
} from "../src/index.js";

const VENDOR_WALLET: Address = "0x05FEBF08ed08B393390dbd827Ba902b0602d35c9";
const BUYER_AGENT: Address = "0xAe0aFC0A7c97249656E2d724603985B8816900FF";
const NOTE_VAULT: Address = "0x0434af3E44042472E5472Cd5Ea91e372ED6EF748";
const ORDER_ID: Hex = "0x1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef";
const REQUEST_HASH: Hex = "0xabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcd";

function createMockSellerClient(overrides?: {
  status?: number;
  payeeHandle?: string;
  amount?: bigint;
  deadline?: bigint;
  vaultBalance?: bigint;
  factored?: boolean;
  reputationScore?: number;
  verified?: boolean;
  clearingFeeBps?: number;
  minValidationScore?: number;
}) {
  const cfg = {
    status: 1,
    payeeHandle: "alpha-data.qday",
    amount: 200_000n,
    deadline: 1_800_000_000n,
    vaultBalance: 200_000n,
    factored: false,
    reputationScore: 96,
    verified: true,
    clearingFeeBps: 25,
    minValidationScore: 85,
    ...overrides,
  };

  return {
    chain: { id: AEVUM_CHAIN_ID },
    readContract: async ({
      functionName,
      args,
    }: {
      functionName: string;
      args?: unknown[];
    }) => {
      switch (functionName) {
        case "getNote":
          return {
            noteId: BigInt(String(args?.[0] ?? 7n)),
            orderId: ORDER_ID,
            buyer: BUYER_AGENT,
            refundRecipient: AEVUM_QLEAR_DEPLOYMENT.QlearHybridTreasury,
            initialVendor: VENDOR_WALLET,
            vendorAgentId: 1n,
            payeeHandle: cfg.payeeHandle,
            vault: NOTE_VAULT,
            validator: VENDOR_WALLET,
            amount: cfg.amount,
            minValidationScore: cfg.minValidationScore,
            finalScore: cfg.status === 2 ? 100 : 0,
            createdAt: 1_796_000_000n,
            deadline: cfg.deadline,
            resolvedAt: 0n,
            schemaHash: computeSchemaHash(["venue", "pair", "midPriceUsd"]),
            requestHash: REQUEST_HASH,
            deliveryHash: "0x0000000000000000000000000000000000000000000000000000000000000000",
            status: cfg.status,
            factored: cfg.factored,
            factoredTo: cfg.factored ? BUYER_AGENT : zeroAddress,
            factorPurchasePrice: cfg.factored ? 196_000n : 0n,
          };
        case "balanceOf":
          return cfg.vaultBalance;
        case "clearingFeeBps":
          return cfg.clearingFeeBps;
        case "ownerOf":
          return VENDOR_WALLET;
        case "verifyPayee":
          return [cfg.verified, 1n, cfg.reputationScore, true] as const;
        case "getAgent":
          return [
            {
              agentId: 1n,
              wallet: VENDOR_WALLET,
              operator: VENDOR_WALLET,
              handle: cfg.payeeHandle,
              metadataURI: "https://qlear.qday.info/vendors/alpha-data.json",
              verified: cfg.verified,
              active: true,
              registeredAt: 1_796_000_000n,
            },
            {
              score: cfg.reputationScore,
              completedSLAs: 6,
              breachedSLAs: 0,
              feedbackCount: 1,
              cumulativeScorePoints: 100n,
              settledVolumeUSD8: 450_000n,
            },
          ] as const;
        case "factorAuthorizationNonce": {
          const [noteId, seller, purchasePrice] = args as [bigint, Address, bigint];
          return deriveFactorAuthorizationNonce({
            chainId: AEVUM_CHAIN_ID,
            slaNote: AEVUM_QLEAR_DEPLOYMENT.QlearSLANote,
            noteId,
            seller,
            purchasePrice,
          });
        }
        default:
          throw new Error(`Unexpected mock readContract call: ${functionName}`);
      }
    },
  } as unknown as PublicClient;
}

describe("Two-Sided Seller x402 SLA Paywall & Receivable Factoring (@qlear/sdk)", () => {
  it("builds framework-agnostic x402-sla/1.0 HTTP 402 quotes and headers that round-trip via parseX402Quote", () => {
    const requiredKeys = ["venue", "pair", "midPriceUsd"];
    const payload = buildX402SlaQuote({
      amount: "0.05",
      payeeHandle: "Alpha-Data.QDay",
      vendorWallet: VENDOR_WALLET,
      minValidationScore: 85,
      maxLatencyMs: 3000,
      requiredKeys,
      orderRef: ORDER_ID,
      expiresAt: 1_800_000_000,
      endpoint: "/api/x402/market-intel",
    });
    const headers = buildX402SlaHeaders(payload);

    expect(payload.protocol).toBe("x402-sla/1.0");
    expect(payload.quote.amountRaw).toBe("50000");
    expect(payload.quote.amountFormatted).toBe("0.05");
    expect(payload.quote.payeeHandle).toBe("alpha-data.qday");
    expect(payload.quote.schemaHash).toBe(computeSchemaHash(requiredKeys));
    expect(headers["X-Payment-Protocol"]).toBe("x402-sla/1.0");
    expect(headers["X-Payment-Amount-Raw"]).toBe("50000");
    expect(headers["X-Payment-Token"]).toBe(TUSD8_ADDRESS);

    const parsed = parseX402Quote({
      status: 402,
      headers,
      body: JSON.stringify(payload),
    });
    expect(parsed.quote.amountRaw).toBe(50_000n);
    expect(parsed.quote.payeeHandle).toBe("alpha-data.qday");
    expect(parsed.quote.schemaHash).toBe(payload.quote.schemaHash);
    expect(parsed.injectionReport.flagged).toBe(false);

    expect(parsePaymentNoteId("#4")).toBe(4n);
    expect(parsePaymentNoteId("44005:12")).toBe(12n);
    expect(parsePaymentNoteId('{"noteId":9}')).toBe(9n);
    expect(parsePaymentNoteId("not-a-note")).toBeNull();
  });

  it("verifies funded SLA notes on-chain and rejects settled, mismatched, underfunded, or expired notes", async () => {
    const nowSec = 1_796_834_000n;
    const fundedClient = createMockSellerClient();

    const ok = await verifyX402SlaNoteOnChain({
      client: fundedClient,
      headers: { "x-payment-note": "7" },
      expectedPayeeHandle: "alpha-data.qday",
      minAmountRaw: 200_000n,
      nowSeconds: nowSec,
    });
    expect(ok.verified).toBe(true);
    expect(ok.status).toBe("Funded");
    expect(ok.payeeHandleHash).toBe(keccak256(toBytes("alpha-data.qday")));
    expect(ok.vaultBalanceRaw).toBe(200_000n);

    const settledFail = await verifyX402SlaNoteOnChain({
      client: createMockSellerClient({ status: 2 }),
      noteId: 7n,
      expectedPayeeHandle: "alpha-data.qday",
      minAmountRaw: 200_000n,
      nowSeconds: nowSec,
    });
    expect(settledFail.verified).toBe(false);
    expect(settledFail.error).toMatch(/not Funded/i);

    const handleMismatchFail = await verifyX402SlaNoteOnChain({
      client: fundedClient,
      noteId: 7n,
      expectedPayeeHandle: "other-vendor.qday",
      minAmountRaw: 200_000n,
      nowSeconds: nowSec,
    });
    expect(handleMismatchFail.verified).toBe(false);
    expect(handleMismatchFail.error).toMatch(/does not match/);

    const underAmountFail = await verifyX402SlaNoteOnChain({
      client: fundedClient,
      noteId: 7n,
      expectedPayeeHandle: "alpha-data.qday",
      minAmountRaw: 500_000n,
      nowSeconds: nowSec,
    });
    expect(underAmountFail.verified).toBe(false);
    expect(underAmountFail.error).toMatch(/below required/);

    const expiredFail = await verifyX402SlaNoteOnChain({
      client: createMockSellerClient({ deadline: nowSec - 10n }),
      noteId: 7n,
      expectedPayeeHandle: "alpha-data.qday",
      minAmountRaw: 200_000n,
      nowSeconds: nowSec,
    });
    expect(expiredFail.verified).toBe(false);
    expect(expiredFail.error).toMatch(/expired/i);

    const emptyVaultFail = await verifyX402SlaNoteOnChain({
      client: createMockSellerClient({ vaultBalance: 0n }),
      noteId: 7n,
      expectedPayeeHandle: "alpha-data.qday",
      minAmountRaw: 200_000n,
      nowSeconds: nowSec,
    });
    expect(emptyVaultFail.verified).toBe(false);
    expect(emptyVaultFail.error).toMatch(/ERC-6551 vault/);
  });

  it("prices receivable factoring actuarially from ERC-8004 reputation, time to deadline, and clearingFeeBps", async () => {
    const nowSec = 1_796_800_000n;
    const deadline = nowSec + 14n * 86400n;

    const primeQuote = await quoteReceivableFactorTerms({
      client: createMockSellerClient({ reputationScore: 96, deadline }),
      noteId: 7n,
      nowSeconds: nowSec,
    });

    const elevatedQuote = await quoteReceivableFactorTerms({
      client: createMockSellerClient({ reputationScore: 62, deadline }),
      noteId: 7n,
      nowSeconds: nowSec,
    });

    expect(primeQuote.eligible).toBe(true);
    expect(primeQuote.riskTier).toBe("TIER_A_PRIME");
    expect(elevatedQuote.eligible).toBe(true);
    expect(elevatedQuote.riskTier).toBe("TIER_C_ELEVATED");

    expect(primeQuote.discountBps).toBeLessThan(elevatedQuote.discountBps);
    expect(primeQuote.purchasePriceRaw).toBeGreaterThan(elevatedQuote.purchasePriceRaw);
    expect(primeQuote.netFactorProfitRaw).toBe(
      primeQuote.expectedSettlementPayoutRaw - primeQuote.purchasePriceRaw,
    );
    expect(primeQuote.factorAuthNonce).toBe(
      deriveFactorAuthorizationNonce({
        chainId: AEVUM_CHAIN_ID,
        slaNote: AEVUM_QLEAR_DEPLOYMENT.QlearSLANote,
        noteId: 7n,
        seller: VENDOR_WALLET,
        purchasePrice: primeQuote.purchasePriceRaw,
      }),
    );

    const declinedLowRep = await quoteReceivableFactorTerms({
      client: createMockSellerClient({ reputationScore: 35, deadline }),
      noteId: 7n,
      nowSeconds: nowSec,
    });
    expect(declinedLowRep.eligible).toBe(false);
    expect(declinedLowRep.riskTier).toBe("UNRATED_DECLINED");
    expect(declinedLowRep.ineligibleReason).toMatch(/underwriting floor/);

    const alreadyFactored = await quoteReceivableFactorTerms({
      client: createMockSellerClient({ factored: true, deadline }),
      noteId: 7n,
      nowSeconds: nowSec,
    });
    expect(alreadyFactored.eligible).toBe(false);
    expect(alreadyFactored.ineligibleReason).toMatch(/already factored/);
  });

  it("verifies live Chain 44005 Note #4 escrow and computes deterministic factor terms", async () => {
    const liveClient = createQlearPublicClient(AEVUM_CHAIN_ID);

    const note4Check = await verifyX402SlaNoteOnChain({
      client: liveClient,
      noteHeader: "4",
      expectedPayeeHandle: "alpha-data.qday",
      minAmountRaw: 100_000n,
    });

    expect(note4Check.verified).toBe(true);
    expect(note4Check.status).toBe("Funded");
    expect(note4Check.vault?.toLowerCase()).toBe(
      "0x0434af3e44042472e5472cd5ea91e372ed6ef748",
    );
    expect(note4Check.vaultBalanceRaw).toBe(100_000n);

    // Settled Note #1 must be rejected by active seller paywall verification
    const note1Check = await verifyX402SlaNoteOnChain({
      client: liveClient,
      noteId: 1n,
      expectedPayeeHandle: "alpha-data.qday",
      minAmountRaw: 50_000n,
    });
    expect(note1Check.verified).toBe(false);
    expect(note1Check.status).toBe("Settled");

    const factorQuote = await quoteReceivableFactorTerms({
      client: liveClient,
      noteId: 4n,
    });

    expect(factorQuote.eligible).toBe(true);
    expect(factorQuote.faceValueRaw).toBe(100_000n);
    expect(factorQuote.vaultBalanceRaw).toBe(100_000n);
    expect(factorQuote.clearingFeeBps).toBe(25);
    expect(factorQuote.reputationScore).toBeGreaterThanOrEqual(90);
    expect(factorQuote.riskTier).toBe("TIER_A_PRIME");
    expect(factorQuote.purchasePriceRaw).toBeGreaterThan(0n);
    expect(factorQuote.purchasePriceRaw).toBeLessThan(factorQuote.faceValueRaw);
    expect(factorQuote.netFactorProfitRaw).toBeGreaterThan(0n);
    expect(factorQuote.factorAuthNonce).toBe(
      deriveFactorAuthorizationNonce({
        chainId: AEVUM_CHAIN_ID,
        slaNote: AEVUM_QLEAR_DEPLOYMENT.QlearSLANote,
        noteId: 4n,
        seller: factorQuote.seller,
        purchasePrice: factorQuote.purchasePriceRaw,
      }),
    );
  }, 25_000);
});
