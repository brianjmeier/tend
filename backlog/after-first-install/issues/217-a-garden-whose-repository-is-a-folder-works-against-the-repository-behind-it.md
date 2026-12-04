ID: AFTER-217
Status: done
Landed: 36029fe5f8
Type: bug
Created: 2026-12-02
Project: upkeep
Spec: [After the first install](../spec.md)

# A garden whose repository is a folder works against the repository behind it

**Why**

Found in use on 2 Dec. A garden's repository was chosen as a folder on
its machine, a normal checkout of a GitHub repository. Tend made its
shared clone with that folder as the remote. Its Fixers then found that
taking a pull request holds it but never moves the worktree onto the
pull request's branch, and that Tend's push is refused. They push with
plain git by hand, outside Tend's own guarded tool.

The cause as traced: the worktree's remote is the folder's path
(`apps/daemon/src/tendies/place.ts`, `packages/repo/src/real.ts`), and
`take` in `toolkits/pr/holder.ts` moves a worktree only when its remote
names the pull request's repository. One other place already follows a
folder to its origin (`toolkits/pr/reviewing.ts`), so the fact has no
owner.

**What**

- A garden that names a folder with an origin works against that origin:
  its Tendies fetch from it, take pull requests of it and push to it
  through Tend's own tools.
- One owner resolves the remote a garden works against; every reader
  gets the resolved remote.
- Tendies alive in a worktree of the folder's clone when the fix is
  installed lose no work and can push, with no step run by hand.

**How**

Map first, read only, then the shape and its slices. The map covers
every way a repository is chosen, every reader of a worktree's remote,
sign-in for the daemon's git, the first fetch of a large repository,
and the Tendies alive now.

**How it is proved**

To be written with the map. At the least: with real git on a bench, a
garden whose repository is a checkout of `o/shed`; a Fixer takes
`o/shed#1`; its worktree stands on the pull request's branch and a push
reaches the origin, not the folder.

- 2 Dec, 10:30: found, traced and filed. The map is in build (brief kept
  beside the worktrees, `repo-origin-BUILD.md`).
- 2 Dec, 10:43 (FD-R423): the owner ruled on sign-in: Tend relies on GitHub's CLI being signed in on the machine and holds no credential; when it is not, the fault says so, names the machine and gives the command that signs in there. Tend never runs the sign-in by itself.
- 2 Dec, 13:30 (FD-R436): landed on main through 6724b61ade after a landing suite of 13 green steps. The first suite caught the SDK importing a package a person's own toolkits are not shipped; the address parser moved to `packages/world/src/github.ts` and `apps/pack/src/sdk-sources.test.ts` now guards the SDK's imports. Not seen on a real garden.
- 2 Dec, 15:00 (FD-R451): the owner is still asked before every push on the devbox, because no build carries this yet; the build that does waits on his word.
- 4 Dec: closed as landed. Brian, 4 Dec: "Close those 51." Evidence: 36029fe5f8.
