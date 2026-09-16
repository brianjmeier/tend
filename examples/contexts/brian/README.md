# Brian's Tend setup

The source of Brian's contexts, with example machine and organization names in
place of the real ones. Changes are made here — tests beside the code, a PR on
this repository — and mirrored into the installed configuration (the
`ai-sharing` repository, `brian-setup/tend/`) after they merge, where the real
names are restored. This directory is not what the app runs; the mirror is.

## Start here

- `contexts/workers/`: delegation, managed checkouts, lifecycle, inbox, and boards.
- `contexts/prs/`: one shared pull-request store, reviews, fixing, and PR list/detail views.
- `contexts/shells/`: shell sessions on the Work machine.
- `contexts/tunnels/` and `contexts/tunnel-requests/`: local forwarding and remote requests.
- `lib/`: shared workflow policy, process management, GitHub access, and durable state.
- `docs/`: selected workflow and board reference notes.

Context entries and views own the workflow; the shared libraries show how they
compose it. The existing relative `lib` links resolve entirely
inside this snapshot. No link points to ai-sharing or an installed configuration.

## What was sanitized

GitHub owners, organization references, identifiable reviewer handles, Linear
workspace identifiers, SSH aliases, and user home paths use example values.
Workflow names and behavior remain recognizable. Repository origins and absolute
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

Work is the only active configuration. The profile selector and separate Personal
PR implementation were removed; machine, model, and repository dependencies live
in `lib/workflow-profile.ts`. PR state stays in context-owned files, not Tend core.
