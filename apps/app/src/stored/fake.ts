import type { Json } from "../../../../packages/protocol/src/index"
import type { Stored, StoredRead } from "./stored"

type Follower = { readonly key: string; readonly heard: (read: StoredRead) => void }

export const fakeStored = (): Stored => {
  const facts = new Map<string, Json>()
  const followers = new Set<Follower>()
  const readOf = (key: string): StoredRead => ({ kind: "read", value: facts.get(key) ?? null })
  return {
    read: async (key) => readOf(key),
    write: async (key, value) => {
      const was = JSON.stringify(facts.get(key) ?? null)
      if (value === null) facts.delete(key)
      if (value !== null) facts.set(key, value)
      if (was === JSON.stringify(value)) return null
      followers.forEach((follower) => {
        if (follower.key === key) follower.heard(readOf(key))
      })
      return null
    },
    follow: (key, heard) => {
      const follower: Follower = { key, heard }
      followers.add(follower)
      heard(readOf(key))
      return () => {
        followers.delete(follower)
      }
    },
  }
}
