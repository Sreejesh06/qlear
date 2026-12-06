# Qlear

Stablecoin and HTTP `x402` agent payments settle irreversibly upon transfer, leaving buyers with zero chargeback recourse when a paid API returns corrupted JSON or misses an SLA, while holding treasury working capital behind a single ECDSA owner key exposes the entire balance to phishing today and quantum key recovery later. **Qlear** locks every `tUSD8` order inside a deterministic `ERC-6551` Token-Bound SLA Note Vault on **QDay Aevum (`Chain ID 44005`)**, settles or refunds principal automatically via the `ERC-8004` Validation Registry, supports 1-transaction supplier receivable factoring, and pairs fast scoped agent mandates with a **NIST FIPS 204 `ML-DSA-65`** quantum-sealed treasury control plane.

- **Judge Rubric & Evidence Map:** [`JUDGING.md`](JUDGING.md) (1-to-1 guide across all 7 criteria with exact file, test, and verification links)
- **Protocol Architecture & State Machines:** [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)
- **Threat Model & 14 Attack Scenarios:** [`docs/THREAT_MODEL.md`](docs/THREAT_MODEL.md)
- **On-Chain & Fork Verification Pack:** [`docs/EVIDENCE.md`](docs/EVIDENCE.md)

---

## 60-Second Quickstart

Prerequisites: **Node.js 22+**, **pnpm 10+**, and **Foundry** (`forge`, `cast`, `anvil`).

### 1. One-Command Turnkey Verification (No Wallet or Faucet Required)

```bash
# Verify live Aevum Chain 44005 RPC, bundler.qday.info, Abelian zkevm_* finality batches,
# 0-gas on-chain ML-DSA-65 verification, Shanghai opcode check, Foundry tests & SDK/MCP tests:
bash scripts/verify-live.sh

# Run all 3 Acts + 1-tx ERC-6551 receivable factoring + Quantum Key-Theft Drill end-to-end
# on an isolated Anvil Shanghai fork of Aevum against real tUSD8 and real ML-DSA-65 verifier:
bash scripts/demo-fork.sh
```

### 2. Four-Command Local Aevum Shanghai Fork & Interactive Judge Console

Run the full Next.js console (`http://localhost:3000`) against a local Shanghai fork of QDay Aevum (`Chain ID 440050`, copying real `tUSD8` and real `ML-DSA-65` verifier state with unlimited local test funds):

```bash
make install && make build                 # 1. Install dependencies & verify zero Cancun opcodes
make fork                                  # 2. (Terminal 1) Start Aevum Shanghai fork on 127.0.0.1:8555
make deploy-fork && make deal TO=0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266
make dev                                   # 4. (Terminal 2) Launch Qlear Console on http://localhost:3000
```

Open `http://localhost:3000` and click **Run All 3 Acts Live** on `/` (uses an in-browser ephemeral session key and a real browser-generated `1,952-byte` NIST FIPS 204 `ML-DSA-65` keypair with zero wallet extension required), or click **Connect Wallet** top-right (`EIP-6963` MetaMask / Rabby on Chain `44005` or Local Fork `440050`).

---

## System Architecture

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

## QDay Aevum (`Chain 44005`) Platform Integrations

| QDay Aevum Capability | Live Contract / Endpoint | Qlear Implementation |
| :--- | :--- | :--- |
| **Official `tUSD8` (`EIP-3009` & `ERC-1271`)** | `0x456569838f1d43009A91ebA4263147Afd7233483` (`6 decimals`) | Strict 6-decimal base-unit accounting (`parseTusd8` / `formatTusd8`), front-run-safe `receiveWithAuthorization` deposits using `authorizationNonce(depositId) = keccak256(abi.encode(chainId, treasury, depositId))`, and gasless EIP-3009 receivable factoring (`factorNoteWithAuthorization`). |
| **`ERC-6551` SLA Clearing Notes** | `QlearSLANote.sol` + `QlearERC6551Registry.sol` + `QlearNoteAccount.sol` | Every invoice or `x402` order mints an `ERC-721` Note owning a deterministic 173-byte `ERC-1167` Token-Bound Vault that custodies locked `tUSD8` and its append-only audit log (`FUNDED`, `FACTORED`, `SETTLED`, `CHARGEBACK_REFUNDED`). Protects locked `tUSD8` via `EscrowLockedAssetProtected` until resolved. |
| **`ERC-8004` Trustless Agents Triad** | `QlearERC8004Registry.sol` + Official `0xF45E7f39Caba1d2055f613970575a7e7069636Be` | Confirmation of Payee (`verifyPayee` resolving handle to exact wallet + read-through check to Official Aevum `ERC-8004`), weighted Reputation (`submitFeedback`, `-15 pt` SLA breach penalties), and `validationRequest` / `validationResponse(0..100)` driving instant settlement or automatic chargeback refunds. |
| **`ERC-4337` Smart Accounts (`Kernel v3.1`)** | `https://bundler.qday.info` + `EntryPoint v0.7` (`0x0000...a032`) + `KernelFactory v3.1` (`0xaac5...E419`) | `sendKernelV31UserOperation` in `@qlear/sdk` pre-deploys unstaked Kernel v3.1 accounts (`initCode: "0x"` satisfying ERC-7562) and prices gas from `rundler_maxPriorityFeePerGas` (`~1.2 gwei`) with a non-Python `User-Agent` so `UserOperation`s never stall against Aevum's 7-wei base fee. |
| **NIST FIPS 204 `ML-DSA-65` Hybrid Seal** | `EthActMLDSA65Adapter.sol` -> `0x3066c6fff86d50FcEC743A6CD9f363e710919919` | Root mutations (`unfreezeWithQuantumSeal`, `rotateOwnerWithQuantumSeal`, `sweepTreasuryWithQuantumSeal`, `updateTreasuryCeilingWithQuantumSeal`, `resetAgentStrikesWithQuantumSeal`, `updatePQCVerifierWithQuantumSeal`) verify a `1,952-byte` pubkey against `pqcPublicKeyHash` and a `3,309-byte` lattice signature on-chain. Compromised ECDSA owner calls revert with `MissingMLDSA65QuantumSeal()`. BIP-39 mnemonic derivation uses `qday-pqc-sdk/v2/ML-DSA-65` SHAKE256 domain separation matching QDay's Go PQC SDK. |
| **Abelian Post-Quantum L1 Finality** | `https://rpc-test.qday.info` (`zkevm_*` JSON-RPC) | `checkAbelianFinality` queries `zkevm_batchNumberByBlockNumber`, `zkevm_virtualBatchNumber`, and `zkevm_verifiedBatchNumber` to track every settlement across `Pending -> Sequenced -> Virtual -> Abelian ZK-Verified`. |
| **Shanghai EVM & Fast Log Backfill** | `tools/check-shanghai.mjs` + `https://explorer-test.qday.info/api` | `solc 0.8.24` (`evm_version = "shanghai"`) verified free of Cancun opcodes; historical events backfill in 1 HTTP call from Blockscout (`?module=logs&action=getLogs`) and top up trailing head blocks in `<= 1,000`-block `getLogsChunked` slices over HTTPS. |

---

## SDK, HTTP `x402` API & `@qlear/mcp` Usage

### 1. `@qlear/sdk` — Programmatic `x402` SLA Checkout & Quantum Key Rotation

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

### 2. `@qlear/mcp` — Model Context Protocol Server (Claude Code / Cursor / Autonomous Agents)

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
        "QLEAR_TREASURY_ADDRESS": "0x...",
        "QLEAR_SLA_NOTE_ADDRESS": "0x...",
        "QLEAR_REGISTRY_8004_ADDRESS": "0x...",
        "QLEAR_AGENT_ADDRESS": "0x..."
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

### 3. CLI Examples (`examples/`)

```bash
pnpm --filter examples verify-pqc             # 0-gas browser/Node ML-DSA-65 round-trip against 0x3066...9919 on Chain 44005
pnpm --filter examples check-finality         # Live Abelian zkEVM batch finality watermarks on rpc-test.qday.info
pnpm --filter examples x402-sla-demo          # End-to-end HTTP 402 quote -> CoP -> SLA Note -> deterministic validation
pnpm --filter examples smart-account-bundler  # Kernel v3.1 pre-deploy + rundler_maxPriorityFeePerGas UserOp flow
```

---

## Unit Economics & Commercial Model

| Settlement Rail | Fee Structure | Buyer SLA Chargeback Recourse | Micropayment Viability (`$0.05` API Call) | Supplier Receivable Liquidity |
| :--- | :--- | :--- | :--- | :--- |
| **Legacy Card Rails (Stripe / Visa)** | `2.9% + $0.30` per tx | Manual 45-day chargeback (`$15` dispute fee) | Unviable (`$0.30` fixed fee exceeds `$0.05` price) | 2–7 business day payout hold |
| **Raw `x402` / Direct `EIP-3009` Transfer** | `0%` protocol fee | **None** (100% irreversible loss on 504 / bad JSON) | Viable, but unsafe for autonomous production budgets | Immediate, so buyers refuse large B2B prepayments |
| **Qlear (`ERC-6551` + `ERC-8004` on Aevum)** | **`0.25%` (`25 bps`) on validated settled notes; `0 bps` on chargebacks** | **Automatic same-block on-chain `tUSD8` refund** when `score < minValidationScore` or `deadline` expires | **`$0.000125` clearing fee** on a `$0.05` call (`~1 bp` L2 gas in `tQDAY`) | **1-tx `factorNote` instant factoring** into `tUSD8` working capital (`30–200 bps` market discount) |

---

## Mainnet Roadmap (Aligned With QDay Phases 1.5 -> 4)

1. **QDay Phase 1.5 Mainnet (`Q1 2027` — Enhanced `USD8` Payment Network):**
   - Complete independent third-party smart contract audit of `QlearHybridTreasury`, `QlearSLANote`, `QlearNoteAccount`, and `QlearERC8004Registry`.
   - Integrate QDay's native `USD8` stablecoin paymaster so ERC-4337 Kernel v3.1 agents pay L2 execution fees directly in `USD8` without holding `QDAY` gas balances.
   - Move `/api/relay` rate limiting from process memory to shared Redis/KV and ship signed merchant webhooks on `NoteOpened`, `NoteFactored`, `NoteSettled`, and `NoteChargebackRefunded`.
2. **QDay Phase 2 (`2027 Q2 Testnet / 2027 Q4 Mainnet` — Native PQC Precompile Upgrade):**
   - Deploy a lightweight `NativePrecompileMLDSA65Adapter` implementing `IPQCVerifier` against QDay's native `ML-DSA-65` precompile.
   - Existing `QlearHybridTreasury` instances upgrade in place via `updatePQCVerifierWithQuantumSeal`—cutting quantum-sealed governance verification from `~3.7M gas` (`eth-act/ml-dsa-fv` pure Solidity) to precompile gas cost with **zero contract migration or token movement**.
3. **QDay Phase 3 & Phase 4 (`2027 H2 – 2028` — Decentralized `ERC-8004` Validators & PQC Account Credentials):**
   - Expand `validatorAddress` options from single deterministic SLA verifiers to staked multi-oracle `ERC-8004` validator committees, TEE attestation verifiers, and zkTLS HTTP delivery proofs for five- and six-figure B2B trade invoices.
   - Attach QDay Phase 4 `ML-DSA-65` account credentials directly to Kernel smart accounts so high-value agent mandates can opt into native hybrid `UserOperation` validation.

---

## Repository Layout

```text
contracts/                 Foundry smart contract suite (solc 0.8.24, evm_version = "shanghai")
  src/                       QlearHybridTreasury, QlearTreasuryFactory, QlearSLANote,
                             QlearNoteAccount (ERC-6551), QlearERC6551Registry,
                             QlearERC8004Registry, EthActMLDSA65Adapter
  test/                      Unit, fuzz (>=1,000 runs), negative-control, invariants/, and fork/
  script/Deploy.s.sol        Unified deployer for Chain 44005, Fork 440050, and Anvil 31337
deployments/               Canonical exported ABIs (abis.json, abis.ts) and addresses.json
packages/
  qlear-sdk/                 @qlear/sdk: tUSD8 EIP-3009, FIPS 204 ML-DSA-65, x402, Kernel v3.1 bundler, zkevm_*
  qlear-mcp/                 @qlear/mcp: 6-tool stdio MCP server with prompt-injection quarantine
examples/                  Runnable CLI scripts (verify-pqc, x402-sla-demo, smart-account-bundler, check-finality)
web/                       Next.js App Router institutional console (/, /notes, /treasury, /developers + /api/x402/*)
scripts/                   Turnkey verification scripts (verify-live.sh, demo-fork.sh)
tools/check-shanghai.mjs   Bytecode scanner rejecting any Cancun opcode in compiled artifacts
docs/                      ARCHITECTURE.md, THREAT_MODEL.md, EVIDENCE.md
```

---

## License & Attribution

MIT Licensed. See [`LICENSE`](LICENSE) and [`NOTICE.md`](NOTICE.md). Base Shanghai opcode check conventions and Aevum fork workflow adapt patterns from the [Aevum Starter Kit](https://github.com/qday-io/aevum-starter-kit) (MIT, © 2026 PQA Labs). On-chain `ML-DSA-65` verification on Chain `44005` calls the pre-deployed [`eth-act/ml-dsa-fv`](https://github.com/eth-act/ml-dsa-fv) contract (`0x3066c6fff86d50FcEC743A6CD9f363e710919919`).
