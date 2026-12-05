#!/usr/bin/env node
// Exports compiled contract ABIs from contracts/out into deployments/abis.json and deployments/abis.ts.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = join(rootDir, "contracts", "out");
const deploymentsDir = join(rootDir, "deployments");
mkdirSync(deploymentsDir, { recursive: true });

const TARGETS = [
  ["QlearHybridTreasury", "QlearHybridTreasury.sol/QlearHybridTreasury.json"],
  ["QlearTreasuryFactory", "QlearTreasuryFactory.sol/QlearTreasuryFactory.json"],
  ["QlearSLANote", "QlearSLANote.sol/QlearSLANote.json"],
  ["QlearNoteAccount", "QlearNoteAccount.sol/QlearNoteAccount.json"],
  ["QlearERC6551Registry", "QlearERC6551Registry.sol/QlearERC6551Registry.json"],
  ["QlearERC8004Registry", "QlearERC8004Registry.sol/QlearERC8004Registry.json"],
  ["EthActMLDSA65Adapter", "EthActMLDSA65Adapter.sol/EthActMLDSA65Adapter.json"],
  ["CrystalDilithiumAdapter", "CrystalDilithiumAdapter.sol/CrystalDilithiumAdapter.json"],
  ["IPQCVerifier", "IPQCVerifier.sol/IPQCVerifier.json"],
  ["IERC3009", "IERC3009.sol/IERC3009.json"],
  ["MockUSD8", "MockUSD8.sol/MockUSD8.json"]
];

const abis = {};
for (const [name, relPath] of TARGETS) {
  const artifact = JSON.parse(readFileSync(join(outDir, relPath), "utf8"));
  abis[name] = artifact.abi;
}

writeFileSync(join(deploymentsDir, "abis.json"), JSON.stringify(abis, null, 2) + "\n", "utf8");

const tsLines = [
  "// Auto-generated from contracts/out by tools/export-abis.mjs — do not edit manually.",
  ""
];
for (const [name] of TARGETS) {
  tsLines.push(`export const ${name}Abi = ${JSON.stringify(abis[name], null, 2)} as const;`, "");
}
tsLines.push(
  "export const QlearAbis = {",
  ...TARGETS.map(([name]) => `  ${name}: ${name}Abi,`),
  "} as const;",
  ""
);

writeFileSync(join(deploymentsDir, "abis.ts"), tsLines.join("\n"), "utf8");
console.log(`✓ Exported ${TARGETS.length} contract ABIs to deployments/abis.json and deployments/abis.ts`);
