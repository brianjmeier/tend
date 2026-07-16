# Tend Next user-story backlog

Status: approved by Brian on 2026-07-10. This is a product-story record; the
current completed-slice ledger is `tmp/tdd-plan-tend-edge-cases.md`.

## Goal

Build the small generic shell defined in
[core-direction.md](core-direction.md). Tend has only three product concepts:
contexts, sessions, and the canvas. The stories below are a backlog, not
implementation slices or one-story-per-checkpoint requirements. Implement
related stories together when that is the simplest coherent change.

## Operating Tend

- [ ] **US-01 — Open the living canvas.** As a local user, I can open the
  packaged macOS app and see the current contexts and sessions from the one
  running Tend daemon.
- [ ] **US-02 — Leave work running.** As a local user, I can close every Tend
  window and later reopen Tend without stopping sessions or starting a second
  daemon.
- [x] **US-03 — Recover truthful state.** As a local user, I can restart or
  recover the daemon and see state rebuilt from context code, the durable
  session registry, Zellij, and adapter reports without duplicate sessions.
- [x] **US-04 — Understand unavailability.** As a local user, I see a safe,
  actionable unavailable state when the daemon, registry, context code, or
  Zellij cannot be read, without raw payloads or private paths.

## Contexts

- [x] **US-05 — Create a context with Tend's guide.** As a local user, I can use
  the top-bar plus control to start a special Tend-aware agent session that
  interviews me, writes a context with a declared stable identity under the
  configured contexts directory, and lets the normal discovery flow add it to
  the canvas.
- [x] **US-06 — Hot-reload a context.** As a context author, I can edit any code
  used by a context and have a successfully built version replace the running
  version without restarting Tend.
- [x] **US-07 — Survive a broken edit.** As a context author, when an edit does
  not build or start, the last working context remains active and its canvas
  region shows the reload error.
- [x] **US-08 — Remove and restore a context safely.** As a context author, I can
  remove context code without stopping its sessions; Tend keeps those sessions
  visible in an unavailable context region, and restoring the same stable
  context identity reactivates it.
- [x] **US-09 — Run arbitrary trusted behavior.** As a context author, my trusted
  TypeScript context can run continuously, on a schedule, in response to an
  event, or on demand using the Tend toolkit and any libraries I choose.

## Sessions

- [x] **US-10 — Create a session.** As context code or an authorized toolkit
  client, I can create an isolated Zellij session running a user-chosen command
  and assign it to exactly one context.
- [x] **US-11 — Transfer a session.** As context code or an authorized toolkit
  client, I can transfer a session to another context atomically; it is never
  controlled by two contexts at once.
- [x] **US-12 — Attach and return.** As a local user, I can open a session inside
  Tend, interact with it, close or hide the attachment without interrupting it,
  and later reattach to the same Zellij session.
- [ ] **US-13 — Use stock stop and exit behavior.** As a local user, I can stop
  or exit through the normal program and Zellij controls without a second Tend
  lifecycle layered on top.
- [x] **US-14 — Archive and close cleanly.** As a local user or toolkit client,
  I can archive a session to remove it from the active canvas, ask its program
  adapter to close while retaining resumable history when supported, and close
  its Zellij session.
- [x] **US-15 — Reconcile external lifecycle changes.** As a local user, I see
  the canvas update when a Tend-managed Zellij session is stopped or disappears
  outside Tend, without requiring a UI refresh.
- [x] **US-16 — Show program activity without coupling.** As a context author, I
  can use an adapter to report optional `running`, `idle`, or
  `requires-attention` activity for the program inside a session, without Tend
  core depending on Pi, Codex CLI, or another program. Agent-authored status
  text is a separate authenticated surface; Tend does not invent a generic
  session-progress model.

## Canvas

- [x] **US-17 — Render contexts consistently.** As a local user, every discovered
  context receives one top-level canvas region and Tend automatically renders
  the sessions controlled by it.
- [x] **US-18 — Let context code add meaning.** As a context author, I can supply
  the context title, status, toolkit-backed actions, and additional supported
  content without rebuilding its session list myself.
- [x] **US-19 — See changes immediately.** As a local user, context reloads,
  toolkit commands, Zellij observations, and adapter reports update the canvas
  through revisioned immutable snapshots without UI rendering querying files
  or external programs.
- [x] **US-20 — Choose a paper canvas direction.** As Brian, I can explore and
  compare visual treatments inspired by the low-fidelity Excalidraw flow, then
  approve a paper-like visual language before production canvas styling is
  locked.
- [ ] **US-21 — Let the canvas draw itself.** As a local user, newly created or
  meaningfully changed contexts, sessions, and actions can reveal themselves
  with restrained paper-and-ink drawing motion. Animation is driven by model
  changes rather than React rerenders, never blocks interaction, and respects
  reduced-motion preferences.
- [x] **US-22 — Keep live sessions recoverable.** As a local user, a missing or
  broken context never makes its controlled live sessions disappear from the
  canvas.

## Shared Tend API

- [x] **US-23 — Use one behavior boundary.** As a context author, agent, or UI
  client, I use the same typed Tend behavior for inspecting, creating,
  transferring, archiving, attaching to, and observing sessions.
- [ ] **US-24 — Call the API efficiently.** As a program running outside the
  daemon, I can use a persistent adapter to the Tend API without spawning a new
  Bun or Node runtime for every call.
- [ ] **US-25 — Change storage without changing Tend.** As a Tend maintainer, I
  can replace the versioned atomic JSON registry with SQLite behind the storage
  interface without changing the centralized model API, toolkit, contexts, or
  canvas contracts.

### Implemented active-canvas extensions

- [x] **Run session programs on an SSH host.** Trusted context code can select a
  literal OpenSSH config alias and remote working directory. Tend keeps its
  local Zellij transport and runs `autossh` into a persistent remote Zellij
  session, while Context Builder lists sanitized aliases and defaults new
  contexts to the one remote machine already used by existing context code.
- [x] **Archive history and restore.** A user explicitly opens the archived
  inventory and restores one session through the existing strict lifecycle
  endpoint; the active canvas changes only through its authoritative snapshot.
- [x] **Find active canvas work.** A labelled local search filters the current
  canvas by generic context titles/IDs and active-session display names/IDs,
  with no daemon, persistence, or agent-specific search contract.

## Personal configuration validation

- [x] **US-26 — Build Brian's setup without product special cases.** As Brian, I
  can implement Workers, PR Babysitters, and PR Reviewers as three user-owned
  contexts, including any GitHub reads or mutations I choose, and transfer a
  worker session to PR Babysitters using only the generic Tend API. Archiving a
  Pi-backed session closes it without deleting Pi history and closes Zellij
  through the same adapter-neutral lifecycle.

This story validates genericity. It does not make GitHub, pull requests,
Workers, Babysitters, or Reviewers into Tend product concepts.

## Locked engineering constraints

- Initial platform: macOS only.
- Initial session transport: Zellij only.
- One single-instance per-user TypeScript/Effect daemon starts at login and
  survives UI closure.
- One centralized typed model library owns the in-memory projection. React
  receives plain immutable snapshots and owns only ephemeral interaction state.
- The first durable store is a versioned JSON registry written atomically. It
  contains stable Tend session/Zellij/context identities, archive state,
  optional display metadata, the validated program-adapter key, and resumable
  archive-cleanup checkpoint metadata; it never contains capabilities,
  transient native attachment resources/reservations, or agent-authored status.
- Context definitions come from disk. Zellij owns lifecycle truth. Optional
  program adapters own program activity and progress. Canvas state is derived.
- Tend has one configured repository path and uses it as the default session
  working directory. An active trusted context may resolve a genuinely new
  session's generic executable, arguments, environment, and absolute working
  directory before Tend persists and starts it. Tend core does not create,
  track, or clean up the workspace selected by that context policy.
- A context's declared identity is stable across directory renames or moves.
  Changing the identity creates a different context and leaves sessions under
  the unavailable old identity recoverable until explicitly transferred.
- Effect is used for real concurrency, typed failures, resources,
  cancellation, schedules, and streams—not plain data transformations.
- Tauri remains limited to the native window, login-daemon lifecycle, and
  embedded session attachment capabilities required by these stories.
- Codex implementation and review agents use ChatGPT authentication with
  `gpt-5.6-sol` at `xhigh`. Pi test agents run only through `scripts/pi-test`.
- No API-key LLM calls, historical Tend inspection, or migration of historical
  records.
- Before asking Brian to test UI behavior, automated checks and packaged smoke
  testing must pass, followed by Computer Use verification.

## Follow-up backlog

- Richer or arbitrary agent-drawn canvas content.
- Tmux and remote session transports.
- Tend-managed workspace inventory and automatic workspace-deletion policy.
  Contexts may already implement their own repository and workspace isolation
  policy.
- Further setup callbacks beyond the current durable context-owned cleanup
  callback.
- Attention-first ordering in Brian's configuration.
- Additional program adapters beyond those needed by the accepted local setup.
