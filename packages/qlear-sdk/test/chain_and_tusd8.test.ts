import { describe, expect, it } from "vitest";
import type { Address, Hex, PublicClient } from "viem";
import {
  AEVUM_CHAIN_HEX,
  AEVUM_CHAIN_ID,
  AEVUM_FORK_CHAIN_HEX,
  AEVUM_FORK_CHAIN_ID,
  AEVUM_MIN_LEGACY_GAS_PRICE,
  addressUrl,
  aevumFork,
  aevumTestnet,
  assertSafeRelayerKey,
  authorizationWindow,
  blockUrl,
  buildReceiveWithAuthorizationTypedData,
  buildTransferWithAuthorizationTypedData,
  deriveDepositAuthorizationNonce,
  deriveFactorAuthorizationNonce,
  deriveOrderBoundNonce,
  formatTusd8,
  getAddEthereumChainParameter,
  getChainById,
  isAnvilDefaultPrivateKey,
  LOCAL_ANVIL_CHAIN_ID,
  parseTusd8,
  resolveLegacyGasPrice,
  splitEcdsaSignature,
  TUSD8_ADDRESS,
  TUSD8_DECIMALS,
  tusd8Domain,
  txUrl,
} from "../src/index.js";

const ANVIL_KEY_0: Hex = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";
const FRESH_TEST_KEY: Hex = "0x1111111111111111111111111111111111111111111111111111111111111111";
const SAMPLE_TREASURY: Address = "0x1234567890123456789012345678901234567890";
const SAMPLE_DEPOSITOR: Address = "0x2222222222222222222222222222222222222222";
const ORDER_A: Hex = "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const ORDER_B: Hex = "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";

describe("Chain definitions, relayer key safety, and legacy gas floor", () => {
  it("resolves Aevum Testnet (44005), Local Fork (440050), and Local Anvil (31337)", () => {
    expect(getChainById(AEVUM_CHAIN_ID)).toBe(aevumTestnet);
    expect(getChainById(AEVUM_FORK_CHAIN_ID)).toBe(aevumFork);
    expect(getChainById(LOCAL_ANVIL_CHAIN_ID).id).toBe(31337);
    expect(() => getChainById(1)).toThrow(/Unsupported Qlear chainId/);
  });

  it("builds EIP-3085 wallet_addEthereumChain parameters for 0xabe5 and 0x6b6f2", () => {
    const liveParam = getAddEthereumChainParameter(AEVUM_CHAIN_ID);
    expect(liveParam.chainId).toBe(AEVUM_CHAIN_HEX);
    expect(liveParam.rpcUrls).toContain("https://rpc-test.qday.info");
    expect(liveParam.blockExplorerUrls).toContain("https://explorer-test.qday.info");

    const forkParam = getAddEthereumChainParameter(AEVUM_FORK_CHAIN_ID);
    expect(forkParam.chainId).toBe(AEVUM_FORK_CHAIN_HEX);
    expect(forkParam.rpcUrls).toContain("http://127.0.0.1:8555");
  });

  it("rejects publicly known Anvil keys on Chain 44005 while permitting them on Local Fork 440050", () => {
    expect(isAnvilDefaultPrivateKey(ANVIL_KEY_0)).toBe(true);
    expect(isAnvilDefaultPrivateKey(FRESH_TEST_KEY)).toBe(false);

    expect(() => assertSafeRelayerKey(AEVUM_CHAIN_ID, ANVIL_KEY_0)).toThrow(/Refusing to use publicly known Anvil/);
    expect(assertSafeRelayerKey(AEVUM_FORK_CHAIN_ID, ANVIL_KEY_0).address).toBe(
      "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
    );
    expect(assertSafeRelayerKey(AEVUM_CHAIN_ID, FRESH_TEST_KEY).address).toBeDefined();
  });

  it("enforces a 1 gwei legacy gasPrice floor on Chain 44005 when RPC reports 7 wei", async () => {
    const lowFeeClient = {
      chain: aevumTestnet,
      getGasPrice: async () => 7n,
    } as unknown as PublicClient;

    const resolved = await resolveLegacyGasPrice(lowFeeClient, AEVUM_CHAIN_ID);
    expect(resolved).toBe(AEVUM_MIN_LEGACY_GAS_PRICE);
  });

  it("formats explorer links cleanly without duplicate slashes", () => {
    expect(txUrl("0xabc", "https://explorer-test.qday.info/")).toBe("https://explorer-test.qday.info/tx/0xabc");
    expect(addressUrl(TUSD8_ADDRESS)).toBe(`https://explorer-test.qday.info/address/${TUSD8_ADDRESS}`);
    expect(blockUrl(5132982n)).toBe("https://explorer-test.qday.info/block/5132982");
  });
});

describe("6-decimal tUSD8 math and EIP-3009 authorization helpers", () => {
  it("parses and formats 6-decimal tUSD8 amounts strictly without 18-decimal drift", () => {
    expect(TUSD8_DECIMALS).toBe(6);
    expect(parseTusd8("1")).toBe(1_000_000n);
    expect(parseTusd8("0.05")).toBe(50_000n);
    expect(parseTusd8(0.08)).toBe(80_000n);
    expect(parseTusd8("0.000001")).toBe(1n);

    expect(() => parseTusd8("0.0000001")).toThrow(/tUSD8 has 6 decimals/);
    expect(() => parseTusd8("-1.00")).toThrow(/non-negative/);

    expect(formatTusd8(50_000n)).toBe("0.05");
    expect(formatTusd8(50_000n, { fixedDecimals: 2, withSymbol: true })).toBe("0.05 tUSD8");
    expect(formatTusd8(1_250_000n, { fixedDecimals: 4 })).toBe("1.2500");
  });

  it("produces order-bound deterministic EIP-3009 nonces scoped by chainId, treasury, and orderRef", () => {
    const n1 = deriveOrderBoundNonce({
      chainId: AEVUM_CHAIN_ID,
      treasury: SAMPLE_TREASURY,
      orderRef: ORDER_A,
    });
    const n1Same = deriveDepositAuthorizationNonce(AEVUM_CHAIN_ID, SAMPLE_TREASURY, ORDER_A);
    const nDiffOrder = deriveDepositAuthorizationNonce(AEVUM_CHAIN_ID, SAMPLE_TREASURY, ORDER_B);
    const nDiffChain = deriveDepositAuthorizationNonce(AEVUM_FORK_CHAIN_ID, SAMPLE_TREASURY, ORDER_A);

    expect(n1).toBe(n1Same);
    expect(n1).not.toBe(nDiffOrder);
    expect(n1).not.toBe(nDiffChain);

    const factorNonce = deriveFactorAuthorizationNonce({
      chainId: AEVUM_CHAIN_ID,
      slaNote: SAMPLE_TREASURY,
      noteId: 1n,
      seller: SAMPLE_DEPOSITOR,
      purchasePrice: 49_500n,
    });
    expect(factorNonce).toMatch(/^0x[0-9a-f]{64}$/);
    expect(factorNonce).not.toBe(n1);
  });

  it("constructs EIP-712 ReceiveWithAuthorization and TransferWithAuthorization typed data", () => {
    const win = authorizationWindow(600, 1_765_000_000_000);
    expect(win.validAfter).toBe(0n);
    expect(win.validBefore).toBe(1_765_000_600n);
    expect(() => authorizationWindow(7200)).toThrow(/between 1 and 3600/);

    const nonce = deriveDepositAuthorizationNonce(AEVUM_CHAIN_ID, SAMPLE_TREASURY, ORDER_A);
    const receiveTyped = buildReceiveWithAuthorizationTypedData(AEVUM_CHAIN_ID, {
      from: SAMPLE_DEPOSITOR,
      to: SAMPLE_TREASURY,
      value: 50_000n,
      ...win,
      nonce,
    });

    expect(receiveTyped.domain).toEqual(tusd8Domain(AEVUM_CHAIN_ID, TUSD8_ADDRESS));
    expect(receiveTyped.domain.name).toBe("tUSD8");
    expect(receiveTyped.domain.version).toBe("2");
    expect(receiveTyped.primaryType).toBe("ReceiveWithAuthorization");

    const transferTyped = buildTransferWithAuthorizationTypedData(AEVUM_CHAIN_ID, {
      from: SAMPLE_DEPOSITOR,
      to: SAMPLE_TREASURY,
      value: 50_000n,
      ...win,
      nonce,
    });
    expect(transferTyped.primaryType).toBe("TransferWithAuthorization");
  });

  it("splits 65-byte ECDSA signatures and normalizes v=0/1 to 27/28", () => {
    const rawSig = (`0x${"11".repeat(32)}${"22".repeat(32)}01`) as Hex;
    const split = splitEcdsaSignature(rawSig);
    expect(split.v).toBe(28);
    expect(split.r).toBe(`0x${"11".repeat(32)}`);
    expect(split.s).toBe(`0x${"22".repeat(32)}`);

    expect(() => splitEcdsaSignature("0x1234")).toThrow(/Expected 65-byte/);
  });
});
