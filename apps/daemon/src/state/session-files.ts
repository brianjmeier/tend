import { mkdir, readdir, readFile, rm } from "node:fs/promises"
import { join } from "node:path"

import { decodeBoard, type BoardRecord } from "../../../../packages/boards/src/board-geometry"
import type { SentTurn } from "../../../../packages/protocol/src/conversation-pages"
import { decodeSentTurn } from "../../../../packages/protocol/src/conversation-wire"
import { syncOwnerDirectory, writeOwnerFile } from "./owner-file"
import type { SessionRecord, StateDocument } from "./state-document"

export const CLOSED_BOARDS_DIRECTORY = "closed-boards"
export const SENT_TURNS_DIRECTORY = "sent-turns"

export type SessionFileKeep =
  | { readonly kind: "closed-board"; readonly sessionId: string; readonly boardId: string; readonly board: BoardRecord }
  | { readonly kind: "sent-turn"; readonly sessionId: string; readonly key: string; readonly turn: SentTurn }

export type SessionFileReads = {
  closedBoard(sessionId: string, boardId: string): Promise<BoardRecord | undefined>
  sentTurns(sessionId: string): Promise<ReadonlyMap<string, SentTurn>>
}

export type SessionFiles = SessionFileReads & {
  keep(keep: SessionFileKeep): Promise<void>
  takeBack(keep: SessionFileKeep): Promise<void>
  settle(before: StateDocument, after: StateDocument): Promise<void>
  sweep(document: StateDocument): Promise<void>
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

const segmentOf = (id: string): string => encodeURIComponent(id).replaceAll(".", "%2E")

const fileNameOf = (key: string): string => `${segmentOf(key)}.json`

const keyOfFile = (name: string): string => decodeURIComponent(name.slice(0, -".json".length))

const isMissing = (error: unknown): boolean =>
  typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT"

const sessionsOf = (document: StateDocument): ReadonlyMap<string, SessionRecord> => new Map([
  ...document.stations.flatMap((station) => station.sessions),
  ...document.archived.map((entry) => entry.session),
].map((session) => [session.id, session]))

const shelfOf = (keep: SessionFileKeep): Shelf => (keep.kind === "closed-board" ? CLOSED_BOARDS : SENT_TURNS)

const keyOf = (keep: SessionFileKeep): string => (keep.kind === "closed-board" ? keep.boardId : keep.key)

const bodyOf = (keep: SessionFileKeep): unknown => (keep.kind === "closed-board" ? keep.board : keep.turn)

const refuse = (detail: string): never => {
  throw new Error(`${detail}.`)
}

const dropped = (before: Names, after: Names): readonly string[] => {
  if (before.kind === "all" || after.kind === "all") return []
  return [...before.keys].filter((key) => !after.keys.has(key))
}

export const sessionFilesIn = (stateDirectory: string): SessionFiles => {
  const rootOf = (shelf: Shelf): string => join(stateDirectory, shelf.directory)
  const sessionDirectory = (shelf: Shelf, sessionId: string): string => join(rootOf(shelf), segmentOf(sessionId))
  const pathOf = (shelf: Shelf, sessionId: string, key: string): string => join(sessionDirectory(shelf, sessionId), fileNameOf(key))
  const removed = (path: string): Promise<void> => rm(path, { recursive: true, force: true })

  const entriesIn = async (directory: string) => {
    try {
      return await readdir(directory, { withFileTypes: true })
    } catch (error) {
      if (isMissing(error)) return []
      throw error
    }
  }

  const textAt = async (path: string): Promise<string | undefined> => {
    try {
      return await readFile(path, "utf8")
    } catch (error) {
      if (isMissing(error)) return undefined
      throw error
    }
  }

  const keep: SessionFiles["keep"] = async (kept) => {
    const shelf = shelfOf(kept)
    const root = rootOf(shelf)
    const made = await mkdir(sessionDirectory(shelf, kept.sessionId), { recursive: true, mode: 0o700 })
    if (made !== undefined) await syncOwnerDirectory(root)
    if (made === root) await syncOwnerDirectory(stateDirectory)
    await writeOwnerFile(pathOf(shelf, kept.sessionId, keyOf(kept)), JSON.stringify(bodyOf(kept)), 0o600)
  }

  const takeBack: SessionFiles["takeBack"] = (kept) => removed(pathOf(shelfOf(kept), kept.sessionId, keyOf(kept)))

  const closedBoard: SessionFiles["closedBoard"] = async (sessionId, boardId) => {
    const path = pathOf(CLOSED_BOARDS, sessionId, boardId)
    const text = await textAt(path)
    return text === undefined ? undefined : decodeBoard(JSON.parse(text), `The closed board at ${path}`, refuse)
  }

  const sentTurns: SessionFiles["sentTurns"] = async (sessionId) => {
    const directory = sessionDirectory(SENT_TURNS, sessionId)
    const files = (await entriesIn(directory)).filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
    const read = await Promise.all(files.map(async (file): Promise<readonly [string, SentTurn][]> => {
      const text = await textAt(join(directory, file.name))
      if (text === undefined) return []
      try {
        return [[keyOfFile(file.name), decodeSentTurn(JSON.parse(text), `The sent turn at ${file.name}`, refuse)]]
      } catch {
        return []
      }
    }))
    return new Map(read.flat())
  }

  const settle: SessionFiles["settle"] = async (before, after) => {
    const standing = sessionsOf(after)
    const changed = [...sessionsOf(before)].filter(([sessionId, was]) => standing.get(sessionId) !== was)
    await Promise.all(changed.flatMap(([sessionId, was]) => SHELVES.flatMap((shelf) => {
      const now = standing.get(sessionId)
      if (now === undefined) return [removed(sessionDirectory(shelf, sessionId))]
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
