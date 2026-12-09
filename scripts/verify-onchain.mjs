#!/usr/bin/env node
/**
 * Keyless read-only verifier for all 7 Qlear contracts on QDay Aevum Testnet (Chain 44005).
 * Reads live RPC state from https://rpc-test.qday.info with zero private keys or wallet setup.
 */

import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");

async function loadViem() {
  try {
    return await import("viem");
  } catch {
    const sdkRequire = createRequire(path.join(ROOT_DIR, "packages", "qlear-sdk", "package.json"));
    const resolved = sdkRequire.resolve("viem");
    return await import(pathToFileURL(resolved).href);
  }
}

const { createPublicClient, defineChain, formatUnits, http, parseAbi } = await loadViem();

const RPC_URL = process.env.AEVUM_RPC_URL || process.env.AEVUM_RPC || "https://rpc-test.qday.info";
const EXPECTED_CHAIN_ID = 44005;
const NOTE_STATUS_NAMES = ["None", "Funded", "Settled", "ChargebackRefunded"];

const addressesPath = path.join(ROOT_DIR, "deployments", "addresses.json");
const addressesJson = JSON.parse(fs.readFileSync(addressesPath, "utf8"));
const chainConfig = addressesJson["44005"];
if (!chainConfig || !chainConfig.contracts) {
  throw new Error("Missing 44005 contract configuration in deployments/addresses.json");
}

const c = chainConfig.contracts;

const aevumChain = defineChain({
  id: EXPECTED_CHAIN_ID,
  name: chainConfig.name,
  nativeCurrency: { name: "tQDAY", symbol: "tQDAY", decimals: 18 },
  rpcUrls: { default: { http: [RPC_URL] } },
});

const client = createPublicClient({
  chain: aevumChain,
  transport: http(RPC_URL, { retryCount: 4, retryDelay: 500, timeout: 15_000 }),
});

async function jsonRpc(method, params = []) {
  const res = await fetch(RPC_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "User-Agent": "Qlear-Keyless-Verifier/1.0",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} calling ${method} on ${RPC_URL}`);
  }
  const payload = await res.json();
  if (payload.error) {
    throw new Error(`RPC error on ${method}: ${JSON.stringify(payload.error)}`);
  }
  return payload.result;
}

const erc20Abi = parseAbi([
  "function decimals() view returns (uint8)",
  "function balanceOf(address account) view returns (uint256)",
]);

const slaNoteAbi = parseAbi([
  "function totalNotes() view returns (uint256)",
  "function totalFunded() view returns (uint256)",
  "function totalSettled() view returns (uint256)",
  "function totalRefunded() view returns (uint256)",
  "function totalLocked() view returns (uint256)",
  "function clearingFeeBps() view returns (uint16)",
  "function getNote(uint256 noteId) view returns ((uint256 noteId, bytes32 orderId, address buyer, address refundRecipient, address initialVendor, uint256 vendorAgentId, string payeeHandle, address vault, address validator, uint256 amount, uint8 minValidationScore, uint8 finalScore, uint64 createdAt, uint64 deadline, uint64 resolvedAt, bytes32 schemaHash, bytes32 requestHash, bytes32 deliveryHash, uint8 status, bool factored, address factoredTo, uint256 factorPurchasePrice))",
]);

const treasuryAbi = parseAbi([
  "function owner() view returns (address)",
  "function brakeKey() view returns (address)",
  "function frozen() view returns (bool)",
  "function pqcPublicKeyHash() view returns (bytes32)",
  "function pqcNonce() view returns (uint256)",
  "function pqcVerifier() view returns (address)",
  "function treasuryDailyCeiling() view returns (uint256)",
  "function totalDeposited() view returns (uint256)",
  "function totalOrderFunded() view returns (uint256)",
  "function totalChargebacksReceived() view returns (uint256)",
]);

const adapterAbi = parseAbi([
  "function rawVerifier() view returns (address)",
  "function ML_DSA_65_PUBLIC_KEY_BYTES() view returns (uint256)",
  "function ML_DSA_65_SIGNATURE_BYTES() view returns (uint256)",
  "function verify(bytes publicKey, bytes message, bytes signature) view returns (bool)",
]);

function assert(condition, message) {
  if (!condition) {
    throw new Error(`Verification failed: ${message}`);
  }
}

console.log(`Qlear Keyless On-Chain Verification (${RPC_URL})`);
console.log("=".repeat(72));

const [chainId, blockNumber, virtualBatchHex, verifiedBatchHex] = await Promise.all([
  client.getChainId(),
  client.getBlockNumber(),
  jsonRpc("zkevm_virtualBatchNumber"),
  jsonRpc("zkevm_verifiedBatchNumber"),
]);

assert(chainId === EXPECTED_CHAIN_ID, `expected chainId ${EXPECTED_CHAIN_ID}, got ${chainId}`);
const virtualBatch = BigInt(virtualBatchHex);
const verifiedBatch = BigInt(verifiedBatchHex);
assert(verifiedBatch > 0n, "zkevm_verifiedBatchNumber must be > 0");

console.log(`Chain ID                  : ${chainId}`);
console.log(`Latest L2 Block           : ${blockNumber}`);
console.log(`zkevm_virtualBatchNumber  : ${virtualBatch}`);
console.log(`zkevm_verifiedBatchNumber : ${verifiedBatch} (Abelian L1 ZK-verified)`);
console.log("");

console.log("[1/4] Deployed Qlear Contracts (7/7 Bytecode Verification)");
const qlearContracts = [
  ["EthActMLDSA65Adapter", c.EthActMLDSA65Adapter],
  ["QlearERC6551Registry", c.QlearERC6551Registry],
  ["QlearNoteAccountImpl", c.QlearNoteAccountImpl],
  ["QlearERC8004Registry", c.QlearERC8004Registry],
  ["QlearSLANote", c.QlearSLANote],
  ["QlearHybridTreasury", c.QlearHybridTreasury],
  ["QlearTreasuryFactory", c.QlearTreasuryFactory],
];

for (const [name, address] of qlearContracts) {
  const code = await client.getCode({ address });
  const byteLen = code && code !== "0x" ? (code.length - 2) / 2 : 0;
  assert(byteLen > 0, `${name} (${address}) has empty bytecode`);
  console.log(`  ${name.padEnd(22)} ${address}  (${byteLen} bytes)`);
}
console.log("");

console.log("[2/4] QlearSLANote & Notes #1..#4 ERC-6551 Vault Balances");
const [tusd8Decimals, totalNotes, totalFunded, totalSettled, totalRefunded, totalLocked, feeBps] =
  await Promise.all([
    client.readContract({ address: c.tUSD8, abi: erc20Abi, functionName: "decimals" }),
    client.readContract({ address: c.QlearSLANote, abi: slaNoteAbi, functionName: "totalNotes" }),
    client.readContract({ address: c.QlearSLANote, abi: slaNoteAbi, functionName: "totalFunded" }),
    client.readContract({ address: c.QlearSLANote, abi: slaNoteAbi, functionName: "totalSettled" }),
    client.readContract({ address: c.QlearSLANote, abi: slaNoteAbi, functionName: "totalRefunded" }),
    client.readContract({ address: c.QlearSLANote, abi: slaNoteAbi, functionName: "totalLocked" }),
    client.readContract({ address: c.QlearSLANote, abi: slaNoteAbi, functionName: "clearingFeeBps" }),
  ]);

assert(Number(tusd8Decimals) === 6, `expected tUSD8 decimals == 6, got ${tusd8Decimals}`);
assert(totalNotes >= 4n, `expected totalNotes >= 4, got ${totalNotes}`);
assert(
  totalFunded === totalSettled + totalRefunded + totalLocked,
  `conservation mismatch: ${totalFunded} != ${totalSettled} + ${totalRefunded} + ${totalLocked}`,
);

console.log(`  totalNotes     : ${totalNotes}`);
console.log(`  clearingFeeBps : ${feeBps} bps`);
console.log(
  `  accounting     : funded=${formatUnits(totalFunded, 6)} == settled=${formatUnits(totalSettled, 6)} + refunded=${formatUnits(totalRefunded, 6)} + locked=${formatUnits(totalLocked, 6)} tUSD8`,
);

for (const id of [1n, 2n, 3n, 4n]) {
  const note = await client.readContract({
    address: c.QlearSLANote,
    abi: slaNoteAbi,
    functionName: "getNote",
    args: [id],
  });
  const vaultBal = await client.readContract({
    address: c.tUSD8,
    abi: erc20Abi,
    functionName: "balanceOf",
    args: [note.vault],
  });
  const statusName = NOTE_STATUS_NAMES[Number(note.status)] ?? `Unknown(${note.status})`;
  if (id === 4n) {
    assert(statusName === "Funded", `expected Note #4 Funded, got ${statusName}`);
    assert(vaultBal === note.amount, `expected Note #4 vault balance ${note.amount}, got ${vaultBal}`);
  } else {
    assert(vaultBal === 0n, `expected resolved Note #${id} vault balance 0, got ${vaultBal}`);
  }
  console.log(
    `  Note #${id}        : status=${statusName.padEnd(18)} amount=${formatUnits(note.amount, 6)} tUSD8  score=${note.finalScore}/100  factored=${note.factored}  vault=${note.vault}  vaultBalance=${formatUnits(vaultBal, 6)} tUSD8`,
  );
}
console.log("");

console.log("[3/4] QlearHybridTreasury State");
const [
  treasuryBal,
  owner,
  brakeKey,
  frozen,
  pqcPublicKeyHash,
  pqcNonce,
  pqcVerifier,
  treasuryDailyCeiling,
  totalDeposited,
  totalOrderFunded,
  totalChargebacksReceived,
] = await Promise.all([
  client.readContract({
    address: c.tUSD8,
    abi: erc20Abi,
    functionName: "balanceOf",
    args: [c.QlearHybridTreasury],
  }),
  client.readContract({ address: c.QlearHybridTreasury, abi: treasuryAbi, functionName: "owner" }),
  client.readContract({ address: c.QlearHybridTreasury, abi: treasuryAbi, functionName: "brakeKey" }),
  client.readContract({ address: c.QlearHybridTreasury, abi: treasuryAbi, functionName: "frozen" }),
  client.readContract({ address: c.QlearHybridTreasury, abi: treasuryAbi, functionName: "pqcPublicKeyHash" }),
  client.readContract({ address: c.QlearHybridTreasury, abi: treasuryAbi, functionName: "pqcNonce" }),
  client.readContract({ address: c.QlearHybridTreasury, abi: treasuryAbi, functionName: "pqcVerifier" }),
  client.readContract({ address: c.QlearHybridTreasury, abi: treasuryAbi, functionName: "treasuryDailyCeiling" }),
  client.readContract({ address: c.QlearHybridTreasury, abi: treasuryAbi, functionName: "totalDeposited" }),
  client.readContract({ address: c.QlearHybridTreasury, abi: treasuryAbi, functionName: "totalOrderFunded" }),
  client.readContract({
    address: c.QlearHybridTreasury,
    abi: treasuryAbi,
    functionName: "totalChargebacksReceived",
  }),
]);

assert(
  pqcVerifier.toLowerCase() === c.EthActMLDSA65Adapter.toLowerCase(),
  `unexpected pqcVerifier ${pqcVerifier}`,
);
assert(pqcPublicKeyHash !== "0x" + "00".repeat(32), "pqcPublicKeyHash must be non-zero");

console.log(`  tUSD8 Balance            : ${formatUnits(treasuryBal, 6)} tUSD8`);
console.log(`  owner                    : ${owner}`);
console.log(`  brakeKey                 : ${brakeKey}`);
console.log(`  frozen                   : ${frozen}`);
console.log(`  pqcPublicKeyHash         : ${pqcPublicKeyHash}`);
console.log(`  pqcNonce                 : ${pqcNonce}`);
console.log(`  pqcVerifier              : ${pqcVerifier}`);
console.log(`  treasuryDailyCeiling     : ${formatUnits(treasuryDailyCeiling, 6)} tUSD8`);
console.log(
  `  cumulative flow          : deposited=${formatUnits(totalDeposited, 6)}  funded=${formatUnits(totalOrderFunded, 6)}  chargebacks=${formatUnits(totalChargebacksReceived, 6)} tUSD8`,
);
console.log("");

console.log("[4/4] EthActMLDSA65Adapter & Live FIPS 204 Verifier");
const [rawVerifier, pkBytes, sigBytes, emptyRejected, rawVerifierCode] = await Promise.all([
  client.readContract({ address: c.EthActMLDSA65Adapter, abi: adapterAbi, functionName: "rawVerifier" }),
  client.readContract({
    address: c.EthActMLDSA65Adapter,
    abi: adapterAbi,
    functionName: "ML_DSA_65_PUBLIC_KEY_BYTES",
  }),
  client.readContract({
    address: c.EthActMLDSA65Adapter,
    abi: adapterAbi,
    functionName: "ML_DSA_65_SIGNATURE_BYTES",
  }),
  client.readContract({
    address: c.EthActMLDSA65Adapter,
    abi: adapterAbi,
    functionName: "verify",
    args: ["0x", "0x1234", "0x"],
  }),
  client.getCode({ address: c.ethActMLDSA65Verifier }),
]);

assert(
  rawVerifier.toLowerCase() === c.ethActMLDSA65Verifier.toLowerCase(),
  `expected rawVerifier ${c.ethActMLDSA65Verifier}, got ${rawVerifier}`,
);
assert(pkBytes === 1952n && sigBytes === 3309n, "unexpected ML-DSA-65 byte constants");
assert(emptyRejected === false, "adapter must reject empty proof");
const rawBytes = rawVerifierCode && rawVerifierCode !== "0x" ? (rawVerifierCode.length - 2) / 2 : 0;
assert(rawBytes > 0, "eth-act/ml-dsa-fv verifier bytecode missing");

console.log(`  rawVerifier              : ${rawVerifier} (${rawBytes} bytes)`);
console.log(`  ML-DSA-65 dimensions     : ${pkBytes}B pubkey / ${sigBytes}B signature`);
console.log(`  empty-proof check        : rejected (valid=${emptyRejected})`);
console.log("");
console.log("PASS: All 7 Qlear contracts, Notes #1..#4 vaults, treasury PQC state, and Abelian batch verified.");
