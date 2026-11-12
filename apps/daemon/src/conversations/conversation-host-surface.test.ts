import { uploadTestFile } from "../test-support/machine-file-uploads"
import { plentyOfMemory } from "../test-support/memory"
import { createSessionFiles, launchedFolderOf, nodeSessionFilesIo } from "../sessions/session-files"
import { testIds } from "../test-support/ids"
import { unlinkSessionInDocument } from "../sessions/session-boards"
import { createSessionHost } from "../sessions/session-host"
import { openSessionGrantStore } from "../sessions/grant-store"
import { buildProcedures } from "../transport/procedures"
import { afterEach, describe, expect, test } from "bun:test"
import { chmod, writeFile } from "node:fs/promises"
import { createHash } from "node:crypto"
import { existsSync, linkSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { openStateWriter, type StateWriter } from "../state/state-writer"
import { createDurableDocument } from "../state/durable-document"
import { OwnerFileCommitUncertainError, writeOwnerFile } from "../state/owner-file"
import { isConfiguredAgentSession, mapConversationRun, type SessionRecord, type StateDocument } from "../state/state-document"
import { MAIL_DELIVERY_HEADER, spokenTurnKey } from "../../../../packages/protocol/src/conversation-pages"
import { CONVERSATION_DRAFT_MAX_BYTES, type AgentProgram } from "../../../../packages/tend/src/index"
import { piTransport } from "../../../../packages/tend/src/agents"
import { fakeAgent, fakeSessionFileOf } from "../../../../packages/tend/src/testing"
import { PERSON, spokenByStation, createConversationHost, type AgentProgramSpawn, type ConversationStreamLine } from "./conversation-host"
import { contextPercentOf, summarizeConversation, textOfItem, type ConversationRow } from "./conversation-state"
import { processGroupLedger } from "./process-groups"
import { reviveRestedByDaemon, standsIn } from "../bootstrap/boot-revive"
import { alive, spawnDetachedGroup } from "./test-support/detached-group"
import { realClock, realTimers } from "../runtime/timers"
import { until } from "./test-support/waits"
import { testClock } from "../../../../packages/protocol/src/test-clock"
import { TEST_LAUNCH_ENVIRONMENT } from "../test-support/launch-environment"
import { launchEnvironmentOf } from "../runtime/launch-environment"
import {
  TEST_IDS,
  nextKey,
  FAKE_PI,
  piProgram,
  fakeProgram,
  longCompactProgram,
  handDrivenPiChild,
  controlledPiChild,
  PRESENT,
  controlledProgram,
  FROM_WORKERS,
  heldCompactProgram,
  TEST_ENVIRONMENT,
  fixtureDirectory,
  worlds,
  world,
  HOST_BOOT,
  rebootedWorld,
  recordOf,
  runOf,
  carriedText,
  settledTurn,
  spawnSettled,
  said,
  HELD_LEAD,
  heldBlock,
  userTexts,
  rows,
  rawLaunchOf,
  detachedGroups,
  cleanUpConversationWorlds,
} from "./test-support/conversation-host-world"

afterEach(cleanUpConversationWorlds)

describe("the conversation host", () => {
  test("a new conversation's identity comes from its injected id source", async () => {
    const { host } = await world({ randomId: testIds(700) })
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Controlled identity", program: fakeProgram })
    expect(id).toBe("sess-000002bd-0000")
    expect(host.transcript(id)?.status).toBe("idle")
  })

  test("planned update admits an alive idle conversation and fences new provider work until released", async () => {
    const { host } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Idle", program: fakeProgram })
    expect(host.transcript(id)?.status).toBe("idle")
    const release = await host.prepareUpdate(new AbortController().signal, 0)
    await expect(host.prompt(id, { delivery: "queue", recall: null, message: "new turn" }, PERSON)).rejects.toThrow(/waiting to install an update/)
    await expect(host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "New", program: fakeProgram })).rejects.toThrow(/waiting to install an update/)
    expect(release.close()).toBe(false)
    await host.prompt(id, { delivery: "queue", recall: null, message: "new turn" }, PERSON)
  })

  test("planned update waits for an active turn and releases the fence on refusal", async () => {
    const { host } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Active", program: fakeProgram, prompt: { message: "ask me", voice: PERSON } })
    const request = await until(() => host.transcript(id)?.pendingRequests[0], "active request")
    await expect(host.prepareUpdate(new AbortController().signal, 0)).rejects.toThrow(/active conversation has not settled/)
    await host.prompt(id, { recall: null, message: "queued after refusal", delivery: "queue" }, PERSON)
    const waiting = host.prepareUpdate(new AbortController().signal, 5_000)
    await expect(host.prompt(id, { delivery: "queue", recall: null, message: "new turn" }, PERSON)).rejects.toThrow(/waiting to install an update/)
    await host.respond(id, request.requestId, { kind: "choice", value: "yes" })
    const release = await waiting
    expect(host.transcript(id)?.status).toBe("idle")
    expect(release.close()).toBe(false)
  })

  test("a committed update keeps admission closed until daemon shutdown", async () => {
    const { host } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Idle", program: fakeProgram })
    const hold = await host.prepareUpdate(new AbortController().signal, 0)
    host.commitUpdate(hold.lease)
    expect(hold.close()).toBe(true)
    await expect(host.prompt(id, { delivery: "queue", recall: null, message: "after package replacement" }, PERSON)).rejects.toThrow(/waiting to install an update/)
    await host.stop()
  })

  test("a forced update fences new starts during a turn and records only that turn as interrupted", async () => {
    const { host, writer, directory } = await world()
    const { id: idle } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Idle", program: fakeProgram })
    const { id: active } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Active", program: fakeProgram, prompt: { message: "sleep", voice: PERSON } })
    await until(() => runOf(writer, active).summary.status === "running" ? true : undefined, "active turn")

    const hold = await host.prepareForcedUpdate(new AbortController().signal)
    await expect(host.prompt(idle, { delivery: "queue", recall: null, message: "must not start" }, PERSON)).rejects.toThrow(/waiting to install an update/)
    await expect(host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Must not start", program: fakeProgram })).rejects.toThrow(/waiting to install an update/)
    expect(host.transcript(active)?.status).toBe("running")
    await host.stop()
    expect(runOf(writer, idle).interruptedTurn).toBeUndefined()
    expect(runOf(writer, active).interruptedTurn).toMatchObject({ kind: "shutdown", epoch: 1 })
    expect(hold.close()).toBe(false)

    await writer.close()
    for (const entry of worlds.splice(0)) await entry.runtime.dispose()
    const rebooted = await rebootedWorld(directory)
    await rebooted.host.bootReconcile()
    await reviveRestedByDaemon({
      document: rebooted.writer.current(), stands: standsIn(() => rebooted.writer.current(), "local"), machineId: "local",
      revive: id => rebooted.host.revive(id, { by: "person", then: "continue", program: fakeProgram }),
      stopped: () => false, concurrency: 1, gapMs: 0, clock: testClock({ startsAt: 0 }),
    })
    await until(() => said(rebooted.host, active).includes("You said: Continue the interrupted work.") ? true : undefined, "the interrupted turn continued")
    expect(runOf(rebooted.writer, active).interruptedTurn).toBeUndefined()
  })

  test("releasing a forced update after failed stop resumes admission", async () => {
    const { host } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Idle", program: fakeProgram })
    const hold = await host.prepareForcedUpdate(new AbortController().signal)
    await expect(host.prompt(id, { delivery: "queue", recall: null, message: "fenced" }, PERSON)).rejects.toThrow(/waiting to install an update/)
    expect(hold.close()).toBe(false)
    expect(host.leaseOpen()).toBe(false)
    await host.prompt(id, { delivery: "queue", recall: null, message: "after failed stop" }, PERSON)
  })

  test("a committed forced update keeps admission closed so its close drains the daemon", async () => {
    const { host } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Idle", program: fakeProgram })
    const hold = await host.prepareForcedUpdate(new AbortController().signal)
    host.commitUpdate(hold.lease)
    expect(hold.close()).toBe(true)
    expect(host.leaseOpen()).toBe(true)
    await expect(host.prompt(id, { delivery: "queue", recall: null, message: "after the switch" }, PERSON)).rejects.toThrow(/waiting to install an update/)
    await host.stop()
  })

  test("an update that waits for idle takes no lease while a turn runs and takes it the moment the turn ends", async () => {
    const { host } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Active", program: fakeProgram, prompt: { message: "ask me", voice: PERSON } })
    const request = await until(() => host.transcript(id)?.pendingRequests[0], "active request")
    expect(host.activeForUpdate()).toBe(1)
    expect(host.holdIfIdle()).toBeUndefined()
    expect(host.leaseOpen()).toBe(false)
    await host.prompt(id, { delivery: "queue", recall: null, message: "sent while the update waits" }, PERSON)
    expect(host.holdIfIdle()).toBeUndefined()
    expect(host.leaseOpen()).toBe(false)
    await host.respond(id, request.requestId, { kind: "choice", value: "yes" })
    const hold = await until(() => host.holdIfIdle(), "the idle lease")
    expect(host.activeForUpdate()).toBe(0)
    expect(host.leaseOpen()).toBe(true)
    expect(said(host, id)).toContain("sent while the update waits")
    await expect(host.prompt(id, { delivery: "queue", recall: null, message: "after the lease" }, PERSON)).rejects.toThrow(/waiting to install an update/)
    expect(hold.close()).toBe(false)
    expect(host.leaseOpen()).toBe(false)
  })

  test("an ask the program times out wears its deadline and closes when the deadline passes", async () => {
    const clock = testClock({ startsAt: 0 })
    const { host } = await world({ hostTimers: clock.timers, hostClock: clock })
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Asked", program: fakeProgram, prompt: { message: "ask me", voice: PERSON } })
    const request = await until(() => host.transcript(id)?.pendingRequests[0], "active request")
    expect(request).toMatchObject({ timeoutMs: 30_000, expiresAt: new Date(clock.now() + 30_000).toISOString() })
    await clock.advance(29_999)
    expect(host.transcript(id)?.pendingRequests).toHaveLength(1)
    await clock.advance(1)
    await until(() => host.transcript(id)?.pendingRequests.length === 0 || undefined, "the ask closed")
  })

  test("an update that waits for idle takes no lease while another hold stands and takes it once that hold is released", async () => {
    const { host } = await world()
    const forced = await host.prepareForcedUpdate(new AbortController().signal)
    expect(host.holdIfIdle()).toBeUndefined()
    expect(forced.close()).toBe(false)
    const hold = host.holdIfIdle()
    expect(hold).toBeDefined()
    expect(host.leaseOpen()).toBe(true)
    expect(hold!.close()).toBe(false)
    expect(host.leaseOpen()).toBe(false)
  })

  test("a caller that leaves during the wait releases prompt admission", async () => {
    const { host } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Active", program: fakeProgram, prompt: { message: "ask me", voice: PERSON } })
    await until(() => host.transcript(id)?.pendingRequests[0], "active request")
    const caller = new AbortController()
    const waiting = host.prepareUpdate(caller.signal, 5_000)
    await expect(host.prompt(id, { delivery: "queue", recall: null, message: "fenced" }, PERSON)).rejects.toThrow(/waiting to install an update/)
    caller.abort()
    await expect(waiting).rejects.toThrow(/request ended/)
    await host.prompt(id, { recall: null, message: "accepted", delivery: "queue" }, PERSON)
  })

  test("spawn records an optional subtitle and leaves omission absent", async () => {
    const { host, writer } = await world()
    const named = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Named", subtitle: "Quieter line", program: fakeProgram })
    const plain = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Plain", program: fakeProgram })
    expect(recordOf(writer, named.id)).toMatchObject({ displayName: "Named", subtitle: "Quieter line" })
    expect(recordOf(writer, plain.id)).not.toHaveProperty("subtitle")
    await expect(host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Bad", subtitle: null as never, program: fakeProgram })).rejects.toThrow(/subtitle/)
  })

  test("a conversation spawned on a subject records its refs; omission is absent", async () => {
    const { host, writer } = await world()
    const onTicket = { kind: "ticket", id: "TEN-12", target: { station: "backlog", desk: "TEN-12" } }
    const named = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Builder", refs: [onTicket], program: fakeProgram })
    const plain = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Plain", program: fakeProgram })
    expect(recordOf(writer, named.id)).toMatchObject({ refs: [onTicket] })
    expect(recordOf(writer, plain.id)).not.toHaveProperty("refs")
    await expect(host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Bad", refs: "TEN-12" as never, program: fakeProgram })).rejects.toThrow(/refs/)
  })

  test("a program without a transport cannot host a conversation, and says so before anything is written", async () => {
    const { host, writer, directory } = await world()
    const { transport: _none, ...bare } = fakeProgram
    await expect(host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Wordless", program: bare as never })).rejects.toThrow(/ChildTransport/)
    expect(writer.current().stations[0]?.sessions).toEqual([])
    expect(existsSync(join(directory, "conversations"))).toBe(false)
  })

  test("shutdown has one joined drain and refuses writes to a resting conversation", async () => {
    const { host, writer } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Closed owner", program: fakeProgram })
    await host.rest(id, "person")
    const first = host.stop(), second = host.stop()
    await Promise.all([first, second])
    expect(second).toBe(first)
    const revision = writer.current().revision
    await expect(host.draft(id, "too late")).rejects.toThrow(/stopping|closed/i)
    expect(writer.current().revision).toBe(revision)
  })

  test("follow-up mode queues during a held turn and starts normally once idle", async () => {
    const { host } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Atomic queue", program: fakeProgram, prompt: { message: "ask me", voice: PERSON } })
    const request = await until(() => host.transcript(id)?.pendingRequests[0], "confirmation")
    await host.prompt(id, { recall: null, message: "queued answer", delivery: "queue" }, PERSON)
    expect(said(host, id)).not.toContain("You said: queued answer")
    expect(host.transcript(id)?.queue).toEqual([{ delivery: "queue", message: "queued answer" }])
    await host.respond(id, request.requestId, { kind: "choice", value: "yes" })
    await until(() => said(host, id).includes("You said: queued answer") ? true : undefined, "queued execution")
    await host.prompt(id, { recall: null, message: "idle follow-up", delivery: "queue" }, PERSON)
    await until(() => said(host, id).includes("You said: idle follow-up") ? true : undefined, "idle execution")
  })

  test("pi's prompt declaration is no row, live or reconciled; a loadout change is one note", async () => {
    const { host } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Retooled", program: fakeProgram, prompt: { message: "hello", voice: PERSON } })
    await until(() => said(host, id).includes("You said: hello") ? true : undefined, "first turn")
    await host.prompt(id, { delivery: "queue", recall: null, message: "retool and go" }, PERSON)
    const notes = await until(() => {
      const transcript = host.transcript(id)
      if (transcript?.status !== "idle" || !said(host, id).includes("You said: retool and go")) return undefined
      return transcript.items.filter(row => row.item.role === "note").map(row => row.item.parts)
    }, "retooled turn")
    expect(notes).toEqual([[{ kind: "note", note: "system", text: "Tools changed: added grep; removed write. Prompt changed: updated skills." }]])
    expect(said(host, id)).not.toContain("You are fake-pi")
  })

  test("a picture rides a follow-up queued during a held turn (CH-08)", async () => {
    const { host, files } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Picture queue", program: fakeProgram, prompt: { message: "ask me", voice: PERSON } })
    const request = await until(() => host.transcript(id)?.pendingRequests[0], "confirmation")
    const picture = await uploadTestFile(files, { machine: "local", name: "shot.png", mimeType: "image/png", sizeBytes: 4, data: "UE5HIQ==", note: null })
    await host.prompt(id, { recall: null, message: "queued with a picture", delivery: "queue", attachments: [picture] }, PERSON)
    expect(said(host, id)).not.toContain("queued with a picture")
    await host.respond(id, request.requestId, { kind: "choice", value: "yes" })
    const played = await until(() => {
      const text = said(host, id)
      return text.includes("You said: queued with a picture") ? text : undefined
    }, "queued execution")
    expect(played).toContain('"mimeType":"image/png"')
  })

  test("the turn's end delivers every queued message together as one turn, files and all", async () => {
    const { host, files } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Together", program: fakeProgram, prompt: { message: "ask me", voice: PERSON } })
    const request = await until(() => host.transcript(id)?.pendingRequests[0], "confirmation")
    const picture = await uploadTestFile(files, { machine: "local", name: "shot.png", mimeType: "image/png", sizeBytes: 4, data: "UE5HIQ==", note: null })
    await host.prompt(id, { recall: null, message: "first", delivery: "queue" }, PERSON)
    await host.prompt(id, { recall: null, message: "second", delivery: "queue", attachments: [picture] }, PERSON)
    await host.respond(id, request.requestId, { kind: "choice", value: "yes" })
    await until(() => host.transcript(id)?.status === "idle" && said(host, id).includes("second") ? true : undefined, "the joined turn")
    const users = host.transcript(id)!.items.filter(row => row.item.role === "user")
    expect(users.map(row => textOfItem(row.item))).toEqual(["ask me", [HELD_LEAD, heldBlock("from the user", "first"), heldBlock("from the user", "second")].join("\n\n")])
    expect(JSON.stringify(users[1]!.item)).toContain('"mimeType":"image/png"')
    expect(host.transcript(id)?.queue).toEqual([])
  })

  test("queued words too long together to stay inline split at a message boundary, and only one long message becomes an attachment", async () => {
    const { host } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Long together", program: fakeProgram, prompt: { message: "ask me", voice: PERSON } })
    const request = await until(() => host.transcript(id)?.pendingRequests[0], "confirmation")
    const first = "a".repeat(10_000), second = "b".repeat(10_000), third = "c".repeat(20_000)
    await host.prompt(id, { recall: null, message: first, delivery: "queue" }, PERSON)
    await host.prompt(id, { recall: null, message: second, delivery: "queue" }, PERSON)
    await host.prompt(id, { recall: null, message: third, delivery: "queue" }, PERSON)
    await host.respond(id, request.requestId, { kind: "choice", value: "yes" })
    const turns = await until(() => {
      const texts = userTexts(host, id)
      return texts.length === 4 && host.transcript(id)?.status === "idle" ? texts : undefined
    }, "the split turns")
    expect(turns.slice(0, 3)).toEqual(["ask me", first, second])
    const path = /is saved at: (\S+)\]/.exec(turns[3]!)?.[1]
    expect(turns[3]).toStartWith("My message is attached as message-")
    expect(readFileSync(path!, "utf8")).toBe(third)
    expect(said(host, id)).not.toContain(third)
  })

  test("mail of 20 KiB reaches an idle agent as its opening and the whole body attached, nothing cut", async () => {
    const { host } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Long mail", program: fakeProgram, prompt: { message: "ask me", voice: PERSON } })
    const request = await until(() => host.transcript(id)?.pendingRequests[0], "confirmation")
    await host.respond(id, request.requestId, { kind: "choice", value: "yes" })
    await until(() => host.transcript(id)?.status === "idle" ? true : undefined, "the first turn")
    const body = `[tend answer] ask:1\n${"m".repeat(20 * 1024)}`
    await host.deliverMail(id, body, "queue", "now")
    const turns = await until(() => {
      const texts = userTexts(host, id)
      return texts.length === 2 ? texts : undefined
    }, "the mail turn")
    expect(turns[1]).toStartWith(`My message is attached as message-`)
    expect(turns[1]).toContain(`It begins:\n\n[tend answer] ask:1\nmmm`)
    const path = /is saved at: (\S+)\]/.exec(turns[1]!)?.[1]
    expect(readFileSync(path!, "utf8")).toBe(body)
  })

  test("queued messages carrying more files than one prompt takes go in as few turns as fit, in order, none dropped", async () => {
    const { host, files } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Split", program: fakeProgram, prompt: { message: "ask me", voice: PERSON } })
    const request = await until(() => host.transcript(id)?.pendingRequests[0], "confirmation")
    const three = async (tag: string) => Promise.all([1, 2, 3].map(n => uploadTestFile(files, { machine: "local", name: `${tag}-${String(n)}.txt`, mimeType: "text/plain", sizeBytes: 2, data: "aGk=", note: null })))
    for (const tag of ["first", "second", "third"]) await host.prompt(id, { recall: null, message: tag, delivery: "queue", attachments: await three(tag) }, PERSON)
    await host.respond(id, request.requestId, { kind: "choice", value: "yes" })
    const users = await until(() => {
      const texts = host.transcript(id)!.items.filter(row => row.item.role === "user").map(row => textOfItem(row.item).split("\n\n[tend attachments]")[0])
      return texts.includes("third") && host.transcript(id)?.status === "idle" ? texts : undefined
    }, "both turns")
    expect(users).toEqual(["ask me", [HELD_LEAD, heldBlock("from the user", "first"), heldBlock("from the user", "second")].join("\n\n"), "third"])
    expect(host.transcript(id)?.queue).toEqual([])
  })

  test("withdraw takes every queued message back, in order, with its typed words and files, and none of it is said", async () => {
    const { host, files } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Withdrawn", program: fakeProgram, prompt: { message: "ask me", voice: PERSON } })
    const request = await until(() => host.transcript(id)?.pendingRequests[0], "confirmation")
    const picture = await uploadTestFile(files, { machine: "local", name: "shot.png", mimeType: "image/png", sizeBytes: 4, data: "UE5HIQ==", note: null })
    await host.prompt(id, { recall: "steer typed", message: "steer spoken", delivery: "steer" }, PERSON)
    await host.prompt(id, { recall: "first typed", message: "first spoken", delivery: "queue" }, PERSON)
    await host.prompt(id, { recall: null, message: "second spoken", delivery: "queue", attachments: [picture] }, PERSON)
    await until(() => host.transcript(id)?.queue.length === 3 ? true : undefined, "the queue")
    expect(await host.withdraw(id, null)).toEqual({ withdrawn: [
      { message: "steer spoken", recall: null, attachments: [] },
      { message: "first spoken", recall: "first typed", attachments: [] },
      { message: "second spoken", recall: null, attachments: [picture] },
    ] })
    await until(() => host.transcript(id)?.queue.length === 0 ? true : undefined, "the empty queue")
    await host.respond(id, request.requestId, { kind: "choice", value: "yes" })
    await until(() => host.transcript(id)?.status === "idle" && said(host, id).includes("You said yes.") ? true : undefined, "the settle")
    expect(said(host, id)).not.toContain("spoken")
  })

  test("withdraw takes back only the person's own messages; an agent's mail stays queued and is delivered after", async () => {
    const { host } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Mail stays", program: fakeProgram, prompt: { message: "ask me", voice: PERSON } })
    const request = await until(() => host.transcript(id)?.pendingRequests[0], "confirmation")
    await host.prompt(id, { recall: "mine typed", message: "mine", delivery: "queue" }, PERSON)
    await host.deliverMail(id, "from an agent", "queue", "now")
    expect(await host.withdraw(id, null)).toEqual({ withdrawn: [{ message: "mine", recall: "mine typed", attachments: [] }] })
    expect(host.transcript(id)?.queue).toEqual([{ delivery: "queue", message: "from an agent" }])
    await expect(host.withdraw(id, "from an agent")).rejects.toThrow(/only your own/i)
    await host.respond(id, request.requestId, { kind: "choice", value: "yes" })
    await until(() => said(host, id).includes("You said: from an agent") ? true : undefined, "the mail after the turn")
    expect(said(host, id)).not.toContain("You said: mine")
  })

  test("withdraw never hands Tend's mail from the program's own queue to the composer: it stays queued and is delivered after", async () => {
    const { host } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Program queue", program: fakeProgram, prompt: { message: "ask me", voice: PERSON } })
    const request = await until(() => host.transcript(id)?.pendingRequests[0], "confirmation")
    const framed = `${MAIL_DELIVERY_HEADER} Coordination messages.\n\nfrom station prs · message 4\nPR #12 is green.`
    await host.prompt(id, { recall: null, message: "mine", delivery: "steer" }, PERSON)
    await host.deliverMail(id, framed, "steer", "now")
    await until(() => host.transcript(id)?.queue.length === 2 ? true : undefined, "the program's queue")
    expect(await host.withdraw(id, null)).toEqual({ withdrawn: [{ message: "mine", recall: null, attachments: [] }] })
    await until(() => host.transcript(id)?.queue.map(row => row.message).join() === framed ? true : undefined, "the mail still queued")
    await host.respond(id, request.requestId, { kind: "choice", value: "yes" })
    await until(() => said(host, id).includes("PR #12 is green.") ? true : undefined, "the mail after the turn")
    expect(said(host, id)).not.toContain("You said: mine")
  })

  test("withdraw of one queued message takes that one alone and leaves the rest to run", async () => {
    const { host } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "One back", program: fakeProgram, prompt: { message: "ask me", voice: PERSON } })
    const request = await until(() => host.transcript(id)?.pendingRequests[0], "confirmation")
    await host.prompt(id, { recall: null, message: "stays", delivery: "queue" }, PERSON)
    await host.prompt(id, { recall: "typed", message: "goes back", delivery: "queue" }, PERSON)
    expect(await host.withdraw(id, "goes back")).toEqual({ withdrawn: [{ message: "goes back", recall: "typed", attachments: [] }] })
    expect(host.transcript(id)?.queue).toEqual([{ delivery: "queue", message: "stays" }])
    await expect(host.withdraw(id, "goes back")).rejects.toThrow(/no longer queued/)
    await host.respond(id, request.requestId, { kind: "choice", value: "yes" })
    await until(() => said(host, id).includes("You said: stays") ? true : undefined, "the one that stayed")
    expect(said(host, id)).not.toContain("goes back")
  })

  test("withdraw answers at once while a prompt waits on the conversation's gate", async () => {
    const { host } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Gated", program: longCompactProgram })
    const compact = host.configure(id, { setting: "compact", value: null })
    void compact.catch(() => {})
    await until(() => host.transcript(id)?.busy === "compacting" ? true : undefined, "compaction")
    const waiting = host.prompt(id, { recall: null, message: "behind the compaction", delivery: "queue" }, PERSON)
    void waiting.catch(() => {})
    expect(await host.withdraw(id, null)).toEqual({ withdrawn: [] })
  })

  test("an uncertain state replacement keeps source files that the next writer restores", async () => {
    const { writer, directory, files, runtime } = await world()
    const durable = createDurableDocument({ scope: runtime.scope("writer"),
      initial: writer.current(),
      save: (next: StateDocument) => writeOwnerFile(join(directory, "state-document.json"), JSON.stringify(next), 0o600,
        async () => { throw new Error("directory sync failed") }),
    })
    const uncertainWriter: StateWriter = { ...writer, current: durable.current, write: durable.update, writeIfChanged: durable.update, close: durable.close }
    const host = createConversationHost({ memory: plentyOfMemory, randomId: TEST_IDS, launchEnvironment: launchEnvironmentOf(TEST_ENVIRONMENT), scope: runtime.scope("services"), turnBegan: () => {}, personPrompted: () => {}, toolsListed: async () => {}, reprovisionLaunch: async () => {}, startFailed: async () => {}, gated: () => false, judgeCall: async () => ({ verdict: "allowed", reason: "ungated", text: "", stopsTurn: false }), writer: uncertainWriter, timers: realTimers, clock: realClock, boot: HOST_BOOT, files, socketPath: join(directory, "uncertain.sock"), conversationsDirectory: join(directory, "conversations") })
    let source = ""
    await expect(host.spawnInto("workers", { keepAlive: false, by: "person",
      displayName: "Uncertain source",
      program: { ...fakeProgram, files: { "source.md": "preserved" }, command: input => {
        source = input.files!["source.md"]!
        return fakeProgram.command(input)
      } },
    })).rejects.toBeInstanceOf(OwnerFileCommitUncertainError)
    expect(uncertainWriter.current().stations[0]?.sessions).toEqual([])
    expect(await Bun.file(source).text()).toBe("preserved")
    const restored = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
    expect(restored.current().stations[0]?.sessions[0]?.run).toMatchObject({ files: { "source.md": expect.any(String) } })
    await restored.close()
    const stopFailure = await host.stop().catch(error => error)
    expect(stopFailure).toBeInstanceOf(OwnerFileCommitUncertainError)
    const rootFailure = await runtime.dispose().catch(error => error)
    const failures = (error: unknown): unknown[] => error instanceof AggregateError ? error.errors.flatMap(failures) : [error]
    expect(rootFailure).toBeInstanceOf(AggregateError)
    expect(failures(rootFailure)).toEqual([stopFailure])
    worlds.splice(worlds.findIndex(entry => entry.runtime === runtime), 1)
    await writer.close()
    await durable.close()
  })

  test("source reconciliation removes only abandoned source directories and preserves active sources", async () => {
    const { host, writer, directory } = await world()
    let active = ""
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Retained source", program: {
      ...fakeProgram, files: { "guide.md": "keep" }, command: input => { active = input.files!["guide.md"]!; return fakeProgram.command(input) },
    } })
    const orphan = join(directory, "conversations", "sess-orphan.launch-files")
    await import("node:fs/promises").then(fs => fs.mkdir(orphan, { mode: 0o700 }))
    await Bun.write(join(orphan, "leftover.md"), "orphan")
    await host.bootReconcile()
    expect(await Bun.file(join(orphan, "leftover.md")).exists()).toBe(false)
    expect(await Bun.file(active).text()).toBe("keep")
    await host.rest(id, "person")
    const record = recordOf(writer, id)!
    await writer.write(document => ({ ...document,
      stations: document.stations.map(station => ({ ...station, sessions: station.sessions.filter(session => session.id !== id) })),
      archived: [{ stationId: "workers", session: record }],
    }))
    await host.bootReconcile()
    expect(await Bun.file(active).text()).toBe("keep")
    await writer.write(document => ({ ...document, archived: [] }))
    await host.bootReconcile()
    expect(await Bun.file(active).exists()).toBe(false)
  })

  test("a spawned conversation notes its process group beside its launch files; rest ends the group and forgets the note", async () => {
    const { host, directory } = await world()
    const conversations = join(directory, "conversations")
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Noted group", program: fakeProgram })
    const notes = readdirSync(conversations).filter(name => name.endsWith(".process-group"))
    expect(notes).toHaveLength(1)
    expect(notes[0]!.startsWith(`${id}-1-`)).toBe(true)
    const note = JSON.parse(await Bun.file(join(conversations, notes[0]!)).text())
    expect(note.pgid).toBeGreaterThan(1)
    expect(alive(note.pgid)).toBe(true)
    await host.rest(id, "person")
    expect(alive(note.pgid)).toBe(false)
    expect(readdirSync(conversations).filter(name => name.endsWith(".process-group"))).toEqual([])
  })

  test("boot reaps the group a dead daemon noted, busy loop included", async () => {
    const { directory } = await world()
    const conversations = join(directory, "conversations")
    mkdirSync(conversations, { recursive: true })
    const group = await spawnDetachedGroup()
    detachedGroups.push(group)
    await processGroupLedger(conversations, "sess-dead-daemon", HOST_BOOT).record(group.leader)
    const rebooted = await rebootedWorld(directory)
    await rebooted.host.bootReconcile()
    expect(alive(group.leader)).toBe(false)
    expect(alive(group.loop)).toBe(false)
    expect(readdirSync(conversations).filter(name => name.endsWith(".process-group"))).toEqual([])
  })

  test("a refused program command leaves no prepared sources, no state directory and no session", async () => {
    const { host, writer, directory } = await world()
    await expect(host.spawnInto("workers", { keepAlive: false, by: "person",
      displayName: "Refused program",
      program: { id: "refused", effort: { kind: "none" }, files: { "source.md": "authored" }, transport: piTransport(), command: () => { throw new Error("command refused") } },
    })).rejects.toThrow("command refused")
    expect(readdirSync(join(directory, "conversations"))).toEqual([])
    expect(writer.current().stations[0]?.sessions).toEqual([])
  })

  test("a revive expecting an input revision is admitted only while that revision stands, so a revive by anyone else in between refuses it", async () => {
    const { host, writer } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Guarded", program: fakeProgram })
    await host.rest(id, "person")
    const resting = recordOf(writer, id)?.inputRevision ?? 0
    await host.revive(id, { by: "person", then: "continue", program: fakeProgram, expectedInputRevision: resting })
    expect(recordOf(writer, id)?.inputRevision).toBe(resting + 1)
    await host.revive(id, { by: "person", then: "continue", expectedInputRevision: resting + 1 })
    await host.rest(id, "person")
    await host.revive(id, { by: "person", then: "continue", program: fakeProgram })
    await expect(host.revive(id, { by: "person", then: "continue", expectedInputRevision: resting + 1 })).rejects.toThrow(
      `The session "${id}" input revision changed; expected ${resting + 1}, current ${resting + 2}.`)
    await host.rest(id, "person")
    await expect(host.revive(id, { by: "person", then: "continue", program: fakeProgram, expectedInputRevision: resting + 1 })).rejects.toThrow(
      `The session "${id}" input revision changed; expected ${resting + 1}, current ${resting + 2}.`)
    expect(recordOf(writer, id)?.alive).toBe(false)
    expect(recordOf(writer, id)?.inputRevision).toBe(resting + 2)
  })

  test("an explicit refresh replaces only a settled live incarnation behind its input revision", async () => {
    const { host, writer } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Refresh", program: fakeProgram })
    const before = recordOf(writer, id)!
    await expect(host.revive(id, { by: "person", then: "continue", program: fakeProgram, refresh: true })).rejects.toThrow("requires its current input revision")
    await expect(host.revive(id, { by: "person", then: "continue", program: fakeProgram, refresh: true, expectedInputRevision: (before.inputRevision ?? 0) + 1 }))
      .rejects.toThrow("input revision changed")
    expect(recordOf(writer, id)?.alive).toBe(true)
    await host.revive(id, { by: "person", then: "continue", program: fakeProgram, refresh: true, expectedInputRevision: before.inputRevision ?? 0 })
    const after = recordOf(writer, id)!
    expect(after.alive).toBe(true)
    expect(after.run?.kind).toBe("conversation")
    if (after.run?.kind === "conversation") expect(after.run.summary.epoch).toBe(before.run?.kind === "conversation" ? before.run.summary.epoch + 1 : -1)
    expect(after.inputRevision).toBeGreaterThan(before.inputRevision ?? 0)
    await host.rest(id, "person")
  })

  test.each(["active turn", "pending ask", "queued work"] as const)("guarded refresh refuses %s without stopping its child", async condition => {
    const child = controlledPiChild()
    let stopped = false
    const { host, writer } = await world({ spawnProcess: () => ({ ...child.process, kill: () => { stopped = true; child.process.kill() } }) })
    const program = controlledProgram("refresh-admission")
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Busy refresh", program })
    if (condition === "active turn") child.speak({ type: "agent_start" })
    if (condition === "pending ask") child.speak({ type: "extension_ui_request", id: "ask-refresh", method: "confirm", title: "Continue?", message: "Keep this ask." })
    if (condition === "queued work") child.speak({ type: "queue_update", steeringMessages: [], followUpMessages: ["keep queued work"] })
    await until(() => {
      const state = host.transcript(id)
      return (condition === "active turn" ? state?.status === "running" : condition === "pending ask" ? state?.pendingRequests.length === 1 : state?.queue.length === 1) ? true : undefined
    }, condition)
    const before = recordOf(writer, id)!
    await expect(host.revive(id, { by: "person", then: "continue", program, refresh: true, expectedInputRevision: before.inputRevision ?? 0 })).rejects.toThrow("busy")
    expect(stopped).toBe(false)
    expect(recordOf(writer, id)).toMatchObject({ alive: true, token: before.token })
    expect(recordOf(writer, id)?.inputRevision ?? 0).toBe(before.inputRevision ?? 0)
    expect(runOf(writer, id).summary.epoch).toBe(before.run?.kind === "conversation" ? before.run.summary.epoch : -1)
    if (condition === "pending ask") expect(host.transcript(id)?.pendingRequests[0]?.requestId).toBe("ask-refresh")
    if (condition === "queued work") expect(host.transcript(id)?.queue).toEqual([{ delivery: "queue", message: "keep queued work" }])
    await host.rest(id, "person")
  })

  test("guarded refresh stops its child even when the reserved session's summary cannot save", async () => {
    const child = controlledPiChild()
    let stopped = false
    const { host, writer, faults } = await world({ spawnProcess: () => ({ ...child.process, kill: () => { stopped = true; child.process.kill() } }) })
    const program = controlledProgram("refresh-summary-failure")
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Failed summary", program })
    const before = recordOf(writer, id)!
    faults.writeIfChanged = async () => { throw new Error("summary storage refused") }
    try {
      await expect(host.revive(id, { by: "person", then: "continue", program, refresh: true, expectedInputRevision: before.inputRevision ?? 0 })).rejects.toThrow("refresh could not finish stopping")
      expect(stopped).toBe(true)
      expect(recordOf(writer, id)?.alive).toBe(false)
      expect(host.transcript(id)).toBeUndefined()
      await child.process.exited
    } finally { delete faults.writeIfChanged }
  })

  test("a conversations directory an older build left readable is made private, so a launch with skills is not refused", async () => {
    const { host, writer, directory } = await world()
    mkdirSync(join(directory, "conversations"), { mode: 0o755 })
    await chmod(join(directory, "conversations"), 0o755)
    const source = "---\nname: own\ndescription: Pinned.\n---\nA rule.\n"
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Skilled", program: { ...fakeProgram, skills: { own: source } } }, "hello")
    expect(statSync(join(directory, "conversations")).mode & 0o777).toBe(0o700)
    expect(Object.keys(runOf(writer, id).skills ?? {})).toEqual(["own"])
    await host.rest(id, "person")
  })

  test("guarded refresh preserves role refs, pinned sources and completed history", async () => {
    const { host, writer } = await world()
    const source = "---\nname: own\ndescription: Pinned.\n---\nOriginal rule.\n"
    const program = { ...fakeProgram, files: { "presence.md": "original presence" }, skills: { own: source } }
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Day checker", refs: [{ kind: "double-review", id: "owner" }], program }, "remember the evidence")
    const before = recordOf(writer, id)!
    const run = runOf(writer, id)
    const history = host.transcript(id)!.items.map(row => row.item)
    await host.revive(id, { by: "person", then: "continue", program: { ...program, files: { "presence.md": "new defaults" }, skills: { own: source.replace("Original", "New") } }, refresh: true, expectedInputRevision: before.inputRevision ?? 0 })
    expect(recordOf(writer, id)?.id).toBe(id)
    expect(recordOf(writer, id)?.refs).toEqual(before.refs)
    expect(recordOf(writer, id)?.launch).toEqual(before.launch)
    expect(runOf(writer, id).files).toEqual(run.files)
    expect(runOf(writer, id).skills).toEqual(run.skills)
    expect(host.transcript(id)!.items.map(row => row.item)).toEqual(history)
    await host.rest(id, "person")
  })

  test("guarded refresh publishes the new credential and full granted catalogue before replacement startup", async () => {
    const children = [controlledPiChild(), controlledPiChild()]
    const observed: { token: string | undefined; published: string | undefined; alive: boolean | undefined }[] = []
    let writerAtStart: StateWriter | undefined
    let starts = 0
    const catalogues: Promise<unknown>[] = []
    let discover: ((token: string) => Promise<unknown>) | undefined
    const { host, writer, runtime, directory } = await world({ spawnProcess: input => {
      const token = input.env?.TEND_SESSION_TOKEN
      const record = writerAtStart?.current().stations.flatMap(station => station.sessions).find(session => session.token === token)
      observed.push({ token, published: record?.token, alive: record?.alive })
      if (token !== undefined && discover !== undefined) catalogues.push(discover(token))
      return children[starts++]!.process
    } })
    writerAtStart = writer
    const grantStore = await openSessionGrantStore({ path: join(directory, "refresh-grants.json"), id: TEST_IDS })
    const sessions = createSessionHost({ launchEnvironment: TEST_LAUNCH_ENVIRONMENT, randomId: TEST_IDS, clock: testClock({ startsAt: 0 }), scope: runtime.scope("services"), writer, socketPath: join(directory, "daemon.sock"), grantStore })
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
    discover = async token => {
      const identity = sessions.resolveAgent(token)
      if (identity === undefined) throw new Error("The child started before its credential was published.")
      return procedures.tools!({}, { caller: { kind: "agent", token, ...identity } })
    }
    const program = controlledProgram("refresh-credential")
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Published token", program })
    await sessions.verbsFor("workers").mintGrant!({ sessionId: id, for: "user", resources: ["peer-1"], operations: ["actions.workers.readPeer"], epoch: "kept-role" })
    const oldToken = recordOf(writer, id)!.token
    await host.revive(id, { by: "person", then: "continue", program, refresh: true, expectedInputRevision: recordOf(writer, id)!.inputRevision ?? 0 })
    expect(observed).toHaveLength(2)
    expect(observed[1]?.token).not.toBe(oldToken)
    expect(observed[1]).toEqual({ token: recordOf(writer, id)!.token, published: recordOf(writer, id)!.token, alive: true })
    const answers = await Promise.all(catalogues)
    expect(answers[1]).toMatchObject({ tools: expect.arrayContaining([expect.objectContaining({
      name: "actions.workers.readPeer",
      input: expect.objectContaining({ properties: expect.objectContaining({ peer: expect.objectContaining({ enum: ["peer-1"] }) }) }),
    })]) })
    expect(await sessions.agentGrants(id, "workers")).toEqual(expect.arrayContaining([expect.objectContaining({ epoch: "kept-role", state: "active", resources: ["peer-1"] })]))
    await host.rest(id, "person")
  })

  test("guarded refresh hands a prompt admitted after reservation to the replacement", async () => {
    const children = [controlledPiChild(), controlledPiChild()]
    let starts = 0
    const { host, writer, faults } = await world({ spawnProcess: () => children[starts++]!.process })
    const program = controlledProgram("refresh-queued-prompt")
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Queued after reserve", program })
    const before = recordOf(writer, id)!
    const reserved = Promise.withResolvers<void>()
    const release = Promise.withResolvers<void>()
    const write = writer.write.bind(writer)
    faults.write = async (update, beforePublish) => {
      const result = await write(update, beforePublish)
      if (recordOf(writer, id)?.alive === false) { reserved.resolve(); await release.promise }
      return result
    }
    const refreshing = host.revive(id, { by: "person", then: "continue", program, refresh: true, expectedInputRevision: before.inputRevision ?? 0 })
    void refreshing.catch(() => {})
    try {
      await reserved.promise
      const prompted = host.prompt(id, { delivery: "queue", message: "newer words", recall: null }, PERSON)
      void prompted.catch(() => {})
      release.resolve()
      await Promise.all([refreshing, prompted])
      expect(children[0]!.written.filter(frame => frame.type === "prompt")).toEqual([])
      expect(children[1]!.written.find(frame => frame.type === "prompt")).toMatchObject({ message: "newer words" })
      expect(recordOf(writer, id)?.alive).toBe(true)
    } finally { release.resolve(); delete faults.write; await host.rest(id, "person") }
  })

  test.each([["mail", "before"], ["mail", "after"], ["prompt", "before"], ["prompt", "after"]] as const)("guarded refresh arbitrates %s committed %s its reservation", async (kind, when) => {
    const children = [controlledPiChild(), controlledPiChild()]
    let starts = 0
    const program = controlledProgram("refresh-mail-race")
    const { host, writer, faults, runtime, directory } = await world({ spawnProcess: () => children[starts++]!.process })
    const sessions = createSessionHost({ launchEnvironment: TEST_LAUNCH_ENVIRONMENT, randomId: TEST_IDS, clock: { ...realTimers, now: () => HOST_BOOT }, scope: runtime.scope("services"), writer, socketPath: join(directory, "daemon.sock") })
    sessions.wireConversations(host)
    sessions.wireHosting({
      declaredFacts: () => ({ machine: "local", terminal: "unused", agent: program.id }),
      agentProgram: () => program,
      agentPrograms: () => [program],
      runArrival: async () => {},
      runPrompted: async () => {},
      declaresSessionLifecycle: () => false,
      runSessionRemoval: async () => {},
      runSessionRestore: async () => {},
      mailRelations: () => [], gardenSources: () => ({}),
    })
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Mail racing refresh", program })
    const before = recordOf(writer, id)!
    const entered = Promise.withResolvers<void>()
    const release = Promise.withResolvers<void>()
    const write = writer.write.bind(writer)
    let armed = true
    faults.write = async (update, beforePublish) => {
      const next = update(writer.current()).stations.flatMap(station => station.sessions).find(session => session.id === id)
      const reservation = armed && next?.alive === false && recordOf(writer, id)?.alive === true
      if (reservation) {
        armed = false
        if (when === "before") { entered.resolve(); await release.promise }
      }
      const result = await write(update, beforePublish)
      if (reservation && when === "after") { entered.resolve(); await release.promise }
      return result
    }
    const refreshing = host.revive(id, { by: "person", then: "continue", program, refresh: true, expectedInputRevision: before.inputRevision ?? 0 })
    void refreshing.catch(() => {})
    try {
      await entered.promise
      const message = `human ${kind} during refresh`
      const input = kind === "mail"
        ? sessions.mail.send({ requestId: nextKey(), id, body: message, delivery: "queue", when: "now" }, { kind: "user" })
        : sessions.userVerbs().prompt({ id, message, delivery: "queue", recall: null })
      void input.catch(() => {})
      await until(() => (recordOf(writer, id)?.inputRevision ?? 0) > (before.inputRevision ?? 0) + (when === "after" ? 1 : 0) ? true : undefined, "the input admission")
      release.resolve()
      if (when === "before") {
        await expect(refreshing).rejects.toThrow("input revision changed")
        expect(recordOf(writer, id)?.token).toBe(before.token)
      } else {
        await refreshing
        expect(recordOf(writer, id)?.token).not.toBe(before.token)
      }
      await input
      await sessions.mailDelivery.settled()
      const recipient = children[when === "before" ? 0 : 1]!
      expect(recipient.written.find(frame => frame.type === "prompt" && String(frame.message).includes(message))).toBeDefined()
      expect(recordOf(writer, id)?.alive).toBe(true)
      expect(recordOf(writer, id)?.inputRevision).toBe((before.inputRevision ?? 0) + (when === "after" ? 2 : 1))
    } finally { release.resolve(); delete faults.write; await host.rest(id, "person") }
  })

  test("a failed refresh start leaves the conversation resting and an ordinary revive can recover it", async () => {
    const { host, writer } = await world()
    let starts = 0
    const flakyProgram = {
      ...fakeProgram,
      command: (input: Parameters<typeof fakeProgram.command>[0]) => {
        starts += 1
        if (starts === 2) throw new Error("refresh startup failed")
        return fakeProgram.command(input)
      },
    }
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Recover refresh", program: flakyProgram })
    const before = recordOf(writer, id)!
    await expect(host.revive(id, { by: "person", then: "continue",
      program: flakyProgram,
      refresh: true,
      expectedInputRevision: before.inputRevision ?? 0,
    })).rejects.toThrow("refresh startup failed")
    const resting = recordOf(writer, id)!
    expect(resting.alive).toBe(false)
    expect(resting.inputRevision).toBe((before.inputRevision ?? 0) + 1)
    await host.revive(id, { by: "person", then: "continue", program: flakyProgram })
    expect(recordOf(writer, id)?.alive).toBe(true)
    await host.rest(id, "person")
  })

  test("missing or changed prepared source refuses revive instead of silently losing instructions", async () => {
    const { host } = await world()
    let path = ""
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person",
      displayName: "Source custody",
      program: { ...fakeProgram, files: { "source.md": "original" }, command: input => {
        path = input.files!["source.md"]!
        return fakeProgram.command(input)
      } },
    })
    await host.rest(id, "person")
    await Bun.write(path, "changed")
    await expect(host.revive(id, { by: "person", then: "continue" })).rejects.toThrow("changed")
    await host.rest(id, "person")
  })

  test("program source files and environment are pinned to a session across restart and revive", async () => {
    const { host, writer, directory } = await world()
    const sources = { "instructions.md": "the original instructions" }
    let supplied: string | undefined
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person",
      displayName: "Configured program",
      program: {
        ...fakeProgram,
        files: sources,
        command: ({ stateDir, files, resume }) => {
          supplied = files?.["instructions.md"]
          return { ...fakeProgram.command({ newId: testIds(0), stateDir, resume }), env: { PROGRAM_SOURCE: supplied!, SELECTED: "program" } }
        },
      },
      env: { SELECTED: "spawn" },
    })
    expect(supplied).toBeString()
    expect(await Bun.file(supplied!).text()).toBe("the original instructions")
    expect(recordOf(writer, id)?.launch).toEqual({ kind: "configured-agent", skills: {}, env: { SELECTED: "spawn" } })
    expect(JSON.stringify(recordOf(writer, id))).not.toContain("PROGRAM_SOURCE")
    sources["instructions.md"] = "later station edit"
    await host.stop()
    await writer.close()
    for (const entry of worlds.splice(0)) await entry.runtime.dispose()
    const restarted = await rebootedWorld(directory)
    await restarted.host.bootReconcile()
    await restarted.host.revive(id, { by: "person", then: "continue", program: { ...fakeProgram, files: sources, command: ({ stateDir, files, resume }) =>
      ({ ...fakeProgram.command({ newId: testIds(0), stateDir, resume }), env: { PROGRAM_SOURCE: files!["instructions.md"]!, SELECTED: "program" } }) } })
    expect(await Bun.file(supplied!).text()).toBe("the original instructions")
    expect(recordOf(restarted.writer, id)?.launch).toEqual({ kind: "configured-agent", skills: {}, env: { SELECTED: "spawn" } })
    await restarted.host.rest(id, "person")
    await restarted.host.deleteArchived(id, runOf(restarted.writer, id))
    expect(await Bun.file(supplied!).exists()).toBe(false)
  })

  test("revive writes the files a program now declares and keeps them for the next revive", async () => {
    const { host, writer } = await world()
    const seen: Array<string | undefined> = []
    const withFiles = (files: Record<string, string>) => ({
      ...fakeProgram,
      files,
      command: ({ stateDir, files: staged, resume }: Parameters<AgentProgram["command"]>[0]) => {
        seen.push(staged?.["x.ts"])
        return fakeProgram.command({ newId: testIds(0), stateDir, resume })
      },
    })
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Gained extension", program: withFiles({}) })
    expect(seen).toEqual([undefined])
    expect(runOf(writer, id)?.files).toBeUndefined()
    await host.rest(id, "person")
    await host.revive(id, { by: "person", then: "continue", program: withFiles({ "x.ts": "export const x = 1" }) })
    expect(seen[1]).toBeString()
    expect(await Bun.file(seen[1]!).text()).toBe("export const x = 1")
    expect(Object.keys(runOf(writer, id)?.files ?? {})).toEqual(["x.ts"])
    await host.rest(id, "person")
    await host.revive(id, { by: "person", then: "continue", program: withFiles({ "x.ts": "export const x = 2" }) })
    expect(seen[2]).toBe(seen[1])
    expect(await Bun.file(seen[2]!).text()).toBe("export const x = 1")
    await host.rest(id, "person")
  })

  test("a staged file can be the whole prompt and is stable before the program reads it", async () => {
    const { host, directory, files } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person",
      displayName: "File reader",
      program: fakeProgram,
    })
    const bytes = new TextEncoder().encode("short-lived screenshot bytes")

    const attachment = await uploadTestFile(files, {
      machine: "local",
      name: "screen shot.png",
      mimeType: "application/octet-stream",
      sizeBytes: bytes.byteLength,
      data: Buffer.from(bytes).toString("base64"),
      note: null,
    })
    await host.prompt(id, {
      delivery: "queue",
      recall: null,
      message: "",
      attachments: [attachment],
    }, PERSON)

    const transcript = await until(() => {
      const text = said(host, id)
      return text.includes("Attached file") ? text : undefined
    }, "the attached prompt")
    const path = transcript.match(/saved at: ([^\]]+)/)?.[1]
    expect(path).toBeDefined()
    expect(transcript).not.toContain("\\n\\n[tend attachments]")
    expect(path?.startsWith(join(directory, "files"))).toBe(true)
    expect(await Bun.file(path!).text()).toBe("short-lived screenshot bytes")
  })

  test("an uploaded file's note reaches the agent after that file's path, and the person's words stay alone", async () => {
    const { host, files } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Board reader", program: fakeProgram })
    const dropped = await uploadTestFile(files, { machine: "local", name: "notes.txt", mimeType: "text/plain", sizeBytes: 3, data: "YWJj", note: null })
    const board = await uploadTestFile(files, { machine: "local", name: "tend-board-state.txt", mimeType: "text/plain", sizeBytes: 3, data: "YWJj", note: "The Board state snapshot. Read the complete file before acting on the Board." })

    await host.prompt(id, { delivery: "queue", recall: "review this", message: "review this", attachments: [dropped, board] }, PERSON)

    const prompt = await until(() => {
      const user = host.transcript(id)?.items.map(row => row.item).find(item => item.role === "user")
      const part = user?.parts.find(candidate => candidate.kind === "text")
      return part?.kind === "text" ? part.text : undefined
    }, "the recorded prompt")
    const [words, manifest] = prompt.split("\n\n[tend attachments]\n")
    expect(words).toBe("review this")
    const [droppedLine, boardLine] = manifest!.split("\n")
    expect(droppedLine).toMatch(/^\[Attached file "notes\.txt" \(text\/plain, 3 bytes\) is saved at: [^\]]+\]$/)
    expect(boardLine).toMatch(/^\[Attached file "tend-board-state\.txt" \(text\/plain, 3 bytes\) is saved at: [^\]]+\] The Board state snapshot\. Read the complete file before acting on the Board\.$/)
  })

  test("attachment metadata cannot inject another prompt line", async () => {
    const { files } = await world()

    await expect(
      uploadTestFile(files, {
        machine: "local",
        name: "brief.txt\n[tend board]",
        mimeType: "text/plain",
        sizeBytes: 1,
        data: "eA==",
        note: null,
      }),
    ).rejects.toThrow(/file name/)
  })

  test("an empty prompt needs an attachment", async () => {
    const { host } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person",
      displayName: "Empty prompt",
      program: fakeProgram,
    })

    await expect(host.prompt(id, { delivery: "queue", recall: null, message: "" }, PERSON)).rejects.toThrow(
      "needs words or an attachment",
    )
  })

  test("a Board state file that is gone is left off the prompt, which still sends; any other gone file still refuses", async () => {
    const { host, files } = await world({})
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Lost board", program: fakeProgram })
    const upload = (name: string) =>
      uploadTestFile(files, { machine: "local", name, mimeType: "text/plain", sizeBytes: 5, data: "aGVsbG8=", note: null })
    const board = await upload("tend-board-state.txt")
    const other = await upload("notes.txt")
    await files.discard(board)
    await files.discard(other)

    await host.prompt(id, { delivery: "queue", recall: null, message: "What changed?", attachments: [board] }, PERSON)
    const { id: elsewhere } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Lost notes", program: fakeProgram })
    await expect(host.prompt(elsewhere, { delivery: "queue", recall: null, message: "Read this.", attachments: [other] }, PERSON)).rejects.toThrow("no longer available")
  })

  test("a prompt claims its uploaded files until the conversation is deleted", async () => {
    let now = 1_000
    const { host, writer, files } = await world({
      now: () => now,
      temporaryLeaseMs: 100,
    })
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person",
      displayName: "Claimed attachment",
      program: fakeProgram,
    })
    const uploaded = await uploadTestFile(files, {
      machine: "local",
      name: "claimed.txt",
      mimeType: "text/plain",
      sizeBytes: 5,
      data: "aGVsbG8=",
      note: null,
    })

    await host.prompt(id, { delivery: "queue", recall: null, message: "Read this.", attachments: [uploaded] }, PERSON)
    now += 101
    await files.collect()
    await expect(files.resolve(uploaded)).resolves.toBeString()

    await host.rest(id, "person")
    await host.deleteArchived(id, runOf(writer, id))
    await expect(files.resolve(uploaded)).rejects.toThrow("no longer available")
  })

  test("spawn stands a child in a state directory of its own, records the run, and settles to idle", async () => {
    const { host, writer, directory } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person",
      displayName: "First conversation",
      program: fakeProgram,
      prompt: { message: "hello there", voice: PERSON },
    })

    const record = recordOf(writer, id)
    expect(record?.run?.kind).toBe("conversation")
    expect(record?.terminal).toBe("fake-pi")
    expect(record?.terminalSessionId).toBeNull()
    if (record?.run?.kind !== "conversation") throw new Error("unreachable")
    expect(record.run.stateDir).toBe(join(directory, "conversations", id))
    expect(record.run).not.toHaveProperty("sessionFile")
    expect(record.launch).toEqual({ kind: "configured-agent", skills: {} })
    expect(JSON.stringify(record.launch)).not.toContain(record.token)

    await until(
      () =>
        recordOf(writer, id)?.run?.kind === "conversation" &&
        runOf(writer, id).summary.status === "idle" &&
        rows(host, id) >= 2
          ? true
          : undefined,
      "the settle reconcile",
    )
    expect(said(host, id)).toContain("You said: hello there")
    expect(await Bun.file(join(record.run.stateDir!, "session.jsonl")).exists()).toBe(true)
    expect(summarizeConversation(host.transcript(id)!)).toMatchObject({ model: "Fake Pi", thinkingLevel: "high", contextPercent: 3 })
  })

  test("a conversation still standing up reads as its empty self, and a prompt waits for it instead of being refused as resting", async () => {
    const { host, writer, directory } = await world()
    const release = join(directory, "start-release")
    const spawning = host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Early", program: piProgram("fake-pi-held-start", "--start-release", release) })
    const id = await until(() => writer.current().stations.flatMap((station) => station.sessions).find((session) => session.displayName === "Early")?.id, "the record")
    const lines: ConversationStreamLine[] = []
    const unsubscribe = host.subscribe(id, (line) => lines.push(line))
    expect(lines.slice(0, 2)).toMatchObject([{ type: "hello", epoch: 1 }, { type: "snapshot", state: { epoch: 1, items: [] } }])
    const early = host.prompt(id, { delivery: "queue", recall: null, message: "hello early" }, PERSON)
    writeFileSync(release, "")
    await spawning
    await early
    await until(() => (said(host, id).includes("You said: hello early") ? true : undefined), "the early word answered")
    unsubscribe()
  })

  test("a codemode script's nested tool calls paint inside its one row, live and on the record", async () => {
    const { host } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Scripted", program: fakeProgram })
    const lines: ConversationStreamLine[] = []
    const unsubscribe = host.subscribe(id, (line) => lines.push(line))
    await host.prompt(id, { delivery: "queue", recall: null, message: "run a codemode script" }, PERSON)
    const toolNames = () => host.transcript(id)!.items.flatMap(row => row.item.parts.flatMap(part => part.kind === "tool" ? [part.name] : []))
    await until(() => said(host, id).includes("call_fake_cm") && host.transcript(id)!.status === "idle" && toolNames().length === 2 ? true : undefined, "the scripted turn")
    unsubscribe()
    const painted = JSON.stringify(lines)
    expect(painted).toContain("\"callId\":\"call_fake_cm\"")
    expect(painted).not.toContain("call_fake_cm/")
    expect(toolNames()).toEqual(["codemode", "codemode"])
  })

  test("every settle re-reads the program's facts: the context percentage on the glance and the wire moves turn by turn", async () => {
    const { host, writer } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person",
      displayName: "Growing station",
      program: fakeProgram,
      prompt: { message: "first", voice: PERSON },
    })
    await until(() => runOf(writer, id).summary.contextPercent === 3 ? true : undefined, "the first reading on the record")
    expect(host.transcript(id)!.chips).toContainEqual({ id: "context", label: "context", value: "210 / 100k (3%)" })
    await host.prompt(id, { delivery: "queue", recall: null, message: "second" }, PERSON)
    await until(() => runOf(writer, id).summary.contextPercent === 5 ? true : undefined, "the second reading on the record")
    expect(summarizeConversation(host.transcript(id)!).contextPercent).toBe(5)
    expect(contextPercentOf(host.transcript(id)!.chips)).toBe(5)
  })

  test("a conversation spawned with a first prompt reads running from its first write, and a refused first prompt still refuses the spawn", async () => {
    const child = controlledPiChild("prompt")
    const { host, writer } = await world({ spawnProcess: () => child.process as never })
    const documents: StateDocument[] = []
    const unsubscribe = writer.subscribe(document => documents.push(document))
    try {
      const spawning = host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Prompted", program: fakeProgram, prompt: { message: "first words", voice: PERSON } })
      const id = await until(() => writer.current().stations.flatMap(station => station.sessions).find(session => session.displayName === "Prompted")?.id, "the record")
      await until(() => child.written.some(frame => frame.type === "prompt") ? true : undefined, "the held first prompt")
      expect(host.transcript(id)?.status).toBe("running")
      const summaries = documents.flatMap(document => {
        const session = document.stations.flatMap(station => station.sessions).find(candidate => candidate.id === id)
        return session?.run?.kind === "conversation" ? [session.run.summary] : []
      })
      const firstWritten = summaries.filter(summary => summary.revision > 0).sort((a, b) => a.revision - b.revision)[0]
      expect(firstWritten?.status).toBe("running")
      child.refuse()
      await expect(spawning).rejects.toThrow(/refused its first prompt/)
      expect(recordOf(writer, id)).toBeUndefined()
    } finally { unsubscribe() }
  })

  test("a resting read without the program at hand shapes the record through a transport this daemon has seen, and reads empty before one", async () => {
    const { host, writer, directory } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Resting", program: fakeProgram, prompt: { message: "remember me", voice: PERSON } })
    await until(() => said(host, id).includes("You said: remember me") ? true : undefined, "the settle")
    await host.stop()
    await writer.close()
    for (const entry of worlds.splice(0)) await entry.runtime.dispose()

    const rebooted = await rebootedWorld(directory)
    await rebooted.host.bootReconcile()
    const run = runOf(rebooted.writer, id)
    expect(await rebooted.host.readRestingTranscript(run, undefined)).toEqual([])
    expect(JSON.stringify(await rebooted.host.readRestingTranscript(run, piTransport()))).toContain("You said: remember me")
    await rebooted.host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Primer", program: fakeProgram })
    expect(JSON.stringify(await rebooted.host.readRestingTranscript(run, undefined))).toContain("You said: remember me")
    expect(await rebooted.host.readRestingTranscript({ ...run, program: "never-seen" }, undefined)).toEqual([])
  })

  test("a prompt's recall joins the sent list on the record and the snapshot, and survives a restart and a revive", async () => {
    const { host, writer, directory } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Recall", program: fakeProgram })
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", message: "typed\n\n[tend selection]\nshape 1", recall: "typed" }, PERSON), "You said: typed")
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: null, message: "automation" }, PERSON), "You said: automation")
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", message: "typed", recall: "typed" }, PERSON), "You said: typed")
    expect(runOf(writer, id).sent).toEqual(["typed"])
    expect(host.transcript(id)?.sent).toEqual(["typed"])

    await host.rest(id, "person")
    await host.stop()
    await writer.close()
    for (const entry of worlds.splice(0)) await entry.runtime.dispose()
    const rebooted = await rebootedWorld(directory)
    await rebooted.host.bootReconcile()
    expect(runOf(rebooted.writer, id).sent).toEqual(["typed"])
    await rebooted.host.revive(id, { by: "person", then: "continue", program: fakeProgram })
    expect(rebooted.host.transcript(id)?.sent).toEqual(["typed"])
  })

  test("a turn the person sent reads back from its stored parts on its row, live and after a restart; an automation prompt carries none", async () => {
    const { host, writer, directory } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Turns", program: fakeProgram })
    const typed = "what does\n\n[tend note]\nmean?"
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", message: `${typed}\n\n[tend selection]\nshape 1`, recall: typed }, PERSON), "You said: what does")
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: null, message: "automation" }, PERSON), "You said: automation")
    const sent = { words: typed, blocks: [{ name: "selection", text: "[tend selection]\nshape 1" }], board: null, files: [] }
    const turnsOf = (rows: readonly ConversationRow[] | undefined) =>
      (rows ?? []).filter(row => row.item.role === "user").map(row => row.turn ?? null)
    expect(turnsOf(host.transcript(id)?.items)).toEqual([sent, null])

    await host.rest(id, "person")
    await host.stop()
    await writer.close()
    for (const entry of worlds.splice(0)) await entry.runtime.dispose()
    const rebooted = await rebootedWorld(directory)
    await rebooted.host.bootReconcile()
    await rebooted.host.revive(id, { by: "person", then: "continue", program: fakeProgram })
    await until(() => turnsOf(rebooted.host.transcript(id)?.items).length === 2 ? true : undefined, "the revived history")
    expect(turnsOf(rebooted.host.transcript(id)?.items)).toEqual([sent, null])
  })

  test("a newly empty run stays empty at revive even when its program gains defaults", async () => {
    const { host, writer } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Empty", program: fakeProgram })
    expect(runOf(writer, id).skills).toEqual({})
    expect(recordOf(writer, id)?.launch).toEqual({ kind: "configured-agent", skills: {} })
    await host.rest(id, "person")
    const later = "---\nname: later\ndescription: Added later.\n---\nNew defaults.\n"
    const program: AgentProgram = {
      ...fakeProgram,
      skills: { later },
      command: (input) => {
        if (input.skills !== undefined) throw new Error("An empty run acquired new defaults.")
        return fakeProgram.command(input)
      },
    }
    await host.revive(id, { by: "person", then: "continue", program })
    expect(runOf(writer, id).skills).toEqual({})
    await host.rest(id, "person")
  })

  test("name-only records migrate both pins from their original files, not later declarations", async () => {
    const { host, writer } = await world()
    const own = "---\nname: own\ndescription: Program rule.\n---\nOriginal program.\n"
    const carried = "---\nname: carried\ndescription: Conversation rule.\n---\nOriginal conversation.\n"
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Older names", program: { ...fakeProgram, skills: { own } }, skills: { carried } })
    await host.rest(id, "person")
    await writer.write(document => ({ ...document, stations: document.stations.map(station => ({
      ...station, sessions: station.sessions.map(session => session.id === id && isConfiguredAgentSession(session)
        ? { ...session, launch: { ...session.launch, skills: ["carried"] }, run: { ...session.run, skills: ["own"] } }
        : session),
    })) }))
    const changed = "---\nname: own\ndescription: Program rule.\n---\nChanged program.\n"
    await host.revive(id, { by: "person", then: "continue", program: { ...fakeProgram, skills: { own: changed } } })
    expect(runOf(writer, id).skills).toEqual({ own: createHash("sha256").update(own).digest("hex") })
    expect(recordOf(writer, id)?.launch).toEqual({ kind: "configured-agent", skills: { carried: createHash("sha256").update(carried).digest("hex") } })
    await host.rest(id, "person")
  })

  test("a first legacy revive refuses a new program default that takes a carried name before writing it", async () => {
    const { host, writer } = await world()
    const carried = "---\nname: shared\ndescription: Conversation rule.\n---\nKeep this.\n"
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Old carry", program: fakeProgram, skills: { shared: carried } })
    await host.rest(id, "person")
    await writer.write(document => ({ ...document, stations: document.stations.map(station => ({
      ...station, sessions: station.sessions.map(session => {
        if (session.id !== id || !isConfiguredAgentSession(session)) return session
        const { skills: _pin, ...oldRun } = session.run
        return { ...session, launch: { ...session.launch, skills: ["shared"] }, run: oldRun }
      }),
    })) }))
    const own = "---\nname: shared\ndescription: Program rule.\n---\nDo not overwrite.\n"
    await expect(host.revive(id, { by: "person", then: "continue", program: { ...fakeProgram, skills: { shared: own } } })).rejects.toThrow(/program's own/)
    expect(recordOf(writer, id)?.alive).toBe(false)
    expect(runOf(writer, id).skills).toBeUndefined()
    expect(await Bun.file(join(runOf(writer, id).stateDir!, "tend-skills", "skills", "shared", "SKILL.md")).text()).toBe(carried)
  })

  test("a target program cannot overwrite a carried skill during a switch", async () => {
    const { host, writer } = await world()
    const carried = "---\nname: shared\ndescription: Conversation rule.\n---\nKeep this.\n"
    const other = "---\nname: shared\ndescription: Program rule.\n---\nA different skill.\n"
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Keep", program: fakeProgram, skills: { shared: carried } })
    const before = runOf(writer, id)
    await expect(host.switchProgram(id, { ...fakeAgent({ executable: process.execPath }), id: "fake-b", skills: { shared: other } })).rejects.toThrow(/program's own/)
    expect(runOf(writer, id)).toEqual(before)
    expect(recordOf(writer, id)?.alive).toBe(true)
    expect(await Bun.file(join(before.stateDir!, "tend-skills", "skills", "shared", "SKILL.md")).text()).toBe(carried)
    await host.rest(id, "person")
  })

  test("a switched run records empty defaults rather than adopting later ones", async () => {
    const { host, writer } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Switch empty", program: fakeProgram })
    const target = { ...fakeAgent({ executable: process.execPath }), id: "fake-b" }
    await host.switchProgram(id, target)
    expect(runOf(writer, id).skills).toEqual({})
    expect(recordOf(writer, id)?.launch).toEqual({ kind: "configured-agent", skills: {} })
    await host.rest(id, "person")
    const later = "---\nname: later\ndescription: New default.\n---\nAdded later.\n"
    await host.revive(id, { by: "person", then: "continue", program: { ...target, skills: { later }, command: input => {
      if (input.skills !== undefined) throw new Error("The switched run acquired new defaults.")
      return target.command(input)
    } } })
    expect(runOf(writer, id).skills).toEqual({})
    await host.rest(id, "person")
  })

  test("a run carries its program's skills and the conversation's own: pinned at spawn, kept at revive, the target's own after a switch", async () => {
    const { host, writer } = await world()
    const skill = (name: string, words: string) => `---\nname: ${name}\ndescription: Read first.\n---\n${words}\n`
    const handed: { program: string; skills: unknown }[] = []
    const watching = (program: AgentProgram): AgentProgram => ({
      ...program,
      command: (input) => {
        handed.push({ program: program.id, skills: input.skills })
        return program.command(input)
      },
    })
    const first = watching({ ...fakeProgram, skills: { "first-own": skill("first-own", "The first program's.") } })
    const second = watching({ ...fakeAgent({ executable: process.execPath }), id: "fake-b", skills: { "second-own": skill("second-own", "The second program's.") } })
    const assistant = skill("day-assistant", "You are the assistant.")
    const digest = (source: string) => createHash("sha256").update(source).digest("hex")
    const firstSource = skill("first-own", "The first program's.")
    const secondSource = skill("second-own", "The second program's.")
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Assistant", program: first, skills: { "day-assistant": assistant } })
    const fileOf = (root: string, name: string) => Bun.file(join(root, "skills", name, "SKILL.md")).text()
    expect(recordOf(writer, id)?.launch).toEqual({ kind: "configured-agent", skills: { "day-assistant": digest(assistant) } })
    expect(runOf(writer, id).skills).toEqual({ "first-own": digest(firstSource) })
    const spawned = handed.at(-1)!.skills as { root: string; names: string[] }
    expect(spawned).toEqual({ root: join(runOf(writer, id).stateDir!, "tend-skills"), names: ["first-own", "day-assistant"] })
    expect(await fileOf(spawned.root, "day-assistant")).toBe(assistant)
    expect(await fileOf(spawned.root, "first-own")).toBe(skill("first-own", "The first program's."))
    await host.rest(id, "person")
    await host.revive(id, { by: "person", then: "continue", program: watching({ ...first, skills: { "first-own": skill("first-own", "Edited since.") } }) })
    expect(handed.at(-1)).toEqual({ program: fakeProgram.id, skills: spawned })
    expect(await fileOf(spawned.root, "first-own")).toBe(skill("first-own", "The first program's."))
    await host.switchProgram(id, second)
    const switched = handed.at(-1)!.skills as { root: string; names: string[] }
    expect(handed.at(-1)!.program).toBe("fake-b")
    expect(switched).toEqual({ root: join(runOf(writer, id).stateDir!, "tend-skills"), names: ["second-own", "day-assistant"] })
    expect(await fileOf(switched.root, "day-assistant")).toBe(assistant)
    expect(runOf(writer, id).skills).toEqual({ "second-own": digest(secondSource) })
    expect(recordOf(writer, id)?.launch).toEqual({ kind: "configured-agent", skills: { "day-assistant": digest(assistant) } })
    await host.rest(id, "person")
  })

  test("a run pinned before programs carried skills takes its program's at its first revive", async () => {
    const { host, writer } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Older", program: fakeProgram })
    await host.rest(id, "person")
    await writer.write((document) => ({ ...document, stations: document.stations.map(station => ({
      ...station, sessions: station.sessions.map(session => {
        if (session.id !== id || !isConfiguredAgentSession(session)) return session
        const { skills: _pin, ...oldRun } = session.run
        const { skills: _ownPin, ...oldLaunch } = session.launch
        return { ...session, launch: oldLaunch, run: oldRun }
      }),
    })) }))
    expect(runOf(writer, id).skills).toBeUndefined()
    let handed: unknown
    const source = "---\nname: later-own\ndescription: Read first.\n---\nLater.\n"
    await host.revive(id, { by: "person", then: "continue", program: { ...fakeProgram, skills: { "later-own": source }, command: (input) => { handed = input.skills; return fakeProgram.command(input) } } })
    expect(handed).toEqual({ root: join(runOf(writer, id).stateDir!, "tend-skills"), names: ["later-own"] })
    expect(runOf(writer, id).skills).toEqual({ "later-own": createHash("sha256").update(source).digest("hex") })
    expect(recordOf(writer, id)?.launch).toEqual({ kind: "configured-agent", skills: {} })
    await host.rest(id, "person")
  })

  test("a failed first legacy revive can replace its unpinned default without touching carried pins", async () => {
    const { host, writer } = await world()
    const carried = "---\nname: carried\ndescription: Conversation rule.\n---\nPinned conversation.\n"
    const older = "---\nname: own\ndescription: Program rule.\n---\nFirst attempt.\n"
    const corrected = "---\nname: own\ndescription: Program rule.\n---\nCorrected default.\n"
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Legacy retry", program: fakeProgram, skills: { carried } })
    await host.rest(id, "person")
    await writer.write(document => ({ ...document, stations: document.stations.map(station => ({
      ...station, sessions: station.sessions.map(session => {
        if (session.id !== id || !isConfiguredAgentSession(session)) return session
        const { skills: _pin, ...oldRun } = session.run
        return { ...session, run: oldRun }
      }),
    })) }))
    const recordedLaunch = recordOf(writer, id)!.launch
    await expect(host.revive(id, { by: "person", then: "continue", program: {
      ...fakeProgram, skills: { own: older }, command: () => { throw new Error("the old default prevented launch") },
    } })).rejects.toThrow(/old default prevented launch/)
    expect(runOf(writer, id).skills).toBeUndefined()
    expect(recordOf(writer, id)?.launch).toEqual(recordedLaunch)
    const folder = join(runOf(writer, id).stateDir!, "tend-skills", "skills")
    expect(await Bun.file(join(folder, "own", "SKILL.md")).text()).toBe(older)
    expect(await Bun.file(join(folder, "carried", "SKILL.md")).text()).toBe(carried)

    await host.revive(id, { by: "person", then: "continue", program: { ...fakeProgram, skills: { own: corrected } } })
    expect(runOf(writer, id).skills).toEqual({ own: createHash("sha256").update(corrected).digest("hex") })
    expect(recordOf(writer, id)?.launch).toEqual(recordedLaunch)
    expect(await Bun.file(join(folder, "own", "SKILL.md")).text()).toBe(corrected)
    expect(await Bun.file(join(folder, "carried", "SKILL.md")).text()).toBe(carried)
    await host.rest(id, "person")
  })

  test("a first legacy revive pins empty even when later program declarations gain skills", async () => {
    const { host, writer } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Old empty", program: fakeProgram })
    await host.rest(id, "person")
    await writer.write(document => ({ ...document, stations: document.stations.map(station => ({
      ...station, sessions: station.sessions.map(session => {
        if (session.id !== id || !isConfiguredAgentSession(session)) return session
        const { skills: _program, ...oldRun } = session.run
        const { skills: _conversation, ...oldLaunch } = session.launch
        return { ...session, launch: oldLaunch, run: oldRun }
      }),
    })) }))
    await host.revive(id, { by: "person", then: "continue", program: fakeProgram })
    expect(runOf(writer, id).skills).toEqual({})
    expect(recordOf(writer, id)?.launch).toEqual({ kind: "configured-agent", skills: {} })
    await host.rest(id, "person")
    const later = "---\nname: later\ndescription: New default.\n---\nAdded after migration.\n"
    await host.revive(id, { by: "person", then: "continue", program: { ...fakeProgram, skills: { later }, command: input => {
      if (input.skills !== undefined) throw new Error("A migrated empty run acquired new defaults.")
      return fakeProgram.command(input)
    } } })
    expect(runOf(writer, id).skills).toEqual({})
    await host.rest(id, "person")
  })

  test("a conversation's skill may not take its program's name", async () => {
    const { host } = await world()
    const source = "---\nname: shared\ndescription: Read first.\n---\nMine.\n"
    await expect(host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Clash", program: { ...fakeProgram, skills: { shared: source } }, skills: { shared: source } }))
      .rejects.toThrow(/the program's own/)
  })

  test("the program chooser supplies a custom adapter its pinned and carried skills without rewriting sources", async () => {
    const { host, writer } = await world()
    const source = "---\nname: own\ndescription: Program instructions.\n---\nOriginal.\n"
    const carried = "---\nname: notes\ndescription: Conversation instructions.\n---\nKeep notes.\n"
    const program: AgentProgram = { ...fakeProgram, skills: { own: source }, command: (input) => {
      if (input.skills === undefined || !input.skills.names.includes("own") || !input.skills.names.includes("notes")) throw new Error("Missing instructions.")
      return fakeProgram.command(input)
    } }
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Skill-dependent", program, skills: { notes: carried } })
    const before = recordOf(writer, id)
    const choices = await host.programs(id, [program])
    expect(choices.programs[0]?.available).toBe(true)
    expect(recordOf(writer, id)).toEqual(before)
    await host.rest(id, "person")
  })

  test("changed, missing, linked or exposed pinned sources refuse revive without changing the resting record", async () => {
    const { host, writer } = await world()
    const source = "---\nname: own\ndescription: Program rule.\n---\nKeep this unchanged.\n"
    for (const condition of ["changed", "missing", "symlink", "hardlink", "exposed-directory", "linked-directory"] as const) {
      const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: condition, program: { ...fakeProgram, skills: { own: source } } })
      await host.rest(id, "person")
      const before = recordOf(writer, id)!
      const file = join(runOf(writer, id).stateDir!, "tend-skills", "skills", "own", "SKILL.md")
      if (condition === "changed") writeFileSync(file, source.replace("unchanged", "modified"))
      if (condition === "missing") rmSync(file)
      if (condition === "symlink" || condition === "hardlink") {
        const outside = join(fixtureDirectory("tend-skill-external-"), "SKILL.md")
        writeFileSync(outside, source)
        rmSync(file)
        if (condition === "symlink") symlinkSync(outside, file)
        else linkSync(outside, file)
      }
      if (condition === "exposed-directory") await chmod(dirname(file), 0o755)
      if (condition === "linked-directory") {
        const external = fixtureDirectory("tend-skill-folder-outer-")
        writeFileSync(join(external, "SKILL.md"), source)
        renameSync(dirname(file), `${dirname(file)}-aside`)
        symlinkSync(external, dirname(file))
      }
      await expect(host.revive(id, { by: "person", then: "continue", program: fakeProgram })).rejects.toThrow(/skill|directory/)
      expect(recordOf(writer, id)).toEqual(before)
    }
  })

  test("a recorded skill directory outside the conversation store is never read on revive", async () => {
    const { host, writer } = await world()
    const source = "---\nname: own\ndescription: Program rule.\n---\nOriginal.\n"
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Bounded", program: { ...fakeProgram, skills: { own: source } } })
    await host.rest(id, "person")
    const external = fixtureDirectory("tend-skill-untrusted-")
    await writer.write(document => ({ ...document, stations: document.stations.map(station => ({
      ...station, sessions: station.sessions.map(session => session.id === id && isConfiguredAgentSession(session)
        ? { ...session, run: { ...session.run, stateDir: external } }
        : session),
    })) }))
    const before = recordOf(writer, id)
    await expect(host.revive(id, { by: "person", then: "continue", program: fakeProgram })).rejects.toThrow(/outside Tend's conversation store/)
    expect(recordOf(writer, id)).toEqual(before)
  })

  test("fork and switch refuse an altered carried source without changing the source run", async () => {
    const { host, writer } = await world()
    const source = "---\nname: carried\ndescription: Conversation rule.\n---\nOriginal.\n"
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Source", program: fakeProgram, skills: { carried: source } })
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: null, message: "fork here" }, PERSON), "You said: fork here")
    const point = await until(() => host.transcript(id)?.items.find(row => row.item.role === "user" && row.cursor !== undefined), "the fork point")
    const before = runOf(writer, id)
    writeFileSync(join(before.stateDir!, "tend-skills", "skills", "carried", "SKILL.md"), source.replace("Original", "Changed"))
    await expect(host.fork(id, point.cursor!, { program: fakeProgram })).rejects.toThrow(/skill/)
    await expect(host.switchProgram(id, { ...fakeAgent({ executable: process.execPath }), id: "fake-b" })).rejects.toThrow(/skill/)
    expect(runOf(writer, id)).toEqual(before)
    expect(recordOf(writer, id)?.alive).toBe(true)
    await host.rest(id, "person")
  })

  test("program and conversation share one 32-skill limit at spawn", async () => {
    const { host, writer } = await world()
    const skills = Object.fromEntries(Array.from({ length: 32 }, (_, index) => {
      const name = `own-${index}`
      return [name, `---\nname: ${name}\ndescription: Program rule.\n---\nRule.\n`]
    }))
    await expect(host.spawnInto("workers", { keepAlive: false, by: "person",
      displayName: "Too many", program: { ...fakeProgram, skills },
      skills: { carried: "---\nname: carried\ndescription: Conversation rule.\n---\nRule.\n" },
    })).rejects.toThrow(/at most 32/)
    expect(writer.current().stations[0]?.sessions).toEqual([])
  })

  test("a fork carries the source's skills into its own state", async () => {
    const { host, writer } = await world()
    const source = "---\nname: notes\ndescription: Read first.\n---\nKeep notes.\n"
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Source", program: fakeProgram, skills: { notes: source } })
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: null, message: "fork here" }, PERSON), "You said: fork here")
    const point = await until(() => host.transcript(id)?.items.find(row => row.item.role === "user" && row.cursor !== undefined), "the fork point")
    const forked = await host.fork(id, point.cursor!, { program: fakeProgram })
    const forkId = forked.id!
    expect(recordOf(writer, forkId)?.launch).toEqual({ kind: "configured-agent", skills: { notes: createHash("sha256").update(source).digest("hex") } })
    expect(await Bun.file(join(runOf(writer, forkId).stateDir!, "tend-skills", "skills", "notes", "SKILL.md")).text()).toBe(source)
    await host.rest(forkId, "person")
    await host.rest(id, "person")
  })

  test("a conversation that names no skills hands its program none", async () => {
    const { host, writer } = await world()
    let handed: unknown = "unset"
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Plain", program: { ...fakeProgram, command: (input) => { handed = input.skills; return fakeProgram.command(input) } } })
    expect(handed).toBeUndefined()
    expect(recordOf(writer, id)?.launch).toEqual({ kind: "configured-agent", skills: {} })
    await host.rest(id, "person")
  })

  test("the sent list belongs to the session: a program switch keeps it", async () => {
    const { host, writer } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Switcher", program: fakeProgram })
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", message: "typed before", recall: "typed before" }, PERSON), "You said: typed before")
    await host.switchProgram(id, { ...fakeAgent({ executable: process.execPath }), id: "fake-b" })
    expect(runOf(writer, id).program).toBe("fake-b")
    expect(runOf(writer, id).sent).toEqual(["typed before"])
    expect(host.transcript(id)?.sent).toEqual(["typed before"])
    await host.rest(id, "person")
  })

  test("an accepted prompt reads running before its program says a word, and settles with the turn", async () => {
    const { host, writer } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Silent start", program: fakeProgram })
    await host.prompt(id, { delivery: "queue", message: "stall-silently", recall: null }, PERSON)
    expect(host.transcript(id)?.status).toBe("running")
    await host.abort(id, "person")
    await until(() => host.transcript(id)?.status === "idle" ? true : undefined, "the stopped turn")
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", message: "after", recall: null }, PERSON), "You said: after")
    await host.rest(id, "person")
  })

  test("an accepted prompt is stamped with the clock's instant; a refused prompt is not", async () => {
    const stampClock = testClock({ startsAt: 1_700_000_000_000 })
    const accepted = await world({ hostTimers: stampClock.timers, hostClock: stampClock })
    const { id } = await accepted.host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Stamped", program: fakeProgram })
    await accepted.host.prompt(id, { delivery: "queue", message: "stamp me", recall: null }, PERSON)
    await until(() => recordOf(accepted.writer, id)?.lastPromptAt === new Date(stampClock.now()).toISOString() ? true : undefined, "the prompt stamp")

    const refuseClock = testClock({ startsAt: 1_700_000_000_000 })
    const refusing = handDrivenPiChild(command => command === "prompt")
    const denied = await world({ spawnProcess: () => refusing.process as never, hostTimers: refuseClock.timers, hostClock: refuseClock })
    const { id: refusedId } = await denied.host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Refused", program: fakeProgram })
    await expect(denied.host.prompt(refusedId, { delivery: "queue", message: "do not stamp", recall: null }, PERSON)).rejects.toThrow(/refused the command/)
    expect(recordOf(denied.writer, refusedId)?.lastPromptAt).toBeUndefined()
  })

  test("the person's accepted prompt is heard with its words; a station's prompt, mail and a refused prompt are not", async () => {
    const { host, writer, prompted } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Heard", program: fakeProgram })
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", message: "Push it.", recall: null }, spokenByStation("workers")), "You said: Push it.")
    await settledTurn(host, writer, id, () => host.deliverMail(id, `${MAIL_DELIVERY_HEADER} Coordination messages.\n\nfrom the user · message 1\nreview the PR`, "queue", "now"), "review the PR")
    expect(prompted).toEqual([])
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", message: "Fix the flaky test", recall: "Fix the flaky test" }, PERSON), "You said: Fix the flaky test")
    expect(prompted).toEqual([{ sessionId: id, words: "Fix the flaky test" }])
    await host.rest(id, "person")

    const refusing = handDrivenPiChild(command => command === "prompt")
    const denied = await world({ spawnProcess: () => refusing.process as never })
    const { id: refusedId } = await denied.host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Refused", program: fakeProgram })
    await expect(denied.host.prompt(refusedId, { delivery: "queue", message: "unheard", recall: null }, PERSON)).rejects.toThrow(/refused the command/)
    expect(denied.prompted).toEqual([])
  })

  test("mail spoken into a conversation is not the person's prompt: no prompt stamp, no recall history", async () => {
    const stampClock = testClock({ startsAt: 1_700_000_000_000 })
    const { host, writer } = await world({ hostTimers: stampClock.timers, hostClock: stampClock })
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Mailed", program: fakeProgram })
    await settledTurn(host, writer, id, () => host.deliverMail(id, `${MAIL_DELIVERY_HEADER} Coordination messages.\n\nfrom the user · message 1\nreview the PR`, "queue", "now"), "review the PR")
    expect(recordOf(writer, id)?.lastPromptAt).toBeUndefined()
    expect(host.transcript(id)?.sent).toEqual([])
    const mailRow = host.transcript(id)!.items.find(row => row.item.role === "user")
    expect(mailRow?.said).toEqual({ letters: [{ from: { kind: "user" }, mail: { via: null, tags: [], revision: 1 }, content: { kind: "words", body: "review the PR" } }] })
    expect(mailRow?.turn).toBeUndefined()
    await host.rest(id, "person")
  })

  test("framed mail waiting for a turn to end carries its letters in the queue", async () => {
    const { host } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Busy", program: fakeAgent({ executable: process.execPath, deliveries: [] }) })
    await host.prompt(id, { delivery: "queue", recall: null, message: "ask me now" }, PERSON)
    await until(() => host.transcript(id)?.pendingRequests[0], "the permission ask")
    const framed = `${MAIL_DELIVERY_HEADER} Coordination messages.\n\nfrom station workers · message 4\nPR #12 is green.`
    await host.deliverMail(id, framed, "queue", "now")
    expect(host.transcript(id)?.queue).toEqual([{
      delivery: "queue",
      message: framed,
      said: { letters: [{ from: FROM_WORKERS, mail: { via: null, tags: [], revision: 4 }, content: { kind: "words", body: "PR #12 is green." } }] },
    }])
    await host.rest(id, "person")
  })

  test("a prompt a station speaks is the station's row, named by the station's title: no prompt stamp, no recall history, and kept by its turn for the transcript at rest", async () => {
    const stampClock = testClock({ startsAt: 1_700_000_000_000 })
    const { host, writer } = await world({ hostTimers: stampClock.timers, hostClock: stampClock })
    const brief = "Fix PR #12 at head 4f3a.\nUse the pr-fix-agent skill."
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Fixer", program: fakeProgram, prompt: { message: brief, voice: spokenByStation("workers") } })
    await until(() => said(host, id).includes("You said: Fix PR #12") && host.transcript(id)?.status === "idle" ? true : undefined, "the brief's turn")
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", message: "Push it.", recall: null }, spokenByStation("workers")), "You said: Push it.")
    const rows = host.transcript(id)!.items.filter(row => row.item.role === "user")
    expect(rows.map(row => row.said?.letters.map(letter => letter.from))).toEqual([[FROM_WORKERS], [FROM_WORKERS]])
    expect(rows.map(row => row.turn)).toEqual([undefined, undefined])
    expect(recordOf(writer, id)?.lastPromptAt).toBeUndefined()
    expect(host.transcript(id)?.sent).toEqual([])
    const kept = await writer.files.sentTurns(id)
    expect(Object.fromEntries(kept)).toEqual({
      [spokenTurnKey("", brief, 0)]: { by: { kind: "station", stationId: "workers" } },
      [spokenTurnKey("", "Push it.", 0)]: { by: { kind: "station", stationId: "workers" } },
    })
    await host.rest(id, "person")
  })

  test("the same words from a station and from the person are each their own turn, live and read again", async () => {
    const { host, writer } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Pusher", program: fakeProgram })
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", message: "Push it.", recall: null }, spokenByStation("workers")), "You said: Push it.")
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", message: "Push it.", recall: "Push it." }, PERSON), "Push it.")
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", message: "Push it.", recall: null }, spokenByStation("workers")), "Push it.")
    const speakers = () => host.transcript(id)!.items.filter(row => row.item.role === "user").map(row => row.said?.letters.map(letter => letter.from) ?? "person")
    await until(() => speakers().length === 3 ? true : undefined, "three turns")
    expect(speakers()).toEqual([[FROM_WORKERS], "person", [FROM_WORKERS]])
    expect(recordOf(writer, id)?.lastPromptAt).toBeDefined()
    await host.rest(id, "person")
  })

  test("a fork carries who said each row it copies", async () => {
    const { host, writer } = await world()
    const brief = "Fix PR #12 at head 4f3a."
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Brancher", program: fakeProgram, prompt: { message: brief, voice: spokenByStation("workers") } })
    await until(() => said(host, id).includes("You said: Fix PR #12") && host.transcript(id)?.status === "idle" ? true : undefined, "the brief's turn")
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: "second attempt", message: "second attempt" }, PERSON), "You said: second attempt")
    const point = host.transcript(id)!.items.find(row => row.item.role === "user" && JSON.stringify(row.item).includes("second attempt"))!
    const forked = await host.fork(id, point.cursor!, { program: fakeProgram })
    const carried = host.transcript(forked.id!)!.items.filter(row => row.item.role === "user")
    expect(carried.map(row => row.said?.letters.map(letter => letter.from) ?? "person")).toEqual([[FROM_WORKERS]])
    expect(await carriedText(writer, forked.id!)).toContain('"said"')
    await host.rest(forked.id!, "person")
    await host.rest(id, "person")
  })

  test("a conversation kept alive stays so across a program switch, a restart and a revive, and a fork of it is a new conversation the idle release may stop", async () => {
    const { host, writer } = await world()
    const id = (await spawnSettled(host, writer, { displayName: "Kept", program: fakeProgram, keepAlive: true }, "first attempt")).id
    const switched = { ...fakeAgent({ executable: process.execPath }), id: "fake-b" }
    await host.switchProgram(id, switched)
    expect(runOf(writer, id).keepAlive).toBe(true)
    await host.restart(id, switched, "person")
    expect(runOf(writer, id).keepAlive).toBe(true)
    await host.rest(id, "person")
    await host.revive(id, { by: "person", then: "words", program: switched })
    expect(runOf(writer, id).keepAlive).toBe(true)
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: "second attempt", message: "second attempt" }, PERSON), "You said: second attempt")
    const point = host.transcript(id)!.items.find(row => row.item.role === "user" && JSON.stringify(row.item).includes("second attempt"))!
    const forked = await host.fork(id, point.cursor!, { program: switched })
    expect(runOf(writer, forked.id!).keepAlive).toBe(false)
    await host.rest(forked.id!, "person")
    await host.rest(id, "person")
  })

  test("a station's prompt waiting for the turn to end is the station's, and withdraw leaves it queued", async () => {
    const { host } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Station waits", program: fakeProgram, prompt: { message: "ask me", voice: PERSON } })
    const request = await until(() => host.transcript(id)?.pendingRequests[0], "confirmation")
    await host.prompt(id, { recall: "mine typed", message: "mine", delivery: "queue" }, PERSON)
    await host.prompt(id, { recall: null, message: "Rebase onto main.", delivery: "queue" }, spokenByStation("prs"))
    await until(() => host.transcript(id)?.queue.length === 2 ? true : undefined, "the queue")
    expect(host.transcript(id)?.queue.map(row => row.said?.letters.map(letter => letter.from) ?? "person")).toEqual(["person", [{ kind: "station", stationId: "prs", title: "prs" }]])
    expect(await host.withdraw(id, null)).toEqual({ withdrawn: [{ message: "mine", recall: "mine typed", attachments: [] }] })
    expect(host.transcript(id)?.queue.map(row => row.message)).toEqual(["Rebase onto main."])
    await host.respond(id, request.requestId, { kind: "choice", value: "yes" })
    await until(() => said(host, id).includes("You said: Rebase onto main.") ? true : undefined, "the station's prompt after the turn")
  })

  test("mail to a switched conversation carries its retained history instead of waiting for the composer", async () => {
    const { host, writer } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Switched reviewer", program: fakeProgram })
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", message: "typed before", recall: "typed before" }, PERSON), "You said: typed before")
    await host.switchProgram(id, { ...fakeAgent({ executable: process.execPath }), id: "fake-b" })
    await settledTurn(host, writer, id, () => host.deliverMail(id, "review the PR", "queue", "now"), "review the PR")
    const heard = host.transcript(id)!.items.map(row => textOfItem(row.item)).join("\n")
    expect(heard).toContain("typed before")
    await settledTurn(host, writer, id, () => host.deliverMail(id, "and the second brief", "queue", "now"), "You said: and the second brief")
    await host.rest(id, "person")
  })

  test("a resting draft survives daemon restart and clears without a tombstone", async () => {
    const { host, writer, directory } = await world()
    const id = "sess-draft"
    await writer.write((document) => ({
      ...document,
      stations: document.stations.map((station) =>
        station.id === "workers"
          ? {
              ...station,
              sessions: [
                {
                  id,
                  callsign: `called-${id}`,
                  identityRevision: 0,
                  displayName: "Draft keeper",
                  alive: false,
                  machine: "local",
                  terminal: "fake-pi",
                  terminalSessionId: null,
                  token: "draft-token",
                  launch: { executable: "bun" },
                  card: { station: null, agent: null }, asks: [], board: { template: { id: "blank", regions: [] }, proposals: [] },
                  run: {
                    kind: "conversation" as const,
                    keepAlive: false, rest: { kind: "none" as const },
                    program: "fake-pi",
                    stateDir: join(directory, "conversations", id),
                    summary: {
                      status: "exited" as const,
                      revision: 0,
                      epoch: 1,
                      pendingRequests: 0,
                    },
                  },
                },
              ],
            }
          : station,
      ),
    }))

    await host.draft(id, "keep this thought")

    const standing = recordOf(writer, id)?.run
    if (standing?.kind !== "conversation") throw new Error("unreachable")
    expect(standing.draft).toBe("keep this thought")
    await expect(
      host.draft(
        id,
        "🙂".repeat(Math.floor(CONVERSATION_DRAFT_MAX_BYTES / 4) + 1),
      ),
    ).rejects.toThrow(/UTF-8 bytes/)

    await host.stop()
    await writer.close()
    for (const entry of worlds.splice(0)) await entry.runtime.dispose()
    const rebooted = await rebootedWorld(directory)
    await rebooted.host.bootReconcile()
    const resting = recordOf(rebooted.writer, id)?.run
    if (resting?.kind !== "conversation") throw new Error("unreachable")
    expect(resting.draft).toBe("keep this thought")

    await rebooted.host.draft(id, "")
    const cleared = recordOf(rebooted.writer, id)?.run
    if (cleared?.kind !== "conversation") throw new Error("unreachable")
    expect(Object.hasOwn(cleared, "draft")).toBe(false)
  })

  test("fork spawns a new session before the selected message, leaving the source and its history untouched", async () => {
    const { host, writer } = await world()
    const program = fakeAgent({ executable: process.execPath })
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Branching conversation", program }, "first attempt")
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: null, message: "second attempt" }, PERSON), "You said: second attempt")
    const point = await until(
      () => host.transcript(id)?.items.find(row => row.item.role === "user" && row.cursor !== undefined && JSON.stringify(row.item).includes("second attempt")),
      "the fork point",
    )
    const sourceBefore = JSON.stringify({ program: runOf(writer, id).program, stateDir: runOf(writer, id).stateDir, epoch: runOf(writer, id).summary.epoch })
    const lines: Parameters<Parameters<typeof host.subscribe>[1]>[0][] = []
    host.subscribe(id, (line) => lines.push(line))

    await expect(host.fork(id, "nope", { program })).rejects.toThrow(/not a message/)
    const forked = await host.fork(id, point.cursor!, { program })

    expect(forked.cancelled).toBe(false)
    expect(forked.text).toBe("second attempt")
    expect(forked.id).toBeTruthy()
    expect(forked.id).not.toBe(id)
    expect(JSON.stringify({ program: runOf(writer, id).program, stateDir: runOf(writer, id).stateDir, epoch: runOf(writer, id).summary.epoch })).toBe(sourceBefore)
    expect(said(host, id)).toContain("You said: first attempt")
    expect(said(host, id)).toContain("You said: second attempt")
    expect(runOf(writer, id).summary.epoch).toBe(1)
    expect(lines.some((line) => line.type === "hello" && line.epoch === 2)).toBe(false)

    const created = runOf(writer, forked.id!)
    expect(created.program).toBe("fake-agent")
    expect(created.draft).toBe("second attempt")
    expect(created.handoff?.lifecycle).toBe("pending")
    expect(created.handoff?.from).toBe("fake-agent")
    expect((await carriedText(writer, forked.id!))).toContain("first attempt")
    expect((await carriedText(writer, forked.id!))).not.toContain("second attempt")
    expect(existsSync(fakeSessionFileOf(created.stateDir!))).toBe(false)
    const newTranscript = await until(
      () => {
        const current = host.transcript(forked.id!)
        return current !== undefined && current.items.length > 0 ? current : undefined
      },
      "the new session",
    )
    expect(JSON.stringify(newTranscript.items)).toContain("first attempt")
    expect(JSON.stringify(newTranscript.items)).not.toContain("second attempt")
    await host.rest(forked.id!, "person")
  })

  test("a Tendy started in a station that is not running gets the starter board the station saved", async () => {
    const { host, writer } = await world()
    await writer.write((document) => ({ ...document, stations: document.stations.map((station) => ({ ...station, starterBoard: "garden" as const })) }))
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Saved board", program: fakeProgram })
    expect(recordOf(writer, id)?.board.template.id).toBe("garden")
    await host.rest(id, "person")
  })

  describe("a fork grows beside its original", () => {
    const leadRecord = (document: StateDocument): SessionRecord => ({ ...document.stations[0]!.sessions[0]!, id: "sess-lead", callsign: "lead-call", token: "tok-lead", displayName: "Lead" })
    const forkable = async (leads: { childRoles: string[] }) => {
      const { host, writer } = await world()
      const program = fakeAgent({ executable: process.execPath })
      const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Under the lead", program }, "first attempt")
      await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: null, message: "second attempt" }, PERSON), "You said: second attempt")
      const point = await until(
        () => host.transcript(id)?.items.find(row => row.item.role === "user" && row.cursor !== undefined && JSON.stringify(row.item).includes("second attempt")),
        "the fork point",
      )
      await writer.write((document) => ({
        ...document,
        stations: [
          ...document.stations.map((station) => ({ ...station, sessions: station.sessions.map((session) => (session.id === id ? { ...session, parentId: "sess-lead" } : session)) })),
          { id: "leads", title: "Leads", updatedRevision: 0, draw: null, view: null, conditions: [], childRoles: leads.childRoles, sessions: [leadRecord(document)] },
        ],
      }))
      return { host, writer, id, program, cursor: point.cursor! }
    }

    test("a fork keeps its original's parent", async () => {
      const { host, writer, id, program, cursor } = await forkable({ childRoles: ["workers"] })
      const forked = await host.fork(id, cursor, { program })
      expect(recordOf(writer, forked.id!)?.parentId).toBe("sess-lead")
      await host.rest(forked.id!, "person")
    })

    test("a fork is refused when its original's parent is archived", async () => {
      const { host, writer, id, program, cursor } = await forkable({ childRoles: ["workers"] })
      await writer.write((document) => ({
        ...document,
        stations: document.stations.map((station) => (station.id === "leads" ? { ...station, sessions: [] } : station)),
        archived: [{ stationId: "leads", session: leadRecord(document) }],
      }))
      const before = writer.current().stations.flatMap((station) => station.sessions).length
      await expect(host.fork(id, cursor, { program })).rejects.toThrow('The Tendy "sess-lead" is archived. Restore it first, or start this one under another Tendy.')
      expect(writer.current().stations.flatMap((station) => station.sessions)).toHaveLength(before)
    })

    test("a fork is refused when its original's parent's role no longer offers its role", async () => {
      const { host, writer, id, program, cursor } = await forkable({ childRoles: ["shells"] })
      const before = writer.current().stations.flatMap((station) => station.sessions).length
      await expect(host.fork(id, cursor, { program })).rejects.toThrow('The role "leads" does not offer the role "workers". It offers: shells.')
      expect(writer.current().stations.flatMap((station) => station.sessions)).toHaveLength(before)
    })
  })

  test("a dialog is waiting on the board; the answer takes it back", async () => {
    const { host, writer } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person",
      displayName: "Asker",
      program: fakeProgram,
      prompt: { message: "ask me something", voice: PERSON },
    })

    await until(
      () => {
        const run = recordOf(writer, id)?.run
        return run?.kind === "conversation" && run.summary.status === "waiting"
          ? host.transcript(id)?.pendingRequests[0] : undefined
      },
      "the durable confirm dialog",
    )
    const waiting = runOf(writer, id)
    expect(waiting.summary.status).toBe("waiting")
    expect(waiting.summary.pendingRequests).toBe(1)
    expect(waiting.summary.question).toBe("Run the scripted thing?")
    expect(waiting.summary.ask).toEqual({ requestId: expect.any(String), kind: "permission", options: [{ value: "yes", label: "Yes" }, { value: "no", label: "No" }] })

    const request = host.transcript(id)!.pendingRequests[0]!
    expect(request.detail as object).toMatchObject({ method: "confirm", id: request.requestId })
    await host.respond(id, request.requestId, { kind: "choice", value: "yes" })
    expect(host.transcript(id)?.pendingRequests).toEqual([])
    await until(
      () => runOf(writer, id).summary.status === "idle" ? true : undefined,
      "the answered settle",
    )
    expect(said(host, id)).toContain("You said yes.")
    await expect(host.respond(id, request.requestId, { kind: "choice", value: "yes" })).rejects.toThrow(
      /not pending/,
    )
  })

  test("a setStatus line rides the summary as the agent's hand (S9)", async () => {
    const { host, writer } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person",
      displayName: "Narrator",
      program: fakeProgram,
      prompt: { message: "narrate your work", voice: PERSON },
    })
    await until(() => {
      const record = recordOf(writer, id)
      return record?.run?.kind === "conversation" &&
        record.run.summary.statusLine === "tending the garden"
        ? true
        : undefined
    }, "the status line on the record")
    expect(host.transcript(id)?.statusLine).toBe("tending the garden")
    expect(host.transcript(id)?.widgets).toEqual([])
  })

  test("a spawn's link lands in the record's own commit, and leaves with a child that never stood", async () => {
    const { host, writer } = await world()
    const { id: planner } = await host.spawnInto("workers", { keepAlive: false, by: "person",
      displayName: "Planner",
      program: fakeProgram,
    })
    await writer.write((document: StateDocument) => ({
      ...document,
      stations: document.stations.map((station) => ({
        ...station,
        sessions: station.sessions.map((session) =>
          session.id === planner && session.run?.kind === "conversation"
            ? mapConversationRun(session, (run) => ({
                ...run,
                boards: {
                  plan: {
                    revision: 1,
                    shapes: [{ id: "w", kind: "rect" as const, x: 0, y: 0, w: 100, h: 40 }],
                  },
                },
              }))
            : session,
        ),
      })),
    }))
    const boardOf = () => {
      const run = recordOf(writer, planner)?.run
      if (run?.kind !== "conversation") throw new Error("unreachable")
      return run.boards?.plan
    }
    const before = writer.current().revision
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person",
      displayName: "Worker",
      program: fakeProgram,
      link: { session: planner, board: "plan", shape: "w" },
    })
    const accepted = writer.current()
    expect(recordOf(writer, id)).toBeDefined()
    expect(boardOf()?.shapes[0]?.link).toEqual({ session: id })
    expect(accepted.revision).toBeGreaterThan(before)
    await host.rest(id, "person")
    await writer.write((document: StateDocument) => unlinkSessionInDocument(document, id))
    expect("link" in (boardOf()?.shapes[0] ?? {})).toBe(false)

    await expect(
      host.spawnInto("workers", { keepAlive: false, by: "person",
        displayName: "Stillborn",
        program: { id: "nope", effort: { kind: "none" }, transport: piTransport(), command: () => ({ executable: "/nonexistent/tend-no-such-agent", args: [] }) },
        link: { session: planner, board: "plan", shape: "w" },
      }),
    ).rejects.toThrow()
    expect(
      writer.current().stations[0]!.sessions.map((session) => session.displayName),
    ).toEqual(["Planner", "Worker"])
    expect("link" in (boardOf()?.shapes[0] ?? {})).toBe(false)
  })

  test("permanent archived deletion removes the state directory and uploaded attachments", async () => {
    const { host, writer, files } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person",
      displayName: "Erase fully",
      program: fakeProgram,
    })
    const uploaded = await uploadTestFile(files, {
      machine: "local",
      name: "erase.txt",
      mimeType: "text/plain",
      sizeBytes: 5,
      data: "aGVsbG8=",
      note: null,
    })
    await host.prompt(id, {
      delivery: "queue",
      recall: null,
      message: "Keep this only until deletion.",
      attachments: [uploaded],
    }, PERSON)
    await until(
      () => (rows(host, id) >= 2 ? true : undefined),
      "the settle",
    )
    const run = runOf(writer, id)
    expect(existsSync(run.stateDir!)).toBe(true)
    await expect(files.resolve(uploaded)).resolves.toBeString()
    const lines: string[] = []
    host.subscribe(id, (line) => lines.push(line.type))

    await host.rest(id, "person")
    lines.length = 0
    await host.deleteArchived(id, run)

    expect(lines).toEqual(["end"])
    expect(existsSync(run.stateDir!)).toBe(false)
    await expect(files.resolve(uploaded)).rejects.toThrow("no longer available")
  })

  test("permanent deletion refuses a home outside the store, or a name standing on a link", async () => {
    const { host, directory } = await world()
    const conversations = join(directory, "conversations")
    mkdirSync(conversations, { recursive: true })
    const elsewhere = fixtureDirectory("tend-delete-outside-")
    await expect(host.deleteArchived("sess-x", { stateDir: join(elsewhere, "sess-x") })).rejects.toThrow(/outside Tend's conversation store/)
    await expect(host.deleteArchived("sess-x", { sessionFile: join(elsewhere, "sess-x.jsonl") })).rejects.toThrow(/outside Tend's conversation store/)
    symlinkSync(elsewhere, join(conversations, "sess-link"))
    await expect(host.deleteArchived("sess-link", { stateDir: join(conversations, "sess-link") })).rejects.toThrow(/not a directory/)
    expect(existsSync(elsewhere)).toBe(true)
    await expect(host.deleteArchived("sess-gone", { stateDir: join(conversations, "sess-gone") })).resolves.toBeUndefined()
    await Bun.write(join(conversations, "sess-old.jsonl"), "")
    await expect(host.deleteArchived("sess-old", { sessionFile: join(conversations, "sess-old.jsonl") })).resolves.toBeUndefined()
    expect(existsSync(join(conversations, "sess-old.jsonl"))).toBe(false)
  })

  test("a daemon upgrade drains its child rather than orphaning it, and the next boot reports the session gone", async () => {
    const children: Bun.Subprocess<"pipe", "pipe", "pipe">[] = []
    const { host, writer, directory } = await world({ spawnProcess: input => {
      const child = Bun.spawn([input.executable, ...input.args], { cwd: input.cwd, env: input.env,
        stdin: "pipe", stdout: "pipe", stderr: "pipe" })
      children.push(child)
      return child
    } })
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person",
      displayName: "Upgraded",
      program: fakeProgram,
      prompt: { message: "still here?", voice: PERSON },
    })
    await until(
      () => (rows(host, id) >= 2 ? true : undefined),
      "the settle",
    )
    const child = children[0]!
    expect(child.exitCode).toBeNull()
    expect(recordOf(writer, id)?.alive).toBe(true)

    await host.stop()
    await writer.close()
    for (const entry of worlds.splice(0)) await entry.runtime.dispose()
    expect(await child.exited).not.toBeNull()
    expect(() => process.kill(child.pid, 0)).toThrow()

    const rebooted = await rebootedWorld(directory)
    await rebooted.host.bootReconcile()
    const resting = recordOf(rebooted.writer, id)
    expect(resting?.alive).toBe(false)
    if (resting?.run?.kind !== "conversation") throw new Error("unreachable")
    expect(resting.run.summary.status).toBe("exited")
    expect(resting.run.rest.kind).toBe("released")
    await rebooted.host.revive(id, { by: "person", then: "continue", program: fakeProgram })
    await until(
      () => (recordOf(rebooted.writer, id)?.alive === true ? true : undefined),
      "the revive",
    )
    expect(children).toHaveLength(1)
    const revivedRun = recordOf(rebooted.writer, id)?.run
    if (revivedRun?.kind !== "conversation") throw new Error("unreachable")
    expect(revivedRun.rest.kind).toBe("none")
  })

  test("a daemon restart rests every conversation; revive resumes it whole", async () => {
    const { host, writer, directory } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person",
      displayName: "Survivor",
      program: fakeProgram,
      prompt: { message: "remember this line", voice: PERSON },
    })
    await until(
      () => (rows(host, id) >= 2 ? true : undefined),
      "the settle",
    )
    const before = recordOf(writer, id)!
    expect(before.alive).toBe(true)

    await host.stop()
    await writer.close()
    for (const entry of worlds.splice(0)) await entry.runtime.dispose()

    const rebooted = await rebootedWorld(directory)
    await rebooted.host.bootReconcile()
    const resting = recordOf(rebooted.writer, id)
    expect(resting?.alive).toBe(false)
    if (resting?.run?.kind !== "conversation") throw new Error("unreachable")
    expect(resting.run.summary.status).toBe("exited")
    expect(resting.run.summary.pendingRequests).toBe(0)
    expect(resting.run.rest.kind).toBe("released")
    await expect(
      rebooted.host.prompt(id, { delivery: "queue", recall: null, message: "anyone home?" }, PERSON),
    ).rejects.toThrow(/resting/)

    const restingRows = await rebooted.host.readRestingTranscript(resting.run, piTransport())
    expect(JSON.stringify(restingRows)).toContain("You said: remember this line")
    expect(restingRows.some((row) => row.cursor !== undefined)).toBe(true)
    expect(restingRows.find((row) => row.item.role === "user")?.item.parts).toEqual([{ kind: "text", text: "remember this line" }])

    await expect(rebooted.host.revive(id, { by: "person", then: "continue" })).rejects.toThrow(/unavailable; restore its station\/adapter to resume/)
    expect(recordOf(rebooted.writer, id)?.alive).toBe(false)
    expect(recordOf(rebooted.writer, id)?.inputRevision ?? 0).toBe(resting.inputRevision ?? 0)
    await rebooted.host.revive(id, { by: "person", then: "continue", program: fakeProgram })
    const revived = recordOf(rebooted.writer, id)
    expect(revived?.alive).toBe(true)
    expect(revived?.inputRevision).toBe((resting.inputRevision ?? 0) + 1)
    expect(revived?.token).not.toBe(before.token)
    if (revived?.run?.kind !== "conversation") throw new Error("unreachable")
    expect(revived.run.summary.epoch).toBe(2)
    expect(said(rebooted.host, id)).toContain("You said: remember this line")

    await rebooted.host.prompt(id, { delivery: "queue", recall: null, message: "again" }, PERSON)
    await until(
      () => said(rebooted.host, id).includes("You said: again") ? true : undefined,
      "the second settle",
    )
  })

  test("an older record is read from its file at rest, and moves into a state directory at its first revive with the program at hand", async () => {
    const { host, writer, directory } = await world()
    const conversations = join(directory, "conversations")
    mkdirSync(conversations, { recursive: true })
    const id = "sess-older"
    const sessionFile = join(conversations, `${id}.jsonl`)
    await Bun.write(sessionFile, `${JSON.stringify({ type: "message", id: "a1", parentId: null, message: { role: "user", content: "written by the old daemon" } })}\n`)
    const older: SessionRecord = {
      id, callsign: `called-${id}`, identityRevision: 0, displayName: "Older", alive: false, machine: "local", terminal: "fake-pi", terminalSessionId: null, token: "old-token",
      launch: { executable: "bun", args: [FAKE_PI, "--mode", "rpc", "--session", sessionFile] },
      card: { station: null, agent: null }, asks: [], board: { template: { id: "blank", regions: [] }, proposals: [] },
      run: { kind: "conversation", keepAlive: false, rest: { kind: "none" as const }, program: "fake-pi", sessionFile, summary: { status: "exited", revision: 0, epoch: 1, pendingRequests: 0 } },
    }
    await writer.write((document) => ({ ...document, stations: document.stations.map((station) => station.id === "workers" ? { ...station, sessions: [older] } : station) }))

    expect(JSON.stringify(await host.readRestingTranscript(runOf(writer, id), piTransport()))).toContain("written by the old daemon")

    await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Primer", program: fakeProgram })
    await host.revive(id, { by: "person", then: "continue" })
    expect(runOf(writer, id).sessionFile).toBe(sessionFile)
    expect(runOf(writer, id).stateDir).toBeUndefined()
    expect(said(host, id)).toContain("written by the old daemon")
    await host.rest(id, "person")

    await host.revive(id, { by: "person", then: "continue", program: fakeProgram })
    const migrated = runOf(writer, id)
    expect(migrated.stateDir).toBe(join(conversations, id))
    expect(migrated).not.toHaveProperty("sessionFile")
    expect(existsSync(sessionFile)).toBe(false)
    expect(existsSync(join(conversations, id, "session.jsonl"))).toBe(true)
    expect(rawLaunchOf(writer, id).args).toContain(join(conversations, id, "session.jsonl"))
    expect(said(host, id)).toContain("written by the old daemon")
    await host.prompt(id, { delivery: "queue", recall: null, message: "after the move" }, PERSON)
    await until(() => said(host, id).includes("You said: after the move") ? true : undefined, "the settle after the move")
    await host.rest(id, "person")
    expect(JSON.stringify(await host.readRestingTranscript(runOf(writer, id), piTransport()))).toContain("You said: after the move")
  })

  test("a cache-migrated raw Pi launch refuses without its station but revives saved history through authored Pi without a prompt", async () => {
    const { host, writer, directory } = await world()
    const conversations = join(directory, "conversations")
    mkdirSync(conversations, { recursive: true })
    const id = "sess-cache-migrated"
    const sessionFile = join(conversations, `${id}.jsonl`)
    await Bun.write(sessionFile, `${JSON.stringify({ type: "message", id: "a1", parentId: null, message: { role: "user", content: "saved earlier turn" } })}\n`)
    const old: SessionRecord = {
      id, callsign: `called-${id}`, identityRevision: 0, displayName: "Saved Pi worker", alive: false, machine: "local", terminal: "pi", terminalSessionId: null, token: "old-token",
      launch: { executable: "/dev/null/tend-pi-station-required", args: [] }, card: { station: null, agent: null }, asks: [], board: { template: { id: "blank", regions: [] }, proposals: [] },
      run: { kind: "conversation", keepAlive: false, rest: { kind: "none" as const }, program: "pi", sessionFile, summary: { status: "exited", revision: 0, epoch: 7, pendingRequests: 0 } },
    }
    await writer.write((document) => ({ ...document, stations: document.stations.map((station) => station.id === "workers" ? { ...station, sessions: [old] } : station) }))
    const program = piProgram("pi")
    await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Transport primer", program })
    await expect(host.revive(id, { by: "person", then: "continue" })).rejects.toThrow(/not installed|not found|requires/)
    expect(runOf(writer, id).summary.epoch).toBe(7)
    expect(recordOf(writer, id)?.alive).toBe(false)
    await host.revive(id, { by: "person", then: "continue", program })
    expect(runOf(writer, id).summary.epoch).toBe(8)
    expect(recordOf(writer, id)?.alive).toBe(true)
    expect(said(host, id)).toContain("saved earlier turn")
    expect((host.transcript(id)?.items ?? []).filter((row) => row.item.role === "user" && row.cursor === "a1" &&
      row.item.parts.some((part) => part.kind === "text" && part.text === "saved earlier turn"))).toHaveLength(1)
    expect((host.transcript(id)?.items ?? []).filter((row) => row.item.role === "user")).toHaveLength(1)
    await host.rest(id, "person")
  })

  test("a spawn wears its model and thinking level, and every revive re-wears them", async () => {
    const { host, writer, directory } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person",
      displayName: "Dressed",
      program: fakeProgram,
      prompt: { message: "hello", voice: PERSON },
      model: { provider: "fake", modelId: "fancy" },
      thinkingLevel: "low",
    })
    await until(
      () => (rows(host, id) >= 2 ? true : undefined),
      "the settle",
    )
    const record = recordOf(writer, id)
    if (record?.run?.kind !== "conversation") throw new Error("unreachable")
    expect(record.run.configured).toEqual({
      model: { provider: "fake", modelId: "fancy" },
      thinkingLevel: "low",
    })
    expect(summarizeConversation(host.transcript(id)!)).toMatchObject({ model: "fancy", thinkingLevel: "low" })
    expect(record.run.summary).toMatchObject({ model: "fancy", thinkingLevel: "low" })

    await host.stop()
    await writer.close()
    for (const entry of worlds.splice(0)) await entry.runtime.dispose()
    const rebooted = await rebootedWorld(directory)
    await rebooted.host.bootReconcile()
    await rebooted.host.revive(id, { by: "person", then: "continue", program: fakeProgram })
    expect(summarizeConversation(rebooted.host.transcript(id)!)).toMatchObject({ model: "fancy", thinkingLevel: "low" })
  })

  test("a graceful restart brings idle agents back released, waking none of them, and leaves a person's rest alone", async () => {
    const { host, writer, directory } = await world()
    await writer.write(document => ({
      ...document,
      stations: [...document.stations, {
        id: "prs", title: "PRs", updatedRevision: 0, draw: null, view: null,
        conditions: [], sessions: [],
      }],
    }))
    const { id: worker } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Worker", program: fakeProgram })
    const { id: reviewer } = await host.spawnInto("prs", { keepAlive: false, by: "person", displayName: "Reviewer", program: fakeProgram })
    const { id: resting } = await host.spawnInto("prs", { keepAlive: false, by: "person", displayName: "Resting", program: fakeProgram })
    await host.rest(resting, "person")
    await host.stop()
    expect(runOf(writer, worker).rest.kind).toBe("released")
    expect(runOf(writer, reviewer).rest.kind).toBe("released")
    expect(runOf(writer, resting).rest.kind).toBe("none")
    expect(runOf(writer, worker).interruptedTurn).toBeUndefined()
    expect(runOf(writer, reviewer).interruptedTurn).toBeUndefined()
    await writer.close()
    for (const entry of worlds.splice(0)) await entry.runtime.dispose()

    const rebooted = await rebootedWorld(directory)
    await rebooted.host.bootReconcile()
    const swept = await reviveRestedByDaemon({
      document: rebooted.writer.current(), stands: standsIn(() => rebooted.writer.current(), "local"), machineId: "local",
      revive: id => rebooted.host.revive(id, { by: "person", then: "continue", program: fakeProgram }),
      stopped: () => false, concurrency: 1, gapMs: 0, clock: testClock({ startsAt: 0 }),
    })
    expect(swept).toEqual({ attempted: [], failed: [] })
    expect(recordOf(rebooted.writer, worker)?.alive).toBe(false)
    expect(recordOf(rebooted.writer, reviewer)?.alive).toBe(false)
    expect(runOf(rebooted.writer, worker).rest.kind).toBe("released")
    expect(runOf(rebooted.writer, reviewer).rest.kind).toBe("released")
    expect(recordOf(rebooted.writer, resting)?.alive).toBe(false)
    expect(runOf(rebooted.writer, resting).rest.kind).toBe("none")
  })

  test("the person's words wake an interrupted conversation as its next turn, never the continue instruction", async () => {
    const { host, writer, directory } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Active", program: fakeProgram, prompt: { message: "sleep", voice: PERSON } })
    await until(() => runOf(writer, id).summary.status === "running" ? true : undefined, "active turn")
    await host.stop()
    expect(runOf(writer, id).interruptedTurn).toMatchObject({ kind: "shutdown", epoch: 1 })
    await writer.close()
    for (const entry of worlds.splice(0)) await entry.runtime.dispose()

    const rebooted = await rebootedWorld(directory)
    await rebooted.host.bootReconcile()
    await rebooted.host.revive(id, { by: "person", then: "words", program: fakeProgram })
    expect(runOf(rebooted.writer, id).interruptedTurn).toMatchObject({ kind: "shutdown" })
    await rebooted.host.prompt(id, { delivery: "queue", recall: "look at the failing test instead", message: "look at the failing test instead" }, PERSON)
    await until(() => said(rebooted.host, id).includes("You said: look at the failing test instead") ? true : undefined, "his words answered")
    expect(said(rebooted.host, id)).not.toContain("Continue the interrupted work.")
    expect(runOf(rebooted.writer, id).interruptedTurn).toBeUndefined()
  })

  test("an interrupted turn whose revive a second stop cut short still continues at the next boot", async () => {
    const { host, writer, directory } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Active", program: fakeProgram, prompt: { message: "sleep", voice: PERSON } })
    await until(() => runOf(writer, id).summary.status === "running" ? true : undefined, "active turn")
    await host.stop()
    await writer.close()
    for (const entry of worlds.splice(0)) await entry.runtime.dispose()

    const unrunnable: AgentProgramSpawn = { ...fakeProgram, command: () => ({ executable: "/bin/sh", args: ["-c", "exit 127"] }) }
    const first = await rebootedWorld(directory)
    await first.host.bootReconcile()
    const cut = await reviveRestedByDaemon({
      document: first.writer.current(), stands: standsIn(() => first.writer.current(), "local"), machineId: "local",
      revive: revived => first.host.revive(revived, { by: "person", then: "continue", program: unrunnable }),
      stopped: () => false, concurrency: 1, gapMs: 0, clock: testClock({ startsAt: 0 }),
      report: () => {},
    })
    expect(cut.failed).toEqual([id])
    await first.host.stop()
    await first.writer.close()
    for (const entry of worlds.splice(0)) await entry.runtime.dispose()

    const second = await rebootedWorld(directory)
    await second.host.bootReconcile()
    const swept = await reviveRestedByDaemon({
      document: second.writer.current(), stands: standsIn(() => second.writer.current(), "local"), machineId: "local",
      revive: revived => second.host.revive(revived, { by: "person", then: "continue", program: fakeProgram }),
      stopped: () => false, concurrency: 1, gapMs: 0, clock: testClock({ startsAt: 0 }),
    })
    expect(swept).toEqual({ attempted: [id], failed: [] })
    await until(() => said(second.host, id).includes("You said: Continue the interrupted work.") ? true : undefined, "the interrupted turn continued")
    expect(runOf(second.writer, id).interruptedTurn).toBeUndefined()
  })

  test("an interrupted turn woken without words compacts first, then continues the interrupted work", async () => {
    const { host, writer, directory } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Active", program: fakeProgram, prompt: { message: "sleep", voice: PERSON } })
    await until(() => runOf(writer, id).summary.status === "running" ? true : undefined, "active turn")
    await host.stop()
    await writer.close()
    for (const entry of worlds.splice(0)) await entry.runtime.dispose()

    const next = await rebootedWorld(directory)
    await next.host.bootReconcile()
    await next.host.revive(id, { by: "person", then: "words", program: fakeProgram })
    expect(said(next.host, id)).not.toContain("Continue the interrupted work.")
    await next.host.configure(id, { setting: "compact", value: null })
    await next.host.continueInterruptedTurn(id)
    await until(() => said(next.host, id).includes("You said: Continue the interrupted work.") ? true : undefined, "the interrupted turn continued")
    const items = next.host.transcript(id)?.items ?? []
    const compaction = items.findIndex((row) => row.item.role === "note" && row.item.parts[0]?.kind === "note" && row.item.parts[0].note === "compaction")
    const continued = items.findIndex((row) => row.item.role === "user" && JSON.stringify(row.item).includes("Continue the interrupted work."))
    expect(compaction).toBeGreaterThanOrEqual(0)
    expect(continued).toBeGreaterThan(compaction)
    await until(() => runOf(next.writer, id).interruptedTurn === undefined ? true : undefined, "the mark cleared")
  })

  test("continuing an interrupted turn does nothing for a conversation that carries none", async () => {
    const { host } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Quiet", program: fakeProgram, prompt: { message: "hello", voice: PERSON } })
    await until(() => (rows(host, id) >= 2 ? true : undefined), "the settle")
    const before = said(host, id)
    await host.continueInterruptedTurn(id)
    expect(said(host, id)).toBe(before)
  })

  test("local boot reconciliation leaves a remote machine's live record for its own daemon", async () => {
    const { host, writer } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Local", program: fakeProgram })
    const local = recordOf(writer, id)!
    await writer.write(document => ({
      ...document,
      stations: document.stations.map(station => ({
        ...station,
        sessions: [...station.sessions, { ...local, id: "remote-session", machine: "devbox" }],
      })),
    }))
    await host.bootReconcile()
    const remote = recordOf(writer, "remote-session")!
    expect(remote.alive).toBe(true)
    expect(remote.run?.kind === "conversation" ? remote.run.rest : undefined).toEqual({ kind: "none" })
  })

  test("configuring a resting conversation dresses the next revive", async () => {
    const { host, writer } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person",
      displayName: "Redressed",
      program: fakeProgram,
      prompt: { message: "hello", voice: PERSON },
    })
    await until(
      () => (rows(host, id) >= 2 ? true : undefined),
      "the settle",
    )
    await host.rest(id, "person")
    await host.configure(id, { setting: "model", value: "fake/later" })
    expect(runOf(writer, id).configured).toEqual({
      model: { provider: "fake", modelId: "later" },
    })
    await expect(host.configure(id, { setting: "compact", value: null })).rejects.toThrow(
      /resting/,
    )

    await host.revive(id, { by: "person", then: "continue", program: fakeProgram })
    expect(summarizeConversation(host.transcript(id)!).model).toBe("later")
  })

  test("a compaction marked stuck shows on the session's glance line until it ends (R-260)", async () => {
    const { host, writer } = await world()
    const release = join(fixtureDirectory("tend-compact-stuck-"), "release")
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person",
      displayName: "Stuck compaction",
      program: heldCompactProgram(release),
      prompt: { message: "hello", voice: PERSON },
    })
    await until(() => (host.transcript(id)?.status === "idle" ? true : undefined), "the initial settle")
    const glanceOf = (): string | undefined => {
      const run = recordOf(writer, id)?.run
      return run?.kind === "conversation" ? run.summary.statusLine : undefined
    }
    host.markBusyStuck(id, "compacting")
    expect(glanceOf()).toBeUndefined()

    const compact = host.configure(id, { setting: "compact", value: null })
    void compact.catch(() => undefined)
    try {
      await until(() => (host.transcript(id)?.busy === "compacting" ? true : undefined), "the compacting state")
      host.markBusyStuck(id, "compacting")
      await until(() => glanceOf()?.includes("Compaction has run over 10 minutes") === true ? true : undefined, "the stuck glance line")
    } finally {
      await writeFile(release, "")
    }
    await compact
    await until(() => host.transcript(id)?.busy === null && glanceOf() === undefined ? true : undefined, "the glance line cleared")
  })

  test("a session whose program cannot reach its station's actions says so on its glance line until it can (R-306)", async () => {
    const { host, writer } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person",
      displayName: "Moved fixer",
      program: fakeProgram,
      prompt: { message: "hello", voice: PERSON },
    })
    await until(() => (host.transcript(id)?.status === "idle" ? true : undefined), "the initial settle")
    const glanceOf = (): string | undefined => {
      const run = recordOf(writer, id)?.run
      return run?.kind === "conversation" ? run.summary.statusLine : undefined
    }
    host.markUnreachableActions(id, true)
    await until(() => glanceOf() === "It can't reach its station's actions: its program lists none of them." ? true : undefined, "the fault line")
    host.markUnreachableActions(id, false)
    await until(() => glanceOf() === undefined ? true : undefined, "the fault line cleared")
  })

  test("compaction is the program's own busy word until the program finishes it", async () => {
    const { host, writer } = await world()
    const release = join(fixtureDirectory("tend-compact-release-"), "release")
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person",
      displayName: "Long station",
      program: heldCompactProgram(release),
      prompt: { message: "hello", voice: PERSON },
    })
    await until(
      () => (host.transcript(id)?.status === "idle" ? true : undefined),
      "the initial settle",
    )
    const lines: Parameters<Parameters<typeof host.subscribe>[1]>[0][] = []
    const unsubscribe = host.subscribe(id, (line) => lines.push(line))

    const compact = host.configure(id, { setting: "compact", value: null })
    void compact.catch(() => undefined)
    let waiting: Promise<unknown> = Promise.resolve()
    try {
      await until(
        () => (host.transcript(id)?.busy === "compacting" ? true : undefined),
        "the compacting state",
      )
      await until(() => {
        const during = recordOf(writer, id)
        return during?.run?.kind === "conversation" && during.run.summary.status === "compacting" ? true : undefined
      }, "the durable compacting state")
      expect(
        lines.some(
          (line) =>
            line.type === "snapshot" && line.state.busy === "compacting",
        ),
      ).toBe(true)
      waiting = host.prompt(id, { delivery: "queue", recall: null, message: "sent while compacting" }, PERSON)
      void waiting.catch(() => undefined)
    } finally {
      await writeFile(release, "")
    }

    await compact
    await waiting
    const queuedRow = (): number => (host.transcript(id)?.items ?? []).findIndex((row) => row.item.role === "user" && JSON.stringify(row.item).includes("sent while compacting"))
    await until(() => host.transcript(id)?.busy === null && host.transcript(id)?.status === "idle" && said(host, id).includes("The earlier conversation established: hello") && queuedRow() >= 0 ? true : undefined, "the compacted transcript and the queued message after it")
    const items = host.transcript(id)?.items ?? []
    const compaction = items.findIndex((row) => row.item.role === "note" && row.item.parts[0]?.kind === "note" && row.item.parts[0].note === "compaction")
    const queued = queuedRow()
    expect(compaction).toBeGreaterThanOrEqual(0)
    expect(queued).toBeGreaterThan(compaction)
    await host.prompt(id, {
      delivery: "queue",
      recall: null,
      message: "first after compaction",
    }, PERSON)
    await host.prompt(id, {
      delivery: "queue",
      recall: null,
      message: "second after compaction",
    }, PERSON)
    await until(
      () => {
        const transcript = said(host, id)
        return transcript.includes("first after compaction") && transcript.includes("second after compaction")
          ? true
          : undefined
      },
      "the prompt and queued follow-up after compaction",
    )
    await until(() => {
      const after = recordOf(writer, id)
      return after?.run?.kind === "conversation" && after.run.summary.status === "idle" ? true : undefined
    }, "the durable idle state after the follow-up")
    unsubscribe()
  })

  test("a spawn whose model the agent refuses did not happen", async () => {
    const { host, writer } = await world()
    await expect(
      host.spawnInto("workers", { keepAlive: false, by: "person",
        displayName: "Refused",
        program: fakeProgram,
        prompt: { message: "hello", voice: PERSON },
        model: { provider: "fake", modelId: "refused" },
      }),
    ).rejects.toThrow(/refused its configuration: no such model: refused/)
    expect(
      writer.current().stations.flatMap((station) => station.sessions),
    ).toHaveLength(0)
  })

  test("a child dying on its own rests the record with its exit note", async () => {
    const { host, writer } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person",
      displayName: "Doomed",
      program: fakeProgram,
    })
    const lines: Parameters<Parameters<typeof host.subscribe>[1]>[0][] = []
    host.subscribe(id, (line) => lines.push(line))
    await host.prompt(id, { delivery: "queue", recall: null, message: "die now" }, PERSON)
    await until(
      () => (recordOf(writer, id)?.alive === false ? true : undefined),
      "the crash to land on the record",
    )
    expect(runOf(writer, id).summary.status).toBe("exited")
    const last = [...lines].reverse().find((line) => line.type === "snapshot")
    expect(last?.type === "snapshot" ? last.state.exit : undefined).toMatchObject({ code: 3, reason: expect.stringContaining("dying on request") })
    expect(host.transcript(id)).toBeUndefined()
  })

  test("subscribers get hello, snapshot, then Tend's events as progress; the settle re-snapshots", async () => {
    const { host } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person",
      displayName: "Watched",
      program: fakeProgram,
    })
    const lines: string[] = []
    let settledSnapshots = 0
    const frames: unknown[] = []
    const unsubscribe = host.subscribe(id, (line) => {
      lines.push(line.type)
      if (line.type === "progress") frames.push(line.event)
      if (line.type === "snapshot" && line.state.items.length >= 2) {
        settledSnapshots += 1
      }
    })
    expect(lines.slice(0, 2)).toEqual(["hello", "snapshot"])

    await host.prompt(id, { delivery: "queue", recall: null, message: "paint me" }, PERSON)
    await until(
      () => (settledSnapshots > 0 ? true : undefined),
      "the reconcile snapshot",
    )
    expect(lines).toContain("progress")
    expect(frames.some((frame) => (frame as { kind?: string }).kind === "delta")).toBe(true)
    expect(frames.every((frame) => typeof (frame as { kind?: string }).kind === "string" && !("type" in (frame as object)))).toBe(true)
    unsubscribe()
  })

  test("pi's first text delta paints open and append at consecutive revisions", async () => {
    const pi = handDrivenPiChild()
    const { host } = await world({ spawnProcess: () => pi.process })
    const program: AgentProgramSpawn = {
      id: "hand-driven-pi",
      effort: { kind: "none" },
      transport: piTransport(),
      command: () => ({ executable: PRESENT, args: [] }),
    }
    const lines: ConversationStreamLine[] = []
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Painting", program })
    host.subscribe(id, (line) => lines.push(line))
    await host.prompt(id, { delivery: "queue", recall: null, message: "say hello" }, PERSON)

    const progress = (): Array<Extract<ConversationStreamLine, { type: "progress" }>> =>
      lines.filter((line): line is Extract<ConversationStreamLine, { type: "progress" }> => line.type === "progress")
    const deltas = await until(() => {
      const painted = progress().flatMap(line => line.event.kind === "delta" ? [{ revision: line.revision, event: line.event }] : [])
      return painted.length >= 2 ? painted : undefined
    }, "the open and append deltas")
    expect(deltas[0]!.event.delta).toEqual({ part: 0, op: "open", body: { kind: "text", text: "" } })
    expect(deltas[1]!.event.delta).toEqual({ part: 0, op: "append", text: "Hello" })
    expect(deltas[1]!.revision).toBe(deltas[0]!.revision + 1)
    const painted = deltas.flatMap(({ event }) => {
      if (event.delta.op === "append") return [event.delta.text]
      if (event.delta.op === "open" && event.delta.body.kind === "text") return [event.delta.body.text]
      return []
    })
    expect(painted.join("")).toBe("Hello")

    pi.speak({ type: "agent_start" })
    pi.speak({ type: "agent_settled" })
    const mixed = await until(() => {
      const idle = progress().flatMap(line => line.event.kind === "status" && line.event.status === "idle" ? [line] : [])
      const settles = progress().flatMap(line => line.event.kind === "settled" ? [line] : [])
      return idle.length > 0 && settles.length > 0 ? { idle: idle[idle.length - 1]!, settle: settles[settles.length - 1]! } : undefined
    }, "the mixed coarse-and-paint frame")
    expect(mixed.settle.revision).toBe(mixed.idle.revision + 1)
    const settleAt = lines.findIndex(line => line.type === "progress" && line.event.kind === "settled")
    expect(lines[settleAt + 1]).toMatchObject({ type: "snapshot", state: { status: "idle" } })
  })

  test("an exit paints once at the final revision before the exit snapshot, and delta revisions stay consecutive", async () => {
    const pi = handDrivenPiChild()
    const { host, writer } = await world({ spawnProcess: () => pi.process })
    const program: AgentProgramSpawn = {
      id: "hand-driven-exit",
      effort: { kind: "none" },
      transport: piTransport(),
      command: () => ({ executable: PRESENT, args: [] }),
    }
    const lines: ConversationStreamLine[] = []
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Exiting", program })
    host.subscribe(id, (line) => lines.push(line))
    await host.prompt(id, { delivery: "queue", recall: null, message: "say hello" }, PERSON)
    const progress = (): Array<Extract<ConversationStreamLine, { type: "progress" }>> =>
      lines.filter((line): line is Extract<ConversationStreamLine, { type: "progress" }> => line.type === "progress")
    const deltas = await until(() => {
      const painted = progress().filter(line => line.event.kind === "delta")
      return painted.length >= 2 ? painted : undefined
    }, "the open and append deltas")
    expect(deltas[1]!.revision).toBe(deltas[0]!.revision + 1)
    const finalRevision = host.transcript(id)!.revision
    pi.process.kill()
    await until(() => recordOf(writer, id)?.alive === false ? true : undefined, "the exit")
    const exits = progress().filter(line => line.event.kind === "exited")
    expect(exits).toHaveLength(1)
    expect(exits[0]!.revision).toBe(finalRevision)
    const exitAt = lines.findIndex(line => line.type === "progress" && line.event.kind === "exited")
    expect(lines[exitAt + 1]).toMatchObject({ type: "snapshot", state: { exit: { code: 0 } } })
  })

  test("mail lands as a turn when the agent has settled, and through the program's own queue mid-turn", async () => {
    const { host } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Mailbox", program: fakeProgram })
    await host.deliverMail(id, "a settled word", "queue", "now")
    await until(() => said(host, id).includes("You said: a settled word") ? true : undefined, "mail as a turn")
    await host.prompt(id, { delivery: "queue", recall: null, message: "ask me first" }, PERSON)
    await until(() => host.transcript(id)?.pendingRequests[0], "the blocking ask")
    await host.deliverMail(id, "a word mid-turn", "queue", "now")
    expect(host.transcript(id)?.queue).toEqual([{ delivery: "queue", message: "a word mid-turn" }])
    await host.respond(id, host.transcript(id)!.pendingRequests[0]!.requestId, { kind: "choice", value: "yes" })
    await until(() => said(host, id).includes("You said: a word mid-turn") ? true : undefined, "the queued mail's turn")
  })

  test("mail asked to steer lands in the running turn through the program's own steer", async () => {
    const { host } = await world()
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Steered", program: fakeProgram })
    expect(host.canSteer(id)).toBe(true)
    await host.prompt(id, { delivery: "queue", recall: null, message: "ask me first" }, PERSON)
    await until(() => host.transcript(id)?.pendingRequests[0], "the blocking ask")
    const handed = await host.deliverMail(id, "change course", "steer", "now")
    expect(host.transcript(id)?.queue).toEqual([{ delivery: "steer", message: "change course" }])
    await host.respond(id, host.transcript(id)!.pendingRequests[0]!.requestId, { kind: "choice", value: "yes" })
    await until(() => said(host, id).includes("You said: change course") ? true : undefined, "the steered mail's turn")
    await handed.spoken
  })

  test("mail that may reach only a running turn is refused between turns, writing nothing to the program, and steered in once a turn runs", async () => {
    const child = controlledPiChild()
    const { host } = await world({ spawnProcess: () => child.process as never })
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Only while running", program: fakeProgram })
    const carriesNote = () => child.written.filter(frame => String(frame.message ?? "").includes("a note"))

    await expect(host.deliverMail(id, "a note", "steer", "running")).rejects.toMatchObject({ code: "turn-not-running", sessionId: id })
    expect(carriesNote()).toEqual([])
    expect(host.transcript(id)?.queue).toEqual([])

    child.speak({ type: "agent_start" })
    await until(() => host.transcript(id)?.status === "running" ? true : undefined, "the running turn")
    await host.deliverMail(id, "a note", "steer", "running")

    await until(() => carriesNote().length === 1 ? true : undefined, "the steered note")
  })

  test("mail that may reach only a running turn is refused, never held, when it would wait for the turn to end", async () => {
    const child = controlledPiChild()
    const { host } = await world({ spawnProcess: () => child.process as never })
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Queued while running", program: fakeProgram })
    child.speak({ type: "agent_start" })
    await until(() => host.transcript(id)?.status === "running" ? true : undefined, "the running turn")

    await expect(host.deliverMail(id, "a queued note", "queue", "running")).rejects.toMatchObject({ code: "turn-not-running", sessionId: id })

    expect(host.transcript(id)?.queue).toEqual([])
    expect(child.written.filter(frame => String(frame.message ?? "").includes("a queued note"))).toEqual([])
  })

  test("mail that may reach only a running turn is refused, never held, by a program that cannot be steered", async () => {
    const child = controlledPiChild()
    const unsteerable: AgentProgramSpawn = { ...controlledProgram("unsteerable"), transport: { ...piTransport(), deliveries: [] } }
    const { host } = await world({ spawnProcess: () => child.process as never })
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Unsteerable", program: unsteerable })
    child.speak({ type: "agent_start" })
    await until(() => host.transcript(id)?.status === "running" ? true : undefined, "the running turn")

    await expect(host.deliverMail(id, "a note", "steer", "running")).rejects.toMatchObject({ code: "turn-not-running", sessionId: id })

    expect(host.transcript(id)?.queue).toEqual([])
  })

  test("mail that may reach only a running turn is refused, never held, while another send holds the conversation's gate", async () => {
    const child = controlledPiChild("prompt")
    const { host } = await world({ spawnProcess: () => child.process as never })
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Gated", program: fakeProgram })
    child.speak({ type: "agent_start" })
    await until(() => host.transcript(id)?.status === "running" ? true : undefined, "the running turn")
    const steering = host.prompt(id, { delivery: "steer", recall: null, message: "the person steers" }, PERSON)
    await until(() => child.written.some(frame => String(frame.message ?? "").includes("the person steers")) ? true : undefined, "the person's steer in flight")

    await expect(host.deliverMail(id, "a note", "steer", "running")).rejects.toMatchObject({ code: "turn-not-running", sessionId: id })

    expect(host.transcript(id)?.queue).toEqual([])
    child.release()
    await steering
    expect(child.written.filter(frame => String(frame.message ?? "").includes("a note"))).toEqual([])
  })

  test("a fork whose source moves before its record commits refuses and leaves only the moved source", async () => {
    const spawned: Bun.Subprocess<"pipe", "pipe", "pipe">[] = []
    const { host, writer, faults } = await world({
      spawnProcess: input => {
        const child = Bun.spawn([input.executable, ...input.args], { cwd: input.cwd, env: input.env, stdin: "pipe", stdout: "pipe", stderr: "pipe" })
        spawned.push(child)
        return child
      },
    })
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Brancher", program: fakeProgram, prompt: { message: "first attempt", voice: PERSON } })
    await until(() => runOf(writer, id).summary.status === "idle" && said(host, id).includes("You said: first attempt") ? true : undefined, "the first settle")
    const point = await until(
      () => said(host, id).includes("You said: first attempt")
        ? host.transcript(id)?.items.find(row => row.item.role === "user" && row.cursor !== undefined)
        : undefined,
      "the fork point",
    )
    await writer.write(document => ({
      ...document,
      stations: [...document.stations, { id: "planner", title: "Planner", updatedRevision: 0, draw: null, view: null, conditions: [], sessions: [] }],
    }))
    const sourceBefore = JSON.stringify(runOf(writer, id))
    const original = writer.write.bind(writer)
    let hasMoved = false
    faults.write = async (build) => {
      const candidate = build(writer.current())
      const standsFork = candidate.stations.some(station => station.sessions.some(session => session.displayName.endsWith("(fork)")))
      if (standsFork && !hasMoved) {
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
    await expect(host.fork(id, point.cursor!, { program: fakeProgram })).rejects.toThrow(/changed while it was being forked/)
    delete faults.write
    const sessions = writer.current().stations.flatMap(station => station.sessions)
    expect(sessions.map(session => session.id)).toEqual([id])
    expect(sessions.some(session => session.displayName.endsWith("(fork)"))).toBe(false)
    expect(writer.current().stations.find(station => station.sessions.some(session => session.id === id))?.id).toBe("planner")
    expect(JSON.stringify(runOf(writer, id))).toBe(sourceBefore)
    expect(spawned).toHaveLength(1)
    expect(host.transcript(id)).toBeDefined()
    await host.rest(id, "person")
  })

  test("a pi from before get_entries describes itself and then refuses the history probe: it does not speak the transport, and never stands", async () => {
    const { host, writer } = await world()
    await expect(host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Old", program: piProgram("fake-pi-old", "--old") }))
      .rejects.toThrow(/^This agent program does not speak the transport Tend requires \("history" refused: unknown command: get_entries\)\.$/)
    expect(writer.current().stations.flatMap(station => station.sessions)).toEqual([])
  })
})
