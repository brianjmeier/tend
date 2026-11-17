import { afterEach, describe, expect, test } from "bun:test"

import { RoleId, TendyId, type Answer, type Hand, type Json } from "../../../../packages/protocol/src/index"
import { fakePipe } from "../../../../packages/pipe/src/fake"
import { fakeRepo, type FakeRepo } from "../../../../packages/repo/src/fake"
import { parseRemote, type Remote, type Repo } from "../../../../packages/repo/src/index"
import { done } from "../../../../packages/tend/src/answers"
import type { RosterEntry } from "../../../../packages/tend/src/ports"
import { FAKE_START, manualClock, seededRandom, seqIds } from "../../../../packages/world/src/fake"
import { parseRefName, type Branch, type MachineId, type RefName } from "../../../../packages/world/src/index"
import { link, mintLinkCredential, serveLink, type Link } from "../link/index"
import { worktreeActs, type WorktreeActs } from "../worktrees/acts"
import { farServed, type Procedure } from "./far"
import type { Host } from "./forward"
import { WORKTREES_PUSH, WORKTREES_SQUASH, worktreeCalls, worktreesOverLink } from "./worktree-calls"

const devbox = "devbox" as MachineId
const home = "local" as MachineId
const NEAR = TendyId.spelled("t-near")
const FAR = TendyId.spelled("t-far")
const GONE = TendyId.spelled("t-gone")
const STRAY = TendyId.spelled("t-stray")
const ORIGIN = parseRemote("git@example.com:tend/garden.git") as Remote
const OWN = "builder-1" as Branch
const AT = "/work/tendies/builder-1"
const ref = (text: string): RefName => parseRefName(text) as RefName
const OWN_REF = ref("refs/heads/builder-1")
const reported: string[] = []
const report = (what: string): void => { reported.push(what) }

afterEach(() => {
  expect(reported).toEqual([])
  reported.length = 0
})

const settle = async (): Promise<void> => {
  for (let tick = 0; tick < 300; tick += 1) await Promise.resolve()
}

const entry = (id: TendyId, machine: MachineId): RosterEntry => ({ id, name: `builder of ${machine}`, role: RoleId.spelled("builder"), parent: null, machine, worktree: AT, state: { kind: "idle" }, helping: null, result: null })

const checkedOut = async (): Promise<FakeRepo> => {
  const repo = fakeRepo()
  repo.serve(ORIGIN)
  const ensured = await repo.ensure(ORIGIN, null)
  if (ensured.kind !== "ensured") throw new Error("the fake remote did not clone")
  await repo.addWorktree(ensured.dir, OWN, AT)
  repo.commit(AT)
  return repo
}

const actsOver = (own: RosterEntry, repo: Repo): WorktreeActs => worktreeActs({ get: (id) => (id === own.id ? own : null) }, repo)

type Served = Readonly<Record<string, Procedure>>

type Bench = {
  readonly homeRepo: FakeRepo
  readonly farRepo: FakeRepo
  readonly calls: WorktreeActs
  readonly heard: Hand[]
  readonly reached: MachineId[]
  readonly pipe: ReturnType<typeof fakePipe>
  readonly near: Link
  readonly life: AbortController
}

type Setup = { readonly before: (pipe: ReturnType<typeof fakePipe>) => void; readonly serve: (acts: WorktreeActs) => Served; readonly farRepo: (repo: FakeRepo) => Repo }

const AS_IS: Setup = { before: () => {}, serve: worktreesOverLink, farRepo: (repo) => repo }

const bench = async (setup: Setup): Promise<Bench> => {
  const clock = manualClock(FAKE_START)
  const credential = mintLinkCredential({ random: seededRandom(9n) })
  const pipe = fakePipe()
  setup.before(pipe)
  const life = new AbortController()
  const heard: Hand[] = []
  const reached: MachineId[] = []
  const homeRepo = await checkedOut()
  const farRepo = await checkedOut()
  const procedures = setup.serve(actsOver(entry(FAR, devbox), setup.farRepo(farRepo)))
  const heardBy = Object.fromEntries(Object.entries(procedures).map(([name, procedure]) => [name, (by: Hand, input: Json, signal: AbortSignal) => {
    heard.push(by)
    return procedure(by, input, signal)
  }]))
  void serveLink(pipe.serve(devbox), home, credential, farServed(heardBy, [], async function* () {}), { clock }, report, life.signal)
  const near = link(devbox, pipe, credential, { clock, ids: seqIds() }, report, life.signal)
  const hosts: Readonly<Record<string, Host>> = { [NEAR]: { kind: "here" }, [FAR]: { kind: "away", machine: devbox }, [STRAY]: { kind: "away", machine: devbox }, [GONE]: { kind: "ended", machine: devbox, name: "builder 4" } }
  const calls = worktreeCalls({
    host: (tendy) => hosts[tendy] ?? { kind: "here" },
    here: actsOver(entry(NEAR, home), homeRepo),
    link: (machine) => {
      reached.push(machine)
      return machine === devbox ? near : null
    },
    clock,
  })
  return { homeRepo, farRepo, calls, heard, reached, pipe, near, life }
}

const live = (): AbortSignal => new AbortController().signal
const whyOf = (answer: Answer): string => (answer.kind === "refused" ? answer.refusal.why : "")

describe("a push or squash for a Tendy on another machine runs on that machine's repository", () => {
  test("a push for a Tendy on devbox lands from devbox's worktree and not from Home's", async () => {
    const b = await bench(AS_IS)
    await settle()
    const answer = await b.calls.push(FAR, { to: OWN_REF, lease: null }, live())
    expect([answer, b.farRepo.tip(ORIGIN, OWN_REF) !== null, b.homeRepo.tip(ORIGIN, OWN_REF)]).toEqual([done("pushed", OWN_REF), true, null])
    b.life.abort()
  })

  test("a squash for a Tendy on devbox answers the commit devbox made", async () => {
    const b = await bench(AS_IS)
    await settle()
    const answer = await b.calls.squash(FAR, "main" as Branch, "one commit", live())
    const there = await b.farRepo.checkout(AT)
    expect([answer.kind, there.kind === "checkout" ? there.checkout.ahead : there]).toEqual(["done", 1])
    b.life.abort()
  })

  test("devbox's refusals arrive as devbox answered them: another branch than the one its worktree holds, and a Tendy not on devbox's roster", async () => {
    const b = await bench(AS_IS)
    await settle()
    const elsewhere = await b.calls.push(FAR, { to: ref("refs/heads/main"), lease: null }, live())
    const stray = await b.calls.squash(STRAY, "main" as Branch, "one commit", live())
    expect([elsewhere, stray]).toEqual([
      { kind: "refused", refusal: { kind: { kind: "denied" }, why: "this worktree may push only refs/heads/builder-1, the branch it holds, not refs/heads/main" } },
      { kind: "refused", refusal: { kind: { kind: "unknown", closest: [] }, why: "no Tendy t-stray is on the roster" } },
    ])
    b.life.abort()
  })

  test("the call reaches devbox in Home's hand, never the person's", async () => {
    const b = await bench(AS_IS)
    await settle()
    await b.calls.push(FAR, { to: OWN_REF, lease: null }, live())
    expect(b.heard).toEqual([{ kind: "machine", machine: home }])
    b.life.abort()
  })

  test("an input devbox does not read is refused naming the procedure", async () => {
    const served = farServed(worktreesOverLink(actsOver(entry(FAR, devbox), fakeRepo())), [], async function* () {})
    const pushed = await served.call({ kind: "machine", machine: home }, WORKTREES_PUSH, { tendy: FAR, to: "main", lease: null }, live(), home)
    const squashed = await served.call({ kind: "machine", machine: home }, WORKTREES_SQUASH, { tendy: FAR, base: "main" }, live(), home)
    expect([pushed.kind === "failed" ? pushed.why : pushed, squashed.kind === "failed" ? squashed.why.startsWith("worktrees.squash was sent something it does not read") : squashed]).toEqual([
      "worktrees.push was sent something it does not read: value.to is not a full ref name",
      true,
    ])
  })
})

describe("a Tendy here and a Tendy that ended", () => {
  test("a push for a Tendy here runs on Home's repository and never touches a link", async () => {
    const b = await bench(AS_IS)
    await settle()
    const answer = await b.calls.push(NEAR, { to: OWN_REF, lease: null }, live())
    expect([answer, b.homeRepo.tip(ORIGIN, OWN_REF) !== null, b.farRepo.tip(ORIGIN, OWN_REF), b.reached, b.heard]).toEqual([done("pushed", OWN_REF), true, null, [], []])
    b.life.abort()
  })

  test("a Tendy that ended on devbox is refused gone without asking devbox", async () => {
    const b = await bench(AS_IS)
    const answer = await b.calls.squash(GONE, "main" as Branch, "one commit", live())
    expect([answer, b.reached]).toEqual([{ kind: "refused", refusal: { kind: { kind: "gone" }, why: "builder 4 has ended on devbox" } }, []])
    b.life.abort()
  })
})

describe("a link that does not carry the call", () => {
  test("a link that is down answers the machine refusal, naming devbox and the procedure", async () => {
    const b = await bench(AS_IS)
    b.pipe.cut(devbox)
    b.pipe.refuse(devbox, { kind: "unreachable" })
    await settle()
    const answer = await b.calls.push(FAR, { to: OWN_REF, lease: null }, live())
    expect(answer).toEqual({ kind: "refused", refusal: { kind: { kind: "machine", fault: { id: devbox, procedure: WORKTREES_PUSH, reason: { kind: "unreachable" }, waited: 0 } }, why: "the link to devbox is down, so worktrees.push got no answer" } })
    expect(b.farRepo.tip(ORIGIN, OWN_REF)).toBeNull()
    b.life.abort()
  })

  test("a machine signed out answers so, and says to sign in again", async () => {
    const b = await bench({ ...AS_IS, before: (pipe) => pipe.refuse(devbox, { kind: "signed-out" }) })
    await settle()
    const answer = await b.calls.squash(FAR, "main" as Branch, "one commit", live())
    expect(whyOf(answer)).toBe("devbox is signed out, so worktrees.squash did not reach it; sign in to devbox again")
    b.life.abort()
  })

  test("Home has no link to the machine: the machine refusal, and nothing is sent", async () => {
    const b = await bench(AS_IS)
    const calls = worktreeCalls({ host: () => ({ kind: "away", machine: "studio" as MachineId }), here: actsOver(entry(NEAR, home), b.homeRepo), link: () => null, clock: manualClock(FAKE_START) })
    const answer = await calls.push(FAR, { to: OWN_REF, lease: null }, live())
    expect(whyOf(answer)).toBe("the link to studio is down, so worktrees.push got no answer")
    b.life.abort()
  })

  test("an answer Home cannot read is refused in words naming devbox and the procedure", async () => {
    const b = await bench({ ...AS_IS, serve: () => ({ [WORKTREES_PUSH]: async () => ({ kind: "answered", value: { pushed: "yes" } }) }) })
    await settle()
    const answer = await b.calls.push(FAR, { to: OWN_REF, lease: null }, live())
    expect([answer.kind === "refused" ? answer.refusal.kind.kind : answer.kind, whyOf(answer).startsWith("devbox answered worktrees.push with something Home does not read: ")]).toEqual(["invalid", true])
    b.life.abort()
  })
})

describe("a call the link carries twice", () => {
  test("a squash still running when the link drops is resent after the redial under the same id, and devbox squashes once", async () => {
    const held = Promise.withResolvers<void>()
    const squashes: string[] = []
    const b = await bench({
      ...AS_IS,
      farRepo: (repo) => ({
        ...repo,
        squash: async (at, base, message) => {
          squashes.push(at)
          await held.promise
          return repo.squash(at, base, message)
        },
      }),
    })
    await settle()
    const asked = b.calls.squash(FAR, "main" as Branch, "one commit", live())
    await settle()
    b.pipe.cut(devbox)
    await settle()
    expect([b.pipe.opened(devbox).filter((lane) => lane === "control").length, b.near.state().kind]).toEqual([2, "connected"])
    held.resolve()
    const answer = await asked
    expect([answer.kind, squashes, b.heard.length]).toEqual(["done", [AT], 1])
    b.life.abort()
  })
})
