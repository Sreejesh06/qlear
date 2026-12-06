# Judge Evaluation Guide — Qlear

Qlear is a programmable `tUSD8` SLA clearinghouse and hybrid post-quantum (`NIST FIPS 204 ML-DSA-65`) treasury protocol built natively for **QDay Aevum Testnet (`Chain ID 44005`)**.

This document maps Qlear 1-to-1 against all **seven official Aevum Builder Challenge #1 judging criteria (`100 points total`)**, linking every architectural claim to exact source files, automated tests, and commands a judge can run in under three minutes.

---

## 3-Minute Verification Walkthrough

| Time | Action | What You Will Verify |
| :--- | :--- | :--- |
| **0:00 – 0:45** | Open `/` in the web console and click **Run All 3 Acts Live** (no wallet extension or faucet required; optional **Connect Wallet** sits top-right for MetaMask / Rabby on `44005` or `440050`). | **Act 1:** `HTTP 402` quote -> `ERC-8004` Confirmation of Payee -> `0.05 tUSD8` locked in `ERC-6551` SLA Note `#1` -> `100/100` validation -> vendor settlement; **Act 2:** Faulty API truncated JSON -> `12/100` `ERC-8004` score -> **automatic on-chain `0.08 tUSD8` chargeback refund** to Treasury; **Act 3:** Prompt-injection 3-strike `AgentLockedOut` + stolen CFO ECDSA key rejected by `MissingMLDSA65QuantumSeal` + `3,309-byte` `ML-DSA-65` in-place key rotation. |
| **0:45 – 1:30** | Visit `/notes`, `/treasury`, and `/developers` in the console. | On `/notes`: inspect each Note's deterministic `ERC-6551` Token-Bound Vault, audit trail, Abelian finality stage, and execute **1-Click Receivable Factoring (`factorNote`)**. On `/developers`: flip 1 byte of a browser-generated `ML-DSA-65` signature against Chain `44005`'s live `0x3066...9919` verifier (`0 gas`) and watch verification flip `true -> false`. |
| **1:30 – 3:00** | Run `bash scripts/verify-live.sh` and `bash scripts/demo-fork.sh` from a terminal. | Probes live `rpc-test.qday.info` (`0xabe5`, `tUSD8`, `EntryPoint v0.7`, `KernelFactory v3.1`, `ERC-8004`, `ML-DSA-65` verifier, `zkevm_verifiedBatchNumber`) and `bundler.qday.info`, confirms `0` Cancun opcodes across `18` bytecode blobs, runs all `104` automated tests (`54` Foundry tests including `3,072` fuzz runs, `1,600` invariant calls & `9` live Chain `44005` fork tests + `50` Vitest tests across `@qlear/sdk` & `@qlear/mcp`), and executes all 17 E2E fork transactions with invariant checks. |

---

## Criterion-by-Criterion Rubric Alignment (100 Points)

### 1. Innovation and Originality (20 Points)

- **Solves Irreversible "Pay-and-Pray" Commerce Rather Than Static Pre-Spend Caps:** Standard agent wallets only check spending limits *before* transferring tokens; once `tUSD8` leaves the wallet, payment is irreversible even if an `x402` API returns HTTP 504 or corrupted JSON. Qlear turns every payment into a reversible, self-custodying **`ERC-6551` SLA Clearing Note** adjudicated on-chain by the **`ERC-8004` Validation Registry**:
  - Contract implementation: [`contracts/src/QlearSLANote.sol`](contracts/src/QlearSLANote.sol) (lines `230–397`) and [`contracts/src/QlearNoteAccount.sol`](contracts/src/QlearNoteAccount.sol) (lines `57–166`).
  - Automatic chargeback execution: [`QlearSLANote.sol:344-385`](contracts/src/QlearSLANote.sol) (`onValidationResponse`) and [`QlearERC8004Registry.sol:353-387`](contracts/src/QlearERC8004Registry.sol) (`validationResponse`).
- **1-Transaction B2B Receivable Factoring on `ERC-6551` Invoice Vaults:** Because every funded SLA Note is a standard `ERC-721` owning a deterministic `ERC-6551` vault holding real locked `tUSD8`, a supplier awaiting milestone validation can sell the Note to a liquidity desk in one transaction (`factorNote` or gasless EIP-3009 `factorNoteWithAuthorization`). Upon passing validation, `tUSD8` settles directly to `ownerOf(noteId)` while preserving buyer chargeback protection if the SLA fails:
  - Contract implementation: [`QlearSLANote.sol:307-341`](contracts/src/QlearSLANote.sol).
  - Verified in: `QlearSLANoteAnd8004.t.sol::test_slaNote_factorNoteOneTxReceivableFactoringSettlesToFactor`, `test_slaNote_factorNoteWithGaslessEIP3009Authorization`, `test_slaNote_factoredNoteStillProtectsBuyerWithChargebackOnSLABreach`, and `AevumLiveFork.t.sol::test_fork44005_act1b_vendorReceivableFactoringOnRealTUSD8`.
- **Two-Plane Level-2 Hybrid Post-Quantum Treasury (Fast Classical Edge + `ML-DSA-65` Root Sovereignty):** Amortizes the `3.67M–3.88M gas` cost of on-chain lattice signature verification by keeping routine deposits (`124k–156k gas`), policy strike checks (`63k–73k gas`), emergency freezes (`29,953 gas`), and `ERC-6551` SLA Note orders (`1.03M–1.15M gas`) on fast classical mandates while requiring a real `3,309-byte` **NIST FIPS 204 `ML-DSA-65`** signature for all 6 root governance actions—including **in-place Phase 4 ECDSA owner key rotation without migrating assets** (`rotateOwnerWithQuantumSeal`):
  - Contract implementation: [`contracts/src/QlearHybridTreasury.sol`](contracts/src/QlearHybridTreasury.sol) (lines `538–665`, `782–811`) and [`contracts/src/pqc/EthActMLDSA65Adapter.sol`](contracts/src/pqc/EthActMLDSA65Adapter.sol).

---

### 2. User Experience and Presentation (15 Points)

- **Zero-Wallet, Zero-Faucet 30-Second Onboarding + Real Browser Wallet Support:**
  - First-time judges run all 3 Acts immediately using an ephemeral session key and an in-browser NIST FIPS 204 `ML-DSA-65` keypair generated via `@noble/post-quantum` ([`web/src/lib/sessionKeys.tsx`](web/src/lib/sessionKeys.tsx))—keys stay in the visitor's browser.
  - Visitors with MetaMask, Rabby, or any `EIP-6963` wallet connect via [`web/src/components/ConnectWalletButton.tsx`](web/src/components/ConnectWalletButton.tsx), which executes `wallet_switchEthereumChain` / `wallet_addEthereumChain` (`0xabe5` or `0x6b6f2`) *before* `eth_requestAccounts` so MetaMask never binds the session to the wrong network.
- **Four Purpose-Built Institutional Views With Clear Semantic Status Feedback:**
  - `/` ([`web/src/app/page.tsx`](web/src/app/page.tsx)): 2-sentence lead, live Chain `44005` / Fork `440050` telemetry bar (block height, `tUSD8` link, live `zkevm_verifiedBatchNumber` Abelian finality batch), and interactive 3-Act Theatre.
  - `/notes` ([`web/src/app/notes/page.tsx`](web/src/app/notes/page.tsx)): `ERC-6551` SLA Note ledger, vault audit history (`FUNDED`, `FACTORED`, `SETTLED`, `CHARGEBACK_REFUNDED`), Abelian finality stage tracker, and 1-click `factorNote` factoring desk.
  - `/treasury` ([`web/src/app/treasury/page.tsx`](web/src/app/treasury/page.tsx)): Gasless EIP-3009 treasury funding, mandate configuration, live `checkOrder()` preflight simulator, `29,953`-gas Emergency Brake, and `ML-DSA-65` quantum-sealed key rotation.
  - `/developers` ([`web/src/app/developers/page.tsx`](web/src/app/developers/page.tsx)): Live 0-gas `ML-DSA-65` tamper tester against Chain `44005`'s `0x3066...9919` contract, RPC evidence re-reader, `x402` curl recipes, and `@qlear/mcp` setup.
- **Accessible, Responsive & Honest Error States:** Mobile-responsive (`390x844` and desktop), tabular numeric alignment (`tabular-nums`) for all `tUSD8` amounts and hashes, `prefers-reduced-motion` support ([`web/src/lib/useReducedMotion.ts`](web/src/lib/useReducedMotion.ts)), and distinct messaging for pending tx, confirmed tx, mined on-chain revert, wallet rejection, and read-only RPC mode ([`web/src/lib/errors.ts`](web/src/lib/errors.ts)).

---

### 3. Technical Quality and Platform Integration (15 Points)

- **Deep Native QDay Aevum (`Chain 44005`) Engineering:**
  1. **Shanghai EVM Enforced in Build & CI:** `evm_version = "shanghai"` (`solc 0.8.24`, OpenZeppelin `v5.0.2`), verified on every build by [`tools/check-shanghai.mjs`](tools/check-shanghai.mjs) (`18` bytecode blobs checked, `0` Cancun opcodes).
  2. **Official `tUSD8` (`0x4565...3483`) 6-Decimal & Order-Bound EIP-3009 Integration:** Strict 6-decimal math everywhere ([`packages/qlear-sdk/src/tusd8.ts`](packages/qlear-sdk/src/tusd8.ts)), front-run-safe `receiveWithAuthorization` with `(chainId, treasury, depositId)` nonces, and `ERC-1271` contract-wallet support.
  3. **Live `bundler.qday.info` `ERC-4337` Kernel v3.1 Client:** [`packages/qlear-sdk/src/smartAccount.ts`](packages/qlear-sdk/src/smartAccount.ts) solves both Aevum bundler constraints—pre-deploying unstaked `KernelFactory v3.1` accounts (`initCode: "0x"` for ERC-7562) and pricing from `rundler_maxPriorityFeePerGas` (`~1.2 gwei`) with a non-Python `User-Agent`.
  4. **Full `ERC-8004` Triad + Official Aevum Registry Bridge:** [`contracts/src/QlearERC8004Registry.sol`](contracts/src/QlearERC8004Registry.sol) implements Confirmation of Payee (with read-through `hasOfficialIdentity` to `0xF45E7f39Caba1d2055f613970575a7e7069636Be`), weighted Reputation, and `validationRequest` / `validationResponse`.
  5. **Cross-SDK `ML-DSA-65` Compatibility:** [`packages/qlear-sdk/src/pqc.ts`](packages/qlear-sdk/src/pqc.ts) matches QDay's Go `qday-pqc-sdk/v2/` BIP-39 (18/24-word) -> SHAKE256 seed derivation and verifies `1,952B` keys + `3,309B` signatures against live `0x3066c6fff86d50FcEC743A6CD9f363e710919919`.
  6. **Fast Blockscout + 1,000-Block Log Backfill & Abelian `zkevm_*` Finality:** [`packages/qlear-sdk/src/logsAndFinality.ts`](packages/qlear-sdk/src/logsAndFinality.ts) combines single-call Blockscout log backfill with `<= 1,000`-block `getLogsChunked` head top-up and tracks `zkevm_batchNumberByBlockNumber`, `zkevm_virtualBatchNumber`, and `zkevm_verifiedBatchNumber`.
- **Comprehensive Test & Invariant Coverage (`104 / 104` Automated Tests Passing):** `54` Foundry tests (`41` unit/negative-control + `3` property-based fuzz suites x `1,024` runs = `3,072` fuzz runs + `1` stateful multi-actor invariant suite checking `4` conservation laws across `64` runs / `1,600` calls + `9` live Chain `44005` fork tests) plus `50` TypeScript Vitest tests (`40` in `@qlear/sdk` across 6 suites + `10` in `@qlear/mcp` across 2 suites) and GitHub Actions CI ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)).

---

### 4. Real-World Utility and Market Potential (15 Points)

- **Target Buyers & Immediate Willingness to Pay:**
  1. **Autonomous AI Procurement & Paid `x402` API Marketplaces:** Engineering teams deploying autonomous research, market-data, inference, and coding agents (`@qlear/mcp` for Claude Code / Cursor) need programmatic refunds when paid APIs degrade or hallucinate malformed schemas.
  2. **Cross-Border B2B Milestone & Wholesale Invoicing:** Importers and enterprise buyers refuse irreversible upfront crypto wires, while suppliers cannot afford 30–60 day receivable lockups. Qlear gives buyers programmatic SLA chargebacks *and* gives suppliers 1-transaction `ERC-6551` invoice factoring (`factorNote`).
- **Sustainable Unit Economics (`0.25%` Clearing Fee):** `QlearSLANote` charges a configurable `0.25%` (`25 bps`, hard-capped at `50 bps` in `QlearSLANote.sol:75`) *only* when an SLA validates and settles (`0 bps` on breach chargebacks)—cutting merchant fees by `>90%` vs. `2.9% + $0.30` card rails and enabling `$0.05` micropayments (`$0.000125` fee) where fixed `$0.30` card fees fail.
- **Concrete Path to QDay Mainnet:** Ready for QDay Phase 1.5 Mainnet (`USD8` payment network, Q1 2027) and architected behind `IPQCVerifier` (`updatePQCVerifierWithQuantumSeal`) so QDay's Phase 2 native `ML-DSA-65` precompile drops governance gas from `~3.7M` to native precompile cost with zero asset migration.

---

### 5. Safety, Trust and Controls (15 Points)

- **Least-Privilege Mandates & Non-Reverting 3-Strike Auto-Lockout:** Agents operate under `maxPerTx`, rolling 24h `dailyCap`, `validUntil`, `minVendorScore`, and `epoch`. Policy violations (`PayeeNotVerified`, `VendorScoreTooLow`, `OverPerTxCap`, `OverDailyCap`) record persistent on-chain strikes without reverting (`QlearHybridTreasury.sol:695-713`), locking the agent on strike 3 (`AgentLockedOut`) with `0 tUSD8` moved.
- **3-Layer Prompt-Injection Protection:**
  1. `parseX402Quote()` extracts payment parameters exclusively from typed quote structures, ignoring free-form vendor narrative text.
  2. `detectPromptInjection()` and `quarantineVendorPayloadForModel()` ([`packages/qlear-mcp/src/tools.ts:242-278`](packages/qlear-mcp/src/tools.ts)) quarantine system-override directives, rogue wallet redirects, and hidden Unicode control chars before LLM ingestion.
  3. Isolated MCP signer keys never enter model context, and `QlearHybridTreasury` enforces `ERC-8004` Confirmation of Payee on-chain even if an agent runtime is fully compromised.
- **Fast Freeze vs. Quantum-Sealed Unfreeze & Recovery:** `brakeKey` freezes the treasury in `29,953 gas` (`triggerBrake`) and holds zero spend power. Compromising the ECDSA `owner` key alone cannot unfreeze, sweep, raise `treasuryDailyCeiling`, or re-arm a locked agent (`MissingMLDSA65QuantumSeal`), while the legitimate owner rotates a compromised ECDSA key in place via `rotateOwnerWithQuantumSeal` (`3,831,967` call gas / `4,091,023` tx gas).
- **14 Documented Attack Scenarios & Verifiable Audit Trails:** Every `ERC-6551` Note vault stores an on-chain `HistoryEntry[]` audit log (`getNoteHistory`), and [`docs/THREAT_MODEL.md`](docs/THREAT_MODEL.md) maps 14 concrete attacks to exact contract checks and tests.

---

### 6. Demo Clear and Well-Structured (10 Points)

- **Covers Happy Path, SLA Failure Recovery, Prompt Injection, and Quantum Key-Theft in One Flow:** Both the web console (`/`) and `bash scripts/demo-fork.sh` walk cleanly through Act 1 (`x402` verified checkout & settlement), 1-tx `ERC-6551` Receivable Factoring (`factorNote`), Act 2 (`12/100` corrupted delivery -> automatic `tUSD8` chargeback refund), and Act 3 (3-strike `AgentLockedOut` + mined `MissingMLDSA65QuantumSeal` revert + `3,309-byte` `ML-DSA-65` in-place owner key rotation).
- **Reproducible Offline/Fork & Live Chain `44005` Modes:** Never fabricates transaction hashes; `/api/relay` refuses public Anvil keys on Chain `44005`, pre-simulates calls via `eth_call`, and surfaces read-only RPC inspection cleanly if a hosted relayer budget is exhausted.

---

### 7. Comprehensive Documentation (10 Points)

| Document | Contents |
| :--- | :--- |
| [`README.md`](README.md) | 2-sentence problem/mechanism summary, 60-second quickstart, Mermaid architecture & sequence diagrams, Chain `44005` integration table, `@qlear/sdk` & `@qlear/mcp` API references, unit economics, and Phase 1.5 -> Phase 4 mainnet roadmap. |
| [`JUDGING.md`](JUDGING.md) | 1-to-1 rubric alignment across all 7 criteria (`20/15/15/15/15/10/10`), 3-minute verification path, and explicit scope & honest limitations. |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | Two-plane execution design, contract breakdown, 3 formal Mermaid state machines (`NoteStatus`, `AgentMandate` 3-strike tripwire, Abelian `zkevm_*` finality), digest equations, Aevum platform adaptations, and 4 conservation invariants. |
| [`docs/THREAT_MODEL.md`](docs/THREAT_MODEL.md) | 8-actor key capability matrix, 14 concrete attack scenarios mapped to Solidity lines & Foundry tests, prompt-injection quarantine design, and residual risk analysis. |
| [`docs/EVIDENCE.md`](docs/EVIDENCE.md) | Live Chain `44005` contract verification table, Blockscout verification commands, 15-step transaction & gas ledger, and test suite inventory. |
| [`NOTICE.md`](NOTICE.md) & [`LICENSE`](LICENSE) | MIT license and complete third-party open-source attribution (`OpenZeppelin v5.0.2`, `Aevum Starter Kit`, `eth-act/ml-dsa-fv`, `@noble/post-quantum`, `viem`). |

---

## Scope and Honest Limitations

1. **Testnet Deployment & Unaudited Prototype:** All contracts operate on QDay Aevum Testnet (`Chain ID 44005`) and local Shanghai forks (`440050`) using test `tUSD8`. The codebase has not undergone an external security audit and must be audited prior to mainnet custody.
2. **Exact Boundary of `ML-DSA-65` Post-Quantum Protection:** Qlear's `ML-DSA-65` Quantum Seal protects **treasury root governance** (unfreezing, sweeping reserves, raising `treasuryDailyCeiling`, resetting 3-strike lockouts, rotating `owner`/`brakeKey`, and upgrading `IPQCVerifier`). On QDay Aevum Phase 1 / 1.5 today, L2 block sequencing, the `tUSD8` token contract admin, `EntryPoint v0.7` UserOp envelopes, and short-lived scoped agent session keys remain classical `secp256k1` ECDSA keys, while finalized L2 state batches inherit post-quantum history anchoring from **Abelian L1** (`Phase 0`). Full native PQC transaction accounts and consensus keys ship across QDay PQC Roadmap Phases 2–5.
3. **`ERC-8004` Validator Decentralization:** In this testnet release, SLA evaluation (`evaluateSLADelivery`) is submitted by a designated deterministic SLA verifier address (`validatorAddress`). While a compromised validator cannot divert locked `tUSD8` to an arbitrary third party (it can only trigger settlement to `ownerOf(noteId)` or chargeback refund to `refundRecipient`), mainnet B2B deployments should point `validatorAddress` to a staked multi-oracle committee, TEE attestation verifier, or zkTLS proof contract.
4. **Pure-Solidity `ML-DSA-65` Gas Cost Until Phase 2 Precompile:** Calling the live `eth-act/ml-dsa-fv` verifier (`0x3066...9919`) costs `~3.7M–3.8M gas` per root governance action. Qlear isolates that cost strictly to rare CFO control-plane mutations (`0` lattice gas on normal agent orders) and exposes `updatePQCVerifierWithQuantumSeal` to switch to QDay's Phase 2 native `ML-DSA-65` precompile in place.
