import { afterEach, expect, test } from "bun:test"
import { PERSON, STOP_GRACE_MS, type ConversationHost } from "./conversation-host"
import { manualTimers } from "./test-support/manual-timers"
import { until } from "./test-support/waits"
import { cleanUpConversationWorlds, controlledPiChild, fakeProgram, runOf, world } from "./test-support/conversation-host-world"

afterEach(cleanUpConversationWorlds)

const statusOf = (host: ConversationHost, id: string) => host.transcript(id)?.status

const framesOf = (child: ReturnType<typeof controlledPiChild>, type: string) => child.written.filter(frame => frame.type === type).length

test("a stop's interrupt reaches the program before any state write, queue take-back or history read, and the stop answers at once", async () => {
  const child = controlledPiChild("clear_queue")
  const { host, writer, faults } = await world({ spawnProcess: () => child.process as never })
  const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Stopped", program: fakeProgram })
  await host.prompt(id, { delivery: "queue", message: "think first", recall: "think first" }, PERSON)
  child.speak({ type: "agent_start" })
  child.speak({ type: "queue_update", followUp: ["queued words"] })
  await until(() => statusOf(host, id) === "running" && host.transcript(id)?.queue.some(queued => queued.message === "queued words") ? true : undefined, "the running turn with queued words")
  const unblocked = Promise.withResolvers<void>()
  faults.write = async (update, beforePublish) => { await unblocked.promise; return writer.write(update, beforePublish) }
  faults.writeIfChanged = async (update, beforePublish) => { await unblocked.promise; return writer.writeIfChanged(update, beforePublish) }
  const readsBefore = framesOf(child, "get_entries")
  let answered = false
  const answer = host.recall(id, "person", fakeProgram).then(given => { answered = true; return given })
  await until(() => answered ? true : undefined, "the stop's answer")
  const types = child.written.map(frame => frame.type)
  expect(types).toContain("abort")
  expect(types.slice(0, types.indexOf("abort"))).not.toContain("clear_queue")
  expect(framesOf(child, "get_entries")).toBe(readsBefore)
  expect(await answer).toEqual({ stopping: true, withdrawn: [] })
  unblocked.resolve()
  child.release()
  child.speak({ type: "agent_settled" })
  await until(() => statusOf(host, id) === "idle" ? true : undefined, "the stopped turn")
})

test("a stop pressed while the words are still being delivered stops the turn they start, before it says anything", async () => {
  const child = controlledPiChild()
  child.release()
  const listed = Promise.withResolvers<void>()
  const { host, writer } = await world({ spawnProcess: () => child.process as never, toolsListed: () => listed.promise })
  const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Early", program: fakeProgram })
  const delivered = host.prompt(id, { delivery: "queue", message: "too early", recall: "too early" }, PERSON)
  await until(() => host.transcript(id)?.sent.includes("too early") ? true : undefined, "the words on their way")
  expect(statusOf(host, id)).not.toBe("running")
  expect(await host.recall(id, "person", fakeProgram)).toEqual({ stopping: true, withdrawn: [] })
  listed.resolve()
  await delivered
  await until(() => framesOf(child, "abort") === 1 ? true : undefined, "the interrupt once the turn starts")
  const types = child.written.map(frame => frame.type)
  expect(types.indexOf("abort")).toBeGreaterThan(types.indexOf("prompt"))
  child.speak({ type: "agent_start" })
  child.speak({ type: "agent_settled" })
  await until(() => statusOf(host, id) === "idle" && runOf(writer, id).summary.turnEnd !== undefined ? true : undefined, "the stopped turn")
  expect(runOf(writer, id).summary.turnEnd).toEqual({ kind: "interrupted", by: "person" })
  expect(host.transcript(id)?.items.some(row => row.item.role === "agent")).toBe(false)
})

test("an interrupt whose acknowledgement fails is sent again after the grace, then the turn is put to rest", async () => {
  const clock = manualTimers({ startsAt: 0 })
  const child = controlledPiChild("abort")
  const { host, writer } = await world({ spawnProcess: () => child.process as never, hostTimers: clock.timers, hostClock: clock })
  const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Deaf", program: fakeProgram })
  child.speak({ type: "agent_start" })
  await until(() => statusOf(host, id) === "running" ? true : undefined, "the running turn")
  expect((await host.recall(id, "person", undefined)).stopping).toBe(true)
  expect(framesOf(child, "abort")).toBe(1)
  child.refuse()
  await clock.whenPending(pending => pending.includes(STOP_GRACE_MS))
  await clock.advance(STOP_GRACE_MS)
  await until(() => framesOf(child, "abort") === 2 ? true : undefined, "the second interrupt")
  expect(statusOf(host, id)).toBe("running")
  await clock.whenPending(pending => pending.includes(STOP_GRACE_MS))
  await clock.advance(STOP_GRACE_MS)
  await until(() => runOf(writer, id).summary.status === "exited" ? true : undefined, "the turn put to rest")
  expect(runOf(writer, id).summary.turnEnd).toEqual({ kind: "interrupted", by: "person" })
})
