import { testClock } from "../../../packages/protocol/src/test-clock"
import { afterEach, expect, test } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { deliveryState, deliveryFiles } from "./state"

const roots: string[] = []
afterEach(async () => { for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true }) })

test("a competing activation cannot overwrite another activation's accepted child state", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-delivery-state-")); roots.push(root)
  const path = join(root, "delivery.json")
  const old = deliveryState(path, deliveryFiles), replacement = deliveryState(path, deliveryFiles)
  let entered!: () => void, release!: () => void
  const admitted = new Promise<void>(resolve => { entered = resolve })
  const gate = new Promise<void>(resolve => { release = resolve })
  const beforeReload = old.exclusive(async (state, save) => {
    state.children.push({ key: "old", brief: "First task", displayName: "old", originSessionId: null, status: "pending" })
    await save(); entered(); await gate
    state.children[0]!.sessionId = "accepted-old"
    state.children[0]!.status = "spawned"
    await save()
  })
  await admitted
  const next = () => replacement.exclusive(async (state, save) => {
    state.children.push({ key: "new", brief: "Second task", displayName: "new", originSessionId: null, status: "spawned", sessionId: "accepted-new" })
    await save()
  })
  try { await expect(next()).rejects.toThrow("Another activation or action owns this station's state") }
  finally { release(); await beforeReload }
  await next()
  expect((await replacement.read()).children.map(child => child.sessionId)).toEqual(["accepted-old", "accepted-new"])
})

test("process death releases exclusion while the claim and paused admission survive", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-delivery-crash-")); roots.push(root)
  const path = join(root, "delivery.json"), ready = join(root, "ready"), script = join(root, "author.ts")
  const { writeFile } = await import("node:fs/promises")
  await writeFile(script, `import { deliveryState, deliveryControl, deliveryFiles } from ${JSON.stringify(join(import.meta.dir, "state.ts"))}
import { writeFile } from 'node:fs/promises'
await deliveryControl(${JSON.stringify(join(root, "control.json"))}, { now: Date.now, setTimeout: (callback, ms) => setTimeout(callback, ms), clearTimeout: handle => clearTimeout(handle as ReturnType<typeof setTimeout>) }, deliveryFiles).pause()
await deliveryState(${JSON.stringify(path)}, deliveryFiles).exclusive(async (state, save) => {
  state.children.push({key:'interrupted',brief:'The durable intent',displayName:'interrupted',originSessionId:null,status:'pending'})
  await save()
  await writeFile(${JSON.stringify(ready)}, 'saved')
  process.stdout.write("saved\\n")
  setInterval(() => {}, 1000)
  await new Promise(() => {})
})
`)
  const child = Bun.spawn([process.execPath, script], { stdin: "ignore", stdout: "pipe", stderr: "pipe" })
  const stderr = new Response(child.stderr).text()
  try {
    let saved = ""
    const output = child.stdout.getReader()
    try {
      for (;;) {
        const { value, done } = await output.read()
        if (done) break
        saved += new TextDecoder().decode(value)
        if (saved.includes("\n")) break
      }
    } finally { output.releaseLock() }
    if (saved !== "saved\n") throw new Error(`The child exited before persisting its intent: ${await stderr}`)
    const successor = deliveryState(path, deliveryFiles)
    await expect(successor.exclusive(async () => {})).rejects.toThrow("Another activation or action owns this station's state")
    child.kill("SIGKILL")
    await child.exited
    expect(await stderr).toBe("")
    const recoveredControl = deliveryControl(join(root, "control.json"), { now: () => 0, ...testClock({ startsAt: 0 }).timers }, deliveryFiles)
    expect(await recoveredControl.read()).toEqual({ mode: "paused", generation: 1 })
    await expect(recoveredControl.admit()).rejects.toThrow("paused")
    await recoveredControl.resume()
    expect(await recoveredControl.admit()).toBe(2)
    await successor.exclusive(async (state, save) => {
      expect(state.children).toMatchObject([{ key: "interrupted", status: "pending", brief: "The durable intent" }])
      state.children[0]!.sessionId = "recovered-identity"
      await save()
    })
    expect((await successor.read()).children[0]!.sessionId).toBe("recovered-identity")
  } finally {
    child.kill("SIGKILL")
    await child.exited
    await stderr
  }
}, 10_000)

import { deliveryControl } from "./state"
test("pause closes admission while a claim is busy and resume never revives an old permit", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-delivery-control-")); roots.push(root)
  const state = deliveryState(join(root, "delivery.json"), deliveryFiles)
  const old = deliveryControl(join(root, "control.json"), { now: () => 0, ...testClock({ startsAt: 0 }).timers }, deliveryFiles)
  const replacement = deliveryControl(join(root, "control.json"), { now: () => 0, ...testClock({ startsAt: 0 }).timers }, deliveryFiles)
  const permit = await old.admit()
  let entered!: () => void, release!: () => void
  const inside = new Promise<void>(resolve => { entered = resolve })
  const gate = new Promise<void>(resolve => { release = resolve })
  const busy = state.exclusive(async (_state, save) => { await save(); entered(); await gate; await save() })
  await inside
  try {
    expect(await replacement.pause()).toEqual({ mode: "paused", generation: 1 })
    await expect(old.admit()).rejects.toThrow("paused")
    await expect(old.ensure(permit)).rejects.toThrow("admission changed")
    expect(await replacement.resume()).toEqual({ mode: "running", generation: 2 })
    await expect(old.ensure(permit)).rejects.toThrow("admission changed")
    expect(await old.admit()).toBe(2)
  } finally { release(); await busy }
  expect(await deliveryControl(join(root, "control.json"), { now: () => 0, ...testClock({ startsAt: 0 }).timers }, deliveryFiles).read()).toEqual({ mode: "running", generation: 2 })
})


test("a paused or superseded permit cannot dispatch an effect, and a pending effect does not hold Pause", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-delivery-dispatch-")); roots.push(root)
  const path = join(root, "control.json"), original = deliveryControl(path, { now: () => 0, ...testClock({ startsAt: 0 }).timers }, deliveryFiles), replacement = deliveryControl(path, { now: () => 0, ...testClock({ startsAt: 0 }).timers }, deliveryFiles)
  const permit = await original.admit()
  let release!: () => void, started!: () => void
  const gate = new Promise<string>(resolve => { release = () => resolve("accepted") })
  const inside = new Promise<void>(resolve => { started = resolve })
  const pending = original.dispatch(permit, () => { started(); return gate })
  await inside
  try {
    await replacement.pause()
    let calls = 0
    await expect(original.dispatch(permit, async () => { calls += 1 })).rejects.toThrow("admission changed")
    await replacement.resume()
    await expect(original.dispatch(permit, async () => { calls += 1 })).rejects.toThrow("admission changed")
    expect(calls).toBe(0)
  } finally { release() }
  expect(await pending).toBe("accepted")
})
