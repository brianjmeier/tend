---
name: testing-strategy
description: Testing and validation strategy for monorepo projects. Use when running tests, validating changes, checking builds, or when the user mentions "test", "validate", "check", "lint", or "build".
license: MIT
compatibility: opencode, claude-code, codex
---

# Testing Strategy

Always verify your work. Don't just write code and hope it works.

## Required Checks

Before considering work complete, run:
```bash
bunx turbo run test:unit lint check-types check-deps build
```

This runs across all apps in the monorepo. **All checks must pass.**

If any check fails:
1. Fix the issue
2. Re-run the full command
3. Document what failed and how you fixed it

## Backend Logic

Use BDD-style and unit tests that test the whole flow:
- Write tests that exercise the complete path (API → service → database)
- Run tests: `bun run test:unit` (not `bun run test` - that includes e2e)
- For quick validation, write small scripts to exercise the code

## Frontend & Fullstack

Use `agent-browser` for e2e browser verification. Load `agent-browser-smoke-test`
for the workflow, then run `agent-browser skills get core` for the current CLI
command reference.

Verify:
- UI renders correctly after changes
- User flows work end-to-end
- Forms submit and display correct data

## Quick Validation Scripts

For fast feedback, write and run throwaway scripts:
```typescript
// scripts/test-feature.ts
import { someFunction } from '../src/lib/feature'
const result = await someFunction({ input: 'test' })
console.log(result)
```
Run with: `bun run scripts/test-feature.ts`

## Database Commands

```bash
bun run db:start      # Start local database
bun run db:stop       # Stop local database
bun run db:status     # Check database status
bun run db:migrate    # Apply pending migrations
bun run db:seed       # Seed with test data
bun run db:drop       # Reset database
```

Typical workflow for DB changes:
```bash
bun run db:start && bun run db:drop && bun run db:migrate && bun run db:seed
```

## Test-Driven Development

### Red-Green-Refactor Cycle
1. **RED**: See failing tests - `npm test`
2. **GREEN**: Write minimal code to pass tests
3. **REFACTOR**: Improve code quality while keeping tests green

### Best Practices
- Test behavior, not implementation
- Make tests pass simply first, optimize later
- Run tests frequently for quick feedback
- Keep tests green - protect working code during refactoring
