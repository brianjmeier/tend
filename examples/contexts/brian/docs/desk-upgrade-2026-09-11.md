# Worker desk integration — 2026-09-11

The desk changes from Tend main through `084013f4` are integrated into this
setup. The comparison used the reference snapshot before the PR stack
(`e8daba82`) as the common base, then merged the changed example files into
Brian's current source. This preserves changes made here since the snapshot,
including Worker monitors, PR search/filters, retained-clone controls, the solo
PR detail desk, and PR babysitting.

## What changes

- Opening a Worker from its row, sidebar, palette, or a session link opens the
  same desk. Beside and new-tab placements remain available.
- A fresh desk starts with the conversation. Files and Board can be opened,
  resized, tucked, closed, and reordered. The daemon remembers that arrangement
  per session. The iPad view limits visible peers according to orientation.
- The file region uses the shared editor and path navigation. Agent reveal cues
  remain explicit actions. Sharing selected lines adds a reference to the next
  message; it does not edit the file.
- Cards and file selections can be dragged onto the board. Saved references
  retain their revision; unsaved selections do not claim a saved revision.
- PR-number and filter desks keep this setup's existing team/solo behavior.
  A session key opens that PR lane's conversation in either profile.

`contexts/workers/desk/worker-desk.tsx`, `contexts/workers/desk/desk-arrangement.ts`, `lib/desk-backend.ts`, and
`lib/desk-types.ts` replace the old pairing modules. Standalone Pairing was
already retired here, so no context is added or removed. The unrelated
headless Files and delivery-workflow examples are not installed as new contexts.

The selected Work/Personal profile, machine aliases, repositories, model policy,
state namespaces, and live session identities are preserved. Source updates
require Tend alpha.19 or later, which includes the new kit and remembered-desk
SDK surfaces. Apply the source with that app upgrade.

## Verification commands

From this setup directory, with the Tend checkout and its dependencies present:

```sh
TEND_REPO="$HOME/dev/tend" sh scripts/prs-typecheck.sh
TEND_REPO="$HOME/dev/tend" bun scripts/test.ts
```

Type checking generates the Tend SDK declarations, then vendors the same
checkout's Bun declarations for this setup's FFI and process APIs. It replaces
the partial handwritten Bun shim. The existing linked PR controller keeps its
transfer layout; TypeScript's `rootDirs` models the sibling imports Tend
projects beside that file.

The test runner uses the actual checked-out SDK and fresh processes per test
file, so the existing tests' SDK/React mocks cannot contaminate context-build
or editor tests. It fails if no tests exist or any file fails. It also accepts
specific test-file paths. New desk tests live under `tests/desk/`, outside the
context source directories. The existing profile/transfer tests cover Work,
Personal/Tend, and Personal/Michiadas without changing the installed selection.
