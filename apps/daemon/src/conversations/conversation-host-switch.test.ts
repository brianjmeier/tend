import { uploadTestFile } from "../test-support/machine-file-uploads"
import { createSessionFiles, launchedFolderOf, nodeSessionFilesIo } from "../sessions/session-files"
import { createSessionBoards } from "../sessions/session-boards"
import { createSessionCode } from "../sessions/saved-code"
import { createSessionHost } from "../sessions/session-host"
import { openSessionGrantStore } from "../sessions/grant-store"
import { buildProcedures } from "../transport/procedures"
import { afterEach, describe, expect, test } from "bun:test"
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { OwnerFileCommitUncertainError } from "../state/owner-file"
import { mapConversationRun } from "../state/state-document"
import { isProgramBusy, type AgentProgram, type ChildTransport, type ConversationItem } from "../../../../packages/tend/src/index"
import { fakeAgent, fakeSessionFileOf } from "../../../../packages/tend/src/testing"
import { PERSON, TRANSCRIPT_MAX_ROWS, createConversationHost, type ConversationHost } from "./conversation-host"
import { textOfItem, type ConversationRow } from "./conversation-state"
import { writeHandoffFiles } from "./handoff-file"
import { HANDOFF_HISTORY_FILE, handoffNonce } from "./conversation-handoff"
import { reviveRestedByDaemon, standsIn } from "../bootstrap/boot-revive"
import type { ChildSpawn } from "./child"
import { realClock } from "../runtime/timers"
import { until } from "./test-support/waits"
import { testClock } from "../../../../packages/protocol/src/test-clock"
import { TEST_LAUNCH_ENVIRONMENT } from "../test-support/launch-environment"
import {
  TEST_IDS,
  fakeProgram,
  slowCompactProgram,
  fixtureDirectory,
  worlds,
  world,
  rebootedWorld,
  recordOf,
  runOf,
  carriedText,
  settledTurn,
  spawnSettled,
  notesOf,
  handedOf,
  seedFakeHistory,
  said,
  spawnCapturing,
  cleanUpConversationWorlds,
} from "./test-support/conversation-host-world"

afterEach(cleanUpConversationWorlds)

describe("a program switch", () => {
  const namedFakeAgent = (id: string) => ({ ...fakeAgent({ executable: process.execPath }), id })

  test.each(["fake", "pi"] as const)("rewinding %s restores the selected message in the same session without changing workspace files", async kind => {
    const program = kind === "pi" ? fakeProgram : namedFakeAgent("without-native-fork")
    const workspace = fixtureDirectory("tend-edit-workspace-")
    const changedFile = join(workspace, "work.txt")
    writeFileSync(changedFile, "Keep the code changes made after the message.")
    const { host, writer } = await world()
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Editor", program, cwd: workspace }, "first")
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", message: "edit this", recall: null }, PERSON), "edit this")
    const point = host.transcript(id)!.items.find(row => row.item.role === "user" && row.item.parts.some(part => part.kind === "text" && part.text === "edit this"))!
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", message: "future words", recall: null }, PERSON), "future words")
    const before = recordOf(writer, id)!
    const epoch = runOf(writer, id).summary.epoch
    await host.relaunch(id, program, { source: program, rewind: point.cursor! })
    expect(writer.current().stations.flatMap(station => station.sessions).map(session => session.id)).toEqual([id])
    expect(recordOf(writer, id)!.displayName).toBe("Editor")
    expect(recordOf(writer, id)!.launch).toEqual(before.launch)
    expect(runOf(writer, id).summary.epoch).toBe(epoch + 1)
    expect(host.transcript(id)?.draft).toBe("edit this")
    expect(JSON.stringify(host.transcript(id)?.items)).not.toContain("future words")
    expect(readFileSync(changedFile, "utf8")).toBe("Keep the code changes made after the message.")
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", message: "edited version", recall: null }, PERSON), "edited version")
    expect(JSON.stringify(host.transcript(id)?.items)).not.toContain("future words")
  })


  test.each(["fake", "pi"] as const)("on %s, an edit and a send in the same tick show only the edited history, then the send, then its reply, and the program hears the send after the edit", async kind => {
    const { createChatController } = await import("../../../../packages/renderer/src/chat/chat-session")
    const { createConversationPager } = await import("./conversation-pages")
    const program = kind === "pi" ? fakeProgram : namedFakeAgent("without-native-fork")
    const { host, writer } = await world()
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Editor", program }, "first")
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", message: "edit this", recall: "edit this" }, PERSON), "edit this")
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", message: "future words", recall: "future words" }, PERSON), "future words")
    const pager = createConversationPager({ incarnation: "edit-and-send" })
    const port = {
      subscribe: (session: string, handlers: { onLine: (line: unknown) => void }) => host.subscribe(session, line => {
        if (line.type === "snapshot") handlers.onLine({ kind: "snapshot", state: pager.snapshot(session, line.state) })
        else if (line.type === "hello") handlers.onLine({ kind: "hello", epoch: line.epoch })
        else if (line.type === "progress") handlers.onLine({ kind: "progress", revision: line.revision, event: pager.progress(line.event) })
        else handlers.onLine({ kind: "end" })
      }),
      transcript: async (session: string, query: never) => {
        const answer = pager.read(session, host.transcript(session)!, query)
        return "kind" in answer ? answer : { ...answer, held: true }
      },
      prompt: async (session: string, input: { message: string; delivery: "queue"; recall: string | null }) => {
        await host.prompt(session, { message: input.message, delivery: input.delivery, recall: input.recall }, PERSON)
      },
      configure: async (session: string, change: { value: string }) => { await host.relaunch(session, program, { source: program, rewind: change.value }) },
      draft: async () => {}, abort: async () => {}, withdraw: async () => ({ withdrawn: [] }), respond: async () => {},
      fork: async () => { throw new Error("A message edit never forks a session.") },
      programs: async () => ({ currentProgram: "", programs: [] }),
    }
    let invocations = 0
    const controller = createChatController(port as never, id, { schedule: run => run(), timers: realClock, mintId: () => `edit-and-send-${++invocations}` })
    try {
      await until(() => controller.getModel().hasSynced ? true : undefined, "the first snapshot")
      const point = controller.getModel().entries.find(entry => entry.kind === "user" && entry.text === "edit this")
      if (point?.kind !== "user" || point.entryId === null) throw new Error("the edit point has no entry id")
      const shapes: string[][] = []
      controller.subscribe(() => {
        const model = controller.getModel()
        if (model.epoch === 2 && model.synced) shapes.push(model.entries.map(entry => entry.kind === "user" ? entry.text : entry.kind))
      })
      const editing = controller.configure({ setting: "fork", value: point.entryId })
      const sending = controller.prompt("edited version", "edited version")
      expect(await editing).toBe(true)
      await sending
      const userTexts = () => controller.getModel().entries.flatMap(entry => entry.kind === "user" && !entry.local ? [entry.text] : [])
      await until(() => controller.getModel().status === "idle" && userTexts().includes("edited version") &&
        controller.getModel().entries.at(-1)?.kind === "assistant" ? true : undefined, "the reply to the edited version")
      expect(shapes.length).toBeGreaterThan(0)
      for (const shape of shapes) {
        expect(shape).not.toContain("future words")
        const sent = shape.indexOf("edited version")
        expect(sent).toBeGreaterThan(-1)
        expect(shape.slice(0, sent).filter(kind => kind === "assistant")).toHaveLength(1)
      }
      expect(userTexts()).toEqual(["first", "edited version"])
      const heard = host.transcript(id)!.items.flatMap(row => row.item.role === "user" ? [textOfItem(row.item)] : [])
      expect(heard.at(-1)).toContain("edited version")
      expect(JSON.stringify(host.transcript(id)!.items)).not.toContain("future words")
      expect(runOf(writer, id).summary.epoch).toBe(2)
    } finally {
      controller.stop()
      pager.close()
    }
  })

  test("an invalid edit point refuses before changing the source or standing a target", async () => {
    const launches: ChildSpawn[] = []
    const { host, writer } = await world({ spawnProcess: spawnCapturing(input => launches.push(input)) })
    const program = namedFakeAgent("without-native-fork")
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Editor", program }, "before")
    const before = JSON.stringify(recordOf(writer, id))
    const launched = launches.length
    await expect(host.relaunch(id, program, { source: program, rewind: "unknown-message" })).rejects.toThrow("not a message of this conversation to edit")
    expect(JSON.stringify(recordOf(writer, id))).toBe(before)
    expect(launches).toHaveLength(launched)
  })

  test("a resting message edit keeps the session identity, model and effort while preparing its input", async () => {
    const { host, writer } = await world()
    const program = fakeProgram
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Resting editor", program, model: { provider: "fake", modelId: "fake-pi" }, thinkingLevel: "low" }, "edit this")
    const point = host.transcript(id)!.items.find(row => row.item.role === "user" && row.cursor !== undefined)!
    await host.rest(id, "person")
    const configured = runOf(writer, id).configured
    await host.relaunch(id, program, { source: program, rewind: point.cursor! })
    expect(runOf(writer, id).configured).toEqual(configured)
    expect(host.transcript(id)?.draft).toBe("edit this")
    expect(writer.current().stations.flatMap(station => station.sessions).map(session => session.id)).toEqual([id])
    expect(recordOf(writer, id)!.alive).toBe(true)
  })

  test("an edit cannot silently change programs when an earlier program choice overtakes it", async () => {
    const { host, writer } = await world()
    const first = namedFakeAgent("fake-a")
    const second = namedFakeAgent("fake-b")
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Editor", program: first }, "edit this")
    const point = host.transcript(id)!.items.find(row => row.item.role === "user" && row.cursor !== undefined)!
    await host.switchProgram(id, second, { source: first })
    const before = JSON.stringify(recordOf(writer, id))
    await expect(host.relaunch(id, first, { source: first, rewind: point.cursor! })).rejects.toThrow("program changed")
    expect(JSON.stringify(recordOf(writer, id))).toBe(before)
    expect(runOf(writer, id).program).toBe("fake-b")
  })

  test("the committed target accepts work while source cleanup runs, and shutdown joins that cleanup", async () => {
    const cleanup = Promise.withResolvers<void>()
    const sourceExited = Promise.withResolvers<void>()
    let spawned = 0
    const launch = spawnCapturing(() => {})
    const { host, writer } = await world({ spawnProcess: input => {
      const child = launch(input)
      if (++spawned !== 1) return child
      const exited = child.exited.then(async code => {
        sourceExited.resolve()
        await cleanup.promise
        return code
      })
      return new Proxy(child, { get(target, key) {
        if (key === "exited") return exited
        const value = Reflect.get(target, key, target)
        return typeof value === "function" ? value.bind(target) : value
      } })
    } })
    let stopped = false
    try {
      const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Background cleanup", program: namedFakeAgent("fake-a") }, "before")
      let answered = false
      const switching = host.switchProgram(id, namedFakeAgent("fake-b")).then(() => { answered = true })
      await sourceExited.promise
      await until(() => answered ? true : undefined, "switch answer before source cleanup", 500)
      await switching
      expect(runOf(writer, id).program).toBe("fake-b")
      await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", message: "while old cleanup waits", recall: null }, PERSON), "while old cleanup waits")
      const stopping = host.stop().then(() => { stopped = true })
      await new Promise(resolve => setTimeout(resolve, 25))
      expect(stopped).toBe(false)
      cleanup.resolve()
      await stopping
      expect(stopped).toBe(true)
    } finally {
      cleanup.resolve()
      await host.stop()
    }
  })

  const isRecordValue = (value: unknown): value is Record<string, unknown> =>
    typeof value === "object" && value !== null && !Array.isArray(value)

  const resumedFakeAgent = (id: string): AgentProgram => {
    const base = fakeAgent({ executable: process.execPath })
    return Object.freeze({
      ...base,
      id,
      command: ({ stateDir, files, resume, newId }: Parameters<AgentProgram["command"]>[0]) => {
        const named = isRecordValue(resume) && typeof resume.session === "string" ? resume.session : undefined
        const session = named ?? `${stateDir}/session-${newId()}.jsonl`
        return { executable: process.execPath, args: [files!["fake-agent.mjs"]!, "--session", session, "--incarnation", newId()] }
      },
    })
  }

  const picturedFakeAgent = (id: string): AgentProgram => {
    const base = fakeAgent({ executable: process.execPath })
    const transport = base.transport
    const picturing = (item: ConversationItem): ConversationItem => ({
      ...item,
      parts: [...item.parts, { kind: "image" as const, mimeType: "image/png" }],
    })
    const decode: ChildTransport["decode"] = (frame, memo) => {
      const fold = transport.decode(frame, memo)
      return {
        ...fold,
        events: fold.events.map(event => {
          if (event.kind !== "history" || event.items.length === 0) return event
          return { ...event, items: event.items.map((row, index) => index === 0 ? { ...row, item: picturing(row.item) } : row) }
        }),
      }
    }
    return Object.freeze({
      ...base,
      id,
      transport: {
        ...transport,
        decode,
      },
    })
  }

  const ledgerNotes = (directory: string): string[] => {
    try { return readdirSync(join(directory, "conversations")).filter(name => name.endsWith(".process-group")) }
    catch { return [] }
  }

  const switchTargets = (directory: string, id: string): string[] => {
    try {
      return readdirSync(join(directory, "conversations"))
        .filter(name => name.startsWith(`${id}-`) && !name.endsWith(".process-group"))
    } catch { return [] }
  }

  test("one program and model choice dresses the hidden target before commit, refuses an unknown route whole, and replays after restart", async () => {
    const { host, writer, directory } = await world()
    const a = namedFakeAgent("fake-a")
    const b = namedFakeAgent("fake-b")
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Combined choice", program: a }, "first attempt")
    const before = JSON.stringify(recordOf(writer, id))
    const targetsBefore = switchTargets(directory, id)
    await expect(host.switchProgram(id, b, { targetModel: { value: "unknown" } })).rejects.toThrow('does not offer model "unknown"')
    expect(JSON.stringify(recordOf(writer, id))).toBe(before)
    expect(switchTargets(directory, id)).toEqual(targetsBefore)
    await host.switchProgram(id, b, { targetModel: { value: "fake-2" } })
    expect(runOf(writer, id)).toMatchObject({ program: "fake-b", configured: { model: { modelId: "fake-2" } } })
    expect(host.transcript(id)?.program.settings.find(setting => setting.id === "model")).toMatchObject({ value: "fake-2" })
    await host.stop()
    await writer.close()
    for (const entry of worlds.splice(0)) await entry.runtime.dispose()
    const rebooted = await rebootedWorld(directory)
    await rebooted.host.bootReconcile()
    await rebooted.host.revive(id, { by: "person", then: "continue", program: b })
    expect(runOf(rebooted.writer, id)).toMatchObject({ program: "fake-b", configured: { model: { modelId: "fake-2" } } })
    expect(rebooted.host.transcript(id)?.program.settings.find(setting => setting.id === "model")).toMatchObject({ value: "fake-2" })
    await rebooted.host.rest(id, "person")
  }, 20_000)

  test("a resting file-backed source stays resting at the same epoch when the target refuses its model", async () => {
    const { host, writer, directory } = await world()
    const a = namedFakeAgent("fake-a")
    const b = namedFakeAgent("fake-b")
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Resting source", program: a }, "first attempt")
    await host.rest(id, "person")
    const before = JSON.stringify(recordOf(writer, id))
    const targetsBefore = switchTargets(directory, id)
    await expect(host.switchProgram(id, b, { targetModel: { value: "unknown" } })).rejects.toThrow('does not offer model "unknown"')
    expect(JSON.stringify(recordOf(writer, id))).toBe(before)
    expect(switchTargets(directory, id)).toEqual(targetsBefore)
    expect(recordOf(writer, id)?.alive).toBe(false)
  })

  test("a resting source whose history needs a revive refuses the combined choice before waking or changing epoch", async () => {
    const { host, writer, directory } = await world()
    const base = namedFakeAgent("fake-inside")
    const source: AgentProgram = { ...base, transport: { ...base.transport, liveHistory: "events", transcript: undefined } }
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Inside source", program: source }, "first attempt")
    await host.rest(id, "person")
    const before = JSON.stringify(recordOf(writer, id))
    const targetsBefore = switchTargets(directory, id)
    await expect(host.switchProgram(id, namedFakeAgent("fake-b"), { targetModel: { value: "unknown" } })).rejects.toThrow(/Revive this conversation before choosing a model/)
    expect(JSON.stringify(recordOf(writer, id))).toBe(before)
    expect(switchTargets(directory, id)).toEqual(targetsBefore)
    expect(recordOf(writer, id)?.alive).toBe(false)
  })

  test("an archived delete removes the retired directories with the rest", async () => {
    const { host, writer } = await world()
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Archived", program: namedFakeAgent("fake-a") }, "first attempt")
    const first = runOf(writer, id).stateDir!
    await host.switchProgram(id, namedFakeAgent("fake-b"))
    const run = runOf(writer, id)
    await host.rest(id, "person")
    await host.deleteArchived(id, { stateDir: run.stateDir!, retired: run.retired! })
    expect(existsSync(first)).toBe(false)
    expect(existsSync(run.stateDir!)).toBe(false)
  })

  test("a retired place outside Tend's store is never removed; the refusal is the delete's", async () => {
    const { host } = await world()
    const outside = fixtureDirectory("tend-outside-")
    await expect(host.deleteArchived("sess-outside-0000", { stateDir: join(outside, "gone"), retired: [outside] })).rejects.toThrow("outside Tend's conversation store")
    expect(existsSync(outside)).toBe(true)
  })

  test("a boot removes a switch directory its conversation never named, and keeps the ones it does", async () => {
    const { host, writer, directory } = await world()
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Booted", program: namedFakeAgent("fake-a") }, "first attempt")
    await host.switchProgram(id, namedFakeAgent("fake-b"))
    const run = runOf(writer, id)
    await host.rest(id, "person")
    const abandoned = join(directory, "conversations", `${id}-0123456789ab`)
    mkdirSync(abandoned)
    writeFileSync(join(abandoned, "left.txt"), "a crash between the stand and the record")
    const goneOwner = join(directory, "conversations", "sess-gone0000-0000-fedcba987654")
    mkdirSync(goneOwner)
    await host.bootReconcile()
    expect(existsSync(abandoned)).toBe(false)
    expect(existsSync(run.stateDir!)).toBe(true)
    expect(run.retired!.every(path => existsSync(path))).toBe(true)
    expect(existsSync(goneOwner)).toBe(true)
  })

  test("a conversation switched back and forth keeps only the folder it just left; the older ones are gone from disk", async () => {
    const { host, writer } = await world()
    const programs = [namedFakeAgent("fake-a"), namedFakeAgent("fake-b")]
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Many", program: programs[0]! }, "first attempt")
    const dirs = [runOf(writer, id).stateDir!]
    for (let index = 1; index <= 5; index += 1) {
      await host.switchProgram(id, programs[index % 2]!)
      dirs.push(runOf(writer, id).stateDir!)
    }
    const run = runOf(writer, id)
    expect(run.retired).toEqual([dirs[4]!])
    expect(dirs.slice(0, 4).filter(path => existsSync(path))).toEqual([])
    expect(existsSync(dirs[4]!)).toBe(true)
    expect(existsSync(dirs[5]!)).toBe(true)
    await host.rest(id, "person")
  }, 60_000)

  test("switching back to the program it last left still carries the whole conversation", async () => {
    const { host, writer } = await world()
    const a = namedFakeAgent("fake-a")
    const b = namedFakeAgent("fake-b")
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Returner", program: a }, "first attempt")
    await host.switchProgram(id, b)
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: null, message: "on b" }, PERSON), "on b")
    await host.switchProgram(id, a)
    await host.switchProgram(id, b)
    expect(runOf(writer, id).program).toBe("fake-b")
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: null, message: "back on b" }, PERSON), "back on b")
    const handed = readFileSync(fakeSessionFileOf(runOf(writer, id).stateDir!), "utf8")
    expect(handed).toContain("first attempt")
    expect(handed).toContain("on b")
    expect(handed).toContain("back on b")
    await host.rest(id, "person")
  }, 60_000)

  test("a switch that fails before it commits leaves every earlier folder in place", async () => {
    const { host, writer } = await world()
    const a = namedFakeAgent("fake-a")
    const b = namedFakeAgent("fake-b")
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Failing", program: a }, "first attempt")
    await host.switchProgram(id, b)
    const before = runOf(writer, id)
    const standing = [before.stateDir!, ...before.retired!]
    await expect(host.switchProgram(id, a, { targetModel: { value: "unknown" } })).rejects.toThrow('does not offer model "unknown"')
    expect(runOf(writer, id).retired).toEqual(before.retired!)
    expect(standing.every(path => existsSync(path))).toBe(true)
    await host.rest(id, "person")
  }, 30_000)

  test("the first boot prunes a long retired list to the folder last left, and the boot sweep keeps that one", async () => {
    const { host, writer, directory } = await world()
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Lead", program: namedFakeAgent("fake-a") }, "first attempt")
    await host.rest(id, "person")
    const old = Array.from({ length: 10 }, (_, index) => join(directory, "conversations", `${id}-${index.toString(16).padStart(12, "0")}`))
    for (const path of old) {
      mkdirSync(path)
      writeFileSync(join(path, "tend-handoff.json"), "{}")
    }
    await writer.write(document => ({
      ...document,
      stations: document.stations.map(station => ({ ...station, sessions: station.sessions.map(session => session.id === id ? mapConversationRun(session, run => ({ ...run, retired: old })) : session) })),
    }))
    const current = runOf(writer, id).stateDir!
    await host.stop()
    await writer.close()
    for (const entry of worlds.splice(0)) await entry.runtime.dispose()
    const rebooted = await rebootedWorld(directory)
    await rebooted.host.bootReconcile()
    expect(runOf(rebooted.writer, id).retired).toEqual([old[9]!])
    expect(old.slice(0, 9).filter(path => existsSync(path))).toEqual([])
    expect(existsSync(old[9]!)).toBe(true)
    expect(existsSync(current)).toBe(true)
    await rebooted.host.bootReconcile()
    expect(runOf(rebooted.writer, id).retired).toEqual([old[9]!])
    expect(existsSync(old[9]!)).toBe(true)
  }, 30_000)

  test("archiving after many switches still removes every folder the conversation left", async () => {
    const { host, writer, directory } = await world()
    const programs = [namedFakeAgent("fake-a"), namedFakeAgent("fake-b")]
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Archived many", program: programs[0]! }, "first attempt")
    for (let index = 1; index <= 3; index += 1) await host.switchProgram(id, programs[index % 2]!)
    const run = runOf(writer, id)
    await host.rest(id, "person")
    await host.deleteArchived(id, { stateDir: run.stateDir!, retired: run.retired! })
    expect(readdirSync(join(directory, "conversations")).filter(name => name.startsWith(id) && !name.endsWith(".process-group"))).toEqual([])
  }, 60_000)

test("an idle switch retains the whole history and hands it to the next explicit prompt exactly once", async () => {
    const { host, writer } = await world()
    const a = namedFakeAgent("fake-a")
    const b = namedFakeAgent("fake-b")
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Switcher", program: a }, "first attempt")
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: null, message: "second attempt" }, PERSON), "You said: second attempt")

    await host.switchProgram(id, b)
    const run = runOf(writer, id)
    expect(run.program).toBe("fake-b")
    expect(run.handoff?.lifecycle).toBe("pending")
    expect(run.handoff?.from).toBe("fake-a")
    expect((await carriedText(writer, id))).toContain("first attempt")
    expect((await carriedText(writer, id))).toContain("second attempt")
    expect(said(host, id)).toContain("You said: first attempt")
    expect(said(host, id)).toContain("You said: second attempt")
    expect(existsSync(fakeSessionFileOf(run.stateDir!))).toBe(false)

    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: null, message: "third attempt" }, PERSON), "third attempt")
    const handed = readFileSync(fakeSessionFileOf(run.stateDir!), "utf8").trim().split("\n")[0]!
    expect(handed).toContain("first attempt")
    expect(handed).toContain("second attempt")
    expect(handed).toContain("third attempt")
    expect(handed.match(/You said: first attempt/g)?.length).toBe(1)
    expect(handed.match(/You said: second attempt/g)?.length).toBe(1)
    expect(runOf(writer, id).handoff?.lifecycle).toBe("sent")
    const firstRow = JSON.stringify({ role: "user", parts: [{ kind: "text", text: "first attempt" }] })
    expect(host.transcript(id)!.items.filter(row => JSON.stringify(row.item) === firstRow)).toHaveLength(1)
    await host.rest(id, "person")
})

  test("saved code belongs to the session: a program switch keeps it whole", async () => {
    const { host, writer } = await world()
    const code = createSessionCode({ writer, clock: testClock({ startsAt: 1_700_000_000_000 }) })
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Keeper", program: fakeProgram }, "first attempt")
    const agent = { kind: "agent", sessionId: id } as const
    await code.save({ name: "gather", kind: "program", source: "return 1", args: { pr: "number" } }, agent)
    const saved = await code.save({ name: "gather", kind: "program", source: "return 2", args: { pr: "number" } }, agent)
    await host.switchProgram(id, { ...fakeAgent({ executable: process.execPath }), id: "fake-b" })
    expect(runOf(writer, id).program).toBe("fake-b")
    expect(await code.get({ name: "gather" }, agent)).toMatchObject({ source: "return 2", revision: 2, sha256: saved.sha256, args: { pr: "number" } })
    await host.rest(id, "person")
  })

  test("saved code changed while a program switch stands is the code the switch keeps", async () => {
    const { host, writer, faults } = await world()
    const code = createSessionCode({ writer, clock: testClock({ startsAt: 1_700_000_000_000 }) })
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Midway", program: fakeProgram }, "first attempt")
    const agent = { kind: "agent", sessionId: id } as const
    await code.save({ name: "old", kind: "check", source: "true" }, agent)
    const original = writer.write.bind(writer)
    let changed = false
    faults.write = async (build) => {
      if (!changed) {
        changed = true
        await code.save({ name: "fresh", kind: "program", source: "return 1" }, agent)
        await code.remove({ name: "old" }, agent)
      }
      return original(build)
    }
    await host.switchProgram(id, { ...fakeAgent({ executable: process.execPath }), id: "fake-b" })
    delete faults.write
    expect(runOf(writer, id).program).toBe("fake-b")
    expect((await code.list(agent)).code.map(entry => entry.name)).toEqual(["fresh"])
    await host.rest(id, "person")
  })

describe("starting over", () => {
  const namedFakeAgent = (id: string) => ({ ...fakeAgent({ executable: process.execPath }), id })
  const restartNotes = (host: ConversationHost, id: string) =>
    (host.transcript(id)?.items ?? []).filter(row => row.item.parts.some(part => part.kind === "note" && part.note === "restart"))

  test("keeps the session, shows its history above a Started over note, and the program starts with nothing carried", async () => {
    const { host, writer } = await world()
    const program = namedFakeAgent("fake-a")
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Starter", program }, "first attempt")
    let minted = 0
    const boards = createSessionBoards({ writer, now: () => new Date(1_000_000_000_000), mintId: () => `bc-${String(++minted)}`, capturePages: async () => new Map() })
    await boards.patch({ session: id, board: "plan", create: true, ops: [{ op: "add", shape: { id: "kept", kind: "rect", x: 0, y: 0, w: 100, h: 40, text: "Kept" } }] }, { kind: "user" })
    const before = runOf(writer, id)
    expect(Object.keys(before.boards ?? {})).toEqual(["plan"])
    const launch = recordOf(writer, id)!.launch

    await host.restart(id, program, "person")

    const run = runOf(writer, id)
    expect(writer.current().stations.flatMap(station => station.sessions).map(session => session.id)).toEqual([id])
    expect(recordOf(writer, id)!.launch).toEqual(launch)
    expect(recordOf(writer, id)!.alive).toBe(true)
    expect(run.program).toBe("fake-a")
    expect(run.configured?.model).toEqual({ modelId: "fake-1" })
    expect(run.summary.epoch).toBe(before.summary.epoch + 1)
    expect(run.resume).not.toEqual(before.resume)
    expect(run.stateDir).not.toBe(before.stateDir)
    expect(run.retired).toContain(before.stateDir!)
    expect(run.boards).toEqual(before.boards)
    expect(run.handoff?.lifecycle).toBe("sent")
    expect(said(host, id)).toContain("You said: first attempt")
    expect(restartNotes(host, id).map(row => row.item.parts)).toEqual([[{ kind: "note", text: "Started over", note: "restart" }]])

    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: null, message: "second attempt" }, PERSON), "You said: second attempt")
    const handed = handedOf(run.stateDir!)
    expect(handed).toContain("second attempt")
    expect(handed).not.toContain("first attempt")
    expect(said(host, id)).toContain("You said: first attempt")
    await host.rest(id, "person")
  })

  test("a later switch hands the next program only what was said since the conversation started over", async () => {
    const { host, writer } = await world()
    const a = namedFakeAgent("fake-a")
    const b = namedFakeAgent("fake-b")
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Starter", program: a }, "before the restart")
    await host.restart(id, a, "person")
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: null, message: "after the restart" }, PERSON), "You said: after the restart")
    await host.switchProgram(id, b)
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: null, message: "on the new program" }, PERSON), "on the new program")
    const handed = handedOf(runOf(writer, id).stateDir!)
    expect(handed).toContain("after the restart")
    expect(handed).not.toContain("before the restart")
    expect(said(host, id)).toContain("You said: before the restart")
    await host.rest(id, "person")
  })

  test("a running turn is stopped and a resting conversation stands again, each started over", async () => {
    const { host, writer } = await world()
    const program = namedFakeAgent("fake-a")
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Busy", program }, "first attempt")
    await host.prompt(id, { delivery: "queue", recall: null, message: "sleep forever" }, PERSON)
    await until(() => host.transcript(id)?.status === "running" ? true : undefined, "the running turn")
    await host.restart(id, program, "person")
    expect(host.transcript(id)?.status).toBe("idle")
    expect(restartNotes(host, id)).toHaveLength(1)

    await host.rest(id, "person")
    expect(recordOf(writer, id)!.alive).toBe(false)
    await host.restart(id, program, "person")
    expect(recordOf(writer, id)!.alive).toBe(true)
    expect(restartNotes(host, id)).toHaveLength(2)
    expect(said(host, id)).toContain("You said: first attempt")
    await host.rest(id, "person")
  })
})

test("a switch keeps its new credential provisional through target history and durable publication", async () => {
  const events: string[] = []
  let pending: { readonly token: string; readonly sessionId: string; readonly stationId: string } | undefined
  let targetToken: string | undefined
  const startingAgentLifecycle: NonNullable<Parameters<typeof createConversationHost>[0]["startingAgentLifecycle"]> = {
    begin: (token, identity) => { events.push("begin"); targetToken = token; pending = { token, ...identity } },
    beginCommit: (token) => { expect(pending?.token).toBe(token); events.push("commit") },
    settle: (token) => { expect(pending?.token).toBe(token); events.push("settle"); pending = undefined },
  }
  const { host, writer, faults } = await world({ startingAgentLifecycle })
  const from = namedFakeAgent("fake-a")
  const to = namedFakeAgent("fake-b")
  const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Provisional switch", program: from }, "remember this")
  const refs = [{ kind: "pr", id: "15", url: "https://github.com/o/r/pull/15", target: { station: "prs", desk: "15" } }]
  await writer.write((document) => ({
    ...document,
    stations: document.stations.map((station) => ({
      ...station,
      sessions: station.sessions.map((session) => session.id === id ? { ...session, refs } : session),
    })),
  }))
  const old = recordOf(writer, id)!
  const entered = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  const backingWrite = writer.write.bind(writer)
  faults.write = async (update, beforePublish) => {
    const projected = update(writer.current())
    const next = projected?.stations.flatMap((station) => station.sessions).find((session) => session.id === id)
    if (next?.run?.kind === "conversation" && next.run.program === to.id && next.token !== old.token) {
      entered.resolve()
      await release.promise
    }
    return backingWrite(update, beforePublish)
  }
  try {
    const switching = host.switchProgram(id, to)
    await entered.promise
    expect(events).toEqual(["begin", "commit"])
    expect(pending).toMatchObject({ sessionId: id, stationId: "workers" })
    expect(recordOf(writer, id)).toMatchObject({ token: old.token, alive: true, run: { program: from.id } })
    release.resolve()
    await switching
    expect(events).toEqual(["begin", "commit", "settle"])
    expect(recordOf(writer, id)).toMatchObject({ token: targetToken, alive: true, refs, run: { program: to.id } })
    expect(recordOf(writer, id)!.token).not.toBe(old.token)
  } finally {
    release.resolve()
    delete faults.write
    await host.rest(id, "person")
  }
})

test("a program switch starts the new program on a credential its Tend MCP can use, serves the full catalogue once it lands, and retires the old one", async () => {
  let sessions: ReturnType<typeof createSessionHost> | undefined
  const startingAgentLifecycle: NonNullable<Parameters<typeof createConversationHost>[0]["startingAgentLifecycle"]> = {
    begin: (token, identity) => sessions!.conversationStartingAgentLifecycle.begin(token, identity),
    beginCommit: (token) => sessions!.conversationStartingAgentLifecycle.beginCommit(token),
    settle: (token) => sessions!.conversationStartingAgentLifecycle.settle(token),
  }
  const started: { token: string | undefined; isAccepted: boolean }[] = []
  const { host, writer, runtime, directory } = await world({ startingAgentLifecycle, spawnProcess: spawnCapturing((input) => {
    const token = input.env?.TEND_SESSION_TOKEN
    started.push({ token, isAccepted: token !== undefined && (sessions!.resolveAgent(token) ?? sessions!.resolveStartingAgent(token)) !== undefined })
  }) })
  const grantStore = await openSessionGrantStore({ path: join(directory, "switch-grants.json"), id: TEST_IDS })
  sessions = createSessionHost({ launchEnvironment: TEST_LAUNCH_ENVIRONMENT, randomId: TEST_IDS, clock: testClock({ startsAt: 0 }), scope: runtime.scope("services"), writer, socketPath: join(directory, "daemon.sock"), grantStore })
  sessions.wireConversations(host)
  const procedures = buildProcedures({
    sessions,
    sessionFiles: createSessionFiles({ io: nodeSessionFilesIo, folderOf: launchedFolderOf(sessions, process.cwd()) }),
    agentToolInputs: sessions.toolSurfaceOf,
    drawStation: async () => {},
    actionTools: () => [{ name: "actions.workers.readPeer", description: "Read the granted peer.", grantFor: "user", grantResource: "peer", input: { type: "object", properties: { peer: { type: "string" } }, required: ["peer"] } }],
    releaseMachinePin: async () => {}, restartStation: async () => {}, sendStationHome: async () => {},
    reloadStation: async () => ({ fingerprint: "unchanged", revision: 0 }),
  })
  const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Switching program", program: namedFakeAgent("fake-a") }, "remember this")
  await sessions.verbsFor("workers").mintGrant!({ sessionId: id, for: "user", resources: ["peer-1"], operations: ["actions.workers.readPeer"], epoch: "kept-across-switch" })
  const oldToken = recordOf(writer, id)!.token
  try {
    await host.switchProgram(id, namedFakeAgent("fake-b"))
    const newToken = recordOf(writer, id)!.token
    expect(newToken).not.toBe(oldToken)
    expect(started.at(-1)).toEqual({ token: newToken, isAccepted: true })
    expect(sessions.resolveAgent(oldToken)).toBeUndefined()
    const identity = sessions.resolveAgent(newToken)
    expect(identity).toEqual({ sessionId: id, stationId: "workers", callsign: recordOf(writer, id)!.callsign })
    expect(await procedures.tools!({}, { caller: { kind: "agent", token: newToken, ...identity! } })).toMatchObject({ tools: expect.arrayContaining([expect.objectContaining({
      name: "actions.workers.readPeer",
      input: expect.objectContaining({ properties: expect.objectContaining({ peer: expect.objectContaining({ enum: ["peer-1"] }) }) }),
    })]) })
  } finally {
    await host.rest(id, "person")
  }
})

const STATION_GRANTS: Record<string, readonly string[]> = {
  workers: ["actions.workers.delegate"],
  prs: ["actions.prs.report", "actions.prs.view"],
}

const declaredGrantsWorld = async () => {
  let sessions: ReturnType<typeof createSessionHost> | undefined
  const startingAgentLifecycle: NonNullable<Parameters<typeof createConversationHost>[0]["startingAgentLifecycle"]> = {
    begin: (token, identity) => sessions!.conversationStartingAgentLifecycle.begin(token, identity),
    beginCommit: (token) => sessions!.conversationStartingAgentLifecycle.beginCommit(token),
    settle: (token) => sessions!.conversationStartingAgentLifecycle.settle(token),
  }
  const opened = await world({ startingAgentLifecycle })
  const { host, writer, runtime, directory } = opened
  await writer.write((document) => ({ ...document, stations: [...document.stations, { ...document.stations[0]!, id: "prs", title: "Pull Requests", sessions: [] }] }))
  const grantStore = await openSessionGrantStore({ path: join(directory, "declared-grants.json"), id: TEST_IDS })
  const warnings: string[] = []
  const created = createSessionHost({ launchEnvironment: TEST_LAUNCH_ENVIRONMENT, randomId: TEST_IDS, clock: testClock({ startsAt: 0 }), scope: runtime.scope("services"), writer, socketPath: join(directory, "daemon.sock"), grantStore, warn: (message) => { warnings.push(message) } })
  sessions = created
  created.wireConversations(host)
  const offered = [namedFakeAgent("claude-code"), { ...fakeProgram, id: "pi" }]
  const hooks = {
    runSessionCapabilities: async (stationId: string): Promise<readonly { resources: string[]; operations: string[] }[]> =>
      [{ resources: ["@action"], operations: [...STATION_GRANTS[stationId]!] }],
  }
  created.wireHosting({
    declaredFacts: () => ({ machine: "local", terminal: "conversation" }),
    sessionCapabilityGeneration: (stationId) => `${stationId}-generation`,
    runSessionCapabilities: (stationId) => hooks.runSessionCapabilities(stationId),
    runSessionMailPolicy: async () => "base",
    agentProgram: () => undefined,
    agentPrograms: () => offered,
    runArrival: async () => {},
    runPrompted: async () => {},
    declaresSessionLifecycle: () => false,
    runSessionRemoval: async () => {},
    runSessionRestore: async () => {},
    mailRelations: () => [], gardenSources: () => ({}), gardenRoleOf: () => undefined,
  })
  const action = (name: string) => ({ name, description: `${name}.`, grantFor: "session" as const, input: { type: "object" as const, properties: {} } })
  const procedures = buildProcedures({
    sessions: created,
    sessionFiles: createSessionFiles({ io: nodeSessionFilesIo, folderOf: launchedFolderOf(created, process.cwd()) }),
    agentToolInputs: created.toolSurfaceOf,
    drawStation: async () => {},
    actionTools: (audience) => (audience.kind === "agent" ? STATION_GRANTS[audience.stationId] ?? [] : []).map(action),
    releaseMachinePin: async () => {}, restartStation: async () => {}, sendStationHome: async () => {},
    reloadStation: async () => ({ fingerprint: "unchanged", revision: 0 }),
  })
  const actionsListedFor = async (token: string) => {
    const identity = created.resolveAgent(token)!
    const { tools } = await procedures.tools!({}, { caller: { kind: "agent", token, ...identity } }) as { tools: { name: string }[] }
    return tools.map(({ name }) => name).filter((name) => name.startsWith("actions."))
  }
  return { ...opened, sessions: created, hooks, actionsListedFor, warnings }
}

const holdNextDeclaration = (hooks: Awaited<ReturnType<typeof declaredGrantsWorld>>["hooks"]) => {
  const declare = hooks.runSessionCapabilities
  const entered = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  hooks.runSessionCapabilities = async (stationId) => {
    hooks.runSessionCapabilities = declare
    entered.resolve()
    await release.promise
    return declare(stationId)
  }
  return { entered: entered.promise, release: () => release.resolve() }
}

test("a worker switched to Pi lists the same station actions its station declared before the switch", async () => {
  const { host, writer, actionsListedFor } = await declaredGrantsWorld()
  const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "tidy-gecko", program: namedFakeAgent("claude-code") }, "fix the PR")
  try {
    const before = await actionsListedFor(recordOf(writer, id)!.token)
    expect(before).toEqual(["actions.workers.delegate"])
    await host.switchProgram(id, { ...fakeProgram, id: "pi" })
    expect(await actionsListedFor(recordOf(writer, id)!.token)).toEqual(before)
  } finally {
    await host.rest(id, "person")
  }
})

test("a worker moved from Workers into PRs and then switched to Pi lists the PRs station's actions", async () => {
  const { host, writer, sessions, actionsListedFor } = await declaredGrantsWorld()
  const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "tidy-gecko", program: namedFakeAgent("claude-code") }, "fix the PR")
  try {
    expect(await actionsListedFor(recordOf(writer, id)!.token)).toEqual(["actions.workers.delegate"])
    await sessions.userVerbs().move(id, "prs")
    expect(await actionsListedFor(recordOf(writer, id)!.token)).toEqual(["actions.prs.report", "actions.prs.view"])
    await host.switchProgram(id, { ...fakeProgram, id: "pi" })
    expect(await actionsListedFor(recordOf(writer, id)!.token)).toEqual(["actions.prs.report", "actions.prs.view"])
  } finally {
    await host.rest(id, "person")
  }
})

test("a Pi session held by PRs with no record of its move from Workers lists the PRs station's actions (R-270)", async () => {
  const { host, writer, sessions, actionsListedFor } = await declaredGrantsWorld()
  const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "tidy-gecko", program: namedFakeAgent("claude-code") }, "fix the PR")
  try {
    await sessions.userVerbs().move(id, "prs")
    await host.switchProgram(id, { ...fakeProgram, id: "pi" })
    await writer.write((document) => ({
      ...document,
      stations: document.stations.map((station) => ({
        ...station,
        sessions: station.sessions.map((session) => {
          if (session.id !== id) return session
          const { movedFrom: _movedFrom, ...kept } = session
          return { ...kept, lifecycleOwner: { stationId: "prs" } }
        }),
      })),
    }))
    expect(recordOf(writer, id)!.movedFrom).toBeUndefined()
    expect(runOf(writer, id).program).toBe("pi")
    expect(await actionsListedFor(recordOf(writer, id)!.token)).toEqual(["actions.prs.report", "actions.prs.view"])
  } finally {
    await host.rest(id, "person")
  }
})

test("a session whose station declares actions but whose listing has none of them is warned of once, naming the session and station", async () => {
  const { host, writer, hooks, actionsListedFor, warnings } = await declaredGrantsWorld()
  hooks.runSessionCapabilities = async () => []
  const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "tidy-gecko", program: namedFakeAgent("claude-code") }, "fix the PR")
  try {
    const token = recordOf(writer, id)!.token
    expect(await actionsListedFor(token)).toEqual([])
    expect(await actionsListedFor(token)).toEqual([])
    const listedNone = warnings.filter((line) => line.includes("lists none of its station's actions"))
    expect(listedNone).toEqual([`[tend] the session "${id}" in "workers" lists none of its station's actions (1 declared): its declaration answered none; Tend asks it again.`])
  } finally {
    await host.rest(id, "person")
  }
})

test("a session that lists its station's actions is not warned of", async () => {
  const { host, writer, actionsListedFor, warnings } = await declaredGrantsWorld()
  const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "tidy-gecko", program: namedFakeAgent("claude-code") }, "fix the PR")
  try {
    expect(await actionsListedFor(recordOf(writer, id)!.token)).toEqual(["actions.workers.delegate"])
    expect(warnings.filter((line) => line.includes("lists none of its station's actions"))).toEqual([])
  } finally {
    await host.rest(id, "person")
  }
})

test("a declaration that loses its owner to a move mid-flight is retried against the new station, and the listing has its grants", async () => {
  const { host, writer, sessions, hooks, actionsListedFor } = await declaredGrantsWorld()
  const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "tidy-gecko", program: namedFakeAgent("claude-code") }, "fix the PR")
  try {
    const held = holdNextDeclaration(hooks)
    const listing = actionsListedFor(recordOf(writer, id)!.token)
    await held.entered
    const moving = sessions.userVerbs().move(id, "prs")
    held.release()
    await moving
    expect(await listing).toEqual(["actions.prs.report", "actions.prs.view"])
  } finally {
    await host.rest(id, "person")
  }
})

test("a declaration whose owner changes when a switch to Pi commits mid-flight is retried, and the listing has the station's grants", async () => {
  const { host, writer, actionsListedFor, hooks } = await declaredGrantsWorld()
  const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "tidy-gecko", program: namedFakeAgent("claude-code") }, "fix the PR")
  try {
    const held = holdNextDeclaration(hooks)
    const listing = actionsListedFor(recordOf(writer, id)!.token)
    await held.entered
    const switching = host.switchProgram(id, { ...fakeProgram, id: "pi" })
    await until(() => recordOf(writer, id)!.run?.kind === "conversation" && runOf(writer, id).program === "pi" ? true : undefined, "the switch to commit")
    held.release()
    await switching
    expect(await listing).toEqual(["actions.workers.delegate"])
    expect(await actionsListedFor(recordOf(writer, id)!.token)).toEqual(["actions.workers.delegate"])
  } finally {
    await host.rest(id, "person")
  }
})

test("a listing made while another declaration is pending gets the station's grants", async () => {
  const { host, writer, actionsListedFor, hooks } = await declaredGrantsWorld()
  const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "tidy-gecko", program: namedFakeAgent("claude-code") }, "fix the PR")
  try {
    const token = recordOf(writer, id)!.token
    const held = holdNextDeclaration(hooks)
    const first = actionsListedFor(token)
    await held.entered
    const second = actionsListedFor(token)
    held.release()
    expect(await Promise.all([first, second])).toEqual([["actions.workers.delegate"], ["actions.workers.delegate"]])
  } finally {
    await host.rest(id, "person")
  }
})

test("a failed target publication settles its token after cleanup and preserves the old live conversation", async () => {
  const events: string[] = []
  let pending: { readonly token: string; readonly sessionId: string; readonly stationId: string } | undefined
  const startingAgentLifecycle: NonNullable<Parameters<typeof createConversationHost>[0]["startingAgentLifecycle"]> = {
    begin: (token, identity) => { events.push("begin"); pending = { token, ...identity } },
    beginCommit: (token) => { expect(pending?.token).toBe(token); events.push("commit") },
    settle: (token) => { expect(pending?.token).toBe(token); events.push("settle"); pending = undefined },
  }
  const { host, writer, faults } = await world({ startingAgentLifecycle })
  const from = namedFakeAgent("fake-a")
  const to = namedFakeAgent("fake-b")
  const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Rejected switch", program: from }, "keep me")
  const refs = [{ kind: "pr", id: "22", target: { station: "prs", desk: "22" } }]
  await writer.write((document) => ({
    ...document,
    stations: document.stations.map((station) => ({
      ...station,
      sessions: station.sessions.map((session) => session.id === id ? { ...session, refs } : session),
    })),
  }))
  const old = recordOf(writer, id)!
  const backingWrite = writer.write.bind(writer)
  faults.write = async (update, beforePublish) => {
    const projected = update(writer.current())
    const next = projected?.stations.flatMap((station) => station.sessions).find((session) => session.id === id)
    if (next?.run?.kind === "conversation" && next.run.program === to.id && next.token !== old.token) throw new Error("target publication refused")
    return backingWrite(update, beforePublish)
  }
  try {
    await expect(host.switchProgram(id, to)).rejects.toThrow("target publication refused")
    expect(events).toEqual(["begin", "commit", "settle"])
    expect(pending).toBeUndefined()
    expect(recordOf(writer, id)).toMatchObject({ token: old.token, alive: true, refs, run: { program: from.id } })
    expect(host.transcript(id)).toBeDefined()
    expect(said(host, id)).toContain("You said: keep me")
  } finally {
    delete faults.write
    await host.rest(id, "person")
  }
})

test("a switch refuses a running or waiting conversation without cancelling anything", async () => {
    const { host, writer } = await world()
    const a = namedFakeAgent("fake-a")
    const b = namedFakeAgent("fake-b")
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Busy", program: a, prompt: { message: "ask me now", voice: PERSON } })
    await until(() => runOf(writer, id).summary.status === "waiting" ? true : undefined, "the waiting")
    await expect(host.switchProgram(id, b)).rejects.toThrow(/settle/)
    expect(runOf(writer, id).program).toBe("fake-a")
    expect(host.transcript(id)?.pendingRequests).toHaveLength(1)

    await host.respond(id, host.transcript(id)!.pendingRequests[0]!.requestId, { kind: "cancelled" })
    await until(() => runOf(writer, id).summary.status === "idle" ? true : undefined, "the settle")
    await host.prompt(id, { delivery: "queue", recall: null, message: "sleep forever" }, PERSON)
    await until(() => host.transcript(id)?.status === "running" ? true : undefined, "the running turn")
    await expect(host.switchProgram(id, b)).rejects.toThrow(/settle/)
    expect(runOf(writer, id).program).toBe("fake-a")
    await host.abort(id, "person")
    await host.rest(id, "person")
  })

  test("a target that never stands leaves the source record, child and history whole", async () => {
    const { host, writer } = await world()
    const a = namedFakeAgent("fake-a")
    const broken = { ...fakeAgent({ executable: process.execPath }), id: "fake-broken", command: () => ({ executable: process.execPath, args: ["-e", "process.exit(1)"] }) }
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Preserved", program: a }, "first attempt")
    const before = JSON.stringify({ program: runOf(writer, id).program, stateDir: runOf(writer, id).stateDir, epoch: runOf(writer, id).summary.epoch, launch: recordOf(writer, id)!.launch })
    await expect(host.switchProgram(id, broken)).rejects.toThrow()
    expect(JSON.stringify({ program: runOf(writer, id).program, stateDir: runOf(writer, id).stateDir, epoch: runOf(writer, id).summary.epoch, launch: recordOf(writer, id)!.launch })).toBe(before)
    expect(runOf(writer, id).handoff).toBeUndefined()
    expect(host.transcript(id)).toBeDefined()
    expect(said(host, id)).toContain("You said: first attempt")
    await host.rest(id, "person")
  })

  test("a pending handoff survives a reboot and is delivered once by the next prompt", async () => {
    const { host, writer, directory } = await world()
    const a = namedFakeAgent("fake-a")
    const b = namedFakeAgent("fake-b")
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Reboot", program: a }, "first attempt")
    await host.switchProgram(id, b)
    expect(runOf(writer, id).handoff?.lifecycle).toBe("pending")
    await host.stop()
    await writer.close()
    for (const entry of worlds.splice(0)) await entry.runtime.dispose()

    const rebooted = await rebootedWorld(directory)
    await rebooted.host.bootReconcile()
    await rebooted.host.revive(id, { by: "person", then: "continue", program: b })
    expect(runOf(rebooted.writer, id).handoff?.lifecycle).toBe("pending")
    expect(said(rebooted.host, id)).toContain("You said: first attempt")
    await settledTurn(rebooted.host, rebooted.writer, id, () => rebooted.host.prompt(id, { delivery: "queue", recall: null, message: "second attempt" }, PERSON), "second attempt")
    expect(runOf(rebooted.writer, id).handoff?.lifecycle).toBe("sent")
    const handed = readFileSync(fakeSessionFileOf(runOf(rebooted.writer, id).stateDir!), "utf8").trim().split("\n")[0]!
    expect(handed.match(/You said: first attempt/g)?.length).toBe(1)
    await rebooted.host.rest(id, "person")
  })

  test("an unconfirmed receipt keeps the lane closed rather than replaying the prefix", async () => {
    const { host, writer, directory } = await world()
    const a = namedFakeAgent("fake-a")
    const b = namedFakeAgent("fake-b")
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Uncertain", program: a }, "first attempt")
    await host.switchProgram(id, b)
    await host.stop()
    await writer.close()
    for (const entry of worlds.splice(0)) await entry.runtime.dispose()

    const rebooted = await rebootedWorld(directory)
    await rebooted.writer.writeIfChanged((document) => {
      let touched = false
      const next = { ...document, stations: document.stations.map((station) => ({ ...station, sessions: station.sessions.map((session) => {
        if (session.id !== id || session.run?.kind !== "conversation" || session.run.handoff === undefined) return session
        touched = true
        const handoff = { ...session.run.handoff, lifecycle: "sending" as const }
        return mapConversationRun(session, (run) => ({ ...run, handoff }))
      }) })) }
      return touched ? next : undefined
    })
    await rebooted.host.bootReconcile()
    await rebooted.host.revive(id, { by: "person", then: "continue", program: b })
    expect(runOf(rebooted.writer, id).handoff?.lifecycle).toBe("sending")
    await expect(rebooted.host.prompt(id, { delivery: "queue", recall: null, message: "second attempt" }, PERSON)).rejects.toThrow(/never confirmed it took it/)
    expect(runOf(rebooted.writer, id).handoff?.lifecycle).toBe("sending")
    expect(existsSync(fakeSessionFileOf(runOf(rebooted.writer, id).stateDir!))).toBe(false)
    await rebooted.host.rest(id, "person")
  })

  test("a first message its program refuses before a byte is written leaves the history to carry with the next one", async () => {
    const { host, writer, files } = await world()
    const a = namedFakeAgent("fake-a")
    const base = namedFakeAgent("fake-b")
    const b: AgentProgram = {
      ...base,
      transport: {
        ...base.transport,
        encode: (request, station) => {
          if (request.kind === "prompt" && (request.attachments ?? []).filter(file => file.mimeType.startsWith("image/")).length > 4) {
            throw new Error("A prompt can carry at most four images of at most 8 MiB each.")
          }
          return base.transport.encode(request, station)
        },
      },
    }
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Five pictures", program: a }, "first attempt")
    await host.switchProgram(id, b)
    expect(runOf(writer, id).handoff?.lifecycle).toBe("pending")
    const pictures = await Promise.all(Array.from({ length: 5 }, (_, index) =>
      uploadTestFile(files, { machine: "local", name: `shot-${String(index)}.png`, mimeType: "image/png", sizeBytes: 4, data: "UE5HIQ==", note: null })))
    await expect(host.prompt(id, { delivery: "queue", recall: null, message: "look at these", attachments: pictures }, PERSON)).rejects.toThrow(/refused its retained history: .*at most four images/)
    expect(runOf(writer, id).handoff?.lifecycle).toBe("pending")
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: null, message: "just words" }, PERSON), "just words")
    expect(runOf(writer, id).handoff?.lifecycle).toBe("sent")
    await host.rest(id, "person")
  })

  test("a history past the transcript's bounds switches whole: the oldest rows the lane cannot show are in the history file, and the note says so", async () => {
    const { host, writer } = await world()
    const a = namedFakeAgent("fake-a")
    const b = namedFakeAgent("fake-b")
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Long lane", program: a }, "first attempt")
    await host.rest(id, "person")
    const stateDir = runOf(writer, id).stateDir!
    const earlier = Array.from({ length: TRANSCRIPT_MAX_ROWS - 1 }, (_, index) => ({ item: { role: "user" as const, parts: [{ kind: "text" as const, text: `old row ${String(index).padStart(5, "0")}` }] } }))
    const prefix = await writeHandoffFiles(stateDir, earlier)
    await writer.write((document) => ({
      ...document,
      stations: document.stations.map((station) => ({
        ...station,
        sessions: station.sessions.map((session) => session.id === id
          ? mapConversationRun(session, (run) => ({ ...run, handoff: { lifecycle: "sent" as const, from: "fake-z", nonce: handoffNonce(TEST_IDS()), prefix } }))
          : session),
      })),
    }))
    await host.switchProgram(id, b)
    const run = runOf(writer, id)
    const shown = said(host, id)
    expect(shown).not.toContain("old row 00000")
    expect(shown).toContain("You said: first attempt")
    const note = await until(() => host.transcript(id)?.items.map((row) => row.item).find((item) => item.role === "note" && JSON.stringify(item).includes("beyond what this transcript shows")), "the switch note")
    const history = join(run.stateDir!, HANDOFF_HISTORY_FILE)
    expect(JSON.stringify(note)).toMatch(/The oldest \d+ entries are beyond what this transcript shows/)
    expect(JSON.stringify(note)).toContain(history)
    const text = readFileSync(history, "utf8")
    expect(text).toContain("old row 00000")
    expect(text).toContain(`old row ${String(TRANSCRIPT_MAX_ROWS - 2).padStart(5, "0")}`)
    expect(text).toContain("first attempt")
    await host.rest(id, "person")
  })

  test("switching back carries the whole display forward under the new source program", async () => {
    const { host, writer } = await world()
    const a = namedFakeAgent("fake-a")
    const b = namedFakeAgent("fake-b")
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Switchback", program: a }, "first attempt")
    await host.switchProgram(id, b)
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: null, message: "second attempt" }, PERSON), "second attempt")
    await host.switchProgram(id, a)
    const back = runOf(writer, id)
    expect(back.program).toBe("fake-a")
    expect(back.handoff?.from).toBe("fake-b")
    expect((await carriedText(writer, id))).toContain("first attempt")
    expect((await carriedText(writer, id))).toContain("second attempt")
    expect(said(host, id)).toContain("You said: first attempt")
    expect(said(host, id)).toContain("second attempt")
    await host.rest(id, "person")
  })

  test("mail sent while the program is being switched is refused as a busy program switching, not an untyped error (R-263)", async () => {
    const { host, writer } = await world()
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Switching mail", program: namedFakeAgent("fake-a") }, "first attempt")
    const base = namedFakeAgent("fake-b")
    let refusal: Promise<unknown> | undefined
    const target: AgentProgram = { ...base, command: input => {
      refusal ??= host.deliverMail(id, "mail mid-switch", "queue", "now").then(() => undefined, (error: unknown) => error)
      return base.command(input)
    } }
    await host.switchProgram(id, target)

    const refused = await refusal
    expect(isProgramBusy(refused)).toBe(true)
    expect(refused).toMatchObject({ sessionId: id, reason: "switching-program" })
    await host.rest(id, "person")
  })

  test("a same program switch is a no-op", async () => {
    const { host, writer } = await world()
    const a = namedFakeAgent("fake-a")
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Noop", program: a }, "first attempt")
    const before = JSON.stringify(runOf(writer, id))
    await host.switchProgram(id, a)
    expect(JSON.stringify(runOf(writer, id))).toBe(before)
    await host.rest(id, "person")
  })

  test("the target's live echo of the first message shows the person's words alone, before the turn settles", async () => {
    const { host, writer } = await world()
    const a = namedFakeAgent("fake-a")
    const b = namedFakeAgent("fake-b")
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Live echo", program: a }, "first attempt")
    await host.switchProgram(id, b)
    await host.prompt(id, { delivery: "queue", recall: null, message: "carry this, then sleep" }, PERSON)
    const users = (): string[] => (host.transcript(id)?.items ?? [])
      .filter(row => row.item.role === "user")
      .map(row => row.item.parts.map(part => part.kind === "text" ? part.text : "").join(""))
    await until(() => users().some(text => text.includes("carry this, then sleep")) ? true : undefined, "the live echo")
    expect(host.transcript(id)?.status).toBe("running")
    expect(users()).toEqual(["first attempt", "carry this, then sleep"])
    await host.rest(id, "person")
  })

  test("a switched target's handshake resume is durable across a reboot and returns its history on revive", async () => {
    const { host, writer, directory } = await world()
    const a = namedFakeAgent("fake-a")
    const b = resumedFakeAgent("fake-b")
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Durable", program: a }, "first attempt")
    await host.switchProgram(id, b)
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: null, message: "second attempt" }, PERSON), "second attempt")
    const switched = runOf(writer, id)
    const resume = switched.resume as { session?: unknown }
    expect(typeof resume.session).toBe("string")
    const session = resume.session
    if (typeof session !== "string") throw new Error("unreachable")
    expect(fakeSessionFileOf(switched.stateDir!, switched.resume)).toBe(session)

    await host.stop()
    await writer.close()
    for (const entry of worlds.splice(0)) await entry.runtime.dispose()
    const rebooted = await rebootedWorld(directory)
    await rebooted.host.bootReconcile()
    await rebooted.host.revive(id, { by: "person", then: "continue", program: b })
    await until(() => said(rebooted.host, id).includes("second attempt") ? true : undefined, "the revived target history")
    expect(runOf(rebooted.writer, id).resume).toEqual(switched.resume)
    await rebooted.host.rest(id, "person")
  })

  test("each stood-up incarnation notes its own process group, so the target's note outlives the source's", async () => {
    const { host, writer, directory } = await world()
    const a = namedFakeAgent("fake-a")
    const b = namedFakeAgent("fake-b")
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Ledger", program: a }, "first attempt")
    await until(() => ledgerNotes(directory).some(name => name.startsWith(`${id}-1-`)) ? true : undefined, "the source's note")
    await host.switchProgram(id, b)
    await until(() => ledgerNotes(directory).filter(name => name.startsWith(id)).length === 1 ? true : undefined, "the source note's background retirement")
    const after = ledgerNotes(directory).filter(name => name.startsWith(id))
    expect(after).toHaveLength(1)
    expect(after[0]!.startsWith(`${id}-2-`)).toBe(true)
    await host.rest(id, "person")
    await until(() => ledgerNotes(directory).some(name => name.startsWith(id)) ? undefined : true, "the target note's retirement")
  })

  test("a target that never stands leaves the source's process-group note for the next boot", async () => {
    const { host, writer, directory } = await world()
    const a = namedFakeAgent("fake-a")
    const broken = { ...fakeAgent({ executable: process.execPath }), id: "fake-broken", command: () => ({ executable: process.execPath, args: ["-e", "process.exit(1)"] }) }
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Kept", program: a }, "first attempt")
    await expect(host.switchProgram(id, broken)).rejects.toThrow()
    const notes = ledgerNotes(directory).filter(name => name.startsWith(id))
    expect(notes).toHaveLength(1)
    expect(notes[0]!.startsWith(`${id}-1-`)).toBe(true)
    await host.rest(id, "person")
  })

  test("a resting switched program reads its retained prefix exactly once across a reboot", async () => {
    const { host, writer, directory } = await world()
    const a = namedFakeAgent("fake-a")
    const b = namedFakeAgent("fake-b")
    const textsOf = (rows: readonly ConversationRow[]): string[] =>
      rows.flatMap(row => row.item.parts.flatMap(part => part.kind === "text" ? [part.text] : []))
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Resting", program: a }, "first attempt")
    await host.switchProgram(id, b)
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: null, message: "second attempt" }, PERSON), "second attempt")
    await host.switchProgram(id, a)
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: null, message: "third attempt" }, PERSON), "third attempt")
    await host.rest(id, "person")
    const resting = await host.readRestingTranscript(runOf(writer, id), a.transport)
    expect(textsOf(resting).filter(text => text === "first attempt")).toHaveLength(1)
    expect(textsOf(resting).filter(text => text === "second attempt")).toHaveLength(1)
    expect(textsOf(resting).filter(text => text === "third attempt")).toHaveLength(1)

    await host.stop()
    await writer.close()
    for (const entry of worlds.splice(0)) await entry.runtime.dispose()
    const rebooted = await rebootedWorld(directory)
    await rebooted.host.bootReconcile()
    const restored = await rebooted.host.readRestingTranscript(runOf(rebooted.writer, id), a.transport)
    expect(textsOf(restored).filter(text => text === "first attempt")).toHaveLength(1)
    expect(textsOf(restored).filter(text => text === "second attempt")).toHaveLength(1)
    expect(textsOf(restored).filter(text => text === "third attempt")).toHaveLength(1)
  })

  test("a switch with malformed or oversized target program files refuses before any target launch or source change", async () => {
    const { host, writer, directory } = await world()
    const a = namedFakeAgent("fake-a")
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Wordy", program: a }, "first attempt")
    const before = JSON.stringify(runOf(writer, id))
    const launchFiles = join(directory, "conversations", `${id}.launch-files`)
    const preparedBefore = readdirSync(launchFiles).sort()
    const malformedName = { ...namedFakeAgent("fake-b"), files: { "bad name!.mjs": "program" } }
    await expect(host.switchProgram(id, malformedName)).rejects.toThrow(/simple filenames and UTF-8 source strings/)
    const tooMany = { ...namedFakeAgent("fake-c"), files: Object.fromEntries(Array.from({ length: 17 }, (_, index) => [`file-${String(index)}.mjs`, "program"])) }
    await expect(host.switchProgram(id, tooMany)).rejects.toThrow(/simple filenames and UTF-8 source strings/)
    const tooBig = { ...namedFakeAgent("fake-d"), files: { "big.mjs": "x".repeat(256 * 1024 + 1) } }
    await expect(host.switchProgram(id, tooBig)).rejects.toThrow(/simple filenames and UTF-8 source strings/)
    expect(JSON.stringify(runOf(writer, id))).toBe(before)
    expect(readdirSync(launchFiles).sort()).toEqual(preparedBefore)
    expect(switchTargets(directory, id)).toEqual([])
    expect(said(host, id)).toContain("You said: first attempt")
    await host.rest(id, "person")
  })

  const receivingFakeAgent = (id: string) => {
    const base = fakeAgent({ executable: process.execPath })
    const received: Extract<Parameters<ChildTransport["encode"]>[0], { kind: "prompt" }>[] = []
    const transport = base.transport as ChildTransport
    const encode: ChildTransport["encode"] = (request, station) => {
      if (request.kind === "prompt") received.push(request)
      return transport.encode(request, station)
    }
    return { program: Object.freeze({ ...base, id, transport: { ...transport, encode } }), received }
  }

  test("a switch hands the images the person attached to the next program: the newest as images within one message's room, every one named by the file Tend keeps", async () => {
    const { host, writer, files } = await world()
    const a = picturedFakeAgent("fake-a")
    const { program: b, received } = receivingFakeAgent("fake-b")
    const upload = (name: string) => uploadTestFile(files, { machine: "local", name, mimeType: "image/png", sizeBytes: 4, data: "UE5HIQ==", note: null })
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Pictured", program: a })
    const earlier = [await upload("one.png"), await upload("two.png"), await upload("three.png")]
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: null, message: "look at these", attachments: earlier }, PERSON), "You said: look at these")
    const later = [await upload("four.png"), await upload("five.png")]
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: null, message: "and these", attachments: later }, PERSON), "You said: and these")
    const paths = await Promise.all([...earlier, ...later].map(file => files.resolve(file)))
    await host.switchProgram(id, b)
    const run = runOf(writer, id)
    expect(run.program).toBe("fake-b")
    expect(notesOf(host.transcript(id)?.items)).toEqual([
      "Switched from fake-a to fake-b. fake-b gets this conversation's earlier history with your next message. " +
        "The 5 images you attached go with your next message: as images while the message has room, and past that named by the file Tend keeps, which the program can open.",
    ])
    const own = await upload("mine.png")
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: null, message: "what changed?", attachments: [own] }, PERSON), "what changed?")
    const [first] = received.filter(request => request.message.includes("what changed?"))
    expect(first!.attachments!.map(attachment => attachment.name)).toEqual(["three.png", "four.png", "five.png", "mine.png"])
    for (const attachment of first!.attachments!) expect(attachment.base64).toBe("UE5HIQ==")
    expect(first!.attachments!.slice(0, 3).map(attachment => attachment.path)).toEqual(paths.slice(2))
    expect(first!.message).toContain(`- one.png (image/png, 4 bytes): ${paths[0]!}\n`)
    expect(first!.message).toContain(`- two.png (image/png, 4 bytes): ${paths[1]!}\n`)
    expect(first!.message).toContain(`- five.png (image/png, 4 bytes): ${paths[4]!} (attached to this message)`)
    expect(first!.message).not.toContain("mine.png")
    expect(first!.message).toContain("Attached to this message ahead of the person's own attachments: 3 of these images")
    expect(first!.message).toContain("[image image/png]")
    await host.rest(id, "person")
  })

  test("a plain switch's note says what moved and nothing else", async () => {
    const { host, writer } = await world()
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Plain", program: namedFakeAgent("fake-a") }, "first attempt")
    await host.switchProgram(id, namedFakeAgent("fake-b"))
    expect(notesOf(host.transcript(id)?.items)).toEqual([
      "Switched from fake-a to fake-b. fake-b gets this conversation's earlier history with your next message.",
    ])
    await host.rest(id, "person")
  })

  test("a switch carries a history past 4000 rows and 8 MiB whole: the document stays small, the next prompt is handed all of it, and a reboot reads every row once", async () => {
    const { host, writer, directory } = await world()
    const a = namedFakeAgent("fake-a")
    const b = namedFakeAgent("fake-b")
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Long", program: a })
    await host.rest(id, "person")
    seedFakeHistory(runOf(writer, id).stateDir!, 5_000, 1_800)
    await host.switchProgram(id, b, { source: a })
    const run = runOf(writer, id)
    expect(run.program).toBe("fake-b")
    expect(run.handoff?.prefix.rows).toBe(5_001)
    expect(run.handoff!.prefix.bytes).toBeGreaterThan(8 * 1024 * 1024)
    expect(statSync(join(directory, "state-document.json")).size).toBeLessThan(256 * 1024)
    const historyFile = join(run.stateDir!, "tend-history.md")
    const [note] = notesOf(host.transcript(id)?.items)
    expect(note).toBe(`Switched from fake-a to fake-b. fake-b gets this conversation's earlier history with your next message. The earlier history is long: the most recent part rides inline and all of it is in ${historyFile}, which fake-b can read.`)

    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: null, message: "after the long switch" }, PERSON), "after the long switch")
    const handed = handedOf(run.stateDir!)
    expect(handed).toContain(historyFile)
    expect(handed).toContain("answered 04999")
    expect(handed).not.toContain("asked 00000")
    const whole = readFileSync(historyFile, "utf8")
    expect(whole).toContain("asked 00000")
    expect(whole).toContain("answered 04999")

    await host.stop()
    await writer.close()
    for (const entry of worlds.splice(0)) await entry.runtime.dispose()
    const rebooted = await rebootedWorld(directory)
    await rebooted.host.bootReconcile()
    const restored = await rebooted.host.readRestingTranscript(runOf(rebooted.writer, id), b.transport)
    const texts = restored.flatMap(row => row.item.parts.flatMap(part => part.kind === "text" ? [part.text] : []))
    expect(texts.filter(text => text.startsWith("asked 00000 "))).toHaveLength(1)
    expect(texts.filter(text => text.startsWith("answered 04999 "))).toHaveLength(1)
    expect(texts.filter(text => text === "after the long switch")).toHaveLength(1)
  })

  test("a switched conversation whose resting transcript outgrew one read keeps its carried rows first and puts the unread note after them", async () => {
    const { host, writer } = await world()
    const a = namedFakeAgent("fake-a")
    const b = namedFakeAgent("fake-b")
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Carried", program: a })
    await host.rest(id, "person")
    seedFakeHistory(runOf(writer, id).stateDir!, 4, 4)
    await host.switchProgram(id, b, { source: a })
    await host.rest(id, "person")
    const run = runOf(writer, id)
    const carried = run.handoff!.prefix.rows
    seedFakeHistory(run.stateDir!, 70, 1_000_000)

    const rows = await host.readRestingTranscript(run, b.transport)
    const texts = (index: number) => rows[index]!.item.parts.flatMap(part => part.kind === "text" ? [part.text] : [])
    expect(rows[carried]!.item.role).toBe("note")
    expect(JSON.stringify(rows[carried]!.item)).toContain("is longer than one read admits")
    expect(rows.slice(0, carried).some(row => row.item.role === "note" && JSON.stringify(row.item).includes("is longer than one read admits"))).toBe(false)
    expect(texts(carried + 1)[0]).toContain("answered")
  }, 60_000)

  test("a source transcript past the 50,000-row read bound switches with its most recent rows and a note naming what was not read and the file that holds it", async () => {
    const { host, writer } = await world()
    const a = namedFakeAgent("fake-a")
    const b = namedFakeAgent("fake-b")
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Past the bound", program: a })
    await host.rest(id, "person")
    const sourceDir = runOf(writer, id).stateDir!
    seedFakeHistory(sourceDir, TRANSCRIPT_MAX_ROWS + 10, 4)
    await host.switchProgram(id, b, { source: a })
    const run = runOf(writer, id)
    expect(run.program).toBe("fake-b")
    const historyFile = join(run.stateDir!, "tend-history.md")
    const [note] = notesOf(host.transcript(id)?.items)
    expect(note).toContain("Switched from fake-a to fake-b.")
    expect(note).toContain(`The source's history is longer than one read admits (50,000 entries or 64 MiB): its oldest 10 entries could not be read and are not carried; all of it is still in ${resolve(fakeSessionFileOf(sourceDir))}.`)
    expect(note).toContain(`The oldest 1 entry is beyond what this transcript shows`)
    const whole = readFileSync(historyFile, "utf8")
    expect(whole).not.toContain("asked 00000 ")
    expect(whole).toContain("asked 00010 ")
    expect(whole).toContain(`answered ${String(TRANSCRIPT_MAX_ROWS + 9).padStart(5, "0")} `)
    await host.rest(id, "person")
  })

  test("a resting conversation switches: its history is carried, the target stands, and the record is alive on the new program", async () => {
    const { host, writer } = await world()
    const a = namedFakeAgent("fake-a")
    const b = namedFakeAgent("fake-b")
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Resting switch", program: a }, "first attempt")
    await host.rest(id, "person")
    expect(recordOf(writer, id)!.alive).toBe(false)
    const epoch = runOf(writer, id).summary.epoch
    await host.switchProgram(id, b, { source: a })
    const run = runOf(writer, id)
    expect(recordOf(writer, id)!.alive).toBe(true)
    expect(run.program).toBe("fake-b")
    expect(run.summary.epoch).toBe(epoch + 1)
    expect(run.rest.kind).toBe("none")
    expect(await carriedText(writer, id)).toContain("first attempt")
    expect(host.transcript(id)?.status).toBe("idle")
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: null, message: "second attempt" }, PERSON), "second attempt")
    expect(handedOf(run.stateDir!)).toContain("You said: first attempt")
    await host.rest(id, "person")
  })

  test("a graceful stop stamps a switched conversation; the next boot leaves it released, and waking it lands on the target with its handoff still pending (C6)", async () => {
    const { host, writer, directory } = await world()
    const a = namedFakeAgent("fake-a")
    const b = namedFakeAgent("fake-b")
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Graceful", program: a }, "first attempt")
    await host.switchProgram(id, b)
    await host.stop()
    expect(runOf(writer, id).rest.kind).toBe("released")
    expect(recordOf(writer, id)!.alive).toBe(false)
    await writer.close()
    for (const entry of worlds.splice(0)) await entry.runtime.dispose()

    const rebooted = await rebootedWorld(directory)
    await rebooted.host.bootReconcile()
    const swept = await reviveRestedByDaemon({
      document: rebooted.writer.current(), stands: standsIn(() => rebooted.writer.current(), "local"),
      machineId: "local",
      revive: (session) => rebooted.host.revive(session, { by: "person", then: "continue", program: b }),
      stopped: () => false,
      gapMs: 0,
      clock: testClock({ startsAt: 0 }),
    })
    expect(swept).toEqual({ attempted: [], failed: [] })
    expect(runOf(rebooted.writer, id).rest.kind).toBe("released")
    await rebooted.host.revive(id, { by: "person", then: "continue", program: b })
    const revived = runOf(rebooted.writer, id)
    expect(revived.program).toBe("fake-b")
    expect(revived.handoff?.lifecycle).toBe("pending")
    expect(revived.rest.kind).toBe("none")
    await settledTurn(rebooted.host, rebooted.writer, id, () => rebooted.host.prompt(id, { delivery: "queue", recall: null, message: "after the boot" }, PERSON), "after the boot")
    expect(runOf(rebooted.writer, id).handoff?.lifecycle).toBe("sent")
    expect(handedOf(revived.stateDir!).match(/You said: first attempt/g)?.length).toBe(1)
    await rebooted.host.rest(id, "person")
  })

  test("a target whose command or root capture throws is abandoned without touching the source", async () => {
    const { host, writer, directory } = await world()
    const a = namedFakeAgent("fake-a")
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Cleanup", program: a }, "first attempt")
    const before = JSON.stringify(runOf(writer, id))
    const throwing = { ...fakeAgent({ executable: process.execPath }), id: "fake-throw", command: () => { throw new Error("command refused") } }
    await expect(host.switchProgram(id, throwing)).rejects.toThrow(/command refused/)
    expect(JSON.stringify(runOf(writer, id))).toBe(before)
    expect(host.transcript(id)).toBeDefined()
    expect(switchTargets(directory, id)).toEqual([])
    const badRoots = { ...fakeAgent({ executable: process.execPath }), id: "fake-roots", transcriptRoots: () => { throw new Error("root capture refused") } }
    await expect(host.switchProgram(id, badRoots)).rejects.toThrow(/root capture refused/)
    expect(JSON.stringify(runOf(writer, id))).toBe(before)
    expect(switchTargets(directory, id)).toEqual([])
    await host.rest(id, "person")
  })

  test("an opaque program id with a path separator cannot name the target directory or escape the store", async () => {
    const { host, writer, directory } = await world()
    const a = namedFakeAgent("fake-a")
    const target = namedFakeAgent("custom/provider")
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Opaque", program: a }, "first attempt")
    const sourceDir = runOf(writer, id).stateDir!
    const conversations = join(directory, "conversations")

    await host.switchProgram(id, target)

    const run = runOf(writer, id)
    expect(run.program).toBe("custom/provider")
    expect(run.stateDir).toBeDefined()
    expect(dirname(run.stateDir!)).toBe(conversations)
    expect(run.stateDir).not.toBe(sourceDir)
    expect(existsSync(join(conversations, "custom"))).toBe(false)
    expect(existsSync(sourceDir)).toBe(true)
    expect(said(host, id)).toContain("You said: first attempt")
    await host.rest(id, "person")
  })

  test("an uncertain commit fences the session, closes both children and preserves both directories", async () => {
    const { host, writer, directory, faults } = await world()
    const a = namedFakeAgent("fake-a")
    const b = namedFakeAgent("fake-b")
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Uncertain", program: a }, "first attempt")
    const original = writer.write.bind(writer)
    faults.write = async (build) => {
      const candidate = build(writer.current())
      const isSwitchingToTarget = candidate.stations.some(station => station.sessions.some(session => session.id === id && session.run?.kind === "conversation" && session.run.program === "fake-b"))
      if (isSwitchingToTarget) throw new OwnerFileCommitUncertainError("/state/conversations", new Error("fsync refused"))
      return original(build)
    }
    await expect(host.switchProgram(id, b)).rejects.toThrow(/not be confirmed/)
    delete faults.write
    expect(host.transcript(id)).toBeUndefined()
    await expect(host.prompt(id, { delivery: "queue", recall: null, message: "after" }, PERSON)).rejects.toThrow(/resting/)
    expect(runOf(writer, id).program).toBe("fake-a")
    expect(existsSync(runOf(writer, id).stateDir!)).toBe(true)
    expect(switchTargets(directory, id).length).toBeGreaterThan(0)
  })

  test("a switch refuses when the record moved to another station while the target stood", async () => {
    const { host, writer, faults } = await world()
    const a = namedFakeAgent("fake-a")
    const b = namedFakeAgent("fake-b")
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Moved", program: a }, "first attempt")
    await writer.write(document => ({
      ...document,
      stations: [...document.stations, { id: "planner", title: "Planner", updatedRevision: 0, draw: null, view: null, conditions: [], sessions: [] }],
    }))
    const original = writer.write.bind(writer)
    let hasMoved = false
    faults.write = async (build) => {
      if (!hasMoved) {
        hasMoved = true
        const record = recordOf(writer, id)!
        await original(document => ({
          ...document,
          stations: document.stations.map(station => {
            if (station.id === "workers") return { ...station, sessions: station.sessions.filter(session => session.id !== id) }
            if (station.id === "planner") return { ...station, sessions: [...station.sessions, record] }
            return station
          }),
        }))
      }
      return original(build)
    }
    await expect(host.switchProgram(id, b)).rejects.toThrow(/another station|changed mid-switch/)
    delete faults.write
    const owner = writer.current().stations.find(station => station.sessions.some(session => session.id === id))
    expect(owner?.id).toBe("planner")
    expect(runOf(writer, id).program).toBe("fake-a")
    expect(host.transcript(id)).toBeDefined()
    await host.rest(id, "person")
  })

  test("a fork transfers the complete pre-selection history, drafts the selected line and waits for a prompt", async () => {
    const { host, writer } = await world()
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Brancher", program: fakeProgram }, "first attempt")
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: null, message: "second attempt" }, PERSON), "You said: second attempt")
    const point = host.transcript(id)!.items.find(row => row.item.role === "user" && row.cursor !== undefined && JSON.stringify(row.item).includes("second attempt"))!
    const before = JSON.stringify(runOf(writer, id))
    const forked = await host.fork(id, point.cursor!, { program: fakeProgram })
    const created = runOf(writer, forked.id!)
    expect(created.draft).toBe("second attempt")
    expect(created.handoff?.lifecycle).toBe("pending")
    expect((await carriedText(writer, forked.id!))).toContain("first attempt")
    expect((await carriedText(writer, forked.id!))).not.toContain("second attempt")
    expect(said(host, forked.id!)).not.toContain("second attempt")
    expect(JSON.stringify(runOf(writer, id))).toBe(before)
    await host.rest(forked.id!, "person")
    await host.rest(id, "person")
  })

  test("a fork keeps the images the person attached for the branch, and hands them to its first message", async () => {
    const { host, writer, files } = await world()
    const a = picturedFakeAgent("fake-a")
    const { program: branchProgram, received } = receivingFakeAgent("fake-a")
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Pictured branch", program: a })
    const picture = await uploadTestFile(files, { machine: "local", name: "shot.png", mimeType: "image/png", sizeBytes: 4, data: "UE5HIQ==", note: null })
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: null, message: "look", attachments: [picture] }, PERSON), "You said: look")
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: null, message: "second attempt" }, PERSON), "You said: second attempt")
    const path = await files.resolve(picture)
    const point = host.transcript(id)!.items.find(row => row.item.role === "user" && JSON.stringify(row.item).includes("second attempt"))!
    const forked = await host.fork(id, point.cursor!, { program: branchProgram })
    expect(notesOf(host.transcript(forked.id!)?.items)).toEqual([
      "fake-a gets this branch's earlier history with your next message. The 1 image you attached goes with your next message: as images while the message has room, and past that named by the file Tend keeps, which the program can open.",
    ])
    await host.rest(id, "person")
    expect((await files.claimedBy(forked.id!)).map(entry => entry.path)).toEqual([path])
    await settledTurn(host, writer, forked.id!, () => host.prompt(forked.id!, { delivery: "queue", recall: null, message: "second attempt" }, PERSON), "second attempt")
    const [first] = received.filter(request => request.message.includes("second attempt"))
    expect(first!.attachments!.map(attachment => [attachment.name, attachment.path, attachment.base64])).toEqual([["shot.png", path, "UE5HIQ=="]])
    await host.rest(forked.id!, "person")
  })

  test("a fork of a history with images and past 8 MiB opens the new lane with the stand-ins and the note", async () => {
    const { host, writer } = await world()
    const a = namedFakeAgent("fake-a")
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Long branch", program: a })
    await host.rest(id, "person")
    const sourceDir = runOf(writer, id).stateDir!
    seedFakeHistory(sourceDir, 5_000, 1_800, 1_000)
    const forked = await host.fork(id, "4999", { program: a })
    expect(forked.text.startsWith("asked 04998 ")).toBe(true)
    const branch = runOf(writer, forked.id!)
    expect(branch.handoff?.prefix.rows).toBe(4_999)
    expect(branch.handoff!.prefix.bytes).toBeGreaterThan(8 * 1024 * 1024)
    const historyFile = join(branch.stateDir!, "tend-history.md")
    expect(notesOf(host.transcript(forked.id!)?.items)).toEqual([
      `fake-a gets this branch's earlier history with your next message. 3 earlier images you attached are no longer kept by Tend and are carried by type only. The earlier history is long: the most recent part rides inline and all of it is in ${historyFile}, which fake-a can read.`,
    ])
    const whole = readFileSync(historyFile, "utf8")
    expect(whole.match(/\[image image\/png\]/g)?.length).toBe(3)
    expect(whole).toContain("answered 04997 ")
    expect(whole).not.toContain("asked 04998 ")
    await settledTurn(host, writer, forked.id!, () => host.prompt(forked.id!, { delivery: "queue", recall: null, message: "branch here" }, PERSON), "branch here")
    expect(handedOf(branch.stateDir!)).toContain(historyFile)
    await host.rest(forked.id!, "person")
    await host.rest(id, "person")
  })

  test("a resting source forks from its resting read and stays resting", async () => {
    const { host, writer } = await world()
    const a = namedFakeAgent("fake-a")
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Resting branch", program: a }, "first attempt")
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: null, message: "second attempt" }, PERSON), "You said: second attempt")
    await host.rest(id, "person")
    const before = JSON.stringify(recordOf(writer, id))
    const rows = await host.readRestingTranscript(runOf(writer, id), a.transport)
    const point = rows.find(row => row.item.role === "user" && JSON.stringify(row.item).includes("second attempt"))!
    const forked = await host.fork(id, point.cursor!, { program: a })
    expect(forked.text).toBe("second attempt")
    expect(JSON.stringify(recordOf(writer, id))).toBe(before)
    expect(host.transcript(id)).toBeUndefined()
    const carried = await carriedText(writer, forked.id!)
    expect(carried).toContain("You said: first attempt")
    expect(carried).not.toContain("second attempt")
    expect(runOf(writer, forked.id!).draft).toBe("second attempt")
    expect(host.transcript(forked.id!)?.status).toBe("idle")
    await host.rest(forked.id!, "person")
    await host.rest(id, "person")
  })

  test("mail that arrives while a compaction runs waits for it, then is spoken", async () => {
    const { host } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Mail gate", program: slowCompactProgram, prompt: { message: "hello", voice: PERSON } })
    await until(() => host.transcript(id)?.status === "idle" ? true : undefined, "the initial settle")
    const compact = host.configure(id, { setting: "compact", value: null })
    await until(() => host.transcript(id)?.busy === "compacting" ? true : undefined, "the busy word")
    const { spoken } = await host.deliverMail(id, "queued mail", "queue", "now")
    expect(host.transcript(id)?.queue).toEqual([{ delivery: "queue", message: "queued mail" }])
    expect(said(host, id)).not.toContain("You said: queued mail")
    await compact
    await spoken
    await until(() => said(host, id).includes("You said: queued mail") ? true : undefined, "the held mail's turn")
  })
})
