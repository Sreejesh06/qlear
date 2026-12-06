# Qlear On-Chain & Fork Verification Evidence

This document records the live **QDay Aevum Testnet (`Chain ID 44005` / `0xabe5`)** infrastructure contracts integrated by Qlear, the end-to-end transaction verification matrix (including deliberate mined revert proofs), measured gas profiles, conservation invariants, and one-command reproduction scripts.

---

## 1. One-Command Independent Verification

Every claim in this document can be verified directly against `https://rpc-test.qday.info` and `https://bundler.qday.info` from a clean terminal:

```bash
# 1. Probe live Chain 44005 RPC, bundler.qday.info, Abelian zkevm_* finality batches,
#    execute a 0-gas on-chain ML-DSA-65 round-trip against 0x3066...9919, check Shanghai
#    bytecode safety (0 Cancun opcodes), and run all Foundry + TypeScript test suites:
bash scripts/verify-live.sh

# 2. Spin up an isolated Anvil Shanghai fork of Aevum (--hardfork shanghai --chain-id 440050),
#    deploy the full Qlear suite against real tUSD8 and the live ML-DSA-65 verifier, run all
#    3 Acts + 1-tx ERC-6551 receivable factoring + Quantum Key-Theft Drill, and check invariants:
bash scripts/demo-fork.sh
```

---

## 2. Verified Live QDay Aevum (`Chain 44005`) Infrastructure Contracts

`scripts/verify-live.sh` and `contracts/test/fork/AevumLiveFork.t.sol` verify the live runtime bytecode and interfaces of every Aevum platform dependency on `https://rpc-test.qday.info`:

| Component | Chain `44005` Address | Runtime Size | Explorer Link | How Qlear Integrates It |
| :--- | :--- | ---: | :--- | :--- |
| **Official `tUSD8`** (`FiatToken v2.2`) | `0x456569838f1d43009A91ebA4263147Afd7233483` | `1,496 B` (proxy) | [View on Explorer](https://explorer-test.qday.info/address/0x456569838f1d43009A91ebA4263147Afd7233483) | 6-decimal settlement asset (`decimals() == 6`), order-bound gasless `EIP-3009` `receiveWithAuthorization` deposits & factoring, `ERC-1271` smart-account signatures. |
| **Live `ML-DSA-65` Verifier** (`eth-act/ml-dsa-fv` v3) | `0x3066c6fff86d50FcEC743A6CD9f363e710919919` | `23,422 B` | [View on Explorer](https://explorer-test.qday.info/address/0x3066c6fff86d50FcEC743A6CD9f363e710919919) | On-chain NIST FIPS 204 `ML-DSA-65` verification (`1,952B` pubkey + `3,309B` signature + `32B` EIP-712 digest) wrapped by `EthActMLDSA65Adapter.sol`. |
| **Official Aevum `ERC-8004` Identity** | `0xF45E7f39Caba1d2055f613970575a7e7069636Be` | `134 B` (proxy) | [View on Explorer](https://explorer-test.qday.info/address/0xF45E7f39Caba1d2055f613970575a7e7069636Be) | Read-through identity badge check (`hasOfficialIdentity`) bridged inside `QlearERC8004Registry.verifyPayee`. |
| **`ERC-4337` `EntryPoint v0.7`** | `0x0000000071727De22E5E9d8BAf0edAc6f37da032` | `16,035 B` | [View on Explorer](https://explorer-test.qday.info/address/0x0000000071727De22E5E9d8BAf0edAc6f37da032) | Supported entry point on `https://bundler.qday.info` for Kernel v3.1 `UserOperation` submission (`sendKernelV31UserOperation`). |
| **ZeroDev `KernelFactory v3.1`** | `0xaac5D4240AF87249B3f71BC8E4A2cae074A3E419` | `989 B` | [View on Explorer](https://explorer-test.qday.info/address/0xaac5D4240AF87249B3f71BC8E4A2cae074A3E419) | Pre-deploys deterministic Kernel v3.1 smart accounts (`ensureKernelV31Deployed`) so `UserOperation`s run with `initCode: "0x"`. |
| **`Multicall3`** | `0xcA11bde05977b3631167028862bE2a173976CA11` | `3,808 B` | [View on Explorer](https://explorer-test.qday.info/address/0xcA11bde05977b3631167028862bE2a173976CA11) | Batched RPC state reads across `QlearHybridTreasury`, `QlearSLANote`, and `QlearERC8004Registry`. |

### Live Network & Finality Telemetry Snapshot (`rpc-test.qday.info` & `bundler.qday.info`)

- **Chain ID:** `44005` (`0xabe5`)
- **EVM Target:** `Shanghai` (`tools/check-shanghai.mjs` verifies `18` compiled bytecode artifacts contain `0` Cancun opcodes)
- **Abelian L1 Finality RPCs:** `zkevm_virtualBatchNumber` (`0xaa6a4` / `698,020+`) and `zkevm_verifiedBatchNumber` (`0xaa595` / `697,749+`) live on `https://rpc-test.qday.info`
- **Bundler Priority Fee RPC:** `rundler_maxPriorityFeePerGas` on `https://bundler.qday.info` (`~1.20 gwei`, `0x47868bf9`)

---

## 3. Qlear Protocol Suite Deployment & Blockscout Verification

Canonical deployment metadata for Aevum Testnet (`44005`) and Local Aevum Shanghai Fork (`440050`) lives in [`deployments/addresses.json`](../deployments/addresses.json) and [`deployments/abis.json`](../deployments/abis.json).

| Qlear Contract | Source Path | Compiler & Settings | Blockscout Verification Command |
| :--- | :--- | :--- | :--- |
| `EthActMLDSA65Adapter` | `contracts/src/pqc/EthActMLDSA65Adapter.sol` | `solc 0.8.24`, `shanghai`, `opt 200` | `make verify-aevum CONTRACT=<addr> TARGET=src/pqc/EthActMLDSA65Adapter.sol:EthActMLDSA65Adapter ARGS=<abi-encoded>` |
| `QlearERC6551Registry` | `contracts/src/QlearERC6551Registry.sol` | `solc 0.8.24`, `shanghai`, `opt 200` | `make verify-aevum CONTRACT=<addr> TARGET=src/QlearERC6551Registry.sol:QlearERC6551Registry` |
| `QlearNoteAccount` | `contracts/src/QlearNoteAccount.sol` | `solc 0.8.24`, `shanghai`, `opt 200` | `make verify-aevum CONTRACT=<addr> TARGET=src/QlearNoteAccount.sol:QlearNoteAccount` |
| `QlearERC8004Registry` | `contracts/src/QlearERC8004Registry.sol` | `solc 0.8.24`, `shanghai`, `opt 200` | `make verify-aevum CONTRACT=<addr> TARGET=src/QlearERC8004Registry.sol:QlearERC8004Registry ARGS=<abi-encoded>` |
| `QlearSLANote` | `contracts/src/QlearSLANote.sol` | `solc 0.8.24`, `shanghai`, `opt 200` | `make verify-aevum CONTRACT=<addr> TARGET=src/QlearSLANote.sol:QlearSLANote ARGS=<abi-encoded>` |
| `QlearHybridTreasury` | `contracts/src/QlearHybridTreasury.sol` | `solc 0.8.24`, `shanghai`, `opt 200` | `make verify-aevum CONTRACT=<addr> TARGET=src/QlearHybridTreasury.sol:QlearHybridTreasury ARGS=<abi-encoded>` |
| `QlearTreasuryFactory` | `contracts/src/QlearTreasuryFactory.sol` | `solc 0.8.24`, `shanghai`, `opt 200` | `make verify-aevum CONTRACT=<addr> TARGET=src/QlearTreasuryFactory.sol:QlearTreasuryFactory ARGS=<abi-encoded>` |

---

## 4. End-to-End 17-Step Verification Matrix & Exact Measured Gas

Running `bash scripts/demo-fork.sh` executes the complete 17-transaction sequence below against forked Chain `44005` state (real `tUSD8` `0x4565...3483` and real `eth-act/ml-dsa-fv` `0x3066...9919`), printing every transaction hash, measured `gasUsed`, and verified conservation invariant:

| Step | Phase / Act | Contract Function Executed | What It Proves On-Chain | Measured Gas | Verified Outcome |
| ---: | :--- | :--- | :--- | ---: | :--- |
| **1** | Setup | `QlearSLANote.setClearingFee(25, feeRecipient)` | Sets `0.25%` (`25 bps`, max `50 bps`) SLA clearing fee on settled notes (`0 bps` on chargebacks). | `47,896` | `ClearingFeeUpdated(25, feeRecipient)` |
| **2** | Setup | `QlearHybridTreasury.depositWithAuthorization(...)` | Order-bound gasless `EIP-3009` `receiveWithAuthorization` pulls `100.000000 tUSD8` (`0` gas to CFO). | `155,662` | `TreasuryFunded` (`124,254` warm call gas) |
| **3** | Setup | `QlearHybridTreasury.configureMandate(...)` | Scopes Agent Session Key (`maxPerTx = 1.00 tUSD8`, `dailyCap = 5.00 tUSD8`, `minVendorScore = 80`, `maxStrikes = 3`). | `100,395` | `MandateConfigured`, `epoch == 1` |
| **4** | **Act 1** | `QlearHybridTreasury.openSLAOrder(...)` (`0.05 tUSD8`) | Verifies `alpha-data.qday` on `ERC-8004` CoP, mints `ERC-721` Note `#1`, deploys 173-byte `CREATE2` `ERC-6551` vault, locks `0.050000 tUSD8`, records vault history, and files `validationRequest`. | `1,153,126` | `SLAOrderOpened`, `NoteOpened(noteId=1)` |
| **5** | **Act 1** | `QlearERC8004Registry.validationResponse(..., 100, ...)` | Deterministic SLA check passes (`100 >= 85`); `ERC-6551` vault disburses `0.049875 tUSD8` to vendor + `0.000125 tUSD8` (`25 bps`) fee. | `583,977` | `NoteSettled`, `VaultDisbursed` (`409,652` at `0 bps`) |
| **6** | **Factoring** | `QlearHybridTreasury.openSLAOrder(...)` (`1.00 tUSD8`) | Mints `ERC-721` SLA Note `#2` with `1.000000 tUSD8` locked inside `vaultOf(2)`. | `1,033,438` | `NoteOpened(noteId=2)` |
| **7** | **Factoring** | `tUSD8.approve(QlearSLANote, 980_000)` | Factoring desk approves `0.980000 tUSD8` liquidity (or signs gasless `factorNoteWithAuthorization` in `329,737` gas). | `55,580` | `Approval` |
| **8** | **Factoring** | `QlearSLANote.factorNote(2, factor, 980_000)` | 1-tx receivable factoring: vendor receives `0.980000 tUSD8` immediately; `ownerOf(2)` transfers to Factor. | `244,571` | `NoteFactored`, `VaultHistoryRecorded("FACTORED")` |
| **9** | **Factoring** | `QlearERC8004Registry.validationResponse(..., 98, ...)` | Upon `98/100` SLA validation, `0.997500 tUSD8` settles directly to `factor` (`ownerOf(2)`) + `0.002500` fee. | `532,641` | `NoteSettled(recipient=factor)` |
| **10** | **Act 2** | `QlearHybridTreasury.openSLAOrder(...)` (`0.08 tUSD8`) | Mints `ERC-721` SLA Note `#3` for `faulty-inference.qday`, locking `0.080000 tUSD8` in `vaultOf(3)`. | `1,067,758` | `NoteOpened(noteId=3)` |
| **11** | **Act 2** | `QlearERC8004Registry.validationResponse(..., 12, ...)` | Corrupted JSON scores `12/100` (`SCHEMA_MISMATCH < 85`): **automatic on-chain `0.080000 tUSD8` chargeback refund** to Treasury (`0` fee) + vendor reputation cut `88 -> 54`. | `441,602` | `NoteChargebackRefunded`, `SLABreachRecorded`, `ChargebackCredited` |
| **12** | **Act 3** | `openSLAOrder` Strike `1/3` (`PayeeNotVerified`) | Rogue payee (`0x...DeaDBeef`) persists strike `1/3` without reverting (`0 tUSD8` moved). | `62,929` | `PaymentBlocked(strikes=1)` |
| **13** | **Act 3** | `openSLAOrder` Strike `2/3` (`OverPerTxCap`) | Over-cap `4.50 tUSD8 > 1.00 tUSD8` persists strike `2/3` without reverting (`0 tUSD8` moved). | `72,080` | `PaymentBlocked(strikes=2)` |
| **14** | **Act 3** | `openSLAOrder` Strike `3/3` (`PayeeNotVerified`) | Spoofed wallet for valid handle persists strike `3/3` and permanently locks agent (`0 tUSD8` moved). | `71,616` | `PaymentBlocked(strikes=3)`, `AgentLockedOut` |
| **15** | **Act 3** | `QlearHybridTreasury.triggerBrake()` | Emergency `brakeKey` freezes all outgoing treasury activity in `29,953 gas` while holding zero spend authority. | `29,953` | `EmergencyBrakeTriggered`, `frozen == true` |
| **16** | **Act 3** | Stolen CFO ECDSA `sweepTreasuryWithQuantumSeal` (forged PQC) | **Deliberate mined revert:** Attacker holding the CFO's stolen ECDSA private key attempts to drain `50 tUSD8` without a valid `ML-DSA-65` signature. | `75,401` (reverted) | **Mined `status = 0` Revert:** `0x905bcf56` `MissingMLDSA65QuantumSeal()` (`0 tUSD8` lost) |
| **17** | **Act 3** | `QlearHybridTreasury.rotateOwnerWithQuantumSeal(...)` | CFO co-signs with **3,309-byte FIPS 204 `ML-DSA-65`** verified by live `0x3066...9919`; rotates `owner` & `brakeKey` in-place and unfreezes without moving funds. | `3,883,197` | `OwnerRotatedWithQuantumSeal`, `pqcNonce == 1`, `frozen == false` |

Verified terminal conservation state after all 17 fork transactions:
- `totalFunded (1.130000 tUSD8) == totalSettled (1.050000) + totalRefunded (0.080000) + totalLocked (0.000000)`
- `tUSD8.balanceOf(treasury) (98.950000 tUSD8) == totalDeposited (100.000000) + totalChargebacksReceived (0.080000) - totalOrderFunded (1.130000) - totalSwept (0.000000)`

---

## 5. Automated Test Suite & Invariant Summary

| Suite | Location | What It Verifies | Command |
| :--- | :--- | :--- | :--- |
| **Shanghai Bytecode Gate** | `tools/check-shanghai.mjs` | Scans all `18` compiled creation & deployed bytecode artifacts for Cancun opcodes (`MCOPY`, `TLOAD`, `TSTORE`, `BLOBHASH`, `BLOBBASEFEE`). | `make build` |
| **Foundry Unit, Negative-Control & Fuzz Suite (`44 tests`)** | `contracts/test/QlearHybridTreasury.t.sol` (`24`), `contracts/test/QlearSLANoteAnd8004.t.sol` (`20`) | `41` unit/negative-control tests + `3` property-based fuzz suites (`3 x 1,024 = 3,072` fuzz runs) covering EIP-3009 order-bound nonces, ERC-1271 funding/orders, 3-strike persistence, `29,953`-gas brake, `MissingMLDSA65QuantumSeal` across root mutations, in-place key rotation, `25 bps` fee splits, timeout chargebacks, and receivable factoring. | `make test` |
| **Foundry Stateful Invariants (`1 suite / 4 laws`)** | `contracts/test/invariants/QlearInvariant.t.sol` | `64` runs / `1,600` randomized multi-actor calls (`0` reverts) verifying `totalFunded == totalSettled + totalRefunded + totalLocked`, exact `ERC-6551` vault solvency, treasury accounting conservation, and monotonic 3-strike lockout safety. | `make test` |
| **Live Aevum Chain `44005` Fork Suite (`9 tests`)** | `contracts/test/fork/AevumLiveFork.t.sol` | `9` live fork tests against `https://rpc-test.qday.info` (`--evm-version shanghai`) exercising real `tUSD8` EIP-3009 deposits/factoring/chargebacks and authentic 3,309-byte FIPS 204 `ML-DSA-65` verification + 1-bit tamper rejection on `0x3066c6fff86d50FcEC743A6CD9f363e710919919`. | `make test-fork` |
| **`@qlear/sdk` & `@qlear/mcp` Vitest Suites (`50 tests`)** | `packages/qlear-sdk/` (`40` across 6 suites), `packages/qlear-mcp/` (`10` across 2 suites) | `tUSD8` 6-decimal math, `qday-pqc-sdk/v2/` BIP-39 -> SHAKE256 `ML-DSA-65` byte-exact vector parity, `x402` quote parsing & prompt-injection quarantine, `evaluateSLADelivery` scoring, `bundler.qday.info` Kernel v3.1 `UserOperation` packing & `rundler_maxPriorityFeePerGas`, Blockscout + 1,000-block log backfill, Abelian `zkevm_*` finality classification, live Chain `44005` RPC/bundler probes, and all 6 stdio MCP tools. | `pnpm test` |
