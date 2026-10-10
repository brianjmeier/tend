import { expect, test } from "bun:test"
import { createTauriUpdatesPort, decodeUpdateSnapshot } from "./updates"

const idle = { revision: 1, phase: "idle", currentVersion: "1.0.0" } as const
test("native update snapshots reject unknown fields and malformed progress or actionable state", () => {
  expect(decodeUpdateSnapshot(idle)).toEqual(idle)
  expect(decodeUpdateSnapshot({ ...idle, phase: "incomplete", message: "Installation may be incomplete." }).phase).toBe("incomplete")
  expect(decodeUpdateSnapshot({ ...idle, phase: "staging", version: "2", token: "t", notes: "What changed" }).notes).toBe("What changed")
  for (const value of [null, { ...idle, extra: true }, { ...idle, revision: -1 }, { ...idle, phase: "available", version: "2", token: "t" },
    { ...idle, phase: "ready" }, { ...idle, phase: "downloading", version: "2", token: "t", downloaded: -1 },
    { ...idle, downloaded: 9, total: 8 }, { ...idle, token: null }, { ...idle, notes: "" }, { ...idle, phase: "exploded" }]) {
    expect(() => decodeUpdateSnapshot(value)).toThrow()
  }
})

const staged = { ...idle, phase: "staged", version: "0.0.1-alpha.90", token: "t", staged: { buildId: "0.0.1-alpha.90+cccccccccccc", untested: true } } as const
test("a staged build names its build, a refused preparation says why, and a failure names no candidate", () => {
  expect(decodeUpdateSnapshot(staged).staged).toEqual({ buildId: "0.0.1-alpha.90+cccccccccccc", untested: true })
  const refused = { ...idle, phase: "ready", version: "0.0.1-alpha.90", token: "t", message: "Could not prepare alpha.90: The state document is from a newer build." } as const
  expect(decodeUpdateSnapshot(refused).message).toBe(refused.message)
  const discarded = { ...idle, phase: "failed", message: "Could not prepare alpha.90: The prepared download changed on disk." } as const
  expect(decodeUpdateSnapshot(discarded)).toEqual(discarded)
  const newer = { ...idle, phase: "downloading", version: "0.0.1-alpha.91", token: "u", downloaded: 0, staged: staged.staged } as const
  expect(decodeUpdateSnapshot(newer).staged?.buildId).toBe("0.0.1-alpha.90+cccccccccccc")
  for (const value of [{ ...staged, staged: undefined }, { ...staged, staged: { buildId: "", untested: false } },
    { ...staged, staged: { buildId: "b", untested: "no" } }, { ...staged, staged: { buildId: "b", untested: false, path: "/x" } },
    { ...staged, token: undefined }, { ...refused, message: undefined }, { ...discarded, message: undefined }, { ...discarded, token: "t" }]) {
    expect(() => decodeUpdateSnapshot(JSON.parse(JSON.stringify(value)))).toThrow()
  }
})

test("a hold that waits names what it waits for", () => {
  const waiting = { ...staged, phase: "waiting", waiting: { conversations: 1, remote: 0, deploy: "dev-brian" } } as const
  expect(decodeUpdateSnapshot(waiting)).toMatchObject({ waiting: { conversations: 1, remote: 0, deploy: "dev-brian" } })
  expect(decodeUpdateSnapshot({ ...waiting, waiting: { conversations: 0, remote: 2, deploy: null } })).toMatchObject({ waiting: { deploy: null } })
  expect(decodeUpdateSnapshot({ ...staged, phase: "waiting" }).phase).toBe("waiting")
  for (const value of [{ ...waiting, waiting: { conversations: -1, remote: 0, deploy: null } }, { ...waiting, waiting: { conversations: 0, remote: 0 } },
    { ...waiting, waiting: { conversations: 0, remote: 0, deploy: "" } }, { ...waiting, waiting: { conversations: 0, remote: 0, deploy: null, why: "x" } },
    { ...waiting, token: undefined }]) {
    expect(() => decodeUpdateSnapshot(JSON.parse(JSON.stringify(value)))).toThrow()
  }
})

test("a fresh build names the build it kept", () => {
  expect(decodeUpdateSnapshot({ ...idle, kept: "0.0.1-alpha.85" }).kept).toBe("0.0.1-alpha.85")
  expect(() => decodeUpdateSnapshot({ ...idle, kept: "" })).toThrow()
})

const quiet = { invoke: async () => idle, listen: async () => () => {}, report: async () => {} }

test("new progress survives a stale initial read and listeners are released", async () => {
  const reading = Promise.withResolvers<unknown>()
  let listener: ((value: unknown) => void) | undefined
  let released = 0
  const calls: unknown[] = []
  const port = createTauriUpdatesPort({
    ...quiet,
    invoke: (command, args) => { calls.push([command, args]); return reading.promise },
    listen: async callback => { listener = callback; return () => { released++ } },
  })
  const seen: number[] = []
  const dispose = await port.subscribe(value => seen.push(value.revision))
  const read = port.state()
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

test("the snapshot's phases reach the port as the shell sent them: staged, waiting, installing, failed", async () => {
  let listener: ((value: unknown) => void) | undefined
  const port = createTauriUpdatesPort({ ...quiet, listen: async callback => { listener = callback; return () => {} } })
  const seen: unknown[] = []
  await port.subscribe(value => seen.push([value.phase, ("waiting" in value ? value.waiting : undefined) ?? value.staged?.buildId ?? value.message ?? value.version]))
  listener!({ ...staged, revision: 2 })
  listener!({ ...staged, revision: 3, phase: "waiting", waiting: { conversations: 1, remote: 0, deploy: null } })
  listener!({ ...idle, revision: 4, phase: "installing", version: "0.0.1-alpha.90" })
  listener!({ ...idle, revision: 5, phase: "failed", message: "Could not prepare alpha.90: no." })
  expect(seen).toEqual([
    ["staged", "0.0.1-alpha.90+cccccccccccc"],
    ["waiting", { conversations: 1, remote: 0, deploy: null }],
    ["installing", "0.0.1-alpha.90"],
    ["failed", "Could not prepare alpha.90: no."],
  ])
})

test("install, switch now and retry reach the shell's own commands, and a line reaches the daemon", async () => {
  const calls: unknown[] = []
  const reported: string[] = []
  const port = createTauriUpdatesPort({ ...quiet, invoke: async (command, args) => { calls.push([command, args]); return idle }, report: async line => { reported.push(line) } })
  await port.install("staged-token"); await port.switchNow(); await port.retry()
  await port.publish("alpha.90 ready")
  expect(calls).toEqual([["native_update_install", { token: "staged-token" }], ["native_update_switch_now", undefined], ["native_update_check", undefined]])
  expect(reported).toEqual(["alpha.90 ready"])
})
