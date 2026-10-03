import { watch } from "node:fs"
import { readFile } from "node:fs/promises"
import { dirname } from "node:path"

export const writtenFile = async (path: string): Promise<string> => {
  const ready = Promise.withResolvers<string>()
  const inspect = async () => {
    try {
      const value = await readFile(path, "utf8")
      if (value !== "") ready.resolve(value)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") ready.reject(error)
    }
  }
  const watcher = watch(dirname(path), () => { void inspect().catch(ready.reject) })
  try { await inspect(); return await ready.promise }
  finally { watcher.close() }
}

export const readinessSignal = () => {
  let revision = 0
  let closed = false
  const pending = new Set<ReturnType<typeof Promise.withResolvers<void>>>()
  return {
    revision: () => revision,
    changed: () => {
      revision++
      for (const waiter of pending) waiter.resolve()
      pending.clear()
    },
    next: (after: number): Promise<void> => {
      if (closed) return Promise.reject(new Error("The fixture closed before the awaited change."))
      if (revision !== after) return Promise.resolve()
      const waiter = Promise.withResolvers<void>()
      void waiter.promise.catch(() => {})
      pending.add(waiter)
      return waiter.promise
    },
    close: () => {
      closed = true
      for (const waiter of pending) waiter.reject(new Error("The fixture closed before the awaited change."))
      pending.clear()
    },
  }
}

export const until = async <Value>(
  read: () => Value | undefined,
  what: string,
  timeoutMs = 8_000,
): Promise<Value> => {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const value = read()
    if (value !== undefined) return value
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`)
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
}

export const collector = <Item>(subscribe: (listener: (item: Item) => void) => unknown, what = "item") => {
  const seen: Item[] = []
  const waiters: { predicate: (item: Item) => boolean; resolve: (item: Item) => void }[] = []
  subscribe(item => {
    seen.push(item)
    for (let index = waiters.length - 1; index >= 0; index -= 1) {
      if (waiters[index]!.predicate(item)) waiters.splice(index, 1)[0]!.resolve(item)
    }
  })
  return {
    seen,
    next: (predicate: (item: Item) => boolean): Promise<Item> => {
      const already = seen.find(predicate)
      if (already !== undefined) return Promise.resolve(already)
      return new Promise<Item>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`the awaited ${what} never arrived`)), 5_000)
        waiters.push({ predicate, resolve: item => { clearTimeout(timer); resolve(item) } })
      })
    },
  }
}
