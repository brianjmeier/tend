# DK-03 authored file cue receipts

Base: PR #182, codex/configurable-tool-renderers,
`e9047029f6edb97f788febebc8431c1d167a6014`.
Isolated branch: codex/attention-file-cue-receipts.

## Scope and decisions

Ten allocated authored files: lib/desk-types.ts, desk-backend.ts and its test,
worker-desk.tsx and its test, new desk-cue-renderer.tsx and its test; Workers
context.ts (filesRead schema), tend.view.tsx and its test. Paths are under
examples/contexts/brian. Chat supplied the two Workers view files; Attention
inspected them and verified the combined change. No renderer/core/editor API
change. The separate uncommitted WC-04b patch in 3c19 was not read/copied/changed.

Successful filesReveal returns a versioned authored receipt with actual admitted
machine/root/canonical root path, relative path/range, timestamp and observed
SHA-256. Optional agent revision stays separate. One captured mapping supplies
the read and receipt; completion follows the existing cued callback.

Workers explicitly composes FileCueBody with PiConversationToolBody. Unknown,
partial, failed or malformed data falls through. Outside a desk the receipt is
readable with no return link. The opening-local callback is bound through a
stable module component/context and overrides only ToolBody.

Arrival does not read/focus/open a file. Explicit return uses the existing editor
transport with root/revision guards. Already-open clean buffers revalidate the
source. Dirty/conflicted/saving buffers and changed sources refuse. New opens
wait for ready status, including restored drafts, before selecting or claiming
success. Session/machine and stale async requests are fenced. No alternative
opening of changed content is offered by this slice.

## Verification

- Initial receipt/return regressions observed failing before implementation.
- Browser QA found a restored-draft selection error; a remount regression failed
  on the implementation before repair, then passed. The editor integration now
  delays historical selection until it has checked restored buffer status.
- Final combined plain bun test: 146 pass, 0 fail, 1,189 assertions across six
  files (backend, cue renderer, WorkerDesk, Workers view/context, and daemon
  install-context-types). Includes actual Workers authored bundling/public types.
- All core/UI/examples type checks pass. check-deps and runtime ownership pass.
- Desktop and mobile builds pass, with existing >500kB chunk advisories.
- git diff --check passes.
- CUA actual Entry + WorkerDesk, fake authored dispatch, 1280x720 and 390x844:
  receipt expansion issues no read; Reveal file sends both guards and selects
  target; editing then Reveal refuses while preserving exact text. Reload at
  phone width restores the draft; repaired return refuses with no selection or
  false success. Explicit discard then Reveal revalidates and succeeds. Viewport
  reset. Scratch preview is not committed. Initial temporary fixture syntax and
  wrong Entry kind were corrected; no production harness changes.

This is browser/fake-port and actual bundle proof, not native device, live daemon,
full suite, installation, upgrade, or full DK-03 ticket acceptance. Independent
review remains required. No merge or installed configuration access.

## Dependencies

None added, removed or upgraded. Existing locked dependencies installed via
bun install --frozen-lockfile in the isolated checkout; no manifest/lock changes.
Used existing Bun, TypeScript, Vite, React, CodeMirror, Testing Library and
happy-dom; CUA supplied browser interaction. Dependency choice/alternatives for
existing frozen installs remain in coordinator backlog/dependency-decisions.md.

## Review repair — conflict Reload saved

Reviewer found P2 at original head 6b90d843: the transport recorded reads and
successful saves but not conflict.saved. Reload saved adopted that saved copy
inside FileEditor while the authored guard retained the previous revision.

Two real WorkerDesk/FileEditor/CodeMirror regressions failed before repair:
a matching receipt incorrectly refused after Reload saved; the old receipt
performed an unnecessary read before refusing. The save adapter now records the
conflict's saved revision as the candidate that Reload saved adopts. Existing
dirty/conflict/saving gates prevent using it before adoption; exact backend root
and revision guards remain. No core/editor API changes.

Final combined six-file suite after repair: 148 pass, 0 fail, 1,202 assertions,
including real authored bundle. Examples type check and git diff --check pass.
Prior desktop/phone QA and full type/dependency/build evidence remain applicable;
this review repair is additionally covered by the real editor component tests,
not a new live-daemon or native-device claim. Dependency impact: none.

## Review test-type correction

The preceding examples-type pass claim at be8cc1a9 was incorrect: its log had
TS2353 for the new test's unsupported getByRole exact option. The combined shell
command ended with a passing diff check, masking the type-check exit status.
Replaced that option with an anchored /^Save$/ name matcher. Standalone
bun run check-types:examples now exits 0. WorkerDesk suite: 81 pass, 0 fail,
806 assertions. No product behavior or dependencies changed in this correction.
