# Third-Party Notices

Qlear is licensed under the MIT License (see [LICENSE](LICENSE)). It builds on and interoperates with the open-source projects credited below.

## Starter Kit and Protocol Tools

| Project | Copyright / Maintainer | License | Usage in Qlear |
|---|---|---|---|
| Aevum Starter Kit (`tools/check-shanghai.mjs`, `MockUSD8` EIP-3009 test fixture patterns, `Makefile` fork targets) | PQA Labs / QDay | MIT | Shanghai EVM bytecode check script (`tools/check-shanghai.mjs`) and Aevum Chain `44005` / Fork `440050` workflow conventions |
| `eth-act/ml-dsa-fv` (v3 on-chain NIST FIPS 204 `ML-DSA-65` verifier) | Ethereum Applied Cryptography Team | Apache-2.0 | Interoperated via `EthActMLDSA65Adapter` against the unmodified verifier contract at `0x3066c6fff86d50FcEC743A6CD9f363e710919919` on QDay Aevum Testnet |
| `qday-io/qday-pqc-sdk` | QDay | MIT | Reference specification for BIP-39 deterministic `ML-DSA-65` key sizes (`1,952`-byte public key, `3,309`-byte signature) |

## Solidity Libraries (`contracts/lib`, Git Submodules)

| Project | Version | License | Source |
|---|---|---|---|
| OpenZeppelin Contracts | v5.0.2 | MIT | https://github.com/OpenZeppelin/openzeppelin-contracts |
| forge-std | v1.9+ | MIT or Apache-2.0 | https://github.com/foundry-rs/forge-std |

## TypeScript and Web Dependencies (Installed via npm)

| Package | License | Used In |
|---|---|---|
| `@noble/post-quantum` | MIT | `packages/qlear-sdk` (pure TypeScript NIST FIPS 204 `ML-DSA-65` signing and verification) |
| `@noble/hashes` | MIT | `packages/qlear-sdk` |
| `viem` | MIT | `packages/qlear-sdk`, `packages/qlear-mcp`, `web`, `examples` |
| `next`, `react`, `react-dom` | MIT | `web` |
| `wagmi`, `@tanstack/react-query` | MIT | `web` |
| `@modelcontextprotocol/sdk` | MIT | `packages/qlear-mcp` |
| `vitest`, `typescript`, `tsx` | MIT / Apache-2.0 | workspace development and testing |
