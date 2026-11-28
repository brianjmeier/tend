import { describe, test } from "bun:test"

import { branchRef, parseBranch, parseRefName, type Branch, type CommitId, type NameRefusal, type Push, type RefName } from "../../world/src/index"
import type { Checkout, Remote, Repo, RepoDir, RepoFault } from "./index"

export const WAIT_MS = 120_000

export type Bench = {
  readonly remote: Remote
  readonly base: string
  touch(at: string): Promise<void>
  create(at: string): Promise<void>
  commit(at: string): Promise<CommitId>
  advance(branch: Branch): Promise<CommitId>
  cut(): Promise<void>
  mend(): Promise<void>
  head(at: string): Promise<{ readonly commit: CommitId; readonly changed: boolean }>
}

export type RepoSubject = {
  readonly repo: Repo
  readonly bench: Bench
}

const shown = (value: unknown): string => JSON.stringify(value)

const fail = (why: string): never => {
  throw new Error(why)
}

const FAULTS: ReadonlySet<string> = new Set<RepoFault["kind"]>(["unreachable", "missing", "taken", "rejected", "dirty", "refused"])

const done = <A extends { readonly kind: string }>(call: string, answer: A): Exclude<A, RepoFault> => {
  if (FAULTS.has(answer.kind)) return fail(`${call} failed: ${shown(answer)}`)
  return answer as Exclude<A, RepoFault>
}

const same = (call: string, got: unknown, wanted: unknown, why: string): void => {
  if (shown(got) !== shown(wanted)) fail(`${why}: ${call} answered ${shown(got)}, not ${shown(wanted)}`)
}

const faulted = (got: { readonly kind: string }, kind: RepoFault["kind"], why: string): void => {
  if (got.kind !== kind) fail(`${why}: ${shown(got)}`)
}

const name = <T extends string>(parsed: T | NameRefusal): T => {
  if (typeof parsed !== "string") return fail(`${parsed.text} is not a ${parsed.name}`)
  return parsed
}

const branch = (text: string): Branch => name(parseBranch(text))
const ref = (text: string): RefName => name(parseRefName(text))
const push = (to: RefName, lease: CommitId | null): Push => ({ to, lease })

const WORK = "tend-contract"
const MAIN = "main"

const ensured = async ({ repo, bench }: RepoSubject): Promise<RepoDir> => done("ensure", await repo.ensure(bench.remote, null)).dir

const worktree = async (subject: RepoSubject, at: string, of: Branch): Promise<RepoDir> => {
  const dir = await ensured(subject)
  done("addWorktree", await subject.repo.addWorktree(dir, of, at))
  return dir
}

const unpushed = async ({ repo }: RepoSubject, at: string): Promise<readonly CommitId[]> => done("unpushed", await repo.unpushed(at, null)).commits

const checkedOut = async ({ repo }: RepoSubject, at: string): Promise<Checkout> => done("checkout", await repo.checkout(at)).checkout

export const repoClauses: Readonly<Record<string, (subject: RepoSubject) => Promise<void>>> = {
  "a remote has one clone, listed without reaching it, and a remote cut off is unreachable to a fetch, clone or no clone, until it mends": async (subject) => {
    const { repo, bench } = subject
    const dir = await ensured(subject)
    same("a second ensure", await ensured(subject), dir, "a second ensure made a second clone")
    await bench.cut()
    faulted(await repo.ensure(bench.remote, null), "unreachable", "an ensure of a remote that was cut off did not answer unreachable")
    const clones = done("clones", await repo.clones()).clones
    same("clones", clones, [{ remote: bench.remote, dir }], "the clones listed while the remote was cut off are not the one ensure made")
    await bench.mend()
    same("an ensure after a mend", await ensured(subject), dir, "an ensure after a mend made another clone")
  },

  "a branch is checked out in one worktree at a time, and a worktree of a branch the remote has starts at the remote's tip": async (subject) => {
    const { repo, bench } = subject
    const [work, at, other] = [branch(WORK), `${subject.bench.base}/work`, `${subject.bench.base}/other`]
    const dir = await worktree(subject, at, work)
    same("worktrees", done("worktrees", await repo.worktrees(dir)).worktrees, [{ at, branch: work }], "the clone does not list just the worktree it added")
    same("addWorktree", await repo.addWorktree(dir, work, other), { kind: "taken", branch: work, at }, "a held branch was not refused naming where it is held")
    same("unpushed", await unpushed(subject, at), [], "a fresh worktree has commits to send")
    const theirs = branch(`${WORK}-theirs`)
    await bench.advance(theirs)
    const tracking = `${bench.base}/theirs`
    await worktree(subject, tracking, theirs)
    await bench.commit(tracking)
    done("a fast-forward push from a branch the remote has", await repo.push(tracking, push(branchRef(theirs), null), null))
    done("removeWorktree", await repo.removeWorktree(tracking))
  },

  "a worktree's new commits are unpushed, newest first, until a ref holds them, archive refs included, and a remote cut off is unreachable to unpushed and to a push": async (subject) => {
    const { repo, bench } = subject
    const at = `${bench.base}/work`
    await worktree(subject, at, branch(WORK))
    const first = await bench.commit(at)
    const second = await bench.commit(at)
    same("unpushed", await unpushed(subject, at), [second, first], "the worktree's new commits, newest first, are not what is unpushed")
    const archive = push(ref(`refs/tend/archive/${WORK}`), null)
    await bench.cut()
    faulted(await repo.push(at, archive, null), "unreachable", "a push to a remote that was cut off did not answer unreachable")
    faulted(await repo.unpushed(at, null), "unreachable", "unpushed did not answer unreachable with the remote cut off")
    await bench.mend()
    done("a push to an archive ref", await repo.push(at, archive, null))
    same("unpushed", await unpushed(subject, at), [], "commits an archive ref holds still read as unpushed")
  },

  "a push goes as a fast-forward or under a lease that still holds, and goes again once the ref holds what it sends, lease or none": async (subject) => {
    const { repo, bench } = subject
    const [work, at] = [branch(WORK), `${bench.base}/work`]
    await worktree(subject, at, work)
    await bench.commit(at)
    const left = await bench.advance(work)
    const moved = await bench.advance(work)
    const ours = branchRef(work)
    faulted(await repo.push(at, push(ours, null), null), "rejected", "a push that is not a fast-forward went without a lease")
    faulted(await repo.push(at, push(ours, left), null), "rejected", "a push under a lease that no longer holds went")
    done("a push under a lease that holds", await repo.push(at, push(ours, moved), null))
    done("a leased push repeated once it landed", await repo.push(at, push(ours, moved), null))
    done("a push repeated once it landed", await repo.push(at, push(ours, null), null))
    await bench.commit(at)
    done("a fast-forward push", await repo.push(at, push(ours, null), null))
  },

  "a worktree with uncommitted changes stays, and a removed worktree is gone with its branch kept": async (subject) => {
    const { repo, bench } = subject
    const [work, at, other] = [branch(WORK), `${bench.base}/work`, `${bench.base}/other`]
    const dir = await worktree(subject, at, work)
    await bench.touch(at)
    same("removeWorktree", await repo.removeWorktree(at), { kind: "dirty", path: at }, "a worktree with uncommitted changes was not refused dirty")
    same("worktrees", done("worktrees", await repo.worktrees(dir)).worktrees, [{ at, branch: work }], "a worktree refused dirty was not left in place")
    const last = await bench.commit(at)
    done("removeWorktree", await repo.removeWorktree(at))
    same("worktrees", done("worktrees", await repo.worktrees(dir)).worktrees, [], "a removed worktree is still listed")
    faulted(await repo.removeWorktree(at), "missing", "a worktree was removed twice")
    done("addWorktree after a remove", await repo.addWorktree(dir, work, other))
    same("unpushed", await unpushed(subject, other), [last], "a removed worktree's branch lost the commit it had not sent")
    done("removeWorktree", await repo.removeWorktree(other))
  },

  "a checkout reads its remote, branch, changes, unpushed commits and commits ahead of the default branch from what the clone last fetched, the remote cut off or not, and a path that is no worktree is missing": async (subject) => {
    const { repo, bench } = subject
    const [work, at, fresh] = [branch(WORK), `${bench.base}/read`, `${bench.base}/fresh`]
    await worktree(subject, at, work)
    const clean = { remote: bench.remote, branch: work, changed: false, unpushed: 0, ahead: 0 }
    same("checkout", await checkedOut(subject, at), clean, "a fresh worktree does not read clean")
    await bench.touch(at)
    same("checkout", await checkedOut(subject, at), { ...clean, changed: true }, "a changed file does not read as changed")
    await bench.commit(at)
    await bench.commit(at)
    same("checkout", await checkedOut(subject, at), { ...clean, unpushed: 2, ahead: 2 }, "two commits the remote lacks do not read as unpushed and ahead")
    await bench.cut()
    same("checkout", await checkedOut(subject, at), { ...clean, unpushed: 2, ahead: 2 }, "a checkout reached for the remote while it was cut off")
    await bench.mend()
    done("a push to an archive ref", await repo.push(at, push(ref(`refs/tend/archive/${WORK}-read`), null), null))
    same("checkout", await checkedOut(subject, at), { ...clean, ahead: 2 }, "commits an archive ref holds still read as unpushed, or no longer as ahead of the default branch")
    const other = branch(`${WORK}-fresh`)
    await worktree(subject, fresh, other)
    await bench.create(fresh)
    same("checkout", await checkedOut(subject, fresh), { ...clean, branch: other, changed: true }, "a new file no commit holds does not read as changed")
    same("checkout", await repo.checkout(`${bench.base}/nowhere`), { kind: "missing", path: `${bench.base}/nowhere` }, "a path that is no worktree did not answer missing")
    await bench.commit(fresh)
    done("removeWorktree", await repo.removeWorktree(fresh))
    done("removeWorktree", await repo.removeWorktree(at))
  },

  "a squash is one commit on where the branch left its base, leaving uncommitted changes, and is refused, changing nothing, with no commits since or a base the clone lacks": async (subject) => {
    const { repo, bench } = subject
    const [main, at] = [branch(MAIN), `${bench.base}/squash`]
    await worktree(subject, at, branch(`${WORK}-squash`))
    faulted(await repo.squash(at, main, "Squashed"), "refused", "a branch with no commits since it left main was squashed")
    const first = await bench.commit(at)
    const second = await bench.commit(at)
    await bench.advance(main)
    done("an ensure after main moved", await repo.ensure(bench.remote, null))
    faulted(await repo.squash(at, branch(`${WORK}-nowhere`), "Squashed"), "refused", "a squash onto a branch the clone does not have went")
    same("unpushed", await unpushed(subject, at), [second, first], "a refused squash changed the branch")
    await bench.touch(at)
    const squashed = done("squash", await repo.squash(at, main, "Squashed")).commit
    same("unpushed", await unpushed(subject, at), [squashed], "the branch is not the one commit the squash answered")
    faulted(await repo.push(at, push(branchRef(main), null), null), "rejected", "the squash sits on main as it is now, not where the branch left it")
    same("removeWorktree", await repo.removeWorktree(at), { kind: "dirty", path: at }, "the squash did not leave the uncommitted changes as they were")
    faulted(await repo.squash(`${bench.base}/nowhere`, main, "Squashed"), "missing", "a squash where no worktree is did not answer missing")
    await bench.commit(at)
    done("removeWorktree", await repo.removeWorktree(at))
  },

  "a reading checkout stands on no branch at the default branch the clone last fetched, is brought to it again with what was written in it thrown away, the remote cut off or not, and is listed until it is unread": async (subject) => {
    const { repo, bench } = subject
    const [at, work] = [`${bench.base}/reads`, `${bench.base}/work`]
    const main = await bench.advance(branch(MAIN))
    const dir = await ensured(subject)
    same("read", await repo.read(dir, at, null), { kind: "placed" }, "a first reading checkout was not placed")
    same("head", await bench.head(at), { commit: main, changed: false }, "a reading checkout does not stand at the default branch")
    same("readings", done("readings", await repo.readings(dir)).readings, [at], "the clone does not list just the reading checkout it placed")
    same("worktrees", done("worktrees", await repo.worktrees(dir)).worktrees, [], "a reading checkout is listed as a worktree on a branch")
    faulted(await repo.addWorktree(dir, branch(WORK), at), "refused", "a worktree was added where a reading checkout stands")
    await bench.touch(at)
    await bench.create(at)
    const moved = await bench.advance(branch(MAIN))
    await bench.cut()
    same("read", await repo.read(dir, at, null), { kind: "refreshed" }, "a reading checkout was not brought back with the remote cut off")
    same("head", await bench.head(at), { commit: main, changed: false }, "a refresh with the remote cut off did not throw away what was written, or moved past what the clone fetched")
    await bench.mend()
    done("an ensure after main moved", await repo.ensure(bench.remote, null))
    same("read", await repo.read(dir, at, null), { kind: "refreshed" }, "a reading checkout was placed again instead of refreshed")
    same("head", await bench.head(at), { commit: moved, changed: false }, "a refresh did not move to the default branch as fetched")
    await worktree(subject, work, branch(WORK))
    same("worktrees", done("worktrees", await repo.worktrees(dir)).worktrees, [{ at: work, branch: branch(WORK) }], "a worktree beside a reading checkout is not listed alone")
    done("unread", await repo.unread(at, null))
    same("readings", done("readings", await repo.readings(dir)).readings, [], "an unread checkout is still listed")
    same("read", await repo.read(dir, at, null), { kind: "placed" }, "a checkout read again after an unread was not placed")
    done("unread", await repo.unread(at, null))
    faulted(await repo.unread(at, null), "missing", "a reading checkout was unread twice")
    done("removeWorktree", await repo.removeWorktree(work))
  },

  "a read or an unread handed a cancelled signal throws its reason and leaves the folder as it was": async (subject) => {
    const { repo, bench } = subject
    const at = `${bench.base}/reads`
    const main = await bench.advance(branch(MAIN))
    const dir = await ensured(subject)
    const stop = new AbortController()
    stop.abort("no longer wanted")
    const thrown = (work: Promise<unknown>): Promise<unknown> => work.then(() => "answered", (error: unknown) => error)
    same("read", await thrown(repo.read(dir, at, stop.signal)), "no longer wanted", "a read handed a cancelled signal ran")
    same("readings", done("readings", await repo.readings(dir)).readings, [], "a read handed a cancelled signal placed a checkout")
    same("read", await repo.read(dir, at, null), { kind: "placed" }, "a first reading checkout was not placed")
    await bench.touch(at)
    same("unread", await thrown(repo.unread(at, stop.signal)), "no longer wanted", "an unread handed a cancelled signal ran")
    same("head", await bench.head(at), { commit: main, changed: true }, "an unread handed a cancelled signal emptied the checkout")
    done("unread", await repo.unread(at, null))
  },
}

export const repoContract = (adapter: string, make: () => Promise<RepoSubject>): void => {
  describe(`${adapter} repo`, () => {
    for (const [clause, check] of Object.entries(repoClauses)) {
      test(clause, async () => { await check(await make()) }, WAIT_MS)
    }
  })
}
