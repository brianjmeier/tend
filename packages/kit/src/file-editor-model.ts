
import { refusalOf } from "./view"


/** The file, named completely: the machine that owns it, the configured
 *  root, the path under that root. A filename alone never identifies a
 *  draft (two machines may hold the same path). */
export type FileEditorResource = {
  readonly machine: string
  readonly root: string
  readonly path: string
}

export type FilePosition = { readonly line: number; readonly column: number }
export type FileRange = { readonly start: FilePosition; readonly end: FilePosition }

export const sameResource = (a: FileEditorResource, b: FileEditorResource): boolean =>
  a.machine === b.machine && a.root === b.root && a.path === b.path

/** The draft store's key: the owner (a session or station id — who holds
 *  the buffer) and the whole resource identity, serialized so no field can
 *  run into its neighbour. */
export const draftKey = (owner: string, resource: FileEditorResource): string =>
  JSON.stringify(["tend.file-editor.draft", 1, owner, resource.machine, resource.root, resource.path])

export const linesOf = (text: string): string[] => text.split("\n")
const lineLength = (line: string, last: boolean): number => (!last && line.endsWith("\r") ? line.length - 1 : line.length)

export function offsetOf(text: string, position: FilePosition): number {
  const lines = linesOf(text)
  if (!Number.isSafeInteger(position.line) || position.line < 1 || position.line > lines.length) throw new Error("Invalid position")
  const line = lines[position.line - 1]!
  if (!Number.isSafeInteger(position.column) || position.column < 0 || position.column > lineLength(line, position.line === lines.length)) throw new Error("Invalid column")
  let offset = position.column
  for (let index = 0; index < position.line - 1; index++) offset += lines[index]!.length + 1
  const before = text.charCodeAt(offset - 1)
  const after = text.charCodeAt(offset)
  if (before >= 0xd800 && before <= 0xdbff && after >= 0xdc00 && after <= 0xdfff) throw new Error("Position splits surrogate pair")
  return offset
}

export function positionOf(text: string, offset: number): FilePosition {
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > text.length) throw new Error("Invalid offset")
  const lines = linesOf(text)
  let start = 0
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]!
    const end = start + line.length
    if (offset <= end || index === lines.length - 1) {
      return { line: index + 1, column: Math.min(offset - start, lineLength(line, index === lines.length - 1)) }
    }
    start = end + 1
  }
  throw new Error("Invalid offset")
}

export function rangeText(text: string, range: FileRange): string {
  const start = offsetOf(text, range.start)
  const end = offsetOf(text, range.end)
  if (end < start) throw new Error("Reversed range")
  return text.slice(start, end)
}


/** A copy of the file as the daemon last read or wrote it. */
export type SavedFile = { readonly revision: string; readonly text: string }

export type SaveOutcome =
  | { readonly kind: "saved"; readonly revision: string }
  | { readonly kind: "conflict"; readonly saved: SavedFile }

export type CompletionItem = {
  readonly label: string
  /** The text that replaces `start`–`end` of the requested buffer. */
  readonly text: string
  readonly start: FilePosition
  readonly end: FilePosition
  readonly detail?: string
}

export type CompletionRequest = {
  readonly resource: FileEditorResource
  /** The exact buffer the completion is for. */
  readonly version: number
  readonly text: string
  readonly position: FilePosition
}

/** The reply names the version it completed; anything else is refused. */
export type CompletionReply = { readonly version: number; readonly items: readonly CompletionItem[] }

export type FileEditorTransport = {
  load(resource: FileEditorResource, signal: AbortSignal): Promise<SavedFile>
  save(input: { readonly resource: FileEditorResource; readonly expectedRevision: string; readonly text: string }, signal: AbortSignal): Promise<SaveOutcome>
  /** Absent when no language service is configured for this editor. */
  readonly complete?: (request: CompletionRequest, signal: AbortSignal) => Promise<CompletionReply>
}


export type DraftRecord = {
  readonly owner: string
  readonly resource: FileEditorResource
  /** The saved copy the draft was typed over, whole: restoring it later
   *  must not guess what the file said at the time. */
  readonly baseRevision: string
  readonly baseText: string
  readonly version: number
  readonly text: string
}

export type DraftStore = {
  /** True only when a write survives a page reload; the memory store says
   *  false and the editor prints that truth. */
  readonly durable: boolean
  read(key: string): Promise<DraftRecord | null>
  write(key: string, record: DraftRecord): Promise<void>
  remove(key: string): Promise<void>
}

/** Drafts kept for as long as this store object lives — across a remount,
 *  not across a reload. */
export function memoryDraftStore(): DraftStore {
  const records = new Map<string, DraftRecord>()
  return {
    durable: false,
    read: async (key) => records.get(key) ?? null,
    write: async (key, record) => {
      records.set(key, record)
    },
    remove: async (key) => {
      records.delete(key)
    },
  }
}

const isRecord = (value: unknown): value is DraftRecord => {
  if (typeof value !== "object" || value === null) return false
  const record = value as Record<string, unknown>
  const resource = record.resource as Record<string, unknown> | undefined
  return (
    typeof record.owner === "string" &&
    typeof resource === "object" && resource !== null &&
    typeof resource.machine === "string" && typeof resource.root === "string" && typeof resource.path === "string" &&
    typeof record.baseRevision === "string" && typeof record.baseText === "string" &&
    Number.isSafeInteger(record.version) && (record.version as number) >= 1 &&
    typeof record.text === "string"
  )
}

/** Drafts in web storage (localStorage): durable across a reload of the
 *  same origin. A refused write (quota, private mode) rejects, and the
 *  editor prints that the draft lives only in memory; an unreadable
 *  record rejects rather than passing for "no draft". */
export function webStorageDraftStore(storage: Pick<Storage, "getItem" | "setItem" | "removeItem">): DraftStore {
  return {
    durable: true,
    read: async (key) => {
      const raw = storage.getItem(key)
      if (raw === null) return null
      let parsed: unknown
      try {
        parsed = JSON.parse(raw)
      } catch {
        throw new Error("The stored draft is unreadable")
      }
      if (!isRecord(parsed)) throw new Error("The stored draft is unreadable")
      return parsed
    },
    write: async (key, record) => {
      storage.setItem(key, JSON.stringify(record))
    },
    remove: async (key) => {
      storage.removeItem(key)
    },
  }
}


export type SaveStatus =
  | { readonly kind: "idle" }
  | { readonly kind: "saving"; readonly version: number }
  | { readonly kind: "failed"; readonly message: string }

export type CompletionStatus =
  | { readonly kind: "unconfigured" }
  | { readonly kind: "idle" }
  | { readonly kind: "pending"; readonly version: number }
  | { readonly kind: "unavailable"; readonly message: string }

export type DraftStatus =
  | { readonly kind: "none" }
  | { readonly kind: "writing" }
  | { readonly kind: "stored"; readonly durable: boolean }
  | { readonly kind: "restored"; readonly durable: boolean }
  | { readonly kind: "failed"; readonly message: string }

export type FileEditorState = {
  readonly owner: string
  readonly resource: FileEditorResource | null
  readonly phase: "empty" | "loading" | "ready" | "failed"
  /** Why the file could not be read: the open, while `phase` is `failed`;
   *  the last refresh, while `ready` (cleared by the next read that lands). */
  readonly loadError: string | null
  /** The saved copy the buffer descends from — the expected revision of
   *  the next save. */
  readonly base: SavedFile | null
  /** A newer saved copy the buffer does not descend from (a refused save,
   *  a refresh under a dirty buffer). Discarding the draft takes it. */
  readonly conflict: SavedFile | null
  readonly buffer: { readonly version: number; readonly text: string }
  /** The buffer differs from the base — an unsaved contribution. */
  readonly dirty: boolean
  readonly save: SaveStatus
  readonly completion: CompletionStatus
  readonly draft: DraftStatus
}

export type OpenOutcome =
  | { readonly kind: "opened" }
  | { readonly kind: "failed"; readonly message: string }
  | { readonly kind: "refused"; readonly reason: string }

export type FileEditorController = {
  getState(): FileEditorState
  subscribe(listener: () => void): () => void
  /** Load a file; a dirty buffer that the store holds stays recoverable, a
   *  dirty buffer the store refused keeps the editor where it is. */
  open(resource: FileEditorResource): Promise<OpenOutcome>
  /** The buffer as typed: a new version, the draft written to the store. */
  edit(text: string): void
  /** Compare-and-save the buffer as it is now, against the base revision. */
  save(): Promise<void>
  /** Completions for the buffer as it is now; null when the reply was
   *  stale, cancelled, or the service is unavailable. */
  complete(position: FilePosition): Promise<readonly CompletionItem[] | null>
  cancelCompletion(): void
  /** Re-read the saved copy (a reconnect): a clean buffer follows it, a
   *  dirty one keeps typing over its base and reports the conflict. */
  refresh(): Promise<void>
  /** Explicitly drop the draft and take the newest saved copy. */
  discardDraft(): Promise<void>
  /** Try the store again after it refused. */
  retryStore(): Promise<void>
  /** Speak to another transport from now on (a language service gone or
   *  back): the same file, the same buffer, the same draft's word — nothing
   *  is reloaded or dropped. A completion in flight was the old service's
   *  and is cancelled; the completion word follows the new transport ('LSP
   *  off' when it has none). A load or a save already sent lands as sent. */
  setTransport(transport: FileEditorTransport): void
  /** Abort in-flight work; the controller answers nothing after. */
  close(): void
}

const messageOf = (failure: unknown): string => refusalOf(failure)

export const shortRevision = (revision: string): string => revision.slice(0, 7)

export function createFileEditorController({
  owner,
  transport: initialTransport,
  store,
}: {
  readonly owner: string
  readonly transport: FileEditorTransport
  readonly store: DraftStore
}): FileEditorController {
  let transport = initialTransport
  const restingCompletion = (): CompletionStatus => ({ kind: transport.complete === undefined ? "unconfigured" : "idle" })
  let state: FileEditorState = {
    owner,
    resource: null,
    phase: "empty",
    loadError: null,
    base: null,
    conflict: null,
    buffer: { version: 0, text: "" },
    dirty: false,
    save: { kind: "idle" },
    completion: restingCompletion(),
    draft: { kind: "none" },
  }
  const listeners = new Set<() => void>()
  const set = (patch: Partial<FileEditorState>) => {
    const next = { ...state, ...patch }
    state = { ...next, dirty: next.base !== null && next.buffer.text !== next.base.text }
    for (const listener of listeners) listener()
  }

  let generation = 0
  let lifetime = new AbortController()
  let inflightCompletion: AbortController | null = null
  let closed = false
  const live = () => !closed && state.phase === "ready" && state.base !== null

  let storeQueue: Promise<void> = Promise.resolve()
  let storeIntent = 0
  const enqueueStore = (run: (intent: number) => Promise<void>): Promise<void> => {
    const intent = ++storeIntent
    const job = storeQueue.then(() => (intent === storeIntent ? run(intent) : undefined))
    storeQueue = job.catch(() => {})
    return job
  }
  const speaksFor = (intent: number, mine: number) => generation === mine && intent === storeIntent

  let refreshRead = 0
  let refreshAnswered = 0

  const key = () => (state.resource === null ? null : draftKey(owner, state.resource))

  const writeDraft = (mine: number): Promise<void> => {
    const at = key()
    if (at === null || state.base === null) return Promise.resolve()
    const record: DraftRecord = { owner, resource: state.resource!, baseRevision: state.base.revision, baseText: state.base.text, version: state.buffer.version, text: state.buffer.text }
    set({ draft: { kind: "writing" } })
    return enqueueStore(async (intent) => {
      try {
        await store.write(at, record)
        if (speaksFor(intent, mine)) set({ draft: { kind: "stored", durable: store.durable } })
      } catch (failure) {
        if (speaksFor(intent, mine)) set({ draft: { kind: "failed", message: messageOf(failure) } })
      }
    })
  }

  const removeDraft = (mine: number): Promise<void> => {
    const at = key()
    if (at === null) return Promise.resolve()
    return enqueueStore(async (intent) => {
      try {
        await store.remove(at)
      } catch (failure) {
        if (speaksFor(intent, mine)) set({ draft: { kind: "failed", message: messageOf(failure) } })
      }
    })
  }

  const syncDraft = (mine: number) => {
    if (state.dirty) void writeDraft(mine)
    else {
      set({ draft: { kind: "none" } })
      void removeDraft(mine)
    }
  }

  const cancelCompletion = () => {
    inflightCompletion?.abort()
    inflightCompletion = null
    if (state.completion.kind === "pending") set({ completion: { kind: "idle" } })
  }

  const controller: FileEditorController = {
    getState: () => state,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },

    async open(resource) {
      if (closed) return { kind: "failed", message: "The editor is closed" }
      for (;;) {
        const queue = storeQueue
        await queue
        if (storeQueue === queue) break
      }
      if (closed) return { kind: "failed", message: "The editor is closed" }
      if (state.dirty && state.draft.kind === "failed") {
        return { kind: "refused", reason: `Unsaved changes to ${state.resource!.path} are not stored: save or discard them first` }
      }
      if (state.phase === "ready" && state.resource !== null && sameResource(state.resource, resource)) return { kind: "opened" }
      cancelCompletion()
      lifetime.abort()
      lifetime = new AbortController()
      const mine = ++generation
      set({
        resource,
        phase: "loading",
        loadError: null,
        base: null,
        conflict: null,
        buffer: { version: 0, text: "" },
        save: { kind: "idle" },
        completion: restingCompletion(),
        draft: { kind: "none" },
      })
      let saved: SavedFile
      let draft: DraftRecord | null = null
      let draftFailure: string | null = null
      try {
        const results = await Promise.all([
          transport.load(resource, lifetime.signal),
          store.read(draftKey(owner, resource)).catch((failure: unknown) => {
            draftFailure = messageOf(failure)
            return null
          }),
        ])
        saved = results[0]
        draft = results[1]
      } catch (failure) {
        if (generation !== mine) return { kind: "failed", message: "Superseded" }
        const message = messageOf(failure)
        set({ phase: "failed", loadError: message })
        return { kind: "failed", message }
      }
      if (generation !== mine) return { kind: "failed", message: "Superseded" }
      if (draft !== null && draft.owner === owner && sameResource(draft.resource, resource) && draft.text !== saved.text) {
        const current = draft.baseRevision === saved.revision
        set({
          phase: "ready",
          base: current ? saved : { revision: draft.baseRevision, text: draft.baseText },
          conflict: current ? null : saved,
          buffer: { version: draft.version, text: draft.text },
          draft: { kind: "restored", durable: store.durable },
        })
        return { kind: "opened" }
      }
      set({
        phase: "ready",
        base: saved,
        buffer: { version: 1, text: saved.text },
        draft: draftFailure === null ? { kind: "none" } : { kind: "failed", message: draftFailure },
      })
      return { kind: "opened" }
    },

    edit(text) {
      if (!live() || text === state.buffer.text) return
      set({ buffer: { version: state.buffer.version + 1, text } })
      syncDraft(generation)
    },

    async save() {
      if (!live() || state.save.kind === "saving") return
      const mine = generation
      const snapshot = { version: state.buffer.version, text: state.buffer.text, expectedRevision: state.base!.revision, resource: state.resource! }
      set({ save: { kind: "saving", version: snapshot.version } })
      let outcome: SaveOutcome
      try {
        outcome = await transport.save({ resource: snapshot.resource, expectedRevision: snapshot.expectedRevision, text: snapshot.text }, lifetime.signal)
      } catch (failure) {
        if (generation !== mine) return
        set({ save: { kind: "failed", message: messageOf(failure) } })
        return
      }
      if (generation !== mine) return
      if (outcome.kind === "conflict") {
        set({ save: { kind: "idle" }, conflict: outcome.saved })
        return
      }
      set({ save: { kind: "idle" }, base: { revision: outcome.revision, text: snapshot.text }, conflict: null })
      syncDraft(mine)
    },

    async complete(position) {
      if (transport.complete === undefined || !live()) return null
      cancelCompletion()
      const mine = generation
      const request: CompletionRequest = { resource: state.resource!, version: state.buffer.version, text: state.buffer.text, position }
      try {
        offsetOf(request.text, position)
      } catch (failure) {
        set({ completion: { kind: "unavailable", message: messageOf(failure) } })
        return null
      }
      const own = new AbortController()
      const onLifetimeAbort = () => own.abort()
      lifetime.signal.addEventListener("abort", onLifetimeAbort)
      inflightCompletion = own
      set({ completion: { kind: "pending", version: request.version } })
      let reply: CompletionReply
      try {
        reply = await transport.complete(request, own.signal)
      } catch (failure) {
        if (own.signal.aborted || generation !== mine) return null
        inflightCompletion = null
        set({ completion: { kind: "unavailable", message: messageOf(failure) } })
        return null
      } finally {
        lifetime.signal.removeEventListener("abort", onLifetimeAbort)
      }
      if (own.signal.aborted || generation !== mine) return null
      inflightCompletion = null
      if (reply.version !== request.version) {
        set({ completion: { kind: "unavailable", message: `The completion answered version ${reply.version}, not ${request.version}` } })
        return null
      }
      set({ completion: { kind: "idle" } })
      if (state.buffer.version !== request.version || state.buffer.text !== request.text) return null
      return reply.items.filter((item) => {
        try {
          return offsetOf(request.text, item.start) <= offsetOf(request.text, item.end)
        } catch {
          return false
        }
      })
    },

    cancelCompletion,

    async refresh() {
      if (!live()) return
      const mine = generation
      const read = ++refreshRead
      const askedBase = state.base!.revision
      const admitted = () =>
        generation === mine && state.base !== null && read > refreshAnswered && state.base.revision === askedBase && state.save.kind !== "saving"
      let saved: SavedFile
      try {
        saved = await transport.load(state.resource!, lifetime.signal)
      } catch (failure) {
        if (!admitted()) return
        refreshAnswered = read
        set({ loadError: messageOf(failure) })
        return
      }
      if (!admitted()) return
      refreshAnswered = read
      if (saved.revision === state.base!.revision) {
        set({ conflict: null, loadError: null })
        return
      }
      if (!state.dirty) {
        set({ base: saved, conflict: null, loadError: null, buffer: { version: state.buffer.version + 1, text: saved.text } })
        return
      }
      set({ conflict: saved, loadError: null })
    },

    async discardDraft() {
      if (!live() || state.save.kind === "saving") return
      const mine = generation
      cancelCompletion()
      const saved = state.conflict ?? state.base!
      set({ base: saved, conflict: null, buffer: { version: state.buffer.version + 1, text: saved.text }, save: { kind: "idle" }, draft: { kind: "none" } })
      await removeDraft(mine)
    },

    async retryStore() {
      if (!live() || !state.dirty) return
      await writeDraft(generation)
    },

    setTransport(next) {
      if (closed || next === transport) return
      transport = next
      inflightCompletion?.abort()
      inflightCompletion = null
      set({ completion: restingCompletion() })
    },

    close() {
      closed = true
      cancelCompletion()
      lifetime.abort()
      generation++
      listeners.clear()
    },
  }
  return controller
}


export type FileEditorProvenance =
  | { readonly kind: "saved"; readonly revision: string }
  | { readonly kind: "unsaved"; readonly version: number; readonly baseRevision: string; readonly stored: boolean }

export type FileEditorShare = {
  readonly owner: string
  readonly resource: FileEditorResource
  readonly range: FileRange
  /** The exact selected text of the buffer as shared. */
  readonly text: string
  readonly provenance: FileEditorProvenance
}

export function shareOf(state: FileEditorState, range: FileRange): FileEditorShare | null {
  if (state.phase !== "ready" || state.resource === null || state.base === null) return null
  const text = rangeText(state.buffer.text, range)
  const provenance: FileEditorProvenance = state.dirty
    ? { kind: "unsaved", version: state.buffer.version, baseRevision: state.base.revision, stored: state.draft.kind === "stored" || state.draft.kind === "restored" }
    : { kind: "saved", revision: state.base.revision }
  return { owner: state.owner, resource: state.resource, range, text, provenance }
}

export function describeState(state: FileEditorState): {
  readonly saved: { readonly word: string; readonly tone: "neutral" | "amber" | "red" }
  readonly completion: { readonly word: string; readonly tone: "neutral" | "amber"; readonly title?: string }
  readonly line: { readonly text: string; readonly tone: "muted" | "red" } | null
} {
  const saved =
    state.phase === "empty" ? { word: "No file open", tone: "neutral" as const }
    : state.phase === "loading" ? { word: "Opening…", tone: "neutral" as const }
    : state.phase === "failed" ? { word: "Could not open", tone: "red" as const }
    : state.save.kind === "saving" ? { word: "Saving…", tone: "amber" as const }
    : state.save.kind === "failed" ? { word: "Save failed", tone: "red" as const }
    : state.conflict !== null ? { word: "Conflict", tone: "red" as const }
    : state.dirty ? { word: `Unsaved · v${state.buffer.version}`, tone: "amber" as const }
    : { word: "Saved", tone: "neutral" as const }
  const completion =
    state.completion.kind === "unconfigured" ? { word: "LSP off", tone: "neutral" as const, title: "No language service is configured for this file" }
    : state.completion.kind === "pending" ? { word: "LSP…", tone: "neutral" as const }
    : state.completion.kind === "unavailable" ? { word: "LSP unavailable", tone: "amber" as const, title: state.completion.message }
    : { word: "LSP on", tone: "neutral" as const }
  const red = (text: string) => ({ text, tone: "red" as const })
  const muted = (text: string) => ({ text, tone: "muted" as const })
  const line =
    state.phase === "failed" ? red(`Could not open the file: ${state.loadError}`)
    : state.phase === "loading" ? muted("Opening…")
    : state.save.kind === "failed" ? red(`Save failed: ${state.save.message}. The buffer is unchanged.`)
    : state.loadError !== null ? red(`Could not re-read the saved copy: ${state.loadError}`)
    : state.conflict !== null ? red(`The saved file changed under this draft (${shortRevision(state.base?.revision ?? "")} → ${shortRevision(state.conflict.revision)}). Keep typing, share it as unsaved, or reload the saved copy.`)
    : state.draft.kind === "failed" ? red(`Draft not stored: ${state.draft.message}. It lives only in this editor.`)
    : state.draft.kind === "restored" ? muted(`Restored an unsaved draft (v${state.buffer.version})${state.draft.durable ? "" : " from memory"}.`)
    : state.draft.kind === "stored" ? muted(state.draft.durable ? "Draft stored." : "Draft kept in memory only — a reload loses it.")
    : null
  return { saved, completion, line }
}
