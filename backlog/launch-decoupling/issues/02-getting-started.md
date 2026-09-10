# LD-02 — Desktop getting-started for a stranger

ID: LD-02
Status: ready-for-agent
Type: task
Created: 2026-09-09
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
