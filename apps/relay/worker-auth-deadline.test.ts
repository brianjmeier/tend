/** The pending-auth attachment codec and the serialized Durable Object alarm. */
import { describe, expect, test } from "bun:test"

import {
  claimsWorkerPendingAttachment,
  createWorkerAlarmClock,
  decodeWorkerPendingAttachment,
  rememberWorkerPending,
  type WorkerAlarmStorage,
} from "./worker-auth-deadline"
import type { WorkerHomeSocket } from "./worker-home-fence"

const attachmentSocket = () => {
  let attachment: unknown
  const socket: WorkerHomeSocket = {
    send: () => {},
    close: () => {},
    serializeAttachment: (value) => {
      attachment = value
    },
    deserializeAttachment: () => attachment,
  }
  return { socket, attachment: () => attachment }
}

describe("the Worker pending-authentication attachment", () => {
  test("a phase and deadline round-trip and are claimed as pending", () => {
    const { socket, attachment } = attachmentSocket()
    const pending = { phase: "authenticating" as const, deadline: 1_700_000_000_000 }
    rememberWorkerPending(socket, pending)
    expect(attachment()).toEqual({
      version: 1,
      kind: "pending",
      phase: "authenticating",
      deadline: 1_700_000_000_000,
    })
    expect(claimsWorkerPendingAttachment(attachment())).toBe(true)
    expect(decodeWorkerPendingAttachment(attachment())).toEqual(pending)
  })

  test("malformed or foreign attachments decode to nothing", () => {
    const cases: unknown[] = [
      null,
      undefined,
      "pending",
      { version: 1, kind: "pending", phase: "silent" },
      { version: 1, kind: "pending", deadline: 10 },
      { version: 2, kind: "pending", phase: "silent", deadline: 10 },
      { version: 1, kind: "pending", phase: "ready", deadline: 10 },
      { version: 1, kind: "pending", phase: "silent", deadline: 1.5 },
      { version: 1, kind: "pending", phase: "silent", deadline: -1 },
      { version: 1, kind: "pending", phase: "silent", deadline: 10, extra: true },
      { version: 1, kind: "machine", phase: "silent", deadline: 10 },
      { id: "abcdefghijklmnopqrstuvwxyz", secretDigest: "a".repeat(64) },
    ]
    for (const value of cases) {
      expect(decodeWorkerPendingAttachment(value)).toBeUndefined()
    }
    expect(claimsWorkerPendingAttachment({ kind: "machine" })).toBe(false)
    expect(claimsWorkerPendingAttachment({ kind: "pipe" })).toBe(false)
    expect(claimsWorkerPendingAttachment(null)).toBe(false)
  })
})

describe("the Worker alarm clock", () => {
  const recordingStorage = () => {
    const calls: Array<number | undefined> = []
    let inFlight = 0
    let maxInFlight = 0
    const storage: WorkerAlarmStorage = {
      setAlarm: async (time) => {
        calls.push(time)
        inFlight += 1
        maxInFlight = Math.max(maxInFlight, inFlight)
        await Bun.sleep(1)
        inFlight -= 1
      },
      deleteAlarm: async () => {
        calls.push(undefined)
        inFlight += 1
        maxInFlight = Math.max(maxInFlight, inFlight)
        await Bun.sleep(1)
        inFlight -= 1
      },
    }
    return { storage, calls, maxInFlight: () => maxInFlight }
  }

  test("writes are serialized and the latest request wins", async () => {
    const recording = recordingStorage()
    const clock = createWorkerAlarmClock(recording.storage)
    clock.schedule(2_000)
    clock.schedule(1_000)
    await clock.settled()
    /* The later schedule's earlier deadline is the one written; the older
       later deadline never lands after it. */
    expect(recording.calls).toEqual([1_000, 1_000])
    expect(recording.calls).not.toContain(2_000)
    expect(recording.maxInFlight()).toBe(1)

    clock.schedule(undefined)
    await clock.settled()
    expect(recording.calls.at(-1)).toBeUndefined()
  })

  test("an absent storage seam schedules nothing and never throws", async () => {
    const clock = createWorkerAlarmClock(undefined)
    clock.schedule(1_000)
    clock.schedule(undefined)
    await clock.settled()
  })

  test("a failed write rejects settled so the alarm can retry, and a newer deadline wins", async () => {
    const calls: Array<number | undefined> = []
    let refuseNext = true
    const storage: WorkerAlarmStorage = {
      setAlarm: async (time) => {
        calls.push(time)
        if (refuseNext) {
          refuseNext = false
          throw new Error("setAlarm unavailable")
        }
      },
      deleteAlarm: async () => {
        calls.push(undefined)
      },
    }
    const reports: string[] = []
    const clock = createWorkerAlarmClock(storage, (message) => reports.push(message))

    clock.schedule(1_000)
    await expect(clock.settled()).rejects.toThrow("setAlarm unavailable")
    expect(reports.some((message) => message.includes("setAlarm unavailable"))).toBe(true)

    clock.schedule(2_000)
    await clock.settled()
    expect(calls).toEqual([1_000, 2_000])
  })

  test("a failed deleteAlarm rejects settled too", async () => {
    const storage: WorkerAlarmStorage = {
      setAlarm: async () => {},
      deleteAlarm: async () => {
        throw new Error("deleteAlarm unavailable")
      },
    }
    const clock = createWorkerAlarmClock(storage, () => {})
    clock.schedule(undefined)
    await expect(clock.settled()).rejects.toThrow("deleteAlarm unavailable")
  })

  test("a newer requested deadline still wins when an older write failed", async () => {
    const calls: Array<number | undefined> = []
    const storage: WorkerAlarmStorage = {
      setAlarm: async (time) => {
        calls.push(time)
        if (calls.length === 1) throw new Error("the first write refused")
      },
      deleteAlarm: async () => {},
    }
    const clock = createWorkerAlarmClock(storage, () => {})
    clock.schedule(1_000)
    clock.schedule(2_000)
    await clock.settled()
    expect(calls).toEqual([2_000, 2_000])
  })
})
