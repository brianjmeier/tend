import { afterAll, afterEach, beforeEach, describe, expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { testClock, type TestClock } from "../../../../packages/protocol/src/test-clock"
import {
  SAVED_CODE_ARGS_MAX_BYTES,
  SAVED_CODE_MAX_BYTES_PER_SESSION,
  SAVED_CODE_NAME_MAX,
  SAVED_CODE_MAX_PER_SESSION,
  SAVED_CODE_SOURCE_MAX_BYTES,
} from "../../../../packages/tend/src/saved-code"
import { createDaemonRuntime } from "../runtime/daemon-runtime"
import type { SessionRecord, StateDocument } from "../state/state-document"
import { openStateWriter, type StateWriter } from "../state/state-writer"
import { createSessionCode, heldCodeOf, type SessionCode } from "./saved-code"

const directories: string[] = []
let runtime: ReturnType<typeof createDaemonRuntime>
beforeEach(() => { runtime = createDaemonRuntime() })
afterEach(() => runtime.dispose())
afterAll(async () => {
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })))
})

const conversation = (id: string): SessionRecord => ({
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
  card: { station: null, agent: null },
  asks: [],
  run: {
    kind: "conversation",
    keepAlive: false,
    rest: { kind: "none" },
    program: "pi",
    sessionFile: `/state/${id}.jsonl`,
    summary: { status: "idle", revision: 0, epoch: 1, pendingRequests: 0 },
  },
})

const world = async (): Promise<{ writer: StateWriter; code: SessionCode; clock: TestClock; directory: string }> => {
  const directory = await mkdtemp(join(tmpdir(), "tend-saved-code-"))
  directories.push(directory)
  const clock = testClock({ startsAt: Date.parse("2026-10-25T09:00:00.000Z") })
  const writer = await openStateWriter({ now: clock.now, scope: runtime.scope("writer"), stateDirectory: directory })
  await writer.write((document: StateDocument) => ({
    ...document,
    stations: [{
      id: "workers",
      title: "Workers",
      updatedRevision: 0,
      draw: null,
      view: null,
      conditions: [],
      sessions: [conversation("sess-a"), conversation("sess-b")],
    }],
  }))
  return { writer, code: createSessionCode({ writer, clock }), clock, directory }
}

const a = { kind: "agent", sessionId: "sess-a" } as const
const b = { kind: "agent", sessionId: "sess-b" } as const
const sha = (text: string) => createHash("sha256").update(text).digest("hex")
const render = "(data) => `<p>${data.title}</p>`"

describe("saved code", () => {
  test("a session saves code, lists it without the source and gets it whole", async () => {
    const { code, writer } = await world()
    const entry = await code.save({ name: "pr-card", kind: "render", source: render, args: { title: "string" } }, a)
    expect(entry).toEqual({
      name: "pr-card",
      kind: "render",
      sha256: sha(render),
      revision: 1,
      savedBy: { session: "sess-a", callsign: "called-sess-a" },
      savedAt: "2026-10-25T09:00:00.000Z",
    })
    expect(await code.list(a)).toEqual({ code: [entry] })
    expect(await code.get({ name: "pr-card" }, a)).toEqual({ ...entry, source: render, args: { title: "string" } })
    await writer.close()
  })

  test("saving a name again bumps its revision and stamps the new time", async () => {
    const { code, clock, writer } = await world()
    await code.save({ name: "gather", kind: "program", source: "return 1" }, a)
    await clock.advance(60_000)
    const again = await code.save({ name: "gather", kind: "program", source: "return 2" }, a)
    expect(again).toMatchObject({ revision: 2, sha256: sha("return 2"), savedAt: "2026-10-25T09:01:00.000Z" })
    expect((await code.get({ name: "gather" }, a)).source).toBe("return 2")
    expect((await code.list(a)).code).toHaveLength(1)
    await writer.close()
  })

  test("a name keeps the kind it was first saved with", async () => {
    const { code, writer } = await world()
    await code.save({ name: "gather", kind: "program", source: "return 1" }, a)
    await expect(code.save({ name: "gather", kind: "check", source: "return true" }, a)).rejects.toThrow(/program/)
    await writer.close()
  })

  test("remove forgets a name; a name that is not saved is refused", async () => {
    const { code, writer } = await world()
    await code.save({ name: "gather", kind: "program", source: "return 1" }, a)
    await code.remove({ name: "gather" }, a)
    expect(await code.list(a)).toEqual({ code: [] })
    await expect(code.get({ name: "gather" }, a)).rejects.toThrow(/gather/)
    await expect(code.remove({ name: "gather" }, a)).rejects.toThrow(/gather/)
    await writer.close()
  })

  test("another session neither sees nor reaches a session's code, and only a session's own call does", async () => {
    const { code, writer } = await world()
    await code.save({ name: "gather", kind: "program", source: "return 1" }, a)
    expect(await code.list(b)).toEqual({ code: [] })
    await expect(code.get({ name: "gather" }, b)).rejects.toThrow(/gather/)
    await expect(code.remove({ name: "gather" }, b)).rejects.toThrow(/gather/)
    await expect(code.list({ kind: "user" })).rejects.toThrow(/session/)
    await expect(code.save({ name: "x", kind: "program", source: "1" }, { kind: "station", stationId: "workers" })).rejects.toThrow(/session/)
    expect(await code.list(a)).toMatchObject({ code: [{ name: "gather" }] })
    await writer.close()
  })

  test("names, sources, counts and a session's bytes are bounded", async () => {
    const { code, writer } = await world()
    await expect(code.save({ name: "Bad Name", kind: "program", source: "1" }, a)).rejects.toThrow()
    await expect(code.save({ name: "x".repeat(SAVED_CODE_NAME_MAX + 1), kind: "program", source: "1" }, a)).rejects.toThrow()
    await expect(code.save({ name: "big", kind: "program", source: "x".repeat(SAVED_CODE_SOURCE_MAX_BYTES + 1) }, a)).rejects.toThrow(/source/)
    const quarter = "x".repeat(SAVED_CODE_SOURCE_MAX_BYTES)
    const fills = SAVED_CODE_MAX_BYTES_PER_SESSION / SAVED_CODE_SOURCE_MAX_BYTES
    for (let index = 0; index < fills; index += 1) await code.save({ name: `part-${index}`, kind: "program", source: quarter }, a)
    await expect(code.save({ name: "one-more", kind: "program", source: "x" }, a)).rejects.toThrow(/session/)
    await code.save({ name: "part-0", kind: "program", source: "smaller" }, a)
    await code.save({ name: "one-more", kind: "program", source: "x" }, a)
    await code.save({ name: "x".repeat(SAVED_CODE_NAME_MAX), kind: "program", source: "1" }, a)
    expect(await code.list(b)).toEqual({ code: [] })
    for (let index = 0; index < SAVED_CODE_MAX_PER_SESSION; index += 1) {
      await code.save({ name: `n-${index}`, kind: "check", source: "true" }, b)
    }
    await expect(code.save({ name: "n-last", kind: "check", source: "true" }, b)).rejects.toThrow(/64/)
    await writer.close()
  })

  test("a saved code's args are bounded as JSON bytes", async () => {
    const { code, writer } = await world()
    const argsOf = (bytes: number) => ({ note: "x".repeat(bytes - JSON.stringify({ note: "" }).length) })
    expect(JSON.stringify(argsOf(SAVED_CODE_ARGS_MAX_BYTES)).length).toBe(SAVED_CODE_ARGS_MAX_BYTES)
    await expect(code.save({ name: "wide", kind: "program", source: "1", args: argsOf(SAVED_CODE_ARGS_MAX_BYTES + 1) }, a)).rejects.toThrow(/args/)
    await code.save({ name: "wide", kind: "program", source: "1", args: argsOf(SAVED_CODE_ARGS_MAX_BYTES) }, a)
    expect(await code.get({ name: "wide" }, a)).toMatchObject({ args: argsOf(SAVED_CODE_ARGS_MAX_BYTES) })
    await writer.close()
  })

  test("saved code is kept across a daemon restart", async () => {
    const { code, writer, directory, clock } = await world()
    await code.save({ name: "gather", kind: "program", source: "return 1", args: { pr: "number" } }, a)
    await writer.close()
    const reopened = await openStateWriter({ now: clock.now, scope: runtime.scope("writer"), stateDirectory: directory })
    const again = createSessionCode({ writer: reopened, clock })
    expect(await again.get({ name: "gather" }, a)).toMatchObject({ source: "return 1", args: { pr: "number" }, revision: 1 })
    await reopened.close()
  })

  test("a session that left the board has no saved code to reach", async () => {
    const { code, writer } = await world()
    await code.save({ name: "gather", kind: "program", source: "return 1" }, a)
    await writer.write((document: StateDocument) => ({
      ...document,
      stations: document.stations.map((station) => ({ ...station, sessions: station.sessions.filter((session) => session.id !== "sess-a") })),
    }))
    await expect(code.list(a)).rejects.toThrow(/sess-a/)
    await writer.close()
  })

  test("the station that holds a session reads its saved code, sources included, in name order; it keeps none", async () => {
    const { code, writer } = await world()
    await code.save({ name: "pr-card", kind: "render", source: render, args: { title: "string" } }, a)
    await code.save({ name: "gather", kind: "program", source: "return 1" }, a)
    expect(heldCodeOf(writer.current(), "workers", { session: "sess-a" })).toEqual({
      code: [
        { name: "gather", kind: "program", source: "return 1", sha256: sha("return 1"), revision: 1, savedBy: { session: "sess-a", callsign: "called-sess-a" }, savedAt: "2026-10-25T09:00:00.000Z" },
        { name: "pr-card", kind: "render", source: render, args: { title: "string" }, sha256: sha(render), revision: 1, savedBy: { session: "sess-a", callsign: "called-sess-a" }, savedAt: "2026-10-25T09:00:00.000Z" },
      ],
    })
    expect(heldCodeOf(writer.current(), "workers", { session: "sess-b" })).toEqual({ code: [] })
    await writer.close()
  })

  test("a station reads no saved code of a session it does not hold", async () => {
    const { code, writer } = await world()
    await code.save({ name: "gather", kind: "program", source: "return 1" }, a)
    expect(() => heldCodeOf(writer.current(), "prs", { session: "sess-a" })).toThrow(/does not hold "sess-a"/)
    expect(() => heldCodeOf(writer.current(), "workers", { session: "sess-gone" })).toThrow(/does not hold "sess-gone"/)
    await writer.close()
  })
})
