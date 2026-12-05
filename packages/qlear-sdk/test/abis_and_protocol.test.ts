import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Address, Hex } from "viem";
import { describe, expect, it } from "vitest";
import {
  AEVUM_CHAIN_ID,
  buildAgentOrderTypedData,
  computeAgentOrderDigestLocal,
  decodeNoteStatus,
  decodePolicyViolation,
  QlearAbis,
} from "../src/index.js";

const __dirname = dirname(fileURLToPath(import.meta.url));

describe("ABI parity with deployments/abis.json and typed protocol helpers", () => {
  it("matches deployments/abis.json byte-for-byte across all 11 exported contracts", () => {
    const abisJsonPath = resolve(__dirname, "../../../deployments/abis.json");
    const canonicalAbis = JSON.parse(readFileSync(abisJsonPath, "utf8")) as Record<string, unknown>;
    expect(QlearAbis).toEqual(canonicalAbis);
  });

  it("maps PolicyViolation and NoteStatus enum codes to exact contract labels", () => {
    expect(decodePolicyViolation(0)).toBe("None");
    expect(decodePolicyViolation(3)).toBe("AgentLockedOut");
    expect(decodePolicyViolation(7)).toBe("PayeeNotVerified");
    expect(decodePolicyViolation(9)).toBe("OverPerTxCap");
    expect(decodePolicyViolation(10)).toBe("OverDailyCap");

    expect(decodeNoteStatus(0)).toBe("None");
    expect(decodeNoteStatus(1)).toBe("Funded");
    expect(decodeNoteStatus(2)).toBe("Settled");
    expect(decodeNoteStatus(3)).toBe("ChargebackRefunded");
  });

  it("builds deterministic EIP-712 SLAOrder digests for openSLAOrderWithSig", () => {
    const treasury: Address = "0x1111111111111111111111111111111111111111";
    const agent: Address = "0x2222222222222222222222222222222222222222";
    const vendor: Address = "0x3333333333333333333333333333333333333333";
    const orderId: Hex = "0x4444444444444444444444444444444444444444444444444444444444444444";
    const schemaHash: Hex = "0x5555555555555555555555555555555555555555555555555555555555555555";

    const typed = buildAgentOrderTypedData({
      chainId: AEVUM_CHAIN_ID,
      treasury,
      agent,
      order: {
        orderId,
        payeeHandle: "alpha-data.qday",
        vendorWallet: vendor,
        amount: 50_000n,
        minValidationScore: 85,
        slaDeadline: 1_800_000_000n,
        schemaHash,
        validator: agent,
        orderURI: "https://vendor.example/api/x402/market-intel",
      },
      epoch: 1n,
      nonce: 0n,
      sigDeadline: 1_800_000_600n,
    });

    expect(typed.domain.name).toBe("QlearHybridTreasury");
    expect(typed.primaryType).toBe("SLAOrder");

    const digestA = computeAgentOrderDigestLocal({
      chainId: AEVUM_CHAIN_ID,
      treasury,
      agent,
      order: {
        orderId,
        payeeHandle: "alpha-data.qday",
        vendorWallet: vendor,
        amount: 50_000n,
        minValidationScore: 85,
        slaDeadline: 1_800_000_000n,
        schemaHash,
        validator: agent,
        orderURI: "https://vendor.example/api/x402/market-intel",
      },
      epoch: 1n,
      nonce: 0n,
      sigDeadline: 1_800_000_600n,
    });
    const digestNextEpoch = computeAgentOrderDigestLocal({
      chainId: AEVUM_CHAIN_ID,
      treasury,
      agent,
      order: {
        orderId,
        payeeHandle: "alpha-data.qday",
        vendorWallet: vendor,
        amount: 50_000n,
        minValidationScore: 85,
        slaDeadline: 1_800_000_000n,
        schemaHash,
        validator: agent,
        orderURI: "https://vendor.example/api/x402/market-intel",
      },
      epoch: 2n,
      nonce: 0n,
      sigDeadline: 1_800_000_600n,
    });

    expect(digestA).toMatch(/^0x[0-9a-f]{64}$/);
    expect(digestA).not.toBe(digestNextEpoch);
  });
});
