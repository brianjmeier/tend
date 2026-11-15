import { describe, expect, test } from "bun:test"

import type { Json } from "../../../../packages/protocol/src/index"
import { FAKE_START, fakeWorld, type FakeWorld } from "../../../../packages/world/src/fake"
import { FileError, type Files } from "../../../../packages/world/src/index"
import { generations, openWriter, parsePartKey, restore, type Change, type Doc, type PartKey, type Rung, type Writer } from "./index"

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
  failNext(method: "writePrivate" | "rename", path: string): void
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

const opened = async (place: Bench["place"], holder: string, ladder: readonly Rung[]): Promise<{ readonly writer: Writer; readonly setAside: string | null }> => {
  const answer = await openWriter(place, DIR, holder, ladder)
  if (answer.kind !== "opened") throw new Error(`the state folder did not open: ${JSON.stringify(answer)}`)
  return answer
}

const reopened = async (place: Bench["place"], ladder: readonly Rung[]): Promise<Doc> => {
  const { writer } = await opened(place, "the reader", ladder)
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
    const { writer } = await opened(place, "daemon 1", [])
    const landed = await writer.commit(() => put([["gardens/home", { name: "Home" }], ["tendies/t-1", [1, "two", null, true]]]))
    await writer.close()

    const read = await reopened(place, [])
    expect(read.revision).toBe(landed.revision)
    expect(read.revision).toBe(1)
    expect(partsOf(read)).toEqual({ "gardens/home": { name: "Home" }, "tendies/t-1": [1, "two", null, true] })
  })

  test("commits not awaited land in call order, each seeing the last, and watch hears each revision once", async () => {
    const { place } = bench()
    const { writer } = await opened(place, "daemon 1", [])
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
    const { writer } = await opened(place, "daemon 1", [])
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
    const { writer } = await opened(place, "daemon 1", [])
    await writer.commit(() => put([["notes/a", "before"]]))
    await writer.commit(() => put([["notes/a", "after"]]))
    recorder.handed.length = 0

    await writer.commit(() => put([["notes/a", "before"]]))

    expect(recorder.handed.filter((handed) => handed.method === "writePrivate").map((handed) => handed.path)).toEqual([`${DIR}/state.json`])
    await writer.close()
  })

  test("a change that is empty, or that sets what is there, writes nothing and keeps the revision", async () => {
    const { place, recorder } = bench()
    const { writer } = await opened(place, "daemon 1", [])
    await writer.commit(() => put([["notes/a", 1]]))
    recorder.handed.length = 0

    expect((await writer.commit(() => new Map())).revision).toBe(1)
    expect((await writer.commit(() => put([["notes/a", 1], ["notes/never", null]]))).revision).toBe(1)
    expect(recorder.handed).toEqual([])
    await writer.close()
  })

  test("a removed part is gone from the next revision", async () => {
    const { place } = bench()
    const { writer } = await opened(place, "daemon 1", [])
    await writer.commit(() => put([["notes/a", 1], ["notes/b", 2]]))
    await writer.commit(() => put([["notes/a", null]]))
    await writer.close()

    expect(partsOf(await reopened(place, []))).toEqual({ "notes/b": 2 })
  })

  test("a write that fails on a part leaves the last complete revision readable", async () => {
    const { place, recorder } = bench()
    const { writer } = await opened(place, "daemon 1", [])
    await writer.commit(() => put([["notes/a", 1], ["notes/b", 1]]))
    recorder.failNext("writePrivate", ".json")

    await expect(writer.commit(() => put([["notes/a", 2], ["notes/b", 2]]))).rejects.toThrow("the disk refused")
    expect(writer.doc().revision).toBe(1)
    await writer.close()

    const read = await reopened(place, [])
    expect(read.revision).toBe(1)
    expect(partsOf(read)).toEqual({ "notes/a": 1, "notes/b": 1 })
  })

  test("a write that fails on the index after the parts landed leaves the last complete revision readable", async () => {
    const { place, recorder } = bench()
    const { writer } = await opened(place, "daemon 1", [])
    await writer.commit(() => put([["notes/a", 1], ["notes/b", 1]]))
    recorder.failNext("writePrivate", "/state.json")

    await expect(writer.commit(() => put([["notes/a", 2], ["notes/b", 2]]))).rejects.toThrow("the disk refused")
    await writer.close()

    const read = await reopened(place, [])
    expect(read.revision).toBe(1)
    expect(partsOf(read)).toEqual({ "notes/a": 1, "notes/b": 1 })
  })

  test("a writer that let go refuses later commits", async () => {
    const { place } = bench()
    const { writer } = await opened(place, "daemon 1", [])
    await writer.close()
    await expect(writer.commit(() => put([["notes/a", 1]]))).rejects.toThrow("let go")
  })
})

describe("one writer per folder", () => {
  test("a second open while one writer holds the folder answers held, naming the holder; after close it opens", async () => {
    const { place } = bench()
    const { writer } = await opened(place, "daemon 41 since 09:00", [])

    expect(await openWriter(place, DIR, "daemon 42", [])).toEqual({ kind: "held", holder: "daemon 41 since 09:00" })
    await writer.close()

    const next = await openWriter(place, DIR, "daemon 42", [])
    expect(next.kind).toBe("opened")
    if (next.kind === "opened") await next.writer.close()
  })
})

describe("a document the writer cannot read", () => {
  const stamp = "aside-2026-01-05T09-00-00.000Z"

  test("broken JSON is set aside under a name that says when, and the writer opens on an empty document", async () => {
    const { place, fake } = bench()
    await fake.files.writePrivate(`${DIR}/state.json`, new TextEncoder().encode("{ not json"))

    const { writer, setAside } = await opened(place, "daemon 1", [])

    expect(setAside).toBe(`${DIR}/${stamp}`)
    expect(writer.doc().revision).toBe(0)
    expect(writer.doc().keys()).toEqual([])
    expect(await tree(fake.files, `${DIR}/${stamp}`)).toEqual({ [`${DIR}/${stamp}/state.json`]: "{ not json" })
    await writer.close()
  })

  test("an index naming a part that is not there is set aside with the parts it still has", async () => {
    const { place, fake } = bench()
    const { writer } = await opened(place, "daemon 1", [])
    await writer.commit(() => put([["notes/kept", "here"], ["notes/lost", "gone"]]))
    await writer.close()
    const index = JSON.parse(new TextDecoder().decode(await fake.files.read(`${DIR}/state.json`))) as { parts: Record<string, string> }
    await fake.files.remove(`${DIR}/parts/${index.parts["notes/lost"]}.json`)

    const again = await opened(place, "daemon 2", [])

    expect(again.setAside).toBe(`${DIR}/${stamp}`)
    expect(again.writer.doc().keys()).toEqual([])
    const aside = await tree(fake.files, `${DIR}/${stamp}`)
    expect(Object.keys(aside).sort()).toEqual([`${DIR}/${stamp}/parts/${index.parts["notes/kept"]}.json`, `${DIR}/${stamp}/state.json`])
    expect(aside[`${DIR}/${stamp}/parts/${index.parts["notes/kept"]}.json`]).toBe('"here"')
    await again.writer.close()
  })

  test("when the current document cannot be read the writer opens on the newest kept one that can", async () => {
    const { place, fake } = bench()
    const { writer } = await opened(place, "daemon 1", [])
    await writer.commit(() => put([["notes/a", 1]]))
    await writer.commit(() => put([["notes/a", 2]]))
    await writer.close()
    await fake.files.writePrivate(`${DIR}/state.json`, new TextEncoder().encode("[]"))

    const again = await opened(place, "daemon 2", [])

    expect(again.setAside).toBe(`${DIR}/${stamp}`)
    expect(again.writer.doc().revision).toBe(1)
    expect(partsOf(again.writer.doc())).toEqual({ "notes/a": 1 })
    await again.writer.close()
  })

  test("a second document set aside in the same instant gets its own folder", async () => {
    const { place, fake } = bench()
    await fake.files.writePrivate(`${DIR}/state.json`, new TextEncoder().encode("first"))
    await (await opened(place, "daemon 1", [])).writer.close()
    await fake.files.writePrivate(`${DIR}/state.json`, new TextEncoder().encode("second"))

    const again = await opened(place, "daemon 2", [])

    expect(again.setAside).toBe(`${DIR}/${stamp}-2`)
    expect(await tree(fake.files, `${DIR}/${stamp}`)).toEqual({ [`${DIR}/${stamp}/state.json`]: "first" })
    await again.writer.close()
  })
})

describe("kept generations", () => {
  const committed = async (place: Bench["place"], values: readonly number[]): Promise<void> => {
    const { writer } = await opened(place, "daemon 1", [])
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

    const read = await reopened(place, [])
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
    const { writer } = await opened(place, "daemon 2", [])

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
    expect((await reopened(place, [])).revision).toBe(3)
  })
})

describe("the schema version", () => {
  const titled: Rung = {
    from: 1,
    migrate: (parts) => new Map([...parts].map(([at, value]) => [at, { title: value }])),
  }

  test("a document newer than the ladder reaches answers newer and is left untouched", async () => {
    const { place, fake } = bench()
    const { writer } = await opened(place, "daemon 1", [titled])
    await writer.commit(() => put([["notes/a", 1]]))
    await writer.close()
    const before = await tree(fake.files, DIR)

    expect(await openWriter(place, DIR, "an older daemon", [])).toEqual({ kind: "newer", version: 2 })
    expect(await tree(fake.files, DIR)).toEqual({ ...before, [`${DIR}/writer.lock`]: "an older daemon" })
    expect((await opened(place, "daemon 1", [titled])).setAside).toBeNull()
  })

  test("an older document climbs the rungs, keeps the one before as a generation, and opens at the new version", async () => {
    const { place } = bench()
    const { writer } = await opened(place, "daemon 1", [])
    await writer.commit(() => put([["notes/a", "first"]]))
    await writer.close()

    const climbed = await opened(place, "daemon 2", [titled])

    expect(climbed.writer.doc().revision).toBe(2)
    expect(partsOf(climbed.writer.doc())).toEqual({ "notes/a": { title: "first" } })
    await climbed.writer.close()
    expect(await generations(place.files, DIR)).toEqual([{ number: 1, revision: 1, version: 1 }])
    const again = await reopened(place, [titled])
    expect(again.revision).toBe(2)
    expect(partsOf(again)).toEqual({ "notes/a": { title: "first" } })
  })

  test("a ladder whose rungs do not go 1, 2, 3 is refused", async () => {
    const { place } = bench()
    await expect(openWriter(place, DIR, "daemon 1", [{ ...titled, from: 2 }])).rejects.toThrow("starts at 2")
    expect((await openWriter(place, DIR, "daemon 1", [])).kind).toBe("opened")
  })
})

describe("privacy", () => {
  test("everything the writer writes goes through the private write", async () => {
    const { place, fake, recorder } = bench()
    await fake.files.writePrivate(`${DIR}/state.json`, new TextEncoder().encode("broken"))
    const { writer } = await opened(place, "daemon 1", [])
    for (const value of [1, 2, 3, 4, 5]) await writer.commit(() => put([["notes/a", value]]))
    await writer.close()
    const [first] = await generations(place.files, DIR)
    if (first === undefined) throw new Error("nothing is kept")
    await restore(place, DIR, "the helper", first)

    const methods = new Set(recorder.handed.map((handed) => handed.method))
    expect([...methods].sort()).toEqual(["remove", "rename", "writePrivate"])
  })
})
