# Keyless On-Chain Verification (Chain 44005)

Verify all 7 deployed Qlear contracts, `ERC-6551` SLA Note vault balances, `QlearHybridTreasury` post-quantum state, `EthActMLDSA65Adapter`, and Abelian ZK finality watermarks directly against **QDay Aevum Testnet (`Chain ID 44005`)** with zero private keys or wallet setup.

## 1. One-Command Read-Only Verification (`pnpm verify:onchain`)

```bash
pnpm install
pnpm verify:onchain
```

`scripts/verify-onchain.mjs` queries `https://rpc-test.qday.info` via `viem` using addresses from `deployments/addresses.json` and checks:

1. `eth_chainId` (`44005`), latest L2 block height, `zkevm_virtualBatchNumber`, and `zkevm_verifiedBatchNumber`.
2. Non-empty runtime bytecode for all 7 deployed Qlear contracts.
3. `QlearSLANote` conservation (`totalFunded == totalSettled + totalRefunded + totalLocked`) plus Notes `#1` through `#4` statuses and live `tUSD8` balances inside each Note's deterministic `ERC-6551` vault.
4. `QlearHybridTreasury` `tUSD8` balance, `owner`, `brakeKey`, `frozen`, `pqcPublicKeyHash`, `pqcNonce`, `pqcVerifier`, and cumulative flow counters.
5. `EthActMLDSA65Adapter.rawVerifier()` binding to `0x3066c6fff86d50FcEC743A6CD9f363e710919919` (`23,422` bytes) and `verify()` rejection on empty proofs.

For the full 32-vector keyless adversarial and SLA security benchmark (`12` prompt-injection/header vectors, `8` SLA delivery failures, `6` live Chain `44005` policy/CoP/`ERC-6551` vault-lock `eth_call` checks, and `6` live `ML-DSA-65` tamper/key-theft `eth_call` checks; `--json` supported):

```bash
pnpm --filter @qlear/sdk build && pnpm --filter @qlear/mcp build
pnpm benchmark
```

For the full verification run (live `EthActMLDSA65Verifier` 0-gas `eth_call` round-trip, `bundler.qday.info` probe, Shanghai bytecode scan, `45` keyless Foundry tests + `9` fork tests + `56` Vitest tests = `110` total), run `bash scripts/verify-live.sh`.

---

## 2. Direct `cast` Commands (Copy-Paste)

Requires Foundry `cast` and public RPC `https://rpc-test.qday.info`:

```bash
export RPC="https://rpc-test.qday.info"
```

### Verify Deployed Bytecode for All 7 Qlear Contracts

```bash
for addr in \
  0xfdc9B7A3b3D0B24DcfFbbfDdd9c8144Cd946369f \
  0x955c73f386DBB2816855F2fe96042329FCCbbce4 \
  0x6FC02Ff417181B62ecA6dc14eeBd3d7F5480863d \
  0x59fE6a4bCFA7fBCa1F79af0dFd71df470BBa2484 \
  0x697a58B63C09C671A243cbc49bBb752A495eD4d7 \
  0x8a01bb316BBd412E83341F97177A2b4d80708e61 \
  0x09852710873F0Af09dc18323bdb6C6F183230f52
do
  printf "%s -> %s chars\n" "$addr" "$(cast code "$addr" --rpc-url "$RPC" | wc -c)"
done
```

### Read `QlearSLANote` Totals and Notes #1..#4 Vault Balances

```bash
# Total notes and protocol escrow conservation totals (6-decimal tUSD8 raw units)
cast call 0x697a58B63C09C671A243cbc49bBb752A495eD4d7 "totalNotes()(uint256)" --rpc-url "$RPC"
cast call 0x697a58B63C09C671A243cbc49bBb752A495eD4d7 "totalFunded()(uint256)" --rpc-url "$RPC"
cast call 0x697a58B63C09C671A243cbc49bBb752A495eD4d7 "totalSettled()(uint256)" --rpc-url "$RPC"
cast call 0x697a58B63C09C671A243cbc49bBb752A495eD4d7 "totalRefunded()(uint256)" --rpc-url "$RPC"
cast call 0x697a58B63C09C671A243cbc49bBb752A495eD4d7 "totalLocked()(uint256)" --rpc-url "$RPC"

# Note #1..#4 full struct (status enum: 1 = Funded, 2 = Settled, 3 = ChargebackRefunded)
for id in 1 2 3 4; do
  echo "=== Note #$id ==="
  cast call 0x697a58B63C09C671A243cbc49bBb752A495eD4d7 \
    "getNote(uint256)((uint256,bytes32,address,address,address,uint256,string,address,address,uint256,uint8,uint8,uint64,uint64,uint64,bytes32,bytes32,bytes32,uint8,bool,address,uint256))" \
    "$id" --rpc-url "$RPC"
  vault=$(cast call 0x697a58B63C09C671A243cbc49bBb752A495eD4d7 "vaultOf(uint256)(address)" "$id" --rpc-url "$RPC")
  echo "Vault: $vault | Locked: $(cast call 0x697a58B63C09C671A243cbc49bBb752A495eD4d7 "isEscrowLocked(uint256)(bool)" "$id" --rpc-url "$RPC")"
  echo "Vault tUSD8 balance (6 decimals): $(cast call 0x456569838f1d43009A91ebA4263147Afd7233483 "balanceOf(address)(uint256)" "$vault" --rpc-url "$RPC")"
done
```

### Read `QlearHybridTreasury`, `QlearERC8004Registry`, `QlearTreasuryFactory`, and `EthActMLDSA65Adapter`

```bash
# QlearHybridTreasury PQC state and reserve balance
cast call 0x8a01bb316BBd412E83341F97177A2b4d80708e61 "pqcPublicKeyHash()(bytes32)" --rpc-url "$RPC"
cast call 0x8a01bb316BBd412E83341F97177A2b4d80708e61 "pqcNonce()(uint256)" --rpc-url "$RPC"
cast call 0x8a01bb316BBd412E83341F97177A2b4d80708e61 "frozen()(bool)" --rpc-url "$RPC"
cast call 0x456569838f1d43009A91ebA4263147Afd7233483 "balanceOf(address)(uint256)" 0x8a01bb316BBd412E83341F97177A2b4d80708e61 --rpc-url "$RPC"

# EthActMLDSA65Adapter binding to live eth-act/ml-dsa-fv v3
cast call 0xfdc9B7A3b3D0B24DcfFbbfDdd9c8144Cd946369f "rawVerifier()(address)" --rpc-url "$RPC"

# QlearERC8004Registry and QlearTreasuryFactory counts
cast call 0x59fE6a4bCFA7fBCa1F79af0dFd71df470BBa2484 "totalAgents()(uint256)" --rpc-url "$RPC"
cast call 0x09852710873F0Af09dc18323bdb6C6F183230f52 "totalTreasuries()(uint256)" --rpc-url "$RPC"
```

### Read Abelian Post-Quantum L1 Finality Batch

```bash
cast rpc zkevm_verifiedBatchNumber --rpc-url "$RPC"
cast rpc zkevm_virtualBatchNumber --rpc-url "$RPC"
```
