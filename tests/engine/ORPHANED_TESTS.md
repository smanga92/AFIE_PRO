# Test Infrastructure — Batch 7 Final State

## Executable Test Suites

All seven suites below are executable against the current codebase.
Run individually or together via `npm run test:all`.

| Suite | Command | Tests | Notes |
|---|---|---|---|
| `afie-corrective.test.js` | `npm test` | 122 | Core corrective suite — 13 defect areas |
| `afie-b2008-correction4.test.js` | `npm run test:b2` | 22 | B2-008-C4 FKO observability chain |
| `afie-014-mid-run-pause.test.js` | `npm run test:b4` | 7 | AFIE-014 mid-run pause propagation |
| `afie-batch6-auth.test.js` | `npm run test:b6` | 19 | Behavioral authentication (REAL RUNTIME) |
| `brief.integration.test.js` | `npm run test:brief` | 25 | MorningBriefGenerator + SchemaValidator |
| `synthesizers.test.js` | `npm run test:schema` | 35 | SchemaValidator exhaustive unit tests |
| `v2b/v2b.test.js` | `npm run test:v2b` | 32 + 2 skip | V2B components (2 explicitly skipped — see below) |

**Total: 262 tests, 0 failures, 2 documented skips.**

---

## Skipped Tests (documented, not deleted)

### `v2b/v2b.test.js` — AIProviderRegistry block

**Skip reason:** The test was written against the retired V2B provider architecture
that exposed `listProviders()` and `setPrimaryProvider()`. Those functions were removed
when V2B was unified with IntelligenceRouter (AFIE-010). The current
`src/v2b/AIProviderRegistry.js` exports `dispatchAICall` / `setRouter` / `getActiveProviderInfo`.

Tests for the current interface require router injection with a live adapter.

**Required before re-enabling:**
- Write new tests that use `setRouter()` with a mock adapter and verify `dispatchAICall` behaviour.

### `v2b/v2b.test.js` — NewsProviderRegistry block

**Skip reason:** `NewsProviderRegistry.js` does not exist anywhere in the project.

Per Charter §55: do NOT create a fake implementation to make a test pass.

**Required before re-enabling:**
- Implement `NewsProviderRegistry.js` in `src/v2b/` if this capability is planned.

---

## Known Integration Gap — runner.js End-to-End (Charter §47.2)

`runPipeline()` in `runner.js` creates its own `IntelligenceRouter` internally from
`adminConfig` and `secrets`. There is no injection point for a mock router.

This means a true end-to-end pipeline test (Pass1 → Pass2 → StorageWriter → output)
cannot be written without either:

1. Refactoring `runPipeline()` to accept a router parameter (architectural change — out of scope), or
2. Using a live AI provider (not suitable for a deterministic test suite).

Current workaround: `Pass1Runner`, `Pass2Runner`, `FKOQueue`, `StorageWriter`, and
`ArticleLedger` are each tested in isolation. The composition of these stages is verified
by source inspection and architectural reasoning rather than runtime integration.

This is a documented limitation, not a defect. It must not be represented as full
end-to-end pipeline proof.

---

## Previously Orphaned Files — Now Fixed

| File | Previous status | Batch 7 action |
|---|---|---|
| `brief.integration.test.js` | Tested non-existent V2A synthesizer pipeline | Rewritten to test `MorningBriefGenerator` + `SchemaValidator` |
| `synthesizers.test.js` | Tested 5 non-existent synthesizer modules | Rewritten as exhaustive `SchemaValidator` unit tests |
| `v2b/v2b.test.js` | Wrong import paths + missing module | Fixed in Batch 5 — 2 blocks remain skipped (documented above) |
