# WC-04b reconciled diff-note composer

Base #183: 2ac51dff56d9a49711f028da0cd628898d303ee0,
codex/freeform-explicit-submission. Includes reviewed #182 selected tool rendering.
Branch codex/attention-diff-notes-reconciled, isolated checkout
/private/tmp/tend-wc04b-reconciled. Original 3c19 patch preserved unchanged.

Brian directly authorized reconciliation and focused PR publication. Scope:
DiffAnnotation.tsx/new test and SessionSurface.tsx/test; coordinator additionally
allocated Transcript.test.tsx solely for the selected-Pi internal port consumer.
No Transcript product, controller, SDK, daemon or protocol changes. Merging remains
with the dedicated integration task.

## Behavior and reconciliation

Inline Add note collects file/anchor/quote/note into a session-local review list.
Remove/discard are explicit. Add notes to draft appends to the latest complete
draft, preserves attachments and focuses the existing composer. It never sends.
Complete append must fit the existing 16 KiB UTF-8 limit; refusal preserves both
notes and draft. Synchronous custody deduplicates identical notes and repeated
transfer clicks. Collection is ephemeral until transferred to the ordinary draft.

The old patch's heldWords automatic-forwarding effect was NOT restored. Retained
#183 awaitingFreeform state and explicit request review/submission. Notes stay
pending for current input/freeform asks, the gap waiting for the next input, and
deferred draft/controls. Use as message releases the freeform wait before notes
can transfer. A later ask cannot automatically submit transferred text.

Retained #182 stable ToolPresentationContext and owner-selected Pi renderer. The
annotation provider is keyed only by session to avoid leaking an unfinished note
across sessions. Selected-Pi regression checks exact quote, annotation DOM/focus,
and separate session collections. Test fixtures now provide actual completed
edit results rather than relying on the retired generic edit interpretation.

## Verification

Original behavior-first collection/transfer red evidence remains in 3c19
.scratch/attention-messages/wc04b-evidence.md. During reconciliation old no-result
fixtures failed, then were updated to the real selected-Pi contract. No product
fallback was widened to satisfy the old fixture.

Final focused plain bun test: 139 pass, 0 fail, 658 assertions across
DiffAnnotation, SessionSurface, Transcript and chat-session tests. Covers old-side
anchors, full quote, cancel/refusal, no mail, dedupe/exactly-once transfer, latest
draft, attachment retention, overflow, deferred drafts, session isolation and
explicit freeform wait/release. Existing composition/widgets/streaming tests pass.
All core/UI/examples types pass with independent exit checks. Dependency/runtime
checks and desktop/mobile builds pass; existing large-chunk advisories remain.
Whitespace check passes.

Compatibility with #1854162afa6 plus #183 and #175 in separate local sibling-QA
checkout: copy only these five renderer files onto the previously verified tree.
270 tests pass, 1,728 assertions across eight files, including actual Workers
bundle, WorkerDesk and cue renderer. No #185 code included in this focused PR.

CUA actual SessionSurface+selected Pi body using a fake client, 1280x720 then
390x844: collect full quoted note, unchanged existing draft, No prompt sent;
phone review wraps and controls fit. Transfer appends full text and focuses
composer; explicit Enter produces complete ordinary steer prompt. Viewport reset.
Temporary fixture preamble ordering and viewport metadata were corrected before
claiming final browser proof; preview files are not part of the PR.

No live daemon, installed config, native/physical-device or full-suite/full-ticket
acceptance claimed. Independent review remains required. No merges/retargets.

## Dependencies

None added, removed or upgraded; no manifest/lockfile changes. Existing locked
packages installed with bun install --frozen-lockfile. Existing Bun, TypeScript,
Vite, React, Testing Library/happy-dom used; CUA supplied browser interaction.
Frozen-install alternatives remain in coordinator backlog/dependency-decisions.md.
