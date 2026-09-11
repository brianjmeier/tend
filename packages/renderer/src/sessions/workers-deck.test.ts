import { describe, expect, test } from "bun:test"

import { loadWorkersFolded, saveWorkersFolded } from "./workers-deck"

const memory = (): Storage => {
  const held = new Map<string, string>()
  return {
    get length() {
      return held.size
    },
    clear: () => held.clear(),
    getItem: (key: string) => held.get(key) ?? null,
    key: (index: number) => [...held.keys()][index] ?? null,
    removeItem: (key: string) => held.delete(key),
    setItem: (key: string, value: string) => void held.set(key, value),
  } as Storage
}

describe("the workers deck's fold", () => {
  test("open until it is folded, and folded across every later read", () => {
    const storage = memory()
    expect(loadWorkersFolded(storage)).toBe(false)
    saveWorkersFolded(true, storage)
    expect(loadWorkersFolded(storage)).toBe(true)
    saveWorkersFolded(false, storage)
    expect(loadWorkersFolded(storage)).toBe(false)
    expect(storage.length).toBe(0)
  })

  test("a storage that refuses costs the memory, never the read", () => {
    const refusing = {
      getItem: () => {
        throw new Error("blocked")
      },
      setItem: () => {
        throw new Error("blocked")
      },
      removeItem: () => {
        throw new Error("blocked")
      },
    } as unknown as Storage
    expect(loadWorkersFolded(refusing)).toBe(false)
    expect(() => saveWorkersFolded(true, refusing)).not.toThrow()
  })
})
