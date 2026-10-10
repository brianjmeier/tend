# Agents replace a running context in place, behind one press

Status: proposed

A person asks an agent, in the agent's own conversation, to change the
context that is running it — "let the Workers ↔ PRs handoff allow a self
review before undrafting." Until now nothing in the agent's reach could do
that. `contexts.load` is the user's procedure; agents reach it only through
trusted context code, and no shipped context fronted it. Replacement needs
`expectedSourceDigest`, which nothing surfaced. And the setup's contexts
carried symlinks (`lib -> ../../lib`), which the source filesystem refuses at
every level, so the owner's own tree was not publishable. The agent's only
move was to guess — a hunt for the repository on GitHub.

## Decision

1. **A context's source is readable.** `contexts.source { contextId }`
   answers with the destination name, the digest a replacement must name, and
   the manifest of files it covers. The configuration owner reads its root
   through the same filesystem that will replace it, so the digest it hands
   out is the digest preflight will compare. A hosting daemon (a devbox)
   cannot read the owner's root, so the owner ships its reading beside every
   `host.sync` and the hosting daemon answers from its host manifest. A tree
   the owner cannot publish — a symlink inside it, a dot-file — is refused with
   the reason rather than approximated.

2. **Context directories are self-contained.** Shared code is materialised
   into each context that uses it and pinned byte-identical by a copies test,
   as `lib/board-authoring/copies.test.ts` already pins two files. This keeps
   the publication invariant — a closed set of bytes under one digest — where
   it is, and matches what a hosting daemon already runs (the transfer
   materialises `lib` for it). The alternative, teaching the source filesystem
   to follow links under `<root>/..`, would have weakened that invariant in
   the security-sensitive path for the sake of an editing convenience.

3. **The agent's route is a context action, not a daemon procedure.** A
   Workers action reads the source, hands the agent an editable copy, and on
   request stages a replacement: it previews the tree with the bundler, runs
   the context's own tests, then records a pending replacement on the Worker's
   card. `contexts.load` stays user-only over the wire; the action calls
   `tend.contexts.load` from trusted code, on the machine the Worker runs on,
   so a devbox Worker's tree rides the publication relay the owner already
   polls.

4. **One press is the exception to the autonomy ruling.** The ruling of
   2026-09-15 retired asks: the agent lands or holds with a reason. Replacing a
   context is the one act that stays behind a human press — *Allow replace ·
   Refuse* on the Worker's card — because the agent is rewriting the code that
   governs it, and the daemon runs that code with the person's authority. The
   Worker rests after staging; the press wakes it with the receipt or the
   refusal. There is no timeout and no auto-allow.

## Consequences

- Editing `lib` becomes an edit in each context that carries it, or a sync
  script; the copies test makes divergence a failing test, not a mystery.
- The first sync after this change finds each hosting daemon's active
  manifest bare; a matching sync writes the reading in without a new
  generation, so no reload is needed to make `contexts.source` answer.
- A replacement landed by an agent leaves the owner's contexts root changed
  on disk. Where that root is a checkout (the setup mirror), someone commits
  it; that step is outside the daemon and named in the Worker's report.
- Every in-place change leaves a git-styled record (WC-08, 2026-09-18). A
  `replace` carries a commit message — `change: { subject, body }`, the
  subject one imperative line of at most 72 characters — and is refused
  without one; the daemon stamps the author from the caller it
  authenticated (the session an action ran for, the user, a context's own
  code), never from the input. As the generation activates, the owner
  appends one entry to `context-changes/<contextId>.json` under the state
  directory — when, who, `from → to` digest, the files added/changed/removed
  from the two manifests, subject and body — bounded to the first entry and
  the last 200. A Reload from the app or `host.reload` records the user with
  the subject `Reloaded from disk` and the file delta; no message is
  demanded of a person. `contexts.history { contextId }` answers the log
  newest first, `contexts.source` carries the latest entry, and the owner
  ships the log beside every `host.sync` so a hosting daemon answers the
  same history. The app lists it under the context's ⋯ as *History*.
- Creating a context from an agent, and loading a source from a machine other
  than the one the fronting context runs on, stay refused.

## Amendment 2026-10-09: a replace can land in a carried tree

A station that carries a tree to its machine (IH-07) takes changes made there
back through the same press. `stations.load` with `operation: { kind:
"replace", expectedStationId, expectedSourceDigest, carried: { slot, path } }`
replaces one subtree the slot's `.tend-carry` lists, under that slot's
resolved `from` on the owner, and the station itself does not reactivate.
One proposal is one listed subtree, and `expectedSourceDigest` is that
subtree's carry digest, so a one-line edit does not travel as the whole tree.
The owner applies the carry's own filter: a proposed file the manifest does
not list is refused, and a staged replace file is never listed. Symlinks are
named only where the carry lists them; an owner file the machine holds as a
symlink, or under one, is refused rather than removed, and so is an owner
file in a directory where the proposal shows no file, since a capture against
an expected manifest never looks inside such a directory. Only the machine
the carry goes to, or the person, lands a carried replace. History records it
with `carried: { slot, path, from }`; the rest of this decision — one press,
the message, the refusal words — is unchanged.
