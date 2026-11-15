import { describe, expect, test } from "bun:test"

import { addRegion, CORE_SOURCES, TendyId, type Answer, type Hand, type Parsed, type Region, type Template } from "../../../../packages/protocol/src/index"
import { FAKE_START, fakeWorld, type FakeWorld } from "../../../../packages/world/src/fake"
import { openWriter, type Writer } from "../state/index"
import { SHIPPED, templates, type Templates } from "./index"

const DIR = "/home/someone/tend/state"
const SHIPPED_IDS = ["home", "garden", "agent", "code-tendy"]

const person: Hand = { kind: "person" }
const mira = TendyId.spelled("t-mira")
const otter = TendyId.spelled("t-otter")
const asMira: Hand = { kind: "tendy", tendy: mira }

type Bench = { readonly fake: FakeWorld; readonly writer: Writer; readonly templates: Templates }

const opened = async (fake: FakeWorld): Promise<Bench> => {
  const answer = await openWriter({ files: fake.files, clock: fake.clock }, DIR, "templates test", [])
  if (answer.kind !== "opened") throw new Error(`the state folder did not open: ${JSON.stringify(answer)}`)
  return { fake, writer: answer.writer, templates: templates({ writer: answer.writer, catalogue: CORE_SOURCES }) }
}

const bench = (): Promise<Bench> => opened(fakeWorld(FAKE_START))

const reopened = async (old: Bench): Promise<Bench> => {
  await old.writer.close()
  return opened(old.fake)
}

const whole = (template: Template): Parsed =>
  template.regions.reduce<Parsed>(
    (built, region) => (built.kind === "refused" ? built : addRegion(built.template, region, CORE_SOURCES)),
    { kind: "template", template: { id: template.id, regions: [] } },
  )

const chat: Region = { id: "chat", title: null, area: { column: 1, row: 1, columns: 6, rows: 1 }, component: "conversation", source: { name: "garden.conversation", params: {} } }
const asks: Region = { id: "asks", title: "Needs you", area: { column: 7, row: 1, columns: 6, rows: 1 }, component: "needs-you", source: { name: "garden.asks", params: {} } }

const billing: Template = { id: "billing", regions: [chat, asks] }

const ids = (listed: readonly Template[]): readonly string[] => listed.map((template) => template.id)

const refusalOf = (answer: Answer) => {
  if (answer.kind !== "refused") throw new Error(`expected a refusal, got ${JSON.stringify(answer)}`)
  return answer.refusal
}

describe("a kept template this version cannot read", () => {
  test("is not listed, and is left as it is: a write, a save and a remove under its id are refused, never written over", async () => {
    const { writer, templates } = await bench()
    await templates.write(billing, person)
    const key = writer.doc().keys()[0]!
    const newer = { ...(writer.doc().part(key) as { readonly [field: string]: unknown }), shape: "next year's" }
    await writer.commit(() => new Map([[key, newer as never]]))

    const answers = [await templates.write(billing, person), await templates.saved(billing, mira, asMira), await templates.remove("billing", person)]

    expect(ids(templates.list())).toEqual(SHIPPED_IDS)
    for (const answer of answers) {
      const refusal = refusalOf(answer)
      expect(refusal.kind).toEqual({ kind: "invalid" })
      expect(refusal.why).toContain("billing is kept in a shape this version cannot read")
    }
    expect(writer.doc().part(key)).toEqual(newer as never)
  })
})

describe("the shipped templates", () => {
  test("a fresh daemon lists the templates Tend ships, in their order, each with regions to show, and keeps none of them in the state document", async () => {
    const { writer, templates } = await bench()

    expect(ids(templates.list())).toEqual(SHIPPED_IDS)
    expect(templates.list().filter((template) => template.regions.length === 0)).toEqual([])
    expect(writer.doc().keys()).toEqual([])
  })

  test("each one is valid by the protocol's own template rules", () => {
    for (const template of SHIPPED) expect(whole(template)).toEqual({ kind: "template", template })
  })

  test("none can be written over, saved over or removed, by anyone, and each refusal names it as shipped", async () => {
    const { writer, templates } = await bench()
    const garden = { id: "garden", regions: [chat] }

    const answers = [await templates.write(garden, person), await templates.saved(garden, mira, asMira), await templates.remove("garden", person)]

    for (const answer of answers) {
      const refusal = refusalOf(answer)
      expect(refusal.kind).toEqual({ kind: "denied" })
      expect(refusal.why).toContain("garden is a template Tend ships")
    }
    expect(templates.list()).toEqual(SHIPPED)
    expect(writer.doc().keys()).toEqual([])
  })
})

describe("the person's templates", () => {
  test("a write keeps the template under its id, one part each, and a second write of that id replaces it", async () => {
    const { writer, templates } = await bench()

    expect(await templates.write(billing, person)).toEqual({ kind: "done", done: expect.objectContaining({ template: "billing" }) })
    await templates.write({ id: "ops", regions: [asks] }, person)
    await templates.write({ id: "billing", regions: [chat] }, person)

    expect(ids(templates.list())).toEqual([...SHIPPED_IDS, "billing", "ops"])
    expect(templates.named("billing")).toEqual({ id: "billing", regions: [chat] })
    expect(writer.doc().keys().map(String)).toEqual(["templates/billing", "templates/ops"])
  })

  test("a template the protocol's rules refuse is refused invalid with the protocol's reasons, and nothing is kept", async () => {
    const { writer, templates } = await bench()
    const overlapping: Template = { id: "crowded", regions: [chat, { ...asks, area: chat.area }] }
    const expected = whole(overlapping)
    if (expected.kind !== "refused") throw new Error("the overlapping template was taken")

    const refusal = refusalOf(await templates.write(overlapping, person))

    expect(refusal.kind).toEqual({ kind: "invalid" })
    expect(refusal.why).toBe(expected.reasons.join(" "))
    expect(templates.named("crowded")).toBeNull()
    expect(writer.doc().keys()).toEqual([])
  })

  test("a template is checked whole, so the refusal names what is wrong in every region at once", async () => {
    const { templates } = await bench()
    const broken: Template = { id: "broken", regions: [{ ...chat, component: "chart" as never }, { ...asks, source: { name: "nowhere", params: {} } }] }
    const why = refusalOf(await templates.write(broken, person)).why
    expect([why.includes('"chart" is not a component'), why.includes('"nowhere" is not a source')]).toEqual([true, true])
  })

  test("a source the daemon's catalogue does not have is refused", async () => {
    const { templates } = await bench()
    const pulls: Template = { id: "pulls", regions: [{ ...chat, component: "bound-list", source: { name: "github.pulls", params: {} } }] }

    expect(refusalOf(await templates.write(pulls, person)).why).toContain('"github.pulls" is not a source')
  })

  test("only the person writes or removes one: a Tendy, Tend and a machine are denied", async () => {
    const { templates } = await bench()
    await templates.write(billing, person)
    const others: readonly Hand[] = [asMira, { kind: "tend" }, { kind: "machine", machine: "devbox" }]

    for (const by of others) {
      expect(refusalOf(await templates.write({ id: "theirs", regions: [] }, by)).kind).toEqual({ kind: "denied" })
      expect(refusalOf(await templates.remove("billing", by)).kind).toEqual({ kind: "denied" })
    }
    expect(ids(templates.list())).toEqual([...SHIPPED_IDS, "billing"])
  })

  test("the person removes one, and one nobody has is refused unknown with the closest names", async () => {
    const { writer, templates } = await bench()
    await templates.write(billing, person)

    expect(await templates.remove("billing", person)).toEqual({ kind: "done", done: expect.objectContaining({ removed: "billing" }) })
    const refusal = refusalOf(await templates.remove("billng", person))

    expect(ids(templates.list())).toEqual(SHIPPED_IDS)
    expect(writer.doc().keys()).toEqual([])
    expect(refusal.kind.kind).toBe("unknown")
  })
})

describe("where a template came from", () => {
  test("a save keeps the template with the garden it was saved from", async () => {
    const { templates } = await bench()

    expect((await templates.saved(billing, mira, asMira)).kind).toBe("done")

    expect(templates.named("billing")).toEqual(billing)
    expect(templates.savedFrom("billing")).toBe(mira)
  })

  test("a write over a saved template keeps the garden the save gave it, and a plain write of a new id has none", async () => {
    const { templates } = await bench()
    await templates.saved(billing, mira, asMira)

    await templates.write({ id: "billing", regions: [asks] }, person)
    await templates.write({ id: "ops", regions: [chat] }, person)

    expect(templates.named("billing")).toEqual({ id: "billing", regions: [asks] })
    expect(templates.savedFrom("billing")).toBe(mira)
    expect(templates.savedFrom("ops")).toBeNull()
  })

  test("a save never replaces a template that is already kept, and a Tendy saves only from itself", async () => {
    const { templates } = await bench()
    await templates.write(billing, person)

    expect(refusalOf(await templates.saved(billing, mira, asMira)).kind).toEqual({ kind: "invalid" })
    expect(refusalOf(await templates.saved({ id: "ops", regions: [] }, otter, asMira)).kind).toEqual({ kind: "denied" })
    expect(templates.savedFrom("billing")).toBeNull()
    expect(templates.named("ops")).toBeNull()
  })
})

describe("reopening", () => {
  test("a daemon reopened on the folder lists the same templates in the same order, in the order they were first written", async () => {
    const first = await bench()
    await first.templates.write({ id: "zeta", regions: [chat] }, person)
    await first.templates.saved({ id: "alpha", regions: [asks] }, mira, asMira)
    await first.templates.write({ id: "zeta", regions: [asks] }, person)
    const before = first.templates.list()

    const second = await reopened(first)

    expect(ids(before)).toEqual([...SHIPPED_IDS, "zeta", "alpha"])
    expect(second.templates.list()).toEqual(before)
    expect(second.templates.savedFrom("alpha")).toBe(mira)
  })

  test("a template removed and written again goes to the end", async () => {
    const { templates } = await bench()
    await templates.write({ id: "zeta", regions: [] }, person)
    await templates.write({ id: "alpha", regions: [] }, person)

    await templates.remove("zeta", person)
    await templates.write({ id: "zeta", regions: [] }, person)

    expect(ids(templates.list())).toEqual([...SHIPPED_IDS, "alpha", "zeta"])
  })
})

describe("named", () => {
  test("answers a shipped or kept template by id, and null for one nobody has", async () => {
    const { templates } = await bench()
    await templates.write(billing, person)

    expect(templates.named("agent")).toEqual(SHIPPED[2]!)
    expect(templates.named("billing")).toEqual(billing)
    expect(templates.named("gardn")).toBeNull()
  })
})
