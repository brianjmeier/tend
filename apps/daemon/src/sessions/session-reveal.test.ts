import { afterEach, beforeEach, expect, test } from "bun:test"
import { mkdir, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"

import { testClock } from "../../../../packages/protocol/src/test-clock"
import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
import type { SessionRecord } from "../state/state-document"
import { openStateWriter } from "../state/state-writer"
import { testIds } from "../test-support/ids"
import { stateDocumentOf, stationRecordOf } from "../test-support/documents"
import { tendyIn } from "../state/tendies"
import { createSessionFiles, launchedFolderOf, nodeSessionFilesIo } from "./session-files"
import { createSessionHost } from "./session-host"
import { TEST_LAUNCH_ENVIRONMENT } from "../test-support/launch-environment"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()

let runtime: DaemonRuntime
const directories: string[] = []
beforeEach(() => { runtime = createDaemonRuntime() })
afterEach(async () => {
  await runtime.dispose()
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })))
})

const world = async () => {
  const root = await temporary.create("tend-session-reveal-")
  directories.push(root)
  const folder = join(root, "work")
  await mkdir(join(folder, "src"), { recursive: true })
  await writeFile(join(folder, "src", "app.ts"), "const a = 1\n")
  const session: SessionRecord = {
    id: "s1",
    callsign: "quiet-otter",
    identityRevision: 0,
    displayName: "Worker",
    alive: true,
    machine: "local",
    terminal: "fake",
    terminalSessionId: null,
    token: "a".repeat(32),
    launch: { executable: "sh", cwd: folder },
    card: { station: null, agent: null }, asks: [], board: { template: { id: "blank", regions: [] }, proposals: [] },
    run: {
      kind: "conversation", keepAlive: false, rest: { kind: "none" as const },
      program: "pi",
      sessionFile: "/state/s1.jsonl",
      summary: { status: "idle", revision: 0, epoch: 1, pendingRequests: 0 },
      boards: { plan: { revision: 1, shapes: [{ id: "parse", kind: "rect", x: 0, y: 0, w: 100, h: 40 }, { id: "doc", kind: "html", x: 0, y: 100, w: 600, h: 400, html: "<h1 id='intro'>Hi</h1>" }] } },
    },
  }
  const writer = await openStateWriter({ now: testClock({ startsAt: 0 }).now, scope: runtime.scope("writer"), stateDirectory: join(root, "state") })
  await writer.write((document) =>
    stateDocumentOf({ ...document, stations: [{ ...stationRecordOf("workers", { title: "Workers" }), sessions: [session] }] }),
  )
  const host = createSessionHost({ launchEnvironment: TEST_LAUNCH_ENVIRONMENT, randomId: testIds(0), clock: testClock({ startsAt: 0 }), scope: runtime.scope("services"), writer, socketPath: "/tmp/x.sock" })
  host.wireFiles(createSessionFiles({ io: nodeSessionFilesIo, folderOf: launchedFolderOf(host, root) }))
  const revealed = () => tendyIn(writer.current(), "s1")?.session.reveal
  return { host, writer, revealed }
}

test("an agent reveals a file in its working folder, and each reveal takes the next nonce", async () => {
  const { host, revealed } = await world()
  const agent = host.agentVerbs("s1", "a".repeat(32))
  await agent.reveal({ file: "src/app.ts", line: 1 })
  expect(revealed()).toEqual({ nonce: 1, target: { kind: "file", path: "src/app.ts", line: 1 } })
  await agent.reveal({ board: "plan", shape: "parse" })
  expect(revealed()).toEqual({ nonce: 2, target: { kind: "board", board: "plan", shape: "parse", element: null } })
})

test("an agent reveals an element inside a doc, and a shape that is no doc or an element the doc lacks refuses", async () => {
  const { host, revealed } = await world()
  const agent = host.agentVerbs("s1", "a".repeat(32))
  await agent.reveal({ board: "plan", shape: "doc", element: "intro" })
  expect(revealed()).toEqual({ nonce: 1, target: { kind: "board", board: "plan", shape: "doc", element: "intro" } })
  await expect(agent.reveal({ board: "plan", shape: "parse", element: "intro" })).rejects.toThrow('The shape "parse" is not a doc; an element is named inside an html shape.')
  await expect(agent.reveal({ board: "plan", shape: "doc", element: "gone" })).rejects.toThrow('The doc "doc" has no element "gone".')
  expect(revealed()).toEqual({ nonce: 1, target: { kind: "board", board: "plan", shape: "doc", element: "intro" } })
})

test("a reveal that names nothing the session has refuses in words, and records nothing", async () => {
  const { host, revealed } = await world()
  const agent = host.agentVerbs("s1", "a".repeat(32))
  await expect(agent.reveal({ file: "src/missing.ts" })).rejects.toThrow('There is no file "src/missing.ts" in the session\'s working folder.')
  await expect(agent.reveal({ file: "src" })).rejects.toThrow('"src" is a folder; reveal a file in it.')
  await expect(agent.reveal({ file: "../secret" })).rejects.toThrow("outside the session's working folder")
  await expect(agent.reveal({ board: "nope" })).rejects.toThrow('This session has no board "nope"; its boards are plan.')
  await expect(agent.reveal({ board: "plan", shape: "nope" })).rejects.toThrow('The board "plan" has no shape "nope".')
  await expect(agent.reveal({ file: "src/app.ts", line: 0 })).rejects.toThrow("sessions.reveal line counts from 1.")
  expect(revealed()).toBeUndefined()
})

test("another session's credential cannot reveal on this desk", async () => {
  const { host } = await world()
  await expect(host.agentVerbs("s1", "b".repeat(32)).reveal({ file: "src/app.ts" })).rejects.toThrow("The Tend session credential is invalid.")
})
