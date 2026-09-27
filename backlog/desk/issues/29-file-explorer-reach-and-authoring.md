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

The 2026-09-26 computer-use pass confirmed the installed Workers and Shells
navigation, but automatic approval review rejected opening an unrelated
private Worker to inspect its file pane. The live file-explorer step remains
unverified; the observations above are source findings and the repository's
[2026-09-21 screenshots](../evidence/2026-09-21-file-explorer/) are historical
design evidence. A safe fixture or explicit approval for a specified Worker
is needed for the current visual pass.

## Comments
