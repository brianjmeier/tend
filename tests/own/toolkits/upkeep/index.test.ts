import { describe, expect, test } from "bun:test"

import { defineRole, defineToolkit, done, getTendy, refused, type Answer, type Json, type Tend, type TendyId } from "tend"
import { garden, type Garden } from "tend/testing"

import upkeep from "./index"
import { FAR_READ_MS } from "./reports"

const MINUTE = 60_000
const HOUR = 60 * MINUTE

const STUCK = (shelf: number, holder: string, at: string): string => `the shelf o/shed#${shelf} is held by ${holder} since ${at}\nask its holder to let go`

const lamp = defineToolkit({
  id: "lamp",
  name: "Lamp",
  settings: [],
  secrets: [],
  tools: {
    light: { says: "Lights the lamp on a shelf.", input: { shelf: "number", holder: "string" }, onlyReads: false, call: async (tend, input) => refused("denied", STUCK(input.shelf, input.holder, new Date(tend.world.clock.now()).toISOString())) },
    peek: { says: "Looks at the shelf.", input: {}, onlyReads: true, call: async () => done("peeked", "the lamp is cold") },
  },
  listens: [],
  publishes: {},
  base: false,
  supervises: null,
  parts: {},
  skills: [],
  components: {},
  ended: async () => {},
})

const BUILDER = defineRole({ id: "builder", tools: ["lamp.light", "lamp.peek"], listens: [], skills: [], settings: [], secrets: [], board: "board.blank", helpers: [], carries: [], worksIn: { kind: "folder" }, programTools: "all", palette: "role-1", offeredFirst: false })

type Bench = { readonly g: Garden; readonly on: (machine: "fern" | "moss", name: string) => Tend }

const bench = (): Bench => {
  const g = garden({ toolkits: [upkeep, lamp], roles: [BUILDER] })
  g.roster.put({ ...getTendy(g.roster.roster(), g.home)!, machine: "fern" as never })
  const on = (machine: "fern" | "moss", name: string): Tend => {
    const worn = g.wear("builder")
    if (worn.caller.who.kind !== "tendy") throw new Error("the garden wore no Tendy")
    const tendy: TendyId = worn.caller.who.tendy
    g.roster.put({ ...getTendy(g.roster.roster(), tendy)!, name, machine: machine as never, runsOn: { program: "lamp" as never, model: "wick-2", effort: null } })
    return g.tendOf(tendy)
  }
  return { g, on }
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

const shown = (g: Garden) => rowsOf(g).map((row) => [row.group, row.title, row.end, row.tags.map((tag) => tag.word)])

describe("upkeep.report, filed by a Tendy on its own machine", () => {
  test("a Builder on moss reports after a refused call: it is reported, and Fern's board lists it with moss, its build, its program and model and the refused call", async () => {
    const { g, on } = bench()
    const moss = on("moss", "Bracken")
    const why = await refusedThen(moss, 41, "t-4f2a")
    await moss.call("lamp.peek", {})
    const answer = await moss.call("upkeep.report", filed("The lamp will not light", `It said: ${why}`))
    await g.advance(MINUTE)
    expect(answer).toEqual(done("reported", { machine: "moss", number: 1, joined: 0 }))
    expect(rowsOf(g).map((row) => row.reference)).toEqual([null])
    expect(shown(g)).toEqual([["Reported", "The lamp will not light", "once on moss, last a minute ago", ["filed last by Bracken in Yarrow's garden", "running Tend garden.1", "runs lamp with wick-2", "after lamp.light was refused"]]])
  })

  test("the reports region is drawn as columns, the kind that shows each row's tags under its group", () => {
    expect(upkeep.components["reports"]!.regions.map((region) => region.component)).toEqual(["bound-columns"])
  })

  test("a second filing quoting the same refusal with other ids joins it, and one from a Tendy on fern joins the same row, which then names both machines", async () => {
    const { g, on } = bench()
    const moss = on("moss", "Bracken")
    const fern = on("fern", "Sorrel")
    await moss.call("upkeep.report", filed("The lamp will not light", await refusedThen(moss, 41, "t-4f2a")))
    const second = await moss.call("upkeep.report", filed("Lamp refuses again", `again: ${await refusedThen(moss, 97, "t-9c1e")}`))
    await g.advance(MINUTE)
    const twice = shown(g)
    const third = await fern.call("upkeep.report", filed("Cannot light the lamp", await refusedThen(fern, 12, "t-0b77")))
    await g.advance(2 * HOUR)
    expect([second, third]).toEqual([done("reported", { machine: "moss", number: 1, joined: 1 }), done("reported", { machine: "fern", number: 1, joined: 0 })])
    expect(twice.map(([, title, end]) => [title, end])).toEqual([["The lamp will not light", "twice on moss, last a minute ago"]])
    expect(shown(g).map(([, title, end, tags]) => [title, end, tags!.slice(0, 2)])).toEqual([["The lamp will not light", "3 times on fern and moss, last 2 hours ago", ["filed last by Sorrel in Yarrow's garden", "on fern, running Tend garden.1"]]])
  })

  test("reports with no refusal quoted fold only when their titles match, and Upkeep's own calls are never among the calls a report quotes", async () => {
    const { g, on } = bench()
    const moss = on("moss", "Bracken")
    const empty = await moss.call("upkeep.report", { ...filed("The lamp hums", "x"), tried: "" })
    const quoting = await moss.call("upkeep.report", filed("The lamp hums", "It said: the report's tried is empty: say what you tried"))
    const same = await moss.call("upkeep.report", filed("the lamp   HUMS", "it hums louder"))
    const other = await moss.call("upkeep.report", filed("The lamp flickers", "it flickers"))
    await g.advance(MINUTE)
    expect([empty.kind, quoting, same, other]).toEqual(["refused", done("reported", { machine: "moss", number: 1, joined: 0 }), done("reported", { machine: "moss", number: 1, joined: 1 }), done("reported", { machine: "moss", number: 2, joined: 0 })])
    expect(rowsOf(g).map((row) => [row.id, row.title, row.end])).toEqual([
      ["words:the lamp hums", "The lamp hums", "twice on moss, last a minute ago"],
      ["words:the lamp flickers", "The lamp flickers", "once on moss, last a minute ago"],
    ])
  })

  test("each empty field is refused in words naming it, a blank line of evidence too, and nothing is kept", async () => {
    const { g, on } = bench()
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

  test("the person's press and a Tendy asking for upkeep.here are refused in words, and nothing is kept", async () => {
    const { g, on } = bench()
    const pressed = await g.press(g.home).call("upkeep.report", filed("The lamp hums", "x"))
    const asked = await on("moss", "Bracken").call("upkeep.here", { since: 0 })
    await g.advance(MINUTE)
    expect([pressed, asked].map((answer) => (answer.kind === "refused" ? answer.refusal.why : answer.kind))).toEqual([
      "only a Tendy files a report, and Tend attaches its own facts to it: a person or a toolkit's code has none to attach",
      "upkeep.here is read by Upkeep's own code through Tend and never by a Tendy, so look at the board, under Reports of trouble with Tend",
    ])
    expect(rowsOf(g)).toEqual([])
  })
})

describe("upkeep.reports, read on the machine keeping Home from every machine in the roster", () => {
  test("each machine is read through tend.onMachine and upkeep.here, from the newest revision it last answered", async () => {
    const { g, on } = bench()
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
    const { g, on } = bench()
    on("moss", "Bracken")
    const pressed = g.press(g.home)
    const quietMoss: Tend = { ...pressed, onMachine: async (machine) => (machine === "moss" ? new Promise<Answer>(() => {}) : done("here", { machine, build: "garden.1", newest: 0, rows: [] })) }
    const reports = upkeep.publishes.find((one) => one.name === "reports")!
    const reading = reports.read(quietMoss, {})
    await g.advance(FAR_READ_MS)
    const read = (await reading) as { readonly items: readonly Row[] }
    expect([FAR_READ_MS, read.items.map((row) => [row.group, row.title, row.end])]).toEqual([20_000, [["Machines not read", "moss could not be read", "since just now: it did not answer within 20 s"]]])
  })

  test("with the link to moss down, a filing on moss is still reported, and fern names moss as not read and keeps its last-read rows until it is read again", async () => {
    const { g, on } = bench()
    const moss = on("moss", "Bracken")
    await moss.call("upkeep.report", filed("The lamp hums", "x"))
    await g.advance(MINUTE)
    g.breakOnce("onMachine", 1)
    const whileDown = await moss.call("upkeep.report", filed("The lamp hums", "louder"))
    await g.advance(MINUTE)
    const down = shown(g)
    await g.advance(MINUTE)
    expect(whileDown).toEqual(done("reported", { machine: "moss", number: 1, joined: 1 }))
    expect(down.map(([group, title, end]) => [group, title, end])).toEqual([
      ["Reported", "The lamp hums", "once on moss, last 2 minutes ago"],
      ["Machines not read", "moss could not be read", "since just now: the fake garden broke this once, as it was told to"],
    ])
    expect(shown(g).map(([group, title, end]) => [group, title, end])).toEqual([["Reported", "The lamp hums", "twice on moss, last 2 minutes ago"]])
  })
})
