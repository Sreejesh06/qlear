#!/usr/bin/env bash
# Qlear — Turnkey Live QDay Aevum (Chain 44005) & Full Test Suite Verifier
# Probes live rpc-test.qday.info + bundler.qday.info, executes a 0-gas on-chain ML-DSA-65
# verification round-trip, checks Shanghai EVM bytecode safety, and runs Foundry + SDK/MCP tests.

set -euo pipefail

export PATH="$HOME/.foundry/bin:/opt/homebrew/bin:/usr/local/go/bin:$HOME/.local/bin:$PATH"

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
AEVUM_RPC="${AEVUM_RPC:-https://rpc-test.qday.info}"
AEVUM_BUNDLER="${AEVUM_BUNDLER:-https://bundler.qday.info}"

cd "$ROOT_DIR"

echo "========================================================================"
echo " Qlear Live Verification Suite (QDay Aevum Chain 44005 + Local Checks)"
echo "========================================================================"

if [ ! -d "$ROOT_DIR/node_modules" ]; then
  echo "[setup] Installing workspace dependencies with pnpm..."
  pnpm install
fi

echo ""
echo "[1/5] Building @qlear/sdk and @qlear/mcp..."
pnpm --filter @qlear/sdk build
pnpm --filter @qlear/mcp build

echo ""
echo "[2/5] Probing live QDay Aevum RPC (${AEVUM_RPC}) and Bundler (${AEVUM_BUNDLER})..."
AEVUM_RPC="$AEVUM_RPC" AEVUM_BUNDLER="$AEVUM_BUNDLER" ROOT_DIR="$ROOT_DIR" pnpm --filter @qlear/sdk exec node --input-type=module <<'EOF'
import fs from "node:fs";
import path from "node:path";
import { createPublicClient, http } from "viem";
import {
  QlearSLANoteAbi,
  aevumTestnet,
  encodeEthActMLDSA65Calldata,
  formatTusd8,
  generateMLDSA65Keypair,
  signMLDSA65,
} from "./dist/index.js";

const rpcUrl = process.env.AEVUM_RPC || "https://rpc-test.qday.info";
const bundlerUrl = process.env.AEVUM_BUNDLER || "https://bundler.qday.info";
const rootDir = process.env.ROOT_DIR || process.cwd();

async function rpcCall(url, method, params = [], extraHeaders = {}) {
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "User-Agent": "Qlear-Verifier/1.0 (+https://explorer-test.qday.info)",
      ...extraHeaders,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} calling ${method} on ${url}`);
  }
  const json = await res.json();
  if (json.error) {
    throw new Error(`RPC error on ${method}: ${JSON.stringify(json.error)}`);
  }
  return json.result;
}

const chainIdHex = await rpcCall(rpcUrl, "eth_chainId");
const chainId = Number(BigInt(chainIdHex));
if (chainId !== 44005) {
  throw new Error(`Expected Aevum Chain ID 44005 (0xabe5), received ${chainId} (${chainIdHex})`);
}

const [blockHex, gasPriceHex, virtualBatchHex, verifiedBatchHex] = await Promise.all([
  rpcCall(rpcUrl, "eth_blockNumber"),
  rpcCall(rpcUrl, "eth_gasPrice"),
  rpcCall(rpcUrl, "zkevm_virtualBatchNumber"),
  rpcCall(rpcUrl, "zkevm_verifiedBatchNumber"),
]);

console.log(`  Chain ID                   : ${chainId} (${chainIdHex})`);
console.log(`  Latest L2 Block            : ${BigInt(blockHex).toString()}`);
console.log(`  RPC Base Gas Price         : ${BigInt(gasPriceHex).toString()} wei`);
console.log(`  zkevm_virtualBatchNumber   : ${BigInt(virtualBatchHex).toString()} (${virtualBatchHex})`);
console.log(`  zkevm_verifiedBatchNumber  : ${BigInt(verifiedBatchHex).toString()} (${verifiedBatchHex}) [Abelian L1 Finalized]`);

const coreContracts = [
  ["Official tUSD8 (EIP-3009)", "0x456569838f1d43009A91ebA4263147Afd7233483"],
  ["EntryPoint v0.7 (ERC-4337)", "0x0000000071727De22E5E9d8BAf0edAc6f37da032"],
  ["KernelFactory v3.1", "0xaac5D4240AF87249B3f71BC8E4A2cae074A3E419"],
  ["Official Aevum ERC-8004", "0xF45E7f39Caba1d2055f613970575a7e7069636Be"],
  ["Live ML-DSA-65 Verifier", "0x3066c6fff86d50FcEC743A6CD9f363e710919919"],
];

for (const [label, addr] of coreContracts) {
  const code = await rpcCall(rpcUrl, "eth_getCode", [addr, "latest"]);
  const byteLen = (code.length - 2) / 2;
  if (byteLen === 0) {
    throw new Error(`Missing on-chain bytecode for ${label} at ${addr}`);
  }
  console.log(`  ${label.padEnd(26)} : ${addr} (${byteLen} bytes)`);
}

// Verify tUSD8 decimals() == 6 (selector 0x313ce567)
const decimalsHex = await rpcCall(rpcUrl, "eth_call", [
  { to: "0x456569838f1d43009A91ebA4263147Afd7233483", data: "0x313ce567" },
  "latest",
]);
const decimals = Number(BigInt(decimalsHex));
if (decimals !== 6) {
  throw new Error(`Expected tUSD8 decimals === 6, received ${decimals}`);
}
console.log(`  tUSD8 Decimals Verified    : ${decimals} (1.000000 tUSD8 = 1,000,000 raw units)`);

// Verify all 7 deployed Qlear contracts on live Chain 44005 + live QlearSLANote state
const addressesPath = path.join(rootDir, "deployments", "addresses.json");
if (!fs.existsSync(addressesPath)) {
  throw new Error(`Missing deployments/addresses.json at ${addressesPath}`);
}
const addressesJson = JSON.parse(fs.readFileSync(addressesPath, "utf8"));
const qlear44005 = addressesJson?.["44005"]?.contracts ?? {};
const qlearKeys = [
  "EthActMLDSA65Adapter",
  "QlearERC6551Registry",
  "QlearNoteAccountImpl",
  "QlearERC8004Registry",
  "QlearSLANote",
  "QlearHybridTreasury",
  "QlearTreasuryFactory",
];
for (const key of qlearKeys) {
  const addr = qlear44005[key];
  if (typeof addr !== "string" || !addr.startsWith("0x")) {
    throw new Error(`Missing Chain 44005 address for ${key} in deployments/addresses.json`);
  }
  const code = await rpcCall(rpcUrl, "eth_getCode", [addr, "latest"]);
  const byteLen = (code.length - 2) / 2;
  if (byteLen === 0) {
    throw new Error(`Recorded Chain 44005 deployment ${key} (${addr}) has empty bytecode`);
  }
  console.log(`  ${key.padEnd(26)} : ${addr} (${byteLen} bytes on Chain 44005)`);
}

// Verify totalNotes >= 4 and escrow conservation on live Chain 44005 QlearSLANote
const liveClient = createPublicClient({ chain: aevumTestnet, transport: http(rpcUrl) });
const slaNoteAddr = qlear44005.QlearSLANote;
const [liveTotalNotes, liveFunded, liveSettled, liveRefunded, liveLocked] = await Promise.all([
  liveClient.readContract({ address: slaNoteAddr, abi: QlearSLANoteAbi, functionName: "totalNotes" }),
  liveClient.readContract({ address: slaNoteAddr, abi: QlearSLANoteAbi, functionName: "totalFunded" }),
  liveClient.readContract({ address: slaNoteAddr, abi: QlearSLANoteAbi, functionName: "totalSettled" }),
  liveClient.readContract({ address: slaNoteAddr, abi: QlearSLANoteAbi, functionName: "totalRefunded" }),
  liveClient.readContract({ address: slaNoteAddr, abi: QlearSLANoteAbi, functionName: "totalLocked" }),
]);
if (liveTotalNotes < 4n) {
  throw new Error(`Expected totalNotes >= 4 on live Chain 44005 QlearSLANote, got ${liveTotalNotes}`);
}
if (liveFunded !== liveSettled + liveRefunded + liveLocked) {
  throw new Error(
    `Live Chain 44005 escrow conservation mismatch: ${liveFunded} != ${liveSettled} + ${liveRefunded} + ${liveLocked}`,
  );
}
console.log(
  `  Live QlearSLANote State    : totalNotes=${liveTotalNotes} | funded=${formatTusd8(liveFunded)} == settled=${formatTusd8(liveSettled)} + refunded=${formatTusd8(liveRefunded)} + locked=${formatTusd8(liveLocked)} tUSD8`,
);

// Probe live bundler.qday.info
const [entryPoints, rundlerTipHex] = await Promise.all([
  rpcCall(bundlerUrl, "eth_supportedEntryPoints"),
  rpcCall(bundlerUrl, "rundler_maxPriorityFeePerGas"),
]);
const expectedEp = "0x0000000071727de22e5e9d8baf0edac6f37da032";
if (!Array.isArray(entryPoints) || !entryPoints.some((e) => String(e).toLowerCase() === expectedEp)) {
  throw new Error(`bundler.qday.info did not return EntryPoint v0.7: ${JSON.stringify(entryPoints)}`);
}
const tipWei = BigInt(rundlerTipHex);
const tipGwei = (Number(tipWei) / 1e9).toFixed(3);
console.log(`  Bundler EntryPoint v0.7    : ${entryPoints[0]}`);
console.log(`  rundler_maxPriorityFee     : ${tipWei.toString()} wei (~${tipGwei} gwei)`);

// Zero-gas live on-chain NIST FIPS 204 ML-DSA-65 verification round-trip on Chain 44005
const kp = generateMLDSA65Keypair();
const message = new TextEncoder().encode("qlear-live-mldsa65-verification-44005");
const validSig = signMLDSA65(message, kp.secretKey);
const validCalldata = encodeEthActMLDSA65Calldata(kp.publicKey, validSig, message);
const validRes = await rpcCall(rpcUrl, "eth_call", [
  { to: "0x3066c6fff86d50FcEC743A6CD9f363e710919919", data: validCalldata },
  "latest",
]);
if (BigInt(validRes) !== 1n) {
  throw new Error(`Live Chain 44005 ML-DSA-65 verifier rejected a valid FIPS 204 signature: ${validRes}`);
}

const tamperedSig = new Uint8Array(validSig);
tamperedSig[42] ^= 0x01;
const tamperedCalldata = encodeEthActMLDSA65Calldata(kp.publicKey, tamperedSig, message);
const tamperedRes = await rpcCall(rpcUrl, "eth_call", [
  { to: "0x3066c6fff86d50FcEC743A6CD9f363e710919919", data: tamperedCalldata },
  "latest",
]);
if (BigInt(tamperedRes) !== 0n) {
  throw new Error(`Live Chain 44005 ML-DSA-65 verifier accepted a 1-bit tampered signature: ${tamperedRes}`);
}
console.log(
  `  Live ML-DSA-65 eth_call    : PASS (1,952B pk + 3,309B sig -> true; 1-bit tamper -> false)`,
);
EOF

echo ""
echo "[3/5] Compiling Solidity contracts (solc 0.8.24, Shanghai) & verifying zero Cancun opcodes..."
(cd "$ROOT_DIR/contracts" && forge build)
node "$ROOT_DIR/tools/check-shanghai.mjs" "$ROOT_DIR/contracts/out"

echo ""
echo "[4/5] Running Foundry unit, fuzz, negative-control, invariant, and live Chain 44005 fork tests..."
(cd "$ROOT_DIR/contracts" && forge test --no-match-path 'test/fork/*')
(cd "$ROOT_DIR/contracts" && forge test --match-path 'test/fork/*' --fork-url "$AEVUM_RPC" --evm-version shanghai)

echo ""
echo "[5/5] Running TypeScript typechecks & Vitest test suites (@qlear/sdk + @qlear/mcp)..."
pnpm --filter @qlear/sdk typecheck
pnpm --filter @qlear/mcp typecheck
pnpm --filter @qlear/sdk test
pnpm --filter @qlear/mcp test

if [ -f "$ROOT_DIR/web/package.json" ] && [ -f "$ROOT_DIR/web/src/app/page.tsx" ]; then
  echo ""
  echo "[bonus] Running Next.js web console typecheck..."
  pnpm --filter web typecheck
fi

echo ""
echo "========================================================================"
echo " ALL LIVE AEVUM RPC, BUNDLER, SHANGHAI, FOUNDRY & SDK/MCP GATES PASSED"
echo "========================================================================"
