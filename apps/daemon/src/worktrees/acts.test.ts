import { describe, expect, test } from "bun:test"

import { RoleId, TendyId, type Answer } from "../../../../packages/protocol/src/index"
import { fakeRepo, type FakeRepo } from "../../../../packages/repo/src/fake"
import { parseRemote, type Remote, type Repo } from "../../../../packages/repo/src/index"
import { done } from "../../../../packages/tend/src/answers"
import type { RosterEntry } from "../../../../packages/tend/src/ports"
import { localMachine, parseBranch, parseRefName, type Branch, type CommitId, type RefName } from "../../../../packages/world/src/index"
import { worktreeActs, type WorktreeActs } from "./acts"

const ORIGIN = parseRemote("git@example.com:tend/garden.git") as Remote
const OWN = parseBranch("builder-1") as Branch
const AT = "/work/tendies/builder-1"
const BUILDER = TendyId.spelled("t-builder")
const ref = (text: string): RefName => parseRefName(text) as RefName

const entry = (worktree: string | null): RosterEntry => ({ id: BUILDER, name: "builder 1", role: RoleId.spelled("builder"), parent: null, machine: localMachine(), worktree, state: { kind: "idle" }, helping: null, turns: 0, result: null, runsOn: null})

type Bench = { readonly repo: FakeRepo; readonly acts: WorktreeActs; readonly put: (one: RosterEntry | null) => void }

const bench = async (over: (repo: FakeRepo) => Repo = (repo) => repo): Promise<Bench> => {
  const repo = fakeRepo()
  repo.serve(ORIGIN)
  const ensured = await repo.ensure(ORIGIN, null)
  if (ensured.kind !== "ensured") throw new Error("the fake remote did not clone")
  await repo.addWorktree(ensured.dir, OWN, AT)
  repo.commit(AT)
  let held: RosterEntry | null = entry(AT)
  return { repo, acts: worktreeActs({ get: (id) => (held !== null && held.id === id ? held : null) }, over(repo)), put: (one) => { held = one } }
}

const live = (): AbortSignal => new AbortController().signal
const kindOf = (answer: Answer): string => (answer.kind === "refused" ? answer.refusal.kind.kind : answer.kind)
const whyOf = (answer: Answer): string => (answer.kind === "refused" ? answer.refusal.why : "")

describe("a push from a Tendy's worktree", () => {
  test("the branch the worktree holds lands on the remote", async () => {
    const b = await bench()
    const answer = await b.acts.push(BUILDER, { to: ref("refs/heads/builder-1"), lease: null }, live())
    expect([answer, b.repo.tip(ORIGIN, ref("refs/heads/builder-1")) !== null]).toEqual([done("pushed", "refs/heads/builder-1"), true])
  })

  test("any other ref is refused naming the branch it may push, and nothing lands", async () => {
    const b = await bench()
    const main = b.repo.tip(ORIGIN, ref("refs/heads/main"))
    const others = await Promise.all(["refs/heads/main", "refs/tend/builder-1", "refs/tags/v1"].map((to) => b.acts.push(BUILDER, { to: ref(to), lease: null }, live())))
    expect(others.map(kindOf)).toEqual(["denied", "denied", "denied"])
    expect(whyOf(others[0]!)).toBe("this worktree may push only refs/heads/builder-1, the branch it holds, not refs/heads/main")
    expect([b.repo.tip(ORIGIN, ref("refs/heads/main")), b.repo.tip(ORIGIN, ref("refs/tend/builder-1")), b.repo.tip(ORIGIN, ref("refs/tags/v1"))]).toEqual([main, null, null])
  })

  test("a lease that no longer holds is refused in the repository's words", async () => {
    const b = await bench()
    await b.acts.push(BUILDER, { to: ref("refs/heads/builder-1"), lease: null }, live())
    b.repo.advance(ORIGIN, OWN)
    const stale = "0".repeat(40) as CommitId
    const answer = await b.acts.push(BUILDER, { to: ref("refs/heads/builder-1"), lease: stale }, live())
    expect([kindOf(answer), whyOf(answer)]).toEqual(["invalid", "refs/heads/builder-1 was rejected: the ref has moved off the lease"])
  })

  test("the call's signal reaches the repository", async () => {
    const seen: (AbortSignal | null)[] = []
    const b = await bench((repo) => ({ ...repo, push: (at, push, signal) => { seen.push(signal); return repo.push(at, push, signal) } }))
    const signal = live()
    await b.acts.push(BUILDER, { to: ref("refs/heads/builder-1"), lease: null }, signal)
    expect(seen).toEqual([signal])
  })
})

describe("a squash in a Tendy's worktree", () => {
  test("answers the one commit it made", async () => {
    const b = await bench()
    const answer = await b.acts.squash(BUILDER, "main" as Branch, "one commit", live())
    expect(kindOf(answer)).toBe("done")
    const after = await b.repo.checkout(AT)
    expect(after.kind === "checkout" ? after.checkout.ahead : after).toBe(1)
  })

  test("a cancelled call never reaches the repository", async () => {
    const squashes: string[] = []
    const b = await bench((repo) => ({ ...repo, squash: (at, base, message) => { squashes.push(at); return repo.squash(at, base, message) } }))
    const stop = new AbortController()
    stop.abort(new Error("the person cancelled it"))
    const answer = await b.acts.squash(BUILDER, "main" as Branch, "one commit", stop.signal)
    expect([kindOf(answer), whyOf(answer), squashes]).toEqual(["gone", "the call was cancelled: the person cancelled it", []])
  })
})

describe("whose worktree", () => {
  test("a Tendy with no worktree, one not on the roster, and one whose worktree the repository does not list are refused naming why, for a push and a squash alike", async () => {
    const b = await bench()
    const both = async (): Promise<readonly string[]> => {
      const pushed = await b.acts.push(BUILDER, { to: ref("refs/heads/builder-1"), lease: null }, live())
      const squashed = await b.acts.squash(BUILDER, "main" as Branch, "one commit", live())
      return [kindOf(pushed), whyOf(pushed), kindOf(squashed), whyOf(squashed)]
    }
    b.put(entry(null))
    const none = await both()
    b.put(null)
    const unknown = await both()
    b.put(entry("/work/tendies/elsewhere"))
    const unlisted = await both()
    expect([none, unknown, unlisted]).toEqual([
      ["invalid", "builder 1 has no worktree", "invalid", "builder 1 has no worktree"],
      ["unknown", "no Tendy t-builder is on the roster", "unknown", "no Tendy t-builder is on the roster"],
      ["gone", "the repository lists no worktree at /work/tendies/elsewhere, where builder 1's should be", "gone", "the repository lists no worktree at /work/tendies/elsewhere, where builder 1's should be"],
    ])
    expect(b.repo.tip(ORIGIN, ref("refs/heads/builder-1"))).toBeNull()
  })
})
