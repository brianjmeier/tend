# LD-08 — A daemon run from source writes a `tend` launcher that runs

ID: LD-08
Status: needs-triage
Type: bug
Created: 2026-09-23
Spec: [Launch decoupling](../spec.md)

## Problem

A daemon started from the source tree writes the credentialed `tend`
launcher an agent program finds on its `PATH` as `bun --cli …`, which cannot
run: every call fails with "Script not found call". Only the shipped form
(the runtime plus the bundled daemon, from `bun run build:sidecar`) writes a
working launcher. In the first attempt of the live check of PR #282, the
agent spent its whole turn debugging a broken `tend` because the daemon ran
from source. A contributor's source daemon is how most development and every
live check starts, so agents under it cannot reach Tend at all.

## Outcome

A source daemon writes a launcher that runs the CLI from the same tree, so an
agent under it reaches Tend exactly as under the shipped daemon.

## Acceptance criteria

- [ ] A test starts the daemon from source, reads the launcher it wrote and
  runs `tend tools` through it, expecting the tool list.
- [ ] The shipped launcher is unchanged.

## Evidence

The orchestrator's live check of PR #282, check 4, setup: "Why not from
source: a source daemon writes its `tend` launcher as `bun --cli`, which
cannot run ("Script not found call")"; its `attempt1/` is that run.

## Comments
