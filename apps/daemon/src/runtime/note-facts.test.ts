import { describe, expect, test } from "bun:test"

import type { AskId, Json, Tend, TendyId } from "../../../../packages/tend/src/index"
import type { NoteFacts } from "../../../../packages/protocol/src/index"
import { defineRole, defineToolkit } from "../../../../packages/tend/src/index"
import board from "../../../../toolkits/board/index"
import messages from "../../../../toolkits/messages/index"
import { readingDaemon } from "./test-support/bench"

const MINUTE = 60_000

type Shop = { readonly states: Map<string, string>; readonly reads: string[]; started: number; held: Promise<void> | null }

const shopOf = (shop: Shop) =>
  defineToolkit({
    id: "shop",
    name: "Shop",
    needs: "Needs nothing beside it.",
    settings: [],
    secrets: [],
    tools: {},
    listens: [],
    words: {},
    publishes: {
      change: {
        shape: "list",
        every: MINUTE,
        params: ["change"],
        read: async (_tend, params) => {
          const change = String(params.change)
          shop.reads.push(change)
          const state = shop.states.get(change)
          const held = shop.held
          if (held !== null) await held
          if (state === undefined) throw new Error(`no change ${change} in the shop`)
          return { from: "Shop", items: [], state }
        },
      },
      jobs: {
        shape: "list",
        every: MINUTE,
        read: async () => {
          shop.reads.push("jobs")
          return { from: "Shop", items: [], counts: { started: shop.started, of: 4 } }
        },
      },
    },
    base: false,
    supervises: null,
    skills: [],
    components: {},
    results: [],
    ended: async () => {},
  })

const noter = defineRole({ id: "noter", tools: ["board.note", "board.erase", "board.description", "messages.ask"], listens: [], skills: [], settings: [], secrets: [], board: "board.garden", helpers: [], carries: [], worksIn: { kind: "folder" }, programTools: "all", palette: "role-1", offeredFirst: false })

const QUESTION = { question: "Start the four tickets now?", options: [{ label: "Start them", consequence: "the four tickets start", lean: true }, { label: "Wait", consequence: "nothing starts yet", lean: false }] }

const ASKING = { key: "start-tickets", holdsUp: "the four tickets", answerWithinMinutes: 45, argument: { kind: "none" }, context: "deciding whether the tickets start", questions: [QUESTION], wait: { kind: "assumption", assumption: "they start" } }

const planOf = (ask: AskId): string =>
  [
    'root = Stack("stack", [decision, release, other, summary])',
    `decision = Fact("decision", "Decision", "garden.ask", "ask=${ask}", "state")`,
    'release = Fact("release", "Release", "shop.change", "change=41", "state")',
    'other = Fact("other", "Other change", "shop.change", "change=42", "state")',
    'summary = Cited("summary", ["decision", "release"], "Waiting for your decision before release 41.")',
  ].join("\n")

const askOf = async (tend: Tend): Promise<AskId> => {
  const answer = await tend.call("messages.ask", ASKING as unknown as Json)
  if (answer.kind !== "queued" || answer.condition.on.kind !== "asks") throw new Error(`the ask was not raised: ${JSON.stringify(answer)}`)
  return answer.condition.on.asks[0]!
}

const valueOf = (notes: NoteFacts, id: string): string => {
  const observed = notes.facts.find((one) => one.id === id)?.observed
  return observed === undefined ? "missing" : observed.kind === "now" || observed.kind === "kept" ? observed.value : observed.kind
}

const planted = async () => {
  const shop: Shop = { states: new Map([["41", "open"], ["42", "open"]]), reads: [], started: 0, held: null }
  const b = await readingDaemon([board, messages, shopOf(shop)], [noter])
  const tend = await b.wear("noter")
  if (tend.caller.who.kind !== "tendy") throw new Error("the bench wore no Tendy")
  const me: TendyId = tend.caller.who.tendy
  const turns = async (): Promise<number> => (await b.tendOf(b.home)).roster().entries.find((one) => one.id === me)?.turns ?? 0
  const quiet = async () => ({ turns: await turns(), letters: (await b.letters(me)).length, delivered: b.delivered().length, fyis: (await b.fyis(me)).length })
  return { shop, b, tend, me, quiet }
}

describe("on the daemon, a note's facts stay current with no turn of its Tendy", () => {
  test("an answered Ask, a closed change and a merged other change reach the note with no redraw, the cited words are marked, and no Tendy is woken", async () => {
    const { shop, b, tend, me, quiet } = await planted()
    const ask = await askOf(tend)
    await b.advance(MINUTE)
    const unread = await tend.call("board.note", { name: "plan", title: "Plan", statements: planOf(ask) })
    await b.advance(MINUTE)
    const unchecked = b.noteFacts(me).cited[0]?.cited
    const written = await tend.call("board.note", { name: "plan", title: "Plan", statements: planOf(ask) })
    const before = { notes: b.noteFacts(me), quiet: await quiet() }
    await b.answer(ask, "Start them")
    await b.advance(MINUTE)
    await b.acted()
    const answered = await quiet()
    shop.states.set("41", "closed")
    shop.states.set("42", "merged")
    await b.advance(MINUTE)
    await b.acted()
    await b.advance(MINUTE)
    await b.acted()
    const after = b.noteFacts(me)
    expect([unread.kind, unchecked, written.kind]).toEqual(["done", { kind: "unverified", unread: ["Release"] }, "done"])
    expect([valueOf(before.notes, "decision"), valueOf(before.notes, "release"), before.notes.cited[0]?.cited.kind]).toEqual(["waits on the person", "open", "current"])
    expect([valueOf(after, "decision"), valueOf(after, "release"), valueOf(after, "other")]).toEqual(["answered", "closed", "merged"])
    expect(after.cited[0]?.cited).toEqual({
      kind: "stale",
      changed: [
        { fact: "decision", label: "Decision", was: "waits on the person", now: "answered" },
        { fact: "release", label: "Release", was: "open", now: "closed" },
      ],
    })
    expect([before.quiet, answered.letters - before.quiet.letters, await quiet()]).toEqual([{ turns: 0, letters: 0, delivered: 0, fyis: 0 }, 1, answered])
  })

  test("a hundred Facts on one source read it once a cycle, and a second source once more, however many Facts name them", async () => {
    const { shop, b, tend } = await planted()
    const many = Array.from({ length: 100 }, (_, at) => `f${at} = Fact("f${at}", "Release", "shop.change", "change=41", "state")`)
    await tend.call("board.note", { name: "many", title: "Many", statements: [`root = Stack("stack", [${many.map((_, at) => `f${at}`).join(", ")}, other])`, ...many, 'other = Fact("other", "Other", "shop.change", "change=42", "state")'].join("\n") })
    await b.advance(MINUTE)
    shop.reads.splice(0)
    await b.advance(MINUTE)
    await b.advance(MINUTE)
    const counted = [shop.reads.filter((one) => one === "41").length, shop.reads.filter((one) => one === "42").length]
    expect(counted).toEqual([2, 2])
  })

  test("a failed read keeps the last value with why, recovers when the source does, and the Tendy reads what the board shows without a read of its own", async () => {
    const { shop, b, tend, me } = await planted()
    const ask = await askOf(tend)
    await tend.call("board.note", { name: "plan", title: "Plan", statements: planOf(ask) })
    await b.advance(MINUTE)
    await tend.call("board.note", { name: "plan", title: "Plan", statements: planOf(ask) })
    shop.states.delete("41")
    await b.advance(MINUTE)
    const failing = b.noteFacts(me).facts.find((one) => one.id === "release")?.observed
    const readsBefore = shop.reads.length
    const described = await tend.call("board.description", {})
    const live = described.kind === "done" ? (described.done as { readonly live?: readonly string[] }).live ?? [] : []
    expect(shop.reads.length).toBe(readsBefore)
    expect(failing?.kind).toBe("kept")
    expect(live.find((line) => line.startsWith("plan/release"))).toContain("open, last read")
    expect(live.find((line) => line.startsWith("plan/release"))).toContain("no change 41 in the shop")
    shop.states.set("41", "closed")
    await b.advance(10 * MINUTE)
    const recovered = await tend.call("board.description", {})
    const now = recovered.kind === "done" ? (recovered.done as { readonly live?: readonly string[]; readonly maintains?: string }) : {}
    expect([valueOf(b.noteFacts(me), "release"), now.live?.find((line) => line.startsWith("plan/release"))?.startsWith("plan/release, Release: closed, read"), now.live?.some((line) => line.startsWith("plan/summary may be stale")), now.maintains?.includes("no turn of yours")]).toEqual(["closed", true, true, true])
  })

  test("an erased note leaves no reads of its own behind", async () => {
    const { shop, b, tend } = await planted()
    const ask = await askOf(tend)
    await tend.call("board.note", { name: "plan", title: "Plan", statements: planOf(ask) })
    await b.advance(MINUTE)
    await tend.call("board.erase", { kind: "note", name: "plan" })
    await b.advance(MINUTE)
    shop.reads.splice(0)
    await b.advance(5 * MINUTE)
    expect(shop.reads).toEqual([])
  })
})

describe("on the daemon, a comment on a note whose facts move before the Tendy reads it", () => {
  test("keeps the person's words on the note they chose, carries what the note showed then, and the Tendy reads what is true now, through a restart, raising nothing", async () => {
    const { shop, b, tend, me } = await planted()
    const ask = await askOf(tend)
    await tend.call("board.note", { name: "plan", title: "Plan", statements: planOf(ask) })
    await b.advance(MINUTE)
    await b.answer(ask, "Start them")
    await b.advance(MINUTE)
    const sent = await b.comment({ kind: "comments", to: me, comments: [{ about: { kind: "part", name: "plan", on: { kind: "page" } }, body: "Can we move forward?" }] }, "comment-1")
    shop.states.set("41", "closed")
    await b.advance(MINUTE)
    await b.restart()
    await b.advance(MINUTE)
    const letter = (await b.letters(me)).find((one) => one.includes("Can we move forward?")) ?? ""
    const described = await (await b.tendOf(me)).call("board.description", {})
    const live = described.kind === "done" ? ((described.done as { readonly live?: readonly string[] }).live ?? []) : []
    expect(sent.kind).toBe("done")
    expect([letter.includes("On plan: Can we move forward?"), letter.includes("- plan/decision, Decision: answered"), letter.includes("- plan/release, Release: open, read"), letter.includes("board.description reads what they show now")]).toEqual([true, true, true, true])
    expect([live.some((line) => line.startsWith("plan/release, Release: closed")), live.some((line) => line.startsWith("plan/summary may be stale"))]).toEqual([true, true])
    expect(b.asks().filter((one) => one.from === me)).toEqual([])
  })
})

describe("on the daemon, Cited words are kept per note", () => {
  test("two notes that each cite their own Fact under one Cited id keep their own staleness", async () => {
    const { shop, b, tend, me } = await planted()
    const noteOf = (fact: string, change: string) => ['root = Stack("stack", [f, summary])', `f = Fact("${fact}", "${fact}", "shop.change", "change=${change}", "state")`, `summary = Cited("summary", ["${fact}"], "Change ${change} is open.")`].join("\n")
    const notes = async () => [await tend.call("board.note", { name: "a", title: "A", statements: noteOf("rel", "41") }), await tend.call("board.note", { name: "b", title: "B", statements: noteOf("other", "42") })]
    await notes()
    await b.advance(MINUTE)
    const [a, other] = await notes()
    shop.states.set("41", "closed")
    await b.advance(MINUTE)
    const cited = b.noteFacts(me).cited.map((one) => [one.note, one.id, one.cited.kind]).sort()
    expect([a?.kind, other?.kind, cited]).toEqual(["done", "done", [["a", "summary", "stale"], ["b", "summary", "current"]]])
  })
})

describe("on the daemon, a Fact gives its source only what the source takes", () => {
  test("a Fact giving a parameter its source does not take, or missing one it needs, is refused, and Facts on one change read it once a cycle", async () => {
    const { shop, b, tend } = await planted()
    const noteWith = (params: readonly string[]) => ({ name: "junk", title: "Junk", statements: [`root = Stack("stack", [${params.map((_, at) => `f${at}`).join(", ")}])`, ...params.map((given, at) => `f${at} = Fact("f${at}", "Release", "shop.change", "${given}", "state")`)].join("\n") })
    const junk = await tend.call("board.note", noteWith(["change=41&x=1", "change=41&x=2"]))
    const missing = await tend.call("board.note", noteWith(["nothing=1"]))
    const fine = await tend.call("board.note", noteWith(["change=41", "change=41"]))
    await b.advance(MINUTE)
    shop.reads.splice(0)
    await b.advance(MINUTE)
    const refusal = (answer: typeof junk) => (answer.kind === "refused" ? answer.refusal.why : "")
    expect([junk.kind, refusal(junk).includes("Not taken: x"), missing.kind, refusal(missing).includes("Missing: change"), fine.kind, shop.reads]).toEqual(["refused", true, "refused", true, "done", ["41"]])
  })
})

describe("on the daemon, erasing a note whose Fact another note cites", () => {
  test("the Tendy and the person can each erase it, the citing words then say which Fact left, and the board's other facts stay live", async () => {
    const { shop, b, tend, me } = await planted()
    const status = { name: "status", title: "Status", statements: ['root = Stack("stack", [one])', 'one = Fact("one", "Release", "shop.change", "change=41", "state")'].join("\n") }
    const words = { name: "words", title: "Words", statements: ['root = Stack("stack", [other, said])', 'other = Fact("other", "Other", "shop.change", "change=42", "state")', 'said = Cited("said", ["one"], "Release 41 is open.")'].join("\n") }
    await tend.call("board.note", status)
    await tend.call("board.note", words)
    const byTendy = await tend.call("board.erase", { kind: "note", name: "status" })
    await tend.call("board.note", status)
    const byPerson = await b.erase(me, { kind: "note", name: "status" })
    shop.states.set("42", "merged")
    await b.advance(MINUTE)
    const left = b.noteFacts(me)
    expect([byTendy.kind, byPerson.kind, left.cited.map((one) => one.cited), valueOf(left, "other")]).toEqual(["done", "done", [{ kind: "gone", gone: ["one"] }], "merged"])
  })
})

describe("on the daemon, a comment on a part inside a note", () => {
  test("a comment on a Table, a folded group of it or a Graph node in a note carries what that note showed", async () => {
    const { b, tend, me } = await planted()
    const ask = await askOf(tend)
    const statements = [
      'root = Stack("stack", [decision, jobs, flow])',
      `decision = Fact("decision", "Decision", "garden.ask", "ask=${ask}", "state")`,
      'jobs = Table("Jobs", ["Job", "State"], [["Blocked", [["one", "waits"]]]], true)',
      'flow = Graph("Flow", [["a", "Start", "", "", "", ""], ["b", "Ship", "", "", "", ""]], [["a", "b", ""]])',
    ].join("\n")
    const written = await tend.call("board.note", { name: "plan", title: "Plan", statements })
    await b.advance(MINUTE)
    const on = async (name: string, key: string): Promise<boolean> => {
      await b.comment({ kind: "comments", to: me, comments: [{ about: { kind: "part", name, on: { kind: "page" } }, body: `About ${name}` }] }, key)
      await b.advance(MINUTE)
      return (await b.letters(me)).find((one) => one.includes(`About ${name}`))?.includes("- plan/decision, Decision: waits on the person") ?? false
    }
    expect([written.kind, await on("Jobs", "c-1"), await on("Blocked in Jobs", "c-2"), await on("Start (a) in Flow", "c-3")]).toEqual(["done", true, true, true])
  })
})

describe("B3 on the daemon, checks moving through their states", () => {
  test("a note's card and its summary move with the checks, and an older green read that lands late never replaces a newer one", async () => {
    const { shop, b, tend, me } = await planted()
    shop.states.set("41", "running")
    const statements = ['root = Stack("stack", [checks, summary])', 'checks = Fact("checks", "Checks", "shop.change", "change=41", "state")', 'summary = Cited("summary", ["checks"], "The checks are running.")'].join("\n")
    await tend.call("board.note", { name: "ci", title: "CI", statements })
    await b.advance(MINUTE)
    await tend.call("board.note", { name: "ci", title: "CI", statements })
    const seen: (readonly [string, string])[] = []
    const step = async (state: string): Promise<void> => {
      shop.states.set("41", state)
      await b.advance(MINUTE)
      const now = b.noteFacts(me)
      seen.push([valueOf(now, "checks"), now.cited[0]?.cited.kind ?? "missing"])
    }
    await step("failing")
    await step("passed")
    await step("unknown")
    shop.states.set("41", "passed")
    const late: { release: () => void } = { release: () => {} }
    shop.held = new Promise((resolve) => (late.release = resolve))
    await b.advance(MINUTE)
    shop.held = null
    shop.states.set("41", "unknown")
    const again = await b.again(me, "shop.change", { change: "41" })
    const before = valueOf(b.noteFacts(me), "checks")
    late.release()
    await b.acted()
    expect([seen, again.kind, before, valueOf(b.noteFacts(me), "checks")]).toEqual([
      [["failing", "stale"], ["passed", "stale"], ["unknown", "stale"]],
      "read",
      "unknown",
      "unknown",
    ])
  })
})
