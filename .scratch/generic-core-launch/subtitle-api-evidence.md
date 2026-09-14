# SDK-05 Slice A — verification

Branch codex/session-subtitle-api, base a687033255ee9509a4e6bdd5f172898483110bbd.
Coordinator allocated the immutable2210883e map's daemon/API files, direct tests,
rename callers and top caller-test list. Sol implements; parent reviews contract
and behavior. Runtime released only decodeSession's optional-key allowlist and
conditional subtitle validation/copy plus absent/string/null/bad-type tests in
daemon-channel-client.ts/.test.ts. Registration and transport lifecycle hunks
remain untouched. Publication requires decoder integration and complete caller checks. No bootstrap or
state-document-version.ts edits, no B visuals or demo behavior. Subsequent exact
grants: docs/rebuild-plan.md narrow identity/semantics amendment (parent-owned);
RegionView.tsx and RegionView.test.tsx optional metadata projection/proof (Sol).

Public contract: spawn subtitle optional string; rename identity object with
required displayName, absent subtitle preserves at commit, string sets, null removes
the property. Stored/wire values never null. Legacy omitted properties remain
omitted. Name-only callers use identity object without subtitle. Renderer-local
rename convenience may accept a name string and wrap the public API at its adapter.

## Behavior review matrix

- Schema: spawn accepts absent/string, rejects null/bad types; rename accepts
  absent/string/null and preserves existing displayName validation/closed keys.
- Terminal and conversation record creation; direct conversation hosting too.
- Serialized rename: a queued name-only edit preserves the subtitle current at
  commit; set/clear never bypass current ownership and activation lease checks.
  Copy validated primitive intent before yielding; do not retain caller-mutated
  object values across awaits.
- Durable decode, snapshot projection and archive list keep explicit strings and
  exact absence; archived restore and lifecycle/ContextProps copies retain values.
- Remote owner/custody identity unchanged; representative subtitle difference is
  carried as a display fact, never interpreted as authority or workflow identity.
- User/context caller payload and client decoder preserve omission/string/null
  distinctions; null is input-only. Actual channel strict decoder remains a held
  required seam, not an acceptable permanent test skip.
- Public/testing API and all existing name-only callers compile together; each
  authored example retains its own goal/key/model semantics. Focused caller tests
  precede full types and required boundary/runtime gates.

Process deviation: Sol implemented initial propagation before establishing red
tests. This does not satisfy the requested behavior-first chronology and is not
described as TDD. Required corrective verification: new behavior tests must fail
for missing subtitle semantics on untouched a6870332 in an isolated baseline,
then pass on this implementation; type/import failures alone are insufficient.

Parent consumer trace: Pi's built-in tool description serializes the catalogue's
input JSON Schema directly; it does not parse the nullable tuple as authored
SchemaNode. The unchanged Pi adapter suite passed 21 tests / 122 assertions.
Its initial sandbox run failed four temporary socket listeners with EPERM;
the authorized run with local socket access passed. This is compatibility
coverage, not a claim of a new live-model subtitle exercise.

Parent gates after the released decoder product hunk: `bun run check-deps`
passed (includes runtime ownership; 599 source modules and 151 daemon modules).
`bun run build` and `bun run build:mobile` passed with Vite's standard chunk-size
advisories. No visible subtitle UI is claimed in Slice A.

Final focused verification reported by Sol:

- Tend action-schema/index/testing: 62 tests, 169 assertions.
- Context lifecycle subtitle cases: 3 tests; session host: 12 tests, 51 assertions;
  remote routing: 2 tests, 6 assertions.
- RegionView and client-wire: 43 tests, 225 assertions. Exact rename payloads
  preserve absence/string/null through page and native clients; archive decoder
  preserves string/absence and refuses null.
- App/Shell/phone/native caller cases: 16 tests, 96 assertions.
- Authored caller suites and new canonical Brian name-only rename test:
  53 tests, 163 assertions. Directory symlinks share the canonical implementation.
- `bun run check-types`: core, UI and examples pass. `git diff --check` passes.

Broad daemon/API batch: 307 pass / 997 assertions and one sandbox EPERM failure
in an existing Unix-socket test. Parent reran the complete
`bun test apps/daemon/src/transport/daemon-channel-client.test.ts` with temporary
socket access: 48 pass, zero failures, 174 assertions, including that socket case.
No outstanding test failure remains from this verification.

Regression chronology: isolated `/tmp/tend-subtitle-base.8U2vOJ` is an archive of
untouched a6870332 with the new conversation-host test overlaid. Running
`bun test apps/daemon/src/conversations/conversation-host.test.ts --test-name-pattern 'spawn records an optional subtitle'`
failed semantically: expected `subtitle: "Quieter line"`, received a record without
the property. Current test passes. This proof was obtained after initial product
edits and is not TDD chronology. The later released decoder case was test-first:
new string-subtitle snapshot failed on the unknown key before the two-line decoder
change, then passed (1 test / 4 assertions).

No dependencies added. No bootstrap, registration, transport lifecycle or visible
subtitle layout changes. SDK-05 remains open for the separately assigned Slice B.
