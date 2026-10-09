import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { chmod, readdir } from "node:fs/promises"
import { join, relative } from "node:path"

import { testClock } from "../../../../packages/protocol/src/test-clock"
import { sentTurnKey, type SentTurn } from "../../../../packages/protocol/src/conversation-pages"
import type { BoardRecord } from "../../../../packages/boards/src/board-geometry"
import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
import { temporaryDirectories } from "../test-support/temporary-directories"
import type { SessionRecord, StateDocument, StationRecord } from "./state-document"
import { openStateWriter, type StateWriter } from "./state-writer"

const temporary = temporaryDirectories()

let runtime: DaemonRuntime
beforeEach(() => { runtime = createDaemonRuntime() })
afterEach(async () => { await runtime.dispose() })

const conversation = (id: string, closed: readonly string[] = []): SessionRecord => ({
  id,
  callsign: `called-${id}`,
  displayName: id,
  alive: true,
  machine: "local",
  terminal: "fake",
  terminalSessionId: null,
  token: `tok-${id}`,
  launch: { executable: "sh" },
  card: { station: null, agent: null },
  run: {
    kind: "conversation",
    program: "pi",
    sessionFile: `/state/${id}.jsonl`,
    summary: { status: "idle", revision: 0, epoch: 1, pendingRequests: 0 },
    ...(closed.length === 0 ? {} : { archivedBoards: Object.fromEntries(closed.map((board) => [board, { closedAt: "2026-10-01T09:00:00.000Z" }])) }),
  },
})

const station = (sessions: readonly SessionRecord[]): StationRecord => ({
  id: "planner",
  title: "Planner",
  updatedRevision: 0,
  draw: null,
  view: null,
  pendingVersion: null,
  conditions: [],
  sessions: [...sessions],
})

const board: BoardRecord = { revision: 3, shapes: [] }

const turn = (words: string): SentTurn => ({ words, blocks: [], board: { kind: "file" }, files: [{ name: "notes.txt" }] })

const open = async (directory: string): Promise<StateWriter> =>
  openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })

const filesIn = async (directory: string): Promise<string[]> => {
  const entries = await readdir(directory, { recursive: true, withFileTypes: true })
  return entries
    .filter((entry) => entry.isFile() && /^(closed-boards|sent-turns)\//.test(relative(directory, entry.parentPath)))
    .map((entry) => relative(directory, join(entry.parentPath, entry.name)))
    .sort()
}

const holding = (sessions: readonly SessionRecord[]) => (document: StateDocument): StateDocument => ({ ...document, stations: [station(sessions)] })

describe("a session's files live while the state document names them", () => {
  test("a kept turn and a kept board land with the commit and read back", async () => {
    const directory = await temporary.create("tend-session-files-")
    const writer = await open(directory)
    await writer.change((document) => ({
      document: holding([conversation("sess-a", ["plan"])])(document),
      keeps: [
        { kind: "closed-board", sessionId: "sess-a", boardId: "plan", board },
        { kind: "sent-turn", sessionId: "sess-a", key: sentTurnKey("look"), turn: turn("look") },
      ],
    }))

    expect(await writer.files.closedBoard("sess-a", "plan")).toEqual(board)
    expect(await writer.files.sentTurns("sess-a")).toEqual(new Map([[sentTurnKey("look"), turn("look")]]))
    expect(await writer.files.sentTurns("sess-unknown")).toEqual(new Map())
    await writer.close()
  })

  test("a board the document stops naming and a session it drops leave nothing behind after the commit", async () => {
    const directory = await temporary.create("tend-session-files-")
    const writer = await open(directory)
    await writer.change((document) => ({
      document: holding([conversation("sess-a", ["plan", "notes"]), conversation("sess-b")])(document),
      keeps: [
        { kind: "closed-board", sessionId: "sess-a", boardId: "plan", board },
        { kind: "closed-board", sessionId: "sess-a", boardId: "notes", board },
        { kind: "sent-turn", sessionId: "sess-a", key: sentTurnKey("look"), turn: turn("look") },
        { kind: "sent-turn", sessionId: "sess-b", key: sentTurnKey("hello"), turn: turn("hello") },
      ],
    }))

    await writer.write(holding([conversation("sess-a", ["notes"]), conversation("sess-b")]))
    expect(await writer.files.closedBoard("sess-a", "plan")).toBeUndefined()
    expect(await writer.files.closedBoard("sess-a", "notes")).toEqual(board)

    await writer.write(holding([conversation("sess-b")]))
    expect(await filesIn(directory)).toEqual([`sent-turns/sess-b/${encodeURIComponent(sentTurnKey("hello")).replaceAll(".", "%2E")}.json`])
    await writer.close()
  })

  test("a commit that fails takes its kept files back and forgets nothing", async () => {
    const directory = await temporary.create("tend-session-files-")
    const writer = await open(directory)
    await writer.change((document) => ({
      document: holding([conversation("sess-a", ["plan"])])(document),
      keeps: [{ kind: "closed-board", sessionId: "sess-a", boardId: "plan", board }],
    }))
    const before = await filesIn(directory)

    await chmod(directory, 0o500)
    try {
      await expect(writer.change((document) => ({
        document: holding([])(document),
        keeps: [{ kind: "sent-turn", sessionId: "sess-a", key: sentTurnKey("look"), turn: turn("look") }],
      }))).rejects.toThrow()
    } finally {
      await chmod(directory, 0o700)
    }

    expect(await filesIn(directory)).toEqual(before)
    await writer.close()
  })

  test("a start sweeps the files of sessions and boards the document no longer names", async () => {
    const directory = await temporary.create("tend-session-files-")
    const writer = await open(directory)
    await writer.change((document) => ({
      document: holding([conversation("sess-a", ["plan"]), conversation("sess-b")])(document),
      keeps: [
        { kind: "closed-board", sessionId: "sess-a", boardId: "plan", board },
        { kind: "closed-board", sessionId: "sess-a", boardId: "stray", board },
        { kind: "sent-turn", sessionId: "sess-a", key: sentTurnKey("look"), turn: turn("look") },
        { kind: "sent-turn", sessionId: "sess-gone", key: sentTurnKey("lost"), turn: turn("lost") },
      ],
    }))
    await writer.close()

    const reopened = await open(directory)
    expect(await filesIn(directory)).toEqual([
      "closed-boards/sess-a/plan.json",
      `sent-turns/sess-a/${encodeURIComponent(sentTurnKey("look")).replaceAll(".", "%2E")}.json`,
    ])
    await reopened.close()
  })
})
