# Qlear System Architecture

Qlear is a programmable SLA clearinghouse and hybrid post-quantum (`ML-DSA-65`) treasury protocol deployed on **QDay Aevum Testnet** (`Chain ID 44005`, Shanghai EVM). It converts irreversible `tUSD8` transfers into reversible, self-custodying `ERC-6551` SLA Clearing Notes adjudicated by the `ERC-8004` Validation Registry, while separating low-gas agent execution from post-quantum root treasury control.

---

## 1. Two-Plane Execution Topology

Verifying a NIST FIPS 204 `ML-DSA-65` lattice signature inside pure Solidity costs ~3.7M gas, whereas an ECDSA or `ERC-4337` session call costs ~160k–260k gas. Qlear splits treasury authority across two execution planes so high-frequency `x402` API payments stay cheap and gasless to the buyer without exposing treasury reserves to a single ECDSA owner key.

```mermaid
flowchart TD
    subgraph OffChain["Client, Agent & Vendor Edge"]
        Owner["Treasury Owner (ECDSA Wallet + 1952B ML-DSA-65 Key)"]
        Brake["Emergency Brake Key (ECDSA Freeze-Only)"]
        Agent["Buyer Agent (EOA / Kernel v3.1 AA / @qlear/mcp)"]
        Vendor["x402 API or B2B Supplier (ERC-8004 Verified Handle)"]
        Factor["Receivable Factor (Liquidity Desk)"]
        Verifier["Deterministic SLA Verifier (Latency + SHA-256 Schema)"]
    end

    subgraph Aevum["QDay Aevum Testnet (Chain 44005 - Shanghai EVM)"]
        Treasury["QlearHybridTreasury.sol"]
        Factory["QlearTreasuryFactory.sol"]
        Adapter["EthActMLDSA65Adapter.sol (IPQCVerifier)"]
        RawPQC["Live ML-DSA-65 Verifier (0x3066c6...9919)"]
        Note["QlearSLANote.sol (ERC-721 QNOTE)"]
        TBA["QlearERC6551Registry.sol + QlearNoteAccount.sol"]
        Reg8004["QlearERC8004Registry.sol + Official ERC-8004 (0xF45E...36Be)"]
        TUSD8["Official tUSD8 (0x4565...3483 - 6 Decimals, EIP-3009)"]
    end

    Factory -->|"Deploy Isolated Session Treasury"| Treasury
    Owner -->|"Gasless EIP-3009 ReceiveWithAuthorization"| TUSD8
    TUSD8 -->|"Pull Principal into Treasury"| Treasury
    Owner -->|"Root Governance: ECDSA + 3309B ML-DSA-65 Seal"| Treasury
    Treasury -->|"staticcall(pk || sig || digest)"| Adapter
    Adapter --> RawPQC
    Brake -->|"triggerBrake() (29,953 gas)"| Treasury
    Agent -->|"openSLAOrder / UserOp via bundler.qday.info"| Treasury
    Treasury -->|"1. verifyPayee() CoP + Min Score"| Reg8004
    Treasury -->|"2. Mint Note & Lock tUSD8"| Note
    Note -->|"CREATE2 Deterministic Vault"| TBA
    Vendor -->|"Optional 1-Tx factorNote()"| Factor
    Verifier -->|"3. validationResponse(requestHash, score)"| Reg8004
    Reg8004 -->|"onValidationResponse Callback"| Note
    TBA -->|"score >= minScore: Disburse Payout to Note Owner"| Vendor
    TBA -->|"score < minScore or Timeout: Auto-Chargeback Refund"| Treasury
```

| Execution Plane | Authorized Signers | Gas Profile | Permitted Operations |
| :--- | :--- | :--- | :--- |
| **Fast Edge Plane** | Scoped Agent Key (`EOA`, `EIP-712`, `ERC-1271`, `ERC-4337` Kernel v3.1) | `~73k–1.18M gas` (`124k` EIP-3009 deposit, `0 tQDAY` to buyer via relayer/bundler) | `openSLAOrder`, `openSLAOrderWithSig`, `checkOrder` within `maxPerTx`, rolling 24h `dailyCap`, `validUntil`, `minVendorScore`, and `ERC-8004` Confirmation of Payee |
| **Fast Defense Plane** | `brakeKey` or `owner` (ECDSA) | `29,953 gas` (`triggerBrake`) | `triggerBrake` (freezes all outgoing mandates immediately), `revokeMandate` (increments mandate `epoch`, invalidating queued signatures) |
| **Post-Quantum Control Plane** | `owner` (`ECDSA` / `ERC-1271`) **AND** `ML-DSA-65` Key matching `pqcPublicKeyHash` | `3,667,739` verifier median (`3,831,967` `rotateOwnerWithQuantumSeal`; drops to native precompile cost in QDay Phase 2) | `unfreezeWithQuantumSeal`, `rotateOwnerWithQuantumSeal`, `sweepTreasuryWithQuantumSeal`, `updateTreasuryCeilingWithQuantumSeal`, `resetAgentStrikesWithQuantumSeal`, `updatePQCVerifierWithQuantumSeal` |

---

## 2. Smart Contract Architecture

All contracts compile under `solc 0.8.24` with `evm_version = "shanghai"`, `optimizer = true`, and `optimizer_runs = 200`. Every compiled creation and runtime bytecode artifact is scanned by `tools/check-shanghai.mjs` to guarantee zero Cancun opcodes (`MCOPY`, `TLOAD`, `TSTORE`, `BLOBHASH`, `BLOBBASEFEE`).

| Contract | Source File | Responsibility |
| :--- | :--- | :--- |
| `QlearHybridTreasury` | `contracts/src/QlearHybridTreasury.sol` | Holds working-capital `tUSD8`, processes order-bound gasless EIP-3009 deposits, enforces scoped agent mandates with a non-reverting 3-strike lockout tripwire, exposes a `29,953`-gas emergency brake, and gates all 6 root governance mutations behind `ECDSA + ML-DSA-65` hybrid verification. |
| `QlearTreasuryFactory` | `contracts/src/QlearTreasuryFactory.sol` | Deploys isolated `QlearHybridTreasury` instances bound to any wallet or ephemeral browser session's ECDSA owner, brake key, and `ML-DSA-65` `pqcPublicKeyHash` in a single transaction. |
| `QlearSLANote` | `contracts/src/QlearSLANote.sol` | Mints `ERC-721` SLA Clearing Notes (`QNOTE`), deploys each Note's deterministic `ERC-6551` Token-Bound Vault, locks `tUSD8` principal, executes 1-tx receivable factoring (`factorNote` / `factorNoteWithAuthorization`), and settles or refunds funds automatically upon `ERC-8004` validation or deadline timeout. |
| `QlearNoteAccount` | `contracts/src/QlearNoteAccount.sol` | `ERC-6551` Token-Bound Vault implementation (`IERC6551Account`, `IERC6551Executable`, `IERC1271`) holding each Note's escrowed `tUSD8` and immutable-append `HistoryEntry[]` audit log (`FUNDED`, `FACTORED`, `CLEARING_FEE`, `SETTLED`, `CHARGEBACK_REFUNDED`). Protects locked `tUSD8` against direct withdrawal while `isEscrowLocked(noteId)` is true. |
| `QlearERC6551Registry` | `contracts/src/QlearERC6551Registry.sol` | Canonical Shanghai-safe `ERC-6551` registry deploying deterministic 173-byte `ERC-1167` minimal proxies via `CREATE2` with appended `(salt, chainId, tokenContract, tokenId)` immutable context footers. |
| `QlearERC8004Registry` | `contracts/src/QlearERC8004Registry.sol` | Implements the full `ERC-8004` Trustless Agents triad: Confirmation of Payee (`verifyPayee` with read-through bridge to Official Aevum `ERC-8004` `0xF45E7f39Caba1d2055f613970575a7e7069636Be`), weighted Reputation scores (`submitFeedback`, `recordSLAOutcome`), and objective Validation (`validationRequest`, `validationResponse`, `getValidationStatus`, `getSummary`). |
| `EthActMLDSA65Adapter` | `contracts/src/pqc/EthActMLDSA65Adapter.sol` | Adapts `IPQCVerifier.verify(publicKey, message, signature)` to the live selectorless `eth-act/ml-dsa-fv` v3 contract on Chain `44005` (`0x3066c6fff86d50FcEC743A6CD9f363e710919919`) using `staticcall(abi.encodePacked(publicKey, signature, message))`. |
| `CrystalDilithiumAdapter` | `contracts/src/mocks/CrystalDilithiumAdapter.sol` | Deterministic `1,952B / 3,309B` structural stand-in used only on empty local chain `31337` (`make anvil`) for fast thousand-run fuzz and stateful invariant suites where live Chain `44005` bytecode is absent. |

---

## 3. Protocol State Machines

### 3.1 `ERC-6551` SLA Clearing Note Lifecycle (`QlearSLANote.sol`)

Every order moves through a single-assignment terminal state machine (`Funded -> Settled` or `Funded -> ChargebackRefunded`). Once resolved, `NoteNotFunded` blocks any second settlement, duplicate refund, or late validation replay.

```mermaid
stateDiagram-v2
    [*] --> Funded: openNote() mints ERC-721 + deploys ERC-6551 vault + locks tUSD8
    Funded --> Funded: factorNote() or factorNoteWithAuthorization() transfers ERC-721 to Factor
    Funded --> Settled: validationResponse(score >= minValidationScore) disburses tUSD8 to ownerOf(noteId)
    Funded --> ChargebackRefunded: validationResponse(score < minValidationScore) refunds tUSD8 to refundRecipient
    Funded --> ChargebackRefunded: claimTimeoutChargeback() after block.timestamp > deadline refunds tUSD8
    Settled --> [*]
    ChargebackRefunded --> [*]
```

- **Receivable Factoring Inside `Funded` State:** While a Note is `Funded`, its initial vendor can sell the `ERC-721` Note to a factor for `purchasePrice <= amount` via `factorNote` or gasless EIP-3009 `factorNoteWithAuthorization`. The `ERC-6551` vault retains custody of the full `amount` of `tUSD8` and appends a `"FACTORED"` entry to `_history`. If `ERC-8004` validates delivery (`score >= minValidationScore`), `QlearSLANote` pays `ownerOf(noteId)` (the factor). If the vendor breaches the SLA (`score < minValidationScore` or timeout), the buyer's `refundRecipient` still receives a 100% automatic chargeback refund; credit risk sits cleanly with the underwriting factor rather than the buyer.
- **Two-Sided Seller `x402` Paywall & Actuarial Factor Quoter (`@qlear/sdk` + `@qlear/mcp`):** `packages/qlear-sdk/src/x402Seller.ts` provides framework-agnostic `buildX402SlaQuote` / `buildX402SlaHeaders` (`x402-sla/1.0`), `verifyX402SlaNoteOnChain` (enforcing `status === 1` `Funded`, `payeeHandleHash === keccak256(expectedPayeeHandle)`, `amount >= minAmountRaw`, `deadline > nowSeconds`, and live `ERC-6551` vault `tUSD8` balance), and `quoteReceivableFactorTerms` (also exposed as tool #7 `qlear_quote_factor_note` in `@qlear/mcp`) to compute deterministic `discountBps`, `netFactorProfitRaw`, `riskTier`, and `factorAuthorizationNonce` from live `ERC-8004` supplier reputation and time remaining to `deadline`.
- **Escrow Asset Protection (`QlearNoteAccount.execute`):** While `isEscrowLocked(noteId)` returns `true`, `QlearNoteAccount.execute` reverts with `EscrowLockedAssetProtected()` if the Note owner attempts any direct call targeting `settlementAsset()` (`tUSD8`) or `QlearSLANote`. After terminal settlement, the Note holder retains full `ERC-6551` smart-account execution over any residual non-escrow assets or receipts attached to the vault.

### 3.2 Scoped Agent Mandate & Non-Reverting 3-Strike Tripwire (`QlearHybridTreasury.sol`)

If an on-chain policy check reverted on unauthorized agent calls, a prompt-injected agent loop could probe payees and budgets indefinitely without leaving an on-chain strike counter. In `QlearHybridTreasury`, policy breaches inside `openSLAOrder` and `openSLAOrderWithSig` (`PayeeNotVerified`, `VendorScoreTooLow`, `OverPerTxCap`, `OverDailyCap`) **commit the state write** (`m.strikes += 1`), emit `PaymentBlocked`, move `0 tUSD8`, and return `(0, address(0))`.

```mermaid
stateDiagram-v2
    [*] --> MandateInactive
    MandateInactive --> MandateActive: configureMandate() by owner (epoch++)
    MandateActive --> StrikeRecorded: Policy breach (PayeeNotVerified / LowScore / OverCap) moves 0 tUSD8
    StrikeRecorded --> MandateActive: Valid order within caps (strikes < maxStrikes)
    StrikeRecorded --> AgentLockedOut: strikes == maxStrikes (default 3) emits AgentLockedOut
    MandateActive --> MandateInactive: revokeMandate() by owner or brakeKey (epoch++)
    MandateActive --> TreasuryFrozen: triggerBrake() by brakeKey or owner (29,953 gas)
    AgentLockedOut --> MandateActive: resetAgentStrikesWithQuantumSeal() + configureMandate() (requires ML-DSA-65)
    TreasuryFrozen --> MandateActive: unfreezeWithQuantumSeal() (requires ML-DSA-65)
```

- **Why Compromised `owner` Cannot Re-Arm a Locked Agent:** `configureMandate` checks `if (m.lockedOut) revert AgentIsLockedOut(agent, m.strikes)` (`QlearHybridTreasury.sol:291`). Even if an attacker compromises both the agent session key and the CFO's ECDSA `owner` wallet, they cannot clear `lockedOut` without producing a valid 3,309-byte `ML-DSA-65` signature in `resetAgentStrikesWithQuantumSeal`.
- **Signature Invalidation via `epoch`:** Every `configureMandate`, `revokeMandate`, and `resetAgentStrikesWithQuantumSeal` increments `m.epoch`. Because `SLA_ORDER_TYPEHASH` commits to `epoch` and `agentNonces[agent]`, revoking or rotating a mandate immediately invalidates any unsubmitted EIP-712/ERC-1271 order signatures held by a relayer.

### 3.3 QDay zkEVM to Abelian Post-Quantum L1 Finality (`@qlear/sdk`)

QDay Aevum is a Polygon CDK zkEVM Layer 2 whose state commitments anchor to **Abelian**, a lattice-based post-quantum Layer 1 (`QDay PQC Roadmap Phase 0`). `@qlear/sdk` (`checkAbelianFinality` in `packages/qlear-sdk/src/logsAndFinality.ts`) tracks every settlement receipt across QDay's `zkevm_*` JSON-RPC batch watermarks:

```mermaid
stateDiagram-v2
    [*] --> Pending: Tx broadcast to rpc-test.qday.info
    Pending --> Sequenced: Mined in L2 block (txBatch > zkevm_virtualBatchNumber)
    Sequenced --> Virtual: Batch data committed (txBatch <= zkevm_virtualBatchNumber)
    Virtual --> AbelianZKVerified: Validity proof verified & anchored (txBatch <= zkevm_verifiedBatchNumber)
    AbelianZKVerified --> [*]
```

---

## 4. End-to-End Sequence Flow (HTTP `x402` Checkout + `ERC-8004` Settlement / Chargeback)

```mermaid
sequenceDiagram
    autonumber
    participant Agent as "Buyer Agent (@qlear/sdk or @qlear/mcp)"
    participant API as "x402 Vendor Endpoint"
    participant Treasury as "QlearHybridTreasury"
    participant Note as "QlearSLANote + ERC-6551 Vault"
    participant Reg as "QlearERC8004Registry"

    Agent->>API: GET /api/x402/market-intel
    API-->>Agent: HTTP 402 Payment Required (typed quote: amount, payeeHandle, vendorWallet, minScore, schemaHash, orderRef)
    Note over Agent: parseX402Quote() quarantines untrusted body text & scans for prompt injection
    Agent->>Reg: verifyPayee(payeeHandle, vendorWallet)
    Reg-->>Agent: (verified=true, agentId=1, reputationScore=96)
    Agent->>Treasury: openSLAOrder(OrderParams) via EOA, Relayer EIP-712, or bundler.qday.info UserOp
    Treasury->>Reg: verifyPayee() + check Mandate caps
    Treasury->>Note: openNote() + transfer tUSD8 to Note's ERC-6551 Vault
    Note->>Reg: validationRequest(validator, agentId, orderURI, requestHash)
    Note-->>Agent: NoteOpened(noteId, vault, requestHash)
    Agent->>API: GET /api/x402/market-intel (Headers: X-Payment-Note, X-Payment-Tx, X-Payment-Vault)
    API-->>Agent: HTTP 200 JSON payload (measured elapsedLatencyMs)
    Note over Agent: evaluateSLADelivery() checks HTTP 2xx, latency <= maxLatencyMs, SHA-256 schemaHash
    alt Score >= minValidationScore (e.g. 100 >= 85)
        Agent->>Reg: validationResponse(requestHash, 100, uri, responseHash, "sla-v1")
        Reg->>Note: onValidationResponse(requestHash, 100, ...)
        Note->>Note: ERC-6551 Vault disburses (amount - fee) to ownerOf(noteId) + fee to feeRecipient
    else Score < minValidationScore (e.g. 12 < 85 SchemaMismatch)
        Agent->>Reg: validationResponse(requestHash, 12, uri, responseHash, "SCHEMA_MISMATCH")
        Reg->>Note: onValidationResponse(requestHash, 12, ...)
        Note->>Treasury: ERC-6551 Vault auto-refunds 100% tUSD8 to Treasury + penalizes vendor reputation (-15 pts)
    end
```

---

## 5. Cryptographic Wire Formats & Digest Equations

### 5.1 Order-Bound EIP-3009 Nonces (`tUSD8` 6-Decimal Precision)
Official `tUSD8` (`0x456569838f1d43009A91ebA4263147Afd7233483`) implements USDC-style `EIP-3009` (`receiveWithAuthorization` and `transferWithAuthorization`) under EIP-712 domain `{ name: "tUSD8", version: "2", chainId, verifyingContract }` with **6 decimals** (`1.00 tUSD8 = 1_000_000` raw units).
- **Front-Running Prevention:** `QlearHybridTreasury` calls `receiveWithAuthorization` (where `to == address(treasury)` and `msg.sender == to` is enforced by `tUSD8`) rather than `transferWithAuthorization`, so mempool observers cannot front-run the authorization signature into an unaccounted raw transfer.
- **Cross-Deposit Replay Prevention:** The EIP-3009 `nonce` is deterministically bound to the chain, treasury instance, and `depositId`:
  $$\text{authorizationNonce}(\text{depositId}) = \text{keccak256}(\text{abi.encode}(\text{block.chainid},\ \text{address(treasury)},\ \text{depositId}))$$
  For gasless receivable factoring (`factorNoteWithAuthorization`), the nonce binds `(chainId, slaNote, "FACTOR_NOTE", noteId, seller, purchasePrice)`.

### 5.2 Hybrid `ECDSA + ML-DSA-65` Quantum Seal
Every root mutation on `QlearHybridTreasury` computes an EIP-712 `QuantumSeal` digest under domain `{ name: "QlearHybridTreasury", version: "1", chainId, verifyingContract }`:
$$\text{digest} = \text{EIP712Hash}\big(\text{QuantumSeal}(\text{action},\ \text{paramsHash},\ \text{pqcNonce},\ \text{deadline})\big)$$
`_verifyHybridQuantumSeal` (`QlearHybridTreasury.sol:790-819`) enforces four checks in strict order:
1. **Classical Owner Authorization:** Either `msg.sender == owner` (when `ownerSig.length == 0`) or `SignatureChecker.isValidSignatureNow(owner, digest, ownerSig)` (supporting both 65-byte EOA ECDSA and `ERC-1271` Kernel Smart Account owners via gasless relay).
2. **Public Key Commitment:** `keccak256(pqcPublicKey) == pqcPublicKeyHash` where `pqcPublicKey` is `1,952` bytes (`NIST FIPS 204 ML-DSA-65` Category 3 / 192-bit classical security). Storing the 32-byte `keccak256` hash instead of the raw 1,952-byte key avoids ~1.3M gas of `SSTORE` overhead at treasury creation while committing uniquely to the lattice key.
3. **On-Chain Lattice Verification:** `pqcVerifier.verify(pqcPublicKey, abi.encodePacked(digest), pqcSignature)` must return `true` for the `3,309-byte` detached `ML-DSA-65` signature. `EthActMLDSA65Adapter` packs `abi.encodePacked(publicKey, signature, message)` (`1,952 + 3,309 + 32 = 5,293 bytes`) and executes a selectorless `staticcall` against QDay Aevum's live `eth-act/ml-dsa-fv` v3 contract at `0x3066c6fff86d50FcEC743A6CD9f363e710919919`. Any missing, truncated, wrong-key, or 1-bit-corrupted PQC proof reverts deterministically with `MissingMLDSA65QuantumSeal()`.
4. **Expiry & Monotonic Replay Protection:** `block.timestamp <= deadline` is verified and `pqcNonce` increments by `1`.

### 5.3 Cross-SDK BIP-39 Mnemonic Compatibility (`qday-pqc-sdk/v2/`)
`@qlear/sdk` (`packages/qlear-sdk/src/pqc.ts`) derives the 32-byte FIPS 204 keygen seed $\xi$ from an 18- or 24-word BIP-39 mnemonic using QDay's domain separator:
$$\xi = \text{SHAKE256}_{256}\big(\text{"qday-pqc-sdk/v2/ML-DSA-65"} \parallel \text{0x00} \parallel \text{BIP39Seed}(\text{mnemonic}, \text{passphrase})\big)$$
Keys and signatures generated in Node.js or the browser via `@noble/post-quantum` match QDay's Go `qday-pqc-sdk` (`liboqs 0.16`) and the on-chain `0x3066c6...9919` verifier byte-for-byte.

---

## 6. QDay Aevum Platform Adaptations

| Aevum Network Behaviour | Failure Mode on Default Ethereum Tooling | Qlear Engineering Solution |
| :--- | :--- | :--- |
| **Shanghai EVM** | Solidity `>=0.8.25` or OpenZeppelin `v5.1+` emits `MCOPY` (`0x5e`) or `TSTORE`/`TLOAD` (`0x5d`/`0x5c`), which deploy cleanly on Chain `44005` and revert at runtime with `invalid opcode`; plain `anvil --fork-url` defaults to Cancun and hides the bug. | Pin `solc = "0.8.24"`, `evm_version = "shanghai"`, OpenZeppelin `v5.0.2`, scan all compiled artifacts with `node tools/check-shanghai.mjs`, and pass `--hardfork shanghai` to every Anvil fork. |
| **`bundler.qday.info` ERC-7562 Unstaked Factory** | `KernelFactory v3.1` (`0xaac5D4...E419`) is unstaked on `EntryPoint v0.7` (`0x000000...a032`), causing `bundler.qday.info` to reject `UserOperation`s containing non-empty `factory`/`initCode`. | `ensureKernelV31Deployed()` checks `eth_getCode` first and deploys the Kernel v3.1 account via a legacy `KernelFactory.createAccount` tx so `UserOperation`s always carry `initCode: "0x"`. |
| **7-wei Base Fee & Bundler WAF** | Default EIP-1559 fee estimators underprice against Aevum's 7-wei base fee (`maxPriorityFeePerGas` rejected by Rundler), and Python `User-Agent` headers trigger WAF blocks on `bundler.qday.info`. | `fetchBundlerGasFees()` queries `rundler_maxPriorityFeePerGas` (~1.2 gwei) with `User-Agent: Qlear-SDK/1.0`, applies a 10% tip buffer, and uses explicit `type: "legacy"` (`>= 1 gwei` floor) for standard transactions. |
| **1,000-Block `eth_getLogs` Limit & HTTPS-Only RPC** | Wide `eth_getLogs` spans fail with RPC range errors; `watchContractEvent` over WebSockets fails because `rpc-test.qday.info` is HTTPS-only. | `getEventsWithBlockscoutBackfill()` fetches historical logs in one HTTP call from `explorer-test.qday.info/api?module=logs&action=getLogs` (stripping trailing `null` topics), tops up the latest 200 head blocks via `<= 1,000`-block `getLogsChunked()`, and polls over HTTPS with `retryCount: 4`. |
| **MetaMask Per-Network Account Authorization** | Connecting on the wrong default chain causes MetaMask or wagmi sessions to reject Chain `44005` EIP-712 signatures. | `ConnectWalletButton.tsx:150-160` calls `eth_requestAccounts` (`150-158`) to unlock provider accounts, runs `ensureChainBeforeAccounts` (`wallet_switchEthereumChain` / `wallet_addEthereumChain` for `0xabe5` or `0x6b6f2`, `159`), and then binds the session with `connectAsync({ connector, chainId })` (`160`). |

---

## 7. Formal Conservation Invariants

`contracts/test/invariants/QlearInvariant.t.sol` fuzzes randomized multi-actor sequences of deposits, valid/invalid agent mandates, SLA settlements, `0.25%` fee splits, receivable factorings, SLA breach chargebacks, timeout claims, emergency brakes, and `ML-DSA-65` sweeps, verifying four protocol invariants after every step:

1. **SLA Note Escrow Conservation (`invariant_slaNoteEscrowConservation`):**
   $$\text{totalFunded} == \text{totalSettled} + \text{totalRefunded} + \text{totalLocked}$$
2. **Token-Bound Vault Solvency (`invariant_erc6551VaultBalancesEqualTotalLocked`):**
   $$\sum_{i=1}^{\text{totalNotes}} \text{tUSD8.balanceOf}(\text{vaultOf}(i)) \text{ for } i \in \text{Funded} == \text{totalLocked}$$
   and $\text{tUSD8.balanceOf}(\text{vaultOf}(j)) == 0$ for every $j \in \{\text{Settled},\ \text{ChargebackRefunded}\}$.
3. **Treasury Balance Accounting (`invariant_treasuryBalanceAccountingConservation`):**
   $$\text{tUSD8.balanceOf}(\text{treasury}) == \text{totalDeposited} + \text{totalChargebacksReceived} - \text{totalOrderFunded} - \text{totalSwept}$$
4. **Monotonic Strike Tripwire Safety (`invariant_strikeTripwireMonotonicSafety`):**
   Any agent with $\text{strikes} \ge \text{maxStrikes}$ satisfies $\text{lockedOut} == \text{true}$ and cannot increase `totalOrderFunded` unless reset via `resetAgentStrikesWithQuantumSeal`.
