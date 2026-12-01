import { describe, expect, test } from "bun:test"
import { defineRole, type Json, type Listener, type Tend, type TendyId, type Toolkit } from "tend"
import { garden, type Garden } from "tend/testing"

import { GARDENER } from "../../packages/protocol/src/index"
import github from "../github/index"
import { answer, detailOf, pull, signedIn, status, TEND, type Answered } from "../github/fixtures"
import { opening, scriptOpen } from "./fixtures"
import pr from "./index"
import { fixerBrief, ORPHAN_LOOK_MS, owesWords, unstartedWords } from "./orphans"

const ONE = { owner: "o", repo: "r", number: 1 }

const RED = { nodes: [{ commit: { statusCheckRollup: { state: "FAILURE" } } }] }

const owing = (): Answered => detailOf({ ...pull(1, 1), commits: RED }, { login: TEND })

const clean = (): Answered => detailOf(pull(1, 1), { login: TEND })

const merged = (): Answered => detailOf({ ...pull(1, 1), state: "MERGED" }, { login: TEND })

const CI_OWED = owesWords(["CI fails at the head"], 0)

const CALLS = [...Object.keys(pr.tools).map((name) => `pr.${name}`)]

const plain = (id: string, carries: readonly string[]) => defineRole({ id, tools: id === GARDENER ? [] : CALLS, listens: [], skills: [], settings: [], secrets: [], board: "board.garden", helpers: [], carries, worksIn: { kind: "folder" }, programTools: "all", palette: "role-1", offeredFirst: false })

const plantedWith = (kit: Toolkit, headCarries: boolean, withFixer: boolean): Garden => {
  const roles = [plain(GARDENER, headCarries ? ["pr"] : []), plain("builder", []), ...(withFixer ? [plain("fixer", [])] : [])]
  const g = garden({ toolkits: [github, kit], roles })
  signedIn(g.world.processes, "t0ken")
  return g
}

const planted = (headCarries: boolean, withFixer: boolean): Garden => plantedWith(pr, headCarries, withFixer)

const idOf = (tend: Tend): TendyId => {
  if (tend.caller.who.kind !== "tendy") throw new Error("not a Tendy")
  return tend.caller.who.tendy
}

const openedBy = async (g: Garden, role: string): Promise<Tend> => {
  const tend = g.wear(role)
  scriptOpen(g, 1)
  const opened = await tend.call("pr.open", opening(1))
  if (opened.kind !== "done") throw new Error(`not opened: ${JSON.stringify(opened)}`)
  return tend
}

const look = async (g: Garden, answers: readonly Answered[]): Promise<readonly string[]> => {
  answers.forEach((one) => answer(g.world.http, one))
  const seen = (await g.advance(ORPHAN_LOOK_MS)).filter((one) => one.listener === "orphans" && one.for.kind === "tendy" && one.for.tendy === g.home).map((one) => one.seen)
  await g.acted()
  return seen
}

const fixers = (g: Garden): readonly { readonly tendy: TendyId; readonly brief: string }[] => g.record().starts.filter((one) => one.role === "fixer").map((one) => ({ tendy: one.tendy, brief: one.brief }))

const toHome = (g: Garden): readonly string[] => g.record().mails.filter((one) => one.to === g.home).map((one) => one.body)

const heldBy = async (g: Garden, tendy: TendyId): Promise<Json> => {
  const held = await g.tendOf(tendy).call("pr.held", {})
  return held.kind === "done" ? (held.done.held ?? null) : null
}

const reads = (g: Garden): number => g.world.http.sent().length

describe("the look for an open pull request nobody holds", () => {
  test("a pull request whose holder ended, and which owes something, gets one Fixer inside the garden, recorded as its holder, and the garden's conversation is not woken for it", async () => {
    const g = planted(true, true)
    await g.leave(idOf(await openedBy(g, "builder")), { kind: "tendy", tendy: g.home })
    await look(g, [owing()])
    const [fixer] = fixers(g)
    expect([fixers(g).map((one) => one.brief), g.roster.roster().entries.find((one) => one.id === fixer!.tendy)?.parent, await heldBy(g, fixer!.tendy), toHome(g)]).toEqual([
      [fixerBrief(ONE)],
      g.home,
      [{ ...ONE, link: "https://github.com/o/r/pull/1" }],
      [],
    ])
  })

  test("a second look starts nothing and says nothing", async () => {
    const g = planted(true, true)
    await g.leave(idOf(await openedBy(g, "builder")), { kind: "tendy", tendy: g.home })
    await look(g, [owing()])
    await look(g, [owing()])
    expect([fixers(g).length, toHome(g).length]).toEqual([1, 0])
  })

  test("a pull request that owes nothing starts nothing, and is looked at again on the next look", async () => {
    const g = planted(true, true)
    await g.leave(idOf(await openedBy(g, "builder")), { kind: "tendy", tendy: g.home })
    const before = reads(g)
    await look(g, [clean()])
    await look(g, [owing()])
    expect([reads(g) - before, fixers(g).length]).toEqual([2, 1])
  })

  test("a live holder is left alone, and GitHub is not asked", async () => {
    const g = planted(true, true)
    await openedBy(g, "builder")
    const before = reads(g)
    expect([await look(g, [owing()]), reads(g) - before, fixers(g)]).toEqual([["nothing"], 0, []])
  })

  test("a Fixer the look started that ends in turn is a new orphaning: one more Fixer, and no more", async () => {
    const g = planted(true, true)
    await g.leave(idOf(await openedBy(g, "builder")), { kind: "tendy", tendy: g.home })
    await look(g, [owing()])
    const first = fixers(g)[0]!.tendy
    await g.leave(first, { kind: "tendy", tendy: g.home })
    await look(g, [owing()])
    await look(g, [owing()])
    const second = fixers(g)[1]?.tendy ?? null
    expect([fixers(g).length, second === null ? null : await heldBy(g, second)]).toEqual([2, [{ ...ONE, link: "https://github.com/o/r/pull/1" }]])
  })

  test("a pull request GitHub says is merged is dropped: no Fixer, and the next look asks nothing", async () => {
    const g = planted(true, true)
    await g.leave(idOf(await openedBy(g, "builder")), { kind: "tendy", tendy: g.home })
    await look(g, [merged()])
    const before = reads(g)
    expect([await look(g, [owing()]), reads(g) - before, fixers(g)]).toEqual([["nothing"], 0, []])
  })

  test("a pull request GitHub cannot find is dropped the same way", async () => {
    const g = planted(true, true)
    await g.leave(idOf(await openedBy(g, "builder")), { kind: "tendy", tendy: g.home })
    await look(g, [status(404, [], "")])
    const before = reads(g)
    expect([await look(g, [owing()]), reads(g) - before]).toEqual([["nothing"], 0])
  })

  test("a read of GitHub that fails is the look's failure, starts nothing, and the next look with GitHub reachable starts the one Fixer", async () => {
    const g = planted(true, true)
    await g.leave(idOf(await openedBy(g, "builder")), { kind: "tendy", tendy: g.home })
    await look(g, [status(502, [], "")])
    const outcomes = (await g.acted()).filter((one) => one.listener === "orphans").map((one) => one.outcome)
    const startedOnFault = fixers(g).length
    await look(g, [owing()])
    expect([outcomes, startedOnFault, fixers(g).length]).toEqual([[{ kind: "crashed", words: "https://github.com/o/r/pull/1 could not be read: GitHub answered HTTP 502" }], 0, 1])
  })

  test("a Fixer that cannot be started: the garden's conversation says once why, and no later look says it again", async () => {
    const g = planted(true, false)
    await g.leave(idOf(await openedBy(g, "builder")), { kind: "tendy", tendy: g.home })
    await look(g, [owing()])
    await look(g, [owing()])
    expect([fixers(g), toHome(g)]).toEqual([[], [unstartedWords(ONE, CI_OWED, "no role is called fixer: you can start builder or gardener")]])
  })

  test("a pull request opened by the person is held by nobody from the start: one Fixer, and no more on later looks", async () => {
    const g = planted(true, true)
    scriptOpen(g, 1)
    await g.press(g.home).call("pr.open", opening(1))
    await look(g, [owing()])
    await look(g, [owing()])
    const first = fixers(g)[0]?.tendy ?? null
    expect([fixers(g).length, first === null ? null : await heldBy(g, first)]).toEqual([1, [{ ...ONE, link: "https://github.com/o/r/pull/1" }]])
  })

  test("a pull request opened outside pr is not known, and nothing asks GitHub about it", async () => {
    const g = planted(true, true)
    g.wear("builder")
    expect([await look(g, [owing()]), reads(g), fixers(g)]).toEqual([["nothing"], 0, []])
  })

  test("a garden whose own Tendy holds no pr has no look", async () => {
    const g = planted(false, true)
    await g.leave(idOf(await openedBy(g, "builder")), { kind: "tendy", tendy: g.home })
    const before = reads(g)
    expect([await look(g, [owing()]), reads(g) - before, fixers(g)]).toEqual([[], 0, []])
  })

  test("with automations off in the garden the look does not run", async () => {
    const g = planted(true, true)
    await g.leave(idOf(await openedBy(g, "builder")), { kind: "tendy", tendy: g.home })
    g.automate(g.home, "off")
    const before = reads(g)
    await look(g, [owing()])
    expect([reads(g) - before, fixers(g)]).toEqual([0, []])
  })
})

describe("a take that lands between the look's read of GitHub and its start of a Fixer", () => {
  test("the Fixer the look started is ended, naming who took the pull request, and the taker holds it alone", async () => {
    const taker: { tend: Tend | null } = { tend: null }
    const racing: Toolkit = {
      ...pr,
      listens: pr.listens.map((one): Listener => {
        if (one.id !== "orphans") return one
        return {
          ...one,
          then: async (tend, seen) => {
            if (taker.tend !== null) await taker.tend.call("pr.take", ONE)
            return one.then(tend, seen)
          },
        }
      }),
    }
    const g = plantedWith(racing, true, true)
    await g.leave(idOf(await openedBy(g, "builder")), { kind: "tendy", tendy: g.home })
    const takes = g.wear("builder")
    taker.tend = takes
    await look(g, [owing()])
    const fixer = fixers(g)[0]?.tendy ?? null
    const takerName = g.roster.roster().entries.find((one) => one.id === idOf(takes))?.name ?? ""
    expect([fixers(g).length, g.roster.roster().entries.some((one) => one.id === fixer), g.record().ends.find((one) => one.tendy === fixer)?.why ?? null, await heldBy(g, idOf(takes))]).toEqual([
      1,
      false,
      `${takerName} took https://github.com/o/r/pull/1 before you started`,
      [{ ...ONE, link: "https://github.com/o/r/pull/1" }],
    ])
  })
})

describe("a Fixer started for a pull request that ends before its holding is kept", () => {
  test("its start hands it back on the next look, which records it as the holder though it has ended; the look after counts its end as an orphaning and starts one more, and no more", async () => {
    const g = planted(true, true)
    await g.leave(idOf(await openedBy(g, "builder")), { kind: "tendy", tendy: g.home })
    g.breakOnce({ keep: "pr" }, 1)
    await look(g, [owing()])
    const first = fixers(g)[0]?.tendy ?? null
    const unkept = first === null ? null : await heldBy(g, first)
    if (first !== null) await g.leave(first, { kind: "tendy", tendy: g.home })
    const counted: number[] = []
    for (const _ of [1, 2, 3]) {
      await look(g, [owing()])
      counted.push(fixers(g).length)
    }
    const last = fixers(g)[1]?.tendy ?? null
    expect([unkept, counted, last === null ? null : await heldBy(g, last)]).toEqual([[], [1, 2, 2], [{ ...ONE, link: "https://github.com/o/r/pull/1" }]])
  })
})

describe("takes one Tendy makes at once", () => {
  const TWO = { owner: "o", repo: "r", number: 2 }
  const THREE = { owner: "o", repo: "r", number: 3 }

  test("with the first take's holding written late, one take is kept, and once the Tendy ends one look starts one Fixer", async () => {
    const gate: { open: () => void } = { open: () => {} }
    const late = new Promise<void>((resolve) => {
      gate.open = resolve
    })
    const slowed = { first: true }
    const take = pr.tools.take
    const slow: Toolkit = {
      ...pr,
      tools: {
        ...pr.tools,
        take: {
          ...take,
          call: async (tend: Tend, input: Parameters<typeof take.call>[1]) => {
            if (!slowed.first) return take.call(tend, input)
            slowed.first = false
            const store = { ...tend.store, update: async (key: string, change: (now: Json | null) => Json | null) => {
              if (key === "pr:o/r#2") await late
              return tend.store.update(key, change)
            } }
            return take.call({ ...tend, store }, input)
          },
        },
      },
    }
    const g = plantedWith(slow, true, true)
    const taker = g.wear("builder")
    const first = taker.call("pr.take", TWO)
    const second = await taker.call("pr.take", THREE)
    gate.open()
    const kept = [await first, second].filter((one) => one.kind === "done").length
    await g.leave(idOf(taker), { kind: "tendy", tendy: g.home })
    await look(g, [owing(), owing()])
    expect([kept, fixers(g).length]).toEqual([1, 1])
  })

  test("a take that loses over a pull request the person opened leaves it as it was: the next look with it owing starts one Fixer for it", async () => {
    const g = planted(true, true)
    scriptOpen(g, 1)
    await g.press(g.home).call("pr.open", opening(1))
    const taker = g.wear("builder")
    const answers = await Promise.all([taker.call("pr.take", TWO), taker.call("pr.take", ONE)])
    await look(g, [owing()])
    expect([answers.map((one) => one.kind), fixers(g).map((one) => one.brief)]).toEqual([["done", "refused"], [fixerBrief(ONE)]])
  })

  test("a take that loses over a dead holder's orphaning leaves its garden as it was: the Fixer starts in that garden", async () => {
    const g = planted(true, true)
    await g.leave(idOf(await openedBy(g, "builder")), { kind: "tendy", tendy: g.home })
    const lead = g.wear("builder")
    const started = await lead.start("builder", "Take a pull request.", "inside", null)
    const inner = g.tendOf((started.kind === "done" ? started.done.started : "") as TendyId)
    const answers = await Promise.all([inner.call("pr.take", TWO), inner.call("pr.take", ONE)])
    await look(g, [owing()])
    const fixer = fixers(g)[0]?.tendy ?? null
    expect([answers.map((one) => one.kind), fixers(g).length, g.roster.roster().entries.find((one) => one.id === fixer)?.parent]).toEqual([["done", "refused"], 1, g.home])
  })
})

describe("a Fixer the look started has spent its take", () => {
  test("pr.held says what holding a pull request means and names no tool, so it is true for every role that picks it", () => {
    expect([pr.tools.held.says, /pr\.[a-z]/i.test(pr.tools.held.says)]).toEqual(["The pull requests you hold: what each owes is told to you, and nobody else may take it while you live.", false])
  })

  test("it holds the pull request it was started for, and a take of another is refused, naming that one", async () => {
    const g = planted(true, true)
    await g.leave(idOf(await openedBy(g, "builder")), { kind: "tendy", tendy: g.home })
    await look(g, [owing()])
    const fixer = g.tendOf(fixers(g)[0]!.tendy)
    const refused = await fixer.call("pr.take", { owner: "o", repo: "r", number: 2 })
    expect([refused.kind === "refused" ? refused.refusal.why : refused.kind, await heldBy(g, fixers(g)[0]!.tendy)]).toEqual([
      "a Tendy takes one pull request, and you were started to fix o/r#1: o/r#2 is not taken",
      [{ ...ONE, link: "https://github.com/o/r/pull/1" }],
    ])
  })
})

describe("what the look says", () => {
  test("one debt is named; several are counted and the first named; only findings waiting to be read are counted", () => {
    expect([owesWords(["CI fails at the head"], 0), owesWords(["CI fails at the head", "it conflicts with main"], 2), owesWords([], 1), owesWords([], 3)]).toEqual([
      "it owes this: CI fails at the head",
      "it owes 2 things, first: CI fails at the head",
      "one finding waits to be read",
      "3 findings wait to be read",
    ])
  })
})
