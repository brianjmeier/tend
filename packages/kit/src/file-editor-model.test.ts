/**
 * The file editor's model, tested the way a daemon and a store meet it:
 * a fake transport whose answers the test settles by hand, a store that
 * keeps or refuses, and the state read back after each step. Behaviour
 * only — no DOM, no CodeMirror.
 */

import { describe, expect, test } from "bun:test"

import {
  createFileEditorController,
  describeState,
  draftKey,
  memoryDraftStore,
  offsetOf,
  positionOf,
  rangeText,
  shareOf,
  webStorageDraftStore,
  type CompletionReply,
  type CompletionRequest,
  type DraftStore,
  type FileEditorResource,
  type FileEditorTransport,
  type SaveOutcome,
  type SavedFile,
} from "./file-editor-model"

/* ————— fakes ————— */

type Deferred<T> = { readonly promise: Promise<T>; resolve: (value: T) => void; reject: (failure: unknown) => void }
const deferred = <T,>(): Deferred<T> => {
  let resolve!: (value: T) => void
  let reject!: (failure: unknown) => void
  const promise = new Promise<T>((yes, no) => {
    resolve = yes
    reject = no
  })
  return { promise, resolve, reject }
}

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

const focus: FileEditorResource = { machine: "dev-brian", root: "monorepo", path: "apps/focus.ts" }
const prefetch: FileEditorResource = { machine: "dev-brian", root: "monorepo", path: "apps/prefetch.ts" }

/** A daemon stand-in: files by path, loads that answer at once unless held,
 *  saves and completions the test settles. */
function fakeTransport({ lsp = true, holdLoads = false }: { readonly lsp?: boolean; readonly holdLoads?: boolean } = {}) {
  const files = new Map<string, SavedFile>([
    [focus.path, { revision: "rev-1", text: "const scope = 1\n" }],
    [prefetch.path, { revision: "rev-p", text: "export const prefetch = true\n" }],
  ])
  const loads: Array<{ readonly resource: FileEditorResource; readonly answer: Deferred<SavedFile> }> = []
  const saves: Array<{ readonly input: { resource: FileEditorResource; expectedRevision: string; text: string }; readonly signal: AbortSignal; readonly answer: Deferred<SaveOutcome> }> = []
  const completions: Array<{ readonly request: CompletionRequest; readonly signal: AbortSignal; readonly answer: Deferred<CompletionReply> }> = []
  const transport: FileEditorTransport = {
    load: (resource) => {
      const answer = deferred<SavedFile>()
      loads.push({ resource, answer })
      if (!holdLoads) {
        const file = files.get(resource.path)
        if (file === undefined) answer.reject(new Error(`No such file: ${resource.path}`))
        else answer.resolve(file)
      }
      return answer.promise
    },
    save: (input, signal) => {
      const answer = deferred<SaveOutcome>()
      saves.push({ input, signal, answer })
      return answer.promise
    },
    ...(lsp
      ? {
          complete: (request: CompletionRequest, signal: AbortSignal) => {
            const answer = deferred<CompletionReply>()
            completions.push({ request, signal, answer })
            return answer.promise
          },
        }
      : {}),
  }
  return { files, loads, saves, completions, transport }
}

/** A store that refuses every write until told otherwise. */
function refusingStore(): DraftStore & { refuse: boolean } {
  const inner = memoryDraftStore()
  const store = {
    refuse: true,
    durable: false,
    read: inner.read,
    write: async (key: string, record: Parameters<DraftStore["write"]>[1]) => {
      if (store.refuse) throw new Error("Quota exceeded")
      await inner.write(key, record)
    },
    remove: inner.remove,
  }
  return store
}

const open = async (options: { readonly transport: FileEditorTransport; readonly store?: DraftStore; readonly owner?: string; readonly resource?: FileEditorResource }) => {
  const controller = createFileEditorController({ owner: options.owner ?? "s:w-extract", transport: options.transport, store: options.store ?? memoryDraftStore() })
  const outcome = await controller.open(options.resource ?? focus)
  return { controller, outcome }
}

/* ————— positions ————— */

describe("positions (1-based lines, UTF-16 columns)", () => {
  const text = "a😀b\r\nsecond\nthird"

  test("an emoji is two columns; a CRLF terminator is not a column", () => {
    expect(offsetOf(text, { line: 1, column: 0 })).toBe(0)
    expect(offsetOf(text, { line: 1, column: 3 })).toBe(3)
    expect(offsetOf(text, { line: 1, column: 4 })).toBe(4)
    expect(() => offsetOf(text, { line: 1, column: 5 })).toThrow("Invalid column")
    expect(offsetOf(text, { line: 2, column: 0 })).toBe(6)
    expect(offsetOf(text, { line: 3, column: 5 })).toBe(18)
    expect(positionOf(text, 6)).toEqual({ line: 2, column: 0 })
    expect(positionOf(text, 5)).toEqual({ line: 1, column: 4 })
    expect(positionOf(text, 18)).toEqual({ line: 3, column: 5 })
  })

  test("a position inside a surrogate pair is refused, as is a reversed range", () => {
    expect(() => offsetOf(text, { line: 1, column: 2 })).toThrow("surrogate")
    expect(() => offsetOf(text, { line: 4, column: 0 })).toThrow("Invalid position")
    expect(rangeText(text, { start: { line: 1, column: 1 }, end: { line: 2, column: 3 } })).toBe("😀b\r\nsec")
    expect(() => rangeText(text, { start: { line: 2, column: 3 }, end: { line: 1, column: 1 } })).toThrow("Reversed range")
  })

  test("the draft key is the whole identity — never the filename alone", () => {
    const here = draftKey("s:a", focus)
    expect(draftKey("s:a", focus)).toBe(here)
    expect(draftKey("s:b", focus)).not.toBe(here)
    expect(draftKey("s:a", { ...focus, machine: "local" })).not.toBe(here)
    expect(draftKey("s:a", { ...focus, root: "other" })).not.toBe(here)
    expect(draftKey("s:a", { machine: "dev-brian", root: "monorepo/apps", path: "focus.ts" })).not.toBe(draftKey("s:a", { machine: "dev-brian", root: "monorepo", path: "apps/focus.ts" }))
  })
})

/* ————— editing and the draft ————— */

describe("editing", () => {
  test("opening reads the saved copy; typing bumps the version, stores the draft, and typing back is clean again", async () => {
    const fake = fakeTransport()
    const store = memoryDraftStore()
    const { controller, outcome } = await open({ transport: fake.transport, store })
    expect(outcome).toEqual({ kind: "opened" })
    let state = controller.getState()
    expect(state.phase).toBe("ready")
    expect(state.buffer).toEqual({ version: 1, text: "const scope = 1\n" })
    expect(state.dirty).toBe(false)
    expect(describeState(state).saved.word).toBe("Saved")

    controller.edit("const scope = 12\n")
    await tick()
    state = controller.getState()
    expect(state.buffer.version).toBe(2)
    expect(state.dirty).toBe(true)
    expect(state.draft).toEqual({ kind: "stored", durable: false })
    expect(describeState(state).saved.word).toBe("Unsaved · v2")
    expect(await store.read(draftKey("s:w-extract", focus))).toEqual({
      owner: "s:w-extract",
      resource: focus,
      baseRevision: "rev-1",
      baseText: "const scope = 1\n",
      version: 2,
      text: "const scope = 12\n",
    })

    controller.edit("const scope = 1\n")
    await tick()
    state = controller.getState()
    expect(state.dirty).toBe(false)
    expect(state.buffer.version).toBe(3)
    expect(state.draft.kind).toBe("none")
    expect(await store.read(draftKey("s:w-extract", focus))).toBeNull()
  })

  test("a store that refuses is said so, the buffer stays, and Retry stores it once the store recovers", async () => {
    const fake = fakeTransport()
    const store = refusingStore()
    const { controller } = await open({ transport: fake.transport, store })
    controller.edit("const scope = 2\n")
    await tick()
    expect(controller.getState().draft).toEqual({ kind: "failed", message: "Quota exceeded" })
    expect(controller.getState().buffer.text).toBe("const scope = 2\n")
    expect(describeState(controller.getState()).line?.text).toContain("Draft not stored: Quota exceeded")
    expect(shareOf(controller.getState(), { start: { line: 1, column: 0 }, end: { line: 1, column: 5 } })?.provenance).toEqual({ kind: "unsaved", version: 2, baseRevision: "rev-1", stored: false })

    store.refuse = false
    await controller.retryStore()
    expect(controller.getState().draft).toEqual({ kind: "stored", durable: false })
  })

  test("a draft outlives its controller: the next open restores it dirty, over the same base", async () => {
    const fake = fakeTransport()
    const store = memoryDraftStore()
    const first = await open({ transport: fake.transport, store })
    first.controller.edit("const scope = 3\n")
    await tick()
    first.controller.close()

    const second = await open({ transport: fake.transport, store })
    const state = second.controller.getState()
    expect(state.buffer).toEqual({ version: 2, text: "const scope = 3\n" })
    expect(state.dirty).toBe(true)
    expect(state.base?.revision).toBe("rev-1")
    expect(state.conflict).toBeNull()
    expect(state.draft).toEqual({ kind: "restored", durable: false })
    expect(describeState(state).line?.text).toBe("Restored an unsaved draft (v2) from memory.")
  })

  test("a draft over a file that changed while it was away is kept, with the newer copy as the conflict", async () => {
    const fake = fakeTransport()
    const store = memoryDraftStore()
    const first = await open({ transport: fake.transport, store })
    first.controller.edit("const scope = 3\n")
    await tick()
    first.controller.close()
    fake.files.set(focus.path, { revision: "rev-2", text: "const scope = 1 // agent\n" })

    const second = await open({ transport: fake.transport, store })
    const state = second.controller.getState()
    expect(state.buffer.text).toBe("const scope = 3\n")
    expect(state.base).toEqual({ revision: "rev-1", text: "const scope = 1\n" })
    expect(state.conflict).toEqual({ revision: "rev-2", text: "const scope = 1 // agent\n" })
    expect(describeState(state).saved.word).toBe("Conflict")
    /* A save against the old base is refused by the daemon, never blind. */
    void second.controller.save()
    await tick()
    expect(fake.saves[fake.saves.length - 1]?.input.expectedRevision).toBe("rev-1")
  })

  test("another owner's draft for the same path is not this editor's", async () => {
    const fake = fakeTransport()
    const store = memoryDraftStore()
    const theirs = await open({ transport: fake.transport, store, owner: "s:other" })
    theirs.controller.edit("theirs\n")
    await tick()
    const mine = await open({ transport: fake.transport, store, owner: "s:w-extract" })
    expect(mine.controller.getState().buffer.text).toBe("const scope = 1\n")
    expect(mine.controller.getState().dirty).toBe(false)
  })
})

/* ————— saving ————— */

describe("saving", () => {
  test("a save carries the base revision; typing during it stays dirty over the new base", async () => {
    const fake = fakeTransport()
    const store = memoryDraftStore()
    const { controller } = await open({ transport: fake.transport, store })
    controller.edit("const scope = 2\n")
    const saving = controller.save()
    expect(controller.getState().save).toEqual({ kind: "saving", version: 2 })
    expect(fake.saves[0]?.input).toEqual({ resource: focus, expectedRevision: "rev-1", text: "const scope = 2\n" })
    expect(describeState(controller.getState()).saved.word).toBe("Saving…")

    controller.edit("const scope = 25\n")
    fake.saves[0]!.answer.resolve({ kind: "saved", revision: "rev-2" })
    await saving
    await tick()
    const state = controller.getState()
    expect(state.buffer).toEqual({ version: 3, text: "const scope = 25\n" })
    expect(state.base).toEqual({ revision: "rev-2", text: "const scope = 2\n" })
    expect(state.dirty).toBe(true)
    expect(state.save).toEqual({ kind: "idle" })
    expect((await store.read(draftKey("s:w-extract", focus)))?.baseRevision).toBe("rev-2")

    /* The next save expects the revision the daemon just answered. */
    void controller.save()
    expect(fake.saves[1]?.input.expectedRevision).toBe("rev-2")
    fake.saves[1]!.answer.resolve({ kind: "saved", revision: "rev-3" })
    await tick()
    expect(controller.getState().dirty).toBe(false)
    expect(await store.read(draftKey("s:w-extract", focus))).toBeNull()
  })

  test("a conflict leaves the buffer and its base alone, names the newer copy, and only an explicit reload takes it", async () => {
    const fake = fakeTransport()
    const { controller } = await open({ transport: fake.transport })
    controller.edit("const scope = 2\n")
    const saving = controller.save()
    fake.saves[0]!.answer.resolve({ kind: "conflict", saved: { revision: "rev-9", text: "const scope = 1 // theirs\n" } })
    await saving
    let state = controller.getState()
    expect(state.buffer.text).toBe("const scope = 2\n")
    expect(state.base?.revision).toBe("rev-1")
    expect(state.conflict?.revision).toBe("rev-9")
    expect(describeState(state).saved.word).toBe("Conflict")
    expect(describeState(state).line?.text).toBe("The saved file changed under this draft (rev-1 → rev-9). Keep typing, share it as unsaved, or reload the saved copy.")

    await controller.discardDraft()
    state = controller.getState()
    expect(state.buffer.text).toBe("const scope = 1 // theirs\n")
    expect(state.base?.revision).toBe("rev-9")
    expect(state.conflict).toBeNull()
    expect(state.dirty).toBe(false)
  })

  test("a failed save keeps the buffer and says why; a second save is not started while one is in flight", async () => {
    const fake = fakeTransport()
    const { controller } = await open({ transport: fake.transport })
    controller.edit("const scope = 2\n")
    const saving = controller.save()
    void controller.save()
    expect(fake.saves).toHaveLength(1)
    fake.saves[0]!.answer.reject(new Error("The machine \"dev-brian\" is unreachable."))
    await saving
    const state = controller.getState()
    expect(state.save).toEqual({ kind: "failed", message: "The machine \"dev-brian\" is unreachable." })
    expect(state.buffer.text).toBe("const scope = 2\n")
    expect(state.dirty).toBe(true)
    expect(describeState(state).line?.text).toContain("Save failed")
  })
})

/* ————— completion ————— */

describe("completion", () => {
  const cursor = { line: 1, column: 15 }

  test("a request names the exact version, text and position; the reply applies only to that buffer", async () => {
    const fake = fakeTransport()
    const { controller } = await open({ transport: fake.transport })
    controller.edit("const scope = 1\nsc")
    const asked = controller.complete({ line: 2, column: 2 })
    expect(controller.getState().completion).toEqual({ kind: "pending", version: 2 })
    expect(fake.completions[0]?.request).toEqual({ resource: focus, version: 2, text: "const scope = 1\nsc", position: { line: 2, column: 2 } })
    fake.completions[0]!.answer.resolve({ version: 2, items: [{ label: "scope", text: "scope", start: { line: 2, column: 0 }, end: { line: 2, column: 2 } }] })
    expect(await asked).toEqual([{ label: "scope", text: "scope", start: { line: 2, column: 0 }, end: { line: 2, column: 2 } }])
    expect(controller.getState().completion).toEqual({ kind: "idle" })
  })

  test("typing after the request makes the reply stale: it is dropped, even at the same version number", async () => {
    const fake = fakeTransport()
    const { controller } = await open({ transport: fake.transport })
    controller.edit("const scope = 1\nsc")
    const asked = controller.complete({ line: 2, column: 2 })
    controller.edit("const scope = 1\nsco")
    fake.completions[0]!.answer.resolve({ version: 2, items: [{ label: "scope", text: "scope", start: { line: 2, column: 0 }, end: { line: 2, column: 2 } }] })
    expect(await asked).toBeNull()
    expect(controller.getState().buffer.text).toBe("const scope = 1\nsco")
  })

  test("a reply for another version is refused as unavailable; the editor goes on", async () => {
    const fake = fakeTransport()
    const { controller } = await open({ transport: fake.transport })
    const asked = controller.complete(cursor)
    fake.completions[0]!.answer.resolve({ version: 7, items: [] })
    expect(await asked).toBeNull()
    expect(controller.getState().completion).toEqual({ kind: "unavailable", message: "The completion answered version 7, not 1" })
    controller.edit("const scope = 2\n")
    expect(controller.getState().dirty).toBe(true)
  })

  test("a new request aborts the one in flight; close aborts the last", async () => {
    const fake = fakeTransport()
    const { controller } = await open({ transport: fake.transport })
    const first = controller.complete(cursor)
    const second = controller.complete(cursor)
    expect(fake.completions[0]!.signal.aborted).toBe(true)
    expect(fake.completions[1]!.signal.aborted).toBe(false)
    fake.completions[0]!.answer.resolve({ version: 1, items: [{ label: "late", text: "late", start: cursor, end: cursor }] })
    expect(await first).toBeNull()
    controller.close()
    expect(fake.completions[1]!.signal.aborted).toBe(true)
    fake.completions[1]!.answer.resolve({ version: 1, items: [{ label: "later", text: "later", start: cursor, end: cursor }] })
    expect(await second).toBeNull()
  })

  test("a service that fails leaves a usable editor with an explicit word; no service is 'LSP off'", async () => {
    const fake = fakeTransport()
    const { controller } = await open({ transport: fake.transport })
    const asked = controller.complete(cursor)
    fake.completions[0]!.answer.reject(new Error("TypeScript server exited"))
    expect(await asked).toBeNull()
    expect(describeState(controller.getState()).completion).toEqual({ word: "LSP unavailable", tone: "amber", title: "TypeScript server exited" })
    controller.edit("const scope = 2\n")
    void controller.save()
    expect(fake.saves).toHaveLength(1)

    const off = await open({ transport: fakeTransport({ lsp: false }).transport })
    expect(off.controller.getState().completion).toEqual({ kind: "unconfigured" })
    expect(describeState(off.controller.getState()).completion.word).toBe("LSP off")
    expect(await off.controller.complete(cursor)).toBeNull()
  })

  test("an item whose range the buffer does not have is dropped; a position off the text is refused", async () => {
    const fake = fakeTransport()
    const { controller } = await open({ transport: fake.transport })
    const asked = controller.complete(cursor)
    fake.completions[0]!.answer.resolve({
      version: 1,
      items: [
        { label: "ok", text: "ok", start: { line: 1, column: 6 }, end: cursor },
        { label: "bad", text: "bad", start: { line: 9, column: 0 }, end: cursor },
      ],
    })
    expect((await asked)?.map((item) => item.label)).toEqual(["ok"])
    expect(await controller.complete({ line: 9, column: 0 })).toBeNull()
    expect(controller.getState().completion).toEqual({ kind: "unavailable", message: "Invalid position" })
  })
})

/* ————— switching, reconnecting ————— */

describe("switching files and reconnecting", () => {
  test("switching away from a stored draft keeps it; switching back restores it; a late load for the old file is ignored", async () => {
    const fake = fakeTransport({ holdLoads: true })
    const store = memoryDraftStore()
    const controller = createFileEditorController({ owner: "s:w-extract", transport: fake.transport, store })
    const opening = controller.open(focus)
    await tick()
    fake.loads[0]!.answer.resolve(fake.files.get(focus.path)!)
    expect(await opening).toEqual({ kind: "opened" })
    controller.edit("const scope = 4\n")
    await tick()

    const second = controller.open(prefetch)
    await tick()
    expect(controller.getState().phase).toBe("loading")
    const third = controller.open(focus)
    await tick()
    /* The old file's load lands after the newer open began: nothing applies. */
    fake.loads[1]!.answer.resolve(fake.files.get(prefetch.path)!)
    expect(await second).toEqual({ kind: "failed", message: "Superseded" })
    fake.loads[2]!.answer.resolve(fake.files.get(focus.path)!)
    expect(await third).toEqual({ kind: "opened" })
    const state = controller.getState()
    expect(state.resource).toEqual(focus)
    expect(state.buffer.text).toBe("const scope = 4\n")
    expect(state.draft.kind).toBe("restored")
  })

  test("a dirty buffer the store refused is not left behind: the switch is refused until it is saved or discarded", async () => {
    const fake = fakeTransport()
    const store = refusingStore()
    const { controller } = await open({ transport: fake.transport, store })
    controller.edit("const scope = 5\n")
    await tick()
    expect(await controller.open(prefetch)).toEqual({ kind: "refused", reason: "Unsaved changes to apps/focus.ts are not stored: save or discard them first" })
    expect(controller.getState().resource).toEqual(focus)
    expect(controller.getState().buffer.text).toBe("const scope = 5\n")
    await controller.discardDraft()
    expect(await controller.open(prefetch)).toEqual({ kind: "opened" })
    expect(controller.getState().buffer.text).toBe("export const prefetch = true\n")
  })

  test("asking again for the file already held reads nothing: a refused request withdrawn to it is refused while the draft stands, and reads nothing even when the draft is dropped as the ask waits", async () => {
    const fake = fakeTransport()
    const store = refusingStore()
    const { controller } = await open({ transport: fake.transport, store })
    controller.edit("const scope = 5\n")
    await tick()
    expect(await controller.open(prefetch)).toEqual({ kind: "refused", reason: "Unsaved changes to apps/focus.ts are not stored: save or discard them first" })
    /* The withdrawal, with the draft still standing: refused, and read nothing. */
    expect(await controller.open(focus)).toEqual({ kind: "refused", reason: "Unsaved changes to apps/focus.ts are not stored: save or discard them first" })
    expect(fake.loads.map((load) => load.resource.path)).toEqual([focus.path])
    /* The withdrawal again, and the draft dropped while it waits on the
       store's queue: the file is held and read already, so it is not
       read again, whichever settles first. */
    const withdrawn = controller.open(focus)
    await controller.discardDraft()
    expect(await withdrawn).toEqual({ kind: "opened" })
    expect(fake.loads.map((load) => load.resource.path)).toEqual([focus.path])
    expect(controller.getState().buffer.text).toBe("const scope = 1\n")
    /* A clean held file asked for by hand: the same rule. */
    expect(await controller.open(focus)).toEqual({ kind: "opened" })
    expect(fake.loads).toHaveLength(1)
  })

  test("a refresh follows the saved copy while clean, and reports a conflict instead of replacing a dirty buffer", async () => {
    const fake = fakeTransport()
    const { controller } = await open({ transport: fake.transport })
    fake.files.set(focus.path, { revision: "rev-2", text: "const scope = 1 // agent\n" })
    await controller.refresh()
    expect(controller.getState().buffer.text).toBe("const scope = 1 // agent\n")
    expect(controller.getState().base?.revision).toBe("rev-2")
    expect(controller.getState().dirty).toBe(false)

    controller.edit("const scope = 6 // agent\n")
    fake.files.set(focus.path, { revision: "rev-3", text: "const scope = 1 // agent again\n" })
    await controller.refresh()
    const state = controller.getState()
    expect(state.buffer.text).toBe("const scope = 6 // agent\n")
    expect(state.conflict?.revision).toBe("rev-3")
    expect(state.base?.revision).toBe("rev-2")
  })

  test("a file that cannot be read is a failed phase with the reason, not an empty buffer", async () => {
    const fake = fakeTransport()
    const { controller, outcome } = await open({ transport: fake.transport, resource: { ...focus, path: "missing.ts" } })
    expect(outcome).toEqual({ kind: "failed", message: "No such file: missing.ts" })
    expect(controller.getState().phase).toBe("failed")
    expect(describeState(controller.getState()).line?.text).toBe("Could not open the file: No such file: missing.ts")
    controller.edit("typed into nothing")
    expect(controller.getState().buffer.version).toBe(0)
  })
})

/* ————— the share and the web store ————— */

describe("sharing and storage", () => {
  test("a share carries the exact text of the buffer and honest provenance: saved when clean, unsaved with its base when not", async () => {
    const fake = fakeTransport()
    const { controller } = await open({ transport: fake.transport })
    const line = { start: { line: 1, column: 6 }, end: { line: 1, column: 11 } }
    expect(shareOf(controller.getState(), line)).toEqual({ owner: "s:w-extract", resource: focus, range: line, text: "scope", provenance: { kind: "saved", revision: "rev-1" } })
    controller.edit("const scopé = 1\n")
    await tick()
    expect(shareOf(controller.getState(), line)).toEqual({ owner: "s:w-extract", resource: focus, range: line, text: "scopé", provenance: { kind: "unsaved", version: 2, baseRevision: "rev-1", stored: true } })
  })

  test("the web store keeps a draft across controllers, refuses an unreadable record, and calls itself durable", async () => {
    const backing = new Map<string, string>()
    const storage = { getItem: (key: string) => backing.get(key) ?? null, setItem: (key: string, value: string) => void backing.set(key, value), removeItem: (key: string) => void backing.delete(key) }
    const store = webStorageDraftStore(storage)
    expect(store.durable).toBe(true)
    const fake = fakeTransport()
    const first = await open({ transport: fake.transport, store })
    first.controller.edit("const scope = 7\n")
    await tick()
    expect(first.controller.getState().draft).toEqual({ kind: "stored", durable: true })
    expect(describeState(first.controller.getState()).line?.text).toBe("Draft stored.")
    first.controller.close()

    const second = await open({ transport: fakeTransport().transport, store })
    expect(second.controller.getState().buffer.text).toBe("const scope = 7\n")

    backing.set(draftKey("s:w-extract", focus), "{not json")
    const third = await open({ transport: fakeTransport().transport, store })
    expect(third.controller.getState().buffer.text).toBe("const scope = 1\n")
    expect(third.controller.getState().draft).toEqual({ kind: "failed", message: "The stored draft is unreadable" })
  })
})

/* ————— the store's order, a refresh's order, a closed editor, a save under a discard ————— */

/** A store whose every write and removal waits for the test to release it,
 *  committing to the backing store only when released — so the test can
 *  land them in any order the world might. */
function heldStore() {
  const inner = memoryDraftStore()
  const writes: Array<{ readonly key: string; readonly record: Parameters<DraftStore["write"]>[1]; readonly answer: Deferred<void> }> = []
  const removes: Array<{ readonly key: string; readonly answer: Deferred<void> }> = []
  const store: DraftStore = {
    durable: false,
    read: inner.read,
    write: (key, record) => {
      const answer = deferred<void>()
      writes.push({ key, record, answer })
      return answer.promise.then(() => inner.write(key, record))
    },
    remove: (key) => {
      const answer = deferred<void>()
      removes.push({ key, answer })
      return answer.promise.then(() => inner.remove(key))
    },
  }
  return { store, inner, writes, removes }
}

const openHeld = async (fake: ReturnType<typeof fakeTransport>, store: DraftStore) => {
  const controller = createFileEditorController({ owner: "s:w-extract", transport: fake.transport, store })
  const opening = controller.open(focus)
  await tick()
  fake.loads[0]!.answer.resolve({ revision: "rev-1", text: "const scope = 1\n" })
  expect(await opening).toEqual({ kind: "opened" })
  return controller
}

describe("the store is written in the buffer's order", () => {
  test("a later write never lands before an earlier one: the store holds the newest buffer once everything settles", async () => {
    const fake = fakeTransport()
    const held = heldStore()
    const { controller } = await open({ transport: fake.transport, store: held.store })
    controller.edit("const scope = 2\n")
    controller.edit("const scope = 3\n")
    await tick()
    /* The world answers newest-first, as an async store may. */
    while (held.writes.length > 0) {
      const pending = held.writes.splice(0)
      for (const write of pending.reverse()) write.answer.resolve()
      await tick()
    }
    expect((await held.inner.read(draftKey("s:w-extract", focus)))?.text).toBe("const scope = 3\n")
    expect(controller.getState().draft).toEqual({ kind: "stored", durable: false })
  })

  test("a write still in flight cannot resurrect a draft the buffer has since dropped", async () => {
    const fake = fakeTransport()
    const held = heldStore()
    const { controller } = await open({ transport: fake.transport, store: held.store })
    controller.edit("const scope = 2\n")
    await tick()
    controller.edit("const scope = 1\n")
    await tick()
    /* Whatever the store was asked, removals land first and the old write last. */
    for (const removal of held.removes.splice(0)) removal.answer.resolve()
    await tick()
    for (const write of held.writes.splice(0)) write.answer.resolve()
    await tick()
    for (const removal of held.removes.splice(0)) removal.answer.resolve()
    await tick()
    expect(await held.inner.read(draftKey("s:w-extract", focus))).toBeNull()
    expect(controller.getState().draft.kind).toBe("none")
  })

  test("an explicit discard outlives a write that was still in flight", async () => {
    const fake = fakeTransport()
    const held = heldStore()
    const { controller } = await open({ transport: fake.transport, store: held.store })
    controller.edit("const scope = 2\n")
    await tick()
    const discarding = controller.discardDraft()
    await tick()
    for (const write of held.writes.splice(0)) write.answer.resolve()
    await tick()
    for (const removal of held.removes.splice(0)) removal.answer.resolve()
    await discarding
    expect(await held.inner.read(draftKey("s:w-extract", focus))).toBeNull()
    expect(controller.getState().buffer.text).toBe("const scope = 1\n")
  })
})

describe("a refresh answers only the file it was asked about", () => {
  test("a refresh read that lands after a save, or while one is in flight, cannot roll the base back", async () => {
    const fake = fakeTransport({ holdLoads: true })
    const controller = await openHeld(fake, memoryDraftStore())

    const refreshing = controller.refresh()
    await tick()
    expect(fake.loads).toHaveLength(2)
    controller.edit("const scope = 2\n")
    const saving = controller.save()
    /* The stale read lands while the save is in flight: nothing moves. */
    fake.loads[1]!.answer.resolve({ revision: "rev-1", text: "const scope = 1\n" })
    await refreshing
    expect(controller.getState().buffer.text).toBe("const scope = 2\n")
    expect(controller.getState().base?.revision).toBe("rev-1")
    expect(controller.getState().save.kind).toBe("saving")

    fake.saves[0]!.answer.resolve({ kind: "saved", revision: "rev-2" })
    await saving
    expect(controller.getState().base).toEqual({ revision: "rev-2", text: "const scope = 2\n" })
    expect(controller.getState().dirty).toBe(false)

    /* A read from before a save, landing after it, is just as stale. */
    const late = controller.refresh()
    await tick()
    controller.edit("const scope = 3\n")
    const secondSave = controller.save()
    fake.saves[1]!.answer.resolve({ kind: "saved", revision: "rev-3" })
    await secondSave
    fake.loads[2]!.answer.resolve({ revision: "rev-2", text: "const scope = 2\n" })
    await late
    const state = controller.getState()
    expect(state.base).toEqual({ revision: "rev-3", text: "const scope = 3\n" })
    expect(state.buffer.text).toBe("const scope = 3\n")
    expect(state.conflict).toBeNull()
    expect(describeState(state).saved.word).toBe("Saved")
  })

  test("two refreshes answered out of order keep the newer read", async () => {
    const fake = fakeTransport({ holdLoads: true })
    const controller = await openHeld(fake, memoryDraftStore())
    const first = controller.refresh()
    const second = controller.refresh()
    await tick()
    fake.loads[2]!.answer.resolve({ revision: "rev-3", text: "// third\n" })
    await second
    expect(controller.getState().base?.revision).toBe("rev-3")
    fake.loads[1]!.answer.resolve({ revision: "rev-2", text: "// second\n" })
    await first
    expect(controller.getState().base?.revision).toBe("rev-3")
    expect(controller.getState().buffer.text).toBe("// third\n")
  })
})

describe("the store's word belongs to the newest intent", () => {
  test("two writes of one buffer version over two bases: the older success cannot mark it stored, the newer failure is the word, and Retry rewrites the right record", async () => {
    const fake = fakeTransport()
    const held = heldStore()
    const { controller } = await open({ transport: fake.transport, store: held.store })
    controller.edit("const scope = 2\n")
    await tick()
    held.writes.shift()!.answer.resolve()
    await tick()
    const saving = controller.save()
    controller.edit("const scope = 3\n")
    await tick()
    /* The v3 write over rev-1 is in flight when the save lands and queues
       the v3 write over rev-2 behind it. */
    expect(held.writes.map((write) => write.record.baseRevision)).toEqual(["rev-1"])
    fake.saves[0]!.answer.resolve({ kind: "saved", revision: "rev-2" })
    await saving
    await tick()
    expect(controller.getState().draft).toEqual({ kind: "writing" })
    held.writes[0]!.answer.resolve()
    await tick()
    await tick()
    expect(controller.getState().draft).toEqual({ kind: "writing" })
    expect(held.writes).toHaveLength(2)
    expect(held.writes[1]!.record).toMatchObject({ version: 3, baseRevision: "rev-2", text: "const scope = 3\n" })
    held.writes[1]!.answer.reject(new Error("Quota exceeded"))
    await tick()
    await tick()
    expect(controller.getState().draft).toEqual({ kind: "failed", message: "Quota exceeded" })
    const retrying = controller.retryStore()
    await tick()
    expect(held.writes[2]!.record).toMatchObject({ version: 3, baseRevision: "rev-2" })
    held.writes[2]!.answer.resolve()
    await retrying
    expect(controller.getState().draft).toEqual({ kind: "stored", durable: false })
    expect(await held.inner.read(draftKey("s:w-extract", focus))).toMatchObject({ version: 3, baseRevision: "rev-2", baseText: "const scope = 2\n" })
  })

  test("a removal that fails cannot silence the word of a write queued behind it", async () => {
    const fake = fakeTransport()
    const held = heldStore()
    const { controller } = await open({ transport: fake.transport, store: held.store })
    controller.edit("const scope = 2\n")
    await tick()
    held.writes.shift()!.answer.resolve()
    await tick()
    controller.edit("const scope = 1\n")
    await tick()
    controller.edit("const scope = 3\n")
    await tick()
    expect(held.removes).toHaveLength(1)
    held.removes[0]!.answer.reject(new Error("Storage is read-only"))
    await tick()
    await tick()
    expect(held.writes).toHaveLength(1)
    held.writes[0]!.answer.resolve()
    await tick()
    await tick()
    expect(controller.getState().draft).toEqual({ kind: "stored", durable: false })
    expect((await held.inner.read(draftKey("s:w-extract", focus)))?.text).toBe("const scope = 3\n")
  })

  test("a removal that fails as the newest intent is the word, with Retry offered through the next write", async () => {
    const fake = fakeTransport()
    const held = heldStore()
    const { controller } = await open({ transport: fake.transport, store: held.store })
    controller.edit("const scope = 2\n")
    await tick()
    held.writes.shift()!.answer.resolve()
    await tick()
    controller.edit("const scope = 1\n")
    await tick()
    held.removes[0]!.answer.reject(new Error("Storage is read-only"))
    await tick()
    await tick()
    expect(controller.getState().draft).toEqual({ kind: "failed", message: "Storage is read-only" })
  })
})

describe("a refresh that fails answers under the same rule as one that succeeds", () => {
  test("a rejected read from before a save cannot clear the save's exclusion or admit a second save", async () => {
    const fake = fakeTransport({ holdLoads: true })
    const controller = await openHeld(fake, memoryDraftStore())
    const refreshing = controller.refresh()
    await tick()
    controller.edit("const scope = 2\n")
    const saving = controller.save()
    expect(fake.saves).toHaveLength(1)
    fake.loads[1]!.answer.reject(new Error("The machine \"dev-brian\" is unreachable."))
    await refreshing
    expect(controller.getState().save).toEqual({ kind: "saving", version: 2 })
    void controller.save()
    expect(fake.saves).toHaveLength(1)
    fake.saves[0]!.answer.resolve({ kind: "saved", revision: "rev-2" })
    await saving
    expect(controller.getState().base?.revision).toBe("rev-2")
    expect(controller.getState().save).toEqual({ kind: "idle" })
    expect(describeState(controller.getState()).line).toBeNull()
  })

  test("a rejected read landing after a successful save cannot overwrite the saved status", async () => {
    const fake = fakeTransport({ holdLoads: true })
    const controller = await openHeld(fake, memoryDraftStore())
    const refreshing = controller.refresh()
    await tick()
    controller.edit("const scope = 2\n")
    const saving = controller.save()
    fake.saves[0]!.answer.resolve({ kind: "saved", revision: "rev-2" })
    await saving
    fake.loads[1]!.answer.reject(new Error("The machine \"dev-brian\" is unreachable."))
    await refreshing
    const state = controller.getState()
    expect(state.save).toEqual({ kind: "idle" })
    expect(state.base?.revision).toBe("rev-2")
    expect(describeState(state).saved.word).toBe("Saved")
    expect(describeState(state).line).toBeNull()
  })

  test("a refresh that fails with nothing in flight says so without touching the save status, and a later read clears it", async () => {
    const fake = fakeTransport({ holdLoads: true })
    const controller = await openHeld(fake, memoryDraftStore())
    const failing = controller.refresh()
    await tick()
    fake.loads[1]!.answer.reject(new Error("The machine \"dev-brian\" is unreachable."))
    await failing
    let state = controller.getState()
    expect(state.save).toEqual({ kind: "idle" })
    expect(describeState(state).saved.word).toBe("Saved")
    expect(describeState(state).line).toEqual({ text: "Could not re-read the saved copy: The machine \"dev-brian\" is unreachable.", tone: "red" })
    const recovering = controller.refresh()
    await tick()
    fake.loads[2]!.answer.resolve({ revision: "rev-1", text: "const scope = 1\n" })
    await recovering
    state = controller.getState()
    expect(describeState(state).line).toBeNull()
  })
})

describe("a switch waits for every store call the buffer made", () => {
  test("a draft typed while the switch waited, whose write then fails, keeps the editor where it is", async () => {
    const fake = fakeTransport({ holdLoads: true })
    const held = heldStore()
    const controller = await openHeld(fake, held.store)
    controller.edit("const scope = 2\n")
    await tick()
    const switching = controller.open(prefetch)
    await tick()
    controller.edit("const scope = 3\n")
    await tick()
    /* The first write lands; the second, queued behind it, is still held:
       the switch must not have started a load yet. */
    held.writes[0]!.answer.resolve()
    await tick()
    await tick()
    expect(fake.loads).toHaveLength(1)
    expect(held.writes).toHaveLength(2)
    held.writes[1]!.answer.reject(new Error("Quota exceeded"))
    expect(await switching).toEqual({ kind: "refused", reason: "Unsaved changes to apps/focus.ts are not stored: save or discard them first" })
    const state = controller.getState()
    expect(state.resource).toEqual(focus)
    expect(state.buffer.text).toBe("const scope = 3\n")
    expect(state.draft).toEqual({ kind: "failed", message: "Quota exceeded" })
  })

  test("a draft typed while the switch waited, whose write then lands, is what the store holds when the switch goes on", async () => {
    const fake = fakeTransport({ holdLoads: true })
    const held = heldStore()
    const controller = await openHeld(fake, held.store)
    controller.edit("const scope = 2\n")
    await tick()
    const switching = controller.open(prefetch)
    await tick()
    controller.edit("const scope = 3\n")
    await tick()
    held.writes[0]!.answer.resolve()
    await tick()
    await tick()
    expect(fake.loads).toHaveLength(1)
    held.writes[1]!.answer.resolve()
    await tick()
    await tick()
    expect(fake.loads).toHaveLength(2)
    fake.loads[1]!.answer.resolve({ revision: "rev-p", text: "export const prefetch = true\n" })
    expect(await switching).toEqual({ kind: "opened" })
    expect(controller.getState().resource).toEqual(prefetch)
    expect((await held.inner.read(draftKey("s:w-extract", focus)))?.text).toBe("const scope = 3\n")
  })
})

describe("a closed editor", () => {
  test("an open that was waiting on the store when the editor closed loads nothing and answers closed", async () => {
    const fake = fakeTransport({ holdLoads: true })
    const held = heldStore()
    const controller = await openHeld(fake, held.store)
    controller.edit("const scope = 2\n")
    await tick()
    const switching = controller.open(prefetch)
    await tick()
    controller.close()
    for (const write of held.writes.splice(0)) write.answer.resolve()
    expect(await switching).toEqual({ kind: "failed", message: "The editor is closed" })
    expect(fake.loads).toHaveLength(1)
    expect(controller.getState().resource).toEqual(focus)
  })

  test("after close, editing, saving, refreshing, discarding and retrying do nothing", async () => {
    const fake = fakeTransport()
    const held = heldStore()
    const { controller } = await open({ transport: fake.transport, store: held.store })
    const before = controller.getState()
    controller.close()
    controller.edit("const scope = 2\n")
    await controller.save()
    await controller.refresh()
    await controller.discardDraft()
    await controller.retryStore()
    expect(controller.getState()).toBe(before)
    expect(fake.saves).toHaveLength(0)
    expect(fake.loads).toHaveLength(1)
    expect(held.writes).toHaveLength(0)
    expect(held.removes).toHaveLength(0)
  })
})

/* ————— another transport under the same buffer ————— */

describe("a transport swapped under an open buffer", () => {
  const cursor = { line: 1, column: 15 }

  test("keeps the file, the buffer and the draft's word; the LSP word follows the new transport; a completion in flight is cancelled and later ones go to the new service", async () => {
    const first = fakeTransport()
    const store = refusingStore()
    const { controller } = await open({ transport: first.transport, store })
    controller.edit("const scope = 2\n")
    await tick()
    expect(controller.getState().draft).toEqual({ kind: "failed", message: "Quota exceeded" })
    const asked = controller.complete(cursor)
    expect(controller.getState().completion).toEqual({ kind: "pending", version: 2 })

    const off = fakeTransport({ lsp: false })
    controller.setTransport(off.transport)
    const state = controller.getState()
    expect(state.resource).toEqual(focus)
    expect(state.phase).toBe("ready")
    expect(state.buffer).toEqual({ version: 2, text: "const scope = 2\n" })
    expect(state.dirty).toBe(true)
    expect(state.base?.revision).toBe("rev-1")
    expect(state.draft).toEqual({ kind: "failed", message: "Quota exceeded" })
    expect(state.completion).toEqual({ kind: "unconfigured" })
    expect(describeState(state).completion.word).toBe("LSP off")
    /* The old service's request is cancelled; its late reply lands nowhere. */
    expect(first.completions[0]!.signal.aborted).toBe(true)
    first.completions[0]!.answer.resolve({ version: 2, items: [{ label: "late", text: "late", start: cursor, end: cursor }] })
    expect(await asked).toBeNull()
    expect(controller.getState().completion).toEqual({ kind: "unconfigured" })
    /* Nothing is asked of a transport without a service. */
    expect(await controller.complete(cursor)).toBeNull()
    expect(first.completions).toHaveLength(1)
    /* Nothing was read again: the buffer is the one typed. */
    expect(first.loads).toHaveLength(1)
    expect(off.loads).toHaveLength(0)
    /* The store's refusal still guards the switch. */
    expect(await controller.open(prefetch)).toEqual({ kind: "refused", reason: "Unsaved changes to apps/focus.ts are not stored: save or discard them first" })
    expect(controller.getState().buffer.text).toBe("const scope = 2\n")

    const again = fakeTransport()
    controller.setTransport(again.transport)
    expect(controller.getState().completion).toEqual({ kind: "idle" })
    expect(describeState(controller.getState()).completion.word).toBe("LSP on")
    const served = controller.complete(cursor)
    expect(again.completions[0]?.request).toEqual({ resource: focus, version: 2, text: "const scope = 2\n", position: cursor })
    again.completions[0]!.answer.resolve({ version: 2, items: [{ label: "scope", text: "scope", start: { line: 1, column: 6 }, end: { line: 1, column: 11 } }] })
    expect((await served)?.map((item) => item.label)).toEqual(["scope"])
    /* A save goes through the transport that stands now. */
    void controller.save()
    expect(first.saves).toHaveLength(0)
    expect(again.saves).toHaveLength(1)
    expect(again.saves[0]!.input).toEqual({ resource: focus, expectedRevision: "rev-1", text: "const scope = 2\n" })
  })

  test("the same transport again is nothing; a load in flight lands as it was sent; a refresh reads through the new one; after close no transport is taken", async () => {
    const held = fakeTransport({ holdLoads: true })
    const controller = createFileEditorController({ owner: "s:w-extract", transport: held.transport, store: memoryDraftStore() })
    const opening = controller.open(focus)
    await tick()
    const before = controller.getState()
    controller.setTransport(held.transport)
    expect(controller.getState()).toBe(before)

    const next = fakeTransport({ lsp: false })
    controller.setTransport(next.transport)
    expect(controller.getState().phase).toBe("loading")
    held.loads[0]!.answer.resolve({ revision: "rev-1", text: "const scope = 1\n" })
    expect(await opening).toEqual({ kind: "opened" })
    expect(controller.getState().buffer.text).toBe("const scope = 1\n")
    expect(controller.getState().completion).toEqual({ kind: "unconfigured" })
    expect(next.loads).toHaveLength(0)
    void controller.refresh()
    expect(held.loads).toHaveLength(1)
    expect(next.loads).toHaveLength(1)

    controller.close()
    const after = controller.getState()
    controller.setTransport(fakeTransport().transport)
    expect(controller.getState()).toBe(after)
  })
})

describe("a discard under a save in flight", () => {
  test("the save keeps its exclusion: a discard while saving is refused, and the one reply lands on the base it was for", async () => {
    const fake = fakeTransport()
    const { controller } = await open({ transport: fake.transport })
    controller.edit("const scope = 2\n")
    const saving = controller.save()
    await controller.discardDraft()
    expect(controller.getState().save).toEqual({ kind: "saving", version: 2 })
    expect(controller.getState().buffer.text).toBe("const scope = 2\n")
    void controller.save()
    expect(fake.saves).toHaveLength(1)
    fake.saves[0]!.answer.resolve({ kind: "saved", revision: "rev-2" })
    await saving
    const state = controller.getState()
    expect(state.base).toEqual({ revision: "rev-2", text: "const scope = 2\n" })
    expect(state.dirty).toBe(false)
    expect(state.save.kind).toBe("idle")
  })
})
