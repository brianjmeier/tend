import { describe, expect, test } from "bun:test"

import { BuildId, type Json } from "../../../../packages/protocol/src/index"
import { FAKE_START, fakeWorld, type FakeWorld } from "../../../../packages/world/src/fake"
import type { Files } from "../../../../packages/world/src/index"
import { BEFORE_SLOT, beforeSlotOf, generations, openBuildWriter, openWriter, parsePartKey, restore, type Change, type Doc, type Opened, type Writer } from "./index"
import { readIndex, readParts, readSlots } from "./disk"

// memFiles.cut() empties every file written without a flush and drops every file made in a folder
// not flushed since, but it never loses or reorders a rename, so a missing folder flush after a
// rename-only step would pass here unseen.

const DIR = "/home/someone/tend/state"

const A0 = BuildId.spelled("0.1.0+aaaaaaa")
const A = BuildId.spelled("0.1.1+bbbbbbb")
const B = BuildId.spelled("0.1.2+ccccccc")

class PowerCut extends Error {}

type Budget = { left: number }

const crashing = (inner: Files, budget: Budget): Files => {
  const spend = (): void => {
    if (budget.left <= 0) throw new PowerCut("the power went out")
    budget.left -= 1
  }
  return {
    ...inner,
    copyPrivate: async (from, to, most) => { spend(); return inner.copyPrivate(from, to, most) },
    placeNew: async (from, to) => { spend(); return inner.placeNew(from, to) },
    writeAtomic: async (path, bytes) => { spend(); await inner.writeAtomic(path, bytes) },
    writePrivate: async (path, bytes) => { spend(); await inner.writePrivate(path, bytes) },
    writeDurable: async (path, bytes) => { spend(); await inner.writeDurable(path, bytes) },
    flushFolder: async (path) => { spend(); await inner.flushFolder(path) },
    appendPrivate: async (path, bytes) => { spend(); await inner.appendPrivate(path, bytes) },
    writeProgram: async (path, bytes) => { spend(); await inner.writeProgram(path, bytes) },
    createDirAll: async (path) => { spend(); await inner.createDirAll(path) },
    symlink: async (original, link) => { spend(); await inner.symlink(original, link) },
    rename: async (from, to) => { spend(); await inner.rename(from, to) },
    remove: async (path) => { spend(); await inner.remove(path) },
  }
}

type Place = { readonly files: Files; readonly clock: FakeWorld["clock"] }

type Values = Readonly<Record<string, Json>>

type Changes = readonly Readonly<Record<string, Json | null>>[]

type Revision = { readonly revision: number; readonly values: Values }

type Scenario = {
  readonly name: string
  readonly outcomes: readonly Revision[]
  play(place: Place, armed: () => void): Promise<void>
  reopen(place: Place): Promise<Opened>
  alsoHolds(files: Files, doc: Doc): Promise<void>
}

const put = (values: Readonly<Record<string, Json | null>>): Change =>
  new Map(Object.entries(values).map(([text, value]) => {
    const key = parsePartKey(text)
    if (typeof key !== "string") throw new Error(`${text} is not a part key`)
    return [key, value]
  }))

const partsOf = (doc: Doc): Values => Object.fromEntries(doc.keys().map((key) => [key, doc.part(key)]))

const writerOf = (opened: Opened): Writer => {
  if (opened.kind !== "opened") throw new Error(`the state did not open: ${opened.kind}`)
  return opened.writer
}

const committing = async (place: Place, opening: Promise<Opened>, changes: Changes, armed: () => void, last: Readonly<Record<string, Json | null>>): Promise<void> => {
  const writer = writerOf(await opening)
  try {
    for (const change of changes) await writer.commit(() => put(change))
    armed()
    await writer.commit(() => put(last))
  } finally {
    await writer.close()
  }
}

const FOUR_REVISIONS: Changes = [{ "notes/a": 1, "notes/keep": "same" }, { "notes/a": 2 }, { "notes/a": 3 }, { "notes/a": 4 }]

const nothingMore = async (): Promise<void> => undefined

const oneKey: Scenario = {
  name: "a commit that changes one part, with every older generation kept",
  outcomes: [{ revision: 4, values: { "notes/a": 4, "notes/keep": "same" } }, { revision: 5, values: { "notes/a": 5, "notes/keep": "same" } }],
  play: (place, armed) => committing(place, openWriter(place, DIR, "daemon 1"), FOUR_REVISIONS, armed, { "notes/a": 5 }),
  reopen: (place) => openWriter(place, DIR, "daemon 2"),
  alsoHolds: nothingMore,
}

const addChangeRemove: Scenario = {
  name: "a commit that adds, changes and removes parts",
  outcomes: [{ revision: 4, values: { "notes/a": 4, "notes/b": "b4", "notes/c": "c" } }, { revision: 5, values: { "notes/a": 5, "notes/c": "c", "notes/d": "new" } }],
  play: (place, armed) =>
    committing(place, openWriter(place, DIR, "daemon 1"), [1, 2, 3, 4].map((r) => ({ "notes/a": r, "notes/b": `b${r}`, "notes/c": "c" })), armed, { "notes/a": 5, "notes/b": null, "notes/d": "new" }),
  reopen: (place) => openWriter(place, DIR, "daemon 2"),
  alsoHolds: nothingMore,
}

const restoring: Scenario = {
  name: "restoring the oldest kept generation",
  outcomes: [{ revision: 4, values: { "notes/a": 4, "notes/keep": "same" } }, { revision: 5, values: { "notes/a": 1, "notes/keep": "same" } }],
  play: async (place, armed) => {
    const writer = writerOf(await openWriter(place, DIR, "daemon 1"))
    for (const change of FOUR_REVISIONS) await writer.commit(() => put(change))
    await writer.close()
    const oldest = (await generations(place.files, DIR)).find((generation) => generation.revision === 1)
    if (oldest === undefined) throw new Error("revision 1 is not kept")
    armed()
    expect(await restore(place, DIR, "the restorer", oldest)).toEqual({ kind: "restored" })
  },
  reopen: (place) => openWriter(place, DIR, "daemon 2"),
  alsoHolds: nothingMore,
}

const asBuild = async (place: Place, build: BuildId, changes: Changes): Promise<void> => {
  const writer = writerOf(await openBuildWriter(place, DIR, `build ${build}`, build))
  for (const change of changes) await writer.commit(() => put(change))
  await writer.close()
}

const keepingBefore: Scenario = {
  name: "a newer build's first open, which keeps the older build's document as the before-slot",
  outcomes: [{ revision: 4, values: { "notes/a": 4, "notes/keep": "same" } }],
  play: async (place, armed) => {
    await asBuild(place, A0, [{ "notes/a": 1, "notes/keep": "same" }])
    await asBuild(place, A, [{ "notes/a": 2 }, { "notes/a": 3 }, { "notes/a": 4 }])
    armed()
    await asBuild(place, B, [])
  },
  reopen: (place) => openBuildWriter(place, DIR, "build B again", B),
  alsoHolds: async (files, doc) => {
    const entries = (await files.list(DIR)).map((path) => path.slice(DIR.length + 1))
    expect(entries.filter((name) => name.startsWith(BEFORE_SLOT))).toEqual([beforeSlotOf(DIR, A).slice(DIR.length + 1)])
    expect(entries.filter((name) => name.startsWith("keeping-"))).toEqual([])
    const kept = await readIndex(files, beforeSlotOf(DIR, A), 0)
    if (kept.kind !== "index") throw new Error(`the before-slot reads as ${kept.kind}`)
    expect(kept.index.build).toBe(A)
    expect(kept.index.revision).toBe(doc.revision)
    const values = await readParts(files, beforeSlotOf(DIR, A), kept.index)
    expect(values === null ? null : Object.fromEntries(values)).toEqual(partsOf(doc))
  },
}

type Cut = { readonly finished: boolean; readonly place: Place }

const cutAt = async (scenario: Scenario, k: number): Promise<Cut> => {
  const fake = fakeWorld(FAKE_START)
  const budget: Budget = { left: Number.POSITIVE_INFINITY }
  const finished = await scenario.play({ files: crashing(fake.files, budget), clock: fake.clock }, () => { budget.left = k }).then(
    () => true,
    (error: unknown) => {
      if (error instanceof PowerCut) return false
      throw error
    },
  )
  fake.files.cut()
  return { finished, place: { files: fake.files, clock: fake.clock } }
}

const MOST_STEPS = 64

const everyCut = async (scenario: Scenario, after: (place: Place, writer: Writer) => Promise<void>): Promise<number> => {
  for (let k = 0; k < MOST_STEPS; k += 1) {
    const cut = await cutAt(scenario, k)
    const opened = await scenario.reopen(cut.place)
    const writer = writerOf(opened)
    try {
      await after(cut.place, writer)
    } finally {
      await writer.close()
    }
    if (cut.finished) return k
  }
  throw new Error(`${scenario.name} did not finish within ${MOST_STEPS} steps`)
}

const strayParts = async (files: Files): Promise<readonly string[]> => {
  if ((await files.kind(`${DIR}/parts`)).kind !== "folder") return []
  const named = new Set((await readSlots(files, DIR)).flatMap((slot) => (slot === null ? [] : [...slot.parts.values()])))
  return (await files.list(`${DIR}/parts`)).filter((path) => !named.has(path.slice(`${DIR}/parts/`.length).replace(/\.json$/, "")))
}

const scenarios: readonly Scenario[] = [oneKey, addChangeRemove, restoring, keepingBefore]

describe("a power cut at every step", () => {
  for (const scenario of scenarios) {
    test(`${scenario.name}: reopens on the old or the new revision, whole, with nothing set aside`, async () => {
      const steps = await everyCut(scenario, async (place, writer) => {
        const doc = writer.doc()
        expect(scenario.outcomes).toContainEqual({ revision: doc.revision, values: partsOf(doc) })
        for (const slot of await readSlots(place.files, DIR)) {
          expect(slot === null ? "absent" : await readParts(place.files, DIR, slot)).not.toBeNull()
        }
        expect((await place.files.list(DIR)).filter((path) => path.startsWith(`${DIR}/aside-`))).toEqual([])
        await scenario.alsoHolds(place.files, doc)
      })
      expect(steps).toBeGreaterThan(0)
    })

    test(`${scenario.name}: leaves no part file that no document names, once reopened and after the next commit`, async () => {
      await everyCut(scenario, async (place, writer) => {
        expect(await strayParts(place.files)).toEqual([])
        await writer.commit(() => put({ "notes/later": writer.doc().revision }))
        expect(await strayParts(place.files)).toEqual([])
      })
    })
  }
})
