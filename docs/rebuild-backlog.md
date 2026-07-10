# Tend Next user-story backlog

Status: approved by Brian on 2026-07-10.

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
- [ ] **US-03 — Recover truthful state.** As a local user, I can restart or
  recover the daemon and see state rebuilt from context code, the durable
  session registry, Zellij, and adapter reports without duplicate sessions.
- [ ] **US-04 — Understand unavailability.** As a local user, I see a safe,
  actionable unavailable state when the daemon, registry, context code, or
  Zellij cannot be read, without raw payloads or private paths.

## Contexts

- [ ] **US-05 — Add a context from code.** As a context author, I can add a
  directory with the conventional TypeScript entry file and a declared stable
  context identity under the configured contexts directory and have that
  context appear automatically on the canvas.
- [ ] **US-06 — Hot-reload a context.** As a context author, I can edit any code
  used by a context and have a successfully built version replace the running
  version without restarting Tend.
- [ ] **US-07 — Survive a broken edit.** As a context author, when an edit does
  not build or start, the last working context remains active and its canvas
  region shows the reload error.
- [ ] **US-08 — Remove and restore a context safely.** As a context author, I can
  remove context code without stopping its sessions; Tend keeps those sessions
  visible in an unavailable context region, and restoring the same stable
  context identity reactivates it.
- [ ] **US-09 — Run arbitrary trusted behavior.** As a context author, my trusted
  TypeScript context can run continuously, on a schedule, in response to an
  event, or on demand using the Tend toolkit and any libraries I choose.

## Sessions

- [ ] **US-10 — Create a session.** As context code or an authorized toolkit
  client, I can create an isolated Zellij session running a user-chosen command
  and assign it to exactly one context.
- [ ] **US-11 — Transfer a session.** As context code or an authorized toolkit
  client, I can transfer a session to another context atomically; it is never
  controlled by two contexts at once.
- [ ] **US-12 — Attach and return.** As a local user, I can open a session inside
  Tend, interact with it, close or hide the attachment without interrupting it,
  and later reattach to the same Zellij session.
- [ ] **US-13 — Use stock stop and exit behavior.** As a local user, I can stop
  or exit through the normal program and Zellij controls without a second Tend
  lifecycle layered on top.
- [ ] **US-14 — Archive without stopping.** As a local user or toolkit client, I
  can archive a session to hide it from the active canvas and later restore it
  while its Zellij session continues running.
- [ ] **US-15 — Reconcile external lifecycle changes.** As a local user, I see
  the canvas update when a Tend-managed Zellij session is stopped or disappears
  outside Tend, without requiring a UI refresh.
- [ ] **US-16 — Show program activity without coupling.** As a context author, I
  can use an adapter to report optional `idle`, `working`, `waiting`, `complete`,
  or `error` activity plus display text or progress for the program inside a
  session, without Tend core depending on Pi, Codex CLI, or another program.

## Canvas

- [ ] **US-17 — Render contexts consistently.** As a local user, every discovered
  context receives one top-level canvas region and Tend automatically renders
  the sessions controlled by it.
- [ ] **US-18 — Let context code add meaning.** As a context author, I can supply
  the context title, status, toolkit-backed actions, and additional supported
  content without rebuilding its session list myself.
- [ ] **US-19 — See changes immediately.** As a local user, context reloads,
  toolkit commands, Zellij observations, and adapter reports update the canvas
  through revisioned immutable snapshots without UI rendering querying files
  or external programs.
- [ ] **US-20 — Keep live sessions recoverable.** As a local user, a missing or
  broken context never makes its controlled live sessions disappear from the
  canvas.

## Shared Tend API

- [ ] **US-21 — Use one behavior boundary.** As a context author, agent, or UI
  client, I use the same typed Tend behavior for inspecting, creating,
  transferring, archiving, attaching to, and observing sessions.
- [ ] **US-22 — Call the API efficiently.** As a program running outside the
  daemon, I can use a persistent adapter to the Tend API without spawning a new
  Bun or Node runtime for every call.
- [ ] **US-23 — Change storage without changing Tend.** As a Tend maintainer, I
  can replace the versioned atomic JSON registry with SQLite behind the storage
  interface without changing the centralized model API, toolkit, contexts, or
  canvas contracts.

## Personal configuration validation

- [ ] **US-24 — Build Brian's setup without product special cases.** As Brian, I
  can implement Workers, PR Babysitters, and PR Reviewers as three user-owned
  contexts, including any GitHub reads or mutations I choose, and transfer a
  worker session to PR Babysitters using only the generic Tend API.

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
  contains only stable Tend session identity, Zellij identity, controlling
  context identity, and archive state.
- Context definitions come from disk. Zellij owns lifecycle truth. Optional
  program adapters own program activity and progress. Canvas state is derived.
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
- Attention-first ordering in Brian's configuration.
- Additional program adapters beyond those needed by the accepted local setup.
