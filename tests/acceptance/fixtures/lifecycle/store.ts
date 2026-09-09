import { mkdir, readFile, rename, writeFile } from "node:fs/promises"
import { dirname } from "node:path"

export type Workspace = { mode: "isolated" | "shared"; repository: string; branch: string; cwd: string }
export type Worker = {
  slot: string; goal: string; role: "frontline" | "background"
  origin: { kind: "user" } | { kind: "session"; sessionId: string }
  supervisor: string | null; root: string; sessionId?: string; workspace: Workspace
  archived?: boolean; launchFailure?: { message: string }; restNotifiedAt?: string
  reportRevision?: number
}
export type CleanupIntent = { slot: string; sessionId: string; reason: "archive" | "kill" | "delete" }
export type LifecycleState = { entries: Worker[]; cleanup: CleanupIntent[]; observedAlive?: Record<string, boolean> }
export interface LifecycleStore {
  read(): Promise<LifecycleState>
  update<T>(change: (state: LifecycleState) => T | Promise<T>): Promise<T>
}

/** One activation owns this file. Updates are serialized and replace atomically. */
export const lifecycleStore = (path: string): LifecycleStore => {
  let tail: Promise<unknown> = Promise.resolve()
  const read = async (): Promise<LifecycleState> => {
    try { return JSON.parse(await readFile(path, "utf8")) as LifecycleState }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return { entries: [], cleanup: [] }
      throw error
    }
  }
  return {
    read: async () => { await tail; return read() },
    update: <T>(change: (state: LifecycleState) => T | Promise<T>): Promise<T> => {
      const result = tail.then(async () => {
        const state = await read()
        const answer = await change(state)
        await mkdir(dirname(path), { recursive: true })
        const temporary = `${path}.${crypto.randomUUID()}.tmp`
        await writeFile(temporary, JSON.stringify(state))
        await rename(temporary, path)
        return answer
      })
      tail = result.catch(() => {})
      return result
    },
  }
}
