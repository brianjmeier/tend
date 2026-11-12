import type { Dirent } from "node:fs"
import { mkdir, readdir, readFile, rm } from "node:fs/promises"
import { join } from "node:path"

import { decodeBoard, type BoardRecord } from "../../../../packages/boards/src/board-geometry"
import type { KeptTurn } from "../../../../packages/protocol/src/conversation-pages"
import { decodeSentTurn, decodeTurnSpeaker } from "../../../../packages/protocol/src/conversation-wire"
import { messageOf } from "../../../../packages/protocol/src/errors"
import type { DaemonLog } from "../runtime/daemon-log"
import { countLoad } from "../runtime/main-thread-watch"
import { syncOwnerDirectory, writeOwnerFile } from "./owner-file"
import type { SessionRecord, StateDocument } from "./state-document"
import { withoutAnswerDrafts } from "./state-document-version"
import { everyTendy } from "./tendies"

export const CLOSED_BOARDS_DIRECTORY = "closed-boards"
const SENT_TURNS_DIRECTORY = "sent-turns"

export type SessionFileReads = {
  closedBoard(sessionId: string, boardId: string): Promise<BoardRecord | undefined>
  sentTurns(sessionId: string): Promise<ReadonlyMap<string, KeptTurn>>
}

export type SessionFiles = SessionFileReads & {
  keep(keep: SessionFileKeep): Promise<void>
  takeBack(keep: SessionFileKeep): Promise<void>
  settle(before: StateDocument, after: StateDocument): Promise<void>
  sweep(document: StateDocument): Promise<void>
}

export type SessionDisk = {
  readdir(path: string): Promise<Dirent[]>
  readFile(path: string): Promise<string>
}

export const NODE_SESSION_DISK: SessionDisk = {
  readdir: (path) => readdir(path, { withFileTypes: true }),
  readFile: (path) => readFile(path, "utf8"),
}

type Names = { readonly kind: "all" } | { readonly kind: "only"; readonly keys: ReadonlySet<string> }

type Shelf = {
  readonly directory: string
  readonly names: (session: SessionRecord) => Names
}

const ALL: Names = { kind: "all" }

const CLOSED_BOARDS: Shelf = {
  directory: CLOSED_BOARDS_DIRECTORY,
  names: (session) => ({
    kind: "only",
    keys: new Set(session.run?.kind === "conversation" ? Object.keys(session.run.archivedBoards ?? {}) : []),
  }),
}

const SENT_TURNS: Shelf = { directory: SENT_TURNS_DIRECTORY, names: () => ALL }

const SHELVES = [CLOSED_BOARDS, SENT_TURNS] as const

export type SessionFileKeep = {
  readonly shelf: Shelf
  readonly sessionId: string
  readonly key: string
  readonly body: unknown
}

export const keptBoard = (sessionId: string, boardId: string, board: BoardRecord): SessionFileKeep =>
  ({ shelf: CLOSED_BOARDS, sessionId, key: boardId, body: board })

export const keptTurn = (sessionId: string, key: string, turn: KeptTurn): SessionFileKeep =>
  ({ shelf: SENT_TURNS, sessionId, key, body: turn })

const segmentOf = (id: string): string => encodeURIComponent(id).replaceAll(".", "%2E")

const fileNameOf = (key: string): string => `${segmentOf(key)}.json`

const keyOfFile = (name: string): string => decodeURIComponent(name.slice(0, -".json".length))

const isMissing = (error: unknown): boolean =>
  typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT"

const sessionsOf = (document: StateDocument): ReadonlyMap<string, SessionRecord> =>
  new Map(everyTendy(document).map((session) => [session.id, session]))

const refuse = (detail: string): never => {
  throw new Error(`${detail}.`)
}

const dropped = (before: Names, after: Names): readonly string[] => {
  if (before.kind === "all" || after.kind === "all") return []
  return [...before.keys].filter((key) => !after.keys.has(key))
}

const decodeKeptTurn = (value: unknown, where: string): KeptTurn => {
  if (typeof value !== "object" || value === null || !Object.hasOwn(value, "by")) return decodeSentTurn(value, where, refuse)
  if (Object.keys(value).length !== 1) refuse(`${where} has keys beyond "by"`)
  return { by: decodeTurnSpeaker((value as { readonly by: unknown }).by, `${where}.by`, refuse) }
}

const rootIn = (stateDirectory: string, shelf: Shelf): string => join(stateDirectory, shelf.directory)
const sessionDirectoryIn = (stateDirectory: string, shelf: Shelf, sessionId: string): string =>
  join(rootIn(stateDirectory, shelf), segmentOf(sessionId))
const pathIn = (stateDirectory: string, shelf: Shelf, sessionId: string, key: string): string =>
  join(sessionDirectoryIn(stateDirectory, shelf, sessionId), fileNameOf(key))

export const keepSessionFile = async (stateDirectory: string, { shelf, sessionId, key, body }: SessionFileKeep): Promise<void> => {
  const root = rootIn(stateDirectory, shelf)
  const made = await mkdir(sessionDirectoryIn(stateDirectory, shelf, sessionId), { recursive: true, mode: 0o700 })
  if (made !== undefined) await syncOwnerDirectory(root)
  if (made === root) await syncOwnerDirectory(stateDirectory)
  await writeOwnerFile(pathIn(stateDirectory, shelf, sessionId, key), JSON.stringify(body), 0o600)
}

export const sessionFilesIn = (stateDirectory: string, log: Pick<DaemonLog, "warn">, disk: SessionDisk): SessionFiles => {
  const reportedCorrupt = new Set<string>()
  const reportCorrupt = (path: string, sessionId: string, key: string, error: unknown): void => {
    if (reportedCorrupt.has(path)) return
    reportedCorrupt.add(path)
    log.warn(`The sent turn "${key}" of session "${sessionId}" at ${path} could not be decoded; its message reads from its text: ${messageOf(error)}`)
  }
  const rootOf = (shelf: Shelf): string => rootIn(stateDirectory, shelf)
  const sessionDirectory = (shelf: Shelf, sessionId: string): string => sessionDirectoryIn(stateDirectory, shelf, sessionId)
  const pathOf = (shelf: Shelf, sessionId: string, key: string): string => pathIn(stateDirectory, shelf, sessionId, key)
  const removed = (path: string): Promise<void> => rm(path, { recursive: true, force: true })

  const entriesIn = async (directory: string) => {
    try {
      return await disk.readdir(directory)
    } catch (error) {
      if (isMissing(error)) return []
      throw error
    }
  }

  const textAt = async (path: string): Promise<string | undefined> => {
    try {
      return await disk.readFile(path)
    } catch (error) {
      if (isMissing(error)) return undefined
      throw error
    }
  }

  const readTurns = new Map<string, Promise<ReadonlyMap<string, KeptTurn>>>()
  const changingTurns = async (shelf: Shelf, sessionId: string, change: () => Promise<void>): Promise<void> => {
    if (shelf !== SENT_TURNS) return change()
    readTurns.delete(sessionId)
    try {
      await change()
    } finally {
      readTurns.delete(sessionId)
    }
  }

  const keep: SessionFiles["keep"] = (kept) => changingTurns(kept.shelf, kept.sessionId, () => keepSessionFile(stateDirectory, kept))

  const takeBack: SessionFiles["takeBack"] = ({ shelf, sessionId, key }) =>
    changingTurns(shelf, sessionId, () => removed(pathOf(shelf, sessionId, key)))

  const closedBoard: SessionFiles["closedBoard"] = async (sessionId, boardId) => {
    const path = pathOf(CLOSED_BOARDS, sessionId, boardId)
    const text = await textAt(path)
    return text === undefined ? undefined : decodeBoard(withoutAnswerDrafts(JSON.parse(text)), `The closed board at ${path}`, refuse)
  }

  const readSentTurns = async (sessionId: string): Promise<ReadonlyMap<string, KeptTurn>> => {
    countLoad("sent-turn reads")
    const directory = sessionDirectory(SENT_TURNS, sessionId)
    const files = (await entriesIn(directory)).filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
    const read = await Promise.all(files.map(async (file): Promise<readonly [string, KeptTurn][]> => {
      const path = join(directory, file.name)
      const text = await textAt(path)
      if (text === undefined) return []
      const key = keyOfFile(file.name)
      try {
        return [[key, decodeKeptTurn(JSON.parse(text), `The sent turn at ${file.name}`)]]
      } catch (error) {
        reportCorrupt(path, sessionId, key, error)
        return []
      }
    }))
    return new Map(read.flat())
  }

  const sentTurns: SessionFiles["sentTurns"] = (sessionId) => {
    const standing = readTurns.get(sessionId)
    if (standing !== undefined) return standing
    const reading = readSentTurns(sessionId)
    readTurns.set(sessionId, reading)
    reading.catch(() => {
      if (readTurns.get(sessionId) === reading) readTurns.delete(sessionId)
    })
    return reading
  }

  const settle: SessionFiles["settle"] = async (before, after) => {
    const standing = sessionsOf(after)
    const changed = [...sessionsOf(before)].filter(([sessionId, was]) => standing.get(sessionId) !== was)
    await Promise.all(changed.flatMap(([sessionId, was]) => SHELVES.flatMap((shelf) => {
      const now = standing.get(sessionId)
      if (now === undefined) return [changingTurns(shelf, sessionId, () => removed(sessionDirectory(shelf, sessionId)))]
      return dropped(shelf.names(was), shelf.names(now)).map((key) => removed(pathOf(shelf, sessionId, key)))
    })))
  }

  const sweepShelf = async (shelf: Shelf, sessions: ReadonlyMap<string, SessionRecord>): Promise<void> => {
    const bySegment = new Map([...sessions.values()].map((session) => [segmentOf(session.id), session]))
    await Promise.all((await entriesIn(rootOf(shelf))).map(async (entry) => {
      const directory = join(rootOf(shelf), entry.name)
      const session = bySegment.get(entry.name)
      if (session === undefined || !entry.isDirectory()) return removed(directory)
      const names = shelf.names(session)
      if (names.kind === "all") return
      if (names.keys.size === 0) return removed(directory)
      const named = new Set([...names.keys].map(fileNameOf))
      const stray = (await entriesIn(directory)).filter((file) => !named.has(file.name))
      await Promise.all(stray.map((file) => removed(join(directory, file.name))))
    }))
  }

  const sweep: SessionFiles["sweep"] = async (document) => {
    const sessions = sessionsOf(document)
    await Promise.all(SHELVES.map((shelf) => sweepShelf(shelf, sessions)))
  }

  return { keep, takeBack, closedBoard, sentTurns, settle, sweep }
}
