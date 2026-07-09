# Tend product, architecture, and UX audit

Date: 2026-07-09

## Scope and method

This audit covered the current native `dist/Tend.app`, the populated browser demo at `127.0.0.1:5174`, and the implementation/design documents behind the visible flows. No sessions, contexts, monitors, or profiles were created, stopped, resumed, or otherwise mutated. The New context dialog was inspected but not submitted.

The walkthrough covered: board and profile selection, context overview, pane splitting, session terminal, review, docs, monitor controls, and context creation.

## Implementation follow-up

The audit's actionable findings were implemented in parallel and integrated on 2026-07-09:

- The board now renders the locked Fractal attention headline and dense context rollups instead of a blank canvas. The superseded standing-Rail recommendation in the initial audit was corrected after tracing the later Fractal design of record.
- Board-level state no longer preselects the first context; its first click now opens it.
- Offline fallback content is explicitly labeled Demo data and profile location is visible.
- Context creation preserves and reports partial success when scaffolding succeeds but its session cannot start.
- Review now loads a real session snapshot, renders the canonical unified diff, supports hash-scoped line-comment drafts and durable feedback, and sends exact-hash approve/reject decisions. Reject is explicitly destructive and double-confirmed; decisions are disabled for truncated or stale snapshots.
- Rich Docs no longer presents fake content or questions. It remains explicitly unavailable until the validated untrusted-content renderer is ported.
- The React board now owns the live Journal feed across desktop push, serve-mode SSE, and remote polling. Gap recovery replays from the last valid cursor, deliveries are serialized, transient failures retry with bounded backoff, and heartbeat updates fold against the latest board snapshot.
- Profile startup now hydrates a versioned, bounded retained-history suffix before live delivery: up to 200 complete records or 5 MB, ordered oldest-to-newest and anchored at the authoritative cursor. Raced and torn appends continue forward exactly once.
- Desktop feed cleanup now calls an idempotent, generation-scoped native unsubscribe command. Delayed cleanup cannot cancel a replacement subscription and no event begins after cancellation returns.
- Blocked terminals expose their error and offer a safe return path.
- Duplicate Exit was removed, Full became Fullscreen, and Back explains that the session keeps running.
- Empty split panes paint in the correct content row; compact operator controls are at least 36 px.
- Review/Docs and session chrome now respond to pane width so narrow split panes do not overlap.
- A final UI polish pass strengthened the attention hierarchy, balanced context cards, compacted narrow session chrome, constrained blocked-terminal banners, added intentional Review/Docs state cards, and made connection/focus states easier to scan.

Verification: renderer typecheck, 596 Node tests, 58 Bun tests, Cargo check, the production renderer build, 16 focused Rust Journal tests, and the unsubscribe dispatch test passed. The full Rust run reached 224/226 passing; its two serve integration tests could not refresh the newly embedded dispatcher under `~/.pi/tend/bin` because the verification sandbox denies that write and the escalation quota was exhausted. Browser smoke at `http://127.0.0.1:5174` verified board → split Review context → blocked terminal → Review error → Docs safety state with no page errors.

The two prior architecture residuals are now closed. One narrower boundary remains explicit:

- Startup makes no claim about attention older than the bounded retained suffix. Arbitrary-age unresolved attention requires a future materialized projection; the renderer does not perform an unbounded Journal replay or create a second source of truth.

## Product model in plain language

Tend is an operator console for long-running agent workflows.

- A **context** is a durable workflow recipe and home for related work.
- A **session** is one concrete visit to a context, with its own working copy and agent process.
- A **monitor** deterministically checks an external source, deduplicates what it finds, and emits inbox events.
- A **route** turns matching events into actions, often starting or prompting a session.
- The **board** is meant to show all active work and anything waiting for the operator.
- The **session pane** is the focused working surface: terminal first, with review and docs alongside it.
- A **profile** decides where state and execution live: local or over SSH.

## Main user flows

### 1. Orient and triage from the board — weak

The operator selects a profile, scans contexts and their state/counts, and opens or splits a context. The populated demo summarizes 3 contexts, 4 sessions, and 1 scheduler, but the main canvas is mostly empty and no attention queue explains what needs action. In the live profile with 0 sessions, the empty board offers no next step.

There is also a reproducible selection bug: the first context is visually selected while the workspace remains at the board level. Clicking that already-selected context does not fire the radio-group change event, so it cannot be opened with a normal first click.

### 2. Operate a context — mixed

The context view groups new-session creation, current sessions, monitor actions, and board-owned information. This is the strongest current surface because the operator can see the relevant machinery in one place.

The main issues are compressed copy and unclear consequences. `S`, `Run now`, `Watch PRs`, and the branch-only new-session field assume internal knowledge. The UI does not explain that starting a session creates/attaches a working environment, or that `Run now` can discover and dispatch work.

### 3. Work in a session — mixed

Opening a session attaches the agent terminal automatically. The operator can reveal a shell, switch to Review or Docs, enter fullscreen, leave the view without stopping the process, or explicitly stop it behind a confirmation.

The separation between leaving and stopping is good. The visible controls are not: back and `Exit` perform the same action, `Full` is vague, metadata is overpacked and truncated, and a blocked terminal exposes a status but no useful recovery path.

### 4. Review agent work — poor/incomplete

The Review tab presents a credible review layout with summary, sources, files, draft comment, and approve/request-changes/comment decisions. Today it is a static projection: all decisions are hard-coded disabled and the file says `Diff snapshot pending`. There is no explanation that the feature is unavailable or what prerequisite is missing.

### 5. Read docs and answer agent questions — poor/incomplete

The Docs tab presents documents, a file preview, a question form, and a confidence choice. The form looks actionable, but submission is hard-coded disabled with no explanation. This undermines the “agents ask, users answer in place” product promise.

### 6. Create a workflow context — good framing, risky completion semantics

The New context dialog asks for name, intent, and model, then explains that Tend will create a code recipe and open an agent session to interview the operator. This is the clearest explanation of Tend’s workflow model in the current UI.

Implementation is two-phase: recipe scaffold first, session start second. If the session start fails, the client still returns overall success because the context was created. The single `Create & open` action therefore looks atomic even though partial success is expected and needs explicit UI treatment.

### 7. Switch between local and remote work — functional but hidden

Profiles are chosen from the small bottom status bar. Switching changes the command transport centrally and reloads the board. The architecture is sound, but the UI does not strongly explain that the operator has changed both state location and execution location, and an empty profile looks like an unexplained reset.

## Architecture

The visible React application is mostly a projection layer. `App.tsx` composes the sidebar, workspace panes, context overview, and session surfaces. `useTendBoardData` owns board/profile/workspace state and sends all domain commands through `createTendClient`. The client stamps the active transport centrally and sends one identical command envelope either through Tauri IPC or the localhost HTTP bridge. Terminal output returns through Tauri events or browser SSE.

The command contract and domain direction live in `packages/core`; native Rust remains the device/runtime boundary for the webview, PTY, multiplexer, and SSH concerns. Durable product state and context recipes live outside the UI under Tend's state directory and `agent/contexts`.

```mermaid
flowchart LR
  UI[React shell] --> State[Board and pane state]
  State --> Client[Transport-stamped Tend client]
  Client -->|Desktop| IPC[Tauri dispatch]
  Client -->|Serve mode| HTTP[HTTP invoke and SSE]
  IPC --> Contract[Typed command contract]
  HTTP --> Contract
  Contract --> Runtime[Core runtime and native PTY/SSH boundary]
  Runtime --> Store[Durable contexts, sessions, monitors, inbox, journal]
  Runtime -->|terminal events| UI
```

The original reimagine design introduced an append-only Journal, persistent Floor, and attention Rail. The later locked Fractal design deliberately tombstoned the standing Rail: the same attention classifier now feeds a loud board headline, per-context cause rollups, and next-attention routing inside the pane multiplexer. The current React shell has the hierarchy and panes, but its board-level pane does not yet render that headline/rollup projection, which is why the main canvas is so empty.

One architecture document is transitional: `core-package-plan.md` records four parallel implementations as of 2026-07-02 and proposes TypeScript `packages/core` as canonical. The current tree already contains that package and the centralized client, so the plan is useful as rationale, not a guaranteed description of every current boundary.

## Prioritized findings

### High

1. **The first context can be visibly selected but impossible to open on first click.** Board-level state falls back to the first context ID for the radio value, while the pane remains empty. Make “selected context” derive only from context/session screen state, or make context rows invoke open independently from radio value changes.

2. **Review and Docs present false affordances.** They look production-ready but their consequential actions are hard-coded disabled. Gate the surfaces behind an explicit Coming soon/prerequisite state, or wire them to real snapshots and feedback before presenting enabled inputs.

3. **The current React migration omits the locked Fractal attention projection.** The standing Rail is intentionally gone, but its replacement is also missing: the board headline should expose the need-you count/cause breakdown and context rollups should keep blocked asks, failures, and dead letters visible. Port the existing `boardHeadline`/`contextCard` projections into the React board pane rather than resurrecting a Rail.

4. **Pane splitting leaves the primary canvas as a vast visually blank surface in the native light theme.** The reproduced split put the selected context in the narrow secondary pane while the primary pane's grid affordance was effectively invisible. Add a native Porcelain split-pane visual regression test and ensure the empty pane paints an explicit themed surface with useful board content.

5. **Offline fallback data is not clearly synthetic.** When Tauri is unavailable, the app silently seeds a realistic populated board and labels only the small status bar `Offline`. Add a prominent demo/offline banner and disable mutating actions or label them as simulations.

### Medium

6. **Empty states do not help the operator proceed.** The board can be almost entirely blank even when contexts exist. Offer a clear next action: open a context, start a session, or explain why nothing is running.

7. **Terminal failures lack recovery guidance.** A failed attach becomes `blocked`, but the error is not prominent in the tested surface. Show the error, whether the agent is still alive, and actions such as Retry attach, Open shell, or inspect profile connection.

8. **Session navigation duplicates controls and language.** Back and Exit are identical; `Full` and single-letter split/resume labels are opaque. Use one Leave session action, `Fullscreen`, and real split/resume icons or words.

9. **Context creation hides partial success.** Report `Context created; session could not start` as a distinct result and keep the user in the context with a retry action.

10. **Profile switching lacks place and consequence.** Move profile identity into a stronger top-level location and explicitly distinguish Local from SSH, including connection health and state directory/host.

### Accessibility

Strengths: semantic radio groups, tabs, toolbar labels, dialog roles, explicit accessible names, visible focus rings, and corrected theme contrast tokens are all present. Stop is confirmation-gated.

Risks: much of the UI uses 10–12 px type; state is visually compressed into small dots/chips; several icon controls are only 32 px; truncated metadata has no obvious disclosure; disabled controls do not explain why; and the native split-pane theme failure can destroy visual legibility. Keyboard semantics were inspected, but a complete keyboard loop and screen-reader announcement pass were not performed.

## Recommendations in delivery order

1. Fix the selected-context state mismatch and add a regression test.
2. Make Review/Docs honestly unavailable or fully wire their real commands and prerequisites.
3. Port the Journal-powered headline/cause-rollup projection into the React board so waiting work cannot disappear.
4. Fix and snapshot-test Porcelain split panes in the native shell.
5. Add truthful empty/offline/blocked states with recovery actions.
6. Simplify session navigation and expand critical labels/targets.
7. Model context creation as a two-step result with partial-success recovery.

## Evidence

- `01-board-empty.png`: live remote profile with contexts but no sessions and no guided empty state.
- `02-builders-context.png`: native split-pane blank primary-canvas defect.
- `03-demo-board.png`: populated board and offline fallback state.
- `04-build-context.png`: context overview, session creation, monitor controls.
- `05-session-terminal.png`: session terminal and dense action header.
- `06-session-review.png`: inert review surface.
- `07-session-docs.png`: inert docs/question surface.
- `08-new-context-modal.png`: context creation framing.
- `09-implemented-board.png`: implemented Fractal headline, cause rollup, demo banner, and unselected first context.
- `10-implemented-split.png`: implemented board + context split with both panes legible.
- `11-implemented-review.png`: implemented narrow-pane Review unavailable state without overlap.
- `12-implemented-review-live.png`: real Review controls with a clear fail-soft bridge error in the browser demo.
- `13-final-split.png`: final board + context split after the integrated Review and Journal changes.
- `14-polished-board.png`: polished attention headline and balanced context-card hierarchy.
- `16-polished-blocked-session.png`: compact split session with a bounded blocked-terminal recovery banner.
- `17-polished-review.png`: intentional narrow-pane Review error state.
- `18-polished-docs.png`: explicit Docs safety boundary at narrow pane width.

## Limits

The original walkthrough was a product/architecture audit; its implementation follow-up changed the React renderer and shared Journal feed source. The native app bundle was not rebuilt or relaunched after those changes. The native profile had no active sessions, so populated session states came from the repository's browser fallback data. No destructive controls were used. Remote SSH failure recovery, real monitor dispatch, successful live review decisions, and screen-reader output were not exercised.
