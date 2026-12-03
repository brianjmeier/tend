# AG-02 — Run the Workers station on any program the menu offers

ID: AG-02
Status: done
Status was: done (PR #282)
Created: 2026-09-24
Type: task
Priority: follows AG-01 (PR #282); found by the live check of 2026-09-23
Blocked by: none (ticket dependencies)
Spec: [Feature context](../spec.md)

## Problem

The example Workers station (`examples/contexts/brian/contexts/workers/`)
hard-wires `pi()` and teaches it through pi-only `--skill` launch files. So
Workers cannot run on Claude Code, Codex or OpenCode, although PR #282 lets
every conversation switch to them from its Provider menu. The PRs station has
the same shape. In the live check of PR #282 (Claude Code 2.1.280, head
`f7a51d03`), a separate `claude-board` context had to be written because
neither station could host the program.

## Outcome

Workers (and PRs) run on whichever catalog program the context declares, pi
included, and Tend's guidance reaches each program the way PR #282's rulings
require: only through that one launch's arguments or environment (C3), never
a file in the person's provider setup.

## Acceptance criteria

- [x] Workers declares its program from the catalog (`pi()`, `claudeCode()`,
  `codex()`, `opencode()`) rather than naming pi: its `program` setting
  names what new Workers start on (pi by default; an unknown name is
  refused when the station loads), and the machine's catalog carries the
  other three, so a Worker switches to any of them from its Provider menu
  (`worker-program.ts`, `lib/workflow-profile.ts`). Not done: a test that
  drives delegate, answer and desk through a real daemon on one of the
  deterministic fakes. Those flows speak only through `tend.sessions`, and
  no program reaches them. The acceptance world hosts its own lifecycle
  fixture, not this station, so such a test needs that fixture to host the
  Workers tree first.
- [x] The station's pi-only `--skill` guidance reaches the other programs
  through their launch-time mechanism (Claude Code's
  `--append-system-prompt-file`, Codex's `developerInstructions`, OpenCode's
  `OPENCODE_CONFIG_CONTENT` layer), with pi keeping `--skill`
  (`worker-program.test.ts` reads each launch).
- [x] `docs/getting-started.md` says what Workers needs: the program it runs,
  not pi specifically.

## Evidence

The orchestrator's live check of PR #282, check 4 ("a real Claude Code
agent"): "Workers and PRs could not be used: on this branch Workers hard-wires
`pi()` and teaches it through pi-only `--skill` launch files."

## Comments

- 2026-09-23 (PR #282): built. Each of Workers' four skills becomes a section
  of one Markdown source, under the pairing preferences. Claude Code, Codex
  and OpenCode take that source through their own `guidance` option. pi keeps
  its `--skill` files and the gcloud extension. The PRs station runs on the
  profile's program, and its conversations switch the same way, with the
  shipped defaults.
