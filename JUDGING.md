# Judge Evaluation Guide: Qlear

Qlear is a programmable `tUSD8` SLA clearinghouse and hybrid post-quantum (`NIST FIPS 204 ML-DSA-65`) treasury protocol built natively for **QDay Aevum Testnet (`Chain ID 44005`)**.

This document maps Qlear 1-to-1 against all **seven official Aevum Builder Challenge #1 judging criteria (`100 points total`)**, linking every architectural claim to exact source files, automated tests, and commands a judge can run in under three minutes.

---

## 3-Minute Verification Walkthrough

| Time | Action | What You Will Verify |
| :--- | :--- | :--- |
| **0:00 – 0:45** | Open **[https://qlear-one.vercel.app](https://qlear-one.vercel.app)** (or local `/`), click **Try 1-Click Live Demo**, then click **Run Live 3-Step Demo** (no wallet extension or faucet required; optional **Connect Wallet** sits top-right for MetaMask / Rabby on `44005`). | **Act 1:** `HTTP 402` quote -> `ERC-8004` Confirmation of Payee -> `0.05 tUSD8` locked in `ERC-6551` SLA Note `#1` -> `100/100` validation -> vendor settlement; **Act 2:** Faulty API truncated JSON -> `12/100` `ERC-8004` score -> **automatic on-chain `0.08 tUSD8` chargeback refund** to Treasury; **Act 3:** Prompt-injection 3-strike `AgentLockedOut` + stolen CFO ECDSA key rejected by `MissingMLDSA65QuantumSeal` + `3,309-byte` `ML-DSA-65` in-place key rotation. Download **Proof Card (.svg)** / **Copy Audit JSON**, toggle Chapter 3 **Key Leak Today** / **Quantum Era** + **Verify Live**, and test **#attack-lab** (**Test Attack Live**). |
| **0:45 – 1:30** | Visit `/notes`, `/treasury`, and `/developers` in the console. | On `/notes`: inspect each Note's deterministic `ERC-6551` Token-Bound Vault, audit trail, Abelian finality stage, and execute **Cash Out Early (`factorNote`)**. On `/developers`: run **Test Quantum Signature Tampering** to flip 1 byte of a browser-generated `ML-DSA-65` signature against Chain `44005`'s live `0x3066...9919` verifier (`0 gas`) and watch verification flip `true -> false`. |
| **1:30 – 3:00** | Run `pnpm verify:onchain`, `pnpm benchmark`, `bash scripts/verify-live.sh`, and `bash scripts/demo-fork.sh` from a terminal (see [`VERIFY.md`](VERIFY.md)). | Probes live `rpc-test.qday.info` (`0xabe5`, all `7` deployed & Blockscout-verified Qlear contracts, `totalNotes >= 4`, `tUSD8`, `EntryPoint v0.7`, `KernelFactory v3.1`, `ERC-8004`, `ML-DSA-65` verifier, `zkevm_verifiedBatchNumber`) and `bundler.qday.info`, enforces `32/32` live adversarial/SLA vectors (`0.000000 tUSD8` lost), confirms `0` Cancun opcodes across `18` bytecode blobs, runs `101` keyless tests (`45` Foundry + `56` Vitest) plus `9` live Aevum fork tests (`110` total with `--fork-url`), and executes all 17 E2E fork transactions with invariant checks. |

---

## Live Deployed & Blockscout-Verified Contracts (`Chain 44005`, `deployBlock: 5168304`)

All **7 / 7 Qlear contracts** are live and source-verified (`Pass - Verified`) on QDay Aevum Blockscout:

| Contract | Verified Blockscout Code Link | Creation Transaction |
| :--- | :--- | :--- |
| **`QlearHybridTreasury`** | [`0x8a01bb316BBd412E83341F97177A2b4d80708e61`](https://explorer-test.qday.info/address/0x8a01bb316BBd412E83341F97177A2b4d80708e61#code) | [`0xb0d49f0d...d8b4cce6`](https://explorer-test.qday.info/tx/0xb0d49f0d56775fc945c0d9f5f217645d045da62a3d91b5dbc9ed467dd8b4cce6) |
| **`QlearSLANote`** | [`0x697a58B63C09C671A243cbc49bBb752A495eD4d7`](https://explorer-test.qday.info/address/0x697a58B63C09C671A243cbc49bBb752A495eD4d7#code) | [`0xce43b277...799d84`](https://explorer-test.qday.info/tx/0xce43b277efe295492e0fd0f0ee878e1c8693ca3150153712d7f1d67c22799d84) |
| **`QlearERC8004Registry`** | [`0x59fE6a4bCFA7fBCa1F79af0dFd71df470BBa2484`](https://explorer-test.qday.info/address/0x59fE6a4bCFA7fBCa1F79af0dFd71df470BBa2484#code) | [`0x30a444df...c94d519`](https://explorer-test.qday.info/tx/0x30a444df4e0d7aaa785091b18f827810a67460096bce7bee5cc0241f1c94d519) |
| **`QlearERC6551Registry`** | [`0x955c73f386DBB2816855F2fe96042329FCCbbce4`](https://explorer-test.qday.info/address/0x955c73f386DBB2816855F2fe96042329FCCbbce4#code) | [`0x628bb0bd...386f2677`](https://explorer-test.qday.info/tx/0x628bb0bd7c01c116cbc15cd597533f3e76f4fa57e90c6663ff6a9e68386f2677) |
| **`QlearNoteAccount` (Impl)** | [`0x6FC02Ff417181B62ecA6dc14eeBd3d7F5480863d`](https://explorer-test.qday.info/address/0x6FC02Ff417181B62ecA6dc14eeBd3d7F5480863d#code) | [`0x09a23abc...27fef5ac`](https://explorer-test.qday.info/tx/0x09a23abc784309ecb3c41532a0abbf4f96ca52b0e7b25a912fa31d5127fef5ac) |
| **`EthActMLDSA65Adapter`** | [`0xfdc9B7A3b3D0B24DcfFbbfDdd9c8144Cd946369f`](https://explorer-test.qday.info/address/0xfdc9B7A3b3D0B24DcfFbbfDdd9c8144Cd946369f#code) | [`0xdfc3d821...aaf05ee`](https://explorer-test.qday.info/tx/0xdfc3d821e4fed88f7adb1d902fe24a770acbcbe356e870acd78ce6012aaf05ee) |
| **`QlearTreasuryFactory`** | [`0x09852710873F0Af09dc18323bdb6C6F183230f52`](https://explorer-test.qday.info/address/0x09852710873F0Af09dc18323bdb6C6F183230f52#code) | [`0xf9b47a79...fb23462`](https://explorer-test.qday.info/tx/0xf9b47a79c8989715add948b2ae1ad5b32c13cbd70dc8b59f459696d0dfb23462) |

### Curated Live Chain `44005` On-Chain Transaction Proofs

Full 27-transaction + bundler ledger: [`docs/EVIDENCE.md`](docs/EVIDENCE.md).

| Proof | Live Chain `44005` Explorer Link | Gas | Verified Outcome |
| :--- | :--- | ---: | :--- |
| **Gasless `EIP-3009` Deposit (`1.50 tUSD8`)** | [`0x25345f4b...b535130e`](https://explorer-test.qday.info/tx/0x25345f4b479a4903163ac995aa1f78d10e0bec17b59ac5044f9149a3b535130e) | `155,674` | Order-bound `receiveWithAuthorization` (`0` gas to owner); mandate in [`0x3ce2c7a6...f2fb4293`](https://explorer-test.qday.info/tx/0x3ce2c7a6df7c135d25aaff53590d0245089b84b315ce83483ba67e71f2fb4293) |
| **Act 1: Note `#1` Escrow & `100/100` Settlement** | [`0xeb5f6928...280e2908`](https://explorer-test.qday.info/tx/0xeb5f6928a623d33004bfb3ca467657d17b0ec2307a6941665ba6861e280e2908) -> [`0xdfb284ed...7fc044e3`](https://explorer-test.qday.info/tx/0xdfb284edf393a70c6ad6ba0367caf381881ecf9067e9a561952bfcf57fc044e3) | `1,153,126` / `562,053` | `0.05 tUSD8` locked in `ERC-6551` Vault `0xFF44...296c` -> `0.049875` payout + `0.000125` (`25 bps`) fee |
| **1-Tx Gasless Receivable Factoring (Note `#2`)** | [`0x1877c101...e32c7223`](https://explorer-test.qday.info/tx/0x1877c101d6529c8475dde993bd8009e9b62c7986c912e71f38b88080e32c7223) -> [`0x63e074f4...4be1a52d`](https://explorer-test.qday.info/tx/0x63e074f43fa19e9504a81144b71f86bb3d483ac1d446ee4b655c67aa4be1a52d) -> [`0x2ae296e4...cc399595`](https://explorer-test.qday.info/tx/0x2ae296e4112ceaa60148f8cc505e293b88b507c45bf830944297ac23cc399595) | `289,917` | Factor buys `0.20 tUSD8` Note `#2` for `0.196 tUSD8` via EIP-3009; `98/100` validation settles `0.1995 tUSD8` to Factor |
| **Act 2: `12/100` Automatic `tUSD8` Chargeback (Note `#3`)** | [`0x97bff3a2...35b1e4b8`](https://explorer-test.qday.info/tx/0x97bff3a25ee18020bea3cfea345202768eac529c80a721e80e9c2f0935b1e4b8) -> [`0xb1035afa...5f4db450`](https://explorer-test.qday.info/tx/0xb1035afaa7e9d0c36a108a957d67bd27a2c6e2595d8e0800056cdf225f4db450) | `1,067,758` / `441,506` | `SCHEMA_MISMATCH` auto-refunds `0.08 tUSD8` (`0` fee) from Vault `0x37cA...10b2` to Treasury & cuts vendor rep `88 -> 54` |
| **Active Escrowed `ERC-6551` Note `#4`** | [`0x28096bf8...637ed1de`](https://explorer-test.qday.info/tx/0x28096bf8bfcf1d4db6aeda42ae6c92f364aad039463cf66484f656c2637ed1de) | `1,033,498` | `0.10 tUSD8` actively locked in live `Funded` Vault [`0x0434...F748`](https://explorer-test.qday.info/address/0x0434af3E44042472E5472Cd5Ea91e372ED6EF748) |
| **Act 3a: 3-Strike `AgentLockedOut` Persistence** | [`0x89e7a2ae...f0ac0be1`](https://explorer-test.qday.info/tx/0x89e7a2ae07d97a764199d84a8b91bb421d64fcfc29ee608d98c8ca26f0ac0be1), [`0x5a6f0335...03ffb323`](https://explorer-test.qday.info/tx/0x5a6f033594f50c7e7f34384edf86a18f8fd5d6905a73a3a860bb0a8503ffb323), [`0xb29ed09c...714e4a2b`](https://explorer-test.qday.info/tx/0xb29ed09c8937fe277e04836e7b8b0969cd9c628fc6105f17a5d4cee9714e4a2b) | `63k–72k` | 3 non-reverting strikes lock agent permanently (`0 tUSD8` moved) |
| **Act 3b: Fast Brake & Stolen ECDSA Mined Revert** | [`0x1b2813bc...0b58a725`](https://explorer-test.qday.info/tx/0x1b2813bcca2aa4e8c61fa04322d7ba7e7ed7b35500514ad029991d7a0b58a725) -> [`0xfa3dda31...975dff2f`](https://explorer-test.qday.info/tx/0xfa3dda312de0bab79141c60d3c9dd529e5c31c45fa2be51bb608148a975dff2f) | `29,953` / `294,208` | `triggerBrake()` freezes treasury; stolen ECDSA sweep **mines as `reverted` (`MissingMLDSA65QuantumSeal`)** |
| **Act 3c: Real `3,309B` `ML-DSA-65` Key Rotation** | [`0xdb1eed14...a25ea40a`](https://explorer-test.qday.info/tx/0xdb1eed1479e7292f0d3581d5924f21cc0557c78f0ac3dab8131fa381a25ea40a) -> [`0x1ef2b7ef...aec78a99`](https://explorer-test.qday.info/tx/0x1ef2b7ef0d81fbe7ffd9c1d3de3acf48ced9b0397f25bc1dfd73eca0aec78a99) | `3,866,361` / `3,848,757` | Live `0x3066...9919` verifies `3,309B` FIPS 204 `ML-DSA-65` sigs (`pqcNonce 0 -> 1 -> 2`), rotating owner in place |
| **Live `bundler.qday.info` Kernel v3.1 `UserOperation`** | [`0xcaff0cfb...4ad8f7b0`](https://explorer-test.qday.info/tx/0xcaff0cfb6723d96a1169e269b23e4bdebd0a117322129612bfd3fd214ad8f7b0) -> [`0xb399f118...bcd27532`](https://explorer-test.qday.info/tx/0xb399f1189bbed35c994fc283b8323f5d3176606e1de7b556882aae0bbcd27532) | `208,594` | Kernel v3.1 Account [`0xBE4b...AD2F`](https://explorer-test.qday.info/address/0xBE4b597FA14cE3bA3FdbA1FE307fB922778EAD2F) bundled on `EntryPoint v0.7` (`userOpHash: 0x3565933f...3bce0d5`) |

---

## Criterion-by-Criterion Rubric Alignment (100 Points)

### 1. Innovation and Originality (20 Points)

Qlear goes beyond static pre-spend cap wallets and pooled escrow contracts across four architectural novelties:

| Capability | Static Pre-Spend Cap Wallets (`T = 0`) | Pooled Escrow Contracts | Qlear (`ERC-6551` + `ERC-8004` + `ML-DSA-65`) |
| :--- | :--- | :--- | :--- |
| **Post-spend API breach recourse** | None; `tUSD8` loss is permanent on HTTP 502 or broken JSON | Shared pool requiring custom dispute hooks | Automatic same-block `tUSD8` refund via `QlearSLANote.onValidationResponse` (`score < minValidationScore`) or `claimTimeoutChargeback()` |
| **Pre-settlement `ERC-6551` receivable factoring** | None | Locked balance non-transferable | 1-tx `factorNote` / EIP-3009 `factorNoteWithAuthorization` plus actuarial pricing via `quoteReceivableFactorTerms` (`packages/qlear-sdk/src/x402Seller.ts`) |
| **Buyer chargeback retention after factoring** | Not applicable | Buyer loses refund protection or shares pool risk | Locked `tUSD8` stays inside the per-order `ERC-6551` vault (`EscrowLockedAssetProtected` blocks direct withdrawal), preserving 100% buyer chargeback on breach |
| **Non-reverting 3-strike forensics** | Reverting checks discard strike state | No per-agent strike counter | `openSLAOrder` persists `m.strikes += 1` + `PaymentBlocked` (`0 tUSD8` moved) and locks at strike 3 (`AgentLockedOut`) |
| **`ML-DSA-65` in-place ECDSA key rotation** | Single ECDSA owner key | ECDSA multisig rotation or vault migration | `3,309B` NIST FIPS 204 `ML-DSA-65` seal rotates compromised ECDSA `owner` and `brakeKey` in place (`rotateOwnerWithQuantumSeal`) with zero asset migration |

- **Solves Irreversible "Pay-and-Pray" Commerce:** Every payment becomes a reversible, self-custodying **`ERC-6551` SLA Clearing Note** adjudicated on-chain by the **`ERC-8004` Validation Registry**:
  - Contract implementation: [`contracts/src/QlearSLANote.sol`](contracts/src/QlearSLANote.sol) (lines `230-458`: `openNote` through `_executeChargeback`) and [`contracts/src/QlearNoteAccount.sol`](contracts/src/QlearNoteAccount.sol) (lines `57-166`, including `EscrowLockedAssetProtected` at line `149`).
  - Automatic chargeback execution: [`QlearSLANote.sol:344-366`](contracts/src/QlearSLANote.sol) (`onValidationResponse`) and [`QlearERC8004Registry.sol:353-387`](contracts/src/QlearERC8004Registry.sol) (`validationResponse`).
- **1-Transaction B2B Receivable Factoring & Actuarial Pricing (`quoteReceivableFactorTerms`):** Because every funded SLA Note is a standard `ERC-721` owning a deterministic `ERC-6551` vault holding locked `tUSD8`, a supplier awaiting validation can sell the Note in one transaction (`factorNote` or gasless EIP-3009 `factorNoteWithAuthorization`) priced via `quoteReceivableFactorTerms` (`@qlear/sdk` and `@qlear/mcp` `qlear_quote_factor_note`), while preserving buyer chargeback protection if the SLA fails:
  - Contract & SDK implementation: [`QlearSLANote.sol:307-341`](contracts/src/QlearSLANote.sol) and [`packages/qlear-sdk/src/x402Seller.ts`](packages/qlear-sdk/src/x402Seller.ts).
  - Verified in: `QlearSLANoteAnd8004.t.sol::test_slaNote_factorNoteOneTxReceivableFactoringSettlesToFactor`, `test_slaNote_factorNoteWithGaslessEIP3009Authorization`, `test_slaNote_factoredNoteStillProtectsBuyerWithChargebackOnSLABreach`, `AevumLiveFork.t.sol::test_fork44005_act1b_vendorReceivableFactoringOnRealTUSD8`, and `packages/qlear-sdk/test/x402_seller.test.ts`.
- **Two-Plane Level-2 Hybrid Post-Quantum Treasury (Fast Classical Edge + `ML-DSA-65` Root Sovereignty):** Amortizes the `3.67M-3.88M gas` cost of on-chain lattice signature verification by keeping routine deposits (`124k-156k gas`), non-reverting 3-strike policy checks (`63k-73k gas`), emergency freezes (`29,953 gas`), and `ERC-6551` SLA Note orders (`1.03M-1.15M gas`) on fast classical mandates while requiring a real `3,309-byte` **NIST FIPS 204 `ML-DSA-65`** signature for all 6 root governance actions, including **in-place Phase 4 ECDSA owner key rotation without migrating assets** (`rotateOwnerWithQuantumSeal`):
  - Contract implementation: [`contracts/src/QlearHybridTreasury.sol`](contracts/src/QlearHybridTreasury.sol) (lines `539-665`, `790-819`) and [`contracts/src/pqc/EthActMLDSA65Adapter.sol`](contracts/src/pqc/EthActMLDSA65Adapter.sol).

---

### 2. User Experience and Presentation (15 Points)

- **Zero-Wallet, Zero-Faucet 30-Second Onboarding + Real Browser Wallet Support:**
  - First-time judges run all 3 Acts immediately using an ephemeral session key and an in-browser NIST FIPS 204 `ML-DSA-65` keypair generated via `@noble/post-quantum` ([`web/src/lib/sessionKeys.tsx`](web/src/lib/sessionKeys.tsx)); keys stay in the visitor's browser.
  - Visitors with MetaMask, Rabby, or any `EIP-6963` wallet connect via [`web/src/components/ConnectWalletButton.tsx`](web/src/components/ConnectWalletButton.tsx) (`lines 150-160`), which requests accounts (`eth_requestAccounts`, `150-158`), runs `ensureChainBeforeAccounts` (`wallet_switchEthereumChain` / `wallet_addEthereumChain` for `0xabe5` or `0x6b6f2`, `159`), and then binds the wagmi session via `connectAsync` (`160`).
- **Four Purpose-Built Institutional Views With Clear Semantic Status Feedback:**
  - `/` ([`web/src/app/page.tsx`](web/src/app/page.tsx)): Hero (`Only pay when it works.`, `Try 1-Click Live Demo`, `Explore Invoices & Early Cashout`), `VChevronDivider` proof bar (`7/7 Verified Contracts`, `CHAIN 44005 QDay Aevum Live`, `FIPS 204 ML-DSA-65 | EIP-3009 Gasless`), interactive 3-Act Theatre (`Run Live 3-Step Demo`) with `Proof Card (.svg)` and `Copy Audit JSON` ([`web/src/components/ProofCertificateActions.tsx`](web/src/components/ProofCertificateActions.tsx)), Chapter 3 `Key Leak Today` / `Quantum Era` + `Verify Live` rejection check ([`web/src/components/ChapterVisuals.tsx`](web/src/components/ChapterVisuals.tsx)), `#attack-lab` (`Test Attack Live` in [`web/src/components/LiveAttackPlayground.tsx`](web/src/components/LiveAttackPlayground.tsx)), and [`Footer.tsx`](web/src/components/Footer.tsx) links to all 7 verified contracts and `tUSD8`.
  - `/notes` ([`web/src/app/notes/page.tsx`](web/src/app/notes/page.tsx)): `ERC-6551` SLA Note ledger, vault audit history (`FUNDED`, `FACTORED`, `SETTLED`, `CHARGEBACK_REFUNDED`), live `zkevm_verifiedBatchNumber` Abelian finality tracker, and 1-click `factorNote` factoring desk.
  - `/treasury` ([`web/src/app/treasury/page.tsx`](web/src/app/treasury/page.tsx)): Gasless EIP-3009 treasury funding, mandate configuration, live `checkOrder()` preflight simulator, `29,953`-gas Emergency Brake, and `ML-DSA-65` quantum-sealed key rotation.
  - `/developers` ([`web/src/app/developers/page.tsx`](web/src/app/developers/page.tsx)): Live 0-gas `ML-DSA-65` tamper tester against Chain `44005`'s `0x3066...9919` contract, live `zkevm_verifiedBatchNumber` & RPC evidence re-reader, `x402` curl recipes, Two-Sided Seller `x402` Paywall & Factor Quoter (`@qlear/sdk`) snippet, and 7-tool `@qlear/mcp` setup.
- **Accessible, Responsive & Honest Error States:** Mobile-responsive (`390x844` and desktop), tabular numeric alignment (`tabular-nums`) for all `tUSD8` amounts and hashes, `prefers-reduced-motion` support ([`web/src/lib/useReducedMotion.ts`](web/src/lib/useReducedMotion.ts)), and distinct messaging for pending tx, confirmed tx, mined on-chain revert, wallet rejection, and read-only RPC mode ([`web/src/lib/errors.ts`](web/src/lib/errors.ts)).

---

### 3. Technical Quality and Platform Integration (15 Points)

- **Deep Native QDay Aevum (`Chain 44005`) Engineering:**
  1. **Shanghai EVM Enforced in Build & CI:** `evm_version = "shanghai"` (`solc 0.8.24`, OpenZeppelin `v5.0.2`), verified on every build by [`tools/check-shanghai.mjs`](tools/check-shanghai.mjs) (`18` bytecode blobs checked, `0` Cancun opcodes).
  2. **Official `tUSD8` (`0x4565...3483`) 6-Decimal & Order-Bound EIP-3009 Integration:** Strict 6-decimal math everywhere ([`packages/qlear-sdk/src/tusd8.ts`](packages/qlear-sdk/src/tusd8.ts)), front-run-safe `receiveWithAuthorization` with `(chainId, treasury, depositId)` nonces, and `ERC-1271` contract-wallet support.
  3. **Live `bundler.qday.info` `ERC-4337` Kernel v3.1 Client:** [`packages/qlear-sdk/src/smartAccount.ts`](packages/qlear-sdk/src/smartAccount.ts) solves both Aevum bundler constraints: pre-deploying unstaked `KernelFactory v3.1` accounts (`initCode: "0x"` for ERC-7562) and pricing from `rundler_maxPriorityFeePerGas` (`~1.2 gwei`) with a non-Python `User-Agent`.
  4. **Full `ERC-8004` Triad + Official Aevum Registry Bridge:** [`contracts/src/QlearERC8004Registry.sol`](contracts/src/QlearERC8004Registry.sol) implements Confirmation of Payee (with read-through `hasOfficialIdentity` to `0xF45E7f39Caba1d2055f613970575a7e7069636Be`), weighted Reputation, and `validationRequest` / `validationResponse`.
  5. **Cross-SDK `ML-DSA-65` Compatibility:** [`packages/qlear-sdk/src/pqc.ts`](packages/qlear-sdk/src/pqc.ts) matches QDay's Go `qday-pqc-sdk/v2/` BIP-39 (18/24-word) -> SHAKE256 seed derivation and verifies `1,952B` keys + `3,309B` signatures against live `0x3066c6fff86d50FcEC743A6CD9f363e710919919`.
  6. **Fast Blockscout + 1,000-Block Log Backfill & Abelian `zkevm_*` Finality:** [`packages/qlear-sdk/src/logsAndFinality.ts`](packages/qlear-sdk/src/logsAndFinality.ts) combines single-call Blockscout log backfill with `<= 1,000`-block `getLogsChunked` head top-up and tracks `zkevm_batchNumberByBlockNumber`, `zkevm_virtualBatchNumber`, and `zkevm_verifiedBatchNumber`.
- **Comprehensive Test, Invariant & Benchmark Coverage (`101` Keyless / `110` With Fork RPC + `32/32` Security Benchmark):** `45` keyless Foundry tests (`20` in `QlearSLANoteAnd8004.t.sol` + `24` in `QlearHybridTreasury.t.sol` including `3` property-based fuzz suites x `1,024` runs = `3,072` fuzz runs + `1` stateful multi-actor invariant suite in `QlearInvariant.t.sol` checking `4` conservation laws across `64` runs / `1,600` calls), plus `56` TypeScript Vitest tests (`46` in `@qlear/sdk` across 7 suites + `10` in `@qlear/mcp` across 2 suites) = `101` keyless tests in CI, plus `9` live Chain `44005` fork tests in `contracts/test/fork/AevumLiveFork.t.sol` (`110` total when run with `--fork-url`), `pnpm benchmark` (`32/32` keyless adversarial & SLA vectors against live Chain `44005`), and GitHub Actions CI ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)).

---

### 4. Real-World Utility and Market Potential (15 Points)

- **Target Buyers & Immediate Willingness to Pay:**
  1. **Autonomous AI Procurement & Paid `x402` API Marketplaces:** Engineering teams deploying autonomous research, market-data, inference, and coding agents (`@qlear/mcp` for Claude Code / Cursor) need programmatic refunds when paid APIs degrade or hallucinate malformed schemas.
  2. **Cross-Border B2B Milestone & Wholesale Invoicing:** Importers and enterprise buyers refuse irreversible upfront crypto wires, while suppliers cannot afford 30–60 day receivable lockups. Qlear gives buyers programmatic SLA chargebacks *and* gives suppliers 1-transaction `ERC-6551` invoice factoring (`factorNote`).
- **Sustainable Unit Economics (`0.25%` Clearing Fee):** `QlearSLANote` charges a configurable `0.25%` (`25 bps`, hard-capped at `50 bps` in `QlearSLANote.sol:75`) *only* when an SLA validates and settles (`0 bps` on breach chargebacks), cutting merchant fees by `>90%` vs. `2.9% + $0.30` card rails and enabling `$0.05` micropayments (`$0.000125` fee) where fixed `$0.30` card fees fail.
- **Concrete Path to QDay Mainnet:** Ready for QDay Phase 1.5 Mainnet (`USD8` payment network, Q1 2027) and architected behind `IPQCVerifier` (`updatePQCVerifierWithQuantumSeal`) so QDay's Phase 2 native `ML-DSA-65` precompile drops governance gas from `~3.7M` to native precompile cost with zero asset migration.
- **Distribution & Ecosystem Adoption:**
  1. **npm SDK & MCP Server Releases:** Publish `@qlear/sdk` and `@qlear/mcp` to npm (`npx @qlear/mcp`) so TypeScript agent builders, API sellers (`x402Seller.ts`), and `viem` apps adopt `x402` SLA escrow, Confirmation of Payee, factor quoting, and `ML-DSA-65` rotation in minutes.
  2. **MCP Directory Distribution:** List `@qlear/mcp`'s 7 stdio tools (`qlear_verify_payee`, `qlear_get_mandate_status`, `qlear_pay_x402_sla`, `qlear_inspect_sla_note`, `qlear_resolve_or_chargeback`, `qlear_check_finality`, `qlear_quote_factor_note`) in public MCP registries for Claude Code, Cursor, and autonomous coding/research agents.
  3. **Drop-In `x402` Seller SDK & Middleware:** Package `buildX402SlaQuote`, `buildX402SlaHeaders`, `verifyX402SlaNoteOnChain`, and `quoteReceivableFactorTerms` ([`packages/qlear-sdk/src/x402Seller.ts`](packages/qlear-sdk/src/x402Seller.ts)) alongside `web/src/app/api/x402/*` so Next.js, Hono, Express, and Cloudflare Worker APIs offer buyers SLA-backed refunds and instant `factorNote` liquidity without custom billing.
  4. **QDay Merchant & B2B Invoice Onboarding:** Onboard QDay merchants through `QlearERC8004Registry` (`registerVerifiedPayee` + Official `ERC-8004` `hasOfficialIdentity` bridge) and 1-tx `QlearTreasuryFactory` enterprise vault creation.

---

### 5. Safety, Trust and Controls (15 Points)

- **Least-Privilege Mandates & Non-Reverting 3-Strike Auto-Lockout:** Agents operate under `maxPerTx`, rolling 24h `dailyCap`, `validUntil`, `minVendorScore`, and `epoch`. Policy violations (`PayeeNotVerified`, `VendorScoreTooLow`, `OverPerTxCap`, `OverDailyCap`) record persistent on-chain strikes without reverting (`QlearHybridTreasury.sol:695-713, 773-788`), locking the agent on strike 3 (`AgentLockedOut`) with `0 tUSD8` moved.
- **3-Layer Prompt-Injection Protection:**
  1. `parseX402Quote()` extracts payment parameters exclusively from typed quote structures, ignoring free-form vendor narrative text.
  2. `detectPromptInjection()` and `quarantineVendorPayloadForModel()` ([`packages/qlear-mcp/src/tools.ts:276-312`](packages/qlear-mcp/src/tools.ts)) quarantine system-override directives, rogue wallet redirects, and hidden Unicode control chars before LLM ingestion.
  3. Isolated MCP signer keys never enter model context, and `QlearHybridTreasury` enforces `ERC-8004` Confirmation of Payee on-chain even if an agent runtime is fully compromised.
- **Fast Freeze vs. Quantum-Sealed Unfreeze & Recovery:** `brakeKey` freezes the treasury in `29,953 gas` (`triggerBrake`) and holds zero spend power. Compromising the ECDSA `owner` key alone cannot unfreeze, sweep, raise `treasuryDailyCeiling`, or re-arm a locked agent (`MissingMLDSA65QuantumSeal`), while the legitimate owner rotates a compromised ECDSA key in place via `rotateOwnerWithQuantumSeal` (`3,831,967` call gas / `4,091,023` tx gas).
- **14 Documented Attack Scenarios & Verifiable Audit Trails:** Every `ERC-6551` Note vault stores an on-chain `HistoryEntry[]` audit log (`getNoteHistory`), and [`docs/THREAT_MODEL.md`](docs/THREAT_MODEL.md) maps 14 concrete attacks to exact contract checks and tests.
- **Baseline Comparison (`VulnerablePayAndPrayVault` vs. Qlear):** In [`contracts/test/QlearHybridTreasury.t.sol`](contracts/test/QlearHybridTreasury.t.sol) (`test_negativeControl_vulnerableVaultAllowsAllThreeExploitsThatQlearStops`), a standard `100 tUSD8` direct-pay agent vault loses all **`100 tUSD8` (`3/3` exploits)** across a faulty vendor delivery (`10 tUSD8`), a prompt-injected rogue transfer (`40 tUSD8`), and a stolen ECDSA owner sweep (`50 tUSD8`). Across the same three exploit vectors, all **`14/14` documented attack scenarios** in `docs/THREAT_MODEL.md`, and all **`32/32` live Chain `44005` vectors** in `pnpm benchmark` (`scripts/benchmark-security.mjs`), Qlear enforces deterministic stops with **`0.000000 tUSD8` lost** (vs `0.640000 tUSD8` lost on raw `x402` across the 8 SLA failure vectors).

---

### 6. Demo Clear and Well-Structured (10 Points)

- **Covers Happy Path, SLA Failure Recovery, Prompt Injection, and Quantum Key-Theft in One Flow:** Both the web console (`/`) and `bash scripts/demo-fork.sh` walk cleanly through Act 1 (`x402` verified checkout & settlement), 1-tx `ERC-6551` Receivable Factoring (`factorNote`), Act 2 (`12/100` corrupted delivery -> automatic `tUSD8` chargeback refund), and Act 3 (3-strike `AgentLockedOut` + mined `MissingMLDSA65QuantumSeal` revert + `3,309-byte` `ML-DSA-65` in-place owner key rotation).
- **Reproducible Offline/Fork & Live Chain `44005` Modes:** Never fabricates transaction hashes; `/api/relay` refuses public Anvil keys on Chain `44005`, pre-simulates calls via `eth_call`, and surfaces read-only RPC inspection cleanly if a hosted relayer budget is exhausted.

---

### 7. Comprehensive Documentation (10 Points)

| Document | Contents |
| :--- | :--- |
| [`README.md`](README.md) | Problem/mechanism summary, 60-second verification table, live UI gallery, Chain `44005` integration table, `@qlear/sdk` & `@qlear/mcp` APIs, baseline comparison, distribution plan, environment reference, and mainnet upgrade path. |
| [`VERIFY.md`](VERIFY.md) | Keyless `pnpm verify:onchain` and copy-paste `cast call` commands verifying all 7 contracts, Notes `#1..#4`, and Abelian finality on Chain `44005`. |
| [`JUDGING.md`](JUDGING.md) | 1-to-1 rubric alignment across all 7 criteria (`20/15/15/15/15/10/10`), 3-minute verification path, baseline comparison, and deployment boundary / mainnet readiness. |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | Two-plane execution design, contract breakdown, 3 formal Mermaid state machines (`NoteStatus`, `AgentMandate` 3-strike tripwire, Abelian `zkevm_*` finality), digest equations, Aevum platform adaptations, and 4 conservation invariants. |
| [`docs/THREAT_MODEL.md`](docs/THREAT_MODEL.md) | 8-actor key capability matrix, 14 concrete attack scenarios mapped to Solidity lines & Foundry tests, prompt-injection quarantine design, and residual risk analysis. |
| [`docs/EVIDENCE.md`](docs/EVIDENCE.md) | 7 Blockscout-verified Chain `44005` contracts, 27 live testnet proof transactions + `bundler.qday.info` `UserOperation`, 17-step fork reproduction matrix, `32/32` `pnpm benchmark` proof, and `101` keyless + `9` fork (`110` total) test inventory. |
| [`NOTICE.md`](NOTICE.md) & [`LICENSE`](LICENSE) | MIT license and complete third-party open-source attribution (`OpenZeppelin v5.0.2`, `Aevum Starter Kit`, `eth-act/ml-dsa-fv`, `@noble/post-quantum`, `viem`). |

---

## Deployment Boundary & Mainnet Readiness

1. **Testnet Deployment, Verification Coverage & Scheduled Phase 1.5 Audit:** All 7 Qlear contracts are live and Blockscout-verified on QDay Aevum Testnet (`Chain ID 44005`) and reproducible on local Shanghai forks (`440050`) with official `tUSD8`. Automated verification spans `101` keyless tests (`45` Foundry including `3` fuzz suites x `1,024` runs and `4` stateful conservation invariants across `64` runs / `1,600` calls, plus `56` Vitest tests), `9` live fork tests (`110` total with `--fork-url`), and `32/32` live `pnpm benchmark` vectors, preceding the scheduled Phase 1.5 third-party security audit before mainnet real-value `USD8` custody.
2. **Two-Plane `ML-DSA-65` + Abelian L1 Anchoring Boundary:** Qlear's `ML-DSA-65` Quantum Seal protects **treasury root governance** (unfreezing, sweeping reserves, raising `treasuryDailyCeiling`, resetting 3-strike lockouts, rotating `owner`/`brakeKey`, and upgrading `IPQCVerifier`). On QDay Aevum Phase 1 / 1.5 today, L2 block sequencing, the `tUSD8` token contract admin, `EntryPoint v0.7` UserOp envelopes, and short-lived scoped agent session keys use classical `secp256k1` ECDSA keys, while finalized L2 state batches inherit post-quantum history anchoring from **Abelian L1** (`Phase 0`). Full native PQC transaction accounts and consensus keys ship across QDay PQC Roadmap Phases 2-5.
3. **Crypto-Agile `IPQCVerifier` Phase 2 Precompile Upgradeability:** Calling the live `eth-act/ml-dsa-fv` verifier (`0x3066...9919`) costs `~3.7M-3.8M gas` per root governance action. Qlear isolates that cost strictly to rare CFO control-plane mutations (`0` lattice gas on normal agent orders) and exposes `updatePQCVerifierWithQuantumSeal` to upgrade in place to QDay's Phase 2 native `ML-DSA-65` precompile with zero contract migration or fund movement.
4. **`ERC-8004` Validator Path to Phase 3 Decentralization:** In this testnet release, SLA evaluation (`evaluateSLADelivery`) is submitted by a designated deterministic SLA verifier address (`validatorAddress`). A compromised validator can never divert locked `tUSD8` to an arbitrary third party (it can only settle to `ownerOf(noteId)` or refund `refundRecipient`), and Phase 3 mainnet deployments can point `validatorAddress` to staked multi-oracle committees, TEE attestation verifiers, or zkTLS delivery proofs over the same interface.
