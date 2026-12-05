import {
  encodeAbiParameters,
  encodeEventTopics,
  parseAbiParameters,
  toHex,
  type Address,
  type Hex,
  type PublicClient,
  type WalletClient,
} from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { describe, expect, it, vi } from "vitest";
import {
  AEVUM_CHAIN_ID,
  AEVUM_MLDSA65_VERIFIER_ADDRESS,
  AEVUM_OFFICIAL_ADDRESSES,
  aevumTestnet,
  callQdayBundlerRpc,
  checkAbelianFinality,
  createQlearPublicClient,
  ENTRYPOINT_V07_ADDRESS,
  erc20Abi,
  fetchBundlerGasFees,
  generateMLDSA65Keypair,
  getKernelV31AccountAddress,
  QLEAR_BUNDLER_USER_AGENT,
  QlearHybridTreasuryAbi,
  sendKernelV31UserOperation,
  signMLDSA65,
  submitOpenSLAOrder,
  TUSD8_ADDRESS,
  TUSD8_DECIMALS,
  verifyMLDSA65OnChain,
} from "../src/index.js";

describe("Live QDay Aevum Chain 44005 Integration & Protocol Execution Flows", () => {
  const client = createQlearPublicClient(AEVUM_CHAIN_ID);

  it("verifies Chain ID 44005 and official tUSD8 decimals() === 6 on live rpc-test.qday.info", async () => {
    const [chainId, decimals, symbol] = await Promise.all([
      client.getChainId(),
      client.readContract({
        address: TUSD8_ADDRESS,
        abi: erc20Abi,
        functionName: "decimals",
      }),
      client.readContract({
        address: TUSD8_ADDRESS,
        abi: erc20Abi,
        functionName: "symbol",
      }),
    ]);

    expect(chainId).toBe(AEVUM_CHAIN_ID);
    expect(decimals).toBe(TUSD8_DECIMALS);
    expect(symbol).toBe("tUSD8");
  }, 20_000);

  it("executes a live 0-gas NIST FIPS 204 ML-DSA-65 verification round-trip against 0x3066c6...9919", async () => {
    const kp = generateMLDSA65Keypair();
    const msg = new TextEncoder().encode("qlear-vitest-live-aevum-mldsa65-check");
    const sig = signMLDSA65(msg, kp.secretKey);

    const validRes = await verifyMLDSA65OnChain(client, {
      publicKey: kp.publicKey,
      message: msg,
      signature: sig,
      verifierAddress: AEVUM_MLDSA65_VERIFIER_ADDRESS,
    });
    expect(validRes.valid).toBe(true);
    expect(validRes.mode).toBe("eth-act-raw");

    const tampered = new Uint8Array(sig);
    tampered[7] = tampered[7]! ^ 0x01;
    const badRes = await verifyMLDSA65OnChain(client, {
      publicKey: kp.publicKey,
      message: msg,
      signature: tampered,
      verifierAddress: AEVUM_MLDSA65_VERIFIER_ADDRESS,
    });
    expect(badRes.valid).toBe(false);
  }, 25_000);

  it("queries live bundler.qday.info EntryPoint v0.7 and rundler_maxPriorityFeePerGas with non-Python User-Agent", async () => {
    const [supportedEps, fees] = await Promise.all([
      callQdayBundlerRpc<string[]>("eth_supportedEntryPoints", []),
      fetchBundlerGasFees(client),
    ]);

    expect(supportedEps.map((a) => a.toLowerCase())).toContain(
      ENTRYPOINT_V07_ADDRESS.toLowerCase(),
    );
    expect(fees.rundlerPriorityFee).toBeGreaterThan(0n);
    expect(fees.maxPriorityFeePerGas).toBeGreaterThanOrEqual(1_200_000_000n);
  }, 20_000);

  it("computes deterministic Kernel v3.1 counterfactual smart account address on live KernelFactory v3.1", async () => {
    const predicted = await getKernelV31AccountAddress(
      client,
      "0x3b087ca7f46c17f595113a64cbd843d9a0571492",
    );
    expect(predicted).toMatch(/^0x[0-9a-fA-F]{40}$/);
    expect(predicted.toLowerCase()).not.toBe(
      AEVUM_OFFICIAL_ADDRESSES.kernelFactoryV31.toLowerCase(),
    );
  }, 20_000);

  it("queries live zkevm_virtualBatchNumber, zkevm_verifiedBatchNumber, and block batch finality", async () => {
    const latestBlock = await client.getBlockNumber();
    const headFinality = await checkAbelianFinality({
      client,
      blockNumber: latestBlock,
    });

    expect(headFinality.isZkevmRpcSupported).toBe(true);
    expect(headFinality.virtualBatchNumber).not.toBeNull();
    expect(headFinality.verifiedBatchNumber).not.toBeNull();
    expect(["sequenced", "virtual", "abelian_zk_verified"]).toContain(headFinality.stage);
  }, 20_000);

  it("submits signed Kernel v3.1 UserOperations with empty initCode and awaits bundler receipt", async () => {
    const owner = privateKeyToAccount(generatePrivateKey());
    const predictedKernel: Address = "0x7777777777777777777777777777777777777777";
    const treasuryAddr: Address = "0x8888888888888888888888888888888888888888";
    const observedUserAgents: string[] = [];

    const mockBundlerFetch: typeof globalThis.fetch = async (_url, init) => {
      const h = new Headers(init?.headers);
      observedUserAgents.push(h.get("User-Agent") ?? "");
      const body = JSON.parse(String(init?.body)) as { method: string; params: unknown[] };

      if (body.method === "rundler_maxPriorityFeePerGas") {
        return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: toHex(1_200_000_000n) }));
      }
      if (body.method === "eth_estimateUserOperationGas") {
        const op = body.params[0] as Record<string, unknown>;
        expect(op.factory).toBeUndefined();
        expect(op.initCode).toBeUndefined();
        return new Response(
          JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            result: {
              preVerificationGas: toHex(50_000n),
              verificationGasLimit: toHex(150_000n),
              callGasLimit: toHex(120_000n),
            },
          }),
        );
      }
      if (body.method === "eth_sendUserOperation") {
        return new Response(
          JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            result: "0xcccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
          }),
        );
      }
      if (body.method === "eth_getUserOperationReceipt") {
        return new Response(
          JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            result: {
              userOpHash: "0xcccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
              success: true,
              actualGasCost: toHex(250_000_000_000_000n),
              actualGasUsed: toHex(190_000n),
              receipt: {
                transactionHash: "0xdddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd",
                blockNumber: toHex(420_000n),
              },
            },
          }),
        );
      }
      throw new Error(`Unexpected bundler RPC ${body.method}`);
    };

    const mockPublic = {
      chain: aevumTestnet,
      getGasPrice: vi.fn(async () => 7n),
      getCode: vi.fn(async () => "0x6080604052" as Hex),
      readContract: vi.fn(async ({ functionName }: { functionName: string }) => {
        if (functionName === "getAddress") return predictedKernel;
        if (functionName === "getNonce") return 1n;
        if (functionName === "getUserOpHash") {
          return "0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee" as Hex;
        }
        throw new Error(`Unexpected readContract ${functionName}`);
      }),
    } as unknown as PublicClient;

    const mockDeployerWallet = {
      account: owner,
      chain: aevumTestnet,
      sendTransaction: vi.fn(),
    } as unknown as WalletClient;

    const sent = await sendKernelV31UserOperation({
      publicClient: mockPublic,
      deployerWalletClient: mockDeployerWallet,
      ownerAccount: owner,
      calls: { target: treasuryAddr, value: 0n, data: "0x" },
      bundlerOptions: { fetchFn: mockBundlerFetch },
    });

    expect(observedUserAgents.every((ua) => ua === QLEAR_BUNDLER_USER_AGENT)).toBe(true);
    expect(sent.accountAddress).toBe(predictedKernel);
    expect(sent.receipt?.success).toBe(true);
  });

  it("decodes non-reverting PaymentBlocked + AgentLockedOut 3-strike events from submitOpenSLAOrder", async () => {
    const owner = privateKeyToAccount(generatePrivateKey());
    const treasuryAddr: Address = "0x8888888888888888888888888888888888888888";
    const order = {
      orderId: "0x1111111111111111111111111111111111111111111111111111111111111111" as Hex,
      payeeHandle: "unverified-spoof.qday",
      vendorWallet: "0x4444444444444444444444444444444444444444" as Address,
      amount: 50_000n,
      minValidationScore: 85,
      slaDeadline: 1_900_000_000n,
      schemaHash: "0x2222222222222222222222222222222222222222222222222222222222222222" as Hex,
      validator: owner.address,
      orderURI: "https://vendor.example/x402",
    };

    const blockedTopics = encodeEventTopics({
      abi: QlearHybridTreasuryAbi,
      eventName: "PaymentBlocked",
      args: {
        agent: owner.address,
        orderId: order.orderId,
        attemptedPayee: order.vendorWallet,
      },
    });
    const blockedData = encodeAbiParameters(parseAbiParameters("uint256, uint8, uint8, uint8"), [
      50_000n,
      7,
      3,
      3,
    ]);

    const lockedTopics = encodeEventTopics({
      abi: QlearHybridTreasuryAbi,
      eventName: "AgentLockedOut",
      args: { agent: owner.address },
    });
    const lockedData = encodeAbiParameters(parseAbiParameters("uint8, uint64"), [3, 0n]);

    const txHash = "0x6666666666666666666666666666666666666666666666666666666666666666" as const;
    const mockPublic = {
      chain: aevumTestnet,
      getGasPrice: vi.fn(async () => 1_000_000_000n),
      waitForTransactionReceipt: vi.fn(async () => ({
        transactionHash: txHash,
        gasUsed: 84_000n,
        logs: [
          { address: treasuryAddr, topics: blockedTopics, data: blockedData },
          { address: treasuryAddr, topics: lockedTopics, data: lockedData },
        ],
      })),
    } as unknown as PublicClient;

    const mockWallet = {
      account: owner,
      chain: aevumTestnet,
      sendTransaction: vi.fn(async () => txHash),
    } as unknown as WalletClient;

    const outcome = await submitOpenSLAOrder({
      publicClient: mockPublic,
      walletClient: mockWallet,
      treasury: treasuryAddr,
      order,
    });

    expect(outcome.blocked).toBe(true);
    expect(outcome.noteId).toBe(0n);
    expect(outcome.violationReason).toBe("PayeeNotVerified");
    expect(outcome.strikes).toBe(3);
    expect(outcome.agentLockedOut).toBe(true);
  });
});
