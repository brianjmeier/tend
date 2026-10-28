import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises"
import { homedir } from "node:os"
import { join } from "node:path"
import type { Timers } from "../packages/protocol/src/timers"

export type SlotPriority = "gate" | "builder"
export type Holder = { pid: number; priority: SlotPriority; slots: number; waiting: boolean }

export type SlotBook = {
  locked<T>(work: () => Promise<T>): Promise<T>
  holders(): Promise<Holder[]>
  put(holder: Holder): Promise<void>
  drop(pid: number): Promise<void>
}

export type Grant = { cores: number; release(): Promise<void> }
export type TestSlots = { take(): Promise<Grant> }

export const SLOT_POLL_MS = 1_000
export const LOCK_RETRY_MS = 50

export const fixedSlots = (cores: number): TestSlots => ({ take: async () => ({ cores, release: async () => {} }) })

export const slotsFree = (others: readonly Holder[], priority: SlotPriority, budget: number): number => {
  const held = others.filter((holder) => !holder.waiting).reduce((sum, holder) => sum + holder.slots, 0)
  const free = Math.max(0, budget - held)
  if (priority === "gate") return free >= Math.ceil(budget / 2) ? free : 0
  const share = others.some((holder) => holder.priority === "gate") ? 1 : Math.ceil(budget / (others.length + 2))
  return Math.min(free, share)
}

export const waitingSentence = (others: readonly Holder[]): string => {
  if (others.some((holder) => holder.priority === "gate")) return "waiting for a test slot (gate running)"
  const running = others.filter((holder) => !holder.waiting).length
  return `waiting for a test slot (${running} other test ${running === 1 ? "run holds" : "runs hold"} the cores)`
}

export const machineSlots = (options: {
  book: SlotBook
  timers: Timers
  budget: number
  priority: SlotPriority
  pid: number
  log: (line: string) => void
}): TestSlots => ({
  take: async () => {
    const { book, budget, priority, pid } = options
    let told = false
    for (;;) {
      const granted = await book.locked(async () => {
        const others = (await book.holders()).filter((holder) => holder.pid !== pid)
        const slots = slotsFree(others, priority, budget)
        await book.put({ pid, priority, slots, waiting: slots === 0 })
        if (slots === 0 && !told) {
          told = true
          options.log(waitingSentence(others))
        }
        return slots
      })
      if (granted > 0) {
        return {
          cores: granted,
          release: () => book.locked(() => book.drop(pid)),
        }
      }
      await new Promise<void>((resolve) => options.timers.setTimeout(resolve, SLOT_POLL_MS))
    }
  },
})

export const TEST_SLOTS = ".cache/tend/test-slots"
export const testSlotsDirectory = (): string => join(homedir(), TEST_SLOTS)

export const processAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM"
  }
}

const readText = (path: string): Promise<string | undefined> =>
  readFile(path, "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return undefined
    throw error
  })

export const fileSlotBook = (options: { directory: string; pid: number; alive: (pid: number) => boolean; timers: Timers }): SlotBook => {
  const holdersDirectory = join(options.directory, "holders")
  const lock = join(options.directory, "lock")
  const retry = () => new Promise<void>((resolve) => options.timers.setTimeout(resolve, LOCK_RETRY_MS))
  const ownerGone = (text: string | undefined): boolean => {
    const owner = Number(text)
    return Number.isInteger(owner) && owner > 0 && !options.alive(owner)
  }
  const acquire = async (): Promise<void> => {
    await mkdir(options.directory, { recursive: true })
    for (;;) {
      const made = await writeFile(lock, String(options.pid), { flag: "wx" }).then(() => true, (error: NodeJS.ErrnoException) => {
        if (error.code === "EEXIST") return false
        throw error
      })
      if (made) return
      if (ownerGone(await readText(lock))) await rm(lock, { force: true })
      else await retry()
    }
  }
  const holderPath = (pid: number) => join(holdersDirectory, `${pid}.json`)
  return {
    locked: async (work) => {
      await acquire()
      try {
        return await work()
      } finally {
        await rm(lock, { force: true })
      }
    },
    holders: async () => {
      const names = await readdir(holdersDirectory).catch((error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") return []
        throw error
      })
      const holders: Holder[] = []
      for (const name of names.filter((entry) => entry.endsWith(".json"))) {
        const text = await readText(join(holdersDirectory, name))
        if (text === undefined) continue
        const holder = JSON.parse(text) as Holder
        if (options.alive(holder.pid)) holders.push(holder)
        else await rm(join(holdersDirectory, name), { force: true })
      }
      return holders
    },
    put: async (holder) => {
      await mkdir(holdersDirectory, { recursive: true })
      await writeFile(holderPath(holder.pid), JSON.stringify(holder))
    },
    drop: (pid) => rm(holderPath(pid), { force: true }),
  }
}
