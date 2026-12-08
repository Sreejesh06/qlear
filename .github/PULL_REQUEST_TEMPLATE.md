## Summary

Explain what this PR changes and why.

## Affected Packages

- [ ] `contracts/`
- [ ] `packages/qlear-sdk/`
- [ ] `packages/qlear-mcp/`
- [ ] `web/`
- [ ] `docs/`

## Verification Checklist

- [ ] `cd contracts && forge test --no-match-path "test/fork/*"` passes
- [ ] `pnpm check:shanghai` passes with zero Cancun opcodes
- [ ] `pnpm typecheck` passes across all workspace packages
- [ ] `pnpm test` (`@qlear/sdk` and `@qlear/mcp`) passes
- [ ] No secrets, `.env.local`, or private keys included
