import { createHash } from "node:crypto"

import type { Clock } from "../../../../packages/protocol/src/clock"
import { speakably } from "../../../../packages/protocol/src/errors"
import { decodeTendToolInput } from "../../../../packages/tend/src/catalogue"
import {
  SAVED_CODE_MAX_BYTES_PER_SESSION,
  SAVED_CODE_MAX_PER_SESSION,
  SAVED_CODE_RUN_ERROR_MAX,
  SAVED_CODE_RUNS_KEPT,
  checkSavedCodeLimits,
  savedCodeBytes,
  type SavedCode,
  type SavedCodeEntry,
  type SavedCodeHeld,
  type SavedCodeHeldInput,
  type SavedCodeListing,
  type SavedCodeNameInput,
  type SavedCodeRun,
  type SavedCodeRuns,
  type SavedCodeSaveInput,
  type SavedCodeShelf,
} from "../../../../packages/tend/src/saved-code"
import {
  withConversationRun,
  type ConversationRunRecord,
  type SessionRecord,
  type StateDocument,
} from "../state/state-document"
import { tendiesOfRole, withTendy } from "../state/tendies"
import type { StateWriter } from "../state/state-writer"
import type { Caller } from "../transport/caller"
import { findLive } from "./session-boards"

export type SessionCode = {
  save(input: unknown, caller: Caller): Promise<SavedCodeEntry>
  list(caller: Caller): Promise<SavedCodeListing>
  get(input: unknown, caller: Caller): Promise<SavedCode>
  remove(input: unknown, caller: Caller): Promise<void>
  noteRun(input: SavedCodeRunNote, caller: Caller): Promise<void>
}

export type SavedCodeRunNote = {
  readonly name: string
  readonly revision: number
  readonly savedAt: string
  readonly sha256: string
  readonly run: SavedCodeRun
}

const ownSession = (caller: Caller): string => {
  if (caller.kind !== "agent") speakably("Saved code belongs to a session: only that session's own call reaches it.")
  return caller.sessionId
}

const heldBy = (document: StateDocument, sessionId: string): { session: SessionRecord; run: ConversationRunRecord } => {
  const session = findLive(document, sessionId)
  if (session === undefined) speakably(`The session "${sessionId}" is not on the board; its saved code went with it.`)
  const run = session.run
  if (run === undefined || run.kind !== "conversation") speakably(`The session "${sessionId}" is a terminal; saved code belongs to conversations.`)
  return { session, run }
}

const ownRecord = (shelf: SavedCodeShelf | undefined, name: string): SavedCode | undefined =>
  shelf !== undefined && Object.hasOwn(shelf, name) ? shelf[name] : undefined

const entryOf = ({ source: _source, args: _args, ...entry }: SavedCode): SavedCodeEntry => entry

const shelfBytes = (shelf: SavedCodeShelf): number =>
  Object.values(shelf).reduce((total, record) => total + savedCodeBytes(record), 0)

const withShelf = (run: ConversationRunRecord, shelf: SavedCodeShelf): ConversationRunRecord => {
  const { savedCode: _old, ...rest } = run
  return Object.keys(shelf).length === 0 ? rest : { ...rest, savedCode: shelf }
}

export const withoutSavedCode = (session: SessionRecord): SessionRecord =>
  session.run?.kind === "conversation" && session.run.savedCode !== undefined
    ? withConversationRun(session, withShelf(session.run, {}))
    : session

const byName = (left: SavedCode, right: SavedCode): number => left.name.localeCompare(right.name)

const heldShelfOf = (document: StateDocument, stationId: string, input: SavedCodeHeldInput): SavedCode[] => {
  const session = tendiesOfRole(document, stationId).find((candidate) => candidate.id === input.session)
  if (session === undefined) speakably(`"${stationId}" does not hold "${input.session}"; a station reads only the saved code of a session it holds.`)
  const shelf = session.run?.kind === "conversation" ? (session.run.savedCode ?? {}) : {}
  return Object.values(shelf).sort(byName)
}

export const heldCodeOf = (document: StateDocument, stationId: string, input: SavedCodeHeldInput): SavedCodeHeld =>
  ({ code: heldShelfOf(document, stationId, input).map((record) => structuredClone(record)) })

export const heldListingOf = (document: StateDocument, stationId: string, input: SavedCodeHeldInput): SavedCodeListing =>
  ({ code: heldShelfOf(document, stationId, input).map((record) => structuredClone(entryOf(record))) })

const keptRun = (run: SavedCodeRun): SavedCodeRun => {
  const ms = Math.max(0, Math.round(run.ms))
  return run.ok ? { ...run, ms } : { ...run, ms, error: run.error.split("\n", 1)[0]!.slice(0, SAVED_CODE_RUN_ERROR_MAX) }
}

const withRun = (runs: SavedCodeRuns | undefined, run: SavedCodeRun): SavedCodeRuns => ({
  count: (runs?.count ?? 0) + 1,
  recent: [...(runs?.recent ?? []), keptRun(run)].slice(-SAVED_CODE_RUNS_KEPT),
})

const isNoted = (standing: SavedCode | undefined, note: SavedCodeRunNote): standing is SavedCode =>
  standing?.revision === note.revision && standing.savedAt === note.savedAt && standing.sha256 === note.sha256

const missing = (name: string): never => speakably(`Your session has no saved code "${name}". code.list names what it keeps.`)

export const createSessionCode = (options: { writer: StateWriter; clock: Clock }): SessionCode => {
  const { writer, clock } = options

  const save: SessionCode["save"] = async (input, caller) => {
    const sessionId = ownSession(caller)
    const decoded = decodeTendToolInput("code.save", input) as SavedCodeSaveInput
    const { name, kind, source, args } = decoded
    checkSavedCodeLimits(decoded, speakably)
    let saved: SavedCodeEntry | undefined
    await writer.write((document: StateDocument) => {
      const { session, run } = heldBy(document, sessionId)
      const shelf = run.savedCode ?? {}
      const standing = ownRecord(shelf, name)
      if (standing !== undefined && standing.kind !== kind) {
        speakably(`"${name}" was saved as a ${standing.kind}, and a name keeps its kind. Remove it first or save under another name.`)
      }
      if (standing === undefined && Object.keys(shelf).length >= SAVED_CODE_MAX_PER_SESSION) {
        speakably(`A session keeps at most ${SAVED_CODE_MAX_PER_SESSION} saved code; remove one first.`)
      }
      const record: SavedCode = {
        name,
        kind,
        source,
        ...(args === undefined ? {} : { args }),
        sha256: createHash("sha256").update(source).digest("hex"),
        revision: (standing?.revision ?? 0) + 1,
        savedBy: { session: session.id, callsign: session.callsign },
        savedAt: new Date(clock.now()).toISOString(),
      }
      const next: SavedCodeShelf = { ...shelf, [name]: record }
      if (shelfBytes(next) > SAVED_CODE_MAX_BYTES_PER_SESSION) {
        speakably(`A session keeps at most ${SAVED_CODE_MAX_BYTES_PER_SESSION} bytes of saved code; remove some first.`)
      }
      saved = entryOf(record)
      return withTendy(document, sessionId, (held) => withConversationRun(held, withShelf(run, next)))
    })
    return saved!
  }

  const list: SessionCode["list"] = async (caller) => {
    const { run } = heldBy(writer.current(), ownSession(caller))
    const records = Object.values(run.savedCode ?? {}).sort((left, right) => left.name.localeCompare(right.name))
    return { code: records.map(entryOf) }
  }

  const get: SessionCode["get"] = async (input, caller) => {
    const sessionId = ownSession(caller)
    const { name } = decodeTendToolInput("code.get", input) as SavedCodeNameInput
    const { run } = heldBy(writer.current(), sessionId)
    return structuredClone(ownRecord(run.savedCode, name) ?? missing(name))
  }

  const remove: SessionCode["remove"] = async (input, caller) => {
    const sessionId = ownSession(caller)
    const { name } = decodeTendToolInput("code.remove", input) as SavedCodeNameInput
    await writer.write((document: StateDocument) => {
      const { run } = heldBy(document, sessionId)
      if (ownRecord(run.savedCode, name) === undefined) missing(name)
      const { [name]: _gone, ...kept } = run.savedCode ?? {}
      return withTendy(document, sessionId, (session) => withConversationRun(session, withShelf(run, kept)))
    })
  }

  const noteRun: SessionCode["noteRun"] = async (note, caller) => {
    const { name, run } = note
    const sessionId = ownSession(caller)
    await writer.write((document: StateDocument) => {
      const conversation = findLive(document, sessionId)?.run
      if (conversation?.kind !== "conversation") return document
      const standing = ownRecord(conversation.savedCode, name)
      if (!isNoted(standing, note)) return document
      const record: SavedCode = { ...standing, runs: withRun(standing.runs, run) }
      return withTendy(document, sessionId, (session) => withConversationRun(session, withShelf(conversation, { ...conversation.savedCode, [name]: record })))
    })
  }

  return { save, list, get, remove, noteRun }
}
