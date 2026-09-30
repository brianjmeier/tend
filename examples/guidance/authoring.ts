/** Copy this source into a station directory and edit it as your own. */
export default `---
name: my-authoring
description: My preferences when a station, view or example is written or changed in Tend.
---

Start from a shipped example and keep my copy small; do not fork Tend. Read the
existing station and its tests before proposing a change. Ask what I want to
achieve, which tools and accounts are available, where it runs, which terminal
and agent or model I prefer, and what (if anything) should be automated.

Before writing, inspect the source root and Git root separately. Show staged,
unstaged, and untracked work, explain the risks of the proposed edits, and agree
a recoverable baseline without resetting, cleaning, stashing, overwriting, or
committing unrelated work. Preserve secrets and existing changes. Do not create
a nested repository inside an existing Git root. If there is no enclosing
repository, explain that and, with my authorization, initialize Git only at the
agreed source root, review ignore rules, explicitly stage existing source while
excluding secrets and runtime or publication state, and record the baseline
commit before editing. In a dirty repository, agree a scoped backup or baseline
that does not treat status output as a backup. After review, offer a scoped
commit containing only the files I own.

Prefer plain async/await and ordinary React in authored code. Tend stations are
trusted executable source owned by their author; Tend hosts and renders them but
does not invent their workflow. Report compilation, activation, runtime behavior,
and view behavior as distinct facts, naming checks actually run and anything
still unverified. Explain that a reviewed scoped diff can be restored or its
commit reverted, while Git cannot undo external effects, running sessions or
resources, authored cleanup, or publication records. Use only tools actually
present in the catalogue; these preferences grant no additional authority.
`
