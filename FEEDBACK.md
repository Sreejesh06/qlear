# QDay Aevum Platform Engineering Feedback (`Chain ID 44005`)

Notes from building and verifying Qlear end-to-end against live QDay Aevum Testnet (`Chain ID 44005`), `https://rpc-test.qday.info`, `https://bundler.qday.info`, and Blockscout (`https://explorer-test.qday.info`).

## 1. `Kernel v3.1` Smart Accounts & `initCode: "0x"`

- **Observation:** `KernelFactory v3.1` (`0xaac5D4240AF87249B3f71BC8E4A2cae074A3E419`) on Chain `44005` is unstaked on `EntryPoint v0.7` (`0x0000000071727De22E5E9d8BAf0edAc6f37da032`). Submitting a `UserOperation` with non-empty `initCode` triggers ERC-7562 factory storage validation errors on `bundler.qday.info`.
- **Resolution in Qlear:** `ensureKernelV31Deployed` in [`packages/qlear-sdk/src/smartAccount.ts`](packages/qlear-sdk/src/smartAccount.ts) deploys the Kernel v3.1 account via the factory first when `getCode()` is empty, then submits `UserOperation`s with `initCode: "0x"`. Verified live in [`0xb399f118...bcd27532`](https://explorer-test.qday.info/tx/0xb399f1189bbed35c994fc283b8323f5d3176606e1de7b556882aae0bbcd27532).

## 2. `rundler_maxPriorityFeePerGas` & Non-Python `User-Agent`

- **Observation:** `eth_gasPrice` on `https://rpc-test.qday.info` returns `7 wei`, which is below the priority fee required by `https://bundler.qday.info` (`rundler_maxPriorityFeePerGas` ~ `999,999,993 wei`). In addition, requests carrying default Python HTTP `User-Agent` strings are rejected at the bundler edge WAF.
- **Resolution in Qlear:** `fetchBundlerGasFees` and `callQdayBundlerRpc` in [`packages/qlear-sdk/src/smartAccount.ts`](packages/qlear-sdk/src/smartAccount.ts) query `rundler_maxPriorityFeePerGas` directly with a `1.2 gwei` safety floor and enforce an explicit non-Python `User-Agent` (`Qlear-SDK/1.0`) with bounded retries and request timeouts.
- **Platform Suggestion:** Expose `rundler_maxPriorityFeePerGas` guidance prominently in the Aevum bundler quickstart and consider aligning `eth_maxPriorityFeePerGas` on `rpc-test.qday.info` with the bundler floor.

## 3. `<= 1,000`-Block `eth_getLogs` Cap & Blockscout Backfill

- **Observation:** `https://rpc-test.qday.info` caps `eth_getLogs` queries at `1,000` blocks per request, while Blockscout's `?module=logs&action=getLogs` endpoint pads `topics` arrays to 4 slots with trailing `null` values.
- **Resolution in Qlear:** `getEventsWithBlockscoutBackfill` and `getLogsChunked` in [`packages/qlear-sdk/src/logsAndFinality.ts`](packages/qlear-sdk/src/logsAndFinality.ts) pull historical logs in one Blockscout HTTP call (filtering out `null` topic entries), then top up recent blocks in `<= 1,000`-block `eth_getLogs` slices.

## 4. `evm_version = "shanghai"` Bytecode Constraint

- **Observation:** Chain `44005` runs the Shanghai EVM execution environment. Compiling with default Cancun settings in newer Solidity toolchains emits unsupported opcodes (`MCOPY`, `TLOAD`, `TSTORE`, `BLOBHASH`, `BLOBBASEFEE`) that fail deployment or execution on Aevum.
- **Resolution in Qlear:** `contracts/foundry.toml` pins `solc 0.8.24` with `evm_version = "shanghai"`, and [`tools/check-shanghai.mjs`](tools/check-shanghai.mjs) scans all `18` compiled bytecode blobs in CI to guarantee zero Cancun opcodes.

## 5. `tUSD8` 6-Decimal Units & Order-Bound `EIP-3009` Nonces

- **Observation:** Official `tUSD8` (`0x456569838f1d43009A91ebA4263147Afd7233483`) uses `6` decimals (`1.00 tUSD8 = 1,000,000` base units) and enforces `msg.sender == to` inside `receiveWithAuthorization` (with `ERC-1271` signature verification for smart accounts).
- **Resolution in Qlear:** [`packages/qlear-sdk/src/tusd8.ts`](packages/qlear-sdk/src/tusd8.ts) standardizes `6`-decimal parsing/formatting, and [`contracts/src/QlearHybridTreasury.sol`](contracts/src/QlearHybridTreasury.sol) computes `authorizationNonce(depositId) = keccak256(abi.encode(chainId, treasury, depositId))` so `receiveWithAuthorization` deposits cannot be front-run or replayed across deposit IDs.
