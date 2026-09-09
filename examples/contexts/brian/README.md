# Brian's Tend setup — reference snapshot

A sanitized source snapshot of Brian's current setup, copied from ai-sharing on
2026-09-09. It lets an agent with only this repository understand the authored
workflow. This is an independent copy, not a live connection to Brian's setup.
The original setup and installed configuration are unchanged.

## Start here

- `contexts/workers/`: delegation, managed checkouts, lifecycle, inbox, and boards.
- `contexts/prs/`: pull-request discovery, reviews, fixing, and the personal solo flow.
- `contexts/profile/`: selection and explicit application of Work/Personal profiles.
- `contexts/shells/`: shell sessions using the selected profile.
- `contexts/tunnels/` and `contexts/tunnel-requests/`: local forwarding and remote requests.
- `contexts/pairing/`: local files, board, and chat preview.
- `lib/`: shared workflow policy, process management, GitHub access, and durable state.
- `configuration/selection.json`: the selection at copy time (Personal / Tend).
- `docs/`: selected workflow and board reference notes.

Context entries and views own the workflow; the shared libraries show how they
compose it. The existing relative `lib` and `profile` links resolve entirely
inside this snapshot. No link points to ai-sharing or an installed configuration.

## What was sanitized

GitHub owners, organization references, identifiable reviewer handles, Linear
workspace identifiers, SSH aliases, and user home paths use example values.
Workflow names and behavior remain recognizable. The profile CLI uses explicit
control-flow narrowing to satisfy this repository’s TypeScript checks. Repository origins and absolute
paths are placeholders; configure them before trying to run these contexts.

Only selected tracked source files were copied, using their current working-tree
contents. Local receipts, hidden profile state, backups, generated declarations,
old handoff/live-acceptance notes, migration manifests with session IDs, and the
live-work fixture were omitted. The source repository’s test harness and minimal
Bun type shim are also omitted: they assume its separate execution/type environment,
while this repository already supplies Bun types. No credentials, logs, transcripts, or environment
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
