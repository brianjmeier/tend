# Tend next work handoff

## Objective

Continue Tend from verified current behavior without deleting capabilities in the
name of simplification. Mutable session naming, agent-authored status, the durable
artifact protocol, its trusted renderer, and typed interactions are complete. The
next product work is to deepen the fixed artifact kit and authoring ergonomics
without replacing that generic seam with feature-specific UI. Keep the product
centered on contexts, sessions, and the canvas, with the UI acting as an expressive
surface through which agents can communicate with the user.

## Canonical checkout

- Repository: `/Users/brianmeier/dev/michiadas/tend`
- Branch: `main`
- Current committed head before the deep UI refactor:
  `08ac7c74 fix(tend): harden session fitting and settings recovery`.
- The current uncommitted diff applies the three accepted deep refactors from
  the UI/architecture audit: a session-mutation coordinator, a strict daemon
  RPC adapter, and an attachment-window manager. It also contains their TDD
  characterizations, two fixes discovered during extraction, the final
  reviewer simplification, and this updated decision ledger. Do not resurrect
  older worktree binaries during QA.
- Recent rendering work:
  - `aea856ad fix(tend): fit and retheme live sessions`
  - `fe0e9235 feat(tend): add persisted dark appearance`
  - `e4167660 fix(tend): align top bar actions`

Read these before changing behavior:

1. `docs/core-direction.md` — current product and architecture truth.
2. `tmp/tdd-plan-tend-edge-cases.md` — the most current implementation ledger.
3. `docs/examples/brian-pr-setup.md` — personal Workers/Reviewers/Babysitters
   policy, explicitly not Tend core.
4. `docs/ui-design-lock.md` — useful visual baseline, but its placement of the
   canvas plus is stale; the current approved UI places both plus and Settings in
   the top bar with the same treatment.
5. `docs/rebuild-backlog.md` and `tmp/tdd-plan-tend-production.md` — historical
   inputs whose checkboxes no longer reflect all implemented work.

## Session display-name foundation

Session display names are now implemented end to end as optional durable
metadata. The stable Tend session ID, Zellij identity, attachment identity,
capability identity, workspace identity, React key, and mutation lookup remain
immutable. Users rename from the session card; authenticated agents use the
generic `set-display-name` session action for themselves or a teammate.

The version-one registry remains backward compatible, all daemon/native/canvas
decoders remain strict, and successful changes publish through the authoritative
canvas snapshot path. Open attachment titles reconcile from those snapshots.
There is intentionally no optimistic client snapshot or separate syncing state.

## Verified capability ledger

| Capability | Status | Evidence / boundary |
| --- | --- | --- |
| Context Builder creates trusted TypeScript contexts | Complete | Dedicated Builder agent and safe endpoint; context files hot refresh. |
| Context hot refresh | Complete | Candidate validation/staging, last-good behavior, stable context identity, and support-file watching exist. |
| Context-controlled session creation callback | Complete | `ContextDefinition.onSessionCreate` resolves executable, args, env, and cwd before persistence/start. Workers and Reviewers use it. |
| Isolated Workers sessions | Complete | `create-task` creates a randomized, tracked, isolated shallow-clone workspace through context-owned policy. |
| Isolated Reviewers sessions | Complete | `create-review` accepts a PR reference and creates an isolated review workspace through context-owned policy. |
| Agents can create another Worker/Reviewer session | Complete | Agents inspect the catalog and invoke typed context-owned commands. Tend core does not hard-code Worker or Reviewer concepts. |
| PR Babysitters reacts to human comments | Complete in code and recorded acceptance | Durable context-owned cursors, exact-session wake input, bot filtering, and retry/error cases are covered. `tmp/tdd-plan-tend-edge-cases.md` records native proof of two exact wakes and two real merges; the proof media itself is not indexed in this repo. |
| PR Babysitters auto-archives merged PR sessions | Complete | Context uses generic archive control; tests cover merge, stalls, archive failures, and cursor durability. |
| Agent team management | Complete for current vocabulary | Authenticated agents can inspect teammates, set self/teammate display names, send best-effort input, transfer, archive, and invoke context commands. Input is intentionally not durable or acknowledged. |
| Derived session activity | Complete | Harness-neutral `running`, `idle`, and `requires-attention` are separate from lifecycle and agent-authored task status. |
| Automatic local-service recovery | Complete | Bounded cold-start and stream reconnection retry behavior exists; manual retry coalesces with recovery. |
| Pi configuration isolation | Complete | Tend adds its own profile/extensions without removing user extensions or changing Pi's global configuration. Credentials stay out of the frontend. |
| Pi personal subscription profile | Complete for current build policy | Uses Pi's Codex subscription path. Do not use Vertex or API keys while building this personal setup. |
| Alternate harness architecture | Complete for one proven second adapter | The `minimal-line` adapter proves launch, input, activity, exact adapter close, durable restore, and archive after transfer without making Pi a canvas concept. |
| Context-authored canvas presentation | Limited but complete as designed | One status, short text blocks, and labelled actions. This is deliberately bounded and is not the requested arbitrary agent rendering system. |
| Session rendering accessibility | Complete for reported issues | Light/dark paper themes, natural fit, padding, no persisted Zellij frames, and a stateful attachment-seam sanitizer that removes background SGR while preserving foreground and other terminal behavior. The parser owns its state behind a small `reset`/`write` module seam; the attachment controller remains lifecycle-only. The exact Builder replay contains indexed green `48;5;22`; the sanitizer removes every background sequence from it. Final proof lives under `~/.codex/visualizations/.../tend-final-acceptance-2026-07-16/`. |
| Top-bar plus and Settings cleanup | Complete | Both actions are grouped in the top bar and share the same color/treatment. |
| Session display name | Complete | Optional bounded durable metadata crosses registry/model/daemon/native/UI/agent seams without mutating stable identity; authoritative snapshots reconcile cards and open windows. |
| Agent-authored task/progress/status | Complete | Authenticated agents can author or clear one bounded self-owned ephemeral `agentStatus`. It is published separately from durable display names and harness activity, resets on missing/archive/restart, and has no enum or history. |
| Generic agent-rendered UI | Complete for the durable protocol, trusted renderer, and typed interaction return path | Versioned session-owned artifacts persist by `(sessionId, artifactId)`, enforce expected revisions, archive read-only, and expose only an authenticated own-session Pi capability. Bounded canvas summaries, lazy strict document fetches, per-session unseen/chooser state, the fixed React catalog, local form state, and explicit typed action dispatch to the owning session are complete. |
| Guaranteed cleanup callback | Complete | Contexts may opt into durable `onSessionCleanup`; archive checkpoints exact program close, Zellij close, and cleanup so a restart resumes only unfinished work. |
| Archived-session restore and Context Builder recovery | Complete | The UI reads the existing archived inventory only on request, restores through the strict existing endpoint, and keeps the canvas snapshot-authoritative. A deliberately closed Context Builder attachment can be resumed through its idempotent start endpoint. |
| Canvas search | Complete | An accessible local search projects the current authoritative snapshot over generic context titles/IDs and active session display names/IDs; it has no daemon, persistence, or agent-specific contract. |
| Built-in stock contexts | Intentionally absent | Workers, Reviewers, and PR Babysitters are optional installable examples/personal configuration, not hard-coded defaults. |

## Final acceptance — 2026-07-16

- Terminal background neutralization passes 17 focused tests / 22 expectations;
  the full repository passes 393 tests / 1,396 expectations plus core/UI
  typechecks, production sidecar/Tauri build, and `git diff --check`.
- The exact 63,834-byte Context Builder replay contains indexed green
  `ESC[48;5;22m`; the production sanitizer emits 58,714 bytes with zero
  background SGR sequences. Split chunks, malformed input, overflow, resync,
  and attachment-generation reset are covered.
- The stateful ANSI parser lives in `ui/src/ansi-background-sanitizer.ts` behind
  `reset`/`write`. `terminal-attachment.ts` now owns only attachment lifecycle.
- Clean canonical-process Computer Use proof in both appearances:
  `/Users/brianmeier/.codex/visualizations/2026/07/14/019f6287-b4d6-7cf1-bd92-d6ba5afa4c98/tend-final-acceptance-2026-07-16/builder-recovered-dark.png`
  and `builder-recovered-light.png`. Both show readable padding, no green
  background, no terminal frame, and full-screen scaling. Workers remains at 8;
  the saved user appearance is Light.
- Exactly Sol High `019f6809-4520-70a3-b6a0-43559804834b` and Terra High
  `019f6809-466a-70b0-8df2-1f23002c668b` returned final code/simplification
  PASS after the malformed-overflow fix and approved the parser extraction as a
  genuine locality improvement. Their final screenshot verdict is recorded in
  their same persistent review threads.

### Post-goal reliability and UI audit

- A delayed native terminal attach now coalesces and serially drains the latest
  requested dimensions before publishing `ready`. Attach, input, and resize
  failures capture generation plus attachment ID, so a stale rejection cannot
  poison a replacement attachment.
- Settings now has explicit idle/pending/failed save phases, fixed safe failure
  copy, retry without draft loss, no duplicate submission or reopen race, and a
  full-viewport modal layer above the app bar, sessions, and agent artifacts.
  The visible error copy is the alert's accessible content.
- TDD red proof captured all three original defects: discarded/parallel connect
  resize, stale resize failure after reattach, and Settings reopening during a
  pending save. Focused green proof is 70 tests / 269 expectations.
- Final gates pass 398 Bun tests / 1,415 expectations, 49 Rust tests, core/UI
  typechecks, Rust formatting, the production sidecar/Tauri bundle, and
  `git diff --check`.
- The exact final packaged build has Computer Use proof at
  `/Users/brianmeier/.codex/visualizations/2026/07/14/019f6287-b4d6-7cf1-bd92-d6ba5afa4c98/tend-post-goal-audit-2026-07-16/`:
  `session-light-fullscreen.jpeg`, `session-dark-fullscreen.jpeg`, and
  `settings-over-live-session-light.jpeg`. Both sessions use the full width,
  retain padding/footer, and have no green background or crop. Settings covers
  the full app while the live session remains intact behind it.
- OpenCode's original no-output failure was a global tool-loader bug, not GLM:
  `/Users/brianmeier/dev/ai-sharing/brian-setup/opencode/tools/pr-tools.ts`
  imported Bun's `$` inside a Node loader. A runtime-neutral `execFile` fix made
  OpenCode Go answer. The advisory review then used only
  `opencode-go/glm-5.2 --variant max`, as required. Full suggestions and
  decisions are in `tmp/tend-ui-architecture-audit.md`; its final post-fix
  verdict was safe to commit with no blocker.
- Sol High and Terra High independently returned final code, simplification,
  trust-boundary, and exact-screenshot PASS. Both identify modal initial focus,
  focus containment/restoration, and stronger behavioral stacking coverage as
  non-blocking follow-up work.

### Deep UI refactor acceptance — 2026-07-16

- Audit slices S1, S2, and S3 are applied. They are responsibility extractions,
  not feature deletions:
  - S2's `useSessionMutationCoordinator` owns archive/transfer locks, mutation
    phases, authoritative snapshot confirmation, retry intent, and fixed error
    fallback. Its narrow surface is `mutations`, `archive({ sessionId })`,
    `transfer({ sessionId, toContextId })`, `retry(sessionId)`, and
    `isLocked(sessionId)`. Drag candidates and visuals still retain their
    distinct `sourceContextId` for destination eligibility.
  - S3's `createDaemonRpc(invoke).request(spec, decode)` owns request encoding,
    native invocation containment, strict response-envelope decoding, typed
    daemon errors, and domain decoding. `tauri-client.ts` remains the typed
    Tend-client policy adapter.
  - S1's `AttachmentWindowManager` owns window models, placement and dedupe,
    z-order, pointer movement and bounds, geometry, maximize/minimize, explicit
    and native close, and snapshot reconciliation. The parent exposes one
    `open({ attachmentId, title, contextTitle?, retention })` handle and one
    `onClosed` event. Generic `canvas` versus `independent` retention keeps
    Context Builder policy outside the manager.
- `App.tsx` moved from 1,712 to 1,595 lines after the mutation coordinator and
  then to 1,347 after the window manager. `tauri-client.ts` moved from 1,132 to
  933 lines; the daemon RPC extraction is net +2 production lines because it
  makes the trust boundary explicit rather than merely compressing it.
- TDD found and fixed two correctness defects while preserving behavior: typed
  `TendMutationError` failures from daemon GETs were being replaced with a
  generic daemon-unavailable error, and two same-tick attachment close signals
  could notify the parent twice. Snapshot-driven removal deliberately does not
  emit an explicit-close event.
- Final gates pass 420 Bun tests / 1,483 expectations, 49 Rust tests, core/UI
  typechecks, Rust formatting, production sidecar and Tauri builds, and
  `git diff --check`.
- Canonical Computer Use proof is retained at
  `/Users/brianmeier/.codex/visualizations/2026/07/14/019f6287-b4d6-7cf1-bd92-d6ba5afa4c98/tend-refactor-qc-2026-07-16/`.
  The exact final package frames are `final-session-maximized-light.png` and
  `final-context-builder-close-resume-light.png`.
- Terra High returned PASS. Sol High returned PASS after its one non-blocking
  simplification was applied: mutation intents no longer carry the unused
  `sourceContextId`; retries need only the session ID and transfer destination.
- One preexisting race remains deliberately deferred: an authoritative snapshot
  can arrive before the mutation promise resolves, leaving the coordinator in
  `awaiting-snapshot` until a later snapshot. It was not introduced by these
  moves and needs a separate behavioral decision and TDD slice.

## Remaining product work, ordered

### 1. Session metadata foundation — complete

Mutable display names are complete across core model, backward-compatible
registry persistence, daemon/native clients, the user affordance, canvas/title
reconciliation, and authenticated agent control. The field remains separate
from later agent-authored meaning.

Evidence:

- Full gates: 322 Bun tests / 1,142 expectations; core and UI typechecks;
  production Vite build; `git diff --check`.
- Sol High `019f6809-4520-70a3-b6a0-43559804834b` and Terra High
  `019f6809-466a-70b0-8df2-1f23002c668b` both returned PASS after their
  concurrency and tool-schema findings were fixed.
- Computer Use proof:
  `/Users/brianmeier/.codex/visualizations/2026/07/14/019f6287-b4d6-7cf1-bd92-d6ba5afa4c98/tend-display-name/`
  (`display-name-light.png`, `display-name-edit-light.png`,
  `display-name-dark.png`, `display-name-edit-dark.png`).

### 2. Generic agent-rendered UI architecture — foundation complete

This remains a central Tend capability, not optional polish. The generic durable
protocol, isolated ownership, trusted fixed React catalog, discovery/chooser UX,
and typed interaction return path are complete. The remaining work is depth and
authoring ergonomics, not a second architecture or feature-specific endpoint.

The desired direction is a fixed, reliable, rich component kit—potentially MDX
with a shadcn-like vocabulary—rather than agents writing arbitrary HTML. The
mechanism must remain generic: questions, options, diffs, plans, demos, progress,
and novel artifacts should all be expressions of the same rendering primitive,
not separate Tend product concepts.

Open product questions to resolve with reasonable defaults and adversarial review:

- one isolated render/document stream per session;
- how the canvas indicates a new render without overwhelming the user;
- how the user chooses which session artifact to open;
- concurrency and replacement/version rules when agents render simultaneously;
- richer fixed-kit composition and an agent-friendly MDX-like authoring layer;
- how much artifact history the user should see beyond retained revisions;
- keeping credentials and privileged native APIs unavailable to rendered UI;
- allowing contexts and agents to influence the UI without coupling the core to
  PRs, questions, diffs, or any one harness.

#### Tracer A — complete

The durable protocol and ownership seam is implemented without introducing a
catalog or executable render format. A strict version-one document uses flat,
stable component IDs, requires all root/child references to resolve, and permits
only bounded JSON properties/data. Artifacts are isolated by
`(sessionId, artifactId)`, use serialized `expectedRevision` writes, retain their
last revision after archival, and become read-only once archived.

The private atomic JSON store survives restart, fails closed on non-regular or
non-`0600` existing files, recovers a rename-committed/directory-fsync-uncertain
write by reloading disk state, and derives a one-to-one path from the session
registry. Per-session serialized inspection is bounded below the Pi wire limit.
The authenticated agent route derives ownership only from the capability; no
request can select another session. Pi's Tend-local extension remains additive
and uses the Codex subscription profile.

Evidence:

- TDD covered composite identity, stale revision conflicts, archive retention,
  restart persistence, strict graph/JSON validation, uncertain commits, private
  store loading, cumulative wire bounds, cross-session denial, archived-session
  mutation denial, exact daemon/wire bodies, and Pi schema parity.
- Full gates: 333 Bun tests / 1,188 expectations; core and UI typechecks;
  production Vite build; sidecar build; `git diff --check`.
- Sol High `019f6809-4520-70a3-b6a0-43559804834b` and Terra High
  `019f6809-466a-70b0-8df2-1f23002c668b` both returned PASS after their
  persistence, resource-bound, graph-integrity, path, permission, and schema
  findings were fixed.
- No Computer Use proof is required for tracer A because it introduces no
  visible behavior. Tracer B is the first visible artifact slice.

#### Tracer B — complete

The visible surface publishes only bounded artifact summaries in canvas
snapshots and fetches strict full documents on demand. Each session owns its
own unseen count and chooser; Tend never opens or replaces the canvas on an
agent's behalf. The trusted React catalog renders generic layout, prose,
callout, code, table, list, metric, chart, image, and diagram primitives with
theme tokens. Unknown or malformed kinds receive a local safe fallback; no raw
HTML, JavaScript, credentials, or native capability enters the surface.

The renderer bounds every render attempt across the whole document, including
cycles, deep paths, repeated shared children, and duplicated back-edges. Panel
selection stores only stable session/artifact identities and derives current
titles and summaries from authoritative snapshots, so renames and removals
reconcile without a client snapshot fork.

Evidence:

- TDD covered summary-only publication, strict lazy fetch, per-session unseen
  isolation, no automatic opening, unknown-kind fallback, accessible labels,
  rename reconciliation, strict nested JSON keys, shared-child expansion, and
  duplicated back-edge exhaustion.
- Full gates: 347 Bun tests / 1,234 expectations; 49 Rust tests; core and UI
  typechecks; production Vite build; `git diff --check`.
- Sol High `019f6809-4520-70a3-b6a0-43559804834b` and Terra High
  `019f6809-466a-70b0-8df2-1f23002c668b` both returned PASS after their render
  budget, authoritative-title, and strict decoder findings were fixed.
- Computer Use proved light/dark no-auto-open behavior, isolated unseen counts,
  keyboard-addressable chooser/close controls, the trusted catalog, and the
  unknown-kind fallback. Retained screenshots:
  `/Users/brianmeier/.codex/visualizations/2026/07/15/019f67ec-fee0-7f70-a1c5-ebbb351f6c8d/tend-artifacts/`.

#### Tracer C — complete

The fixed catalog now supports generic text, select, checkbox, and button
controls. Form values stay local until an explicit button dispatches one exact
`{ artifactId, artifactRevision, componentId, actionId, data }` envelope. The
session identity comes only from the open artifact panel and daemon path; it is
not accepted in the body. The server validates the current active artifact,
revision, component, and action, then holds the artifact serializer through the
existing exact-session input delivery so a concurrent artifact update cannot
overtake validation. Interactions remain best effort and have no durable history
or automatic retry.

The interaction payload is strictly bounded below the session-input ceiling and
rejects every literal code point the single-line session transport cannot carry.
The native bridge and client remain exact. A stale revision preserves Tend's
decoded safe reopen guidance, while all controls remain disabled for the one
pending dispatch so success cannot describe later unsent edits. The mixed visual
fixture proves plan/prose, code, table, and form controls without adding
question-, PR-, or diff-specific concepts to core.

Evidence:

- TDD covered the exact bounded envelope, owner/revision/component/action
  validation, cross-session denial, atomic validate-through-deliver ordering,
  session-input compatibility, strict daemon/native/client routing, local form
  state, explicit dispatch, pending immutability, and exact 409 guidance.
- Full gates: 355 Bun tests / 1,273 expectations; 49 Rust tests; core and UI
  typechecks; production Vite build; Rust formatting; `git diff --check`.
- Sol High `019f6809-4520-70a3-b6a0-43559804834b` and Terra High
  `019f6809-466a-70b0-8df2-1f23002c668b` both returned PASS after their
  concurrency, transport-compatibility, error-copy, and pending-state findings
  were fixed.
- Computer Use proved the complete explicit interaction flow, mixed catalog,
  labelled controls, local edits before dispatch, success status, and clean
  light/dark rendering. Retained screenshots:
  `/Users/brianmeier/.codex/visualizations/2026/07/15/019f67ec-fee0-7f70-a1c5-ebbb351f6c8d/tend-artifact-interactions/`.
  The Mac relocked before a separate post-fix pending-state screenshot could be
  retained despite independent retries; the focused DOM/accessibility regression
  proves every form control and action is disabled while the dispatch is pending.

### 3. Agent-authored session meaning — complete

Authenticated agents can publish or clear one bounded trimmed single-line
`agentStatus` for their own capability-derived session. It is runtime-only,
never written to the durable registry, and resets on missing lifecycle,
archive/restore, or daemon restart. Active transfers retain it. Canvas snapshots
and team inspection expose it independently from durable `displayName` and
harness-derived activity; there is no enum, percentage, workflow state machine,
or history.

The Pi tool cannot select a target session and locally mirrors the daemon's
UTF-16 length, UTF-8 byte, trim, and control-character rules before dispatch.
The paper session card displays the status without replacing lifecycle/activity
truth, and references it as the open control's accessible description while
keeping the stable labelled identity as the accessible name.

Evidence:

- Full gates: 362 Bun tests / 1,309 expectations; 49 Rust tests; core and UI
  typechecks; production Vite build; Rust formatting; `git diff --check`.
- Sol High `019f6809-4520-70a3-b6a0-43559804834b` and Terra High
  `019f6809-466a-70b0-8df2-1f23002c668b` both returned PASS after their
  accessibility and Pi Unicode-parity findings were fixed by TDD.
- Computer Use light/dark proof:
  `/Users/brianmeier/.codex/visualizations/2026/07/15/019f67ec-fee0-7f70-a1c5-ebbb351f6c8d/tend-agent-status/`.

### 4. Adapter and lifecycle completeness

- **Adapter and cleanup tracer — complete.** `SessionLaunch.adapterKey` is
  durable and validated against configured adapters; a configured default
  migrates legacy records. `examples/program-adapters/minimal-line` proves the
  non-Pi seam through launch, exact input routing, activity, transfer, archive,
  restore, and exact adapter close. A context can opt into
  `onSessionCleanup`; its original ownership is recorded at creation, survives
  transfer, and runs only after exact adapter and Zellij close. Durable archive
  checkpoints resume after restart without repeating completed closes; unknown
  adapters fail before side effects and cleanup failure/interruption publishes
  the visible transport removal exactly once.
- TDD added focused registry, session-service, runtime, and native-client
  coverage. The delegated slice reported 174/174 focused tests (532
  expectations), full Bun 374/374 (1,359 expectations), 49 Rust tests,
  core/UI typechecks, production build, `cargo fmt`, and `git diff --check`.
  Takeover verification reran the present focused set (173 tests / 526
  expectations), core/UI typechecks, and 49 Rust tests successfully; the two
  UDS fixtures require the unsandboxed test environment.
- Exactly Sol High `019f6809-4520-70a3-b6a0-43559804834b` and Terra High
  `019f6809-466a-70b0-8df2-1f23002c668b` returned final PASS after the
  interruption-revision correction.
- The final acceptance directory contains the archive/restore evidence gathered
  through the canonical app:
  `/Users/brianmeier/.codex/visualizations/2026/07/14/019f6287-b4d6-7cf1-bd92-d6ba5afa4c98/tend-final-acceptance-2026-07-16/`.
- **Restore/recovery and search — complete.** Archived inventory is explicitly
  requested and strictly decoded, restore is explicit, and the drawer's single
  request generation rejects late inventory/restore continuations after close
  or a newer request. The Context Builder's detached attachment recovery uses
  its existing idempotent start seam. Canvas search is a local, case-insensitive
  projection over context and active-session labels/IDs: a matching context
  retains all its sessions, while a session match retains just that session's
  context. Search leaves the daemon snapshot, lifecycle reconciliation,
  attachments, mutations, and artifacts untouched; its empty result is a
  labelled status.
- TDD began with the missing accessible search control, then covered
  case-insensitive session filtering and reset, context matches retaining their
  active sessions, and the announced empty state. The preceding restore slice
  has regressions for closing before inventory resolves, a newer inventory
  response superseding an older response, and closing while restore is pending.
- Full gates after search: 382 Bun tests / 1,385 expectations, 49 Rust tests,
  core/UI typechecks, production Vite build, Rust formatting, and clean diff.
  Exactly Sol High `019f6809-4520-70a3-b6a0-43559804834b` and Terra High
  `019f6809-466a-70b0-8df2-1f23002c668b` returned PASS on the search diff.
- Computer Use proof for archive inventory, restore, Builder recovery, and search
  in both appearances is retained in the same final-acceptance directory.
- Paper reveal motion remains unfinished. Reduced-motion work was explicitly
  deprioritized; do not let it displace functional agent/UI work.

### 5. Documentation reconciliation — complete for this goal

This handoff and `tmp/tdd-plan-tend-edge-cases.md` are the current capability and
acceptance ledgers. `docs/ui-design-lock.md`, `docs/rebuild-backlog.md`, and the
older production plan remain historical inputs; their stale checkboxes were not
rewritten because that would erase decision history. Future work should update
this handoff and the edge-case ledger instead of inferring state from them.

## Execution and review constraints

- Think first, keep changes surgical, and simplify without removing features.
- The UI's agent-controlled expressivity is a key product motivation. Preserve
  the sketch-like paper style and leaf identity.
- Use TDD for each new slice and run focused tests before full gates.
- Use exactly two independent reviewers after each meaningful slice:
  - Sol High: correctness and aggressive simplification without feature loss.
  - Terra High: permission boundary plus correctness/simplification review.
- Use Pi's Codex subscription/subagent setup for Tend work. Never introduce
  Vertex or API-key configuration during this personal build.
- Tend-local Pi extensions must be additive to the user's existing extensions;
  never modify global Pi behavior to make Tend work.
- Record Computer Use evidence for visible behavior. Keep proof paths or attach
  screenshots so later sessions can audit claims.
- If a product question is non-blocking, write it down, choose a conservative
  generic default, and continue. Use a researcher subagent when external design
  precedent materially affects the choice.

## Suggested next-session plan

1. Load `resume`, `tdd`, `test-writing`, `frontend-design`, and
   `computer-use`; use `research-workflow` when revisiting Agent Native or an
   MDX-like authoring layer.
2. Add canonical machine-readable artifact-kit help shared by agent tool
   descriptions and documentation; do not add question-, diff-, PR-, or
   harness-specific UI APIs.
3. Give Settings a complete keyboard modal contract (initial focus, contained
   Tab order, focus restoration) using the smallest reliable primitive.
4. Consider concise user-facing Tend tool-call summaries while retaining exact
   JSON for the model; treat this as Pi presentation, not a new core protocol.
5. Consider paper reveal motion only after the functional artifact slice; reduced
   motion remains explicitly deprioritized.
6. Keep each slice independently tested, reviewed only by the same Sol High
   and Terra High threads, and visually proven where visible.
