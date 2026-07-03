---
name: theo-pre-pr
description: Run all pre-PR gates for the Theo monorepo (Supabase env, CI, smoke tests, Linear alignment). Use when preparing a PR in the Theo monorepo, running pre-PR checks, or validating changes before push.
allowed-tools: read bash edit
---

# Theo Pre-PR Gate

Run this before pushing a PR in the Theo monorepo. All gates must pass.

## Gate 1: Verify Supabase Instance

Run the local environment verification command documented by the active Theo clone. Prefer checked-in scripts or explicit Bun commands over legacy Pi-only tools.

If it fails, re-sync:
```bash
bun run db:setup-env
./scripts/pull-secrets.sh pred-eng local
./scripts/pull-secrets.sh dashboard local
```

## Gate 2: CI Checks

Run the local CI/check commands documented by the active Theo clone. Prefer the repo's current scripts and targeted checks before broader gates.

This mirrors `.github/workflows/ci-flow.yml`: lint, typecheck, build, unit tests, integration tests, dashboard validate, schema validate, supabase lint.

## Gate 3: Smoke Tests

If the repo supports them, run the relevant dashboard E2E/smoke tests against localhost:
1. **E2E tests**: `bunx turbo run test:e2e --filter=@theo/dashboard`
2. If the exact smoke setup is unavailable, say so clearly instead of faking success.

## Gate 4: Linear Ticket Alignment

- Extract `THE-XXXX` from the branch name if present.
- Use `linearis issues read THE-XXXX` to inspect the ticket.
- Compare acceptance criteria vs `git diff main...HEAD`.
- Flag any uncovered criteria or scope drift.
- If needed, recommend updating the ticket before opening the PR.

## Gate 5: Glossary And ADR Alignment

- If `git diff main...HEAD` touches products, processing types, workspaces,
  organizations, roles, auth access, RLS/access models, route scopes, pipeline
  taxonomy, or domain vocabulary, verify `docs/arch/domain-glossary.md` was
  checked and updated when needed.
- If the diff changes a source of truth, routing/authorization boundary, public
  API, product taxonomy, persistence model, or architecture decision, verify
  `docs/arch/README.md` and relevant ADRs were checked and updated when needed.
- If a PR review comment requested glossary or ADR coverage, require the doc
  update or a linked follow-up ticket before reporting the PR ready.

## Commit Style

Theo uses imperative commit messages, not Conventional Commits:
- `Add`, `Fix`, `Test`, `Revert`, `Refactor`, `Improve`, `Chore`
- First line ≤50 chars, body ≤72 chars per line
- Linear history with rebase policy — never merge commits on `main`

## Output

Return a concise checklist:
- Supabase verified?
- CI passed?
- Smoke checks passed or skipped?
- Linear aligned?
- Glossary/ADR aligned?
- PR blockers?
