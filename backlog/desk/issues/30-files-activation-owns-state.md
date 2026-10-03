# DK-30 — Files keeps editor versions and reveal cues for its activation

ID: DK-30
Status: done
Type: bug
Created: 2026-10-02
Spec: [The Worker desk](../spec.md)

## Why

The standalone Files example keyed its backend by a `Tend` handle in a
`WeakMap`. Action calls receive fresh handles carrying their own caller and
mail context. Each call therefore started another backend: obsolete editor
versions were accepted, each completion could start a new language server,
and the next redraw discarded the agent's reveal cue.

## What

One activation owns the Files backend's editor, cue and completion state.
Each draw uses the current invocation's handle, not a captured first caller.
The language server remains owned by the existing activation `manage` seam.
User-only file operations and agent grant admission stay unchanged.

## Acceptance

- [x] A revealed cue survives the station's next redraw.
- [x] Independent editors keep their versions across action calls; obsolete
      versions and superseded completion requests refuse.
- [x] Completion does not change the saved source; explicit save still works.
- [x] Every recorded language-server process group is gone after retirement.
- [x] Local and remote agent reveal calls refuse without an exact session
      grant and succeed only after the fixture station mints it.

## Comments

2026-10-02 — Red proof through the daemon RPC in
`tests/acceptance/files-actions.test.ts`: redraw lost the published cue, and
completion of editor version 19 returned 200 after version 20. The previous
PID-count failure reflected separate backend owners, not a legitimate
multi-process completion architecture.

The factory now owns one backend per declaration; backend draw and reveal
receive the current invocation's draw capability. Completion retains only
activation lifecycle management, never a caller handle for later writes.
Focused verification: eight passing tests across Files backend, local RPC
and second-daemon custody, zero failures. This proof uses isolated local
worlds and existing language-server executables; it does not prove SSH or an
installed-app walkthrough.
