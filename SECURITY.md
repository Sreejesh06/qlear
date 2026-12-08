# Security Policy

## Scope

Qlear's security boundary covers the protocol contracts deployed on QDay Aevum Testnet (`Chain ID 44005`) as well as `@qlear/sdk`, `@qlear/mcp`, and the `web/` relayer API routes:

- `QlearHybridTreasury` (`0x8a01bb316BBd412E83341F97177A2b4d80708e61`)
- `QlearSLANote` (`0x697a58B63C09C671A243cbc49bBb752A495eD4d7`)
- `QlearERC8004Registry` (`0x59fE6a4bCFA7fBCa1F79af0dFd71df470BBa2484`)
- `QlearERC6551Registry` (`0x955c73f386DBB2816855F2fe96042329FCCbbce4`)
- `QlearNoteAccount` (`0x6FC02Ff417181B62ecA6dc14eeBd3d7F5480863d`)
- `EthActMLDSA65Adapter` (`0xfdc9B7A3b3D0B24DcfFbbfDdd9c8144Cd946369f`)
- `QlearTreasuryFactory` (`0x09852710873F0Af09dc18323bdb6C6F183230f52`)

See [docs/THREAT_MODEL.md](docs/THREAT_MODEL.md) for the 14 analyzed attack scenarios, prompt-injection quarantine guarantees, and invariant checks.

## Reporting a Vulnerability

Do not open a public GitHub issue for security vulnerabilities.

Instead, report findings privately via [GitHub Security Advisories](https://github.com/Sreejesh06/qlear/security/advisories/new) or contact the repository maintainer directly with:

1. Affected contract, package, or endpoint and network (`44005` or local fork).
2. A minimal proof-of-concept or Foundry test reproducing the issue.
3. Expected invariant vs. observed impact.

We aim to acknowledge reports within 48 hours and coordinate a fix before public disclosure.
