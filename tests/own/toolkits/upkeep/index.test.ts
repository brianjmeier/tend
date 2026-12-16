import { describe, expect, test } from "bun:test"

import { defineRole, defineToolkit, done, getTendy, refused, type Answer, type Json, type Store, type Tend, type TendyId, type Written } from "tend"
import { garden, type Garden } from "tend/testing"

import upkeep from "./index"
import { CALLS_KEPT, EVIDENCE_CHARS, EVIDENCE_LINES, TITLE_CHARS, TROUBLES_KEPT, WORDS_CHARS } from "./bounds"
import { FAR_READ_MS } from "./reports"

const MINUTE = 60_000
const HOUR = 60 * MINUTE

const STUCK = (shelf: number, holder: string, at: string): string => `the shelf o/shed#${shelf} is held by ${holder} since ${at}\nask its holder to let go`

const lamp = defineToolkit({
  id: "lamp",
  name: "Lamp",
  needs: "Needs nothing beside it.",
  settings: [],
  secrets: [],
  tools: {
    light: { says: "Lights the lamp on a shelf.", input: { shelf: "number", holder: "string" }, onlyReads: false, call: async (tend, input) => refused("denied", STUCK(input.shelf, input.holder, new Date(tend.world.clock.now()).toISOString())) },
    peek: { says: "Looks at the shelf.", input: {}, onlyReads: true, call: async () => done("peeked", "the lamp is cold") },
    snuff: {
      says: "Snuffs the lamp.",
      input: {},
      onlyReads: false,
      call: async () => {
        throw new Error("the snuffer slipped off the wick")
      },
    },
  },
  listens: [],
  words: {}, publishes: {},
  base: false,
  supervises: null,
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
})

const BUILDER = defineRole({ id: "builder", tools: ["lamp.light", "lamp.peek", "lamp.snuff"], listens: [], skills: [], settings: [], secrets: [], board: "board.blank", helpers: [], carries: [], worksIn: { kind: "folder" }, programTools: "all", palette: "role-1", offeredFirst: false })

type Bench = { readonly g: Garden; readonly on: (machine: "fern" | "moss", name: string) => Tend }

const bench = (kit: Parameters<typeof garden>[0]["toolkits"][number]): Bench => {
  const g = garden({ toolkits: [kit, lamp], roles: [BUILDER] })
  g.roster.put({ ...getTendy(g.roster.roster(), g.home)!, machine: "fern" as never })
  const on = (machine: "fern" | "moss", name: string): Tend => {
    const worn = g.wear("builder")
    if (worn.caller.who.kind !== "tendy") throw new Error("the garden wore no Tendy")
    const tendy: TendyId = worn.caller.who.tendy
    g.roster.put({ ...getTendy(g.roster.roster(), tendy)!, name, machine: machine as never, runsOn: { program: "lamp" as never, credential: null, model: "wick-2", modelShown: "wick-2", effort: null } })
    return g.tendOf(tendy)
  }
  return { g, on }
}

const watching = (answers: Answer[]): typeof upkeep => ({
  ...upkeep,
  publishes: upkeep.publishes.map((one) => ({
    ...one,
    read: async (...read: Parameters<typeof one.read>) => {
      answers.push(await read[0].onMachine("moss", "upkeep.here", { since: 0 }))
      return one.read(...read)
    },
  })),
})

const memoryStore = (): Store => {
  const kept = new Map<string, Json>()
  const written: Written = { kind: "written" }
  return {
    get: async (key) => kept.get(key) ?? null,
    put: async (key, value) => (kept.set(key, value), written),
    remove: async (key) => (kept.delete(key), written),
    keys: async () => [...kept.keys()],
    update: async (key, change) => {
      const next = change(kept.get(key) ?? null)
      if (next === null) kept.delete(key)
      if (next !== null) kept.set(key, next)
      return written
    },
    transact: async (change) => {
      for (const [key, next] of change({ get: (key) => kept.get(key) ?? null, keys: () => [...kept.keys()] })) {
        if (next === null) kept.delete(key)
        if (next !== null) kept.set(key, next)
      }
      return written
    },
  }
}

const filed = (title: string, happened: string) => ({ title, tried: "I lit the lamp on the shelf.", happened, expected: "The lamp to light.", evidence: [] })

const refusedThen = async (tendy: Tend, shelf: number, holder: string): Promise<string> => {
  const answer = await tendy.call("lamp.light", { shelf, holder })
  if (answer.kind !== "refused") throw new Error("the lamp lit")
  return answer.refusal.why.split("\n")[0]!
}

type Row = { readonly id: string; readonly reference: string | null; readonly title: string; readonly end: string; readonly tone: string; readonly group: string | null; readonly tags: readonly { readonly word: string }[] }

const rowsOf = (g: Garden): readonly Row[] => {
  const read = g.published("upkeep.reports") as { readonly items: readonly Row[] } | null
  if (read === null) throw new Error("upkeep.reports was not read")
  return read.items
}

const FIRST = "the first filing of this trouble on this machine"

const joinedWords = (count: number): string => `joined ${count} earlier ${count === 1 ? "filing" : "filings"} of this trouble on this machine`

const reported = (machine: string, joined: string): Answer => done("reported", { machine, joined })

const shown = (g: Garden) => rowsOf(g).map((row) => [row.group, row.title, row.end, row.tags.map((tag) => tag.word)])

describe("upkeep.report, filed by a Tendy on its own machine", () => {
  test("a Builder on moss reports after a refused call: it is reported, and Fern's board lists it with moss, its build, its program and model and the refused call", async () => {
    const { g, on } = bench(upkeep)
    const moss = on("moss", "Bracken")
    const why = await refusedThen(moss, 41, "t-4f2a")
    await moss.call("lamp.peek", {})
    const answer = await moss.call("upkeep.report", filed("The lamp will not light", `It said: ${why}`))
    await g.advance(MINUTE)
    expect(answer).toEqual(reported("moss", FIRST))
    expect(rowsOf(g).map((row) => row.reference)).toEqual([null])
    expect(shown(g)).toEqual([["Reported", "The lamp will not light", "once on moss, last a minute ago", ["filed last by Bracken in Home", "running Tend garden.1", "runs lamp with wick-2", "after lamp.light was refused"]]])
  })

  test("a filing kept with the credential its reporter ran on is read: a report filed after it is reported, and both rows are listed with the program and model", async () => {
    const seed = { says: "Keeps a fact as a test seeds it.", input: { key: "string", value: "string" } as const, onlyReads: false, call: async (tend: Tend, input: { readonly key: string; readonly value: string }) => done("seeded", (await tend.store.put(input.key, JSON.parse(input.value))).kind) }
    const { g, on } = bench({ ...upkeep, tools: { ...upkeep.tools, seed } })
    const moss = on("moss", "Bracken")
    const at = "2026-01-05T08:00:00.000Z"
    const runsOn = { program: "lamp", credential: { kind: "home", name: "seat one" }, model: "wick-2", effort: null }
    const facts = { tendy: String(moss.caller.kind === "tendy" ? moss.caller.who.tendy : ""), name: "Bracken", role: "builder", garden: String(g.home), gardenWords: "Home", machine: "moss", build: "garden.1", builtFrom: null, runsOn, calls: [], after: null }
    const filing = { ...filed("The wick is short", "It burned down."), at, facts }
    const shelf = { life: "a moss life", revision: 1, kept: [{ revision: 1, key: "the wick is short", title: filing.title, count: 1, firstAt: at, lastAt: at, latest: filing, earlier: [] }] }
    await moss.call("upkeep.seed", { key: "reports", value: JSON.stringify(shelf) })
    const answer = await moss.call("upkeep.report", filed("The lamp will not light", "It stayed dark."))
    await g.advance(MINUTE)
    expect(answer).toEqual(reported("moss", FIRST))
    expect(rowsOf(g).map((row) => [row.title, row.tags.map((tag) => tag.word).filter((word) => word.startsWith("runs "))])).toEqual([
      ["The lamp will not light", ["runs lamp with wick-2"]],
      ["The wick is short", ["runs lamp with wick-2"]],
    ])
  })

  test("the reports region is drawn as columns, the kind that shows each row's tags under its group", () => {
    expect(upkeep.components["reports"]!.regions.map((region) => region.component)).toEqual(["bound-columns"])
  })

  test("a second filing quoting the same refusal with other ids joins it, and one from a Tendy on fern joins the same row, which then names both machines", async () => {
    const { g, on } = bench(upkeep)
    const moss = on("moss", "Bracken")
    const fern = on("fern", "Sorrel")
    await moss.call("upkeep.report", filed("The lamp will not light", await refusedThen(moss, 41, "t-4f2a")))
    const second = await moss.call("upkeep.report", filed("Lamp refuses again", `again: ${await refusedThen(moss, 97, "t-9c1e")}`))
    await g.advance(MINUTE)
    const twice = shown(g)
    const third = await fern.call("upkeep.report", filed("Cannot light the lamp", await refusedThen(fern, 12, "t-0b77")))
    await g.advance(2 * HOUR)
    expect([second, third]).toEqual([reported("moss", joinedWords(1)), reported("fern", FIRST)])
    expect(twice.map(([, title, end]) => [title, end])).toEqual([["The lamp will not light", "twice on moss, last a minute ago"]])
    expect(shown(g).map(([, title, end, tags]) => [title, end, tags!.slice(0, 2)])).toEqual([["The lamp will not light", "3 times on fern and moss, last 2 hours ago", ["filed last by Sorrel in Home", "on fern, running Tend garden.1"]]])
  })

  test("reports with no refusal quoted fold only when their titles match, and Upkeep's own calls are never among the calls a report quotes", async () => {
    const { g, on } = bench(upkeep)
    const moss = on("moss", "Bracken")
    const empty = await moss.call("upkeep.report", { ...filed("The lamp hums", "x"), tried: "" })
    const quoting = await moss.call("upkeep.report", filed("The lamp hums", "It said: the report's tried is empty: say what you tried"))
    const same = await moss.call("upkeep.report", filed("the lamp   HUMS", "it hums louder"))
    const other = await moss.call("upkeep.report", filed("The lamp flickers", "it flickers"))
    await g.advance(MINUTE)
    expect([empty.kind, quoting, same, other]).toEqual(["refused", reported("moss", FIRST), reported("moss", joinedWords(1)), reported("moss", FIRST)])
    expect(rowsOf(g).map((row) => [row.title, row.end])).toEqual([
      ["The lamp hums", "twice on moss, last a minute ago"],
      ["The lamp flickers", "once on moss, last a minute ago"],
    ])
  })

  test("each empty field is refused in words naming it, a blank line of evidence too, and nothing is kept", async () => {
    const { g, on } = bench(upkeep)
    const moss = on("moss", "Bracken")
    const whys = await Promise.all(
      [{ title: " " }, { tried: "" }, { happened: "\n" }, { expected: "" }, { evidence: ["the lamp", "  "] }].map(async (blank) => {
        const answer = await moss.call("upkeep.report", { ...filed("The lamp hums", "x"), ...blank })
        return answer.kind === "refused" ? answer.refusal.why : answer.kind
      }),
    )
    await g.advance(MINUTE)
    expect(whys).toEqual([
      "the report's title is empty: give it a short title that names the trouble",
      "the report's tried is empty: say what you tried",
      "the report's happened is empty: say what happened",
      "the report's expected is empty: say what you expected to happen",
      "line 2 of the report's evidence is empty: leave it out, or give [] when you saw no lines",
    ])
    expect(rowsOf(g)).toEqual([])
  })

  test("a failed call the report quotes reads as failed, not was failed", async () => {
    const { g, on } = bench(upkeep)
    const moss = on("moss", "Bracken")
    const snuffed = await moss.call("lamp.snuff", {})
    const why = snuffed.kind === "refused" ? snuffed.refusal.why.split("\n")[0]! : "it went well"
    await moss.call("upkeep.report", filed("The snuffer slips", `It said: ${why}`))
    await g.advance(MINUTE)
    expect(shown(g).map(([, , , tags]) => tags!.at(-1))).toEqual(["after lamp.snuff failed"])
  })

  test("each word field over its length and evidence over its count are refused in words that give the limit, and nothing is kept", async () => {
    const { g, on } = bench(upkeep)
    const moss = on("moss", "Bracken")
    const overs = [{ title: "t".repeat(TITLE_CHARS + 1) }, { tried: "x".repeat(WORDS_CHARS + 1) }, { happened: "x".repeat(WORDS_CHARS + 1) }, { expected: "x".repeat(WORDS_CHARS + 1) }, { evidence: Array.from({ length: EVIDENCE_LINES + 1 }, () => "a line") }, { evidence: ["fine", "x".repeat(EVIDENCE_CHARS + 1)] }]
    const whys = await Promise.all(
      overs.map(async (over) => {
        const answer = await moss.call("upkeep.report", { ...filed("The lamp hums", "x"), ...over })
        return answer.kind === "refused" ? answer.refusal.why : answer.kind
      }),
    )
    await g.advance(MINUTE)
    expect([TITLE_CHARS, WORDS_CHARS, EVIDENCE_LINES, EVIDENCE_CHARS]).toEqual([120, 1000, 10, 500])
    expect(whys).toEqual([
      "the report's title is 121 characters, over the 120 Upkeep keeps: shorten it",
      "the report's tried is 1001 characters, over the 1000 Upkeep keeps: shorten it",
      "the report's happened is 1001 characters, over the 1000 Upkeep keeps: shorten it",
      "the report's expected is 1001 characters, over the 1000 Upkeep keeps: shorten it",
      "the report's evidence has 11 lines, over the 10 Upkeep keeps: give only the lines that show the trouble",
      "line 2 of the report's evidence is 501 characters, over the 500 Upkeep keeps: shorten it",
    ])
    expect(rowsOf(g)).toEqual([])
  })

  test("a machine keeps 200 troubles, and past that the one not filed for longest goes", async () => {
    const answers: Answer[] = []
    const { g, on } = bench(watching(answers))
    const moss = on("moss", "Bracken")
    await Array.from({ length: TROUBLES_KEPT + 1 }, (_, at) => at).reduce(async (before, at) => {
      await before
      await moss.call("upkeep.report", filed(`Trouble ${at}`, "x"))
      await g.advance(1_000)
    }, Promise.resolve())
    await g.advance(MINUTE)
    const here = answers.at(-1)!
    const titles = here.kind === "done" ? (here.done["here"] as { readonly rows: readonly { readonly title: string }[] }).rows.map((row) => row.title) : []
    const board = rowsOf(g).map((row) => row.title)
    expect([TROUBLES_KEPT, titles.length, titles.includes("Trouble 0"), titles.includes("Trouble 1"), titles.includes("Trouble 200")]).toEqual([200, 200, false, true, true])
    expect([board.length, board.includes("Trouble 0"), board.includes("Trouble 200")]).toEqual([200, false, true])
  })

  test("a title of 61 emoji is 61 characters, and is kept", async () => {
    const { g, on } = bench(upkeep)
    const answer = await on("moss", "Bracken").call("upkeep.report", filed("🔥".repeat(61), "x"))
    await g.advance(MINUTE)
    expect([answer, rowsOf(g).map((row) => row.title)]).toEqual([reported("moss", FIRST), ["🔥".repeat(61)]])
  })

  test("a filing keeps the reporter's last 3 calls and no more", async () => {
    const { on } = bench(upkeep)
    const moss = on("moss", "Bracken")
    await [41, 42, 43, 44].reduce(async (before, shelf) => (await before, void (await moss.call("lamp.light", { shelf, holder: "t-4f2a" }))), Promise.resolve())
    await moss.call("lamp.peek", {})
    const store = memoryStore()
    await upkeep.tools.report.call({ ...moss, store }, filed("The lamp will not light", "x"))
    const kept = (await store.get("reports")) as { readonly kept: readonly { readonly latest: { readonly facts: { readonly calls: readonly { readonly call: string; readonly outcome: string }[] } } }[] }
    expect([CALLS_KEPT, kept.kept[0]!.latest.facts.calls.map((one) => [one.call, one.outcome])]).toEqual([
      3,
      [
        ["lamp.light", "refused"],
        ["lamp.light", "refused"],
        ["lamp.peek", "done"],
      ],
    ])
  })

  test("words over their length are refused before anything is read from them, so the limit is what a Tendy in an unlisted garden is told", async () => {
    const { on } = bench(upkeep)
    const moss = on("moss", "Bracken")
    const answer = await upkeep.tools.report.call({ ...moss, store: memoryStore(), caller: { ...moss.caller, garden: "t-gone" as never } }, { ...filed("The lamp hums", "x"), tried: "x".repeat(WORDS_CHARS + 1) })
    expect(answer.kind === "refused" ? answer.refusal.kind : answer.kind).toEqual({ kind: "invalid" })
  })

  test("a garden that is not on the roster refuses the filing in words that say so, and nothing is kept", async () => {
    const { on } = bench(upkeep)
    const moss = on("moss", "Bracken")
    const store = memoryStore()
    const answer = await upkeep.tools.report.call({ ...moss, store, caller: { ...moss.caller, garden: "t-gone" as never } }, filed("The lamp hums", "x"))
    expect([answer.kind === "refused" ? answer.refusal.why : answer.kind, await store.keys()]).toEqual(["your garden t-gone is not on the roster here, so the report cannot name it: report again once your garden is listed", []])
  })

  test("the person's press and a Tendy asking for upkeep.here are refused in words, and nothing is kept", async () => {
    const { g, on } = bench(upkeep)
    const pressed = await g.press(g.home).call("upkeep.report", filed("The lamp hums", "x"))
    const asked = await on("moss", "Bracken").call("upkeep.here", { since: 0 })
    await g.advance(MINUTE)
    expect([pressed, asked].map((answer) => (answer.kind === "refused" ? answer.refusal.why : answer.kind))).toEqual([
      "only a Tendy files a report, and Tend attaches its own facts to it: a person or a toolkit's code has none to attach",
      "upkeep.here is for Upkeep's own code, not for a Tendy, so look at the board, under Reports of trouble with Tend",
    ])
    expect(rowsOf(g)).toEqual([])
  })
})

describe("upkeep.reports, read on the machine keeping Home from every machine in the roster", () => {
  test("each machine is read through tend.onMachine and upkeep.here, from the newest revision it last answered", async () => {
    const { g, on } = bench(upkeep)
    const moss = on("moss", "Bracken")
    await moss.call("upkeep.report", filed("The lamp hums", "x"))
    await g.advance(MINUTE)
    await moss.call("upkeep.report", filed("The lamp flickers", "x"))
    await g.advance(MINUTE)
    const asked = g.record().ranOn.map((one): Json => [one.machine, one.call, one.input])
    expect(asked).toEqual([
      ["fern", "upkeep.here", { since: 0 }],
      ["moss", "upkeep.here", { since: 0 }],
      ["fern", "upkeep.here", { since: 0 }],
      ["moss", "upkeep.here", { since: 1 }],
    ])
    expect(rowsOf(g).map((row) => row.title)).toEqual(["The lamp flickers", "The lamp hums"])
  })

  test("a machine that does not answer within 20 s reads as not read, and the machine that answers is read", async () => {
    const { g, on } = bench(upkeep)
    on("moss", "Bracken")
    const pressed = g.press(g.home)
    const quietMoss: Tend = { ...pressed, onMachine: async (machine) => (machine === "moss" ? new Promise<Answer>(() => {}) : done("here", { life: null, newest: 0, rows: [] })) }
    const reports = upkeep.publishes.find((one) => one.name === "reports")!
    const reading = reports.read(quietMoss, {})
    await g.advance(FAR_READ_MS)
    await g.advance(FAR_READ_MS)
    const read = (await reading) as { readonly items: readonly Row[] }
    expect([FAR_READ_MS, read.items.map((row) => [row.group, row.title, row.end])]).toEqual([20_000, [["Machines not read", "moss could not be read", "since just now: it did not answer within 20 s"]]])
  })

  test("with the link to moss down, a filing on moss is still reported, and fern names moss as not read and keeps its last-read rows until it is read again", async () => {
    const { g, on } = bench(upkeep)
    const moss = on("moss", "Bracken")
    await moss.call("upkeep.report", filed("The lamp hums", "x"))
    await g.advance(MINUTE)
    g.breakOnce("onMachine", 1)
    const whileDown = await moss.call("upkeep.report", filed("The lamp hums", "louder"))
    await g.advance(MINUTE)
    const down = shown(g)
    await g.advance(MINUTE)
    expect(whileDown).toEqual(reported("moss", joinedWords(1)))
    expect(down.map(([group, title, end]) => [group, title, end])).toEqual([
      ["Reported", "The lamp hums", "once on moss, last 2 minutes ago"],
      ["Machines not read", "moss could not be read", "since just now: the fake garden broke this once, as it was told to"],
    ])
    expect(shown(g).map(([group, title, end]) => [group, title, end])).toEqual([["Reported", "The lamp hums", "twice on moss, last 2 minutes ago"]])
  })

  test("only what the board draws and who to tell cross: per trouble its key, title, count and times, the latest filer's name, garden, Tend version, program, model and the call before, the Tendies that filed it and the commits their builds were made from, with no words of the report and no other calls", async () => {
    const answers: Answer[] = []
    const { on, g } = bench(watching(answers))
    const moss = on("moss", "Bracken")
    const why = await refusedThen(moss, 41, "t-4f2a")
    await moss.call("lamp.peek", {})
    await moss.call("upkeep.report", { title: "The lamp will not light", tried: "I lit the Wickmoor lamp maker's lamp.", happened: `It said: ${why}`, expected: "The ledger lamp lit.", evidence: ["ledger THISTLE-2291"] })
    await g.advance(MINUTE)
    const here = answers.at(-1)!
    const answered = here.kind === "done" ? (here.done["here"] as { readonly newest: number; readonly rows: readonly Json[] }) : null
    const row = answered?.rows[0] as { readonly [field: string]: Json }
    const said = JSON.stringify(answered)
    expect([Object.keys(answered ?? {}).sort(), Object.keys(row).sort(), row["latest"]]).toEqual([
      ["life", "newest", "rows"],
      ["builtFrom", "count", "firstAt", "key", "lastAt", "latest", "reporters", "revision", "title"],
      { name: "Bracken", garden: "Home", version: "garden.1", runs: { program: "lamp", model: "wick-2" }, after: { call: "lamp.light", outcome: "refused" } },
    ])
    expect(row["reporters"]).toEqual([String(moss.caller.kind === "tendy" ? moss.caller.who.tendy : null)])
    expect(["Wickmoor", "ledger", "THISTLE", "shelf", "t-4f2a", "peek"].filter((word) => said.includes(word))).toEqual([])
  })

  test("a machine whose Tendies have all left is still read, so its troubles stay on the board", async () => {
    const { g, on } = bench(upkeep)
    const moss = on("moss", "Bracken")
    await moss.call("upkeep.report", filed("The lamp hums", "x"))
    await g.advance(MINUTE)
    const left = getTendy(g.roster.roster(), moss.caller.kind === "tendy" ? moss.caller.who.tendy : g.home)!
    g.roster.put({ ...left, machine: "fern" as never })
    await g.advance(MINUTE)
    expect([g.record().ranOn.at(-1)?.machine, shown(g).map(([group, title, end]) => [group, title, end])]).toEqual(["moss", [["Reported", "The lamp hums", "once on moss, last 2 minutes ago"]]])
  })

  test("a machine whose store was cleared and has filed again is read again from the start, and its old rows go, though its count climbed back to the one kept", async () => {
    const { g } = bench(upkeep)
    const crossing = (title: string, revision: number): Json => ({ key: "0".repeat(63) + String(revision), revision, title, count: 1, firstAt: "2026-12-02T09:00:00.000Z", lastAt: "2026-12-02T09:00:00.000Z", latest: { name: "Bracken", garden: "Home", version: "garden.1", runs: null, after: null }, reporters: [], builtFrom: [] })
    const answers: readonly Answer[] = [
      done("here", { life: "id-1", newest: 1, rows: [crossing("The lamp hums", 1)] }),
      done("here", { life: "id-2", newest: 1, rows: [] }),
      done("here", { life: "id-2", newest: 1, rows: [crossing("The wick is new", 1)] }),
    ]
    const asked: Json[] = []
    const pressed = g.press(g.home)
    const scripted: Tend = { ...pressed, roster: () => ({ ...pressed.roster(), entries: pressed.roster().entries.map((entry) => ({ ...entry, machine: "fern" as never })) }), onMachine: async (machine, _call, input) => (asked.push(input as Json), machine === "fern" ? answers[asked.length - 1]! : done("here", { life: null, newest: 0, rows: [] })) }
    const reports = upkeep.publishes.find((one) => one.name === "reports")!
    await reports.read(scripted, {})
    const again = (await reports.read(scripted, {})) as { readonly items: readonly Row[] }
    expect([asked, again.items.map((row) => row.title)]).toEqual([[{ since: 0 }, { since: 1 }, { since: 0 }], ["The wick is new"]])
  })
})
