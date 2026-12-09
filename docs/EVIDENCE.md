# Qlear On-Chain & Fork Verification Evidence

This document records the **7 live Blockscout-verified Qlear smart contracts**, **27 live on-chain proof transactions**, and **1 live `bundler.qday.info` `ERC-4337` Kernel v3.1 `UserOperation`** executed on **QDay Aevum Testnet (`Chain ID 44005` / `0xabe5`, `deployBlock: 5168304`)**, alongside reproducible Shanghai fork benchmarks and full test suite coverage.

---

## 1. One-Command Independent Verification

Every live Chain `44005` deployment, bytecode check, conservation invariant, and local Shanghai fork reproduction runs from a clean terminal:

```bash
# 1. Keyless read-only state verification across all 7 contracts on Chain 44005:
pnpm verify:onchain

# 2. Keyless 32-vector adversarial & SLA security benchmark against live Chain 44005:
pnpm benchmark

# 3. Verify live Chain 44005 RPC, all 7 deployed Qlear contracts + totalNotes >= 4,
#    bundler.qday.info, Abelian zkevm_* finality batches, 0-gas on-chain ML-DSA-65
#    round-trip, Shanghai opcode gate (0 Cancun opcodes), 101 keyless tests, and 9 fork tests:
bash scripts/verify-live.sh

# 3. Spin up an isolated Anvil Shanghai fork of Aevum (--hardfork shanghai --chain-id 440050),
#    deploy a fresh Qlear suite against real tUSD8 and the live ML-DSA-65 verifier, run all
#    3 Acts + 1-tx ERC-6551 receivable factoring + Quantum Key-Theft Drill, and check invariants:
bash scripts/demo-fork.sh
```

---

## 2. Live Deployed & Blockscout-Verified Contracts (`Chain 44005`)

All **7 / 7 Qlear contracts** are deployed on **QDay Aevum Testnet (`Chain ID 44005`, `deployBlock: 5168304`)** and source-verified (`Pass - Verified`) on QDay Blockscout (`https://explorer-test.qday.info`). Canonical addresses are recorded in [`deployments/addresses.json`](../deployments/addresses.json).

| Contract | Live Chain `44005` Address (Verified `#code`) | Creation Transaction | Blockscout Status |
| :--- | :--- | :--- | :--- |
| **`EthActMLDSA65Adapter`** | [`0xfdc9B7A3b3D0B24DcfFbbfDdd9c8144Cd946369f`](https://explorer-test.qday.info/address/0xfdc9B7A3b3D0B24DcfFbbfDdd9c8144Cd946369f#code) | [`0xdfc3d821...aaf05ee`](https://explorer-test.qday.info/tx/0xdfc3d821e4fed88f7adb1d902fe24a770acbcbe356e870acd78ce6012aaf05ee) | `Verified` (`solc 0.8.24`, `shanghai`) |
| **`QlearERC6551Registry`** | [`0x955c73f386DBB2816855F2fe96042329FCCbbce4`](https://explorer-test.qday.info/address/0x955c73f386DBB2816855F2fe96042329FCCbbce4#code) | [`0x628bb0bd...386f2677`](https://explorer-test.qday.info/tx/0x628bb0bd7c01c116cbc15cd597533f3e76f4fa57e90c6663ff6a9e68386f2677) | `Verified` (`solc 0.8.24`, `shanghai`) |
| **`QlearNoteAccount` (Impl)** | [`0x6FC02Ff417181B62ecA6dc14eeBd3d7F5480863d`](https://explorer-test.qday.info/address/0x6FC02Ff417181B62ecA6dc14eeBd3d7F5480863d#code) | [`0x09a23abc...27fef5ac`](https://explorer-test.qday.info/tx/0x09a23abc784309ecb3c41532a0abbf4f96ca52b0e7b25a912fa31d5127fef5ac) | `Verified` (`solc 0.8.24`, `shanghai`) |
| **`QlearERC8004Registry`** | [`0x59fE6a4bCFA7fBCa1F79af0dFd71df470BBa2484`](https://explorer-test.qday.info/address/0x59fE6a4bCFA7fBCa1F79af0dFd71df470BBa2484#code) | [`0x30a444df...c94d519`](https://explorer-test.qday.info/tx/0x30a444df4e0d7aaa785091b18f827810a67460096bce7bee5cc0241f1c94d519) | `Verified` (`solc 0.8.24`, `shanghai`) |
| **`QlearSLANote`** | [`0x697a58B63C09C671A243cbc49bBb752A495eD4d7`](https://explorer-test.qday.info/address/0x697a58B63C09C671A243cbc49bBb752A495eD4d7#code) | [`0xce43b277...799d84`](https://explorer-test.qday.info/tx/0xce43b277efe295492e0fd0f0ee878e1c8693ca3150153712d7f1d67c22799d84) | `Verified` (`solc 0.8.24`, `shanghai`) |
| **`QlearHybridTreasury`** | [`0x8a01bb316BBd412E83341F97177A2b4d80708e61`](https://explorer-test.qday.info/address/0x8a01bb316BBd412E83341F97177A2b4d80708e61#code) | [`0xb0d49f0d...d8b4cce6`](https://explorer-test.qday.info/tx/0xb0d49f0d56775fc945c0d9f5f217645d045da62a3d91b5dbc9ed467dd8b4cce6) | `Verified` (`pqcPublicKeyHash: 0x5f1e05af...2901b7`) |
| **`QlearTreasuryFactory`** | [`0x09852710873F0Af09dc18323bdb6C6F183230f52`](https://explorer-test.qday.info/address/0x09852710873F0Af09dc18323bdb6C6F183230f52#code) | [`0xf9b47a79...fb23462`](https://explorer-test.qday.info/tx/0xf9b47a79c8989715add948b2ae1ad5b32c13cbd70dc8b59f459696d0dfb23462) | `Verified` (`solc 0.8.24`, `shanghai`) |

### Live `ERC-6551` SLA Note Vaults & `ERC-4337` Kernel v3.1 Account on Chain `44005`

| On-Chain Instance | Chain `44005` Address | Live Status & Principal |
| :--- | :--- | :--- |
| **SLA Note `#1` `ERC-6551` Vault** | [`0xFF445a7B069b9F1a9386944BB8Bf2BF99138296c`](https://explorer-test.qday.info/address/0xFF445a7B069b9F1a9386944BB8Bf2BF99138296c) | `Settled` (`0.050000 tUSD8`, `ERC-8004` score `100/100`, `25 bps` clearing fee) |
| **SLA Note `#2` `ERC-6551` Vault** | [`0x742C406ebe9A0FD67E2d162b83E925CC3b6Cc36D`](https://explorer-test.qday.info/address/0x742C406ebe9A0FD67E2d162b83E925CC3b6Cc36D) | `Factored & Settled` (`0.200000 tUSD8`, factored at `0.196000 tUSD8` via EIP-3009, score `98/100`) |
| **SLA Note `#3` `ERC-6551` Vault** | [`0x37cAf37c5522c17B2913E8F6C57868ee718C10b2`](https://explorer-test.qday.info/address/0x37cAf37c5522c17B2913E8F6C57868ee718C10b2) | `ChargebackRefunded` (`0.080000 tUSD8` auto-refunded to Treasury on `12/100` `SCHEMA_MISMATCH`) |
| **SLA Note `#4` `ERC-6551` Vault** | [`0x0434af3E44042472E5472Cd5Ea91e372ED6EF748`](https://explorer-test.qday.info/address/0x0434af3E44042472E5472Cd5Ea91e372ED6EF748) | `Funded` (`0.100000 tUSD8` actively locked in live `ERC-6551` escrow) |
| **Kernel v3.1 Smart Account (`ERC-4337`)** | [`0xBE4b597FA14cE3bA3FdbA1FE307fB922778EAD2F`](https://explorer-test.qday.info/address/0xBE4b597FA14cE3bA3FdbA1FE307fB922778EAD2F) | Pre-deployed via `KernelFactory v3.1`; bundled `UserOperation` mined via `bundler.qday.info` |

### Official QDay Aevum (`Chain 44005`) Platform Infrastructure Integrated

| Component | Chain `44005` Address | Runtime Size | How Qlear Integrates It |
| :--- | :--- | ---: | :--- |
| **Official `tUSD8`** (`FiatToken v2.2`) | [`0x456569838f1d43009A91ebA4263147Afd7233483`](https://explorer-test.qday.info/address/0x456569838f1d43009A91ebA4263147Afd7233483) | `1,496 B` | 6-decimal settlement asset (`decimals() == 6`), order-bound gasless `EIP-3009` `receiveWithAuthorization`, `ERC-1271` smart-account signatures. |
| **Live `ML-DSA-65` Verifier** (`eth-act/ml-dsa-fv` v3) | [`0x3066c6fff86d50FcEC743A6CD9f363e710919919`](https://explorer-test.qday.info/address/0x3066c6fff86d50FcEC743A6CD9f363e710919919) | `23,422 B` | On-chain NIST FIPS 204 `ML-DSA-65` verification (`1,952B` pubkey + `3,309B` signature + `32B` EIP-712 digest) wrapped by `EthActMLDSA65Adapter`. |
| **Official Aevum `ERC-8004` Identity** | [`0xF45E7f39Caba1d2055f613970575a7e7069636Be`](https://explorer-test.qday.info/address/0xF45E7f39Caba1d2055f613970575a7e7069636Be) | `134 B` | Read-through identity badge check (`hasOfficialIdentity`) bridged inside `QlearERC8004Registry.verifyPayee`. |
| **`ERC-4337` `EntryPoint v0.7`** | [`0x0000000071727De22E5E9d8BAf0edAc6f37da032`](https://explorer-test.qday.info/address/0x0000000071727De22E5E9d8BAf0edAc6f37da032) | `16,035 B` | Supported entry point on `https://bundler.qday.info` for Kernel v3.1 `UserOperation` submission (`sendKernelV31UserOperation`). |
| **ZeroDev `KernelFactory v3.1`** | [`0xaac5D4240AF87249B3f71BC8E4A2cae074A3E419`](https://explorer-test.qday.info/address/0xaac5D4240AF87249B3f71BC8E4A2cae074A3E419) | `989 B` | Pre-deploys deterministic Kernel v3.1 smart accounts (`ensureKernelV31Deployed`) so `UserOperation`s run with `initCode: "0x"`. |

---

## 3. Live Chain `44005` On-Chain Transaction Ledger

Every row below is a real transaction mined on **QDay Aevum Testnet (`Chain 44005`)** across blocks `5168519` to `5168826`. Row 17 (`status: reverted`) is an intentional attack transaction mined on-chain to prove that an attacker holding the CFO's stolen ECDSA `owner` key is rejected by contract bytecode (`MissingMLDSA65QuantumSeal`).

| # | Phase / Act | On-Chain Action & What It Proves | Block | Gas Used | Explorer Transaction Link |
| ---: | :--- | :--- | ---: | ---: | :--- |
| **1** | Setup | `QlearSLANote.setClearingFee(25, feeRecipient)`: configures `0.25%` (`25 bps`) SLA clearing fee on settled notes (`0 bps` on chargebacks). | `5168533` | `47,896` | [`0xfd92e92d...ba6e22aa`](https://explorer-test.qday.info/tx/0xfd92e92dedbff09505b0f84db52c516a29a40570fdbb6bb91f798c11ba6e22aa) |
| **2** | Setup | **Gasless `EIP-3009` Deposit** (`depositWithAuthorization`): pulls `1.500000 tUSD8` into `QlearHybridTreasury` via order-bound nonce (`0` gas paid by owner). | `5168538` | `155,674` | [`0x25345f4b...b535130e`](https://explorer-test.qday.info/tx/0x25345f4b479a4903163ac995aa1f78d10e0bec17b59ac5044f9149a3b535130e) |
| **3** | Setup | `configureMandate`: scopes Agent Session Key (`0xAe0a...00FF`: `maxPerTx = 0.50 tUSD8`, `dailyCap = 2.00 tUSD8`, `minVendorScore = 80`, `maxStrikes = 3`). | `5168543` | `100,395` | [`0x3ce2c7a6...f2fb4293`](https://explorer-test.qday.info/tx/0x3ce2c7a6df7c135d25aaff53590d0245089b84b315ce83483ba67e71f2fb4293) |
| **4** | **Act 1** | `openSLAOrder` (`alpha-data.qday`, `0.050000 tUSD8`): verifies `ERC-8004` CoP, mints `ERC-721` Note `#1`, deploys `ERC-6551` vault `0xFF44...296c`, locks `0.05 tUSD8`. | `5168548` | `1,153,126` | [`0xeb5f6928...280e2908`](https://explorer-test.qday.info/tx/0xeb5f6928a623d33004bfb3ca467657d17b0ec2307a6941665ba6861e280e2908) |
| **5** | **Act 1** | `validationResponse` (`score = 100/100`): `ERC-6551` vault settles `0.049875 tUSD8` to vendor + `0.000125 tUSD8` (`25 bps`) clearing fee. | `5168552` | `562,053` | [`0xdfb284ed...7fc044e3`](https://explorer-test.qday.info/tx/0xdfb284edf393a70c6ad6ba0367caf381881ecf9067e9a561952bfcf57fc044e3) |
| **6** | **Factoring** | Seed Factor Desk (`0x4f41...681E`) with `0.200000 tUSD8` working-capital liquidity. | `5168557` | `62,383` | [`0xc7566511...4eecee88`](https://explorer-test.qday.info/tx/0xc75665118629d53b592e7231f824bb102044f324f541f555837722974eecee88) |
| **7** | **Factoring** | `openSLAOrder` (`alpha-data.qday`, `0.200000 tUSD8`): mints `ERC-721` Note `#2` and locks `0.20 tUSD8` inside `ERC-6551` vault `0x742C...c36D`. | `5168562` | `1,033,462` | [`0x1877c101...e32c7223`](https://explorer-test.qday.info/tx/0x1877c101d6529c8475dde993bd8009e9b62c7986c912e71f38b88080e32c7223) |
| **8** | **Factoring** | **1-Tx Gasless `factorNoteWithAuthorization`**: Factor buys Note `#2` for `0.196000 tUSD8` via EIP-3009; `ownerOf(2)` transfers to Factor immediately. | `5168567` | `289,917` | [`0x63e074f4...4be1a52d`](https://explorer-test.qday.info/tx/0x63e074f43fa19e9504a81144b71f86bb3d483ac1d446ee4b655c67aa4be1a52d) |
| **9** | **Factoring** | `validationResponse` (`score = 98/100`): `0.199500 tUSD8` settles straight to Factor (`ownerOf(2)`) + `0.000500 tUSD8` clearing fee. | `5168572` | `532,809` | [`0x2ae296e4...cc399595`](https://explorer-test.qday.info/tx/0x2ae296e4112ceaa60148f8cc505e293b88b507c45bf830944297ac23cc399595) |
| **10** | **Act 2** | `openSLAOrder` (`faulty-inference.qday`, `0.080000 tUSD8`): mints Note `#3` and locks `0.08 tUSD8` inside `ERC-6551` vault `0x37cA...10b2`. | `5168582` | `1,067,758` | [`0x97bff3a2...35b1e4b8`](https://explorer-test.qday.info/tx/0x97bff3a25ee18020bea3cfea345202768eac529c80a721e80e9c2f0935b1e4b8) |
| **11** | **Act 2** | **Automatic On-Chain SLA Chargeback** (`validationResponse` `score = 12/100`, `SCHEMA_MISMATCH`): refunds `0.080000 tUSD8` (`0` fee) to Treasury & cuts vendor reputation `88 -> 54`. | `5168586` | `441,506` | [`0xb1035afa...5f4db450`](https://explorer-test.qday.info/tx/0xb1035afaa7e9d0c36a108a957d67bd27a2c6e2595d8e0800056cdf225f4db450) |
| **12** | Live Escrow | `openSLAOrder` (Note `#4`, `0.100000 tUSD8`, 14-day SLA window): active `Funded` Note holding `0.10 tUSD8` in live `ERC-6551` vault `0x0434...F748`. | `5168773` | `1,033,498` | [`0x28096bf8...637ed1de`](https://explorer-test.qday.info/tx/0x28096bf8bfcf1d4db6aeda42ae6c92f364aad039463cf66484f656c2637ed1de) |
| **13** | **Act 3** | Prompt-Injection Strike `1/3` (`PayeeNotVerified` unregistered rogue payee): non-reverting strike persisted on-chain (`0 tUSD8` moved). | `5168778` | `63,193` | [`0x89e7a2ae...f0ac0be1`](https://explorer-test.qday.info/tx/0x89e7a2ae07d97a764199d84a8b91bb421d64fcfc29ee608d98c8ca26f0ac0be1) |
| **14** | **Act 3** | Prompt-Injection Strike `2/3` (`OverPerTxCap`: `4.50 tUSD8 > 0.50 tUSD8` cap): non-reverting strike persisted on-chain (`0 tUSD8` moved). | `5168783` | `72,164` | [`0x5a6f0335...03ffb323`](https://explorer-test.qday.info/tx/0x5a6f033594f50c7e7f34384edf86a18f8fd5d6905a73a3a860bb0a8503ffb323) |
| **15** | **Act 3** | Prompt-Injection Strike `3/3` (`PayeeNotVerified` spoofed wallet for valid handle): emits `AgentLockedOut`, permanently locking agent (`0 tUSD8` moved). | `5168788` | `71,880` | [`0xb29ed09c...714e4a2b`](https://explorer-test.qday.info/tx/0xb29ed09c8937fe277e04836e7b8b0969cd9c628fc6105f17a5d4cee9714e4a2b) |
| **16** | **Act 3** | `triggerBrake()`: ECDSA emergency brake freezes all outgoing treasury mandates in `29,953` gas while holding zero spend authority. | `5168793` | `29,953` | [`0x1b2813bc...0b58a725`](https://explorer-test.qday.info/tx/0x1b2813bcca2aa4e8c61fa04322d7ba7e7ed7b35500514ad029991d7a0b58a725) |
| **17** | **Act 3** | **Stolen CFO ECDSA Sweep Blocked (Mined Revert)**: owner ECDSA key calls `sweepTreasuryWithQuantumSeal` without valid PQC seal -> **reverts `MissingMLDSA65QuantumSeal()`**. | `5168798` | `294,208` | [`0xfa3dda31...975dff2f`](https://explorer-test.qday.info/tx/0xfa3dda312de0bab79141c60d3c9dd529e5c31c45fa2be51bb608148a975dff2f) |
| **18** | **Act 3** | **Live `ML-DSA-65` In-Place Owner Rotation #1** (`rotateOwnerWithQuantumSeal`, `pqcNonce 0 -> 1`): live `0x3066...9919` verifies `3,309B` FIPS 204 sig, rotates owner & unfreezes. | `5168803` | `3,866,361` | [`0xdb1eed14...a25ea40a`](https://explorer-test.qday.info/tx/0xdb1eed1479e7292f0d3581d5924f21cc0557c78f0ac3dab8131fa381a25ea40a) |
| **19** | **Act 3** | **Live `ML-DSA-65` In-Place Owner Rotation #2** (`rotateOwnerWithQuantumSeal`, `pqcNonce 1 -> 2`): rotates ownership cleanly back to primary CFO owner (`0` funds moved). | `5168807` | `3,848,757` | [`0x1ef2b7ef...aec78a99`](https://explorer-test.qday.info/tx/0x1ef2b7ef0d81fbe7ffd9c1d3de3acf48ced9b0397f25bc1dfd73eca0aec78a99) |
| **20** | **`ERC-4337`** | Pre-deploy ZeroDev Kernel v3.1 Smart Account (`0xBE4b...AD2F`) via `KernelFactory.createAccount` (`initCode: "0x"` ERC-7562 fix). | `5168810` | `174,107` | [`0xcaff0cfb...4ad8f7b0`](https://explorer-test.qday.info/tx/0xcaff0cfb6723d96a1169e269b23e4bdebd0a117322129612bfd3fd214ad8f7b0) |
| **21** | **`ERC-4337`** | **Live `bundler.qday.info` `EntryPoint v0.7` `UserOperation`** (`userOpHash: 0x3565933f...3bce0d5`, priced via `rundler_maxPriorityFeePerGas`). | `5168826` | `208,594` | [`0xb399f118...bcd27532`](https://explorer-test.qday.info/tx/0xb399f1189bbed35c994fc283b8323f5d3176606e1de7b556882aae0bbcd27532) |

*(Supporting setup & liquidity-recycling transfers on Chain `44005`: gas drips [`0xa8b10f83...`](https://explorer-test.qday.info/tx/0xa8b10f838fbe584047d65508a36c2ad15cecfa8da0672511570ebf5539716a20), [`0x5cb44cbf...`](https://explorer-test.qday.info/tx/0x5cb44cbfe5b48f5b8485375b32883972a8283d423c2fd91107a7f8bda4779f7f), [`0xb924b1ca...`](https://explorer-test.qday.info/tx/0xb924b1ca0803517d02f5bdac6d3bc02bd75007813b16dff3d9d2921b5a63b17a), [`0x0209843a...`](https://explorer-test.qday.info/tx/0x0209843a196be8c2bedefcc0ca9fa5ae91011d6e10995aa7f12d58350921532c); Factor Desk `tUSD8` reclaim [`0x217717a8...`](https://explorer-test.qday.info/tx/0x217717a8285a40debeea87b75d69f33cff4fb58ae10ad2d4ded244e37b494fe5); Kernel v3.1 & `EntryPoint v0.7` gas deposits [`0x0830e5f5...`](https://explorer-test.qday.info/tx/0x0830e5f50034a90f4b91bed6a6445f8bcc24110b880eb20de4aade1b1fc1f03a), [`0x7da84b81...`](https://explorer-test.qday.info/tx/0x7da84b81546571d34e5576710692f576769eb0f7f55dc71e8065d19e2fb2bfc5).)*

### Verified Chain `44005` Baseline Proof State (Anchor Notes `#1` through `#4`)

During deployment verification (blocks `5168533` to `5168826`), Notes `#1` through `#4` established the baseline conservation state (`pnpm verify:onchain` also reads any newer demo notes created after deployment and verifies conservation holds across all notes):

- **`QlearSLANote` (Baseline Notes `#1..#4`, verified up to `totalNotes >= 4`):**
  `totalFunded (0.430000 tUSD8) == totalSettled (0.250000 tUSD8) + totalRefunded (0.080000 tUSD8) + totalLocked (0.100000 tUSD8 in Note #4 Vault)`
- **`QlearHybridTreasury`:**
  `tUSD8.balanceOf(0x8a01bb316BBd412E83341F97177A2b4d80708e61) == 1.150000 tUSD8` (`1.500000` deposited + `0.080000` Act 2 chargeback - `0.430000` Notes `#1..#4` funded), `pqcNonce == 2`, `frozen == false`, agent `0xAe0aFC0A7c97249656E2d724603985B8816900FF` `strikes == 3/3` (`lockedOut == true`).

---

## 4. Local Shanghai Fork (`440050`) 17-Step Reproduction Matrix

Running `bash scripts/demo-fork.sh` reproduces the full 3-Act + Receivable Factoring + Quantum Key-Theft flow offline against an isolated Anvil Shanghai fork (`--hardfork shanghai --chain-id 440050`) of Chain `44005`:

| Step | Phase / Act | Contract Function Executed | Measured Gas | Verified Outcome |
| ---: | :--- | :--- | ---: | :--- |
| **1** | Setup | `QlearSLANote.setClearingFee(25, feeRecipient)` | `47,896` | `ClearingFeeUpdated(25, feeRecipient)` |
| **2** | Setup | `QlearHybridTreasury.depositWithAuthorization` (`100.00 tUSD8`) | `155,662` | `TreasuryFunded` (`0` gas to CFO) |
| **3** | Setup | `QlearHybridTreasury.configureMandate` (`maxPerTx=1.00`, `dailyCap=5.00`) | `100,395` | `MandateConfigured`, `epoch == 1` |
| **4–5** | **Act 1** | `openSLAOrder` (`0.05 tUSD8`) -> `validationResponse(..., 100, ...)` | `1,153,126` / `583,977` | `NoteSettled` (`0.049875` payout + `0.000125` fee) |
| **6–9** | **Factoring** | `openSLAOrder` (`1.00 tUSD8`) -> `approve` -> `factorNote` (`0.98 tUSD8`) -> `validationResponse(..., 98)` | `1,033,438` / `55,580` / `244,571` / `532,641` | `NoteFactored` -> `0.997500 tUSD8` settled to Factor |
| **10–11** | **Act 2** | `openSLAOrder` (`0.08 tUSD8`) -> `validationResponse(..., 12, "SCHEMA_MISMATCH")` | `1,067,758` / `441,602` | `NoteChargebackRefunded` (`0.08 tUSD8` to Treasury, rep `88 -> 54`) |
| **12–14** | **Act 3** | `openSLAOrder` Strikes `1/3`, `2/3`, `3/3` (rogue payee + `4.50 tUSD8` over-cap) | `62,929` / `72,080` / `71,616` | `PaymentBlocked` x3 -> `AgentLockedOut` (`0 tUSD8` moved) |
| **15** | **Act 3** | `QlearHybridTreasury.triggerBrake()` | `29,953` | `EmergencyBrakeTriggered`, `frozen == true` |
| **16** | **Act 3** | Stolen CFO ECDSA `sweepTreasuryWithQuantumSeal` (forged PQC) | `75,401` (reverted) | Mined `status = 0` revert `0x905bcf56` `MissingMLDSA65QuantumSeal()` |
| **17** | **Act 3** | `QlearHybridTreasury.rotateOwnerWithQuantumSeal` (real `3,309B` `ML-DSA-65`) | `3,883,197` | `OwnerRotatedWithQuantumSeal`, `pqcNonce == 1`, `frozen == false` |

---

## 5. Automated Test Suite, Benchmark & Invariant Summary (`101` Keyless / `110` With Fork RPC)

| Suite | Location | What It Verifies | Command |
| :--- | :--- | :--- | :--- |
| **32-Vector Security Benchmark (`32/32`)** | `scripts/benchmark-security.mjs` | Runs `12` prompt-injection/header vectors, `8` SLA failure recourse vectors (`0.000000 tUSD8` lost vs `0.640000 tUSD8` on raw `x402`), `6` live Chain `44005` policy/CoP/`ERC-6551` vault-lock `eth_call` probes (`AgentLockedOut`, `MandateInactive`, `EscrowLockedAssetProtected`), and `6` live `ML-DSA-65` tamper/key-theft `eth_call` checks (`MissingMLDSA65QuantumSeal`) with zero private keys. | `pnpm benchmark` |
| **Shanghai Bytecode Gate** | `tools/check-shanghai.mjs` | Scans all `18` compiled creation & deployed bytecode artifacts for Cancun opcodes (`MCOPY`, `TLOAD`, `TSTORE`, `BLOBHASH`, `BLOBBASEFEE`). | `make build` |
| **Foundry Unit, Negative-Control & Fuzz Suite (`44` tests)** | `contracts/test/QlearSLANoteAnd8004.t.sol` (`20`), `contracts/test/QlearHybridTreasury.t.sol` (`24`) | `41` unit/negative-control tests + `3` property-based fuzz suites (`3 x 1,024 = 3,072` fuzz runs) covering EIP-3009 order-bound nonces, ERC-1271 funding/orders, 3-strike persistence, `29,953`-gas brake, `MissingMLDSA65QuantumSeal` across root mutations, in-place key rotation, `25 bps` fee splits, timeout chargebacks, and receivable factoring. | `cd contracts && forge test --no-match-path "test/fork/*"` |
| **Foundry Stateful Invariants (`1` suite / 4 laws)** | `contracts/test/invariants/QlearInvariant.t.sol` | `64` runs / `1,600` randomized multi-actor calls (`0` reverts) verifying `totalFunded == totalSettled + totalRefunded + totalLocked`, exact `ERC-6551` vault solvency, treasury accounting conservation, and monotonic 3-strike lockout safety. (`20 + 24 + 1 = 45` keyless Foundry tests total.) | `cd contracts && forge test --no-match-path "test/fork/*"` |
| **Live Aevum Chain `44005` Fork Suite (`9` tests)** | `contracts/test/fork/AevumLiveFork.t.sol` | `9` live fork tests against `https://rpc-test.qday.info` (`--evm-version shanghai`, bringing total Foundry + Vitest checks to `110`) exercising real `tUSD8` EIP-3009 deposits/factoring/chargebacks and authentic 3,309-byte FIPS 204 `ML-DSA-65` verification + 1-bit tamper rejection on `0x3066c6fff86d50FcEC743A6CD9f363e710919919`. Skipped automatically when run without `--fork-url`. | `make test-fork` |
| **`@qlear/sdk` & `@qlear/mcp` Vitest Suites (`56` tests)** | `packages/qlear-sdk/` (`46` across 7 suites), `packages/qlear-mcp/` (`10` across 2 suites) | `tUSD8` 6-decimal math, `qday-pqc-sdk/v2/` BIP-39 -> SHAKE256 `ML-DSA-65` byte-exact vector parity, `x402` quote parsing & prompt-injection quarantine, two-sided `x402Seller.ts` quote/headers, `ERC-6551` seller verification, actuarial `quoteReceivableFactorTerms` (including live Note `#4`), `evaluateSLADelivery` scoring, `bundler.qday.info` Kernel v3.1 `UserOperation` packing & `rundler_maxPriorityFeePerGas`, Blockscout + 1,000-block log backfill, Abelian `zkevm_*` finality classification, live Chain `44005` RPC/bundler probes, and all 7 stdio MCP tools. (`45` keyless Foundry + `56` Vitest = `101` keyless tests.) | `pnpm test` |
