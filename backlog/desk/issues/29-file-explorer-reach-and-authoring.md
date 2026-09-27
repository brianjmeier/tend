# DK-29 — The Worker file explorer reaches paths and creates and renames entries

ID: DK-29
Status: needs-triage
Type: task
Priority: P1 (proposed; Brian asked to review priorities before implementation)
Created: 2026-09-26
Blocked by: none
Spec: [The Worker desk](../spec.md)

## Problem

Brian wants to type a full path to open any file on the Worker's machine,
create files and folders, save new files, rename files and folders, and find
folders at any depth. Today the door and tree search only file paths in the
current named root. `filesIndex` uses `git ls-files` or a bounded walk;
the tree filter searches files, and the door treats a trailing `/` as browsing
inside that root. The backend accepts only a session's configured roots and
relative paths. Save requires an existing source revision, so it cannot create
a new file. The UI has no create or rename actions.

## Outcome

The human can reach a full absolute path on the selected Worker's machine,
including a file outside the current workspace, and can create and rename
files and folders with clear save/conflict feedback. Search returns matching
folders as well as files regardless of nesting depth.

## Acceptance criteria

- [ ] Typing or pasting an absolute path in the file door resolves on the
  named Worker machine, distinguishes a file from a folder, and opens it or
  browses it. A path outside the current root uses an explicit user-initiated
  authority path; it must not silently grant the agent wider filesystem
  access. Show the machine and location before a write.
- [ ] Create file and folder, save a newly created file, and rename file and
  folder from the tree/door with keyboard and pointer. Validate names, show
  duplicates and permissions errors, preserve unsaved buffers, and update
  open tabs/references when a path moves.
- [ ] Search returns directory matches and file matches at every depth. Do
  not silently stop at the current walk-depth cap or a Git-only file index;
  use cancellable, bounded traversal and report partial results clearly when
  a limit or permission boundary is reached.
- [ ] Keep the current no-symlink-following and root-binding protections for
  read/write mutations or replace them with an equally reviewed filesystem
  authority proof. Test path traversal, symlink swaps, stale revisions,
  cross-machine requests, and conflicts before enabling creation/rename.
- [ ] Run a current installed-app walkthrough of full-path open, deep-folder
  search, create/save/rename, narrow layout, keyboard-only use, and failure
  states. Record screenshots at each step and check screen-reader names and
  focus order. Existing screenshots from 2026-09-21 are historical only.

## Audit observations and further improvements to consider

Code inspection on 2026-09-26 found these additional candidates for the
design pass:

1. The file tree truncates long names in a narrow rail; show the full path on
   focus/hover and keep rename/disambiguation usable without widening it.
2. Index and listing limits (including 500 directory entries) should provide
   an actionable continuation or scoped search, not only a partial-results
   note. Keep query cancellation and avoid a long UI-blocking walk.
3. Current links are shown but cannot be followed. Explain that refusal in
   the row, and design an explicit safe path for legitimate linked files if
   full-path access requires it.
4. The editor has a 1 MiB read and 48 KiB save limit. Distinguish large,
   binary, and read-only files before editing; never let a user discover the
   limit only after composing a change.
5. A folder tree is currently a generic group of buttons. Audit tree
   semantics, expanded state, keyboard arrows, labels, and focus restoration
   when a file or folder moves.

## Code audit and authority proposal (2026-09-27)

The current authority chain is in `examples/contexts/brian/lib/desk-backend.ts`:
`sessionAuthority` requires the addressed session to be present on the current
context machine, `rootsOf` asks the trusted Workers configuration for that
session's roots, and `configuredFor` admits only a named root returned there.
`openRoots` in `lib/file-authoring/rooted-read.ts` opens and holds every root
component without following symlinks, then binds each traversal to the held
directory identities. `filesRead` and `filesSave` share this authority; save
also requires a prior revision. All human file actions are `access: "user"`.
The only agent-facing filesystem affordances are its own `filesReveal` cue and
`filesMoved` notification; neither grants reading, listing, or writing. Remote
contexts run the same checks on their execution machine and reject a request
whose session or declared machine differs.

Do not implement arbitrary absolute paths by adding a root name supplied by
the caller, broadening `rootFor`, or making the existing actions agent-facing.
That would turn a user navigation request into persistent agent authority.
Recommended design: keep workspace roots as the default authority and add a
separate, explicit user-only filesystem grant flow. The user chooses a machine
and directory through a native picker or equivalent trusted UI; Tend displays
the canonical machine and location before admitting the operation. The
grant is bound to the selected session/context activation and canonical
directory identity, and is revoked with that binding. A user action can then
use the granted root through the same held-descriptor/no-follow proof. Agents
continue to receive no grant token or absolute-path procedure. Whether grants
should persist across activation/restart, and whether grant roots are shared
among sessions, requires a product decision before implementing that flow.

Safe first implementation after that decision is a scoped tree index result
that includes directories as well as files, with typed rows and explicit
partial reasons. Today `filesIndex` returns only `string[]`; in repositories
it is a Git file list, while non-repository traversal is capped at depth 12,
500 entries per listing, and 600 KiB, with only a boolean `truncated`. It
cannot satisfy arbitrary-depth folder search or explain a permission boundary.
Do not claim the criterion is met by exposing inferred folders from Git paths:
that misses empty and ignored folders and does not remove the traversal cap.

Exact behavior-first tests required before enabling path grants or
create/rename:

- A session may browse/read/save only its configured root; an absolute path
  outside it fails before filesystem access unless a matching human grant is
  present. Agent credentials cannot list, read, create, rename, or use a human
  grant, including by supplying another session or machine.
- Grant admission displays and binds the canonical machine, root path, and
  directory identity; stale/revoked grants and a replaced root directory
  refuse. Cross-machine and cross-context/activation requests refuse.
- Absolute paths inside and outside the named root resolve to file/directory
  distinctly; traversal components, NULs, symlink ancestors, symlink swaps,
  and final symlinks refuse without touching the target.
- Create/save/rename reject invalid names, existing destinations, stale
  source revisions, changed parent identity, permission failures, and races;
  failures preserve the source and unsaved editor buffer. Success keeps file
  handles/tabs/references coherent after rename.
- Deep indexing includes folders and files at all admitted depths, cancels
  superseded queries, enforces time/entry/byte bounds, and reports which
  boundary caused partial results. Denied subtrees and unreadable entries
  must not be reported as complete results.

No implementation change is made in this audit slice: adding filesystem
authority or mutating path operations before the grant lifetime and sharing
policy are decided would cross the current root-binding contract. Keep DK-29
open; the requested installed-app walkthrough remains a separate visual and
accessibility gate.

2026-09-27 — `3c36fd281` landed a bounded file-and-folder index within the
existing named-root authority. It walks only through the held no-follow root
lister, includes empty and ignored folders, keeps a file-only compatibility
projection, and reports typed partial reasons for directory-list, depth, row
and response-byte limits. A partial search with no match does not claim the
file is absent; selecting a deep folder loads its ancestor chain. Review and
119 focused tests pass, as do types, dependency checks and the full examples
shard (2,126 pass, five skip, zero fail). This is an indexing slice only:
production query cancellation, permission-denied partial results, explicit
full-path grants, create/rename, and installed computer-use proof remain open.

The 2026-09-26 computer-use pass confirmed the installed Workers and Shells
navigation, but automatic approval review rejected opening an unrelated
private Worker to inspect its file pane. The live file-explorer step remains
unverified; the observations above are source findings and the repository's
[2026-09-21 screenshots](../evidence/2026-09-21-file-explorer/) are historical
design evidence. A safe fixture or explicit approval for a specified Worker
is needed for the current visual pass.

## Comments
