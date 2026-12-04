import { describe, expect, test } from "bun:test"

import { BuildId, type Json } from "../../../../packages/protocol/src/index"
import { FAKE_START, fakeWorld, type FakeWorld } from "../../../../packages/world/src/fake"
import { FileError, type Files } from "../../../../packages/world/src/index"
import { fellBackWords, beforeSlotOf, generations, openBuildWriter, openWriter, parsePartKey, restore, type FellBack, type Change, type Doc, type PartKey, type Writer } from "./index"
import { encodeIndex } from "./disk"

const DIR = "/home/someone/tend/state"

const key = (text: string): PartKey => {
  const parsed = parsePartKey(text)
  if (typeof parsed !== "string") throw new Error(`${text} is not a part key`)
  return parsed
}

const put = (entries: readonly (readonly [string, Json | null])[]): Change => new Map(entries.map(([text, value]) => [key(text), value]))

type Handed = { readonly method: string; readonly path: string; readonly bytes: number }

type Recorded = {
  readonly files: Files
  readonly handed: Handed[]
  failNext(method: "writeDurable" | "rename", path: string): void
}

const recorded = (inner: Files): Recorded => {
  const handed: Handed[] = []
  let failing: { readonly method: string; readonly path: string } | null = null
  const hand = (method: string, path: string, bytes: number): void => {
    if (failing !== null && failing.method === method && path.endsWith(failing.path)) {
      failing = null
      throw new FileError("other", path, "the disk refused this write")
    }
    handed.push({ method, path, bytes })
  }
  const files: Files = {
    ...inner,
    writeAtomic: async (path, bytes) => { hand("writeAtomic", path, bytes.length); await inner.writeAtomic(path, bytes) },
    writePrivate: async (path, bytes) => { hand("writePrivate", path, bytes.length); await inner.writePrivate(path, bytes) },
    writeDurable: async (path, bytes) => { hand("writeDurable", path, bytes.length); await inner.writeDurable(path, bytes) },
    flushFolder: async (path) => { hand("flushFolder", path, 0); await inner.flushFolder(path) },
    writeProgram: async (path, bytes) => { hand("writeProgram", path, bytes.length); await inner.writeProgram(path, bytes) },
    createDirAll: async (path) => { hand("createDirAll", path, 0); await inner.createDirAll(path) },
    symlink: async (original, link) => { hand("symlink", link, 0); await inner.symlink(original, link) },
    rename: async (from, to) => { hand("rename", to, 0); await inner.rename(from, to) },
    remove: async (path) => { hand("remove", path, 0); await inner.remove(path) },
  }
  return { files, handed, failNext: (method, path) => { failing = { method, path } } }
}

type Bench = { readonly fake: FakeWorld; readonly recorder: Recorded; readonly place: { readonly files: Files; readonly clock: FakeWorld["clock"] } }

const bench = (): Bench => {
  const fake = fakeWorld(FAKE_START)
  const recorder = recorded(fake.files)
  return { fake, recorder, place: { files: recorder.files, clock: fake.clock } }
}

const opened = async (place: Bench["place"], holder: string): Promise<{ readonly writer: Writer; readonly fellBack: FellBack | null }> => {
  const answer = await openWriter(place, DIR, holder)
  if (answer.kind !== "opened") throw new Error(`the state folder did not open: ${JSON.stringify(answer)}`)
  return answer
}

const reopened = async (place: Bench["place"]): Promise<Doc> => {
  const { writer } = await opened(place, "the reader")
  const doc = writer.doc()
  await writer.close()
  return doc
}

const partsOf = (doc: Doc): Record<string, Json | null> => Object.fromEntries(doc.keys().map((at) => [at, doc.part(at)]))

const tree = async (files: Files, path: string): Promise<Record<string, string>> => {
  const found = await files.kind(path)
  if (found.kind === "missing") return {}
  if (found.kind === "file") return { [path]: new TextDecoder().decode(await files.read(path)) }
  const nested = await Promise.all((await files.list(path)).map((child) => tree(files, child)))
  return Object.assign({}, ...nested)
}

describe("part keys", () => {
  test("lower-case segments joined by a slash are keys; anything a path could misread is refused", () => {
    expect(parsePartKey("tendies/t-builder/brief")).toBe(key("tendies/t-builder/brief"))
    for (const text of ["", "Upper", "a//b", "/a", "a/", "a/../b", "..", ".hidden", "a b", "a\\b", "x".repeat(513)]) {
      expect(parsePartKey(text)).toEqual({ kind: "refused", name: "part key", text })
    }
  })
})

describe("the state writer", () => {
  test("a committed change is read back by the next writer on the same folder, same parts and revision", async () => {
    const { place } = bench()
    const { writer } = await opened(place, "daemon 1")
    const landed = await writer.commit(() => put([["gardens/home", { name: "Home" }], ["tendies/t-1", [1, "two", null, true]]]))
    await writer.close()

    const read = await reopened(place)
    expect(read.revision).toBe(landed.revision)
    expect(read.revision).toBe(1)
    expect(partsOf(read)).toEqual({ "gardens/home": { name: "Home" }, "tendies/t-1": [1, "two", null, true] })
  })

  test("commits not awaited land in call order, each seeing the last, and watch hears each revision once", async () => {
    const { place } = bench()
    const { writer } = await opened(place, "daemon 1")
    const heard: number[] = []
    const stopped: number[] = []
    const stop = new AbortController()
    writer.watch((doc) => heard.push(doc.revision), new AbortController().signal)
    writer.watch((doc) => stopped.push(doc.revision), stop.signal)
    const count = (doc: Doc): number => (doc.part(key("count")) as number | null) ?? 0
    const seen: number[] = []
    const bump = (doc: Doc): Change => {
      seen.push(count(doc))
      return put([["count", count(doc) + 1]])
    }
    const first = writer.commit(bump)
    const second = writer.commit(bump)
    stop.abort()
    const third = writer.commit(bump)
    const docs = await Promise.all([first, second, third])

    expect(seen).toEqual([0, 1, 2])
    expect(docs.map((doc) => doc.revision)).toEqual([1, 2, 3])
    expect(count(writer.doc())).toBe(3)
    expect(heard).toEqual([1, 2, 3])
    expect(stopped).toEqual([])
    await writer.close()
  })

  test("a commit writes only the part it changed and the index, never the other 299", async () => {
    const { place, recorder } = bench()
    const { writer } = await opened(place, "daemon 1")
    await writer.commit(() => put(Array.from({ length: 300 }, (_, at) => [`prs/pr-${at}`, { number: at, title: `pull request ${at}`, body: "x".repeat(200) }] as const)))
    recorder.handed.length = 0

    await writer.commit(() => put([["prs/pr-7", { number: 7, title: "renamed", body: "y" }]]))

    const writes = recorder.handed.filter((handed) => handed.method.startsWith("write"))
    expect(writes.map((handed) => handed.path.replace(/[0-9a-f]{64}/, "<hash>"))).toEqual([`${DIR}/parts/<hash>.json`, `${DIR}/state.json`])
    expect(writes[0]?.bytes).toBe(JSON.stringify({ number: 7, title: "renamed", body: "y" }).length)
    await writer.close()
  })

  test("a part whose bytes a kept document already names is not written again", async () => {
    const { place, recorder } = bench()
    const { writer } = await opened(place, "daemon 1")
    await writer.commit(() => put([["notes/a", "before"]]))
    await writer.commit(() => put([["notes/a", "after"]]))
    recorder.handed.length = 0

    await writer.commit(() => put([["notes/a", "before"]]))

    expect(recorder.handed.filter((handed) => handed.method === "writeDurable").map((handed) => handed.path)).toEqual([`${DIR}/state.json`])
    await writer.close()
  })

  test("a change that is empty, or that sets what is there, writes nothing and keeps the revision", async () => {
    const { place, recorder } = bench()
    const { writer } = await opened(place, "daemon 1")
    await writer.commit(() => put([["notes/a", 1]]))
    recorder.handed.length = 0

    expect((await writer.commit(() => new Map())).revision).toBe(1)
    expect((await writer.commit(() => put([["notes/a", 1], ["notes/never", null]]))).revision).toBe(1)
    expect(recorder.handed).toEqual([])
    await writer.close()
  })

  test("a removed part is gone from the next revision", async () => {
    const { place } = bench()
    const { writer } = await opened(place, "daemon 1")
    await writer.commit(() => put([["notes/a", 1], ["notes/b", 2]]))
    await writer.commit(() => put([["notes/a", null]]))
    await writer.close()

    expect(partsOf(await reopened(place))).toEqual({ "notes/b": 2 })
  })

  test("a write that fails on a part leaves the last complete revision readable", async () => {
    const { place, recorder } = bench()
    const { writer } = await opened(place, "daemon 1")
    await writer.commit(() => put([["notes/a", 1], ["notes/b", 1]]))
    recorder.failNext("writeDurable", ".json")

    await expect(writer.commit(() => put([["notes/a", 2], ["notes/b", 2]]))).rejects.toThrow("the disk refused")
    expect(writer.doc().revision).toBe(1)
    await writer.close()

    const read = await reopened(place)
    expect(read.revision).toBe(1)
    expect(partsOf(read)).toEqual({ "notes/a": 1, "notes/b": 1 })
  })

  test("a write that fails on the index after the parts landed leaves the last complete revision readable", async () => {
    const { place, recorder } = bench()
    const { writer } = await opened(place, "daemon 1")
    await writer.commit(() => put([["notes/a", 1], ["notes/b", 1]]))
    recorder.failNext("writeDurable", "/state.json")

    await expect(writer.commit(() => put([["notes/a", 2], ["notes/b", 2]]))).rejects.toThrow("the disk refused")
    await writer.close()

    const read = await reopened(place)
    expect(read.revision).toBe(1)
    expect(partsOf(read)).toEqual({ "notes/a": 1, "notes/b": 1 })
  })

  test("a writer that let go refuses later commits", async () => {
    const { place } = bench()
    const { writer } = await opened(place, "daemon 1")
    await writer.close()
    await expect(writer.commit(() => put([["notes/a", 1]]))).rejects.toThrow("let go")
  })

  test("commits asked before the writer let go are written, though it lets go before their turn comes", async () => {
    const { place } = bench()
    const { writer } = await opened(place, "daemon 1")
    const first = writer.commit(() => put([["notes/a", 1]]))
    const second = writer.commit(() => put([["notes/b", 1]]))
    const closed = writer.close()

    expect((await Promise.allSettled([first, second, closed])).map((one) => one.status)).toEqual(["fulfilled", "fulfilled", "fulfilled"])
    expect(partsOf(await reopened(place))).toEqual({ "notes/a": 1, "notes/b": 1 })
    await expect(writer.commit(() => put([["notes/c", 1]]))).rejects.toThrow("let go")
  })

  test("a power cut after a commit leaves that commit to boot, with nothing set aside", async () => {
    const { place, fake } = bench()
    const { writer } = await opened(place, "daemon 1")
    for (const value of [1, 2, 3, 4, 5]) await writer.commit(() => put([["notes/a", value], [`notes/at-${value}`, value]]))
    await writer.close()

    fake.files.cut()

    const again = await opened(place, "daemon 2")
    expect([again.fellBack, again.writer.doc().revision, partsOf(again.writer.doc())]).toEqual([null, 5, { "notes/a": 5, "notes/at-1": 1, "notes/at-2": 2, "notes/at-3": 3, "notes/at-4": 4, "notes/at-5": 5 }])
    await again.writer.close()
  })
})

describe("one writer per folder", () => {
  test("a second open while one writer holds the folder answers held, naming the holder; after close it opens", async () => {
    const { place } = bench()
    const { writer } = await opened(place, "daemon 41 since 09:00")

    expect(await openWriter(place, DIR, "daemon 42")).toEqual({ kind: "held", holder: "daemon 41 since 09:00" })
    await writer.close()

    const next = await openWriter(place, DIR, "daemon 42")
    expect(next.kind).toBe("opened")
    if (next.kind === "opened") await next.writer.close()
  })
})

describe("a document the writer cannot read", () => {
  const stamp = "aside-2026-01-05T09-00-00.000Z"

  test("broken JSON is set aside under a name that says when, and the writer opens on an empty document", async () => {
    const { place, fake } = bench()
    await fake.files.writePrivate(`${DIR}/state.json`, new TextEncoder().encode("{ not json"))

    const { writer, fellBack } = await opened(place, "daemon 1")

    expect(fellBack).toEqual({ lost: { kind: "unreadable", folder: `${DIR}/${stamp}`, documents: ["state.json"] }, started: { kind: "empty" } })
    expect(writer.doc().revision).toBe(0)
    expect(writer.doc().keys()).toEqual([])
    expect(await tree(fake.files, `${DIR}/${stamp}`)).toEqual({ [`${DIR}/${stamp}/state.json`]: "{ not json" })
    await writer.close()
  })

  test("an index naming a part that is not there is set aside with the parts it still has", async () => {
    const { place, fake } = bench()
    const { writer } = await opened(place, "daemon 1")
    await writer.commit(() => put([["notes/kept", "here"], ["notes/lost", "gone"]]))
    await writer.close()
    const index = JSON.parse(new TextDecoder().decode(await fake.files.read(`${DIR}/state.json`))) as { parts: Record<string, string> }
    await fake.files.remove(`${DIR}/parts/${index.parts["notes/lost"]}.json`)

    const again = await opened(place, "daemon 2")

    expect(again.fellBack).toEqual({ lost: { kind: "unreadable", folder: `${DIR}/${stamp}`, documents: ["state.json"] }, started: { kind: "empty" } })
    expect(again.writer.doc().keys()).toEqual([])
    const aside = await tree(fake.files, `${DIR}/${stamp}`)
    expect(Object.keys(aside).sort()).toEqual([`${DIR}/${stamp}/parts/${index.parts["notes/kept"]}.json`, `${DIR}/${stamp}/state.json`])
    expect(aside[`${DIR}/${stamp}/parts/${index.parts["notes/kept"]}.json`]).toBe('"here"')
    await again.writer.close()
  })

  test("when the current document cannot be read the writer opens on the newest kept one that can", async () => {
    const { place, fake } = bench()
    const { writer } = await opened(place, "daemon 1")
    await writer.commit(() => put([["notes/a", 1]]))
    await writer.commit(() => put([["notes/a", 2]]))
    await writer.close()
    await fake.files.writePrivate(`${DIR}/state.json`, new TextEncoder().encode("[]"))

    const again = await opened(place, "daemon 2")

    expect(again.fellBack).toEqual({ lost: { kind: "unreadable", folder: `${DIR}/${stamp}`, documents: ["state.json"] }, started: { kind: "generation", document: "state.json.1" } })
    expect(again.writer.doc().revision).toBe(1)
    expect(partsOf(again.writer.doc())).toEqual({ "notes/a": 1 })
    await again.writer.close()
  })

  test("a second document set aside in the same instant gets its own folder", async () => {
    const { place, fake } = bench()
    await fake.files.writePrivate(`${DIR}/state.json`, new TextEncoder().encode("first"))
    await (await opened(place, "daemon 1")).writer.close()
    await fake.files.writePrivate(`${DIR}/state.json`, new TextEncoder().encode("second"))

    const again = await opened(place, "daemon 2")

    expect(again.fellBack?.lost).toEqual({ kind: "unreadable", folder: `${DIR}/${stamp}-2`, documents: ["state.json"] })
    expect(await tree(fake.files, `${DIR}/${stamp}`)).toEqual({ [`${DIR}/${stamp}/state.json`]: "first" })
    await again.writer.close()
  })

  const STRAY = `${DIR}/parts/${"0".repeat(64)}.json`

  const strayAfterTwoCommits = async (place: Bench["place"], fake: FakeWorld): Promise<void> => {
    const { writer } = await opened(place, "daemon 1")
    await writer.commit(() => put([["notes/a", 1]]))
    await writer.commit(() => put([["notes/a", 2]]))
    await writer.close()
    await fake.files.writePrivate(STRAY, new TextEncoder().encode('"named by nothing"'))
  }

  test("opening removes a part file no document names, and nothing else in the parts folder", async () => {
    const { place, fake } = bench()
    await strayAfterTwoCommits(place, fake)
    const named = await tree(fake.files, `${DIR}/parts`)
    const others = { [`${DIR}/parts/.${"1".repeat(64)}.json.7.1.tmp`]: "half", [`${DIR}/parts/notes.txt`]: "someone's" }
    for (const [path, text] of Object.entries(others)) await fake.files.writePrivate(path, new TextEncoder().encode(text))

    await (await opened(place, "daemon 2")).writer.close()

    const { [STRAY]: _swept, ...left } = named
    expect(await tree(fake.files, `${DIR}/parts`)).toEqual({ ...left, ...others })
  })

  test("opening removes no part file while a document that did not read is set aside", async () => {
    const { place, fake } = bench()
    await strayAfterTwoCommits(place, fake)
    await fake.files.writePrivate(`${DIR}/state.json`, new TextEncoder().encode("[]"))

    const again = await opened(place, "daemon 2")

    expect(again.fellBack?.started).toEqual({ kind: "generation", document: "state.json.1" })
    expect((await fake.files.kind(STRAY)).kind).toBe("file")
    await again.writer.close()
  })

  test("opening removes no part file while a kept document's index does not read", async () => {
    const { place, fake } = bench()
    await strayAfterTwoCommits(place, fake)
    await fake.files.writePrivate(`${DIR}/state.json.1`, new TextEncoder().encode("not an index"))

    await (await opened(place, "daemon 2")).writer.close()

    expect((await fake.files.kind(STRAY)).kind).toBe("file")
  })

  test("opening removes no part file while a kept document was written by a newer state version", async () => {
    const { place, fake } = bench()
    await strayAfterTwoCommits(place, fake)
    const kept = JSON.parse(new TextDecoder().decode(await fake.files.read(`${DIR}/state.json.1`))) as Record<string, Json>
    await fake.files.writePrivate(`${DIR}/state.json.1`, new TextEncoder().encode(JSON.stringify({ ...kept, version: 2 })))

    await (await opened(place, "daemon 2")).writer.close()

    expect((await fake.files.kind(STRAY)).kind).toBe("file")
  })
})

describe("kept generations", () => {
  const committed = async (place: Bench["place"], values: readonly number[]): Promise<void> => {
    const { writer } = await opened(place, "daemon 1")
    for (const value of values) await writer.commit(() => put([["notes/a", value], [`notes/at-${value}`, value]]))
    await writer.close()
  }

  test("the three documents before the current one are kept and listed, and older parts are let go", async () => {
    const { place, fake } = bench()
    await committed(place, [1, 2, 3, 4, 5, 6])

    expect(await generations(place.files, DIR)).toEqual([
      { number: 1, revision: 5, version: 1 },
      { number: 2, revision: 4, version: 1 },
      { number: 3, revision: 3, version: 1 },
    ])
    const kept = await Promise.all((await fake.files.list(`${DIR}/parts`)).map(async (path) => new TextDecoder().decode(await fake.files.read(path))))
    expect(kept.sort()).toEqual(["1", "2", "3", "4", "5", "6"])
    expect(await generations(place.files, "/nowhere")).toEqual([])
  })

  test("restore puts a generation back as the current document and keeps the one it replaced", async () => {
    const { place } = bench()
    await committed(place, [1, 2, 3, 4])
    const third = (await generations(place.files, DIR)).find((generation) => generation.revision === 2)
    if (third === undefined) throw new Error("revision 2 is not kept")

    expect(await restore(place, DIR, "the helper", third)).toEqual({ kind: "restored" })

    const read = await reopened(place)
    expect(read.revision).toBe(5)
    expect(partsOf(read)).toEqual({ "notes/a": 2, "notes/at-1": 1, "notes/at-2": 2 })
    expect((await generations(place.files, DIR)).map((generation) => generation.revision)).toEqual([4, 3, 2])
  })

  test("restore while a writer holds the folder answers held and changes nothing", async () => {
    const { place, fake } = bench()
    await committed(place, [1, 2])
    const before = await tree(fake.files, DIR)
    const [first] = await generations(place.files, DIR)
    if (first === undefined) throw new Error("nothing is kept")
    const { writer } = await opened(place, "daemon 2")

    expect(await restore(place, DIR, "the helper", first)).toEqual({ kind: "held", holder: "daemon 2" })
    await writer.close()
    expect(await tree(fake.files, DIR)).toEqual({ ...before, [`${DIR}/writer.lock`]: "daemon 2" })
  })

  test("restore of a generation that is no longer where it was listed answers missing", async () => {
    const { place } = bench()
    await committed(place, [1, 2])
    const [first] = await generations(place.files, DIR)
    if (first === undefined) throw new Error("nothing is kept")
    await committed(place, [3])

    expect(await restore(place, DIR, "the helper", first)).toEqual({ kind: "missing" })
    expect(await restore(place, DIR, "the helper", { number: 3, revision: 1, version: 1 })).toEqual({ kind: "missing" })
    expect((await reopened(place)).revision).toBe(3)
  })
})

describe("the schema version", () => {
  test("a state file written by a newer build is refused with its version and left untouched", async () => {
    const { place, fake } = bench()
    await fake.files.writePrivate(`${DIR}/state.json`, encodeIndex({ version: 2, revision: 1, build: null, parts: new Map() }))
    const before = await tree(fake.files, DIR)

    expect(await openWriter(place, DIR, "an older daemon")).toEqual({ kind: "newer", version: 2 })
    expect(await tree(fake.files, DIR)).toEqual({ ...before, [`${DIR}/writer.lock`]: "an older daemon" })
  })

  test("a state file of this build's version opens as it was written, and every write keeps that version", async () => {
    const { place, fake } = bench()
    const { writer } = await opened(place, "daemon 1")
    await writer.commit(() => put([["notes/a", "first"]]))
    await writer.close()

    const again = await opened(place, "daemon 2")
    expect(again.writer.doc().revision).toBe(1)
    expect(partsOf(again.writer.doc())).toEqual({ "notes/a": "first" })
    await again.writer.close()
    expect(JSON.parse(new TextDecoder().decode(await fake.files.read(`${DIR}/state.json`))).version).toBe(1)
  })
})

describe("privacy", () => {
  test("everything the writer writes goes through the private write", async () => {
    const { place, fake, recorder } = bench()
    await fake.files.writePrivate(`${DIR}/state.json`, new TextEncoder().encode("broken"))
    const { writer } = await opened(place, "daemon 1")
    for (const value of [1, 2, 3, 4, 5]) await writer.commit(() => put([["notes/a", value]]))
    await writer.close()
    const [first] = await generations(place.files, DIR)
    if (first === undefined) throw new Error("nothing is kept")
    await restore(place, DIR, "the helper", first)

    const methods = new Set(recorder.handed.map((handed) => handed.method))
    expect([...methods].sort()).toEqual(["flushFolder", "remove", "rename", "writeDurable"])
  })
})

describe("the build that wrote the document", () => {
  const A = BuildId.spelled("0.1.0+aaaaaaa")
  const B = BuildId.spelled("0.1.1+bbbbbbb")
  const C = BuildId.spelled("0.1.2+ccccccc")

  const asBuild = async (place: Bench["place"], build: BuildId) => {
    const answer = await openBuildWriter(place, DIR, `build ${build}`, build)
    if (answer.kind !== "opened") throw new Error(`the state folder did not open: ${JSON.stringify(answer)}`)
    return answer
  }

  const writtenBy = async (place: Bench["place"], build: BuildId, values: readonly number[]): Promise<void> => {
    const { writer } = await asBuild(place, build)
    for (const value of values) await writer.commit(() => put([["notes/a", value], [`notes/by-${value}`, value]]))
    await writer.close()
  }

  const indexOf = async (files: Files, path: string): Promise<Record<string, unknown>> => JSON.parse(new TextDecoder().decode(await files.read(path)))

  const beforeFolders = async (files: Files): Promise<readonly string[]> => (await files.list(DIR)).filter((path) => path.slice(DIR.length + 1).startsWith("before-"))

  test("every write names the build that wrote it, and a writer that named no build writes none", async () => {
    const { place, fake } = bench()
    await writtenBy(place, A, [1])
    expect((await indexOf(fake.files, `${DIR}/state.json`)).build).toBe(A)
    const { writer } = await opened(place, "a writer with no build")
    await writer.commit(() => put([["notes/a", 2]]))
    await writer.close()
    expect((await indexOf(fake.files, `${DIR}/state.json`)).build).toBeNull()
  })

  test("a document written before builds were named opens, reads as written by no build, and keeps nothing", async () => {
    const { place, fake } = bench()
    await writtenBy(place, A, [1])
    const named = await indexOf(fake.files, `${DIR}/state.json`)
    const { build: _dropped, ...unnamed } = named
    await fake.files.writePrivate(`${DIR}/state.json`, new TextEncoder().encode(JSON.stringify(unnamed)))

    const answer = await asBuild(place, B)
    expect(answer.kept).toBeNull()
    expect(partsOf(answer.writer.doc())).toEqual({ "notes/a": 1, "notes/by-1": 1 })
    await answer.writer.close()
    expect(await beforeFolders(fake.files)).toEqual([])
  })

  test("a newer build opening an older build's document keeps it with its parts as the before-slot, once", async () => {
    const { place, fake } = bench()
    await writtenBy(place, A, [1, 2])
    const written = await tree(fake.files, `${DIR}/state.json`)

    const first = await asBuild(place, B)
    expect(first.kept).toEqual({ build: A, slot: beforeSlotOf(DIR, A) })
    await first.writer.close()
    const slot = await tree(fake.files, beforeSlotOf(DIR, A))
    expect(slot[`${beforeSlotOf(DIR, A)}/state.json`]).toBe(written[`${DIR}/state.json`]!)
    expect(Object.keys(slot).filter((path) => path.includes("/parts/")).length).toBe(2)

    const again = await asBuild(place, B)
    expect(again.kept).toBeNull()
    for (const value of [3, 4, 5, 6, 7]) await again.writer.commit(() => put([["notes/a", value]]))
    await again.writer.close()
    expect((await asBuild(place, B)).kept).toBeNull()
    expect(await tree(fake.files, beforeSlotOf(DIR, A))).toEqual(slot)

    const back = await openWriter(place, beforeSlotOf(DIR, A), "the reader of the slot")
    if (back.kind !== "opened") throw new Error("the slot did not open")
    expect(partsOf(back.writer.doc())).toEqual({ "notes/a": 2, "notes/by-1": 1, "notes/by-2": 2 })
    await back.writer.close()
  })

  test("an older build opening a newer build's document of the same format keeps nothing and opens it", async () => {
    const { place, fake } = bench()
    await writtenBy(place, B, [1])
    const answer = await asBuild(place, A)
    expect(answer.kept).toBeNull()
    expect(partsOf(answer.writer.doc())).toEqual({ "notes/a": 1, "notes/by-1": 1 })
    await answer.writer.close()
    expect(await beforeFolders(fake.files)).toEqual([])
  })

  test("the same build opening its own document keeps nothing", async () => {
    const { place, fake } = bench()
    await writtenBy(place, A, [1])
    expect((await asBuild(place, A)).kept).toBeNull()
    expect(await beforeFolders(fake.files)).toEqual([])
  })

  test("keeping a later build's document lets go of the slot an earlier one kept, so one slot stands", async () => {
    const { place, fake } = bench()
    await writtenBy(place, A, [1])
    await writtenBy(place, B, [2])
    expect(await beforeFolders(fake.files)).toEqual([beforeSlotOf(DIR, A)])
    const answer = await asBuild(place, C)
    expect(answer.kept).toEqual({ build: B, slot: beforeSlotOf(DIR, B) })
    await answer.writer.close()
    expect(await beforeFolders(fake.files)).toEqual([beforeSlotOf(DIR, B)])
  })

  test("a writer that named no build keeps nothing from any build's document", async () => {
    const { place, fake } = bench()
    await writtenBy(place, A, [1])
    const answer = await openWriter(place, DIR, "a writer with no build")
    if (answer.kind !== "opened") throw new Error("did not open")
    expect(answer.kept).toBeNull()
    await answer.writer.close()
    expect(await beforeFolders(fake.files)).toEqual([])
  })

  const emptied = async (files: Files): Promise<void> => {
    for (const generation of ["state.json", "state.json.1", "state.json.2", "state.json.3"]) await files.writePrivate(`${DIR}/${generation}`, new Uint8Array())
    for (const part of await files.list(`${DIR}/parts`)) await files.writePrivate(part, new Uint8Array())
  }

  const stamp = "aside-2026-01-05T09-00-00.000Z"

  test("when no generation can be read and the copy kept before a newer build checks out whole, that copy boots and its slot stays", async () => {
    const { place, fake } = bench()
    await writtenBy(place, A, [1, 2])
    await writtenBy(place, B, [3, 4, 5, 6])
    const slot = await tree(fake.files, beforeSlotOf(DIR, A))
    await emptied(fake.files)

    const answer = await asBuild(place, B)
    const aside: FellBack = { lost: { kind: "unreadable", folder: `${DIR}/${stamp}`, documents: ["state.json", "state.json.1", "state.json.2", "state.json.3"] }, started: { kind: "before", build: A, slot: beforeSlotOf(DIR, A) } }
    expect([answer.fellBack, answer.kept, partsOf(answer.writer.doc())]).toEqual([aside, null, { "notes/a": 2, "notes/by-1": 1, "notes/by-2": 2 }])
    expect(fellBackWords(aside)).toBe(
      `Set aside the state that could not be read (state.json, state.json.1, state.json.2, state.json.3) in ${DIR}/${stamp}, and started on the copy written by build ${A}, kept in ${beforeSlotOf(DIR, A)}, instead; everything done after that copy was made is gone.`,
    )
    await answer.writer.commit(() => put([["notes/a", 7]]))
    await answer.writer.close()
    expect(await tree(fake.files, beforeSlotOf(DIR, A))).toEqual(slot)
    const again = await asBuild(place, B)
    expect([again.fellBack, partsOf(again.writer.doc())]).toEqual([null, { "notes/a": 7, "notes/by-1": 1, "notes/by-2": 2 }])
    await again.writer.close()
  })

  test("when no generation can be read and the kept copy fails its check, the writer opens empty and says it set the state aside", async () => {
    const { place, fake } = bench()
    await writtenBy(place, A, [1])
    await writtenBy(place, B, [2])
    const [part] = await fake.files.list(`${beforeSlotOf(DIR, A)}/parts`)
    if (part === undefined) throw new Error("the slot holds no part")
    await fake.files.writePrivate(part, new Uint8Array())
    await emptied(fake.files)

    const answer = await asBuild(place, B)
    expect([answer.fellBack?.started, answer.writer.doc().revision, answer.writer.doc().keys()]).toEqual([{ kind: "empty" }, 0, []])
    expect(fellBackWords(answer.fellBack!)).toBe(
      `Set aside the state that could not be read (state.json, state.json.1, state.json.2, state.json.3) in ${DIR}/${stamp}, and started on an empty document instead, as no older copy could be read.`,
    )
    await answer.writer.close()
  })

  const keptAs = async (place: Bench["place"], build: BuildId, value: number): Promise<void> => {
    const answer = await openBuildWriter(place, beforeSlotOf(DIR, build), `the keeper of ${build}`, build)
    if (answer.kind !== "opened") throw new Error(`the slot of ${build} did not open`)
    await answer.writer.commit(() => put([["notes/a", value]]))
    await answer.writer.close()
  }

  test("with two kept copies whole, the copy of the newest build boots, though its name sorts last", async () => {
    const { place, fake } = bench()
    await keptAs(place, A, 1)
    await keptAs(place, B, 2)
    await fake.files.writePrivate(`${DIR}/state.json`, new Uint8Array())

    const answer = await asBuild(place, C)
    expect([answer.fellBack?.started, partsOf(answer.writer.doc())]).toEqual([{ kind: "before", build: B, slot: beforeSlotOf(DIR, B) }, { "notes/a": 2 }])
    await answer.writer.close()
  })

  test("a kept copy written in a newer document version is refused as newer, as a generation is, and nothing is copied in", async () => {
    const { place, fake } = bench()
    await keptAs(place, A, 1)
    const index = await indexOf(fake.files, `${beforeSlotOf(DIR, A)}/state.json`)
    await fake.files.writePrivate(`${beforeSlotOf(DIR, A)}/state.json`, new TextEncoder().encode(JSON.stringify({ ...index, version: 2 })))
    await fake.files.writePrivate(`${DIR}/state.json`, new Uint8Array())

    expect(await openBuildWriter(place, DIR, "build C", C)).toEqual({ kind: "newer", version: 2 })
    expect((await fake.files.kind(`${DIR}/state.json`)).kind).toBe("missing")
  })

  test("with every generation missing and a whole kept copy beside them, the start is no first run: the copy boots and the start says so", async () => {
    const { place } = bench()
    await keptAs(place, A, 1)

    const answer = await asBuild(place, B)
    const fell: FellBack = { lost: { kind: "missing", folder: DIR }, started: { kind: "before", build: A, slot: beforeSlotOf(DIR, A) } }
    expect([answer.fellBack, partsOf(answer.writer.doc())]).toEqual([fell, { "notes/a": 1 }])
    expect(fellBackWords(fell)).toBe(
      `Found no state document in ${DIR}, though it has held one before, and started on the copy written by build ${A}, kept in ${beforeSlotOf(DIR, A)}, instead; everything done after that copy was made is gone.`,
    )
    await answer.writer.close()
  })

  test("a folder of state an earlier start set aside is no loss: with no generation and no kept copy, the start opens empty as a first run", async () => {
    const { place, fake } = bench()
    await fake.files.writePrivate(`${DIR}/${stamp}/state.json`, new Uint8Array())

    const answer = await asBuild(place, B)
    expect([answer.fellBack, answer.writer.doc().keys()]).toEqual([null, []])
    await answer.writer.close()
  })

  test("after a start that set unreadable state aside, the next empty start is no loss", async () => {
    const { place, fake } = bench()
    await fake.files.writePrivate(`${DIR}/state.json`, new TextEncoder().encode("{ not json"))
    const first = await asBuild(place, B)
    await first.writer.close()
    for (const path of await fake.files.list(DIR)) {
      if (!path.slice(DIR.length + 1).startsWith("aside-")) await fake.files.remove(path)
    }

    const next = await asBuild(place, B)
    expect([first.fellBack?.lost.kind, next.fellBack]).toEqual(["unreadable", null])
    await next.writer.close()
  })

  test("with every document gone but parts still on disk, the start is no first run: it opens empty and says the document is missing", async () => {
    const { place, fake } = bench()
    await writtenBy(place, B, [1, 2])
    for (const path of await fake.files.list(DIR)) {
      if (path.slice(DIR.length + 1).startsWith("state.json")) await fake.files.remove(path)
    }

    const answer = await asBuild(place, B)
    expect([answer.fellBack, answer.writer.doc().keys()]).toEqual([{ lost: { kind: "missing", folder: DIR }, started: { kind: "empty" } }, []])
    await answer.writer.close()
  })

  test("a first start with nothing on disk sets nothing aside and keeps nothing", async () => {
    const { place } = bench()
    const answer = await asBuild(place, B)
    expect([answer.fellBack, answer.kept]).toEqual([null, null])
    await answer.writer.close()
  })
})
