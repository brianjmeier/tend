import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { keptBoard, keptTurn, NODE_SESSION_DISK, sessionFilesIn, type SessionDisk } from "./session-files"
import { chmod, readdir, writeFile } from "node:fs/promises"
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
  identityRevision: 0,
  displayName: id,
  alive: true,
  machine: "local",
  terminal: "fake",
  terminalSessionId: null,
  token: `tok-${id}`,
  launch: { executable: "sh" },
  card: { station: null, agent: null }, asks: [], board: { template: { id: "blank", regions: [] }, proposals: [] },
  run: {
    kind: "conversation", keepAlive: false, rest: { kind: "none" as const },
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
        keptBoard("sess-a", "plan", board),
        keptTurn("sess-a", sentTurnKey("look"), turn("look")),
      ],
    }))

    expect(await writer.files.closedBoard("sess-a", "plan")).toEqual(board)
    expect(await writer.files.sentTurns("sess-a")).toEqual(new Map([[sentTurnKey("look"), turn("look")]]))
    expect(await writer.files.sentTurns("sess-unknown")).toEqual(new Map())
    await writer.close()
  })

  test("a closed board kept with an answer drafted under the old flow reads back without it, its comment drafts kept", async () => {
    const directory = await temporary.create("tend-session-files-")
    const writer = await open(directory)
    await writer.change((document) => ({ document: holding([conversation("sess-a", ["plan"])])(document), keeps: [keptBoard("sess-a", "plan", board)] }))
    const comment = { id: "bc-1", target: { shape: "notes", at: { x: 1, y: 1 } }, author: "user", body: "Look here", state: "draft", revision: 3, createdAt: "2026-10-28T16:00:00.000Z" }
    const answer = { ...comment, id: "ask-answer-ask-1", body: "Which database? → SQLite", answer: { ask: "ask:1", values: ["SQLite"] } }
    await writeFile(join(directory, (await filesIn(directory))[0]!), JSON.stringify({ ...board, comments: [answer, comment] }))
    expect(await writer.files.closedBoard("sess-a", "plan")).toEqual({ ...board, comments: [comment] } as BoardRecord)
    await writer.close()
  })

  test("a board the document stops naming and a session it drops leave nothing behind after the commit", async () => {
    const directory = await temporary.create("tend-session-files-")
    const writer = await open(directory)
    await writer.change((document) => ({
      document: holding([conversation("sess-a", ["plan", "notes"]), conversation("sess-b")])(document),
      keeps: [
        keptBoard("sess-a", "plan", board),
        keptBoard("sess-a", "notes", board),
        keptTurn("sess-a", sentTurnKey("look"), turn("look")),
        keptTurn("sess-b", sentTurnKey("hello"), turn("hello")),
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
      keeps: [keptBoard("sess-a", "plan", board)],
    }))
    const before = await filesIn(directory)

    await chmod(directory, 0o500)
    try {
      await expect(writer.change((document) => ({
        document: holding([])(document),
        keeps: [keptTurn("sess-a", sentTurnKey("look"), turn("look"))],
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
        keptBoard("sess-a", "plan", board),
        keptBoard("sess-a", "stray", board),
        keptTurn("sess-a", sentTurnKey("look"), turn("look")),
        keptTurn("sess-gone", sentTurnKey("lost"), turn("lost")),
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

  test("a session's sent turns are read from disk once, and a keep or a take-back reads them afresh", async () => {
    const directory = await temporary.create("tend-session-files-")
    const reads: string[] = []
    const disk: SessionDisk = {
      readdir: (path) => { reads.push(`dir ${relative(directory, path)}`); return NODE_SESSION_DISK.readdir(path) },
      readFile: (path) => { reads.push(`file ${relative(directory, path)}`); return NODE_SESSION_DISK.readFile(path) },
    }
    const files = sessionFilesIn(directory, { warn: () => {} }, disk)
    const look = keptTurn("sess-a", sentTurnKey("look"), turn("look"))
    await files.keep(look)

    expect(await files.sentTurns("sess-a")).toEqual(new Map([[sentTurnKey("look"), turn("look")]]))
    expect(await files.sentTurns("sess-a")).toEqual(new Map([[sentTurnKey("look"), turn("look")]]))
    expect(reads).toHaveLength(2)

    await files.keep(keptTurn("sess-a", sentTurnKey("again"), turn("again")))
    expect([...(await files.sentTurns("sess-a")).keys()].sort()).toEqual([sentTurnKey("again"), sentTurnKey("look")].sort())
    await files.takeBack(look)
    expect([...(await files.sentTurns("sess-a")).keys()]).toEqual([sentTurnKey("again")])
    expect(await files.sentTurns("sess-a")).toHaveProperty("size", 1)
    expect(reads.filter((read) => read.startsWith("dir"))).toHaveLength(3)
  })

  test("a session the document drops reads as having no sent turns", async () => {
    const directory = await temporary.create("tend-session-files-")
    const writer = await open(directory)
    await writer.change((document) => ({
      document: holding([conversation("sess-a")])(document),
      keeps: [keptTurn("sess-a", sentTurnKey("look"), turn("look"))],
    }))
    expect(await writer.files.sentTurns("sess-a")).toHaveProperty("size", 1)
    await writer.write(holding([]))
    expect(await writer.files.sentTurns("sess-a")).toEqual(new Map())
    await writer.close()
  })
})
