import type { KitTimers } from "tend/kit"
import { mkdir, readFile, rename, writeFile } from "node:fs/promises"
import { dirname } from "node:path"
import { Database } from "bun:sqlite"
import type { DeliveryState } from "./types"

export type DeliveryFiles = {
  read(path: string): Promise<string>
  replace(path: string, contents: string): Promise<void>
}

export const deliveryFiles: DeliveryFiles = {
  read: path => readFile(path, "utf8"),
  async replace(path, contents) {
    await mkdir(dirname(path), { recursive: true })
    const temporary = `${path}.${crypto.randomUUID()}.tmp`
    await writeFile(temporary, contents, { mode: 0o600 })
    await rename(temporary, path)
  },
}

/** The JSON at `path`, or a fresh `initial` value while no file exists yet. */
const readJson = async <T>(files: DeliveryFiles, path: string, initial: () => T): Promise<T> => {
  try { return JSON.parse(await files.read(path)) as T }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return initial()
    throw error
  }
}

/** JSON is authoritative; SQLite supplies process-death-safe exclusion only. */
export const deliveryState = (path: string, files: DeliveryFiles = deliveryFiles) => {
  let tail: Promise<unknown> = Promise.resolve()
  const read = () => readJson<DeliveryState>(files, path, () => ({ children: [] }))
  const save = (state: DeliveryState) => files.replace(path, JSON.stringify(state))
  return {
    read: async () => { await tail; return read() },
    observe: read,
    exclusive<T>(operation: (state: DeliveryState, save: () => Promise<void>) => Promise<T>): Promise<T> {
      const result = tail.then(async () => {
        await mkdir(dirname(path), { recursive: true })
        const lock = new Database(`${path}.lock.sqlite`, { create: true })
        try {
          try { lock.exec("BEGIN IMMEDIATE") }
          catch (error) {
            if ((error as { code?: string }).code === "SQLITE_BUSY") {
              throw new Error("Another activation or action owns this station's state. Retry after it settles.")
            }
            throw error
          }
          const state = await read()
          return await operation(state, () => save(state))
        } finally { lock.close() }
      })
      tail = result.catch(() => {})
      return result
    },
  }
}

type DeliveryControl = { mode: "running" | "paused"; generation: number }

/** Independent of long-running claims so Pause can close admission immediately. */
export const deliveryControl = (path: string, clock: KitTimers, files: DeliveryFiles = deliveryFiles) => {
  const read = () => readJson<DeliveryControl>(files, path, () => ({ mode: "running", generation: 0 }))
  const exclusive = async <T>(operation: (state: DeliveryControl) => Promise<T>): Promise<T> => {
    await mkdir(dirname(path), { recursive: true })
    const lock = new Database(`${path}.lock.sqlite`, { create: true })
    try {
      const deadline = clock.now() + 5_000
      for (;;) {
        try { lock.exec("BEGIN IMMEDIATE"); break }
        catch (error) {
          if ((error as { code?: string }).code !== "SQLITE_BUSY" || clock.now() >= deadline) throw error
          await new Promise<void>(resolve => { clock.setTimeout(resolve, 5) })
        }
      }
      return await operation(await read())
    } finally { lock.close() }
  }
  const change = (mode: DeliveryControl["mode"]): Promise<DeliveryControl> => exclusive(async current => {
    const next = { mode, generation: current.generation + 1 }
    await files.replace(path, JSON.stringify(next))
    return next
  })
  const ensure = (state: DeliveryControl, generation: number) => {
    if (state.mode !== "running" || state.generation !== generation) throw new Error("Station admission changed while this action was in flight. Inspect before retrying.")
  }
  const dispatch = async <T>(generation: number, mode: DeliveryControl["mode"], operation: () => Promise<T>): Promise<T> => {
    const { pending } = await exclusive(async state => {
      if (mode === "running") ensure(state, generation)
      else if (state.mode !== "paused" || state.generation !== generation) throw new Error("Pause was superseded; no abort was dispatched.")
      const pending = operation()
      void pending.catch(() => {})
      return { pending }
    })
    return pending
  }
  return {
    read,
    pause: () => change("paused"),
    resume: () => change("running"),
    async admit() {
      const state = await read()
      if (state.mode === "paused") throw new Error("This station is paused. Resume before admitting work.")
      return state.generation
    },
    async ensure(generation: number) {
      ensure(await read(), generation)
    },
    dispatch: <T>(generation: number, operation: () => Promise<T>) => dispatch(generation, "running", operation),
    dispatchPause: <T>(generation: number, operation: () => Promise<T>) => dispatch(generation, "paused", operation),
  }
}
