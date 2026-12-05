import {
  AEVUM_CHAIN_ID,
  checkAbelianFinality,
  createQlearPublicClient,
  erc20Abi,
  getEventsWithBlockscoutBackfill,
  TUSD8_ADDRESS,
} from "@qlear/sdk";
import type { Hash } from "viem";

async function main() {
  const rpcUrl = process.env.QLEAR_RPC_URL ?? "https://rpc-test.qday.info";
  const client = createQlearPublicClient(AEVUM_CHAIN_ID, { rpcUrl });

  const latestBlock = await client.getBlockNumber();
  const txHash = (process.argv[2] ?? process.env.TX_HASH) as Hash | undefined;

  console.log("=== Qlear Abelian L1 Finality & Fast Blockscout Event Backfill ===");
  console.log(`Aevum Chain ID : ${AEVUM_CHAIN_ID}`);
  console.log(`Latest L2 Block: ${latestBlock}`);

  if (txHash) {
    const txStatus = await checkAbelianFinality({ client, txHash, rpcUrl });
    console.log(`Tx ${txHash}:`);
    console.log(`  Block       : ${txStatus.blockNumber}`);
    console.log(`  Tx Batch    : ${txStatus.txBatchNumber}`);
    console.log(`  Virtual     : ${txStatus.virtualBatchNumber}`);
    console.log(`  Verified    : ${txStatus.verifiedBatchNumber}`);
    console.log(`  Stage       : ${txStatus.stage}`);
  } else {
    const headStatus = await checkAbelianFinality({
      client,
      blockNumber: latestBlock,
      rpcUrl,
    });
    const historicalBlock = latestBlock > 50_000n ? latestBlock - 50_000n : 1n;
    const historicalStatus = await checkAbelianFinality({
      client,
      blockNumber: historicalBlock,
      rpcUrl,
    });

    console.log(`Virtual Batch Watermark  : ${headStatus.virtualBatchNumber}`);
    console.log(`Verified Batch Watermark : ${headStatus.verifiedBatchNumber}`);
    console.log(
      `Head Block #${latestBlock} (Batch ${headStatus.txBatchNumber})       -> ${headStatus.stage}`,
    );
    console.log(
      `Historical Block #${historicalBlock} (Batch ${historicalStatus.txBatchNumber}) -> ${historicalStatus.stage}`,
    );
  }

  const transferEvent = erc20Abi.find((item) => item.type === "event" && item.name === "Transfer")!;
  const scanStart = latestBlock > 1500n ? latestBlock - 1500n : 0n;
  const recentTransfers = await getEventsWithBlockscoutBackfill({
    client,
    address: TUSD8_ADDRESS,
    event: transferEvent,
    fromBlock: scanStart,
    toBlock: latestBlock,
  });

  console.log(
    `Indexed ${recentTransfers.length} tUSD8 Transfer events across blocks ${scanStart}..${latestBlock}.`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
