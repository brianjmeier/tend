import { mkdir, readdir, readFile, rm } from "node:fs/promises"
import { join } from "node:path"

import { decodeBoard, type BoardRecord } from "../../../../packages/boards/src/board-geometry"
import { syncOwnerDirectory, writeOwnerFile } from "./owner-file"
import type { SessionRecord, StateDocument } from "./state-document"

export const CLOSED_BOARDS_DIRECTORY = "closed-boards"

export type ClosedBoardEffect =
  | { readonly kind: "keep"; readonly sessionId: string; readonly boardId: string; readonly board: BoardRecord }
  | { readonly kind: "forget"; readonly sessionId: string; readonly boardId: string }

export type ClosedBoardFiles = {
  write(sessionId: string, boardId: string, board: BoardRecord): Promise<void>
  read(sessionId: string, boardId: string): Promise<BoardRecord | undefined>
  remove(sessionId: string, boardId: string): Promise<void>
  removeSession(sessionId: string): Promise<void>
  sweep(document: StateDocument): Promise<void>
}

const segmentOf = (id: string): string => encodeURIComponent(id).replaceAll(".", "%2E")

const fileNameOf = (boardId: string): string => `${segmentOf(boardId)}.json`

const isMissing = (error: unknown): boolean =>
  typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT"

const sessionsOf = (document: StateDocument): SessionRecord[] => [
  ...document.stations.flatMap((station) => station.sessions),
  ...document.archived.map((entry) => entry.session),
]

const namedFiles = (document: StateDocument): Map<string, Set<string>> => {
  const named = new Map<string, Set<string>>()
  for (const session of sessionsOf(document)) {
    const history = session.run?.kind === "conversation" ? session.run.archivedBoards : undefined
    if (history !== undefined) named.set(segmentOf(session.id), new Set(Object.keys(history).map(fileNameOf)))
  }
  return named
}

export const closedBoardFilesIn = (stateDirectory: string): ClosedBoardFiles => {
  const root = join(stateDirectory, CLOSED_BOARDS_DIRECTORY)
  const sessionDirectory = (sessionId: string): string => join(root, segmentOf(sessionId))
  const pathOf = (sessionId: string, boardId: string): string =>
    join(sessionDirectory(sessionId), fileNameOf(boardId))

  const write: ClosedBoardFiles["write"] = async (sessionId, boardId, board) => {
    const directory = sessionDirectory(sessionId)
    const made = await mkdir(directory, { recursive: true, mode: 0o700 })
    if (made !== undefined) await syncOwnerDirectory(root)
    if (made === root) await syncOwnerDirectory(stateDirectory)
    await writeOwnerFile(pathOf(sessionId, boardId), JSON.stringify(board), 0o600)
  }

  const read: ClosedBoardFiles["read"] = async (sessionId, boardId) => {
    const path = pathOf(sessionId, boardId)
    let text: string
    try {
      text = await readFile(path, "utf8")
    } catch (error) {
      if (isMissing(error)) return undefined
      throw error
    }
    return decodeBoard(JSON.parse(text), `The closed board at ${path}`, (detail) => {
      throw new Error(`${detail}.`)
    })
  }

  const remove: ClosedBoardFiles["remove"] = (sessionId, boardId) =>
    rm(pathOf(sessionId, boardId), { force: true })

  const removeSession: ClosedBoardFiles["removeSession"] = (sessionId) =>
    rm(sessionDirectory(sessionId), { recursive: true, force: true })

  const entriesIn = async (directory: string) => {
    try {
      return await readdir(directory, { withFileTypes: true })
    } catch (error) {
      if (isMissing(error)) return []
      throw error
    }
  }

  const sweep: ClosedBoardFiles["sweep"] = async (document) => {
    const named = namedFiles(document)
    const removed = (path: string): Promise<void> => rm(path, { recursive: true, force: true })
    await Promise.all((await entriesIn(root)).map(async (session) => {
      const kept = named.get(session.name)
      const directory = join(root, session.name)
      if (kept === undefined || !session.isDirectory()) return removed(directory)
      const stray = (await entriesIn(directory)).filter((file) => !kept.has(file.name))
      await Promise.all(stray.map((file) => removed(join(directory, file.name))))
    }))
  }

  return { write, read, remove, removeSession, sweep }
}
