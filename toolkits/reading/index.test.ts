import { describe, expect, test } from "bun:test"

import { actsFor, defineRole, defineToolkit, done, getTendy, refused, type Answer, type Json, type Tend, type TendyId } from "tend"
import { garden, type Garden } from "tend/testing"

import { kindOf } from "../github/fixtures"
import { doneOf } from "../pr/fixtures"
import reading, { ITEM_WORDS, moreLetter, NOT_A_READER, NOTHING_SHOWN, notShownWords, READ_CLAIM_MS, READER_BRIEF, receivingWords, THEN_INPUT, thenWords } from "./index"

const received: Json[] = []

const refusing = { now: false }

const going = { now: false }

const GONE = "the seam no longer holds it"

const held: { gate: Promise<void> | null } = { gate: null }

const SEAM = defineToolkit({
  id: "seam",
  name: "Seam",
  needs: "Needs nothing beside it.",
  settings: [],
  secrets: [],
  tools: {
    go: { says: "Assigns items through reading.", input: { key: "string", under: "string", items: { type: "schema", schema: {} }, then: "string" }, onlyReads: false, calledBy: "anyone", call: async (tend, input) => tend.call("reading.assign", input as unknown as Json) },
    receive: {
      says: "Receives an answer.",
      input: THEN_INPUT,
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend, input) => {
        if (held.gate !== null) await held.gate
        if (refusing.now) return refused("invalid", "the seam is not ready")
        if (going.now) return refused("gone", GONE)
        received.push({ input: input as unknown as Json, by: tend.caller.who.kind === "tendy" ? tend.caller.who.tendy : null })
        return done("received", input.item)
      },
    },
  },
  listens: [],
  base: false,
  supervises: null,
  words: {},
  publishes: {},
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
})

const role = (id: string, tools: readonly string[]) => defineRole({ id, tools, listens: [], skills: [], settings: [], secrets: [], board: "board.garden", helpers: [], carries: [], worksIn: { kind: "folder" }, programTools: "all", palette: "role-1", offeredFirst: false })

const planted = (): Garden => {
  received.length = 0
  refusing.now = false
  going.now = false
  held.gate = null
  return garden({ toolkits: [reading, SEAM], roles: [role("reader", ["reading.next", "reading.answer"]), role("lead", ["seam.go"])] })
}

const idOf = (tend: Tend): TendyId => {
  if (tend.caller.who.kind !== "tendy") throw new Error("not a Tendy")
  return tend.caller.who.tendy
}

const readerOf = (answered: Answer): TendyId => String(doneOf(answered)["reader"]) as TendyId

const why = (answered: Answer): string => (answered.kind === "refused" ? answered.refusal.why : "")

const item = (id: string, words = `Words of ${id}.`): Json => ({ id, words, asks: "Say whether it asks for work, as { verdict }.", about: { shelf: id } })

const assigned = (lead: Tend, items: readonly Json[], under: "caller" | "garden" = "caller", key = "shelf"): Promise<Answer> => lead.call("seam.go", { key, under, items, then: "seam.receive" })

const readers = (g: Garden) => g.record().starts.filter((one) => String(one.role) === "reader")

const nextOf = (as: Tend): Promise<Answer> => as.call("reading.next", {})

const answered = (as: Tend, id: string, answer: Json = { verdict: "nothing" }): Promise<Answer> => as.call("reading.answer", { item: id, answer })


describe("reading.assign gives items to one Reader under a key", () => {
  test("the first assign starts one Reader under the caller, telling nobody, at the tip, briefed to read with reading.next, and answers it with what waits", async () => {
    const g = planted()
    const lead = g.wear("lead")
    const first = await assigned(lead, [item("a"), item("b")])
    const reader = readerOf(first)
    expect([doneOf(first), getTendy(lead.roster(), reader)?.parent, readers(g).map((one) => [one.tells, one.brief]), g.record().mails]).toEqual([{ reader, waiting: 2, state: { kind: "reading" } }, idOf(lead), [["nobody", READER_BRIEF]], []] as never)
  })

  test('under "garden" the Reader starts under the caller\'s garden, so the caller ending does not end it', async () => {
    const g = planted()
    const lead = g.wear("lead")
    const reader = readerOf(await assigned(lead, [item("a")], "garden"))
    await g.leave(idOf(lead), { kind: "person" })
    expect([getTendy(g.roster.roster(), reader)?.parent, getTendy(g.roster.roster(), reader) !== null]).toEqual([lead.caller.garden, true])
  })

  test("an empty key, an under that is neither, items in the wrong shape and a then that names no tool are refused, and nothing starts", async () => {
    const g = planted()
    const lead = g.wear("lead")
    const answers = [
      await lead.call("seam.go", { key: " ", under: "caller", items: [item("a")], then: "seam.receive" }),
      await lead.call("seam.go", { key: "shelf", under: "mine", items: [item("a")], then: "seam.receive" }),
      await lead.call("seam.go", { key: "shelf", under: "caller", items: [{ id: "a", words: "", asks: "x", about: null }], then: "seam.receive" }),
      await lead.call("seam.go", { key: "shelf", under: "caller", items: [item("a"), item("a")], then: "seam.receive" }),
      await lead.call("seam.go", { key: "shelf", under: "caller", items: [item("a")], then: "nowhere" }),
    ]
    expect([answers.map(kindOf), why(answers[3]!), why(answers[4]!), g.record().starts.length]).toEqual([["invalid", "invalid", "invalid", "invalid", "invalid"], ITEM_WORDS, thenWords("nowhere"), 0])
  })

  test("nothing waiting and no Reader starts none", async () => {
    const g = planted()
    const answer = await assigned(g.wear("lead"), [])
    expect([doneOf(answer), g.record().starts.length]).toEqual([{ reader: null, waiting: 0, state: { kind: "idle" } }, 0] as never)
  })

  test("a later assign with new items mails the live Reader once with how many more wait, and the same items again mail nothing and start nothing", async () => {
    const g = planted()
    const lead = g.wear("lead")
    const reader = readerOf(await assigned(lead, [item("a")]))
    const later = await assigned(lead, [item("a"), item("b"), item("c")])
    await assigned(lead, [item("a"), item("b"), item("c")])
    expect([doneOf(later), g.record().mails.map((one) => [one.to, one.body]), readers(g).length]).toEqual([{ reader, waiting: 3, state: { kind: "reading" } }, [[reader, moreLetter(2)]], 1] as never)
  })

  test("two assigns at once start one Reader", async () => {
    const g = planted()
    const lead = g.wear("lead")
    const both = await Promise.all([assigned(lead, [item("a")]), assigned(lead, [item("a")])])
    expect([readerOf(both[0]!) === readerOf(both[1]!), readers(g).length]).toEqual([true, 1])
  })

  test("a Reader that started and was not kept is adopted by the next assign once its start is lost, and is mailed what waits", async () => {
    const g = planted()
    const lead = g.wear("lead")
    const other = g.wear("lead")
    g.breakOnce({ keep: "reading" }, 1)
    const lost = await assigned(lead, [item("a")], "garden")
    const orphan = readers(g)[0]!.tendy
    const held = await assigned(other, [item("a")], "garden")
    g.clock.advance(READ_CLAIM_MS)
    const adopted = await assigned(lead, [item("a")], "garden")
    expect([kindOf(lost), doneOf(held), readerOf(adopted), readers(g).length, g.record().mails.map((one) => [one.to, one.body])]).toEqual(["unreachable", { reader: null, waiting: 1, state: { kind: "starting" } }, orphan, 1, [[orphan, moreLetter(1)]]] as never)
  })

  test("after the Reader ends, the next assign starts one new Reader", async () => {
    const g = planted()
    const lead = g.wear("lead")
    const first = readerOf(await assigned(lead, [item("a")]))
    await g.leave(first, { kind: "person" })
    const second = readerOf(await assigned(lead, [item("a")]))
    expect([second !== first, readers(g).length]).toEqual([true, 2])
  })

  test("a key is the assigner's own: another caller under \"caller\" with the same key gets its own Reader, and its answers are handed back under the key it named", async () => {
    const g = planted()
    const one = readerOf(await assigned(g.wear("lead"), [item("a")]))
    const other = readerOf(await assigned(g.wear("lead"), [item("a")]))
    await nextOf(g.tendOf(other))
    await answered(g.tendOf(other), "a")
    expect([one !== other, readers(g).length, received.map((one) => (one as { readonly input: { readonly key: string } }).input.key)]).toEqual([true, 2, ["shelf"]] as never)
  })

  test("an assign with no items ends the key's Reader, saying why, and forgets the key, so the next assign starts a new Reader and the same items wait again", async () => {
    const g = planted()
    const lead = g.wear("lead")
    const first = readerOf(await assigned(lead, [item("a")]))
    await nextOf(g.tendOf(first))
    await answered(g.tendOf(first), "a")
    const emptied = doneOf(await assigned(lead, []))
    const keys = await g.keys("reading")
    const again = doneOf(await assigned(lead, [item("a")]))
    expect([emptied, g.record().ends.map((one) => one.tendy), keys, again["reader"] !== first, again["waiting"]]).toEqual([{ reader: null, waiting: 0, state: { kind: "idle" } }, [first], [], true, 1] as never)
  })

  test("a Reader that was stopped while shown an item is answered as failed, naming only the items it was told, so the assigner owes those and not one given in the same call", async () => {
    const g = planted()
    const lead = g.wear("lead")
    const reader = readerOf(await assigned(lead, [item("a")]))
    await nextOf(g.tendOf(reader))
    const entry = getTendy(g.roster.roster(), reader)!
    g.roster.put({ ...entry, state: { kind: "stoppedByDaemon" } as never })
    expect(doneOf(await assigned(lead, [item("a"), item("b")]))).toEqual({ reader, waiting: 2, state: { kind: "failed", why: "its Reader was stopped", items: ["a"] } } as never)
  })

  test("a Reader that ends leaves no index of what it read, a key with nothing waiting and no Reader is removed, and one with items still waiting stays for the next Reader", async () => {
    const g = planted()
    const lead = g.wear("lead")
    const done = readerOf(await assigned(lead, [item("a")], "caller", "done"))
    await nextOf(g.tendOf(done))
    await answered(g.tendOf(done), "a")
    const waits = readerOf(await assigned(lead, [item("b")], "caller", "waits"))
    const before = await g.keys("reading")
    await g.leave(done, { kind: "person" })
    await g.leave(waits, { kind: "person" })
    const after = await g.keys("reading")
    const next = readerOf(await assigned(lead, [item("b")], "caller", "waits"))
    expect([before, after, next !== waits, readers(g).length]).toEqual([[`assigned/${idOf(lead)}/done`, `assigned/${idOf(lead)}/waits`, `reader/${done}`, `reader/${waits}`].sort(), [`assigned/${idOf(lead)}/waits`], true, 3] as never)
  })

  test("an assigner that ends with items still waiting leaves none of its keys behind", async () => {
    const g = planted()
    const lead = g.wear("lead")
    const other = g.wear("lead")
    await assigned(lead, [item("a")], "caller", "mine")
    await assigned(other, [item("b")], "caller", "theirs")
    await g.leave(idOf(lead), { kind: "person" })
    expect((await g.keys("reading")).filter((one) => one.startsWith("assigned/"))).toEqual([`assigned/${idOf(other)}/theirs`])
  })

  test("a Reader that could not start is answered as unstarted, with why", async () => {
    const g = planted()
    g.unload("reader")
    const answer = await assigned(g.wear("lead"), [item("a")])
    const state = (doneOf(answer) as { readonly state: { readonly kind: string; readonly why: string } }).state
    expect([state.kind, state.why.startsWith("no role is called reader"), g.record().starts.length]).toEqual(["unstarted", true, 0])
  })
})

describe("reading.next and reading.answer are the Reader's way through what waits", () => {
  const onShelf = async (items: readonly Json[]) => {
    const g = planted()
    const lead = g.wear("lead")
    const reader = readerOf(await assigned(lead, items))
    return { g, lead, reader, as: g.tendOf(reader) }
  }

  test("next shows the next item and how many wait; answer sends { key, item, about, answer } to then as the Reader and the next item follows, until nothing waits", async () => {
    const { as, reader } = await onShelf([item("a"), item("b")])
    const first = doneOf(await nextOf(as))
    const kept = doneOf(await answered(as, "a", { verdict: "needs-change" }))
    const second = doneOf(await nextOf(as))
    await answered(as, "b")
    const none = doneOf(await nextOf(as))
    expect([first, kept, second["item"], none, received[0]]).toEqual([
      { item: "a", words: "Words of a.", asks: "Say whether it asks for work, as { verdict }.", waiting: 2 },
      { kept: true, waiting: 1 },
      "b",
      { item: null, words: null, asks: null, waiting: 0 },
      { input: { key: "shelf", item: "a", about: { shelf: "a" }, answer: { verdict: "needs-change" } }, by: reader },
    ] as never)
  })

  test("an answer for an item next did not last show is refused, and then receives nothing", async () => {
    const { as } = await onShelf([item("a"), item("b")])
    const before = await answered(as, "a")
    await nextOf(as)
    const other = await answered(as, "b")
    expect([why(before), why(other), received]).toEqual([NOTHING_SHOWN, notShownWords("b", "a"), []] as never)
  })

  test("a refusal from then comes back to the Reader as is, the item stays shown, and the next answer is received", async () => {
    const { as } = await onShelf([item("a")])
    await nextOf(as)
    refusing.now = true
    const refusedNow = await answered(as, "a")
    refusing.now = false
    const again = await answered(as, "a")
    expect([why(refusedNow), again]).toEqual(["the seam is not ready", { kind: "done", done: { kept: true, waiting: 0 } }] as never)
  })

  test("two answers at once while then still receives the first reach then once, and the second is refused in words", async () => {
    const { as } = await onShelf([item("a")])
    await nextOf(as)
    const gate = Promise.withResolvers<void>()
    held.gate = gate.promise
    const first = answered(as, "a")
    const second = await answered(as, "a")
    gate.resolve()
    expect([doneOf(await first), why(second), received.length]).toEqual([{ kept: true, waiting: 0 }, receivingWords("a"), 1] as never)
  })

  test("an item answered and assigned again with the same words does not wait again; with new words it does", async () => {
    const { lead, as } = await onShelf([item("a")])
    await nextOf(as)
    await answered(as, "a")
    const same = doneOf(await assigned(lead, [item("a")]))
    const moved = doneOf(await assigned(lead, [item("a", "Other words.")]))
    expect([same["waiting"], moved["waiting"], doneOf(await nextOf(as))["words"]]).toEqual([0, 1, "Other words."] as never)
  })

  test("an assign that replaces the shown item's words clears what was shown, so the old answer is refused", async () => {
    const { lead, as } = await onShelf([item("a")])
    await nextOf(as)
    await assigned(lead, [item("a", "Other words.")])
    expect([why(await answered(as, "a")), received]).toEqual([NOTHING_SHOWN, []] as never)
  })

  test("an item then answers as gone is dropped: the Reader is answered not kept with why and the next item follows, and only the assigner giving it again makes it wait again", async () => {
    const { lead, as } = await onShelf([item("a"), item("b")])
    await nextOf(as)
    going.now = true
    const gone = doneOf(await answered(as, "a"))
    going.now = false
    const following = doneOf(await nextOf(as))
    const without = doneOf(await assigned(lead, [item("b")]))
    const again = doneOf(await assigned(lead, [item("a"), item("b")]))
    expect([gone, following["item"], following["waiting"], without["waiting"], again["waiting"], received]).toEqual([{ kept: false, gone: GONE, waiting: 1 }, "b", 1, 1, 2, []] as never)
  })

  test("anyone who is not the Reader of a key is denied both tools", async () => {
    const { g } = await onShelf([item("a")])
    const stranger = g.wear("reader")
    expect([await nextOf(stranger), await answered(stranger, "a")].map((one) => [kindOf(one), why(one)])).toEqual([["denied", NOT_A_READER], ["denied", NOT_A_READER]])
  })
})

const CRASHES = defineToolkit({
  id: "reading",
  name: "Reading",
  needs: "Needs nothing beside it.",
  settings: [],
  secrets: [],
  tools: {
    crash: {
      says: "Leaves reading's store as a start that crashed would: a claim taken now by the caller, and a Reader started or none.",
      input: { started: "boolean" },
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend, input) => {
        const parent = tend.caller.garden
        if (input.started) await tend.start({ role: "reader", parent: parent as TendyId, name: null, brief: READER_BRIEF, machine: null, route: null, works: { kind: "garden" }, once: null, reads: { kind: "tip" }, tells: "nobody" })
        const kept = { parent, then: "seam.receive", reader: null, starting: { by: actsFor(tend.caller), at: tend.world.clock.now(), once: "crashed" }, receiving: null, waiting: [item("a")], answered: [], told: [], shown: null }
        await tend.store.put(`assigned/${parent}/shelf`, kept as unknown as Json)
        return done("crashed", "shelf")
      },
    },
  },
  listens: [],
  base: false,
  supervises: null,
  words: {},
  publishes: {},
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
})

const CRASH = { ...reading, tools: { ...reading.tools, ...CRASHES.tools } } as unknown as typeof reading

describe("a start that crashed between taking the claim and keeping its Reader", () => {
  const crashed = async (started: boolean) => {
    received.length = 0
    const g = garden({ toolkits: [CRASH, SEAM], roles: [role("reader", ["reading.next", "reading.answer"]), role("lead", ["seam.go", "reading.crash"])] })
    const lead = g.wear("lead")
    await lead.call("reading.crash", { started })
    const before = readers(g).length
    g.clock.advance(30_000)
    const other = g.wear("lead")
    const within = doneOf(await assigned(other, [item("a")], "garden"))
    const at30 = readers(g).length
    g.clock.advance(READ_CLAIM_MS - 30_000)
    const after = await assigned(other, [item("a")], "garden")
    const reader = readerOf(after)
    const shown = doneOf(await nextOf(g.tendOf(reader)))
    return { g, before, within, at30, reader, readers: readers(g), shown }
  }

  test("with a Reader started before the crash: nothing starts in the claim's first minute, and after it that Reader is taken up, reads what waits and is told so", async () => {
    const { g, before, within, at30, reader, readers: started, shown } = await crashed(true)
    expect([before, within, at30, started.length, reader === started[0]!.tendy, shown["item"], g.record().mails.map((one) => [one.to, one.body])]).toEqual([1, { reader: null, waiting: 1, state: { kind: "starting" } }, 1, 1, true, "a", [[reader, moreLetter(1)]]] as never)
  })

  test("with none started before the crash: nothing starts in the claim's first minute, and after it exactly one Reader starts and reads what waits", async () => {
    const { before, within, at30, reader, readers: started, shown } = await crashed(false)
    expect([before, within, at30, started.length, reader === started[0]!.tendy, shown["item"]]).toEqual([0, { reader: null, waiting: 1, state: { kind: "starting" } }, 0, 1, true, "a"] as never)
  })
})
