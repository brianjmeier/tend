import { expect, test } from "bun:test"
import { createTauriUpdatesPort, decodeUpdateSnapshot } from "./updates"

const idle = { revision: 1, phase: "idle", currentVersion: "1.0.0" } as const
test("native update snapshots reject unknown fields and malformed progress or actionable state", () => {
  expect(decodeUpdateSnapshot(idle)).toEqual(idle)
  expect(decodeUpdateSnapshot({ ...idle, phase: "incomplete", message: "Installation may be incomplete." }).phase).toBe("incomplete")
  expect(decodeUpdateSnapshot({ ...idle, phase: "available", version: "2", token: "t", notes: "What changed" }).notes).toBe("What changed")
  for (const value of [null, { ...idle, extra: true }, { ...idle, revision: -1 },
    { ...idle, phase: "ready" }, { ...idle, phase: "downloading", version: "2", token: "t", downloaded: -1 },
    { ...idle, downloaded: 9, total: 8 }, { ...idle, token: null }, { ...idle, notes: "" }, { ...idle, phase: "exploded" }]) {
    expect(() => decodeUpdateSnapshot(value)).toThrow()
  }
})

test("new progress survives a stale initial read and listeners are released", async () => {
  const reading = Promise.withResolvers<unknown>()
  let listener: ((value: unknown) => void) | undefined
  let released = 0
  const calls: unknown[] = []
  const port = createTauriUpdatesPort({
    invoke: (command, args) => { calls.push([command, args]); return reading.promise },
    listen: async callback => { listener = callback; return () => { released++ } },
  })
  const seen: number[] = []
  const dispose = await port.subscribe(value => seen.push(value.revision))
  const read = port.read()
  const progress = { ...idle, revision: 4, phase: "downloading", version: "2.0.0", token: "t", downloaded: 12 } as const
  listener!(progress)
  listener!({ ...progress, revision: 3, downloaded: 2 })
  reading.resolve(idle)
  expect(await read).toEqual(progress)
  expect(seen).toEqual([4])
  dispose(); dispose()
  listener!({ ...progress, revision: 5 })
  expect(seen).toEqual([4])
  expect(released).toBe(1)
  expect(calls).toEqual([["native_update_state", undefined]])
})

test("commands carry only the native retained artifact token", async () => {
  const calls: unknown[] = []
  const port = createTauriUpdatesPort({ invoke: async (command, args) => { calls.push([command, args]); return idle }, listen: async () => () => {} })
  await port.check(); await port.download("checked"); await port.install("verified"); await port.cancel()
  expect(calls).toEqual([["native_update_check", undefined], ["native_update_download", { token: "checked" }], ["native_update_install", { token: "verified" }], ["native_update_cancel", undefined]])
})
