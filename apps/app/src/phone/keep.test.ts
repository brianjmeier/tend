import { expect, test } from "bun:test"

import { storageKeep } from "./keep"

const storage = (refuses: boolean): Pick<Storage, "getItem" | "setItem" | "removeItem"> => {
  const held = new Map<string, string>()
  return {
    getItem: (key) => {
      if (refuses) throw new Error("the storage is closed")
      return held.get(key) ?? null
    },
    setItem: (key, value) => {
      if (refuses) throw new Error("the storage is closed")
      held.set(key, value)
    },
    removeItem: (key) => void held.delete(key),
  }
}

test("the web view's storage keeps the pairing under one key, and clearing it forgets it", () => {
  const keep = storageKeep(storage(false), "tend.phone.pairing")
  keep.write("kept")
  const read = keep.read()
  keep.clear()
  expect([read, keep.read()]).toEqual(["kept", null])
})

test("storage that refuses to be read holds no pairing", () => {
  expect(storageKeep(storage(true), "tend.phone.pairing").read()).toBeNull()
})
