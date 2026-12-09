<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/banner-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="assets/banner-light.svg">
  <img alt="Qlear: programmable SLA clearing notes and quantum-sealed treasuries on QDay Aevum" src="assets/banner-light.svg" width="100%">
</picture>

<br>

[![CI](https://github.com/Sreejesh06/qlear/actions/workflows/ci.yml/badge.svg)](https://github.com/Sreejesh06/qlear/actions/workflows/ci.yml)
[![Live Demo](https://img.shields.io/badge/Live_Demo-qlear--one.vercel.app-6EE763.svg)](https://qlear-one.vercel.app)
[![Chain 44005](https://img.shields.io/badge/Chain_44005-7%2F7_Verified-5C6CF6.svg)](#live-contracts-chain-44005)
[![License: MIT](https://img.shields.io/badge/license-MIT-18181B.svg)](LICENSE)
[![Node 22+](https://img.shields.io/badge/node-22%2B-4B4A52.svg)](package.json)
[![Foundry Shanghai](https://img.shields.io/badge/foundry-shanghai_evm-5C6CF6.svg)](contracts/foundry.toml)
[![MCP Server](https://img.shields.io/badge/MCP-%40qlear%2Fmcp-4B4A52.svg)](#sdk-http-x402-api-and-mcp)
[![PQC](https://img.shields.io/badge/PQC-FIPS_204_ML--DSA--65-7C3AED.svg)](contracts/src/pqc/EthActMLDSA65Adapter.sol)

<p>
  <a href="#quickstart"><strong>Quickstart</strong></a> ·
  <a href="#live-contracts-chain-44005"><strong>Live Contracts</strong></a> ·
  <a href="#architecture"><strong>Architecture</strong></a> ·
  <a href="#sdk-http-x402-api-and-mcp"><strong>SDK &amp; MCP</strong></a> ·
  <a href="#unit-economics"><strong>Economics</strong></a> ·
  <a href="JUDGING.md"><strong>Judging</strong></a> ·
  <a href="SECURITY.md"><strong>Security</strong></a>
</p>

</div>

**Qlear** is a programmable escrow and treasury clearing layer for `tUSD8` and HTTP `x402` agent payments on **QDay Aevum (`Chain ID 44005`)**. Standard stablecoin transfers settle irreversibly on receipt, leaving buyers with no chargeback path when a paid API drops malformed JSON or misses an SLA, while holding working capital behind a single ECDSA key exposes the entire balance to phishing today and quantum key recovery later.

Qlear locks each `tUSD8` order inside a deterministic `ERC-6551` Token-Bound SLA Note Vault, releases or refunds principal automatically through the `ERC-8004` Validation Registry, supports 1-transaction supplier receivable factoring, and protects treasury root actions behind scoped agent mandates plus a **NIST FIPS 204 `ML-DSA-65`** lattice seal.

- **Live Web App:** **[https://qlear-one.vercel.app](https://qlear-one.vercel.app)** (`Try 1-Click Live Demo`, `Run Live 3-Step Demo`, `Proof Card (.svg)` / `Copy Audit JSON`, Chapter 3 `Key Leak Today` / `Quantum Era` + `Verify Live`, `#attack-lab` adversarial playground, `/notes` invoice cashout, and `/developers` live `ML-DSA-65` verifier on Chain `44005`)
- **Keyless On-Chain Verification:** [`VERIFY.md`](VERIFY.md) (`pnpm verify:onchain` + copy-paste `cast call` commands with zero private keys)
- **Judge Rubric & Evidence Map:** [`JUDGING.md`](JUDGING.md) (1-to-1 guide across all 7 criteria with file, test, and verification links)
- **Protocol Architecture & State Machines:** [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)
- **Threat Model & 14 Attack Scenarios:** [`docs/THREAT_MODEL.md`](docs/THREAT_MODEL.md)
- **On-Chain & Fork Verification Pack:** [`docs/EVIDENCE.md`](docs/EVIDENCE.md)

---

## Verify in 60 Seconds

| Check | Command or URL | Private Keys? | What It Proves |
| :--- | :--- | :--- | :--- |
| **Interactive Console** | **[qlear-one.vercel.app](https://qlear-one.vercel.app)** | None | Click **Try 1-Click Live Demo** -> **Run Live 3-Step Demo** for live Chain `44005` escrow, `12/100` chargeback, 3-strike lockout, **Proof Card (.svg)**, and `#attack-lab`. |
| **Keyless RPC Audit** | `pnpm install && pnpm verify:onchain` | None | Reads all 7 Qlear contract bytecodes, Notes `#1..#4` `ERC-6551` vault `tUSD8` balances, `QlearHybridTreasury` PQC state, `EthActMLDSA65Adapter`, and `zkevm_verifiedBatchNumber`. |
| **32-Vector Security Benchmark** | `pnpm benchmark` | None | Runs 32 keyless vectors across prompt-injection quarantine, SLA breach scoring, live Chain `44005` policy/CoP/`ERC-6551` vault locks, and `ML-DSA-65` tamper checks (`32/32` enforced, `0.000000 tUSD8` lost). |
| **Full Live & Test Gate** | `bash scripts/verify-live.sh` | None | Live `rpc-test.qday.info` + `bundler.qday.info` probe, 0-gas `ML-DSA-65` `eth_call`, `0` Cancun opcodes, `45` keyless Foundry tests + `9` live fork tests + `56` Vitest tests (`110` total). |
| **Isolated Shanghai Fork** | `bash scripts/demo-fork.sh` | Local Anvil only | Runs all 17 E2E transactions against live `tUSD8` and `0x3066...9919` on `--hardfork shanghai --chain-id 440050` with invariant assertions. |

---

## Why Qlear: Four Architectural Novelties Beyond Pre-Spend Caps

| Capability | Static Pre-Spend Cap Wallets (`T = 0` only) | Pooled Escrow Contracts | Qlear (`ERC-6551` + `ERC-8004` + `ML-DSA-65` Two-Plane Clearinghouse) |
| :--- | :--- | :--- | :--- |
| **Post-spend API breach recourse** | None; `tUSD8` settles irreversibly even on HTTP 502 or broken JSON | Shared pool accounting with custom per-integration dispute hooks | Automatic same-block `tUSD8` chargeback when `ERC-8004` `score < minValidationScore` or `claimTimeoutChargeback()` expires |
| **Pre-settlement `ERC-6551` receivable factoring** | None; funds leave buyer only on direct transfer | Escrowed balances sit locked and non-transferable until payout | 1-tx `factorNote` / EIP-3009 `factorNoteWithAuthorization` transfers `ERC-721` Note ownership with deterministic actuarial pricing via `quoteReceivableFactorTerms` |
| **Buyer chargeback retention after factoring** | Not applicable | Buyer loses refund protection or shares pool counterparty risk | Locked `tUSD8` remains inside each Note's `ERC-6551` vault (`EscrowLockedAssetProtected` blocks vendor/factor withdrawal), so failed SLAs still refund 100% to the buyer |
| **Non-reverting 3-strike forensics** | Reverting policy checks discard state and permit infinite probing | No per-agent on-chain strike ledger | `openSLAOrder` commits `m.strikes += 1` + `PaymentBlocked` with `0 tUSD8` moved and locks the agent permanently at strike 3 (`AgentLockedOut`) |
| **`ML-DSA-65` in-place ECDSA key rotation** | Single ECDSA owner key; compromise drains vault | ECDSA multisig rotation or full asset migration to a new vault | `3,309B` NIST FIPS 204 `ML-DSA-65` seal rotates compromised ECDSA `owner` and `brakeKey` in place (`rotateOwnerWithQuantumSeal`) without moving `tUSD8` or open Notes |

---

## Live Console Views

| Home & 3-Act Escrow Console (`/`) | Invoices & Early Cashout (`/notes`) |
| :---: | :---: |
| [![Qlear hero console and vault reserve on /](assets/screens/hero-console.png)](https://qlear-one.vercel.app) | [![Self-custodying ERC-6551 invoices and cashout pool on /notes](assets/screens/invoices-vaults.png)](https://qlear-one.vercel.app/notes) |
| **Treasury Vault & Quantum Lock (`/treasury`)** | **Developers & Live `ML-DSA-65` Verifier (`/developers`)** |
| [![Vault spend limits and ML-DSA-65 recovery on /treasury](assets/screens/quantum-treasury.png)](https://qlear-one.vercel.app/treasury) | [![Live FIPS 204 ML-DSA-65 tamper test on /developers](assets/screens/developer-verifier.png)](https://qlear-one.vercel.app/developers) |

---

## Live Contracts (Chain 44005)

All **7/7 Qlear smart contracts** are deployed live on **QDay Aevum Testnet (`Chain ID 44005`, `deployBlock: 5168304`)** and source-verified (`Pass - Verified`) on QDay Blockscout:

| Contract | Live Chain `44005` Address (Verified `#code`) | Creation Transaction | Role |
| :--- | :--- | :--- | :--- |
| **`QlearHybridTreasury`** | [`0x8a01bb316BBd412E83341F97177A2b4d80708e61`](https://explorer-test.qday.info/address/0x8a01bb316BBd412E83341F97177A2b4d80708e61#code) | [`0xb0d49f0d...d8b4cce6`](https://explorer-test.qday.info/tx/0xb0d49f0d56775fc945c0d9f5f217645d045da62a3d91b5dbc9ed467dd8b4cce6) | Scoped agent mandates, non-reverting 3-strike lockout, `29,953`-gas brake, `ML-DSA-65` root seal (`pqcPublicKeyHash: 0x5f1e05af...2901b7`) |
| **`QlearSLANote`** | [`0x697a58B63C09C671A243cbc49bBb752A495eD4d7`](https://explorer-test.qday.info/address/0x697a58B63C09C671A243cbc49bBb752A495eD4d7#code) | [`0xce43b277...799d84`](https://explorer-test.qday.info/tx/0xce43b277efe295492e0fd0f0ee878e1c8693ca3150153712d7f1d67c22799d84) | `ERC-721` SLA Clearing Notes, deterministic `ERC-6551` escrow vaults, 1-tx `factorNote` / `factorNoteWithAuthorization`, `25 bps` fee |
| **`QlearERC8004Registry`** | [`0x59fE6a4bCFA7fBCa1F79af0dFd71df470BBa2484`](https://explorer-test.qday.info/address/0x59fE6a4bCFA7fBCa1F79af0dFd71df470BBa2484#code) | [`0x30a444df...c94d519`](https://explorer-test.qday.info/tx/0x30a444df4e0d7aaa785091b18f827810a67460096bce7bee5cc0241f1c94d519) | Confirmation of Payee + Official `ERC-8004` (`0xF45E...36Be`) bridge, Reputation, `validationRequest` / `validationResponse` (`0..100`) |
| **`QlearERC6551Registry`** | [`0x955c73f386DBB2816855F2fe96042329FCCbbce4`](https://explorer-test.qday.info/address/0x955c73f386DBB2816855F2fe96042329FCCbbce4#code) | [`0x628bb0bd...386f2677`](https://explorer-test.qday.info/tx/0x628bb0bd7c01c116cbc15cd597533f3e76f4fa57e90c6663ff6a9e68386f2677) | Shanghai-safe `CREATE2` registry deploying deterministic 173-byte `ERC-6551` Note Vaults |
| **`QlearNoteAccount` (Impl)** | [`0x6FC02Ff417181B62ecA6dc14eeBd3d7F5480863d`](https://explorer-test.qday.info/address/0x6FC02Ff417181B62ecA6dc14eeBd3d7F5480863d#code) | [`0x09a23abc...27fef5ac`](https://explorer-test.qday.info/tx/0x09a23abc784309ecb3c41532a0abbf4f96ca52b0e7b25a912fa31d5127fef5ac) | `ERC-6551` Token-Bound Vault implementation (`EscrowLockedAssetProtected` + append-only `HistoryEntry[]` audit trail) |
| **`EthActMLDSA65Adapter`** | [`0xfdc9B7A3b3D0B24DcfFbbfDdd9c8144Cd946369f`](https://explorer-test.qday.info/address/0xfdc9B7A3b3D0B24DcfFbbfDdd9c8144Cd946369f#code) | [`0xdfc3d821...aaf05ee`](https://explorer-test.qday.info/tx/0xdfc3d821e4fed88f7adb1d902fe24a770acbcbe356e870acd78ce6012aaf05ee) | Crypto-agile `IPQCVerifier` binding live `eth-act/ml-dsa-fv` v3 (`0x3066c6fff86d50FcEC743A6CD9f363e710919919`) |
| **`QlearTreasuryFactory`** | [`0x09852710873F0Af09dc18323bdb6C6F183230f52`](https://explorer-test.qday.info/address/0x09852710873F0Af09dc18323bdb6C6F183230f52#code) | [`0xf9b47a79...fb23462`](https://explorer-test.qday.info/tx/0xf9b47a79c8989715add948b2ae1ad5b32c13cbd70dc8b59f459696d0dfb23462) | 1-tx factory deploying isolated treasuries for browser sessions and enterprise accounts |

### On-Chain Transaction Ledger

Full 27-transaction and `ERC-4337` bundler audit trail: [`docs/EVIDENCE.md`](docs/EVIDENCE.md).

| Proof Milestone | Live Chain `44005` Transaction | Gas Used | Verified On-Chain Outcome |
| :--- | :--- | ---: | :--- |
| **Gasless `EIP-3009` Treasury Deposit** | [`0x25345f4b...b535130e`](https://explorer-test.qday.info/tx/0x25345f4b479a4903163ac995aa1f78d10e0bec17b59ac5044f9149a3b535130e) | `155,674` | `1.500000 tUSD8` pulled via order-bound `receiveWithAuthorization` (`0` gas to owner); mandate configured in [`0x3ce2c7a6...f2fb4293`](https://explorer-test.qday.info/tx/0x3ce2c7a6df7c135d25aaff53590d0245089b84b315ce83483ba67e71f2fb4293) |
| **Act 1: Open `ERC-6551` SLA Note `#1` & Settle (`100/100`)** | [`0xeb5f6928...280e2908`](https://explorer-test.qday.info/tx/0xeb5f6928a623d33004bfb3ca467657d17b0ec2307a6941665ba6861e280e2908) -> [`0xdfb284ed...7fc044e3`](https://explorer-test.qday.info/tx/0xdfb284edf393a70c6ad6ba0367caf381881ecf9067e9a561952bfcf57fc044e3) | `1,153,126` / `562,053` | Locks `0.050000 tUSD8` in Vault [`0xFF44...296c`](https://explorer-test.qday.info/address/0xFF445a7B069b9F1a9386944BB8Bf2BF99138296c), validates `100/100` on `ERC-8004`, settles `0.049875 tUSD8` + `0.000125` (`25 bps`) fee |
| **1-Tx Gasless Receivable Factoring (Note `#2`)** | [`0x1877c101...e32c7223`](https://explorer-test.qday.info/tx/0x1877c101d6529c8475dde993bd8009e9b62c7986c912e71f38b88080e32c7223) -> [`0x63e074f4...4be1a52d`](https://explorer-test.qday.info/tx/0x63e074f43fa19e9504a81144b71f86bb3d483ac1d446ee4b655c67aa4be1a52d) -> [`0x2ae296e4...cc399595`](https://explorer-test.qday.info/tx/0x2ae296e4112ceaa60148f8cc505e293b88b507c45bf830944297ac23cc399595) | `289,917` (factor) | Factor buys `0.200000 tUSD8` Note `#2` (Vault [`0x742C...c36D`](https://explorer-test.qday.info/address/0x742C406ebe9A0FD67E2d162b83E925CC3b6Cc36D)) for `0.196000 tUSD8` via `factorNoteWithAuthorization`; `98/100` validation settles `0.199500 tUSD8` directly to Factor |
| **Act 2: Faulty Vendor -> Automatic `tUSD8` Chargeback (Note `#3`)** | [`0x97bff3a2...35b1e4b8`](https://explorer-test.qday.info/tx/0x97bff3a25ee18020bea3cfea345202768eac529c80a721e80e9c2f0935b1e4b8) -> [`0xb1035afa...5f4db450`](https://explorer-test.qday.info/tx/0xb1035afaa7e9d0c36a108a957d67bd27a2c6e2595d8e0800056cdf225f4db450) | `1,067,758` / `441,506` | `12/100` `SCHEMA_MISMATCH` auto-refunds `0.080000 tUSD8` (`0` fee) from Vault [`0x37cA...10b2`](https://explorer-test.qday.info/address/0x37cAf37c5522c17B2913E8F6C57868ee718C10b2) to Treasury & cuts vendor reputation `88 -> 54` |
| **Active Escrowed `ERC-6551` SLA Note `#4`** | [`0x28096bf8...637ed1de`](https://explorer-test.qday.info/tx/0x28096bf8bfcf1d4db6aeda42ae6c92f364aad039463cf66484f656c2637ed1de) | `1,033,498` | `0.100000 tUSD8` actively held in live `Funded` escrow inside Vault [`0x0434...F748`](https://explorer-test.qday.info/address/0x0434af3E44042472E5472Cd5Ea91e372ED6EF748) |
| **Act 3a: Prompt-Injection 3-Strike Auto-Lockout** | [`0x89e7a2ae...f0ac0be1`](https://explorer-test.qday.info/tx/0x89e7a2ae07d97a764199d84a8b91bb421d64fcfc29ee608d98c8ca26f0ac0be1), [`0x5a6f0335...03ffb323`](https://explorer-test.qday.info/tx/0x5a6f033594f50c7e7f34384edf86a18f8fd5d6905a73a3a860bb0a8503ffb323), [`0xb29ed09c...714e4a2b`](https://explorer-test.qday.info/tx/0xb29ed09c8937fe277e04836e7b8b0969cd9c628fc6105f17a5d4cee9714e4a2b) | `63k-72k` each | 3 non-reverting strikes (`PayeeNotVerified`, `OverPerTxCap` `4.50 tUSD8`, spoofed wallet) persist on-chain -> `AgentLockedOut` (`0 tUSD8` moved) |
| **Act 3b: Fast ECDSA Brake + Stolen ECDSA Key Blocked** | [`0x1b2813bc...0b58a725`](https://explorer-test.qday.info/tx/0x1b2813bcca2aa4e8c61fa04322d7ba7e7ed7b35500514ad029991d7a0b58a725) -> [`0xfa3dda31...975dff2f`](https://explorer-test.qday.info/tx/0xfa3dda312de0bab79141c60d3c9dd529e5c31c45fa2be51bb608148a975dff2f) | `29,953` / `294,208` | `triggerBrake()` freezes treasury; stolen owner ECDSA sweep **mines as `status = reverted` (`MissingMLDSA65QuantumSeal`)** |
| **Act 3c: Real `3,309B` `ML-DSA-65` In-Place Owner Rotation** | [`0xdb1eed14...a25ea40a`](https://explorer-test.qday.info/tx/0xdb1eed1479e7292f0d3581d5924f21cc0557c78f0ac3dab8131fa381a25ea40a) -> [`0x1ef2b7ef...aec78a99`](https://explorer-test.qday.info/tx/0x1ef2b7ef0d81fbe7ffd9c1d3de3acf48ced9b0397f25bc1dfd73eca0aec78a99) | `3,866,361` / `3,848,757` | Live `0x3066...9919` verifies `3,309B` FIPS 204 `ML-DSA-65` signatures (`pqcNonce 0 -> 1 -> 2`), rotating ECDSA owner in place without moving funds |
| **Live `ERC-4337` Kernel v3.1 `bundler.qday.info` `UserOperation`** | [`0xcaff0cfb...4ad8f7b0`](https://explorer-test.qday.info/tx/0xcaff0cfb6723d96a1169e269b23e4bdebd0a117322129612bfd3fd214ad8f7b0) -> [`0xb399f118...bcd27532`](https://explorer-test.qday.info/tx/0xb399f1189bbed35c994fc283b8323f5d3176606e1de7b556882aae0bbcd27532) | `208,594` (UserOp) | Kernel Account [`0xBE4b...AD2F`](https://explorer-test.qday.info/address/0xBE4b597FA14cE3bA3FdbA1FE307fB922778EAD2F) pre-deployed & bundled via `EntryPoint v0.7` (`userOpHash: 0x3565933f...3bce0d5`) |

---

## Quickstart

Prerequisites: **Node.js 22+**, **pnpm 10+**, and **Foundry** (`forge`, `cast`, `anvil`).

### 1. Turnkey Verification (No Wallet or Faucet Required)

```bash
# Read-only Chain 44005 check across all 7 contracts, Notes #1..#4 vaults, treasury PQC state, and Abelian batch:
pnpm install && pnpm verify:onchain

# Keyless 32-vector adversarial & SLA security benchmark against live Chain 44005 (--json supported):
pnpm benchmark

# Verify live Aevum Chain 44005 RPC, bundler.qday.info, Abelian zkevm_* finality batches,
# 0-gas on-chain ML-DSA-65 verification, Shanghai opcode check, 45 keyless Foundry + 9 fork tests + 56 Vitest tests:
bash scripts/verify-live.sh

# Run all 3 Acts + 1-tx ERC-6551 receivable factoring + Quantum Key-Theft Drill end-to-end
# on an isolated Anvil Shanghai fork of Aevum against real tUSD8 and real ML-DSA-65 verifier:
bash scripts/demo-fork.sh
```

**Automated Test Breakdown:** `101` keyless tests run offline in CI (`45` Foundry: `20` in `QlearSLANoteAnd8004.t.sol` + `24` in `QlearHybridTreasury.t.sol` including `3` fuzz suites x `1,024` runs + `1` stateful invariant suite in `QlearInvariant.t.sol`; plus `56` Vitest: `46` in `@qlear/sdk` across 7 suites + `10` in `@qlear/mcp` across 2 suites). Adding `--fork-url https://rpc-test.qday.info --evm-version shanghai` runs the `9` live Aevum fork tests in `contracts/test/fork/AevumLiveFork.t.sol` (`110` total), and `pnpm benchmark` verifies `32/32` keyless adversarial and SLA vectors against Chain `44005`. See [`VERIFY.md`](VERIFY.md) for direct `cast call` commands.

### 2. Local Aevum Shanghai Fork & Interactive Console

Run the Next.js console (`http://localhost:3000`) against a local Shanghai fork of QDay Aevum (`Chain ID 440050`), copying live `tUSD8` and `ML-DSA-65` verifier state with local test funds:

```bash
make install && make build                 # 1. Install dependencies & verify zero Cancun opcodes
make fork                                  # 2. (Terminal 1) Start Aevum Shanghai fork on 127.0.0.1:8555
make deploy-fork && make deal TO=0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266
make dev                                   # 4. (Terminal 2) Launch Qlear Console on http://localhost:3000
```

Open `http://localhost:3000` and click **Run Live 3-Step Demo** on `/` (uses an in-browser ephemeral session key and a browser-generated `1,952-byte` NIST FIPS 204 `ML-DSA-65` keypair with no wallet extension required), or click **Connect Wallet** top-right (`EIP-6963` MetaMask / Rabby on Chain `44005` or Local Fork `440050`).

---

## Architecture

### Protocol Topology

```mermaid
flowchart TD
    subgraph Actors["Treasury, Autonomous Agents & Vendors"]
        CFO["Treasury Owner (ECDSA Wallet + 1952B FIPS 204 ML-DSA-65 Key)"]
        Brake["Emergency Brake Key (ECDSA Freeze-Only, ~30k Gas)"]
        Agent["Buyer Agent (EOA / ERC-4337 Kernel v3.1 / @qlear/mcp)"]
        Vendor["Verified Merchant or x402 API (ERC-8004 CoP Handle)"]
        Factor["Receivable Factor (Working-Capital Liquidity Desk)"]
    end

    subgraph Aevum["QDay Aevum Testnet (Chain 44005 - Shanghai EVM)"]
        Treasury["QlearHybridTreasury.sol (Mandates + 3-Strike Lockout + Quantum Seal)"]
        PQC["EthActMLDSA65Adapter.sol -> Live ML-DSA-65 Verifier (0x3066...9919)"]
        Note["QlearSLANote.sol (ERC-721 SLA Note + 1-Tx factorNote)"]
        Vault["QlearERC6551Registry.sol + QlearNoteAccount.sol (Token-Bound Vault)"]
        Reg["QlearERC8004Registry.sol + Official ERC-8004 (0xF45E...36Be)"]
        TUSD8["Official tUSD8 (0x4565...3483 - 6 Decimals, Gasless EIP-3009)"]
    end

    CFO -->|"1. Gasless EIP-3009 Deposit (Order-Bound Nonce)"| TUSD8
    TUSD8 --> Treasury
    CFO -->|"Root Mutations: ECDSA + 3309B ML-DSA-65 Signature"| Treasury
    Treasury -->|"Verify Lattice Seal"| PQC
    Brake -->|"triggerBrake()"| Treasury
    Agent -->|"2. openSLAOrder / UserOp via bundler.qday.info"| Treasury
    Treasury -->|"3. Enforce ERC-8004 CoP & Min Score"| Reg
    Treasury -->|"4. Mint SLA Note & Lock tUSD8"| Note
    Note --> Vault
    Vendor -->|"Optional 1-Tx factorNote()"| Factor
    Reg -->|"5a. validationResponse >= minScore: Settle to Note Owner"| Vendor
    Reg -->|"5b. validationResponse < minScore or Timeout: Auto-Chargeback"| Treasury
```

### Three-Act Execution Sequence

```mermaid
sequenceDiagram
    autonumber
    participant Agent as "Buyer Agent (@qlear/sdk / @qlear/mcp)"
    participant Vendor as "HTTP x402 API"
    participant Treasury as "QlearHybridTreasury"
    participant Note as "QlearSLANote (ERC-6551 Vault)"
    participant Reg as "QlearERC8004Registry"

    Agent->>Vendor: GET /api/x402/market-intel
    Vendor-->>Agent: HTTP 402 Quote (0.05 tUSD8, alpha-data.qday, minScore=85, schemaHash)
    Agent->>Treasury: openSLAOrder() after typed quote quarantine & ERC-8004 CoP check
    Treasury->>Note: Mint ERC-721 Note + lock 0.05 tUSD8 in deterministic ERC-6551 Vault
    Note->>Reg: validationRequest(validator, agentId, orderURI, requestHash)
    Agent->>Vendor: GET /api/x402/market-intel (X-Payment-Note, X-Payment-Tx, X-Payment-Vault)
    Vendor-->>Agent: HTTP 200 JSON payload
    alt Act 1: Valid Schema & Latency (Score 100 >= 85)
        Agent->>Reg: validationResponse(requestHash, 100, uri, sha256, "sla-v1")
        Reg->>Note: Disburses tUSD8 from ERC-6551 Vault to current ownerOf(noteId)
    else Act 2: Truncated JSON Breach (Score 12 < 85)
        Agent->>Reg: validationResponse(requestHash, 12, uri, sha256, "SCHEMA_MISMATCH")
        Reg->>Note: Auto-refunds 100% tUSD8 from ERC-6551 Vault to QlearHybridTreasury
    end
```

---

## QDay Aevum (`Chain 44005`) Integrations

| QDay Aevum Capability | Live Contract / Endpoint | Qlear Implementation |
| :--- | :--- | :--- |
| **Official `tUSD8` (`EIP-3009` & `ERC-1271`)** | `0x456569838f1d43009A91ebA4263147Afd7233483` (`6 decimals`) | 6-decimal base-unit accounting (`parseTusd8` / `formatTusd8`), front-run-safe `receiveWithAuthorization` deposits using `authorizationNonce(depositId) = keccak256(abi.encode(chainId, treasury, depositId))`, and gasless EIP-3009 receivable factoring (`factorNoteWithAuthorization`). |
| **`ERC-6551` SLA Clearing Notes** | `QlearSLANote.sol` + `QlearERC6551Registry.sol` + `QlearNoteAccount.sol` | Every invoice or `x402` order mints an `ERC-721` Note owning a deterministic 173-byte `ERC-1167` Token-Bound Vault that custodies locked `tUSD8` and its append-only audit log (`FUNDED`, `FACTORED`, `SETTLED`, `CHARGEBACK_REFUNDED`). Protects locked `tUSD8` via `EscrowLockedAssetProtected` until resolved. |
| **`ERC-8004` Trustless Agents Triad** | `QlearERC8004Registry.sol` + Official `0xF45E7f39Caba1d2055f613970575a7e7069636Be` | Confirmation of Payee (`verifyPayee` resolving handle to exact wallet + read-through check to Official Aevum `ERC-8004`), weighted Reputation (`submitFeedback`, `-15 pt` SLA breach penalties), and `validationRequest` / `validationResponse(0..100)` driving instant settlement or automatic chargeback refunds. |
| **`ERC-4337` Smart Accounts (`Kernel v3.1`)** | `https://bundler.qday.info` + `EntryPoint v0.7` (`0x0000...a032`) + `KernelFactory v3.1` (`0xaac5...E419`) | `sendKernelV31UserOperation` in `@qlear/sdk` pre-deploys unstaked Kernel v3.1 accounts (`initCode: "0x"` satisfying ERC-7562) and prices gas from `rundler_maxPriorityFeePerGas` (`~1.2 gwei`) with a non-Python `User-Agent` so `UserOperation`s do not stall against Aevum's 7-wei base fee. |
| **NIST FIPS 204 `ML-DSA-65` Hybrid Seal** | `EthActMLDSA65Adapter.sol` -> `0x3066c6fff86d50FcEC743A6CD9f363e710919919` | Root mutations (`unfreezeWithQuantumSeal`, `rotateOwnerWithQuantumSeal`, `sweepTreasuryWithQuantumSeal`, `updateTreasuryCeilingWithQuantumSeal`, `resetAgentStrikesWithQuantumSeal`, `updatePQCVerifierWithQuantumSeal`) verify a `1,952-byte` pubkey against `pqcPublicKeyHash` and a `3,309-byte` lattice signature on-chain. Compromised ECDSA owner calls revert with `MissingMLDSA65QuantumSeal()`. BIP-39 mnemonic derivation uses `qday-pqc-sdk/v2/ML-DSA-65` SHAKE256 domain separation matching QDay's Go PQC SDK. |
| **Abelian Post-Quantum L1 Finality** | `https://rpc-test.qday.info` (`zkevm_*` JSON-RPC) | `checkAbelianFinality` queries `zkevm_batchNumberByBlockNumber`, `zkevm_virtualBatchNumber`, and `zkevm_verifiedBatchNumber` to track every settlement across `Pending -> Sequenced -> Virtual -> Abelian ZK-Verified`. |
| **Shanghai EVM & Fast Log Backfill** | `tools/check-shanghai.mjs` + `https://explorer-test.qday.info/api` | `solc 0.8.24` (`evm_version = "shanghai"`) verified free of Cancun opcodes; historical events backfill in 1 HTTP call from Blockscout (`?module=logs&action=getLogs`) and top up trailing head blocks in `<= 1,000`-block `getLogsChunked` slices over HTTPS. |

---

## SDK, HTTP `x402` API, and MCP

### 1. `@qlear/sdk`: Programmatic `x402` SLA Checkout & Quantum Key Rotation

```typescript
import {
  AEVUM_CHAIN_ID,
  checkAbelianFinality,
  createQlearPublicClient,
  executeX402SLARequest,
  generateMLDSA65FromMnemonic,
  signQuantumGovernanceAction,
  verifyPayeeOnChain,
} from "@qlear/sdk";

const publicClient = createQlearPublicClient(AEVUM_CHAIN_ID);

// 1. Execute an HTTP x402 request with prompt-injection quarantine, ERC-8004 CoP,
//    ERC-6551 SLA Note escrow, and deterministic 0..100 delivery scoring:
const result = await executeX402SLARequest({
  url: "http://localhost:3000/api/x402/market-intel",
  expectedChainId: AEVUM_CHAIN_ID,
  verifyPayee: async (quote) => {
    const cop = await verifyPayeeOnChain({
      client: publicClient,
      registry8004: REGISTRY_8004_ADDRESS,
      handle: quote.payeeHandle,
      expectedWallet: quote.vendorWallet,
    });
    return {
      verified: cop.verified,
      resolvedWallet: quote.vendorWallet,
      reputationScore: cop.reputationScore,
    };
  },
  openSLANote: async (quote) => openNoteWithSessionKey(quote),
});

// 2. Sign an in-place Phase 4 ECDSA owner rotation with NIST FIPS 204 ML-DSA-65 (3,309 bytes):
const pqc = generateMLDSA65FromMnemonic(process.env.QLEAR_24_WORD_MNEMONIC!);
const seal = signQuantumGovernanceAction(
  {
    kind: "ROTATE_OWNER",
    chainId: AEVUM_CHAIN_ID,
    treasury: TREASURY_ADDRESS,
    pqcNonce: 0n,
    deadline: BigInt(Math.floor(Date.now() / 1000) + 1800),
    newOwner: NEW_CFO_ECDSA_ADDRESS,
    newBrakeKey: NEW_GUARDIAN_BRAKE_ADDRESS,
  },
  pqc.secretKey,
);

// 3. Track L2 batch commitment to Abelian Post-Quantum L1 finality:
const finality = await checkAbelianFinality({
  client: publicClient,
  txHash: result.fundedNote.txHash,
});
```

### 2. Two-Sided Seller `x402` Paywall & Receivable Factor Quoter (`@qlear/sdk/x402Seller`)

API sellers and receivable desks use the same `@qlear/sdk` library to issue `x402-sla/1.0` quotes, gate delivery on live `Funded` `ERC-6551` collateral, and quote actuarial factoring discounts from `ERC-8004` reputation:

```typescript
import {
  buildX402SlaHeaders,
  buildX402SlaQuote,
  quoteReceivableFactorTerms,
  verifyX402SlaNoteOnChain,
} from "@qlear/sdk";

// 1. Emit framework-agnostic HTTP 402 quote + X-Payment-* headers (Next.js, Hono, Express, Workers)
const quotePayload = buildX402SlaQuote({
  amount: "0.05",
  payeeHandle: "alpha-data.qday",
  vendorWallet: VENDOR_WALLET,
  requiredKeys: ["venue", "pair", "midPriceUsd"],
});
const headers = buildX402SlaHeaders(quotePayload);

// 2. Verify X-Payment-Note on-chain (status === Funded, payeeHandleHash, amount, deadline, vault tUSD8)
const noteCheck = await verifyX402SlaNoteOnChain({
  headers: request.headers,
  expectedPayeeHandle: "alpha-data.qday",
  minAmountRaw: 50_000n,
});

// 3. Price early receivable liquidity from ERC-8004 reputation, time to deadline, and clearingFeeBps
const factorTerms = await quoteReceivableFactorTerms({ noteId: 4n });
```

### 3. `@qlear/mcp`: 7-Tool Model Context Protocol Server

Add `@qlear/mcp` to `.mcp.json` or Claude Desktop config. Signing keys stay isolated inside the MCP tool process and never enter LLM prompts; untrusted vendor body text is scanned and redacted by `quarantineVendorPayloadForModel` before returning to the model:

```json
{
  "mcpServers": {
    "qlear": {
      "command": "node",
      "args": ["/absolute/path/to/qlear/packages/qlear-mcp/dist/cli.js"],
      "env": {
        "QLEAR_CHAIN_ID": "44005",
        "QLEAR_RPC_URL": "https://rpc-test.qday.info",
        "QLEAR_TREASURY_ADDRESS": "0x8a01bb316BBd412E83341F97177A2b4d80708e61",
        "QLEAR_SLA_NOTE_ADDRESS": "0x697a58B63C09C671A243cbc49bBb752A495eD4d7",
        "QLEAR_REGISTRY_8004_ADDRESS": "0x59fE6a4bCFA7fBCa1F79af0dFd71df470BBa2484",
        "QLEAR_AGENT_ADDRESS": "0xAe0aFC0A7c97249656E2d724603985B8816900FF"
      }
    }
  }
}
```

| MCP Tool | Purpose |
| :--- | :--- |
| `qlear_verify_payee` | Checks `ERC-8004` Confirmation of Payee (`handle -> expectedWallet`), verification status, and reputation score before funding. |
| `qlear_get_mandate_status` | Reads 6-decimal `tUSD8` per-tx cap, rolling 24h remaining budget, strike counter (`0..3`), `lockedOut` state, `frozen` brake state, and `pqcPublicKeyHash`. |
| `qlear_pay_x402_sla` | Parses typed `HTTP 402` quotes under prompt-injection quarantine, runs `checkOrder` dry-run or opens an `ERC-6551` SLA Note, fetches delivery, and scores SLA compliance (`0..100`). |
| `qlear_inspect_sla_note` | Reads `ERC-721` Note status (`Funded`, `Settled`, `ChargebackRefunded`), deterministic `ERC-6551` vault balance, factoring state, and vault `HistoryEntry[]` audit log. |
| `qlear_resolve_or_chargeback` | Submits `ERC-8004` `validationResponse` (settling on pass or refunding automatically on SLA breach) or claims `claimTimeoutChargeback` after deadline expiry. |
| `qlear_check_finality` | Classifies any Aevum tx hash or block across `pending -> sequenced -> virtual -> abelian_zk_verified`. |
| `qlear_quote_factor_note` | Quotes deterministic actuarial receivable factoring terms (`purchasePriceRaw`, `discountBps`, `netFactorProfitRaw`, `riskTier`, `factorAuthNonce`) for a funded SLA Note. |

### 4. CLI Examples (`examples/`)

```bash
pnpm --filter examples verify-pqc             # 0-gas browser/Node ML-DSA-65 round-trip against 0x3066...9919 on Chain 44005
pnpm --filter examples check-finality         # Live Abelian zkEVM batch finality watermarks on rpc-test.qday.info
pnpm --filter examples x402-sla-demo          # End-to-end HTTP 402 quote -> CoP -> SLA Note -> deterministic validation
pnpm --filter examples smart-account-bundler  # Kernel v3.1 pre-deploy + rundler_maxPriorityFeePerGas UserOp flow
```

---

## Unit Economics

| Settlement Rail | Fee Structure | Buyer SLA Chargeback Recourse | Micropayment Viability (`$0.05` API Call) | Supplier Receivable Liquidity |
| :--- | :--- | :--- | :--- | :--- |
| **Legacy Card Rails (Stripe / Visa)** | `2.9% + $0.30` per tx | Manual 45-day chargeback (`$15` dispute fee) | Unviable (`$0.30` fixed fee exceeds `$0.05` price) | 2-7 business day payout hold |
| **Raw `x402` / Direct `EIP-3009` Transfer** | `0%` protocol fee | **None** (100% irreversible loss on 504 / bad JSON) | Viable, but unsafe for autonomous production budgets | Immediate, so buyers refuse large B2B prepayments |
| **Qlear (`ERC-6551` + `ERC-8004` on Aevum)** | **`0.25%` (`25 bps`) on validated settled notes; `0 bps` on chargebacks** | **Automatic same-block on-chain `tUSD8` refund** when `score < minValidationScore` or `deadline` expires | **`$0.000125` clearing fee** on a `$0.05` call (`~1 bp` L2 gas in `tQDAY`) | **1-tx `factorNote` instant factoring** into `tUSD8` working capital (`30-200 bps` market discount) |

### Baseline Comparison

In [`contracts/test/QlearHybridTreasury.t.sol`](contracts/test/QlearHybridTreasury.t.sol) (`test_negativeControl_vulnerableVaultAllowsAllThreeExploitsThatQlearStops`), a baseline direct-pay agent vault (`VulnerablePayAndPrayVault`, funded with `100 tUSD8`) is compared directly against Qlear across the same exploit classes and the `14` documented attack scenarios in [`docs/THREAT_MODEL.md`](docs/THREAT_MODEL.md):

| Exploit / Threat Scenario | Baseline Direct-Pay Vault | Qlear (`ERC-6551` + `ERC-8004` + `ML-DSA-65`) | Verified Proof |
| :--- | :--- | :--- | :--- |
| **1. Faulty API / Corrupted Delivery** | `10 tUSD8` lost permanently (`0` refund recourse) | **`0 tUSD8` lost** (`12/100` score triggers automatic 0-fee chargeback refund) | `test_negativeControl_vulnerableVaultAllowsAllThreeExploitsThatQlearStops` & `test_slaNote_lowScoreExecutesAutomaticOnChainChargebackRefundAndPenalizesReputation` |
| **2. Prompt-Injected Rogue Payee Transfer** | `40 tUSD8` drained straight to attacker wallet | **`0 tUSD8` lost** (typed quote quarantine + `PayeeNotVerified` 3-strike lockout) | `test_negativeControl_vulnerableVaultAllowsAllThreeExploitsThatQlearStops` & `test_tripwire_threeStrikesPersistOnChainAndAutoLockAgent` |
| **3. Stolen ECDSA Owner Key Sweep** | `50 tUSD8` swept (`90 tUSD8` to attacker, `100 tUSD8` total vault loss) | **`0 tUSD8` lost** (`MissingMLDSA65QuantumSeal()` revert + in-place `ML-DSA-65` rotation) | `test_negativeControl_vulnerableVaultAllowsAllThreeExploitsThatQlearStops` & `test_quantumSeal_stolenECDSAOwnerKeyRevertsWithMissingMLDSA65QuantumSealOnEveryRootMutation` |
| **Summary Across All Scenarios** | **`3/3` baseline exploits succeed (`100 tUSD8` lost)** | **`3/3` baseline exploits stopped (`0 tUSD8` lost); `14/14` threat-model attacks & `32/32` benchmark vectors enforced** | `45` keyless Foundry + `9` fork + `56` Vitest tests (`110` total) + `pnpm benchmark` |

---

## Distribution & Ecosystem Adoption

Qlear packages every layer for immediate developer and merchant integration across QDay Aevum:

1. **npm Publishing (`@qlear/sdk` & `@qlear/mcp`):** Both TypeScript packages are structured as independent workspace libraries ready for npm publication (`npx @qlear/mcp`), giving buyers and sellers typed `tUSD8` EIP-3009 helpers, two-sided `x402-sla/1.0` paywall & factor quoting (`x402Seller.ts`), `ML-DSA-65` signing, Kernel v3.1 bundling, and `zkevm_*` finality tracking.
2. **MCP Registry Distribution:** `@qlear/mcp` exposes 7 stdio tools (`qlear_verify_payee`, `qlear_get_mandate_status`, `qlear_pay_x402_sla`, `qlear_inspect_sla_note`, `qlear_resolve_or_chargeback`, `qlear_check_finality`, `qlear_quote_factor_note`) with built-in prompt-injection quarantine for distribution through MCP directories for Claude Code, Cursor, and autonomous agent runtimes.
3. **Drop-In `x402` Seller SDK & Middleware:** `buildX402SlaQuote`, `buildX402SlaHeaders`, `verifyX402SlaNoteOnChain`, and `quoteReceivableFactorTerms` in [`packages/qlear-sdk/src/x402Seller.ts`](packages/qlear-sdk/src/x402Seller.ts) (alongside [`web/src/app/api/x402/`](web/src/app/api/x402/market-intel/route.ts)) let any Next.js, Hono, Express, or Cloudflare Worker API add SLA-backed escrow and instant `factorNote` liquidity without custom billing infrastructure.
4. **QDay Merchant & B2B Invoice Onboarding:** Merchants register verified handles once in `QlearERC8004Registry` (bridged to Official Aevum `ERC-8004` via `hasOfficialIdentity`), while enterprise buyers deploy isolated `QlearHybridTreasury` vaults in one transaction through `QlearTreasuryFactory`.

---

## Environment Variables Reference

All read-only verification scripts (`pnpm verify:onchain`, `bash scripts/verify-live.sh`, and `examples/*`) run with zero environment setup. Configure the variables below when running the MCP server with signing keys, hosting the web console/relayer, or deploying contracts.

| Scope | Variable | Required | Purpose / Default |
| :--- | :--- | :--- | :--- |
| **`@qlear/mcp`** (`packages/qlear-mcp`) | `QLEAR_CHAIN_ID` | Optional | Target chain ID (`44005` by default). |
| **`@qlear/mcp`** | `QLEAR_RPC_URL` | Optional | JSON-RPC endpoint (defaults to `https://rpc-test.qday.info` on `44005`). |
| **`@qlear/mcp`** | `QLEAR_TREASURY_ADDRESS` | Required for treasury tools | `QlearHybridTreasury` contract address. |
| **`@qlear/mcp`** | `QLEAR_SLA_NOTE_ADDRESS` | Required for note tools | `QlearSLANote` contract address. |
| **`@qlear/mcp`** | `QLEAR_REGISTRY_8004_ADDRESS` | Required for CoP/SLA tools | `QlearERC8004Registry` contract address. |
| **`@qlear/mcp`** | `QLEAR_AGENT_ADDRESS` | Required for read-only agent checks | Agent address inspected by `qlear_get_mandate_status` (or derived from `QLEAR_AGENT_PRIVATE_KEY`). |
| **`@qlear/mcp`** | `QLEAR_AGENT_PRIVATE_KEY` | Required for `open_note` mode | Signing key for `openSLAOrder`; stays inside the MCP process. |
| **`@qlear/mcp`** | `QLEAR_VALIDATOR_PRIVATE_KEY` | Optional | Signing key for `qlear_resolve_or_chargeback` (defaults to `QLEAR_AGENT_PRIVATE_KEY`). |
| **`@qlear/mcp`** | `QLEAR_TUSD8_ADDRESS` | Optional | Overrides canonical `tUSD8` address (`0x4565...3483`). |
| **Web Console** (`web/.env.example`) | `NEXT_PUBLIC_NETWORKS` | Optional | Comma-separated active networks (`aevum,fork` by default). |
| **Web Console** | `NEXT_PUBLIC_AEVUM_RPC_URL` / `NEXT_PUBLIC_FORK_RPC_URL` | Optional | Public RPC URLs for `44005` and local `440050` fork (`http://127.0.0.1:8555`). |
| **Web Console** | `NEXT_PUBLIC_DEPLOY_BLOCK_AEVUM` | Optional | Log backfill start block on `44005` (`5168304`). |
| **Web Console** | `NEXT_PUBLIC_TREASURY_AEVUM`, `NEXT_PUBLIC_TREASURY_FACTORY_AEVUM`, `NEXT_PUBLIC_SLA_NOTE_AEVUM`, `NEXT_PUBLIC_ERC8004_AEVUM`, `NEXT_PUBLIC_ERC6551_REGISTRY_AEVUM`, `NEXT_PUBLIC_NOTE_ACCOUNT_IMPL_AEVUM`, `NEXT_PUBLIC_PQC_VERIFIER_AEVUM` | Optional | Chain `44005` contract overrides (defaults loaded from `deployments/addresses.json`). |
| **Web Console** | `NEXT_PUBLIC_TREASURY_FORK`, `NEXT_PUBLIC_TREASURY_FACTORY_FORK`, `NEXT_PUBLIC_SLA_NOTE_FORK`, `NEXT_PUBLIC_ERC8004_FORK`, `NEXT_PUBLIC_ERC6551_REGISTRY_FORK`, `NEXT_PUBLIC_NOTE_ACCOUNT_IMPL_FORK`, `NEXT_PUBLIC_PQC_VERIFIER_FORK` | Optional | Local Shanghai fork (`440050`) contract overrides populated by `make deploy-fork`. |
| **Web Relayer** (`web/.env.example`) | `RELAYER_PRIVATE_KEY` | Optional (server-only) | Sponsored gas signer for `/api/relay`; Anvil default keys are rejected on `44005`. |
| **Web Relayer** | `RELAYER_DAILY_TX_LIMIT` / `TRUSTED_IP_HEADER` | Optional (server-only) | Daily sponsored tx cap (`500` default) and proxy IP header name for rate limiting. |
| **CLI Examples** (`examples/.env.example`) | `QLEAR_RPC_URL` / `QLEAR_BUNDLER_URL` | Optional | RPC and `bundler.qday.info` endpoint overrides for `examples/*.ts`. |
| **CLI Examples** | `TX_HASH` | Optional | Specific transaction hash inspected by `examples/check-finality.ts`. |
| **CLI Examples** | `SMART_ACCOUNT_OWNER_KEY` / `SUBMIT_LIVE_USEROP` | Optional | Funded signer key and `1` flag to submit a live Kernel v3.1 `UserOperation` in `smart-account-bundler`. |
| **Verify Script** (`scripts/verify-onchain.mjs`) | `AEVUM_RPC_URL` (or `AEVUM_RPC`) | Optional | Custom Chain `44005` RPC URL for `pnpm verify:onchain`. |
| **Foundry Deploy** (`contracts/script/Deploy.s.sol`) | `TREASURY_OWNER`, `BRAKE_KEY`, `ALPHA_VENDOR_WALLET`, `FAULTY_VENDOR_WALLET`, `PQC_PUBLIC_KEY_HASH`, `TREASURY_DAILY_CEILING` | Optional | Deployment parameters for owner, freeze brake, initial verified vendors, `ML-DSA-65` pubkey hash, and daily ceiling. |

---

## Mainnet Roadmap (QDay Phases 1.5 to 4)

1. **QDay Phase 1.5 Mainnet (`Q1 2027`, Enhanced `USD8` Payment Network):**
   - Complete an independent smart contract audit of `QlearHybridTreasury`, `QlearSLANote`, `QlearNoteAccount`, and `QlearERC8004Registry`.
   - Integrate QDay's native `USD8` stablecoin paymaster so ERC-4337 Kernel v3.1 agents pay L2 execution fees directly in `USD8` without holding `QDAY` gas balances.
   - Scale `/api/relay` rate limiting onto shared multi-region Redis/KV storage and add signed merchant webhooks on `NoteOpened`, `NoteFactored`, `NoteSettled`, and `NoteChargebackRefunded`.
2. **QDay Phase 2 (`2027 Q2 Testnet / 2027 Q4 Mainnet`, Native PQC Precompile Upgrade):**
   - Deploy a lightweight `NativePrecompileMLDSA65Adapter` implementing `IPQCVerifier` against QDay's native `ML-DSA-65` precompile.
   - Existing `QlearHybridTreasury` instances upgrade in place via `updatePQCVerifierWithQuantumSeal`, dropping quantum-sealed governance verification from `~3.7M gas` (`eth-act/ml-dsa-fv` pure Solidity) to precompile gas cost without migrating contracts or moving funds.
3. **QDay Phase 3 & Phase 4 (`2027 H2 - 2028`, Decentralized `ERC-8004` Validators & PQC Account Credentials):**
   - Expand `validatorAddress` options from single deterministic SLA verifiers to staked multi-oracle `ERC-8004` validator committees, TEE attestation verifiers, and zkTLS HTTP delivery proofs for five- and six-figure B2B trade invoices.
   - Attach QDay Phase 4 `ML-DSA-65` account credentials directly to Kernel smart accounts so high-value agent mandates opt into native hybrid `UserOperation` validation.

---

## Code Map (Files to Read First)

| Component | Entry File | What It Implements |
| :--- | :--- | :--- |
| **Hybrid Treasury** | [`contracts/src/QlearHybridTreasury.sol`](contracts/src/QlearHybridTreasury.sol) | Order-bound `EIP-3009` deposits, scoped mandates, non-reverting 3-strike lockout, `29,953`-gas brake, and `ML-DSA-65` root governance. |
| **SLA Note & Factoring** | [`contracts/src/QlearSLANote.sol`](contracts/src/QlearSLANote.sol) | `ERC-721` SLA Clearing Notes, deterministic `ERC-6551` vault creation, `factorNote` / `factorNoteWithAuthorization`, settlement, and chargebacks. |
| **Token-Bound Vault** | [`contracts/src/QlearNoteAccount.sol`](contracts/src/QlearNoteAccount.sol) | `ERC-6551` escrow custody (`EscrowLockedAssetProtected`) and append-only `HistoryEntry[]` audit log. |
| **ERC-8004 Registry** | [`contracts/src/QlearERC8004Registry.sol`](contracts/src/QlearERC8004Registry.sol) | Confirmation of Payee (`hasOfficialIdentity` bridge), weighted reputation, and `validationRequest` / `validationResponse` callbacks. |
| **PQC Verifier Adapter** | [`contracts/src/pqc/EthActMLDSA65Adapter.sol`](contracts/src/pqc/EthActMLDSA65Adapter.sol) | `IPQCVerifier` binding live `eth-act/ml-dsa-fv` v3 (`0x3066...9919`) on Chain `44005`. |
| **TypeScript SDK** | [`packages/qlear-sdk/src/index.ts`](packages/qlear-sdk/src/index.ts) | `tUSD8` 6-decimal helpers, `qday-pqc-sdk/v2/` `ML-DSA-65` signer, `x402` buyer & seller SDK (`x402Seller.ts`), Kernel v3.1 bundler client, and `zkevm_*` finality tracker. |
| **MCP Server** | [`packages/qlear-mcp/src/tools.ts`](packages/qlear-mcp/src/tools.ts) | 7 stdio MCP tools (`qlear_quote_factor_note` included) with typed `x402` extraction and `quarantineVendorPayloadForModel` prompt-injection redaction. |
| **Console & Relayer** | [`web/src/app/page.tsx`](web/src/app/page.tsx) | Next.js 4-route console (`/`, `/notes`, `/treasury`, `/developers`) and `/api/relay` simulation + gasless sponsorship route. |
| **Verification & Invariants** | [`scripts/verify-onchain.mjs`](scripts/verify-onchain.mjs) & [`contracts/test/invariants/QlearInvariant.t.sol`](contracts/test/invariants/QlearInvariant.t.sol) | Keyless Chain `44005` state verifier and 4-law multi-actor stateful Foundry invariant suite. |

## Repository Layout

```text
assets/                    Brand mark (logo.svg), banners, and live console screenshots (screens/)
contracts/                 Foundry smart contract suite (solc 0.8.24, evm_version = "shanghai")
  src/                       QlearHybridTreasury, QlearTreasuryFactory, QlearSLANote,
                             QlearNoteAccount (ERC-6551), QlearERC6551Registry,
                             QlearERC8004Registry, EthActMLDSA65Adapter
  test/                      Unit, fuzz (>=1,024 runs), negative-control, invariants/, and fork/
  script/Deploy.s.sol        Unified deployer for Chain 44005, Fork 440050, and Anvil 31337
deployments/               Canonical exported ABIs (abis.json, abis.ts) and addresses.json
packages/
  qlear-sdk/                 @qlear/sdk: tUSD8 EIP-3009, FIPS 204 ML-DSA-65, x402 buyer/seller SDK, Kernel v3.1, zkevm_*
  qlear-mcp/                 @qlear/mcp: 7-tool stdio MCP server with prompt-injection quarantine
examples/                  Runnable CLI scripts (verify-pqc, x402-sla-demo, smart-account-bundler, check-finality)
web/                       Next.js App Router console (/, /notes, /treasury, /developers + /api/x402/*)
scripts/                   verify-onchain.mjs, benchmark-security.mjs, verify-live.sh, and demo-fork.sh
tools/check-shanghai.mjs   Bytecode scanner rejecting any Cancun opcode in compiled artifacts
docs/                      ARCHITECTURE.md, THREAT_MODEL.md, EVIDENCE.md
FEEDBACK.md                QDay Aevum Chain 44005 platform engineering findings
VERIFY.md                  Keyless cast call and pnpm verify:onchain guide
llms.txt                   Machine-readable repository index (llmstxt.org format)
```

---

## Architecture Boundary & Mainnet Upgrade Path

| Architecture Plane | Live on Chain `44005` Today | Local Shanghai Fork (`440050`) / Sandbox | Mainnet Upgrade Path (Phase 1.5 to 4) |
| :--- | :--- | :--- | :--- |
| **Escrow, Factoring & Chargebacks** | All 7 Qlear contracts live & Blockscout-verified; Notes `#1..#4` settled/factored/refunded/funded against official `tUSD8`, verified by `101` keyless + `9` fork tests (`110` total), `4` Foundry invariants, and `32/32` `pnpm benchmark` vectors. | Reproduces full 17-step lifecycle on `anvil --hardfork shanghai` with `MockUSD8` only on empty `31337`. | Complete scheduled Phase 1.5 independent smart contract audit prior to real-value mainnet `USD8` custody. |
| **Post-Quantum (`ML-DSA-65`) Boundary** | `QlearHybridTreasury` enforces `3,309B` `ML-DSA-65` signatures via `0x3066...9919` on all 6 root governance actions; Abelian anchors L2 batches (`zkevm_verifiedBatchNumber`). | Same `0x3066...9919` verifier state forked on `440050`; `CrystalDilithiumAdapter` used only on `31337` for fast fuzzing. | Underlying L2 sequencing, `tUSD8` admin, `EntryPoint v0.7`, and short-lived agent session keys use ECDSA until QDay Phases 2-5 native PQC accounts. |
| **`ML-DSA-65` Verification Gas** | `~3.85M-3.87M gas` per root mutation using pure-Solidity `eth-act/ml-dsa-fv` v3 (`0` PQC gas on normal agent orders). | Identical gas profile on `440050`. | Upgrade in place to `NativePrecompileMLDSA65Adapter` via `updatePQCVerifierWithQuantumSeal` in QDay Phase 2 with zero migration. |
| **`ERC-8004` SLA Adjudication** | Single designated `validatorAddress` posts deterministic latency/schema scores (`0..100`) and can never divert funds away from `ownerOf(noteId)` or `refundRecipient`. | Local deterministic validator in `demo-fork.sh` and `AevumLiveFork.t.sol`. | Staked multi-oracle `ERC-8004` committees, TEE attestations, or zkTLS delivery proofs in Phase 3. |
| **Gasless Relayer (`/api/relay`)** | Pre-simulates via `eth_call`, blocks Anvil default keys on `44005`, and enforces per-IP rate caps. | Local funded relayer key on `440050`. | Multi-region Redis/KV rate limiting and signed merchant webhooks in Phase 1.5. |

---

## Original Code vs. External Dependencies

| Category | Items | Provenance & License |
| :--- | :--- | :--- |
| **Original Qlear Code (Nov-Dec 2026)** | `QlearHybridTreasury.sol`, `QlearTreasuryFactory.sol`, `QlearSLANote.sol`, `QlearNoteAccount.sol`, `QlearERC6551Registry.sol`, `QlearERC8004Registry.sol`, `EthActMLDSA65Adapter.sol`, `@qlear/sdk` (`x402Seller.ts` included), `@qlear/mcp`, `web/` console & `/api/x402/*` routes, `scripts/verify-onchain.mjs`, `scripts/benchmark-security.mjs`, `scripts/verify-live.sh`, `scripts/demo-fork.sh`, Foundry/Vitest suites. | Original Qlear implementation, MIT License ([`LICENSE`](LICENSE)). |
| **External Libraries & Tooling** | `OpenZeppelin Contracts v5.0.2` (MIT), `forge-std` (MIT/Apache-2.0), `@noble/post-quantum` & `@noble/hashes` (MIT), `viem` / `wagmi` / `Next.js` (MIT), `@modelcontextprotocol/sdk` (MIT), and Shanghai bytecode check / fork conventions from [Aevum Starter Kit](https://github.com/qday-io/aevum-starter-kit) (MIT, © 2026 PQA Labs). | Documented with exact versions in [`NOTICE.md`](NOTICE.md). |
| **Pre-Deployed Chain `44005` Infrastructure** | Official `tUSD8` (`0x4565...3483`), `eth-act/ml-dsa-fv` v3 (`0x3066...9919`, Apache-2.0), Official `ERC-8004` Identity (`0xF45E...36Be`), `EntryPoint v0.7` (`0x0000...a032`), `KernelFactory v3.1` (`0xaac5...E419`). | External on-chain protocol contracts called read-only or via adapters. |

---

## License & Attribution

MIT Licensed. See [`LICENSE`](LICENSE) and [`NOTICE.md`](NOTICE.md).
