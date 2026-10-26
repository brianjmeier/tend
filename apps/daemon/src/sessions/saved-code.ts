import { createHash } from "node:crypto"

import type { Clock } from "../../../../packages/protocol/src/clock"
import { speakably } from "../../../../packages/protocol/src/errors"
import { decodeTendToolInput } from "../../../../packages/tend/src/catalogue"
import {
  SAVED_CODE_ARGS_MAX_BYTES,
  SAVED_CODE_MAX_BYTES_PER_SESSION,
  SAVED_CODE_MAX_PER_SESSION,
  SAVED_CODE_SOURCE_MAX_BYTES,
  savedCodeBytes,
  utf8Bytes,
  type SavedCode,
  type SavedCodeEntry,
  type SavedCodeListing,
  type SavedCodeNameInput,
  type SavedCodeSaveInput,
  type SavedCodeShelf,
} from "../../../../packages/tend/src/saved-code"
import {
  withConversationRun,
  type ConversationRunRecord,
  type SessionRecord,
  type StateDocument,
} from "../state/state-document"
import type { StateWriter } from "../state/state-writer"
import type { Caller } from "../transport/caller"
import { findLive } from "./session-boards"

export type SessionCode = {
  save(input: unknown, caller: Caller): Promise<SavedCodeEntry>
  list(caller: Caller): Promise<SavedCodeListing>
  get(input: unknown, caller: Caller): Promise<SavedCode>
  remove(input: unknown, caller: Caller): Promise<void>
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

const withRun = (document: StateDocument, sessionId: string, run: ConversationRunRecord): StateDocument => ({
  ...document,
  stations: document.stations.map((station) => ({
    ...station,
    sessions: station.sessions.map((session) => (session.id === sessionId ? withConversationRun(session, run) : session)),
  })),
})

const withShelf = (run: ConversationRunRecord, shelf: SavedCodeShelf): ConversationRunRecord => {
  const { savedCode: _old, ...rest } = run
  return Object.keys(shelf).length === 0 ? rest : { ...rest, savedCode: shelf }
}

export const withoutSavedCode = (session: SessionRecord): SessionRecord =>
  session.run?.kind === "conversation" && session.run.savedCode !== undefined
    ? withConversationRun(session, withShelf(session.run, {}))
    : session

const missing = (name: string): never => speakably(`Your session has no saved code "${name}". code.list names what it keeps.`)

export const createSessionCode = (options: { writer: StateWriter; clock: Clock }): SessionCode => {
  const { writer, clock } = options

  const save: SessionCode["save"] = async (input, caller) => {
    const sessionId = ownSession(caller)
    const decoded = decodeTendToolInput("code.save", input) as SavedCodeSaveInput
    const { name, kind, source, args } = decoded
    const sourceBytes = utf8Bytes(source)
    if (sourceBytes > SAVED_CODE_SOURCE_MAX_BYTES) {
      speakably(`A saved source is at most ${SAVED_CODE_SOURCE_MAX_BYTES} bytes; "${name}" is ${sourceBytes}.`)
    }
    if (args !== undefined && utf8Bytes(JSON.stringify(args)) > SAVED_CODE_ARGS_MAX_BYTES) {
      speakably(`A saved code's args are at most ${SAVED_CODE_ARGS_MAX_BYTES} bytes of JSON.`)
    }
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
      return withRun(document, sessionId, withShelf(run, next))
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
      return withRun(document, sessionId, withShelf(run, kept))
    })
  }

  return { save, list, get, remove }
}
