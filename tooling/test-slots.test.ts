import { expect, test } from "bun:test"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { testClock } from "../packages/protocol/src/test-clock"
import { fileSlotBook, LOCK_RETRY_MS, machineSlots, slotsFree, type Grant, type SlotPriority } from "./test-slots"

const BUDGET = 16

const machine = async () => {
  const directory = await mkdtemp(join(tmpdir(), "tend-test-slots-"))
  const clock = testClock({ startsAt: 0 })
  const live = new Set<number>()
  const said: string[] = []
  const runner = (pid: number, priority: SlotPriority) => {
    live.add(pid)
    const book = fileSlotBook({ directory, pid, alive: (candidate) => live.has(candidate), timers: clock.timers })
    return machineSlots({ book, timers: clock.timers, budget: BUDGET, priority, pid, log: (line) => said.push(`${pid}: ${line}`) })
  }
  const step = async () => {
    await new Promise<void>((resolve) => setImmediate(resolve))
    await clock.advance(LOCK_RETRY_MS)
  }
  const settled = async <T>(pending: Promise<T>): Promise<T> => {
    let done = false
    const watched = pending.finally(() => { done = true })
    while (!done) await step()
    return watched
  }
  const until = async (condition: () => boolean) => {
    while (!condition()) await step()
  }
  const told = (line: string) => until(() => said.includes(line))
  const held = (...grants: Grant[]) => grants.reduce((sum, grant) => sum + grant.cores, 0)
  return { directory, runner, step, settled, told, held, said, live, remove: () => rm(directory, { recursive: true, force: true }) }
}

test("builders started together share the machine's cores, never more than the budget between them, and one more waits until a share frees", async () => {
  const slots = await machine()
  try {
    const builders = await slots.settled(Promise.all([101, 102, 103].map((pid) => slots.runner(pid, "builder").take())))
    expect(builders.every((grant) => grant.cores > 0)).toBe(true)
    expect(slots.held(...builders)).toBe(BUDGET)
    const fourth = slots.runner(104, "builder").take()
    await slots.told("104: waiting for a test slot (3 other test runs hold the cores)")
    const [freed, ...rest] = builders
    await slots.settled(freed!.release())
    const granted = await slots.settled(fourth)
    expect(granted.cores).toBeGreaterThan(0)
    expect(slots.held(granted, ...rest)).toBeLessThanOrEqual(BUDGET)
  } finally {
    await slots.remove()
  }
}, 30_000)

test("the gate preempts builders: it waits for half the cores, and while it waits or runs every new builder takes one core", async () => {
  const slots = await machine()
  try {
    const [larger, smaller] = (await slots.settled(Promise.all([101, 102].map((pid) => slots.runner(pid, "builder").take()))))
      .sort((left, right) => right.cores - left.cores)
    expect([larger!.cores, smaller!.cores]).toEqual([8, 6])
    const gate = slots.runner(200, "gate").take()
    await slots.told("200: waiting for a test slot (2 other test runs hold the cores)")
    const whileWaiting = await slots.settled(slots.runner(103, "builder").take())
    expect(whileWaiting.cores).toBe(1)
    await slots.settled(larger!.release())
    const gateGrant = await slots.settled(gate)
    expect(gateGrant.cores).toBe(BUDGET - 6 - 1)
    const late = slots.runner(104, "builder").take()
    await slots.told("104: waiting for a test slot (gate running)")
    await slots.settled(smaller!.release())
    const lateGrant = await slots.settled(late)
    expect(lateGrant.cores).toBe(1)
    expect(slots.held(gateGrant, whileWaiting, lateGrant)).toBeLessThanOrEqual(BUDGET)
  } finally {
    await slots.remove()
  }
}, 30_000)

test("a runner that died holding cores frees them for the next", async () => {
  const slots = await machine()
  try {
    await slots.settled(slots.runner(101, "builder").take())
    slots.live.delete(101)
    const next = await slots.settled(slots.runner(102, "builder").take())
    expect(next.cores).toBe(BUDGET / 2)
  } finally {
    await slots.remove()
  }
}, 30_000)

test("a builder's share leaves room for one more runner and counts every other, waiting or running; a gate takes all that is free once it is at least half", () => {
  const builder = (slots: number, waiting = false) => ({ pid: 1, priority: "builder" as const, slots, waiting })
  expect(slotsFree([], "builder", 16)).toBe(8)
  expect(slotsFree([builder(8)], "builder", 16)).toBe(6)
  expect(slotsFree([builder(16)], "builder", 16)).toBe(0)
  expect(slotsFree([builder(4), builder(0, true)], "builder", 16)).toBe(4)
  expect(slotsFree([], "builder", 1)).toBe(1)
  expect(slotsFree([{ pid: 2, priority: "gate", slots: 0, waiting: true }], "builder", 16)).toBe(1)
  expect(slotsFree([builder(9)], "gate", 16)).toBe(0)
  expect(slotsFree([builder(8)], "gate", 16)).toBe(8)
  expect(slotsFree([builder(1), builder(1)], "gate", 16)).toBe(14)
})

test("a lock left by a runner that died is taken over, and one whose owner is still writing it is waited for", async () => {
  const slots = await machine()
  try {
    await mkdir(slots.directory, { recursive: true })
    await writeFile(join(slots.directory, "lock"), "999")
    expect((await slots.settled(slots.runner(101, "builder").take())).cores).toBe(BUDGET / 2)
    await writeFile(join(slots.directory, "lock"), "")
    let granted = false
    const blocked = slots.runner(102, "builder").take().finally(() => { granted = true })
    for (let attempt = 0; attempt < 5; attempt += 1) await slots.step()
    expect(granted).toBe(false)
    await rm(join(slots.directory, "lock"))
    expect((await slots.settled(blocked)).cores).toBe(6)
  } finally {
    await slots.remove()
  }
})
