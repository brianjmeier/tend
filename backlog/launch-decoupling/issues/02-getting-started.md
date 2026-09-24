# LD-02 — Desktop getting-started for a stranger

ID: LD-02
Status: ready-for-agent
Type: task
Created: 2026-09-09
Project: [Stations](../../stations/spec.md)
Spec: [Launch decoupling](../spec.md)

## Problem

The only install path in the README starts from a checkout with
`bun run tauri:dev`; onboarding exists only for mobile
(`docs/mobile-first-run.md`). `pi` is an undocumented prerequisite with no
minimum version (`agents/source.ts:185-193`, "No compat layer — upgrade the
pi"). The terminal is a choice between the shipped `zellij` and `tmux`
adapters or the user's own, but the README's scrollback and mouse-mode text
reads as if zellij were required and nothing tells a first-run user to install
one. `README.md:16` says alpha.2 is current while code is alpha.16; Bun pins
disagree between README, `docs/architecture.md:313` and `release.yml`.
`tooling/release/INSTALL.txt` names tmux correctly but the README does not.

## Outcome

A person who has never seen Brian's machine installs Tend from a release,
meets the prerequisites, and reaches a first context and session by following
one page.

## Acceptance criteria

- [ ] A getting-started page: download, prerequisites (pi with a minimum
  version, one terminal multiplexer — zellij ≥ 0.44.1 or tmux — or an authored
  adapter, Bun on a Linux machine if used remotely), first run, first context
  via the shipped Context builder, first remote machine.
- [ ] First run checks for pi and for the context's chosen terminal and says
  what is missing and how to get it, instead of failing at spawn.
- [ ] README version, Bun pins and the terminal sections are corrected; the
  terminal section says the interface is authored and names both adapters.
- [ ] `packages/tend` gets a `package.json` and a one-paragraph stability
  statement ("alpha; exact-build matching; no compat promise"); protocol gets
  a barrel `index.ts`.
- [ ] `docs/agents/issue-tracker.md` names `backlog/` as the ticket home.

## Open questions / prerequisites

Whether a minimum pi version is enforced or only documented depends on the
adapter; document first, enforce when CS-04 lands version ordering.

## Comments

2026-09-09 — Opened from the core stability audit. Brian: "Zellij should not
be a prerequisite already, the SDK should support a terminal interface and we
offered implementations for zellij and tmux but the user can use whatever."
Confirmed in `packages/tend/src/terminals.ts`; this ticket is docs and a
first-run check, not code.

2026-09-16 — Backlog sweep, what the tree already proves for the page (no code changed): `pi` is resolved on `PATH` and spoken in RPC mode (`packages/tend/src/agents.ts`); no adapter reads a pi version, so a minimum can only be documented until something reads one; zellij's floor is `MINIMUM_ZELLIJ_VERSION` = 0.44.1 (`terminals.ts`) and tmux has none; Bun ≥ 1.4.2 is what `build-sidecar.ts` refuses below and what `release.yml` pins, while `README.md:141` still says 1.3.5; SSH hosts are Linux x64 at launch, ARM64 deferred (`.scratch/installation-updates/plan.md`); `tooling/release/INSTALL.txt` already has the per-platform install text. The docs half (page, README corrections, `packages/tend/package.json` + stability paragraph, the protocol barrel, the issue-tracker guide) is one agent slice with `check-deps` and `check-types:core` as its gates — note a barrel that lists itself trips the runtime-cycle check. The first-run `pi`/terminal check is a second slice in the spawn path. Ranked in [launch priorities](../../launch-priorities.md).

2026-09-16 — The first-run check (second criterion) is on
`claude/ld02-first-run-check`: hosting runs a preflight with every
activation — boot and reload — resolving the declared terminal's program
(`attach().argv[0]`) and the agent program's executable on the daemon's
inherited PATH and asking zellij its version; what is missing lands on the
context's frame as `program-missing` with the install sentence the shipped
adapter carries in its own module. Spawn is not gated by it (open question on
the PR). The docs half is PR #228.

2026-09-16, after review — the check asks the launch PATH policy
(`createProgramAdapterPathPolicy`) first and skips the relative entries it
refuses, so a PATH every spawn turns away is the frame's one sentence; a
zellij named by path is asked its version as that file; a path-named program
is reported as the adapter's choice, not with the shipped install copy. The
frame's last sentence now says what hosting does: an unchanged source does
not reload, so an install after the check waits for a changed source or a
daemon restart. Open for Brian: whether reload (or a standing
`program-missing`) should re-run the check on an unchanged source, and
whether a session start should wait on the check's answer.

2026-09-18 — From the Tiago and Nakul calls, adopted into the
[Stations](../../stations/spec.md) project. The page gains a "bring your own
pi" section, Tiago's first practical question (23:20): your tools and
extensions stay; Tend injects its tools and a few skills and never edits your
setup; the chat works without extensions and shows them once CH-04 / CFG-02
land. Name the one accommodation, from Nakul's call: Brian switched off his pi
subagent extension so agents spawn workers instead; it still works if an
agent uses pi's own subagents, the two just overlap. Under ST-03 the page
describes only the stock launch.

2026-09-23 — PR #282 (which carries #233's first-run check) rewrote
`docs/getting-started.md` for the provider rulings: every agent program, pi included, is
optional; a new conversation starts on the context's `agent` and the conversation's Provider
menu switches it; a program not installed or not signed in is a disabled row with its reason;
a spawn that needs a missing program or terminal refuses on that one session with what to
install (C2). The page now has the "Bring your own pi" section this ticket's 2026-09-18
comment asked for (launch-time `--extension` / `--skill` / `--session`, `~/.pi` never
edited, the chat without extensions, the subagent overlap), and a "Bring your own Claude
Code, Codex or OpenCode" paragraph. The terminal check stays at activation; a missing agent
program is no longer on the frame (A8). #233's open questions are answered in
`.scratch/agent-programs/design.md` §9, "2026-09-23 dispositions".
