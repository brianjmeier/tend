import { afterEach, beforeEach, describe, expect, test } from "bun:test"

import { createDaemonRuntime, type DaemonRuntime } from "./daemon-runtime"
import { createSerialWorker, STEP_FAILED_MESSAGE } from "./serial-worker"

let runtime: DaemonRuntime
beforeEach(() => { runtime = createDaemonRuntime() })
afterEach(() => runtime.dispose().catch(() => undefined))

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

describe("createSerialWorker", () => {
  test("steps run one at a time in admission order", async () => {
    const worker = createSerialWorker({ parent: runtime.scope("services"), closedMessage: "closed" })
    const order: string[] = []
    const gate = Promise.withResolvers<void>()
    const first = worker.serialize(async () => { order.push("a:start"); await gate.promise; order.push("a:end"); return 1 })
    const second = worker.serialize(async () => { order.push("b"); return 2 })
    await settle()
    expect(order).toEqual(["a:start"])
    gate.resolve()
    expect(await first).toBe(1)
    expect(await second).toBe(2)
    expect(order).toEqual(["a:start", "a:end", "b"])
  })

  test("a step's rejection is the caller's, and the worker goes on", async () => {
    const worker = createSerialWorker({ parent: runtime.scope("services"), closedMessage: "closed" })
    await expect(worker.serialize(async () => { throw new Error("no") })).rejects.toThrow("no")
    await expect(worker.serialize(async () => "still here")).resolves.toBe("still here")
  })

  test("admission closes synchronously with the scope and the drain finishes the admitted step", async () => {
    const admissions: string[] = []
    const worker = createSerialWorker({
      parent: runtime.scope("services"),
      closedMessage: "The worker is closed.",
      closeAdmission: () => admissions.push("closed"),
    })
    const gate = Promise.withResolvers<void>()
    let finished = false
    const admitted = worker.serialize(async () => { await gate.promise; finished = true })
    await settle()
    const closing = worker.close()
    expect(admissions).toEqual(["closed"])
    expect(worker.accepting).toBe(false)
    expect(() => worker.enqueue(async () => {})).toThrow("The worker is closed.")
    await expect(worker.serialize(async () => 1)).rejects.toThrow("The worker is closed.")
    expect(finished).toBe(false)
    gate.resolve()
    await admitted
    await closing
    expect(finished).toBe(true)
  })

  test("closing the parent closes the worker", async () => {
    const parent = runtime.scope("services").child()
    const worker = createSerialWorker({ parent, closedMessage: "closed" })
    await parent.close()
    expect(worker.accepting).toBe(false)
    await expect(worker.serialize(async () => 1)).rejects.toThrow("closed")
  })
})

describe("createSerialWorker: the owner's last word", () => {
  test("a step admitted from inside closeAdmission runs before the stop", async () => {
    const ran: string[] = []
    let worker!: ReturnType<typeof createSerialWorker>
    worker = createSerialWorker({
      parent: runtime.scope("services"),
      closedMessage: "closed",
      closeAdmission: () => { worker.enqueue(async () => { ran.push("last") }) },
    })
    await worker.serialize(async () => { ran.push("first") })
    await worker.close()
    expect(ran).toEqual(["first", "last"])
    expect(() => worker.enqueue(async () => {})).toThrow("closed")
  })
})

describe("createSerialWorker: a step's failure never parks the worker", () => {
  test("a bare enqueue step that rejects is reported and the next step still runs", async () => {
    const reported: Array<[string, unknown]> = []
    const worker = createSerialWorker({
      parent: runtime.scope("services"),
      closedMessage: "closed",
      report: (message, detail) => reported.push([message, detail]),
    })
    const failure = new Error("dropped on the floor")
    const nextStarted = Promise.withResolvers<void>()
    const releaseNext = Promise.withResolvers<void>()
    worker.enqueue(async () => { throw failure })
    worker.enqueue(() => { throw new Error("synchronous") })
    const next = worker.serialize(async () => {
      nextStarted.resolve()
      await releaseNext.promise
      return "next"
    })
    await nextStarted.promise
    expect(reported.map(([message]) => message)).toEqual([STEP_FAILED_MESSAGE, STEP_FAILED_MESSAGE])
    expect(reported[0]![1]).toBe(failure)
    expect(worker.accepting).toBe(true)
    const closing = worker.close()
    expect(worker.accepting).toBe(false)
    releaseNext.resolve()
    expect(await next).toBe("next")
    await closing
  })

  test("an owner's closeAdmission that throws still lets the worker stop", async () => {
    const worker = createSerialWorker({
      parent: runtime.scope("services"),
      closedMessage: "closed",
      closeAdmission: () => { throw new Error("the owner's flag could not flip") },
    })
    await worker.serialize(async () => undefined)
    const closing = worker.close()
    expect(worker.accepting).toBe(false)
    expect(() => worker.enqueue(async () => {})).toThrow("closed")
    await expect(closing).rejects.toThrow("the owner's flag could not flip")
  })
})
