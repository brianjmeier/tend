# Day quick wins

Applied after root authorized source changes. UI-01 and VIA-18 baseline evidence was captured; remaining settings/wrap-up baseline used frozen private source bytes. Root subsequently confirmed IA-02 desktop/phone captures and dirty-General versus calendar persistence observation.

- UI-01: Add and revise forms show Add/Save and Cancel. Blur retains drafts. Enter submits; Escape cancels. The Controls answered callback clears only the still-matching draft generation. Refusals keep exact words and repository; new edits and snapshots do not clear them. Busy is paint, never eligibility.
- VIA-18: render refusal inside the initiating Later row. When folded, retain a title-prefixed refusal beneath the plate so a hidden row never silently hides failure.
- IA-02: label the staged form General and explain Save/Cancel only affect General. Calendar, assistant permission, and meeting controls receive an immediate-change boundary label. Existing persistence and desktop close behavior remain intact; no claim of atomic saves or permission grant changes.
- VIA-19: settled wrap-up state is explicit authored completion in draw.ts. Reuse the existing off-rail summary shelf only for settled state; pending/scheduled states preserve their existing placement and controls.

## Debate and reversible choices

Visible controls cost modest horizontal space; flex wrapping allows narrow containers. Keep inputs and repository native. Persisting drafts until explicit cancellation avoids accidental blur loss. Success callback generation fencing avoids discarding newer words. Deferred settings destination/routing and atomic persistence need a broader design and are not included.

Root chose fuller local preservation: Goals children stay mounted inside a native hidden container when folded, so drafts survive collapse and reopening without keeping hidden controls in tab order. This does not add route/global persistence. The regression test checks the same input node and repository choice after reopening. Close/Cancel on settings retains existing navigation meaning, now explained as General-only persistence. No external mutation, provider session, dependency install, or daily-driver access.

## Verification

Day suite before product edits: 158 pass, 5 expected failures (new tests). Log /tmp/day-wave-red.log. Capture handles: [data-goal-draft], [data-goal], [data-later-row], [data-day-settings], [data-wrap-up]. Source patch execution/day-wave.patch. Root owns browser and visual evidence.


## Duplicate submission correction and verification

Astra identified duplicate durable creates when the retained form receives two identical pending activations. AddGoal and GoalLine now use generation-specific renderer-local control keys. Each activation consults the existing live Controls state before dispatch, coalescing only the unchanged pending generation. Editing permits a distinct attempt, and a refused generation can retry even while an older generation remains pending. No station action, durable ID, or shared-kit behavior changed; busy remains paint.

The last attempted key owns pending/refusal feedback. An old refusal after edits is labeled Previous submission failed; it never overwrites current words. Cancel clears that feedback and advances the draft generation; late success only clears its matching generation. Both create and revise use this pattern.

Five new deferred behavior tests failed against the applied initial patch (`day-duplicates-red.log`), proving duplicate click/Enter and Save, overlapping generation retry, and failure-attribution gaps. After correction the complete suite passes: `/opt/homebrew/bin/bun test examples/stations/brian/stations/day/tend.view.test.tsx` — **170 pass / 0 fail**, 603 assertions. Durable log: `day-wave-green.log`. Existing suite emits some React act warnings around other flows; no test fails. Scoped whitespace check passes.

Source/test review requested from Astra after green. No visual pass is claimed: root owns current-browser captures, private runtime refresh and final integration gates. Changed paths remain Day tend.view.tsx, its test, and execution patch/plan/test logs. No other station source, CUA or runtime state was changed by this agent.

Root visual integration: phone settled shelf retained a computed60px left inset. Its compact branch already runs only for phone, so removed desktop margin and phone override from that branch. No new behavior/class-mirror test; repeated170 behavior tests stay green. After phone picture will be retaken after owned source activation; previous after is intermediate evidence only, not final proof.

Integration typing correction: removed unsupported exact:true only from Testing Library ByRole options; role name matching remains exact by default. Valid ByText exact options remain. Combined relevant suites pass 349 tests (integration-compat-green.log); this patch artifact also includes root's current phone alignment source adjustment without reverting it.

Phone draft layout refined after visual review: input gets a full row; repository and Add/Cancel (and Goal edit Save/Cancel) use existing44px touch controls. Exact requests/generation fences stay unchanged.170 behavior tests remaingreen. Incomplete QA CSS source inventory initially exaggerated clipping; do not attribute that snapshot artifact to production. Final pictures require complete CSS and are pending.


## Final polished source gate

Root's final phone Goal field uses full width/flex-none with a 44px minimum, and the four Add/Save/Cancel actions retain 44px phone treatment. Both settings-scope paragraphs align to the centered 820px content width. Root and Astra reviewed the final 22 paired images; recorded phone input geometry is 326×44 and action height is 44px. This source gate added no class-mirror tests or UI operations.

Final source SHA-256: `913c6e5d8abff1e471fcacfbdbec5ad0353044184c071b1296c48c2d830eaf0c`; test SHA-256: `3d4e6e6d8f904e14908ddc624b4150d67f0c28c6f58dfaaa7b3f35c8dfeebe04`. Both remained unchanged across this gate. Full Day suite: **170 pass / 0 fail**, 603 assertions (`day-final-gate-tests.log`). Examples typecheck passed, exit 0 (`day-final-gate-types.log`). Scoped whitespace check passed. Exact summary is `day-final-gate-summary.json`; source patch was refreshed without changing application code.

Visual approval remains limited to the final complete-CSS/runtime evidence for UI-01, IA-02, VIA-18 and VIA-19. Earlier incomplete CSS snapshots are not proof of final layout. SSC-01 is a separate deferred StationHost cached-settings metadata defect: nondefault General prefill and General Save remain unproven. Owner restart recovery is not a renderer/product fix. Held permission/meeting service cases remain partial. No broad whole-suite run was requested while other prepared waves intentionally remain RED.
