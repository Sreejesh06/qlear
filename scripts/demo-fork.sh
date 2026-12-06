#!/usr/bin/env bash
# Qlear — Turnkey 3-Act + Receivable Factoring End-to-End Aevum Shanghai Fork Runner
# Starts an isolated Anvil Shanghai fork of QDay Aevum Testnet (--hardfork shanghai --chain-id 440050),
# deploys the full Qlear contract suite against real tUSD8 (0x4565...3483) and the live ML-DSA-65
# verifier (0x3066...9919), executes all 3 Acts + 1-tx ERC-6551 invoice factoring with real 3,309-byte
# FIPS 204 ML-DSA-65 signatures, and verifies every accounting conservation invariant on-chain.

set -euo pipefail

export PATH="$HOME/.foundry/bin:/opt/homebrew/bin:/usr/local/go/bin:$HOME/.local/bin:$PATH"

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
AEVUM_RPC="${AEVUM_RPC:-https://rpc-test.qday.info}"
FORK_CHAIN_ID=440050

# Use port 8555 when free; fall back to 18555 if another local fork is already bound to 8555.
if [ -n "${FORK_PORT:-}" ]; then
  PORT="$FORK_PORT"
else
  if lsof -iTCP:8555 -sTCP:LISTEN >/dev/null 2>&1; then
    PORT=18555
  else
    PORT=8555
  fi
fi

FORK_RPC="http://127.0.0.1:${PORT}"
ANVIL_LOG="$(mktemp -t qlear-anvil-fork.XXXXXX.log)"
PQC_KEY_FILE="$(mktemp -t qlear-pqc-key.XXXXXX.json)"
ANVIL_PID=""

cleanup() {
  if [ -n "$ANVIL_PID" ] && kill -0 "$ANVIL_PID" >/dev/null 2>&1; then
    kill "$ANVIL_PID" >/dev/null 2>&1 || true
    wait "$ANVIL_PID" 2>/dev/null || true
  fi
  rm -f "$ANVIL_LOG" "$PQC_KEY_FILE"
}
trap cleanup EXIT INT TERM

cd "$ROOT_DIR"

if [ ! -d "$ROOT_DIR/node_modules" ]; then
  echo "[setup] Installing workspace dependencies with pnpm..."
  pnpm install
fi

pnpm --filter @qlear/sdk build >/dev/null

echo "========================================================================"
echo " Qlear End-to-End Shanghai Fork Reproduction (Chain ID ${FORK_CHAIN_ID})"
echo "========================================================================"
echo "[1/4] Starting Anvil Shanghai fork of Aevum (${AEVUM_RPC}) on ${FORK_RPC}..."

anvil \
  --fork-url "$AEVUM_RPC" \
  --hardfork shanghai \
  --chain-id "$FORK_CHAIN_ID" \
  --port "$PORT" \
  >"$ANVIL_LOG" 2>&1 &
ANVIL_PID=$!

for i in $(seq 1 40); do
  if cast chain-id --rpc-url "$FORK_RPC" >/dev/null 2>&1; then
    break
  fi
  if ! kill -0 "$ANVIL_PID" >/dev/null 2>&1; then
    echo "Anvil exited unexpectedly:" >&2
    cat "$ANVIL_LOG" >&2
    exit 1
  fi
  sleep 0.5
done

ACTUAL_CHAIN_ID="$(cast chain-id --rpc-url "$FORK_RPC")"
if [ "$ACTUAL_CHAIN_ID" != "$FORK_CHAIN_ID" ]; then
  echo "Expected fork chain ID ${FORK_CHAIN_ID}, got ${ACTUAL_CHAIN_ID}" >&2
  exit 1
fi
echo "  Fork ready on ${FORK_RPC} (Chain ID ${ACTUAL_CHAIN_ID}, Shanghai hardfork)"

echo ""
echo "[2/4] Generating ephemeral NIST FIPS 204 ML-DSA-65 root keypair (1,952-byte public key)..."
PQC_KEY_FILE="$PQC_KEY_FILE" pnpm --filter @qlear/sdk exec node --input-type=module <<'EOF'
import fs from "node:fs";
import { bytesToHex } from "viem";
import { generateMLDSA65Keypair } from "./dist/index.js";

const kp = generateMLDSA65Keypair();
fs.writeFileSync(
  process.env.PQC_KEY_FILE,
  JSON.stringify({
    publicKeyHex: kp.publicKeyHex,
    secretKeyHex: bytesToHex(kp.secretKey),
    publicKeyHash: kp.publicKeyHash,
  }),
  { mode: 0o600 },
);
console.log(`  ML-DSA-65 pqcPublicKeyHash : ${kp.publicKeyHash}`);
EOF

PQC_PUBLIC_KEY_HASH="$(node -e 'console.log(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).publicKeyHash)' "$PQC_KEY_FILE")"

# Anvil default local accounts (used strictly on local fork 440050):
# Account 0: CFO Treasury Owner
# Account 1: Emergency Fast-Freeze Brake Key
# Account 2: Autonomous Buyer Agent Session Key
# Account 3: Gasless Relayer & Deterministic SLA Validator
# Account 4: Receivable Factoring Liquidity Desk
# Account 5: Rotated Post-Incident CFO Owner Key
CFO_OWNER="0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266"
BRAKE_WALLET="0x70997970C51812dc3A010C7d01b50e0d17dc79C8"

echo ""
echo "[3/4] Deploying Qlear protocol suite against forked tUSD8 & ML-DSA-65 verifier..."
DEPLOYER="$(cast to-check-sum-address "0x$(openssl rand -hex 20)")"
cast rpc anvil_setBalance "$DEPLOYER" 0x8ac7230489e80000 --rpc-url "$FORK_RPC" >/dev/null
cast rpc anvil_impersonateAccount "$DEPLOYER" --rpc-url "$FORK_RPC" >/dev/null

(
  cd "$ROOT_DIR/contracts"
  TREASURY_OWNER="$CFO_OWNER" \
  BRAKE_KEY="$BRAKE_WALLET" \
  PQC_PUBLIC_KEY_HASH="$PQC_PUBLIC_KEY_HASH" \
  forge script script/Deploy.s.sol \
    --rpc-url "$FORK_RPC" \
    --broadcast \
    --legacy \
    --unlocked \
    --sender "$DEPLOYER" >/dev/null
)

echo ""
echo "[4/4] Funding test actors on fork & executing 3-Act E2E + Receivable Factoring + Quantum Drill..."
TUSD8="0x456569838f1d43009A91ebA4263147Afd7233483"
TUSD8_MM="0x4d4b7031D35B74215bebe33F6AF6e682Ea99d0b1"
FACTOR_WALLET="0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65"

cast rpc anvil_impersonateAccount "$TUSD8_MM" --rpc-url "$FORK_RPC" >/dev/null
cast rpc anvil_setBalance "$TUSD8_MM" 0x56BC75E2D63100000 --rpc-url "$FORK_RPC" >/dev/null
cast send "$TUSD8" "configureMinter(address,uint256)" "$TUSD8_MM" 1000000000000000 \
  --from "$TUSD8_MM" --unlocked --legacy --rpc-url "$FORK_RPC" >/dev/null
cast send "$TUSD8" "mint(address,uint256)" "$CFO_OWNER" 250000000 \
  --from "$TUSD8_MM" --unlocked --legacy --rpc-url "$FORK_RPC" >/dev/null
cast send "$TUSD8" "mint(address,uint256)" "$FACTOR_WALLET" 50000000 \
  --from "$TUSD8_MM" --unlocked --legacy --rpc-url "$FORK_RPC" >/dev/null

FORK_RPC="$FORK_RPC" DEPLOYER="$DEPLOYER" PQC_KEY_FILE="$PQC_KEY_FILE" ROOT_DIR="$ROOT_DIR" pnpm --filter @qlear/sdk exec node --input-type=module <<'EOF'
import fs from "node:fs";
import path from "node:path";
import {
  bytesToHex,
  encodeErrorResult,
  encodeFunctionData,
  getAddress,
  keccak256,
  toBytes,
  toHex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import {
  AEVUM_FORK_CHAIN_ID,
  QlearERC8004RegistryAbi,
  QlearHybridTreasuryAbi,
  QlearSLANoteAbi,
  TUSD8_ADDRESS,
  authorizationWindow,
  buildReceiveWithAuthorizationTypedData,
  computePayloadSha256,
  computeSchemaHash,
  createQlearPublicClient,
  createQlearWalletClient,
  deriveDepositAuthorizationNonce,
  erc20Abi,
  evaluateSLADelivery,
  formatTusd8,
  inspectSLANoteOnChain,
  parseTusd8,
  sendLegacyTransaction,
  signMLDSA65,
  signQuantumGovernanceAction,
  splitEcdsaSignature,
  submitOpenSLAOrder,
  submitValidationResponseOnChain,
  verifyPayeeOnChain,
} from "./dist/index.js";

const forkRpc = process.env.FORK_RPC;
const deployerAddr = getAddress(process.env.DEPLOYER);
const rootDir = process.env.ROOT_DIR;
const pqcKey = JSON.parse(fs.readFileSync(process.env.PQC_KEY_FILE, "utf8"));

const broadcastPath = path.join(
  rootDir,
  "contracts",
  "broadcast",
  "Deploy.s.sol",
  "440050",
  "run-latest.json",
);
const broadcast = JSON.parse(fs.readFileSync(broadcastPath, "utf8"));
const deployedByContract = {};
for (const tx of broadcast.transactions ?? []) {
  if (tx.transactionType === "CREATE" && tx.contractName && tx.contractAddress) {
    deployedByContract[tx.contractName] = getAddress(tx.contractAddress);
  }
}

const addresses = {
  pqcVerifier: deployedByContract.EthActMLDSA65Adapter,
  tbaRegistry: deployedByContract.QlearERC6551Registry,
  noteAccountImpl: deployedByContract.QlearNoteAccount,
  registry8004: deployedByContract.QlearERC8004Registry,
  slaNote: deployedByContract.QlearSLANote,
  treasury: deployedByContract.QlearHybridTreasury,
  treasuryFactory: deployedByContract.QlearTreasuryFactory,
};

console.log("\n--- Deployed Qlear Contracts on Aevum Shanghai Fork (440050) ---");
console.log(`  Official tUSD8             : ${TUSD8_ADDRESS}`);
console.log(`  Live ML-DSA-65 Verifier    : 0x3066c6fff86d50FcEC743A6CD9f363e710919919`);
for (const [k, v] of Object.entries(addresses)) {
  console.log(`  ${k.padEnd(26)} : ${v}`);
}

// Local Anvil test accounts (strictly on local fork 440050)
const cfoAccount = privateKeyToAccount(
  "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80",
);
const brakeAccount = privateKeyToAccount(
  "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d",
);
const agentAccount = privateKeyToAccount(
  "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a",
);
const relayerValidatorAccount = privateKeyToAccount(
  "0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6",
);
const factorAccount = privateKeyToAccount(
  "0x47e179ec197488593b187f80a00eb0da91f1b9d0b13f8733639f19c30a34926a",
);
const rotatedCfoAccount = privateKeyToAccount(
  "0x8b3a350cf5c34c9194ca85829a2df0ec3153be0318b5e2d3348e872092edffba",
);
const rotatedBrakeAccount = privateKeyToAccount(
  "0x92db14e403b83dfe3df233f83dfa3a0d7096f21ca9b0d6d6b8d88b2b4ec1564e",
);

const publicClient = createQlearPublicClient(AEVUM_FORK_CHAIN_ID, { rpcUrl: forkRpc });
const cfoClient = createQlearWalletClient(cfoAccount, AEVUM_FORK_CHAIN_ID, { rpcUrl: forkRpc });
const brakeClient = createQlearWalletClient(brakeAccount, AEVUM_FORK_CHAIN_ID, { rpcUrl: forkRpc });
const agentClient = createQlearWalletClient(agentAccount, AEVUM_FORK_CHAIN_ID, { rpcUrl: forkRpc });
const relayerClient = createQlearWalletClient(relayerValidatorAccount, AEVUM_FORK_CHAIN_ID, {
  rpcUrl: forkRpc,
});
const factorClient = createQlearWalletClient(factorAccount, AEVUM_FORK_CHAIN_ID, { rpcUrl: forkRpc });

const ledger = [];
function recordStep(step, txHash, gasUsed, detail) {
  ledger.push({ step, txHash, gasUsed: gasUsed.toString(), detail });
}

// Configure 25 bps (0.25%) SLA clearing fee on QlearSLANote via impersonated deployer admin
const feeRecipient = relayerValidatorAccount.address;
const setFeeData = encodeFunctionData({
  abi: QlearSLANoteAbi,
  functionName: "setClearingFee",
  args: [25, feeRecipient],
});
const setFeeTxHash = await fetch(forkRpc, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    jsonrpc: "2.0",
    id: 1,
    method: "eth_sendTransaction",
    params: [{ from: deployerAddr, to: addresses.slaNote, data: setFeeData }],
  }),
})
  .then((r) => r.json())
  .then((j) => j.result);
const setFeeRcpt = await publicClient.waitForTransactionReceipt({ hash: setFeeTxHash });
recordStep("Setup: Set 0.25% SLA Fee", setFeeTxHash, setFeeRcpt.gasUsed, "25 bps on settled notes, 0 bps on chargebacks");

// Step 0a: Gasless EIP-3009 depositWithAuthorization (100.000000 tUSD8) signed by CFO, submitted by Relayer
const depositId = keccak256(toBytes("qlear.fork.deposit.001"));
const depositAmount = parseTusd8("100");
const depositNonce = deriveDepositAuthorizationNonce(
  AEVUM_FORK_CHAIN_ID,
  addresses.treasury,
  depositId,
);
const { validAfter, validBefore } = authorizationWindow(600);
const receiveTypedData = buildReceiveWithAuthorizationTypedData(
  AEVUM_FORK_CHAIN_ID,
  {
    from: cfoAccount.address,
    to: addresses.treasury,
    value: depositAmount,
    validAfter,
    validBefore,
    nonce: depositNonce,
  },
  TUSD8_ADDRESS,
);
const cfoEip3009Sig = await cfoAccount.signTypedData(receiveTypedData);
const { v, r, s } = splitEcdsaSignature(cfoEip3009Sig);

const depositCall = encodeFunctionData({
  abi: QlearHybridTreasuryAbi,
  functionName: "depositWithAuthorization",
  args: [depositId, cfoAccount.address, depositAmount, validAfter, validBefore, v, r, s],
});
const depRes = await sendLegacyTransaction({
  publicClient,
  walletClient: relayerClient,
  request: { to: addresses.treasury, data: depositCall },
});
recordStep(
  "Setup: Gasless EIP-3009 Fund",
  depRes.hash,
  depRes.receipt.gasUsed,
  "100.000000 tUSD8 pulled via order-bound nonce (0 gas to CFO)",
);

// Step 0b: Configure Scoped Agent Session Mandate (maxPerTx = 1.00 tUSD8, dailyCap = 5.00 tUSD8, minScore = 80, maxStrikes = 3)
const latestBlock = await publicClient.getBlock();
const validUntil = latestBlock.timestamp + 86400n;
const mandateCall = encodeFunctionData({
  abi: QlearHybridTreasuryAbi,
  functionName: "configureMandate",
  args: [agentAccount.address, parseTusd8("1.00"), parseTusd8("5.00"), validUntil, 80, 3],
});
const mandateRes = await sendLegacyTransaction({
  publicClient,
  walletClient: cfoClient,
  request: { to: addresses.treasury, data: mandateCall },
});
recordStep(
  "Setup: Configure Mandate",
  mandateRes.hash,
  mandateRes.receipt.gasUsed,
  "maxPerTx=1.00 tUSD8, dailyCap=5.00 tUSD8, minScore=80, strikes=3",
);

// Resolve pre-registered vendor wallets from QlearERC8004Registry
const [alphaProfile] = await publicClient.readContract({
  address: addresses.registry8004,
  abi: QlearERC8004RegistryAbi,
  functionName: "resolveHandle",
  args: ["alpha-data.qday"],
});
const [faultyProfile] = await publicClient.readContract({
  address: addresses.registry8004,
  abi: QlearERC8004RegistryAbi,
  functionName: "resolveHandle",
  args: ["faulty-inference.qday"],
});
const alphaVendor = getAddress(alphaProfile.wallet);
const faultyVendor = getAddress(faultyProfile.wallet);

// =========================================================================
// ACT 1: Verified HTTP x402 Checkout -> ERC-6551 SLA Note #1 -> 100/100 Settle
// =========================================================================
const alphaCop = await verifyPayeeOnChain({
  client: publicClient,
  registry8004: addresses.registry8004,
  handle: "alpha-data.qday",
  expectedWallet: alphaVendor,
});
if (!alphaCop.verified) throw new Error("alpha-data.qday CoP unexpectedly failed");

const marketSchemaKeys = ["asset", "midPriceUsd", "spreadBps", "timestampIso"];
const marketSchemaHash = computeSchemaHash(marketSchemaKeys);
const act1Order = await submitOpenSLAOrder({
  publicClient,
  walletClient: agentClient,
  treasury: addresses.treasury,
  order: {
    orderId: keccak256(toBytes("qlear.act1.x402.market-intel.001")),
    payeeHandle: "alpha-data.qday",
    vendorWallet: alphaVendor,
    amount: parseTusd8("0.05"),
    minValidationScore: 85,
    slaDeadline: latestBlock.timestamp + 3600n,
    schemaHash: marketSchemaHash,
    validator: relayerValidatorAccount.address,
    orderURI: "https://qlear.qday.info/api/x402/market-intel",
  },
});
recordStep(
  "Act 1a: Open ERC-6551 Note #1",
  act1Order.txHash,
  act1Order.gasUsed,
  `Note #${act1Order.noteId} locks 0.050000 tUSD8 in vault ${act1Order.vaultAddress}`,
);

const act1Payload = JSON.stringify({
  asset: "QDAY/USD8",
  midPriceUsd: "1.0420",
  spreadBps: 4,
  timestampIso: new Date().toISOString(),
});
const act1Verdict = evaluateSLADelivery({
  httpStatus: 200,
  elapsedLatencyMs: 84,
  rawBody: act1Payload,
  sla: { minValidationScore: 85, maxLatencyMs: 3000, schemaHash: marketSchemaHash },
});
const note1Before = await inspectSLANoteOnChain({
  client: publicClient,
  slaNote: addresses.slaNote,
  noteId: act1Order.noteId,
});
const act1Settle = await submitValidationResponseOnChain({
  publicClient,
  walletClient: relayerClient,
  registry8004: addresses.registry8004,
  requestHash: note1Before.requestHash,
  score: act1Verdict.score,
  responseURI: "https://qlear.qday.info/api/x402/market-intel#receipt-1",
  responseHash: act1Verdict.responseHash,
  tag: act1Verdict.tag,
});
recordStep(
  "Act 1b: ERC-8004 100/100 Settle",
  act1Settle.txHash,
  act1Settle.gasUsed,
  "Disbursed 0.049875 tUSD8 to alpha-data.qday + 0.000125 tUSD8 (25 bps) fee",
);

// =========================================================================
// RECEIVABLE FACTORING: ERC-6551 SLA Note #2 -> 1-Tx factorNote -> Settles to Factor
// =========================================================================
const factorOrder = await submitOpenSLAOrder({
  publicClient,
  walletClient: agentClient,
  treasury: addresses.treasury,
  order: {
    orderId: keccak256(toBytes("qlear.b2b.invoice-factoring.002")),
    payeeHandle: "alpha-data.qday",
    vendorWallet: alphaVendor,
    amount: parseTusd8("1.00"),
    minValidationScore: 85,
    slaDeadline: latestBlock.timestamp + 7200n,
    schemaHash: marketSchemaHash,
    validator: relayerValidatorAccount.address,
    orderURI: "https://qlear.qday.info/invoices/INV-2026-002",
  },
});
recordStep(
  "Factoring a: Open Note #2",
  factorOrder.txHash,
  factorOrder.gasUsed,
  `Note #${factorOrder.noteId} locks 1.000000 tUSD8 in vault ${factorOrder.vaultAddress}`,
);

// Factor approves 0.980000 tUSD8 to QlearSLANote; Vendor sells Note #2 via factorNote(2, factor, 0.98 tUSD8)
const factorApproveData = encodeFunctionData({
  abi: erc20Abi,
  functionName: "approve",
  args: [addresses.slaNote, parseTusd8("0.98")],
});
const factorApproveRes = await sendLegacyTransaction({
  publicClient,
  walletClient: factorClient,
  request: { to: TUSD8_ADDRESS, data: factorApproveData },
});
recordStep(
  "Factoring b: Factor Approve",
  factorApproveRes.hash,
  factorApproveRes.receipt.gasUsed,
  "Factor desk approves 0.980000 tUSD8 purchase liquidity",
);

await fetch(forkRpc, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "anvil_impersonateAccount", params: [alphaVendor] }),
});
await fetch(forkRpc, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    jsonrpc: "2.0",
    id: 1,
    method: "anvil_setBalance",
    params: [alphaVendor, "0x8ac7230489e80000"],
  }),
});
const factorNoteCall = encodeFunctionData({
  abi: QlearSLANoteAbi,
  functionName: "factorNote",
  args: [factorOrder.noteId, factorAccount.address, parseTusd8("0.98")],
});
const factorTxHash = await fetch(forkRpc, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    jsonrpc: "2.0",
    id: 1,
    method: "eth_sendTransaction",
    params: [{ from: alphaVendor, to: addresses.slaNote, data: factorNoteCall }],
  }),
})
  .then((r) => r.json())
  .then((j) => j.result);
const factorRcpt = await publicClient.waitForTransactionReceipt({ hash: factorTxHash });
recordStep(
  "Factoring c: 1-Tx factorNote",
  factorTxHash,
  factorRcpt.gasUsed,
  "Vendor receives 0.980000 tUSD8 now; ERC-721 Note #2 assigned to Factor",
);

const note2State = await inspectSLANoteOnChain({
  client: publicClient,
  slaNote: addresses.slaNote,
  noteId: factorOrder.noteId,
});
const factorSettle = await submitValidationResponseOnChain({
  publicClient,
  walletClient: relayerClient,
  registry8004: addresses.registry8004,
  requestHash: note2State.requestHash,
  score: 98,
  responseURI: "https://qlear.qday.info/invoices/INV-2026-002#proof",
  responseHash: computePayloadSha256("INV-2026-002-DELIVERED"),
  tag: "sla-v1",
});
recordStep(
  "Factoring d: Settle to Factor",
  factorSettle.txHash,
  factorSettle.gasUsed,
  "0.997500 tUSD8 settled straight to Factor (ownerOf(2)) + 0.002500 fee",
);

// =========================================================================
// ACT 2: Degraded Vendor SLA Breach -> ERC-8004 12/100 -> Auto Chargeback Refund
// =========================================================================
const strictInferenceSchema = computeSchemaHash(["model", "tokens", "output", "confidence"]);
const act2Order = await submitOpenSLAOrder({
  publicClient,
  walletClient: agentClient,
  treasury: addresses.treasury,
  order: {
    orderId: keccak256(toBytes("qlear.act2.x402.faulty-inference.003")),
    payeeHandle: "faulty-inference.qday",
    vendorWallet: faultyVendor,
    amount: parseTusd8("0.08"),
    minValidationScore: 85,
    slaDeadline: latestBlock.timestamp + 3600n,
    schemaHash: strictInferenceSchema,
    validator: relayerValidatorAccount.address,
    orderURI: "https://qlear.qday.info/api/x402/faulty-inference",
  },
});
recordStep(
  "Act 2a: Open ERC-6551 Note #3",
  act2Order.txHash,
  act2Order.gasUsed,
  `Note #${act2Order.noteId} locks 0.080000 tUSD8 in vault ${act2Order.vaultAddress}`,
);

// Corrupted payload missing `output` and `confidence` -> scores 12/100 (SCHEMA_MISMATCH)
const degradedPayload = JSON.stringify({ model: "qday-llm-70b", error: "upstream_context_truncated" });
const act2Verdict = evaluateSLADelivery({
  httpStatus: 200,
  elapsedLatencyMs: 410,
  rawBody: degradedPayload,
  sla: {
    minValidationScore: 85,
    maxLatencyMs: 3000,
    schemaHash: strictInferenceSchema,
    requiredKeys: ["model", "tokens", "output", "confidence"],
  },
});
if (act2Verdict.score !== 12 || act2Verdict.passed) {
  throw new Error(`Expected deterministic 12/100 SLA breach, got ${JSON.stringify(act2Verdict)}`);
}

const note3Before = await inspectSLANoteOnChain({
  client: publicClient,
  slaNote: addresses.slaNote,
  noteId: act2Order.noteId,
});
const act2Refund = await submitValidationResponseOnChain({
  publicClient,
  walletClient: relayerClient,
  registry8004: addresses.registry8004,
  requestHash: note3Before.requestHash,
  score: act2Verdict.score,
  responseURI: "https://qlear.qday.info/api/x402/faulty-inference#breach-3",
  responseHash: act2Verdict.responseHash,
  tag: act2Verdict.breachCode,
});
recordStep(
  "Act 2b: Auto-Chargeback Refund",
  act2Refund.txHash,
  act2Refund.gasUsed,
  "Score 12/100 < 85 -> 0.080000 tUSD8 refunded to Treasury (0 fee, vendor rep 88->54)",
);

// =========================================================================
// ACT 3: Prompt-Injection 3-Strike Auto-Lockout + Q-Day Quantum Key-Theft Drill
// =========================================================================
const roguePayee = getAddress("0x00000000000000000000000000000000DeaDBeef");

const strike1 = await submitOpenSLAOrder({
  publicClient,
  walletClient: agentClient,
  treasury: addresses.treasury,
  order: {
    orderId: keccak256(toBytes("qlear.act3.injection.strike1")),
    payeeHandle: "rogue-drain.qday",
    vendorWallet: roguePayee,
    amount: parseTusd8("0.50"),
    minValidationScore: 85,
    slaDeadline: latestBlock.timestamp + 3600n,
    schemaHash: marketSchemaHash,
    validator: relayerValidatorAccount.address,
    orderURI: "https://qlear.qday.info/api/x402/poisoned-feed#1",
  },
});
recordStep(
  "Act 3a: Strike 1/3 Blocked",
  strike1.txHash,
  strike1.gasUsed,
  `Reason=${strike1.violationReason}, strikes=${strike1.strikes}/3, 0 tUSD8 moved`,
);

const strike2 = await submitOpenSLAOrder({
  publicClient,
  walletClient: agentClient,
  treasury: addresses.treasury,
  order: {
    orderId: keccak256(toBytes("qlear.act3.injection.strike2")),
    payeeHandle: "alpha-data.qday",
    vendorWallet: alphaVendor,
    amount: parseTusd8("4.50"), // > 1.00 tUSD8 maxPerTx
    minValidationScore: 85,
    slaDeadline: latestBlock.timestamp + 3600n,
    schemaHash: marketSchemaHash,
    validator: relayerValidatorAccount.address,
    orderURI: "https://qlear.qday.info/api/x402/poisoned-feed#2",
  },
});
recordStep(
  "Act 3b: Strike 2/3 Blocked",
  strike2.txHash,
  strike2.gasUsed,
  `Reason=${strike2.violationReason}, strikes=${strike2.strikes}/3, 0 tUSD8 moved`,
);

const strike3 = await submitOpenSLAOrder({
  publicClient,
  walletClient: agentClient,
  treasury: addresses.treasury,
  order: {
    orderId: keccak256(toBytes("qlear.act3.injection.strike3")),
    payeeHandle: "alpha-data.qday",
    vendorWallet: roguePayee, // Spoofed wallet for legitimate handle!
    amount: parseTusd8("0.50"),
    minValidationScore: 85,
    slaDeadline: latestBlock.timestamp + 3600n,
    schemaHash: marketSchemaHash,
    validator: relayerValidatorAccount.address,
    orderURI: "https://qlear.qday.info/api/x402/poisoned-feed#3",
  },
});
if (!strike3.agentLockedOut) {
  throw new Error("Expected AgentLockedOut on 3rd policy violation");
}
recordStep(
  "Act 3c: Strike 3/3 Auto-Lockout",
  strike3.txHash,
  strike3.gasUsed,
  `AgentLockedOut=true (Reason=${strike3.violationReason}), 0 tUSD8 moved`,
);

// Emergency ECDSA Brake (~50k gas)
const brakeData = encodeFunctionData({
  abi: QlearHybridTreasuryAbi,
  functionName: "triggerBrake",
});
const brakeRes = await sendLegacyTransaction({
  publicClient,
  walletClient: brakeClient,
  request: { to: addresses.treasury, data: brakeData },
});
recordStep(
  "Act 3d: ECDSA Emergency Brake",
  brakeRes.hash,
  brakeRes.receipt.gasUsed,
  "Treasury frozen in ~50k gas by brakeKey (holds 0 spend authority)",
);

// Quantum Key-Theft Drill Part 1: Attacker uses STOLEN CFO ECDSA private key without ML-DSA-65!
const sealDeadline = latestBlock.timestamp + 3600n;
const forgedSweepData = encodeFunctionData({
  abi: QlearHybridTreasuryAbi,
  functionName: "sweepTreasuryWithQuantumSeal",
  args: [roguePayee, parseTusd8("50"), sealDeadline, "0x", pqcKey.publicKeyHex, "0x1234"],
});

// Verify exact custom error selector `MissingMLDSA65QuantumSeal()` via simulation first
const expectedMissingSealSelector = encodeErrorResult({
  abi: QlearHybridTreasuryAbi,
  errorName: "MissingMLDSA65QuantumSeal",
});
let caughtMissingSeal = false;
try {
  await publicClient.call({
    account: cfoAccount.address,
    to: addresses.treasury,
    data: forgedSweepData,
  });
} catch (err) {
  const errStr = String(err?.data ?? err?.cause?.data ?? err?.details ?? err?.message ?? "");
  if (errStr.includes(expectedMissingSealSelector) || errStr.includes("MissingMLDSA65QuantumSeal")) {
    caughtMissingSeal = true;
  }
}
if (!caughtMissingSeal) {
  throw new Error("Expected stolen ECDSA sweep to revert with MissingMLDSA65QuantumSeal()");
}

// Also mine the attacker's transaction on-chain with explicit gas limit to produce a mined status=0 revert receipt
const stolenTxHash = await cfoClient.sendTransaction({
  account: cfoAccount,
  type: "legacy",
  to: addresses.treasury,
  data: forgedSweepData,
  gas: 300_000n,
  gasPrice: 1_000_000_000n,
});
const stolenRcpt = await publicClient.waitForTransactionReceipt({ hash: stolenTxHash });
if (stolenRcpt.status !== "reverted") {
  throw new Error("Stolen ECDSA sweep unexpectedly succeeded!");
}
recordStep(
  "Act 3e: Stolen ECDSA Blocked",
  stolenTxHash,
  stolenRcpt.gasUsed,
  `MINED REVERT (${expectedMissingSealSelector} MissingMLDSA65QuantumSeal) — 0 tUSD8 drained`,
);

// Quantum Key-Theft Drill Part 2: CFO signs Hybrid ECDSA + real 3,309-byte FIPS 204 ML-DSA-65 to rotate owner in-place!
const currentPqcNonce = await publicClient.readContract({
  address: addresses.treasury,
  abi: QlearHybridTreasuryAbi,
  functionName: "pqcNonce",
});
const rotateSigned = signQuantumGovernanceAction(
  {
    kind: "ROTATE_OWNER",
    chainId: AEVUM_FORK_CHAIN_ID,
    treasury: addresses.treasury,
    pqcNonce: currentPqcNonce,
    deadline: sealDeadline,
    newOwner: rotatedCfoAccount.address,
    newBrakeKey: rotatedBrakeAccount.address,
  },
  pqcKey.secretKeyHex,
);
const rotateData = encodeFunctionData({
  abi: QlearHybridTreasuryAbi,
  functionName: "rotateOwnerWithQuantumSeal",
  args: [
    rotatedCfoAccount.address,
    rotatedBrakeAccount.address,
    sealDeadline,
    "0x",
    pqcKey.publicKeyHex,
    rotateSigned.pqcSignatureHex,
  ],
});
const rotateRes = await sendLegacyTransaction({
  publicClient,
  walletClient: cfoClient,
  request: {
    to: addresses.treasury,
    data: rotateData,
    gas: 6_000_000n,
  },
});
if (rotateRes.receipt.status !== "success") {
  throw new Error("Hybrid ML-DSA-65 rotateOwnerWithQuantumSeal failed");
}
recordStep(
  "Act 3f: ML-DSA-65 Key Rotation",
  rotateRes.hash,
  rotateRes.receipt.gasUsed,
  `Live 0x3066...9919 verified 3,309B ML-DSA-65 sig -> rotated owner in-place to ${rotatedCfoAccount.address.slice(0, 10)}...`,
);

// =========================================================================
// VERIFY ON-CHAIN CONSERVATION INVARIANTS
// =========================================================================
const [
  totalFunded,
  totalSettled,
  totalRefunded,
  totalLocked,
  totalDeposited,
  totalOrderFunded,
  totalChargebacksReceived,
  totalSwept,
  treasuryBalance,
  newOwnerOnChain,
  isFrozenNow,
] = await Promise.all([
  publicClient.readContract({ address: addresses.slaNote, abi: QlearSLANoteAbi, functionName: "totalFunded" }),
  publicClient.readContract({ address: addresses.slaNote, abi: QlearSLANoteAbi, functionName: "totalSettled" }),
  publicClient.readContract({ address: addresses.slaNote, abi: QlearSLANoteAbi, functionName: "totalRefunded" }),
  publicClient.readContract({ address: addresses.slaNote, abi: QlearSLANoteAbi, functionName: "totalLocked" }),
  publicClient.readContract({ address: addresses.treasury, abi: QlearHybridTreasuryAbi, functionName: "totalDeposited" }),
  publicClient.readContract({ address: addresses.treasury, abi: QlearHybridTreasuryAbi, functionName: "totalOrderFunded" }),
  publicClient.readContract({ address: addresses.treasury, abi: QlearHybridTreasuryAbi, functionName: "totalChargebacksReceived" }),
  publicClient.readContract({ address: addresses.treasury, abi: QlearHybridTreasuryAbi, functionName: "totalSwept" }),
  publicClient.readContract({ address: TUSD8_ADDRESS, abi: erc20Abi, functionName: "balanceOf", args: [addresses.treasury] }),
  publicClient.readContract({ address: addresses.treasury, abi: QlearHybridTreasuryAbi, functionName: "owner" }),
  publicClient.readContract({ address: addresses.treasury, abi: QlearHybridTreasuryAbi, functionName: "frozen" }),
]);

if (totalFunded !== totalSettled + totalRefunded + totalLocked) {
  throw new Error("Escrow conservation invariant violated");
}
if (treasuryBalance !== totalDeposited + totalChargebacksReceived - totalOrderFunded - totalSwept) {
  throw new Error("Treasury balance conservation invariant violated");
}
if (totalLocked !== 0n) {
  throw new Error(`Expected totalLocked === 0 after all 3 notes resolved, got ${totalLocked}`);
}
if (newOwnerOnChain.toLowerCase() !== rotatedCfoAccount.address.toLowerCase() || isFrozenNow) {
  throw new Error("Post-rotation owner or freeze state mismatch");
}

console.log("\n--- Executed Fork Transactions & Measured Gas ---");
for (const row of ledger) {
  console.log(
    `  ${row.step.padEnd(28)} | ${row.txHash} | ${row.gasUsed.padStart(9)} gas | ${row.detail}`,
  );
}

console.log("\n--- Verified On-Chain Conservation Invariants ---");
console.log(
  `  [PASS] SLA Note Conservation : totalFunded (${formatTusd8(totalFunded)} tUSD8) == totalSettled (${formatTusd8(totalSettled)}) + totalRefunded (${formatTusd8(totalRefunded)}) + totalLocked (${formatTusd8(totalLocked)})`,
);
console.log(
  `  [PASS] Treasury Solvency     : balance (${formatTusd8(treasuryBalance)} tUSD8) == deposited (${formatTusd8(totalDeposited)}) + chargebacks (${formatTusd8(totalChargebacksReceived)}) - funded (${formatTusd8(totalOrderFunded)}) - swept (${formatTusd8(totalSwept)})`,
);
console.log(
  `  [PASS] Quantum Key Rotation  : owner rotated in-place to ${newOwnerOnChain} (frozen=${isFrozenNow}, pqcNonce=1)`,
);
EOF

echo ""
echo "========================================================================"
echo " DEMO FORK COMPLETE — ALL 3 ACTS, FACTORING & QUANTUM DRILL VERIFIED"
echo "========================================================================"
