import { encodeEventTopics, encodeAbiParameters, getAddress, parseAbiParameters, type Address, type Hex, type PublicClient, type WalletClient } from "viem";
import { describe, expect, it } from "vitest";
import {
  AEVUM_CHAIN_ID,
  buildKernelV31NonceKey,
  callQdayBundlerRpc,
  checkAbelianFinality,
  classifyBatchFinality,
  computeEntryPointV07UserOpHash,
  createQlearPublicClient,
  DUMMY_ECDSA_USEROP_SIGNATURE,
  encodeKernelV31ExecuteBatch,
  encodeKernelV31ExecuteSingle,
  encodeKernelV31InitData,
  ensureKernelV31Deployed,
  ENTRYPOINT_V07_ADDRESS,
  entryPointV07Abi,
  erc20Abi,
  fetchBundlerGasFees,
  getEventsWithBlockscoutBackfill,
  getLogsChunked,
  QLEAR_BUNDLER_USER_AGENT,
  toPackedUserOperationV07,
  TUSD8_ADDRESS,
  type UserOperationV07,
} from "../src/index.js";

const SAMPLE_OWNER: Address = "0x3b087ca7f46c17f595113a64cbd843d9a0571492";
const SAMPLE_SENDER: Address = "0x6ca63252473ed93dd32ae862337dd5726401ba2f";

describe("ERC-4337 Kernel v3.1 bundler client for bundler.qday.info", () => {
  it("encodes Kernel v3.1 initialize calldata, validator nonce key, and ERC-7579 execute payloads", () => {
    const initData = encodeKernelV31InitData(SAMPLE_OWNER);
    expect(initData.startsWith("0x3c3b752b")).toBe(true);
    expect(initData.toLowerCase()).toContain("01845adb2c711129d4f3966735ed98a9f09fc4ce57");

    const nonceKey = buildKernelV31NonceKey();
    expect(nonceKey.toString(16)).toBe("845adb2c711129d4f3966735ed98a9f09fc4ce570000");

    const single = encodeKernelV31ExecuteSingle(TUSD8_ADDRESS, 0n, "0x12345678");
    expect(single.startsWith("0xe9ae5c53")).toBe(true);

    const batch = encodeKernelV31ExecuteBatch([
      { target: TUSD8_ADDRESS, value: 0n, data: "0x1234" },
      { target: SAMPLE_OWNER, value: 100n, data: "0x" },
    ]);
    expect(batch.startsWith("0xe9ae5c53")).toBe(true);
    expect(() => encodeKernelV31ExecuteBatch([])).toThrow(/at least one call/);
  });

  it("matches live Chain 44005 EntryPoint v0.7 getUserOpHash byte-for-byte", async () => {
    const client = createQlearPublicClient(AEVUM_CHAIN_ID);
    const sampleOp: UserOperationV07 = {
      sender: SAMPLE_SENDER,
      nonce: 1n,
      callData: encodeKernelV31ExecuteSingle(SAMPLE_OWNER, 0n, "0x"),
      callGasLimit: 100_000n,
      verificationGasLimit: 135_000n,
      preVerificationGas: 47_000n,
      maxFeePerGas: 1_500_000_000n,
      maxPriorityFeePerGas: 1_200_000_000n,
      signature: DUMMY_ECDSA_USEROP_SIGNATURE,
    };

    const packed = toPackedUserOperationV07(sampleOp);
    expect(packed.initCode).toBe("0x");

    const localHash = computeEntryPointV07UserOpHash(sampleOp, AEVUM_CHAIN_ID, ENTRYPOINT_V07_ADDRESS);
    const onChainHash = await client.readContract({
      address: ENTRYPOINT_V07_ADDRESS,
      abi: entryPointV07Abi,
      functionName: "getUserOpHash",
      args: [packed],
    });

    expect(localHash).toBe(onChainHash);
  });

  it("pre-deploys Kernel v3.1 via factory when getCode is empty and skips when already deployed", async () => {
    let codeChecks = 0;
    let factoryTxs = 0;

    const mockPublic = {
      chain: { id: AEVUM_CHAIN_ID },
      readContract: async () => SAMPLE_SENDER,
      getCode: async () => {
        codeChecks += 1;
        return codeChecks === 1 ? "0x" : ("0x363d3d373d3d3d363d73" as Hex);
      },
      getGasPrice: async () => 1_000_000_000n,
      waitForTransactionReceipt: async ({ hash }: { hash: Hex }) => ({ transactionHash: hash }),
    } as unknown as PublicClient;

    const mockWallet = {
      account: { address: SAMPLE_OWNER },
      chain: { id: AEVUM_CHAIN_ID },
      sendTransaction: async () => {
        factoryTxs += 1;
        return "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" as Hex;
      },
    } as unknown as WalletClient;

    const first = await ensureKernelV31Deployed({
      publicClient: mockPublic,
      walletClient: mockWallet,
      owner: SAMPLE_OWNER,
    });
    expect(first.alreadyDeployed).toBe(false);
    expect(first.accountAddress).toBe(getAddress(SAMPLE_SENDER));
    expect(factoryTxs).toBe(1);

    const second = await ensureKernelV31Deployed({
      publicClient: mockPublic,
      walletClient: mockWallet,
      owner: SAMPLE_OWNER,
    });
    expect(second.alreadyDeployed).toBe(true);
    expect(factoryTxs).toBe(1);
  });

  it("sends non-Python User-Agent to bundler.qday.info and computes rundler_maxPriorityFeePerGas", async () => {
    await expect(
      callQdayBundlerRpc("eth_supportedEntryPoints", [], { userAgent: "Python-urllib/3.10" }),
    ).rejects.toThrow(/must not use a Python User-Agent/);

    let seenUserAgent = "";
    const fees = await fetchBundlerGasFees(
      { getGasPrice: async () => 7n } as unknown as PublicClient,
      {
        fetchFn: async (_url, init) => {
          const h = init?.headers as Record<string, string>;
          seenUserAgent = h["User-Agent"] ?? "";
          return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: "0x47868bf9" }), {
            status: 200,
          });
        },
      },
    );

    expect(seenUserAgent).toBe(QLEAR_BUNDLER_USER_AGENT);
    expect(fees.rundlerPriorityFee).toBe(0x47868bf9n);
    expect(fees.maxPriorityFeePerGas).toBeGreaterThanOrEqual(1_200_000_000n);
    expect(fees.maxFeePerGas).toBeGreaterThan(fees.maxPriorityFeePerGas);
  });

  it("retries transient bundler 503 errors with an AbortSignal timeout and avoids retrying 400s", async () => {
    let transientCalls = 0;
    let sawSignal = false;
    const okResult = await callQdayBundlerRpc<string>(
      "eth_chainId",
      [],
      {
        maxRetries: 2,
        retryDelayMs: 1,
        fetchFn: async (_url, init) => {
          transientCalls += 1;
          sawSignal = init?.signal instanceof AbortSignal;
          if (transientCalls === 1) {
            return new Response("upstream unavailable", { status: 503 });
          }
          return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: "0xabe5" }), {
            status: 200,
          });
        },
      },
    );
    expect(okResult).toBe("0xabe5");
    expect(transientCalls).toBe(2);
    expect(sawSignal).toBe(true);

    let clientErrorCalls = 0;
    await expect(
      callQdayBundlerRpc("eth_chainId", [], {
        maxRetries: 2,
        retryDelayMs: 1,
        fetchFn: async () => {
          clientErrorCalls += 1;
          return new Response("bad request", { status: 400 });
        },
      }),
    ).rejects.toThrow(/Bundler HTTP 400/);
    expect(clientErrorCalls).toBe(1);
  });
});

describe("Blockscout fast event backfill and Abelian zkEVM finality tracker", () => {
  const transferEvent = erc20Abi.find((x) => x.type === "event" && x.name === "Transfer")!;

  it("splits eth_getLogs into <=1,000-block chunks and rejects ranges >1,000", async () => {
    const ranges: Array<[bigint, bigint]> = [];
    const mockClient = {
      getLogs: async ({ fromBlock, toBlock }: { fromBlock: bigint; toBlock: bigint }) => {
        ranges.push([fromBlock, toBlock]);
        return [];
      },
    } as unknown as PublicClient;

    await getLogsChunked(mockClient, {
      address: TUSD8_ADDRESS,
      event: transferEvent,
      fromBlock: 1000n,
      toBlock: 3450n,
    });

    expect(ranges).toEqual([
      [1000n, 1999n],
      [2000n, 2999n],
      [3000n, 3450n],
    ]);

    await expect(
      getLogsChunked(mockClient, {
        address: TUSD8_ADDRESS,
        event: transferEvent,
        fromBlock: 0n,
        toBlock: 10n,
        step: 1001n,
      }),
    ).rejects.toThrow(/between 1 and 1000/);
  });

  it("strips trailing null topics from Blockscout getLogs and deduplicates head top-up logs", async () => {
    const topics = encodeEventTopics({
      abi: [transferEvent],
      eventName: "Transfer",
      args: { from: SAMPLE_OWNER, to: SAMPLE_SENDER },
    });
    const data = encodeAbiParameters(parseAbiParameters("uint256"), [50_000n]);
    const txHash = "0x1111111111111111111111111111111111111111111111111111111111111111";

    const mockClient = {
      chain: { id: AEVUM_CHAIN_ID },
      getBlockNumber: async () => 5000n,
      getLogs: async () => [
        {
          address: TUSD8_ADDRESS,
          eventName: "Transfer",
          args: { from: SAMPLE_OWNER, to: SAMPLE_SENDER, value: 50_000n },
          blockNumber: 4950n,
          transactionHash: txHash,
          logIndex: 0,
        },
      ],
    } as unknown as PublicClient;

    const events = await getEventsWithBlockscoutBackfill({
      client: mockClient,
      address: TUSD8_ADDRESS,
      event: transferEvent,
      fromBlock: 1000n,
      toBlock: 5000n,
      fetchFn: async () =>
        new Response(
          JSON.stringify({
            status: "1",
            message: "OK",
            result: [
              {
                address: TUSD8_ADDRESS.toLowerCase(),
                blockNumber: "0x1356", // 4950
                data,
                logIndex: "0x0",
                topics: [...topics, null],
                transactionHash: txHash,
                transactionIndex: "0x0",
              },
            ],
          }),
          { status: 200 },
        ),
    });

    expect(events.length).toBe(1);
    expect(events[0]!.source).toBe("blockscout");
    expect((events[0]!.args as { value: bigint }).value).toBe(50_000n);
  });

  it("retries transient Blockscout 502 errors with AbortSignal timeout", async () => {
    const mockClient = {
      chain: { id: AEVUM_CHAIN_ID },
      getBlockNumber: async () => 5000n,
      getLogs: async () => [],
    } as unknown as PublicClient;

    let attempts = 0;
    let sawSignal = false;
    const events = await getEventsWithBlockscoutBackfill({
      client: mockClient,
      address: TUSD8_ADDRESS,
      event: transferEvent,
      fromBlock: 4900n,
      toBlock: 5000n,
      maxRetries: 2,
      retryDelayMs: 1,
      fetchFn: async (_url, init) => {
        attempts += 1;
        sawSignal = init?.signal instanceof AbortSignal;
        if (attempts === 1) {
          return new Response("bad gateway", { status: 502 });
        }
        return new Response(
          JSON.stringify({ status: "0", message: "No logs found", result: [] }),
          { status: 200 },
        );
      },
    });

    expect(attempts).toBe(2);
    expect(sawSignal).toBe(true);
    expect(events).toEqual([]);
  });

  it("classifies pending -> sequenced -> virtual -> abelian_zk_verified accurately", async () => {
    expect(
      classifyBatchFinality({
        blockNumber: null,
        txBatchNumber: null,
        virtualBatchNumber: 200n,
        verifiedBatchNumber: 150n,
      }).stage,
    ).toBe("pending");

    expect(
      classifyBatchFinality({
        blockNumber: 5000n,
        txBatchNumber: 210n,
        virtualBatchNumber: 200n,
        verifiedBatchNumber: 150n,
      }).stage,
    ).toBe("sequenced");

    expect(
      classifyBatchFinality({
        blockNumber: 4900n,
        txBatchNumber: 180n,
        virtualBatchNumber: 200n,
        verifiedBatchNumber: 150n,
      }).stage,
    ).toBe("virtual");

    expect(
      classifyBatchFinality({
        blockNumber: 4500n,
        txBatchNumber: 150n,
        virtualBatchNumber: 200n,
        verifiedBatchNumber: 150n,
      }).stage,
    ).toBe("abelian_zk_verified");

    // Local fork fallback when zkevm_* RPC methods return error
    const forkStatus = await checkAbelianFinality({
      client: {
        getTransactionReceipt: async () => ({ blockNumber: 123n }),
      } as unknown as PublicClient,
      txHash: "0x2222222222222222222222222222222222222222222222222222222222222222",
      fetchFn: async () =>
        new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, error: { code: -32601, message: "not found" } }), {
          status: 200,
        }),
    });
    expect(forkStatus.stage).toBe("sequenced");
    expect(forkStatus.isZkevmRpcSupported).toBe(false);
  });
});
