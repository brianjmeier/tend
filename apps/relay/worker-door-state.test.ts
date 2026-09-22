/** Reconstruction and the alarm: pending deadlines survive a nap; adopted
 *  authenticated sockets never do. */
import { describe, expect, test } from "bun:test"

import type { RelayControl } from "../../packages/protocol/src/frames"
import { HOME_A } from "./relay-suite"
import { createWorkerDoorState } from "./worker-door-state"
import {
  RELAY_AUTH_TIMEOUT_CODE,
  type PendingAuthentication,
} from "./relay-core"
import type { WorkerHomeFenceStorage, WorkerHomeSocket } from "./worker-home-fence"
import type { WorkerAlarmStorage } from "./worker-auth-deadline"

class FakeKv implements WorkerHomeFenceStorage {
  readonly values = new Map<string, unknown>()

  readonly kv = {
    get: <T>(key: string): T | undefined => this.values.get(key) as T | undefined,
    put: (key: string, value: unknown): void => {
      this.values.set(key, structuredClone(value))
    },
    list: <T>(options?: { prefix?: string; limit?: number }): Iterable<readonly [string, T]> => {
      const matching = [...this.values]
        .filter(([key]) => options?.prefix === undefined || key.startsWith(options.prefix))
        .sort(([left], [right]) => left.localeCompare(right))
        .slice(0, options?.limit)
        .map(([key, value]) => [key, structuredClone(value) as T] as const)
      return new Map(matching)
    },
  }

  transactionSync<T>(callback: () => T): T {
    return callback()
  }
}

class FakeSocket implements WorkerHomeSocket {
  readonly sent: Array<RelayControl | Uint8Array> = []
  readonly closed: Array<{ code?: number; reason?: string }> = []
  attachment: unknown

  constructor(attachment?: unknown) {
    this.attachment = structuredClone(attachment)
  }

  send(data: string | Uint8Array): void {
    this.sent.push(typeof data === "string" ? JSON.parse(data) as RelayControl : data)
  }

  close(code?: number, reason?: string): void {
    this.closed.push({ code, reason })
  }

  serializeAttachment(value: unknown): void {
    this.attachment = structuredClone(value)
  }

  deserializeAttachment(): unknown {
    return structuredClone(this.attachment)
  }
}

const fakeAlarm = () => {
  let current: number | undefined
  const storage: WorkerAlarmStorage = {
    setAlarm: async (time) => {
      current = time
    },
    deleteAlarm: async () => {
      current = undefined
    },
  }
  return { storage, current: () => current, clear: () => { current = undefined } }
}

const pendingAttachment = (pending: PendingAuthentication): Record<string, unknown> => ({
  version: 1,
  kind: "pending",
  phase: pending.phase,
  deadline: pending.deadline,
})

const settled = async () => {
  await Bun.sleep(1)
}

describe("Worker pending-auth reconstruction", () => {
  test("a fresh hosts socket persists its silent deadline and schedules the alarm", async () => {
    const alarm = fakeAlarm()
    const state = createWorkerDoorState({
      storage: new FakeKv(),
      getWebSockets: () => [],
      alarm: alarm.storage,
    }, { publicUrl: "https://relay.test", report: () => {} })
    const socket = new FakeSocket()
    const session = state.core.homeOpened(socket)
    const pending = session.pendingAuthentication
    if (pending === undefined) throw new Error("a fresh socket has no pending deadline")
    expect(pending.phase).toBe("silent")
    expect(socket.attachment).toMatchObject({
      version: 1,
      kind: "pending",
      phase: "silent",
      deadline: pending.deadline,
    })
    await settled()
    expect(alarm.current()).toBe(pending.deadline)
    state.core.stop()
  })

  test("a successful authentication replaces the pending attachment and clears the alarm", async () => {
    const alarm = fakeAlarm()
    const state = createWorkerDoorState({
      storage: new FakeKv(),
      getWebSockets: () => [],
      alarm: alarm.storage,
    }, { publicUrl: "https://relay.test", report: () => {} })
    const socket = new FakeSocket()
    const session = state.core.homeOpened(socket)
    await session.control(JSON.stringify({
      t: "auth",
      hostId: HOME_A,
      secret: "a-secret-long-enough",
    } satisfies RelayControl))

    expect(session.authenticated).toBe(true)
    expect(session.pendingAuthentication).toBeUndefined()
    expect(socket.attachment).toMatchObject({ id: HOME_A })
    await settled()
    expect(alarm.current()).toBeUndefined()
    state.core.stop()
  })

  test("a reconstructed silent socket keeps its remaining deadline and expires at it", async () => {
    const deadline = Date.now() + 60_000
    const socket = new FakeSocket(pendingAttachment({ phase: "silent", deadline }))
    const alarm = fakeAlarm()
    const state = createWorkerDoorState({
      storage: new FakeKv(),
      getWebSockets: () => [socket],
      alarm: alarm.storage,
    }, { publicUrl: "https://relay.test", report: () => {} })

    const session = state.sessions.get(socket)
    if (session === undefined) throw new Error("pending socket was not restored")
    expect(session.home).toBeUndefined()
    expect(session.authenticated).toBe(false)
    expect(session.pendingAuthentication).toEqual({ phase: "silent", deadline })
    await settled()
    expect(alarm.current()).toBe(deadline)

    await state.expireDue(deadline)
    expect(socket.closed).toEqual([{ code: 4401, reason: "auth first" }])
    expect(session.pendingAuthentication).toBeUndefined()
    expect(alarm.current()).toBeUndefined()
    state.core.stop()
  })

  test("a reconstructed active socket fails at its original deadline without restarting", async () => {
    const deadline = Date.now() + 60_000
    const socket = new FakeSocket(pendingAttachment({ phase: "authenticating", deadline }))
    const alarm = fakeAlarm()
    const state = createWorkerDoorState({
      storage: new FakeKv(),
      getWebSockets: () => [socket],
      alarm: alarm.storage,
    }, { publicUrl: "https://relay.test", report: () => {} })
    const session = state.sessions.get(socket)
    if (session === undefined) throw new Error("pending socket was not restored")
    expect(session.pendingAuthentication).toEqual({ phase: "authenticating", deadline })

    await state.expireDue(deadline - 1)
    expect(socket.closed).toEqual([])
    expect(session.pendingAuthentication).toEqual({ phase: "authenticating", deadline })

    await state.expireDue(deadline)
    expect(socket.closed).toEqual([
      { code: RELAY_AUTH_TIMEOUT_CODE, reason: "authentication timed out" },
    ])
    expect(session.authenticated).toBe(false)
    state.core.stop()
  })

  test("a delayed alarm never closes an adopted authenticated socket", async () => {
    const socket = new FakeSocket({ id: HOME_A, secretDigest: "a".repeat(64) })
    const alarm = fakeAlarm()
    const state = createWorkerDoorState({
      storage: new FakeKv(),
      getWebSockets: () => [socket],
      alarm: alarm.storage,
    }, { publicUrl: "https://relay.test", report: () => {} })
    const session = state.sessions.get(socket)
    if (session === undefined) throw new Error("authenticated socket was not restored")
    expect(session.authenticated).toBe(true)
    expect(session.pendingAuthentication).toBeUndefined()

    await state.expireDue(Date.now() + 120_000)
    expect(socket.closed).toEqual([])
    expect(session.authenticated).toBe(true)
    state.core.stop()
  })

  test("a malformed pending attachment is refused before it becomes a session", () => {
    const socket = new FakeSocket({ version: 1, kind: "pending", phase: "silent" })
    const state = createWorkerDoorState({
      storage: new FakeKv(),
      getWebSockets: () => [socket],
      alarm: fakeAlarm().storage,
    }, { publicUrl: "https://relay.test", report: () => {} })

    expect(socket.closed).toEqual([
      { code: 4401, reason: "invalid pending authentication attachment" },
    ])
    expect(state.sessions.size).toBe(0)
    state.core.stop()
  })

  test("a socket that cannot persist its silent deadline ends before any route", () => {
    const socket = new FakeSocket()
    socket.serializeAttachment = () => {
      throw new Error("silent attachment refused")
    }
    const reports: string[] = []
    const state = createWorkerDoorState({
      storage: new FakeKv(),
      getWebSockets: () => [],
      alarm: fakeAlarm().storage,
    }, { publicUrl: "https://relay.test", report: (message) => reports.push(message) })

    const session = state.core.homeOpened(socket)
    expect(session.authenticated).toBe(false)
    expect(session.pendingAuthentication).toBeUndefined()
    expect(socket.closed).toEqual([
      { code: 1011, reason: "pending authentication attachment unavailable" },
    ])
    expect(socket.sent).toEqual([])
    expect(state.core.connectedHomes()).toEqual([])
    expect(reports.some((message) => message.includes("silent attachment refused"))).toBe(true)
    state.core.stop()
  })

  test("a socket that cannot persist the active deadline never authenticates", async () => {
    const socket = new FakeSocket()
    let persisted = 0
    socket.serializeAttachment = (value) => {
      persisted += 1
      if (persisted > 1) throw new Error("active attachment refused")
      socket.attachment = structuredClone(value)
    }
    const reports: string[] = []
    const state = createWorkerDoorState({
      storage: new FakeKv(),
      getWebSockets: () => [],
      alarm: fakeAlarm().storage,
    }, { publicUrl: "https://relay.test", report: (message) => reports.push(message) })
    const session = state.core.homeOpened(socket)
    await session.control(JSON.stringify({
      t: "auth",
      hostId: HOME_A,
      secret: "a-secret-long-enough",
    } satisfies RelayControl))

    expect(session.authenticated).toBe(false)
    expect(session.pendingAuthentication).toBeUndefined()
    expect(socket.closed).toEqual([
      { code: 1011, reason: "pending authentication attachment unavailable" },
    ])
    expect(socket.sent).toEqual([])
    expect(state.core.connectedHomes()).toEqual([])
    expect(reports.some((message) => message.includes("active attachment refused"))).toBe(true)
    state.core.stop()
  })

  test("the alarm tracks the earliest deadline and recomputes as sockets close", async () => {
    const early = Date.now() + 1_000
    const late = Date.now() + 20_000
    const first = new FakeSocket(pendingAttachment({ phase: "silent", deadline: early }))
    const second = new FakeSocket(pendingAttachment({ phase: "silent", deadline: late }))
    const alarm = fakeAlarm()
    const state = createWorkerDoorState({
      storage: new FakeKv(),
      getWebSockets: () => [first, second],
      alarm: alarm.storage,
    }, { publicUrl: "https://relay.test", report: () => {} })
    await settled()
    expect(alarm.current()).toBe(early)

    state.forgotten(first)
    await settled()
    expect(alarm.current()).toBe(late)

    state.forgotten(second)
    await settled()
    expect(alarm.current()).toBeUndefined()
    state.core.stop()
  })
})
