# Brian's Tend setup — reference snapshot

A sanitized source snapshot of Brian's current setup, copied from ai-sharing on
2026-09-13. It lets an agent with only this repository understand the authored
workflow. This is an independent copy, not a live connection to Brian's setup.
The live setup is managed separately; this directory contains only sanitized source.

## Start here

- `stations/workers/`: delegation, managed checkouts, lifecycle, and boards.
- `stations/prs/`: one shared pull-request store, reviews, fixing, and PR list/detail views.
- `stations/shells/`: shell sessions on the Work machine.
- `stations/tunnels/`: local forwarding; a devbox Worker asks for a port through Workers' `requestTunnel`.
- `lib/`: shared workflow policy, process management, GitHub access, and durable state.
- `docs/`: selected workflow and board reference notes.

Station entries and views own the workflow; the shared libraries show how they
compose it. The existing relative `lib` links resolve entirely
inside this snapshot. No link points to ai-sharing or an installed configuration.

## What was sanitized

GitHub owners, organization references, identifiable reviewer handles, Linear
workspace identifiers, SSH aliases, and user home paths use example values.
Workflow names and behavior remain recognizable. Repository origins and absolute
paths are placeholders; configure them before trying to run these stations.

Only selected tracked source files were copied, using their current working-tree
contents. Local receipts, hidden profile state, backups, generated declarations,
old handoff/live-acceptance notes, migration manifests with session IDs, and the
live-work fixture were omitted. The source repository’s test harness is
omitted: it assumes its separate execution environment. The typecheck helper
copies the complete Bun declarations from this repository's dependencies
when checking an installed setup; it maintains no partial Bun API shim.
No credentials, logs, transcripts, or environment
files are included. Secret-pattern and high-entropy checks were reviewed before
committing this snapshot; future refreshes need the same review.

The historical notes describe the source setup and may mention external tooling.
Pi workflow profiles, the `tunnel` helper, authentication, and machine bootstrap
are supplied by that environment and are not bundled here. This directory is for
reference; it does not install or activate anything by being present in Tend.

## Verification

From the Tend repository root:

```sh
bun run check-types:examples
```

Refresh by copying source again and reapplying sanitization. Do not copy runtime
state or unsanitized backups into this repository or its Git history.

Work is the only active configuration. The profile selector and separate Personal
PR implementation were removed; machine, model, and repository dependencies live
in `lib/workflow-profile.ts`. PR state stays in station-owned files, not Tend core.
