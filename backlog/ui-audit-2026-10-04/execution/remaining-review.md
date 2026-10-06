# Remaining generic quick wins

Eleven candidates reviewed. No application changes or rendered verification in this pass.

## VIA-02 — quick bounded label

Total counts listed top-level navigation rows before preview slicing; attention is authored presentation.count or generic needs count. Attention already has title and sr-only text.

**Smallest change:** Add title/sr-only description for total: N listed item(s), preferably associated with the existing station-open button for keyboard reading; keep visible number and current attention badge.

**Boundary:** Do not label total sessions/tickets or reinterpret author count. Avoid new focus stop just for number.

**Verify:** Model test total=rows.length with nested/hidden preview; DOM test station button description mentions total and attention correctly; zero writes.

## VIA-05 — quick authored door

Existing worker desk shows full question with request identity and full AskAnswer. Roster provides quick reply, with phone clipped word; row itself already opens.

**Smallest change:** Expose a small Read question action beside roster quick-reply for asks, reusing openDesk(replace). Prefer existing handLead/lead slot with wrapping over a new route.

**Boundary:** Do not create a second ask UI, auto-revive/send, or expand all long content. Avoid role/button nesting.

**Verify:** Action invokes stage.open exact session once and dispatches no answer; long-url question remains wrapped; focus return verified.

## VIA-06 — quick truthful recovery scope

Sidebar/header share onRetryFrame. pendingVersion triggers onReload([station]); otherwise client.retry reconnects client. Asked is outgoing count, not necessarily pending; waiting incoming is separate.

**Smallest change:** Derive generic retry label/reason from existing pendingVersion branch: Reload station when version pending; Retry connection/Reconnect otherwise. Share only neutral text helper if necessary. Change outgoing asked disclosure to outgoing request(s); retain incoming waiting semantics.

**Boundary:** Do not claim Retry reruns failing arrival/loop specifically. Do not add health RPC, parse requests or promise outgoing requests all pending.

**Verify:** Unit mocks verify onReload only for pending version and client.retry otherwise; request counts 0/1/many precise, no input-domain logic.

## VIA-07 — verify existing plus VIA02; defer authored count redesign

Sidebar count and authored filtered count are distinct populations; existing saved defaults/reset exist and approved Backlog wave already isolates filter mode.

**Smallest change:** No new Backlog changes in this pass. Use VIA02 generic disclosure, then verify existing saved/default count behavior with controlled data.

**Boundary:** Do not harmonize unequal numbers or create count policy. Identical wording cannot solve different populations without author facts.

**Verify:** Compare fixture expected counts; invoke existing filter-only reset in isolated fixture and confirm returned default and unchanged automation.

## VIA-08 — quick disclosure

Long static preparation instructions appear whenever preparation metadata exists; incomplete-setup Banner and builder/copy controls are distinct.

**Smallest change:** Wrap only static preparation instructions in native details/summary named Prepare or recover station source. Leave incomplete Banner, New station controls and uncertain-copy receipts visible. Can default disclosure open for incomplete status.

**Boundary:** Do not relocate stateful input or remount forms; do not trigger preparation on expand. Preserve generic schema fallback.

**Verify:** Keyboard toggle, content preserved, no network/write; builder path and pending receipt survive open/close.

## VIA-09 — quick conservative preview wording

Unknown preview means effective launch information unavailable; it is not necessarily missing catalog or invalid configured value. Named override already marked override; policy scope says each reachable host.

**Smallest change:** Use Model preview unavailable / Effort preview unavailable for unknown branches. Add short Agents explanation: defaults apply unless overridden; per-station row shows available launch preview. Never overwrite named values or refusal.

**Boundary:** Do not assert catalog absence as reason without fact. No discovery session launch or guessed model. Keep no-effort-offered distinct.

**Verify:** Component tests each union branch and zero configure/launch on opening. Refusal text preserved.

## VIA-10 — quick branch-safe explanation

When no fallback exists, choices update local draftRules until first rung is added; with fallback, same controls configure immediately. Existing configured rulesSentences already explain policy.

**Smallest change:** For null fallback add Choices are preparation; adding first fallback applies them. For configured fallback say Changes are applied as selected (not already saved). Replace raw handoff enum with existing verified readable description only if complete mapping known; otherwise keep identifier with explanation.

**Boundary:** No universal saved-on-change sentence; no invented defaults or new wizard. Writes across reachable hosts are not guaranteed simultaneous.

**Verify:** Unset choose causes0configure; adding rung sends complete rules; configured edit sends once; rejected write reason remains.

## VIA-11 — existing capability verification

Global search has Stations group and Settings registry lists discovered stations. Owned station labels can be owner-prefixed; missing owner omits orphan search row intentionally.

**Smallest change:** No new All stations route or forced sidebar inclusion. Capture and test existing contract.

**Boundary:** Do not claim every orphan-owned station is searchable or infer utility schema from absent source.

**Verify:** Unit owned/unowned label behavior; isolated UI open via search/registry and return without start action.

## VIA-12 — quick descriptions only

Credentials contains declared station secrets; Agents contains per-machine program accounts; Connections handles clients pairing and relay. Relay input commits on blur.

**Smallest change:** Add one sentence per section defining scope, and optional existing-section links from parent SettingsPage. Leave relay/key layout unchanged this quick slice.

**Boundary:** Moving blur-saved relay into disclosure can unexpectedly submit on collapse; avoid that scope. Do not promise no secrets just because declarations empty or imply pairing success.

**Verify:** Navigation-only test no configure/enter/rotate/pair calls; descriptions do not expose values.

## VIA-15 — quick tab containment; separate tool-overflow slice or defer

Region minimums/axis fallback already exist. Board tabs lack nowrap/truncation; desktop ToolStrip is full fixed-cell set. Phone More menu exists but its7x44 toolset still exceeds268px, so phone mode is not a direct fix.

**Smallest change:** First: bound board-name cells with nowrap/truncate+full-name title; use inner tab strip so active/New/More remain reachable. Second only if small: explicit generic compact desktop tool mode using existing Menu with dynamic remaining tools and Colour/Undo/Redo, driven by measured board width. Otherwise record toolbar redesign deferred, not silently clipped.

**Boundary:** Do not overflow:hidden whole island (clips More/rename), blindly enable phone mode, shrink hit targets, or alter region min/auto-tuck policy. Preserve tool availability and selected state in overflow.

**Verify:** Keyboard selects last tab, rename cancel keeps name; compact More enumerates every omitted tool plus selected/badge; menu stays inside board/window; fullwidth unchanged.
