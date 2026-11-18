# The goal review: is it safe to delete the old tree and the Rust port?

Asked by Brian on 18 November 2026: "have a goal reviewer check that
we are safe to delete (after proven stable) the dioxus and the old TS
version, meaning we have successfully rewritten the new version
without patches."

This file is the reviewer's whole brief. A reviewer is a fresh agent
that has built none of it. It reads, it changes nothing, and it
answers the five questions below with a verdict each. It is run now
for a first reading, again whenever a group of Step 5 lands, and one
last time as the gate on the plan's final box ("Delete the old tree
and the Rust port, and move `next/` to the root").

The rebuild is everything under `next/`. The old TypeScript version
is everything else at the root that the installed app is built from
(`apps/`, `packages/`, `examples/`, `native/`, `tests/`, `tooling/`,
`docs/`). The Rust port is `dioxus/`. The decided models are in
`README.md` beside this file, the design in `rebuild.md`, what is
built and open in `status.md`.

## The five questions

1. **Does the rebuild stand alone?** Delete `dioxus/` in your head,
   then the old version. List every thing under `next/` that would
   stop working: an import, a path in a config, a script in the root
   `package.json`, a check that lives in `tooling/`, a fixture, a
   font, a design token, a test helper, a document a prompt points
   at. For each, say what has to move into `next/` or be rewritten.
   Say the same for what `backlog/gardens/` points at.

2. **Is it a rewrite, or the old one patched?** The rulings: no
   "station" in the code; "not just a rename"; new modules and
   language; "primitives should stay simple", no patches; no workflow
   concept earns a code path in core. Look for:
   - an old concept under a new word (a record, a field or a flow
     that is the old one renamed);
   - a file carried over from the old tree with its old shape, beyond
     the garden shell that was approved to be copied piece by piece;
   - a special case laid over a primitive: core code (`next/apps`,
     `next/packages`) that names a role, a tool, a program or Home
     and branches on it;
   - two mechanisms for one job, or code kept for a design that a
     later ruling replaced;
   - anything that reads, converts or stays compatible with the old
     version's state, wire or names;
   - words that mark a patch: a shortcut, "for now", "legacy",
     "temporary", a comment that explains a workaround.
   A finding is a place and the primitive it bends, not a taste.

3. **What does the person lose on the day the old one is deleted?**
   Walk what the installed product does for him: every station under
   `examples/stations`, every daemon feature, the desktop app, the
   phone app, the native shell, install, update, hand-over between
   builds, the second machine, notifications. For each say one of:
   the rebuild does it; does it another way; not built and on the
   plan (name the box in `status.md`); not built and on no plan;
   dropped by a ruling (name it). The fourth kind is the finding.
   Do the same for `dioxus/`: what in it is still the only copy of
   something (a recording, an asset, a module card someone reads).

4. **Do the decided models hold in the code?** Take each goal and
   each numbered ruling in `README.md`. Say met, with the test or
   the file that shows it, or not met, with the place.

5. **What would "proven stable" rest on?** Do not judge stability.
   List the proof that exists (suites, the acceptance scenarios, the
   by-hand runs) and what each does not cover, and say what is not
   proved anywhere real. Then say which of your answers to 1 to 4 a
   check in code could hold from now on, so that no reviewer is
   needed for it again: name the check and what it would fail on.

## How to answer

- Every claim carries `path:line`. "Not found" where you looked and
  found nothing. Never a guess, and never "probably".
- Each question ends with one verdict: **safe**, **safe once the
  listed things are done**, or **not safe**, and the list.
- Then one line for the whole: can the Rust port be deleted today,
  and can the old version, and if not, the shortest list that gets
  there.
- Findings in order of what they block, not of where you found them.
- You were given the goal, not anyone's conclusion. If the status
  file says a thing is built, check the code, not the status file.
