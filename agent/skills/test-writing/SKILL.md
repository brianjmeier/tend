---
name: test-writing
description: Behavior-first test authoring and audit playbook. Use when writing, updating, reviewing, or refactoring tests, especially TDD workflows, brittle test audits, implementation-coupled tests, and dashboard API work.
license: MIT
compatibility: opencode, claude-code, codex
---

# Test Writing Playbook

## When to use
- Writing new tests
- Updating tests for behavior changes
- Auditing or refactoring brittle tests
- TDD workflows (red first)

## Priority rules
1. Test behavior, not implementation. A test should break only when observable behavior changes, never when you rename an internal function, reorder steps, or swap one implementation for an equivalent one.
2. Ask this before writing or keeping every test: "Does this test exercise the production code and cover all the possible branches?"
3. Prefer complete flows; unit tests only for pure utilities.
4. Use real adapters; do not use mocking frameworks. Inject dependencies at construction time to swap external services with fakes in tests (see [Dependency injection](#dependency-injection) below).
5. Keep tests fast and deterministic.

## Project discovery (do first)
- Read README.md, TESTING.md, CONTRIBUTING.md, and app-specific README.
- Identify test runner, commands, naming conventions, and fixtures.
- Find similar tests and reuse their helpers and structure.

## Test type and naming
- Unit: `*.test.ts` (fast, can hit real DB if no external services).
- Integration: `*.integration.test.ts` (external services like LLMs or other apps).
- Use descriptive names: "should <behavior>" or "returns <outcome> when <condition>".

## Test layering
- Keep E2E minimal and focused on critical user flows.
- Prefer integration tests for route, DB, and RLS behavior.
- Use unit tests for pure utilities and edge-case logic.

## Design checklist
- Write a short test plan before coding.
- Cover happy path, edge cases, and permission/validation failures.
- Cover every meaningful branch in the production behavior, including success, failure, empty, boundary, authorization, and external-service outcomes.
- Exercise production code through public interfaces; do not hollow out owned code with mocks.
- Keep one behavior per test and use Arrange/Act/Assert.
- Assert on status codes, payload shape, and error details.
- Use minimal fixtures and seed data; clean up after.

## Audit mode

Auditing tests means checking whether they follow this playbook.

Flag tests that:
- Do not exercise production code.
- Miss meaningful behavior branches.
- Assert on internal function calls, call order, private state, or implementation-specific SQL/wiring.
- Mock modules, repositories, services, utilities, or other code owned by the repo.
- Use `mock.module`, `jest.mock`, `vi.fn`, or `jest.fn` against owned code.
- Have descriptions like "calls X" or "invokes Y" instead of observable outcomes.
- Break when internals are renamed, moved, or refactored with no behavior change.

When replacing a bad test:
1. Identify the behavior it was trying to verify.
2. Write the behavioral equivalent through the public API or real adapter.
3. Run both tests while migrating.
4. Delete the implementation-coupled test once the behavioral test covers the same case.

## Encapsulation and API design
- Do not break encapsulation to test behavior.
- If you need an endpoint that does not exist to test a feature BDD-style, add it.
- Tests are our first user. Shape the public API to serve testable behavior.

## External services and dependency injection

### The boundary rule
Mock at **system boundaries** only — external HTTP APIs (Stripe, Twilio), the system clock, filesystem, RNG. Never mock your own code (your own services, repositories, utilities). If you wrote the module, use the real thing in tests.

### `mock.module` / `jest.mock` is banned
Module-level mocking replaces entire imports, coupling tests to the exact file structure and import graph of the code. Move a function to a different file? Rename a module? Test breaks with zero behavior change. Do not use `mock.module()` from `bun:test`, `jest.mock()`, or any module-level patching.

### `vi.fn()` / `jest.fn()` on your own code is banned
Do not spy on or mock functions you own. `expect(myService.save).toHaveBeenCalledWith(...)` tests wiring, not behavior. Assert on the observable result instead.

### Dependency injection
When code depends on an external service, accept it as a parameter so tests can provide a fake:

```typescript
// production code — accepts the email client as a dependency
export function createOrderService(db: Database, emailClient: EmailClient) {
  return {
    async placeOrder(input: OrderInput) {
      const order = await db.orders.insert(input)
      await emailClient.send({ to: input.email, template: "confirmation" })
      return order
    },
  }
}

// test — injects a simple fake for the external boundary
const sentEmails: Email[] = []
const fakeEmail: EmailClient = {
  send: async (email) => { sentEmails.push(email) },
}
const service = createOrderService(realTestDb, fakeEmail)

it("sends a confirmation email when an order is placed", async () => {
  await service.placeOrder(validInput)
  expect(sentEmails).toHaveLength(1)
  expect(sentEmails[0].template).toBe("confirmation")
})
```

If the current code doesn't support injection and you need to test it, that's a signal to refactor the code to accept its dependencies — not a reason to reach for `mock.module`.

## Flake prevention
- Avoid time-based assertions; control time if needed.
- No shared mutable state between tests.
- Use stable selectors and explicit waits for UI tests.
- Ensure tests can run in parallel.

## Good vs bad examples

Good (behavior-focused, no mocks):
```typescript
it('returns 403 when a member updates organization name', async () => {
  const res = await runPatchAs(db, users.member, orgApiBase(), { name: 'New Name' })
  expect(res.status).toBe(403)
  const payload = await res.json()
  expect(payload.errors?.[0]?.detail).toContain('not authorized')
})
```

Bad (implementation detail, mock-heavy):
```typescript
it('calls updateOrganization with correct args', async () => {
  const updateOrganization = vi.fn()
  await handler({ updateOrganization }, { name: 'New Name' })
  expect(updateOrganization).toHaveBeenCalledWith('org-1', 'New Name')
})
```

Good (dependency injection for scenarios):
```typescript
it('returns 404 for unknown matter', async () => {
  const res = await runGetAs(db, users.orgOwner, `${orgApiBase()}/matters/does-not-exist`)
  expect(res.status).toBe(404)
})
```

Bad (breaks encapsulation):
```typescript
it('mutates private cache directly', () => {
  service.cache.set('key', 'value')
  expect(service.cache.get('key')).toBe('value')
})
```

## Theo dashboard conventions (if applicable)
- Test runner: Bun for unit/integration. For Pi-driven browser verification, use the `agent-browser` CLI and the `agent-browser-smoke-test` workflow.
- Use helpers in `apps/dashboard/test/utils`:
  - `createTestDbClient` for DB
  - `runGetAs`, `runPostAs`, `runPatchAs`, `runDeleteAs`
  - `runGetWithoutAuth` and `testThatEndpointIsAuthorized` for auth checks
  - `startAndCompleteRun` for case data
- Use auth factories in `apps/dashboard/test/utils/auth-factories.ts` for consistent auth setup:
  - `createTestUser`, `createTestSession`, `createTestAuthClient`, `createUnauthenticatedAuthClient`, `createTestAdminAuthClient`, `createAuthContext`
- Maintain these helpers and factories; update them when APIs or auth flows change.
- For DB write paths, always use a real TheoDb instance; never mock database writes.
- Example (real DB + HTTP handler):
```typescript
let db: TheoDb
let orgId: string
let owner: { id: string; email: string }

beforeAll(async () => {
  db = createTestDbClient()
  const ownerId = crypto.randomUUID()
  const ownerEmail = `owner-${ownerId}@test.test`
  const { organization, matter } = await createOrganizationWithDefaultMatter(
    db,
    {
      name: 'Test Org',
      domain: `test-${crypto.randomUUID()}.example`,
      is_active: true,
    },
    {
      owner: {
        id: ownerId,
        email: ownerEmail,
      },
    },
  )
  orgId = organization.id
  owner = { id: ownerId, email: ownerEmail }
  await assignMatterRole(db, ownerId, matter.id, 'matter_owner')
})

it('updates org name and reads it back', async () => {
  const baseUrl = `http://localhost/api/org/${orgId}`
  const updateRes = await runPatchAs(db, owner, baseUrl, { name: 'Updated Org' })
  expect(updateRes.status).toBe(200)

  const verifyRes = await runGetAs(db, owner, baseUrl)
  const verifyPayload = await verifyRes.json()
  expect(verifyPayload.data.name).toBe('Updated Org')
})
```
- Seed via `createOrganizationWithDefaultMatter`, `createOrganizationWithDefaultMatterAndUsers`, `assignMatterRole`.
- Route-level tests can call handlers directly with `Request` + `createAuthContext`.
- Pattern: seed org/matter/users, exercise endpoints with helpers, verify via response payloads and follow-up reads.

## Helper maintenance strategy
- Add a helper when two or more tests repeat the same request wiring or setup.
- Keep helpers small and explicit: pass `db`, `user`, `url`, `body`; return `Response`.
- Provide both authenticated and unauthenticated variants for each HTTP verb.
- Extend factories with optional overrides instead of ad-hoc objects in tests.
- When behavior changes, update helpers/factories first, then migrate tests to the new helper.

## Output expectations
- Provide test plan summary.
- List files changed.
- Provide the exact test command(s); if not run, say so.

## Cross-references
- **`tdd-bug-fix`** — use when fixing bugs, security gaps, or invariants with a red-green-refactor loop.
- **`tdd-refactor`** — use when refactoring code. Writes characterization tests first to lock down behavior before changing structure.
