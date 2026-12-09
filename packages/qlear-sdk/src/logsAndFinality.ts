import {
  decodeEventLog,
  getAddress,
  toEventSelector,
  toHex,
  type AbiEvent,
  type Address,
  type GetLogsReturnType,
  type Hash,
  type Hex,
  type PublicClient,
} from "viem";
import {
  AEVUM_CHAIN_ID,
  AEVUM_EXPLORER_API_URL,
  AEVUM_RPC_URL,
  MAX_LOG_RANGE,
} from "./chain.js";
import { fetchWithRetry } from "./http.js";

export interface ChunkedLogsArgs<E extends AbiEvent> {
  address: Address;
  event: E;
  args?: Record<string, unknown>;
  fromBlock: bigint;
  toBlock?: bigint;
  /** Blocks per RPC call. QDay Aevum rejects eth_getLogs spans exceeding 1,000 blocks. */
  step?: bigint;
  onProgress?: (scannedBlocks: bigint, totalBlocks: bigint) => void;
}

/**
 * Fetches contract logs over arbitrary block ranges by splitting `eth_getLogs` into
 * sequential `<= 1,000`-block chunks (`MAX_LOG_RANGE`).
 */
export async function getLogsChunked<E extends AbiEvent>(
  client: PublicClient,
  { address, event, args, fromBlock, toBlock, step = MAX_LOG_RANGE, onProgress }: ChunkedLogsArgs<E>,
): Promise<GetLogsReturnType<E>> {
  if (step < 1n || step > MAX_LOG_RANGE) {
    throw new Error(`getLogsChunked step must be between 1 and ${MAX_LOG_RANGE} blocks (got ${step}).`);
  }
  const end = toBlock ?? (await client.getBlockNumber());
  if (end < fromBlock) {
    return [] as unknown as GetLogsReturnType<E>;
  }
  const total = end - fromBlock + 1n;
  const collected: unknown[] = [];

  for (let start = fromBlock; start <= end; start += step) {
    const stop = start + step - 1n > end ? end : start + step - 1n;
    const chunk = await client.getLogs({
      address: getAddress(address),
      event,
      args,
      fromBlock: start,
      toBlock: stop,
    } as Parameters<PublicClient["getLogs"]>[0]);
    collected.push(...chunk);
    onProgress?.(stop - fromBlock + 1n, total);
  }

  return collected as GetLogsReturnType<E>;
}

interface BlockscoutRawLogItem {
  address: string;
  blockNumber: string;
  data: string;
  logIndex: string;
  timeStamp?: string;
  topics: Array<string | null>;
  transactionHash: string;
  transactionIndex: string;
}

export interface DecodedIndexedEvent<TArgs = Record<string, unknown>> {
  address: Address;
  eventName: string;
  args: TArgs;
  blockNumber: bigint;
  transactionHash: Hash;
  logIndex: number;
  source: "blockscout" | "rpc-chunked";
}

export interface FastEventBackfillParams<E extends AbiEvent> {
  client: PublicClient;
  address: Address;
  event: E;
  fromBlock: bigint;
  toBlock?: bigint;
  explorerApiUrl?: string;
  fetchFn?: typeof globalThis.fetch;
  /** Number of trailing head blocks always topped up via `getLogsChunked` to handle explorer indexing lag. */
  headTopUpBlocks?: bigint;
  timeoutMs?: number;
  maxRetries?: number;
  retryDelayMs?: number;
}

function parseHexOrDecimalBigInt(val: string): bigint {
  const trimmed = val.trim();
  if (trimmed === "0x" || trimmed === "") return 0n;
  return BigInt(trimmed);
}

/**
 * Fast historical event backfill for QDay Aevum:
 *  1. On Chain 44005 (or when `explorerApiUrl` is provided), queries Blockscout
 *     `?module=logs&action=getLogs` first to fetch historical events in a single HTTP request,
 *     stripping trailing `null` topics returned by Blockscout before decoding via `viem`.
 *  2. Tops up the latest head blocks (`maxIndexedBlock + 1` .. `latestBlock`) via 1,000-block
 *     `getLogsChunked` RPC calls and deduplicates by `(transactionHash, logIndex)`.
 *  3. Automatically falls back to `getLogsChunked` on local forks (`440050`, `31337`) or if
 *     Blockscout is temporarily unavailable.
 */
export async function getEventsWithBlockscoutBackfill<E extends AbiEvent>(
  params: FastEventBackfillParams<E>,
): Promise<DecodedIndexedEvent[]> {
  const {
    client,
    address,
    event,
    fromBlock,
    explorerApiUrl = AEVUM_EXPLORER_API_URL,
    fetchFn = globalThis.fetch,
    headTopUpBlocks = 200n,
  } = params;

  const checksummedAddress = getAddress(address);
  const latestBlock = params.toBlock ?? (await client.getBlockNumber());
  if (latestBlock < fromBlock) {
    return [];
  }

  const chainId = client.chain?.id ?? (await client.getChainId().catch(() => AEVUM_CHAIN_ID));
  const topic0 = toEventSelector(event);
  const deduped = new Map<string, DecodedIndexedEvent>();

  let rpcResumeFromBlock = fromBlock;
  const shouldQueryBlockscout = chainId === AEVUM_CHAIN_ID || Boolean(params.explorerApiUrl);

  if (shouldQueryBlockscout) {
    try {
      const query = new URLSearchParams({
        module: "logs",
        action: "getLogs",
        fromBlock: fromBlock.toString(10),
        toBlock: latestBlock.toString(10),
        address: checksummedAddress,
        topic0,
      });
      const url = `${explorerApiUrl.replace(/\/$/, "")}?${query.toString()}`;
      const res = await fetchWithRetry(
        fetchFn,
        url,
        {
          method: "GET",
          headers: {
            Accept: "application/json",
            "User-Agent": "Qlear-SDK/1.0",
          },
        },
        {
          timeoutMs: params.timeoutMs,
          maxRetries: params.maxRetries,
          retryDelayMs: params.retryDelayMs,
        },
      );

      if (res.ok) {
        const body = (await res.json()) as {
          status?: string;
          message?: string;
          result?: BlockscoutRawLogItem[] | string;
        };

        if (Array.isArray(body.result)) {
          let highestIndexedBlock = fromBlock;
          for (const raw of body.result) {
            // Blockscout pads `topics` to 4 slots with trailing `null` entries; filter them out before decoding.
            const cleanTopics = (raw.topics ?? []).filter(
              (t): t is Hex => typeof t === "string" && t.startsWith("0x"),
            );
            if (cleanTopics.length === 0) continue;

            const decoded = decodeEventLog({
              abi: [event],
              data: (raw.data as Hex) || "0x",
              topics: cleanTopics as [Hex, ...Hex[]],
            });

            const blockNum = parseHexOrDecimalBigInt(raw.blockNumber);
            const logIdx = Number(parseHexOrDecimalBigInt(raw.logIndex));
            const txHash = raw.transactionHash as Hash;
            if (blockNum > highestIndexedBlock) {
              highestIndexedBlock = blockNum;
            }

            const key = `${txHash.toLowerCase()}:${logIdx}`;
            deduped.set(key, {
              address: getAddress(raw.address),
              eventName: decoded.eventName ?? event.name,
              args: (decoded.args ?? {}) as Record<string, unknown>,
              blockNumber: blockNum,
              transactionHash: txHash,
              logIndex: logIdx,
              source: "blockscout",
            });
          }

          // Top up only the recent head window via eth_getLogs chunking to cover explorer indexing lag.
          const safeOverlapStart =
            latestBlock > headTopUpBlocks && latestBlock - headTopUpBlocks > fromBlock
              ? latestBlock - headTopUpBlocks
              : fromBlock;
          rpcResumeFromBlock =
            highestIndexedBlock > safeOverlapStart ? highestIndexedBlock : safeOverlapStart;
        } else if (typeof body.message === "string" && /no records found|no logs found/i.test(body.message)) {
          const safeOverlapStart =
            latestBlock > headTopUpBlocks && latestBlock - headTopUpBlocks > fromBlock
              ? latestBlock - headTopUpBlocks
              : fromBlock;
          rpcResumeFromBlock = safeOverlapStart;
        }
      }
    } catch {
      // Fall back to full chunked eth_getLogs scan from `fromBlock`.
      rpcResumeFromBlock = fromBlock;
    }
  }

  if (rpcResumeFromBlock <= latestBlock) {
    const headLogs = await getLogsChunked(client, {
      address: checksummedAddress,
      event,
      fromBlock: rpcResumeFromBlock,
      toBlock: latestBlock,
    });

    for (const log of headLogs) {
      const entry = log as unknown as {
        address: Address;
        eventName?: string;
        args?: Record<string, unknown>;
        blockNumber: bigint | null;
        transactionHash: Hash | null;
        logIndex: number | null;
      };
      if (!entry.transactionHash || entry.blockNumber === null || entry.logIndex === null) {
        continue;
      }
      const key = `${entry.transactionHash.toLowerCase()}:${entry.logIndex}`;
      if (!deduped.has(key)) {
        deduped.set(key, {
          address: getAddress(entry.address),
          eventName: entry.eventName ?? event.name,
          args: entry.args ?? {},
          blockNumber: entry.blockNumber,
          transactionHash: entry.transactionHash,
          logIndex: entry.logIndex,
          source: "rpc-chunked",
        });
      }
    }
  }

  return [...deduped.values()].sort((a, b) =>
    a.blockNumber !== b.blockNumber
      ? a.blockNumber < b.blockNumber
        ? -1
        : 1
      : a.logIndex - b.logIndex,
  );
}

/**
 * Settlement lifecycle stages across QDay Aevum (Polygon CDK zkEVM -> Abelian Post-Quantum L1):
 *  - `pending`: Transaction not yet mined into an L2 block.
 *  - `sequenced`: Included in an L2 block / batch by the Aevum sequencer (`batch > virtualBatch`,
 *     or running on a local Anvil fork where `zkevm_*` methods are unavailable).
 *  - `virtual`: Batch data committed (`txBatch <= zkevm_virtualBatchNumber`), awaiting verification.
 *  - `abelian_zk_verified`: Batch finalized and verified (`txBatch <= zkevm_verifiedBatchNumber`).
 */
export type AbelianFinalityStage = "pending" | "sequenced" | "virtual" | "abelian_zk_verified";

export interface ZkevmBatchWatermarks {
  virtualBatchNumber: bigint | null;
  verifiedBatchNumber: bigint | null;
  isZkevmRpcSupported: boolean;
}

export interface AbelianFinalityStatus extends ZkevmBatchWatermarks {
  txHash?: Hash;
  blockNumber: bigint | null;
  txBatchNumber: bigint | null;
  stage: AbelianFinalityStage;
  batchesUntilVerified: bigint | null;
  checkedAtIso: string;
}

async function callZkevmHexRpc(
  rpcUrl: string,
  method: string,
  params: unknown[],
  fetchFn: typeof globalThis.fetch,
): Promise<bigint | null> {
  try {
    const res = await fetchFn(rpcUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method,
        params,
      }),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { result?: string | null; error?: unknown };
    if (json.error || typeof json.result !== "string" || !json.result.startsWith("0x")) {
      return null;
    }
    return BigInt(json.result);
  } catch {
    return null;
  }
}

/**
 * Queries `zkevm_virtualBatchNumber` and `zkevm_verifiedBatchNumber` on QDay Aevum RPC.
 */
export async function fetchZkevmBatchWatermarks(options: {
  rpcUrl?: string;
  fetchFn?: typeof globalThis.fetch;
} = {}): Promise<ZkevmBatchWatermarks> {
  const rpcUrl = options.rpcUrl ?? AEVUM_RPC_URL;
  const fetchImpl = options.fetchFn ?? globalThis.fetch;

  const [virtualBatchNumber, verifiedBatchNumber] = await Promise.all([
    callZkevmHexRpc(rpcUrl, "zkevm_virtualBatchNumber", [], fetchImpl),
    callZkevmHexRpc(rpcUrl, "zkevm_verifiedBatchNumber", [], fetchImpl),
  ]);

  return {
    virtualBatchNumber,
    verifiedBatchNumber,
    isZkevmRpcSupported: virtualBatchNumber !== null && verifiedBatchNumber !== null,
  };
}

/**
 * Classifies a given batch number against `(virtualBatchNumber, verifiedBatchNumber)`.
 */
export function classifyBatchFinality(params: {
  blockNumber: bigint | null;
  txBatchNumber: bigint | null;
  virtualBatchNumber: bigint | null;
  verifiedBatchNumber: bigint | null;
}): { stage: AbelianFinalityStage; batchesUntilVerified: bigint | null } {
  const { blockNumber, txBatchNumber, virtualBatchNumber, verifiedBatchNumber } = params;
  if (blockNumber === null) {
    return { stage: "pending", batchesUntilVerified: null };
  }
  if (txBatchNumber === null || virtualBatchNumber === null || verifiedBatchNumber === null) {
    return { stage: "sequenced", batchesUntilVerified: null };
  }
  if (txBatchNumber <= verifiedBatchNumber) {
    return { stage: "abelian_zk_verified", batchesUntilVerified: 0n };
  }
  if (txBatchNumber <= virtualBatchNumber) {
    return {
      stage: "virtual",
      batchesUntilVerified: txBatchNumber - verifiedBatchNumber,
    };
  }
  return {
    stage: "sequenced",
    batchesUntilVerified: txBatchNumber - verifiedBatchNumber,
  };
}

/**
 * Tracks a transaction hash (or explicit L2 block number) on QDay Aevum across
 * `zkevm_batchNumberByBlockNumber`, `zkevm_virtualBatchNumber`, and `zkevm_verifiedBatchNumber`
 * to classify settlement finality as `pending` -> `sequenced` -> `virtual` -> `abelian_zk_verified`.
 */
export async function checkAbelianFinality(params: {
  client: PublicClient;
  txHash?: Hash;
  blockNumber?: bigint;
  rpcUrl?: string;
  fetchFn?: typeof globalThis.fetch;
}): Promise<AbelianFinalityStatus> {
  const fetchImpl = params.fetchFn ?? globalThis.fetch;
  const rpcUrl =
    params.rpcUrl ?? params.client.chain?.rpcUrls.default.http[0] ?? AEVUM_RPC_URL;

  let resolvedBlock: bigint | null = params.blockNumber ?? null;
  if (resolvedBlock === null && params.txHash) {
    const receipt = await params.client
      .getTransactionReceipt({ hash: params.txHash })
      .catch(() => null);
    resolvedBlock = receipt ? receipt.blockNumber : null;
  }

  if (resolvedBlock === null) {
    const watermarks = await fetchZkevmBatchWatermarks({ rpcUrl, fetchFn: fetchImpl });
    return {
      txHash: params.txHash,
      blockNumber: null,
      txBatchNumber: null,
      ...watermarks,
      stage: "pending",
      batchesUntilVerified: null,
      checkedAtIso: new Date().toISOString(),
    };
  }

  const [txBatchNumber, watermarks] = await Promise.all([
    callZkevmHexRpc(rpcUrl, "zkevm_batchNumberByBlockNumber", [toHex(resolvedBlock)], fetchImpl),
    fetchZkevmBatchWatermarks({ rpcUrl, fetchFn: fetchImpl }),
  ]);

  const { stage, batchesUntilVerified } = classifyBatchFinality({
    blockNumber: resolvedBlock,
    txBatchNumber,
    virtualBatchNumber: watermarks.virtualBatchNumber,
    verifiedBatchNumber: watermarks.verifiedBatchNumber,
  });

  return {
    txHash: params.txHash,
    blockNumber: resolvedBlock,
    txBatchNumber,
    ...watermarks,
    stage,
    batchesUntilVerified,
    checkedAtIso: new Date().toISOString(),
  };
}
