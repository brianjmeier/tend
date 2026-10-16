import { isRecord, isStringArray } from "./lib/decode"
import { loadDurableFile, saveDurableFile } from "./lib/durable-file"

/** Who a note was handed to, and who heard it, as Backlog recorded them. */
export type NoteHeard = { readonly sent: ReadonlySet<string>; readonly heard: ReadonlySet<string> }

/** Backlog's own record of each pending note's delivery, kept across
 *  restarts so a trimmed mailbox never makes a heard note look unheard. */
export type NoteHearings = {
  readonly of: (id: string) => Promise<NoteHeard>
  readonly sent: (id: string, sessionId: string) => Promise<void>
  readonly heard: (id: string, sessionId: string) => Promise<void>
  readonly withdrawn: (id: string, sessionId: string) => Promise<void>
  readonly keep: (ids: ReadonlySet<string>) => Promise<void>
}

const HEARINGS_VERSION = 1 as const

type Entry = { readonly sent: readonly string[]; readonly heard: readonly string[] }

type HearingsFile = { readonly version: typeof HEARINGS_VERSION; readonly notes: Readonly<Record<string, Entry>> }

const EMPTY: Entry = { sent: [], heard: [] }

const isEntry = (value: unknown): value is Entry => isRecord(value) && isStringArray(value.sent) && isStringArray(value.heard)

const hearingsOf = (path: string) => (raw: unknown): HearingsFile => {
  if (!isRecord(raw) || raw.version !== HEARINGS_VERSION || !isRecord(raw.notes) || !Object.values(raw.notes).every(isEntry)) {
    throw new Error(`The note hearings at ${path} do not read as Backlog's record of who heard each note.`)
  }
  return { version: HEARINGS_VERSION, notes: raw.notes as Record<string, Entry> }
}

const withSession = (sessions: readonly string[], sessionId: string): readonly string[] =>
  sessions.includes(sessionId) ? sessions : [...sessions, sessionId]

/** The record in the file at `path`; one change at a time. */
export const noteHearingsFile = (path: string): NoteHearings => {
  let turn: Promise<unknown> = Promise.resolve()
  const read = async (): Promise<HearingsFile> => {
    const loaded = await loadDurableFile(path, { decode: hearingsOf(path), missing: () => ({ version: HEARINGS_VERSION, notes: {} }) })
    if (!loaded.ok) throw loaded.cause
    return loaded.value
  }
  const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
    const done = turn.then(work, work)
    turn = done.catch(() => undefined)
    return done
  }
  const change = (next: (file: HearingsFile) => HearingsFile | null) => inTurn(async () => {
    const changed = next(await read())
    if (changed !== null) await saveDurableFile<HearingsFile>(path, changed)
  })
  const mark = (side: keyof Entry) => (id: string, sessionId: string) => change((file) => {
    const entry = file.notes[id] ?? EMPTY
    if (entry[side].includes(sessionId)) return null
    return { ...file, notes: { ...file.notes, [id]: { ...entry, [side]: withSession(entry[side], sessionId) } } }
  })
  return {
    of: (id) => inTurn(async () => {
      const entry = (await read()).notes[id] ?? EMPTY
      return { sent: new Set(entry.sent), heard: new Set(entry.heard) }
    }),
    sent: mark("sent"),
    heard: mark("heard"),
    withdrawn: (id, sessionId) => change((file) => {
      const entry = file.notes[id] ?? EMPTY
      if (!entry.sent.includes(sessionId)) return null
      return { ...file, notes: { ...file.notes, [id]: { ...entry, sent: entry.sent.filter((sent) => sent !== sessionId) } } }
    }),
    keep: (ids) => change((file) => {
      const kept = Object.entries(file.notes).filter(([id]) => ids.has(id))
      return kept.length === Object.keys(file.notes).length ? null : { ...file, notes: Object.fromEntries(kept) }
    }),
  }
}
