# TDD Plan: Tend controlled edge cases

## Goal

Preserve the proven Context Builder → isolated Workers → PR Babysitters → comment reaction → merge/archive flow while closing the smallest concrete reliability gaps found by the final Sol High and Terra High audit. Keep workflow policy in trusted contexts and preserve generic context/UI power.

## Slices

- [✓] 1. Durable PR comment cursor — a hot reload or daemon restart cannot silently baseline a new human comment; the checkpoint remains context-owned and atomic. [AFK]
- [✓] 2. Cold-start reconnect deadline — the frontend stays recoverable for the native daemon's supported startup grace window without showing a premature connection error. [AFK]
- [✓] 3. Missing sessions never resurrect — a missing/EXITED session cannot be opened from the canvas and the native bridge fails closed if liveness changes before attach. [AFK]
- [✓] 4. Hidden attachments release native resources — returning to canvas or hiding the app detaches the PTY, and reopening safely reattaches without restarting the session. [AFK]
- [✓] 5. Generic agent orchestration bridge — every session receives typed, identity-aware Tend tools to inspect contexts/sessions and invoke context-owned parametric commands without exposing credentials or hard-coding Workers/Reviewers concepts. [AFK]
- [✓] 6. Context-owned team creation — Workers can create a task session for X and Reviewers can create a review session for PR X through the generic bridge, with the chosen context owning launch, prompt, workspace, and harness policy. [AFK]
- [✓] A. Accessible Pi session rendering — Tend sessions use readable paper colors and padding without Zellij overlays, pane frames, green tool backgrounds, or global Pi/Zellij configuration changes. [AFK]
- [✓] 7. Agent team management and communication — agents can send input to, transfer, archive, and inspect teammates through generic Tend tools, with exact-session routing, observable UI state, and no special PR/question/diff product types. [AFK]
- [✓] 8. Harness-derived session activity — Tend shows `running`, `idle`, and `requires attention` from the active program adapter without conflating those signals with later agent-authored task/status fields. [AFK]
- [✓] 9. Mutable session display names — users and authenticated agents can change bounded durable presentation metadata while every stable session/transport/capability/workspace identity remains immutable. [AFK]
- [✓] 10. Durable agent artifact protocol — agents own isolated versioned artifacts with strict declarative documents, expected-revision writes, restart-safe private persistence, archived read-only retention, and no cross-session selection or executable render surface. [AFK]
- [✓] 11. Trusted artifact renderer — bounded summaries advertise isolated per-session artifacts without taking over the canvas; users explicitly choose strict lazily fetched documents rendered through a fixed React catalog with safe fallbacks in both themes. [AFK]
- [✓] 12. Typed artifact interactions — fixed generic controls keep form state local until explicit dispatch, then send one bounded current-revision action to the exact owning session through the existing harness-neutral input seam. [AFK]
- [✓] 13. Agent-authored session meaning — an authenticated agent can publish or clear one bounded ephemeral self-owned status line, separate from durable identity and harness-derived activity. [AFK]
- [✓] 14. Adapter and cleanup lifecycle — a durable exact adapter seam has a
  second minimal harness proof, and opted-in context cleanup resumes safely
  through archive checkpoints without repeating completed side effects. [AFK]
- [✓] 15. Restore/recovery and canvas search — explicit archive inventory and
  restore remain snapshot-authoritative through late async responses; a
  deliberately detached Context Builder can resume; accessible canvas search
  is a local generic projection over contexts and active sessions. [AFK]
- [✓] 16. Terminal background neutralization — the attachment seam strips
  standard, bright, indexed, and RGB background SGR across native chunk
  boundaries while preserving foreground and unrelated terminal output; its
  bounded oversized-CSI path cannot retain unbounded input. [AFK]
- [✓] 17. Terminal fitting and Settings failure recovery — connecting resizes
  drain serially before readiness, stale async failures cannot poison a fresh
  attachment, and Settings is a retryable full-viewport modal without an
  overlapping-save/reopen race. [AFK]

## Latest completed slice

**17. Terminal fitting and Settings failure recovery**

Acceptance criteria:

- [✓] Retain only the latest resize requested while native attach is pending,
  then serially drain connecting-state sizes before publishing `ready`. A newer
  resize arriving during the first native flush remains queued rather than
  running concurrently.
- [✓] Capture attachment generation and stable attachment ID across every
  async attach/write/resize operation. A delayed rejection from attachment A
  cannot fail replacement attachment B.
- [✓] Keep Settings open after a failed save with fixed safe copy, preserve the
  draft, disable edits/close/duplicate submit while pending, and succeed on an
  explicit retry. The top-bar trigger is disabled and guarded while the draft
  is open, so it cannot reset an in-flight mutation.
- [✓] Make the Settings overlay full viewport and above session/artifact layers
  while preserving live agent surfaces behind it. The visible actionable error
  text is the alert's accessible content; native details remain contained.
- [✓] TDD captured red failures for parallel connecting resizes, stale resize
  rejection after reattach, modal starting below the app bar, and Settings
  reopen during a pending save. Focused green proof passes 70 tests / 269
  expectations.
- [✓] Final gates pass 398 Bun tests / 1,415 expectations, 49 Rust tests,
  core/UI typechecks, Rust formatting, production sidecar/Tauri bundle, and
  `git diff --check`.
- [✓] OpenCode Go GLM-5.2 Max completed the advisory code/design review after a
  global OpenCode tool-loader fix. Exactly the existing Sol High and Terra High
  reviewers found the two initial races, then returned final code,
  simplification, permission, and visual PASS after TDD fixes.
- [✓] Exact packaged-build Computer Use proof is retained under
  `/Users/brianmeier/.codex/visualizations/2026/07/14/019f6287-b4d6-7cf1-bd92-d6ba5afa4c98/tend-post-goal-audit-2026-07-16/`.
  Light/dark sessions have full-width content, compact padding, visible footer,
  and no green background or crop. Settings visibly covers the app bar and live
  session without destroying the session.

**16. Terminal background neutralization**

Acceptance criteria:

- [✓] Strip standard/bright backgrounds, `48;5;n`, `48;2;r;g;b`, and valid
  colon variants before xterm receives them, while preserving foreground,
  UTF-8, OSC, cursor controls, and malformed extended-color sequences.
- [✓] Keep parsing state across native chunks, discard incomplete state across
  attachment generations, resynchronize at a fresh escape, and bound buffered
  CSI input to 4 KiB. Oversized streams preserve xterm's input and append only
  a background reset when a background was detected.
- [✓] TDD covers ordinary, split, malformed, oversized, resynchronization, and
  generation-reset behavior. Focused gates pass 17 tests / 22 expectations;
  full gates pass 393 tests / 1,396 expectations, core/UI typechecks, native
  production build, and `git diff --check`.
- [✓] The exact 63,834-byte Context Builder Zellij replay contains Pi's indexed
  green `ESC[48;5;22m` blocks. Passing the full replay through the production
  controller produces 58,714 bytes with zero background SGR sequences.
- [✓] Exactly Sol High `019f6809-4520-70a3-b6a0-43559804834b` and Terra High
  `019f6809-466a-70b0-8df2-1f23002c668b` re-reviewed correctness and
  simplification; Terra also verified the permission/credential boundary. Sol's
  final malformed oversized-CSI finding was reproduced red, fixed with one
  validity flag, and both reviewers returned final PASS.
- [✓] The parser was then extracted unchanged into
  `ui/src/ansi-background-sanitizer.ts` behind its existing `reset`/`write`
  interface. Both reviewers applied the deletion test and approved it as a real
  locality improvement: parser invariants no longer share a module with
  attachment lifecycle, and no permission boundary changed.
- [✓] Final clean-process Computer Use proof overwrote
  `builder-recovered-dark.png` and `builder-recovered-light.png` in
  `/Users/brianmeier/.codex/visualizations/2026/07/14/019f6287-b4d6-7cf1-bd92-d6ba5afa4c98/tend-final-acceptance-2026-07-16/`.
  Both are from a clean canonical UI/daemon process and show full-screen Pi with
  readable edge padding, no green/background block, no terminal border, and
  unchanged Workers inventory (8). The saved user appearance is Light. Sol High
  and Terra High inspected both exact files and returned final visual PASS.

**15. Restore/recovery and canvas search**

Acceptance criteria:

- [✓] Read strict archived inventory only after an explicit user request and
  restore one session through the existing endpoint without manually patching
  the canvas. One request generation rejects a response after drawer close,
  an older inventory response after a newer request, and restore refresh after
  close; the toolbar cannot supersede mandatory restore reconciliation.
- [✓] A deliberately closed Context Builder attachment changes the existing
  top-bar action into an explicit resume action backed by its idempotent start
  endpoint, never by a parallel context/session mechanism.
- [✓] Add one labelled `searchbox` that locally and case-insensitively filters
  generic context titles/IDs and active-session display names/IDs. A context
  match retains all active sessions; a session match retains its context with
  only matching sessions; reset restores the unchanged snapshot projection;
  an empty result announces a status.
- [✓] TDD was red first for the search control, then green for session filtering
  and reset; companion behavior regressions cover context matches and the empty
  status. Restore regressions cover close-before-response, newer-request-wins,
  and close-during-restore.
- [✓] Full gates: 382 Bun tests / 1,385 expectations, 49 Rust tests, core/UI
  typechecks, production UI build, Rust formatting, and `git diff --check`.
- [✓] Exactly Sol High `019f6809-4520-70a3-b6a0-43559804834b` and Terra High
  `019f6809-466a-70b0-8df2-1f23002c668b` returned PASS for search.
- [!] Visual proof is deferred by the locked Mac. The exact Computer Use error
  remains: “The Mac is locked and automatic unlock could not unlock it. Ask the
  user to unlock the Mac manually before continuing.” The canonical dev app
  was launched before the one permitted retry; no app identity or screenshot
  was available. Do not retry until a final unlocked light/dark pass.

**14. Adapter and cleanup lifecycle**

Acceptance criteria:

- [✓] Persist a validated `adapterKey` with each session, migrate legacy
  records only through a configured default, and reject unknown adapters before
  launch, restore, archive, capabilities, or transport side effects.
- [✓] Prove a second `minimal-line` program adapter across launch, exact
  input/activity/close routing, transfer, archive, and restore without adding a
  Pi-specific canvas concept.
- [✓] Let contexts opt into one typed `onSessionCleanup` callback. Capture the
  creation context as durable cleanup owner, then call it only after exact
  program and Zellij close; retain checkpoints so restart resumes cleanup
  without repeating completed side effects.
- [✓] Publish a visible removal exactly once when post-transport cleanup fails
  or is interrupted, while archive remains recoverable; preserve original
  adapter and cleanup owner across transfers.
- [✓] TDD added registry, service, runtime, daemon, and strict native-client
  coverage. Delegated gates were 174/174 focused tests (532 expectations), full
  Bun 374/374 (1,359 expectations), 49 Rust tests, core/UI typechecks,
  production build, `cargo fmt`, and `git diff --check`. Takeover verification
  reran the present focused set (173 tests / 526 expectations), typechecks, and
  all 49 Rust tests successfully (the UDS fixtures require unsandboxed tests).
- [✓] Exactly Sol High `019f6809-4520-70a3-b6a0-43559804834b` and Terra High
  `019f6809-466a-70b0-8df2-1f23002c668b` returned final PASS after the
  interruption-revision correction.
- [!] Computer Use archive proof remains environment-blocked: the mandatory
  initial `sky.list_apps` returned “The Mac is locked and automatic unlock
  could not unlock it.” No Tend identity or screenshot was available. Launch
  the canonical dev app and make one final retry.

**13. Agent-authored session meaning**

Acceptance criteria:

- [✓] Add one optional bounded trimmed single-line `agentStatus` to runtime, agent inspection, canvas snapshots, and strict clients while keeping it separate from durable `displayName`, lifecycle, and harness-derived activity.
- [✓] Expose only a capability-derived self-owned `set-status` agent action with no target session identity; `null` clears and Pi rejects daemon-incompatible astral/control/padded/overlong input before its wire call.
- [✓] Keep status entirely ephemeral: it is absent from registry persistence and resets on explicit clear, archive/restore, missing lifecycle, and daemon restart while surviving an active session transfer.
- [✓] Render the authored line in Tend's existing paper card vocabulary without replacing the derived `running`/`idle` state or stable identity. The open control references the visible status as its accessible description.
- [✓] TDD covered strict schema bounds, authenticated self-only routing and excess fields, canvas/inspect publication, clear/archive/restart/transfer behavior, strict client decoding, Pi Unicode parity, and computed accessibility semantics.
- [✓] Full gates passed: 362 Bun tests / 1,309 expectations, 49 Rust tests, core/UI TypeScript, production UI build, Rust formatting, and diff check.
- [✓] Computer Use proved readable, unclipped light/dark cards with authored status and independent activity under `/Users/brianmeier/.codex/visualizations/2026/07/15/019f67ec-fee0-7f70-a1c5-ebbb351f6c8d/tend-agent-status/`.
- [✓] Exactly Sol High `019f6809-4520-70a3-b6a0-43559804834b` and Terra High `019f6809-466a-70b0-8df2-1f23002c668b` reviewed the slice. Their accessibility and Pi Unicode-parity findings were fixed by TDD, and both re-verifications returned PASS.

Test files: `src/session-service.test.ts`, `src/model.test.ts`, `src/runtime.test.ts`, `src/daemon.test.ts`, `examples/profiles/pi-personal-subscription/wire-client.test.ts`, `pi-extension.test.ts`, `ui/src/tauri-client.test.ts`, `ui/src/App.test.tsx`, and `ui/src/visual-fixtures.test.ts`.

## Previous completed slice

**12. Typed artifact interactions**

Acceptance criteria:

- [✓] Use one exact bounded envelope with artifact/revision/component/action identities and generic JSON data; the body cannot select a session and contains no credentials, native APIs, or control-specific backend action.
- [✓] Validate the current active artifact, revision, component, and action under the artifact serializer and retain that serializer through exact-session delivery, preventing an update from overtaking validation.
- [✓] Keep text/select/checkbox state local until an explicit button dispatch; disable all controls while pending, preserve strict safe stale-revision guidance, and never add durable interaction history or automatic retries.
- [✓] Prove a mixed plan/prose/code/table/form artifact in the trusted fixed catalog without adding question-, PR-, or diff-specific core concepts.
- [✓] TDD covered strict envelope and session-input compatibility, cross-session/current-state denial, validate/deliver ordering, exact daemon/native/client requests, local-only edits, pending immutability, explicit dispatch, and 409 guidance.
- [✓] Full gates passed: 355 Bun tests / 1,273 expectations, 49 Rust tests, core/UI TypeScript, production UI build, Rust formatting, and diff check.
- [✓] Computer Use proved the full labelled interaction flow and clean light/dark mixed rendering under `/Users/brianmeier/.codex/visualizations/2026/07/15/019f67ec-fee0-7f70-a1c5-ebbb351f6c8d/tend-artifact-interactions/`. The Mac relocked before a separate pending-state screenshot; the focused DOM/accessibility test proves every control is disabled during dispatch.
- [✓] Exactly Sol High `019f6809-4520-70a3-b6a0-43559804834b` and Terra High `019f6809-466a-70b0-8df2-1f23002c668b` reviewed the slice; all concurrency, transport, error-copy, and pending-state findings were fixed and both re-verifications returned PASS.

Test files: `src/artifact.test.ts`, `src/runtime.test.ts`, `src/daemon.test.ts`, `src-tauri/src/uds.rs`, `ui/src/tauri-client.test.ts`, `ui/src/App.test.tsx`, `ui/src/ArtifactPanel.test.tsx`, and `ui/src/visual-fixtures.test.ts`.

## Previous completed slice

**11. Trusted artifact renderer**

Acceptance criteria:

- [✓] Publish bounded artifact summaries with canvas revisions while keeping full documents out of snapshots; fetch and strictly decode full documents only after an explicit user selection.
- [✓] Keep unseen counts and chooser state isolated by session and artifact revision. Agent renders never auto-open or replace the canvas, and authoritative session names drive open panel labels.
- [✓] Render only a trusted fixed React catalog using Tend theme tokens. No raw HTML/JavaScript, credentials, or native API is available; unknown or malformed components receive a local accessible fallback.
- [✓] Bound every renderer attempt across the full graph, including repeated shared children, cycles, depth fallbacks, and duplicated back-edges, and stop sibling traversal once the budget is exhausted.
- [✓] TDD covered canvas publication, lazy strict fetch, decoder key parity, per-session unseen behavior, accessible labels, rename reconciliation, catalog/fallback behavior, and total expansion limits.
- [✓] Full gates passed: 347 Bun tests / 1,234 expectations, 49 Rust tests, core/UI TypeScript, production UI build, and diff check.
- [✓] Computer Use proved no-auto-open, chooser/catalog, safe unknown fallback, stable AX labels, and clean light/dark rendering under `/Users/brianmeier/.codex/visualizations/2026/07/15/019f67ec-fee0-7f70-a1c5-ebbb351f6c8d/tend-artifacts/`.
- [✓] Exactly Sol High `019f6809-4520-70a3-b6a0-43559804834b` and Terra High `019f6809-466a-70b0-8df2-1f23002c668b` reviewed the slice. Their renderer-budget, authoritative-title, and strict-decoder findings were fixed; both re-verifications returned PASS.

Test files: `src/artifact.test.ts`, `src/model.test.ts`, `src/runtime.test.ts`, `src/daemon.test.ts`, `ui/src/tauri-client.test.ts`, `ui/src/App.test.tsx`, `ui/src/ArtifactPanel.test.tsx`, and `ui/src/visual-fixtures.test.ts`.

## Earlier completed slice

**10. Durable agent artifact protocol**

Acceptance criteria:

- [✓] Persist strict version-one session-owned artifacts keyed by `(sessionId, artifactId)` with bounded JSON-only documents, flat stable component IDs, complete root/child references, and no raw HTML or JavaScript.
- [✓] Serialize create/update/archive, reject stale `expectedRevision`, retain the final artifact as read-only history after archive, and reject mutation through an archived session capability.
- [✓] Use one private atomic JSON store per session registry. Existing files must be regular `0600`; restart validates the complete registry and its per-session Pi inspection budget; uncertain post-rename failures reload and adopt the observed disk state.
- [✓] Expose one strict authenticated daemon/Pi seam whose caller session is capability-derived. Agent requests contain no `sessionId`, cross-session selection is impossible, and the Pi integer revision schema matches core safe-integer validation.
- [✓] TDD covered composite namespace isolation, conflicts, archive retention, restart, invalid/executable JSON, graph integrity, private file loading, uncertain commits, cumulative wire bounds, runtime ownership, daemon authentication, exact wire bodies, and Pi schema/tool behavior.
- [✓] Full gates passed: 333 Bun tests / 1,188 expectations, core/UI TypeScript, production UI build, sidecar build, and diff check. This non-visible foundation requires no Computer Use proof.
- [✓] Exactly Sol High `019f6809-4520-70a3-b6a0-43559804834b` and Terra High `019f6809-466a-70b0-8df2-1f23002c668b` reviewed the slice. All persistence, payload, reference, path, permission, and schema findings were fixed; both re-verifications returned PASS.

Test files: `src/artifact.test.ts`, `src/runtime.test.ts`, `src/daemon.test.ts`, `examples/profiles/pi-personal-subscription/wire-client.test.ts`, and `pi-extension.test.ts`.

## Previous completed slice

**9. Mutable session display names**

Acceptance criteria:

- [✓] Add optional bounded `displayName` metadata to the version-one durable registry, session views, agent projections, and canvas snapshots without changing any stable identity or lookup key; legacy registries remain readable and strict invalid documents fail closed.
- [✓] Serialize rename with existing session mutations, persist atomically, deduplicate no-ops, publish through the normal canvas revision path, and allow `null` to restore the stable ID label.
- [✓] Add strict daemon, managed/native client, and Tend-local Pi agent seams. Agent caller identity remains capability-derived, targets one exact active self/teammate session, and returns no attachment/capability data. The Pi schema rejects padded, whitespace-only, control-bearing, and overlong labels before forwarding.
- [✓] Add one paper-style session-card affordance using existing field/action tokens. Cards show `displayName ?? id`; a named card retains its stable ID at readable size and in accessible labels. Open attachment/window titles reconcile only from authoritative canvas snapshots; no optimistic snapshot or syncing model exists.
- [✓] TDD covered persistence/no-op/clear, legacy migration, strict decoders, normal canvas publication, authenticated self/teammate behavior, exact native/wire requests, concurrent later authoritative labels, and open-window reconciliation.
- [✓] Full gates passed: 322 Bun tests / 1,142 expectations, core/UI TypeScript, production UI build, and diff check. Computer Use proved named/edit states in light and dark under `/Users/brianmeier/.codex/visualizations/2026/07/14/019f6287-b4d6-7cf1-bd92-d6ba5afa4c98/tend-display-name/`.
- [✓] Exactly Sol High `019f6809-4520-70a3-b6a0-43559804834b` and Terra High `019f6809-466a-70b0-8df2-1f23002c668b` reviewed the slice. Their syncing-race and tool-trimming findings were fixed and both re-verifications returned PASS.

Test files: `src/session-registry.test.ts`, `src/session-service.test.ts`, `src/model.test.ts`, `src/runtime.test.ts`, `src/daemon.test.ts`, `examples/profiles/pi-personal-subscription/wire-client.test.ts`, `pi-extension.test.ts`, `ui/src/tauri-client.test.ts`, and `ui/src/App.test.tsx`.

## Earlier completed slice

**8. Harness-derived session activity**

Acceptance criteria:

- [✓] Add one optional harness-neutral activity value (`running`, `idle`, or `requires-attention`) to active session views and canvas snapshots; lifecycle (`starting`, `alive`, `missing`) remains independent and takes precedence when the program is unavailable.
- [✓] Add one authenticated self-report endpoint whose caller session ID comes only from the capability. Reports are ephemeral, reject excess fields, cannot mutate another session, and publish a canvas revision only when the derived state actually changes.
- [✓] The Tend-local Pi adapter maps `session_start`/`agent_start`/`agent_end` to a separate idle/running base signal and periodically repeats the effective signal so daemon restart or a transient local connection failure self-heals. One coalescing reporter owns one unref'd heartbeat timer, replaces it on repeated start, clears it on shutdown, and uses caught time-bounded fire-and-forget requests so Pi turns and timers cannot hang or accumulate.
- [✓] `requires-attention` is limited to structured Pi extension UI waits (`select`, `confirm`, `input`, `editor`, and `custom`). A separate wait depth makes attention override the base signal until the last concurrent/nested wait finishes; `try/finally` then restores the latest base state. Heartbeats always repeat this effective state. Do not infer attention from assistant prose, generic tool errors, terminal parsing, or built-in Pi dialogs that do not cross the extension UI API.
- [✓] The adapter wraps the shared Pi extension UI surface transparently with `Reflect.apply`: exact arguments, generic `custom` results, and rejections are preserved; wrapping is idempotent across reloads; one shutdown removes its timer; and user extensions remain enabled and unchanged outside Tend.
- [✓] Activity lives in one runtime-owned ephemeral lease map. A heartbeat renews a short server-timestamped lease without publishing a canvas revision; the existing one-second reconciliation loop removes expired entries. Archive, missing-harness replacement, and hidden-session pruning clear stale entries before another harness can inherit them. This slice adds no registry persistence, second poller, separate TTL/history subsystem, or terminal parsing.
- [✓] Session cards show all three derived states with accessible paper/ink styling. Issue, missing, and starting states retain their current precedence; this slice adds no agent-authored task names, progress copy, durable presence history, MDX, or generic UI artifact model.
- [✓] Focused tests were red first at model/runtime, authenticated daemon/wire, Pi event/UI mapping, and React rendering seams. They prove strict self-only bodies, archived capability rejection, revision deduplication, heartbeat healing and lease expiry, concurrent/nested waits, rejection restoration, reload idempotence/timer cleanup, transparent generic results, and missing-harness lease isolation; full gates plus native Computer Use proved running → idle and a structured attention wait on a disposable session.
- [✓] Sol High and Terra High independently approved correctness, simplification, honest Pi limitations, additive user configuration, and separation from the later generic UI/artifact work.

Proposed test files: `src/model.test.ts`, `src/runtime.test.ts`, `src/daemon.test.ts`, `examples/profiles/pi-personal-subscription/wire-client.test.ts`, `pi-extension.test.ts`, and `ui/src/App.test.tsx`.

## Earlier completed slice

**7. Agent team management and communication**

Acceptance criteria:

- [✓] Add one best-effort `sendInput` operation to the existing session API and transport seam; it accepts bounded single-line text without control characters, targets an exact active session under session mutation serialization, and reports a generic safe failure when input cannot be accepted.
- [✓] Zellij implements `sendInput` as one serialized, shell-free write-chars + Enter operation through the private Tend socket directory; success requires both actions, no automatic retry is allowed, and no attachment/transport identity enters the agent protocol.
- [✓] One authenticated agent manage-session operation supports exactly `send-input`, `transfer`, and `archive`, derives caller identity from its capability, prefixes sender attribution outside the transport, accepts an exact target session ID, and returns only agent-safe session state.
- [✓] The Pi adapter adds one generic `tend_manage_session` tool while keeping normal user extension/theme discovery and the personal subscription credential boundary unchanged.
- [✓] Existing context commands retain the same generic session toolkit. PR Babysitters adopts `sessions.sendInput` and deletes its direct Zellij wake implementation, proving contexts can control Tend without transport knowledge.
- [✓] Transfer/archive publish through the existing canvas snapshot path; send-input honestly promises neither durability nor acknowledgment and adds no parallel inbox, queue, store, UI model, or Pi-specific core concept.
- [✓] Focused tests were red first at the session, runtime/daemon, wire, Pi extension, PR Babysitters, and live window-title seams; full types/builds and native Computer Use proved one agent can message, transfer, and archive a disposable teammate.
- [✓] Sol High and Terra High independently approved correctness, simplification, permission boundaries, preservation of generic context/UI power, and the Computer Use-discovered live title reconciliation.

Test files: `src/session-service.test.ts`, `src/zellij.test.ts`, `src/runtime.test.ts`, `src/daemon.test.ts`, `examples/profiles/pi-personal-subscription/wire-client.test.ts`, `pi-extension.test.ts`, and `examples/contexts/pr-babysitters/pr-babysitters.test.ts`.

## Planned acceptance criteria

### 2. Cold-start reconnect deadline

- Delayed daemon readiness inside the native three-second startup allowance never surfaces the connection-lost state.
- Exhaustion remains bounded and actionable.
- Manual retry joins, rather than duplicates, automatic recovery.
- Existing post-snapshot retry-budget behavior remains unchanged.
- Focused test is red first; focused/adjacent UI tests and UI types pass; Sol/Terra approve.

### 3. Missing sessions never resurrect

- A missing canvas session is visibly non-openable while card management remains available.
- A stale canvas race is rechecked by the native attachment bridge immediately before Zellij attach.
- Sessions already absent/EXITED at preflight cannot reach the attach command; unknown inventory fails closed.
- The unavoidable stock-Zellij list→attach TOCTOU is recorded honestly; this slice does not disable serialization or delete resurrection history.
- Archive and already-open window behavior remain unchanged.
- Focused UI/native tests are red first; adjacent UI/Rust tests pass; Sol/Terra approve.

### 4. Hidden attachments release native resources

- Return to canvas detaches the native attachment but keeps the Tend session alive.
- Reopening creates one fresh attachment without duplicate-attachment races.
- Closing/hiding the main app releases active attachment children and later showing the app reattaches only user-open surfaces.
- Explicit close still removes the local surface and never archives the Tend session.
- Focused UI/native tests are red first; adjacent UI/Rust tests pass; Sol/Terra approve.

### 5. Generic agent orchestration bridge

- Agent identity is the stable Tend session ID. The capability authenticates the new agent endpoint and prevents accidental spoofing; it is not an isolation boundary against a malicious same-UID process, because Tend intentionally trusts local user programs and existing administrator UDS routes remain locally reachable.
- The bridge owns a stable per-session capability-file path under a `0700` directory and atomically writes a `0600` `{ version, socketPath, token }` file. The adapter rereads it for every call, so a daemon restart can rotate tokens without stranding a running agent.
- Context commands are static on `ContextDefinition`, separate from canvas presentation actions. Handlers receive `{ input, caller, invocationId, toolkit }`; metadata is staged and validated with the candidate hot-reload version.
- The agent surface has two fixed operations: inspect the current Tend team/catalog and invoke one context-owned command. Workers/Reviewers routing and direct teammate mutations remain later slices.
- Context Builder must resolve identity against the internal unfiltered session inventory and use the same Pi bridge/profile; its hidden canvas control context must not exclude it from agent authentication.
- Mutation-like command calls are never automatically retried after an unknown transport outcome. Context commands own semantic idempotency using `invocationId`; Slice 6 derives deterministic session IDs from it.
- Default command concurrency is concurrent. Context code owns any required serialization.
- Do not add MCP daemons, per-session proxies, workflow endpoints, a second orchestration store, dynamic per-command Pi tools, MDX, roles/ACLs, or messaging in this slice.

## Completed

### ✓ 6. Context-owned team creation and explicit delegation

Tests: 303 Bun tests; core/UI TypeScript passing; installed context/profile copies byte-identical to source.

- Existing capability-authenticated `tend_inspect` plus generic context-command invocation remains the only creation seam; Tend core gained no Worker-, Reviewer-, or harness-specific endpoint.
- Workers delegates tasks and Reviewers delegates pull-request reviews through context-owned commands, deterministic invocation-stable session IDs, isolated workspace callbacks, and profile-owned launches.
- The shared Pi prompt tells assigned agents to do their own work and use a context's session-creation command only for an explicit user request to create/start/delegate another session.
- Command results expose only the stable `{ sessionId }` management handle, so an idempotent retry after transfer cannot report a stale destination.
- Native Computer Use proved Worker → Worker, Worker → Reviewer, no automatic Reviewer fan-out, and explicit Reviewer → Reviewer delegation; all disposable sessions were archived.
- Sol High and Terra High independently approved the final behavior and simplification with no remaining findings.

### ✓ 7. Agent team management and communication

Tests: 291 Bun tests, 46 native Rust tests, core/UI TypeScript, production UI/sidecar/Tauri builds passing.

- The generic session API accepts one bounded best-effort input and Zellij delivers it with exact shell-free `write-chars` then Enter actions and no retry.
- Authenticated agents receive one strict `tend_manage_session` operation for attributed teammate input, transfer, and archive; context and transport identities stay behind their existing seams.
- PR Babysitters now wakes sessions through the generic session API and contains no Zellij knowledge.
- Native Computer Use proved an attributed teammate prompt and reply, a canvas transfer with the already-open window title updating live, and archive removing both the card and window.
- Fresh Tend Pi sessions use the paper theme and padding with transparent tool-call backgrounds; installed Tend-local resources remain additive to user Pi configuration.
- Sol High and Terra High independently approved the implementation and final UI reconciliation with no actionable findings.

### ✓ 1. Durable PR comment cursor

Tests: examples/contexts/pr-babysitters/pr-babysitters.test.ts — 19 passing; core TypeScript passing.

- Context-owned versioned cursor file keyed by Tend session and PR.
- Same-directory atomic replacement with failed-temp cleanup.
- Replacement pollers retain comments across hot reload/restart.
- Branch switching, missing cursor IDs, wake/archive/write failures, eventual archived cleanup, body exclusion, and live-test isolation are covered.
- Absent-owner cleanup, restorable archived ownership, corrupt/transient read failure, and cleanup-write failure isolation are covered.
- Two independent post-fix reviewers approved; the reviewed source hot-refreshed live and pruned the stale owner to `{}` without manual state editing.

### ✓ 2. Cold-start reconnect deadline

Tests: ui/src/tauri-client.test.ts — 48 passing; UI TypeScript passing.

- Spawned daemons retry against a monotonic three-second readiness deadline; joined daemons retain three attempts.
- A retry scheduled before the deadline receives one final probe even when its wait crosses the boundary, then stops if that probe fails.
- Existing post-snapshot recovery and manual-retry joining remain unchanged.
- Two independent post-fix reviewers approved correctness and simplification.

### ✓ 3. Missing sessions never resurrect

Tests: ui/src/App.test.tsx — 31 passing; native Rust — 41 passing; UI TypeScript, Rust check, and formatting passing.

- Missing cards remain visible as `not running`; native-disabled Open plus a defensive guard prevents new attachment surfaces.
- A scoped pointer hit-testing rule preserves drag/transfer from the visible card body, and Archive remains independent.
- Native preflight accepts only an exact active Zellij inventory shape; absent, prefix, EXITED, unknown, malformed, command-failed, nonzero, and invalid UTF-8 inputs fail closed before an attach command is built.
- Spawn failure returns only Tend's fixed issue and releases the local attachment reservation for retry.
- Stock Zellij's list→attach TOCTOU remains explicitly outside the guarantee; resurrection serialization/history was preserved.
- Native Computer Use created a disposable worker, stopped its transport, proved disabled Open/no dialog, dragged the missing card across contexts, and verified cleanup; two independent post-fix review tracks approved correctness and simplification.

### ✓ 4. Hidden attachments release native resources

Tests: 42 focused UI tests; 46 native Rust tests; UI TypeScript, Rust check/formatting, and production UI/Tauri builds passing.

- Hidden and minimized surfaces intentionally detach their local PTY client while leaving the Tend session and harness alive; a still-open visible surface reattaches exactly once.
- A serialized, coalescing panel lifecycle prevents obsolete `false → true → false` visibility transitions from briefly reattaching or misreporting termination.
- Native same-ID detach/reattach reservations use checked monotonic tokens so late success/failure cannot consume a replacement reservation.
- Main-window visibility is an explicit narrow native event: close emits hidden before hide, failed hide rolls visibility back, and show emits visible only after show/unminimize succeeds.
- The production frontend capability grants exactly event listen/unlisten and window visibility query—no emit, window mutation, or credential access.
- Native Computer Use proved one child on open, zero after Return while Zellij stayed active, one fresh child on reopen, zero after macOS close while Tend/Zellij stayed alive, one fresh child on show, and zero after explicit surface Close without archive.
- Three independent post-fix review tracks approved correctness, races, simplification, and feature preservation.

## Notes

- Happy-path evidence already proved two exact session wakes, isolated pushes, two real merges, native UI transition from two PR Babysitters sessions to zero, archived persistence, and EXITED Zellij transports.
- Full pre-edge baseline: 215 Bun tests, core/UI TypeScript, and 38 Rust tests pass.
- Do not move Workers or PR Babysitters policy into Tend core.
- Do not add PR-, question-, diff-, or Pi-specific concepts to the canvas/UI model.
- Use Pi Codex subscription only; Terra builds, Sol High and Terra High review.
- The user delegated reasonable product defaults, so AFK slices proceed without pausing for non-material choices.
- Built-in Codex subagents/threads are preferred for routine parallel review and implementation; use Pi when exact model/profile routing is itself required.
- The distributed-orchestrator slices must expose generic identity-aware Tend capabilities. Workers-for-task and Reviewers-for-PR are context policies built on those capabilities, not Tend-core concepts.
