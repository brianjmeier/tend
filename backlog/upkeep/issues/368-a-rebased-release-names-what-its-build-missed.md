# UPK-368 — A release rebased onto newer main names the commits its build missed, and Upkeep reads what is installed from the build's own commit

ID: UPK-368
Status: done
Type: bug
Created: 2026-11-06
Project: upkeep

## Why

R-504 (report 221). Fixers kept failing to restore Workers archived under the removed prs station after R-492 landed. alpha.223's release commit sits on top of R-492, but alpha.223 was built before R-492 landed: when the push was refused, `pushMain` in `tooling/release/local-channel.ts` fetched and rebased `chore(release)` onto origin/main, so the pushed release commit had commits below it the build never contained. Nothing said so, and Upkeep's install check (`carryingRelease` in `examples/stations/brian/stations/upkeep/release.ts`) decided a fix was installed from the release commit's ancestry, so it said R-492 was installed when it was not.

## What

- `releaseLocal` records the commit it built from as `commit` in the local manifest. The release tag is made before the push, so it stays on the built commit.
- When the push rebases, `pushMain` amends the rebased release commit with a `Built-From: <built sha>` trailer (once, however many rebases) and returns the subjects of the commits that landed meanwhile. The release line ends "Built from <short>; <n> commits that landed meanwhile are not in this build: <subjects>."
- Upkeep's install check reads the running version's tag `v*-<version>` (fetched with `--tags`; the tag is not on main's history after a rebase) and asks whether a fix's commit is an ancestor of the tagged built commit. A fix that missed the build waits for the next install. A version with no tag carries nothing and logs why.

Tests: `tooling/release/local-channel.test.ts` (the release race: the rebased commit carries Built-From, the result names the missed commits, the line names them; no rebase means no trailer and nothing missed; the manifest carries the commit) and `examples/stations/brian/stations/upkeep/release.test.ts` (a fix after the built commit but below the rebased release commit stays pending; a version with no tag carries nothing).

## Comments

- Landed in the commit that carries this ticket (`R-504 · UPK-368`).
