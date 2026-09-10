# CH-07 — Print a skill load as its own trace, not a file read

ID: CH-07
Status: done
Type: task
Created: 2026-09-10
Spec: [Chat surface](../spec.md)

## Problem

pi loads a skill by having the agent `read` the skill's `SKILL.md`
(pi `docs/skills.md`). The transcript printed that as an ordinary read row —
file icon, verb `read`, a long `~/.pi/agent/skills/<name>/SKILL.md` path — so
a person scanning the process could not tell "the agent picked up a skill"
from "the agent looked at a file". Other chat interfaces (T3 code among them)
mark skills with their own glyph and the skill's name.

## Outcome

A skill load is a `skill` trace row: package icon, verb `skill`, the skill's
name as the arg. Every other read stays a `read` row.

## Acceptance criteria

- [x] `TraceKind` gains `skill`; the kit draws it with a `package` glyph
  (lucide `Package`, added to the protocol's `ICON_NAMES`).
- [x] A `read` whose path ends in `SKILL.md` renders `data-trace="skill"`
  with the parent directory's name as the arg; a read of any other file —
  including `skills/README.md` — stays `read`.
- [x] Behavior test in `packages/renderer/src/sessions/Transcript.test.tsx`.

## Decisions

- Classification lives in the renderer beside the existing tool-name
  inference (`traceKindOf`), not in the daemon: the daemon still hands over
  an opaque `read`, and Tend recognizes pi's documented convention the way it
  already recognizes `read`/`edit`/`bash` by name. No workflow concept enters
  core.
- The arg is the skill's directory name, not the path; the full path is still
  the file the fold shows when opened, as its output.

## Comments

2026-09-10 — Opened and delivered together at Brian's request.
