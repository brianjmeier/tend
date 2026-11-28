import { expect, test } from "bun:test"

import type { Stored, StoredRead } from "./stored"

export type Windows = { readonly one: Stored; readonly other: Stored }

const SEEN = { cards: ["the first card", "the second card"] }

type Hearing = { readonly hear: (read: StoredRead) => void; readonly heard: () => readonly StoredRead[]; readonly until: (count: number) => Promise<readonly StoredRead[]> }

const hearing = (): Hearing => {
  const heard: StoredRead[] = []
  const waiting = new Map<number, () => void>()
  return {
    hear: (read) => {
      heard.push(read)
      waiting.get(heard.length)?.()
    },
    heard: () => [...heard],
    until: (count) =>
      heard.length >= count
        ? Promise.resolve([...heard])
        : new Promise((resolve) => {
            waiting.set(count, () => resolve([...heard]))
          }),
  }
}

export const storedContract = (name: string, open: () => Promise<Windows>): void => {
  test(`${name}: what one window stores, another reads, and storing nothing removes it`, async () => {
    const { one, other } = await open()
    const unread = await other.read("seen")
    const stored = await one.write("seen", SEEN)
    const read = await other.read("seen")
    const removed = await one.write("seen", null)
    const gone = await other.read("seen")
    expect([stored, removed]).toEqual([null, null])
    expect([unread, read, gone]).toEqual([{ kind: "read", value: null }, { kind: "read", value: SEEN }, { kind: "read", value: null }])
  })

  test(`${name}: a window following a fact hears it as it stands, then another window's write, without asking again`, async () => {
    const { one, other } = await open()
    await one.write("folded", false)
    const followed = hearing()
    const stop = other.follow("folded", followed.hear)
    await followed.until(1)
    await one.write("folded", true)
    const heard = await followed.until(2)
    stop()
    expect(heard).toEqual([{ kind: "read", value: false }, { kind: "read", value: true }])
  })

  test(`${name}: once a window stops following, it hears no more, while a window still following does`, async () => {
    const { one, other } = await open()
    const stopped = hearing()
    const still = hearing()
    const stop = other.follow("open", stopped.hear)
    const keep = other.follow("open", still.hear)
    await Promise.all([stopped.until(1), still.until(1)])
    stop()
    await one.write("open", "yes")
    const kept = await still.until(2)
    keep()
    expect([stopped.heard(), kept]).toEqual([[{ kind: "read", value: null }], [{ kind: "read", value: null }, { kind: "read", value: "yes" }]])
  })
}
