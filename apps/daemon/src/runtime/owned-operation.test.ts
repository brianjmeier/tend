import { afterEach, beforeEach, describe, expect, test } from "bun:test"

import { createDaemonRuntime, type DaemonRuntime } from "./daemon-runtime"
import { admitOperation } from "./owned-operation"

let runtime: DaemonRuntime
beforeEach(() => { runtime = createDaemonRuntime() })
afterEach(() => runtime.dispose().catch(() => undefined))

describe("admitOperation", () => {
  test("the operation's outcome is the caller's and the child is retired afterwards", async () => {
    const parent = runtime.scope("services").child()
    await expect(admitOperation(parent, async () => 3, "closed")).resolves.toBe(3)
    await expect(admitOperation(parent, async () => { throw new Error("no") }, "closed")).rejects.toThrow("no")
    expect(parent.activeChildren).toBe(0)
  })

  test("a closing parent refuses new work and joins the admitted one", async () => {
    const parent = runtime.scope("services").child()
    const gate = Promise.withResolvers<void>()
    let done = false
    const admitted = admitOperation(parent, async () => { await gate.promise; done = true }, "The owner is closed.")
    const closing = parent.close()
    await expect(admitOperation(parent, async () => 1, "The owner is closed.")).rejects.toThrow("The owner is closed.")
    expect(done).toBe(false)
    gate.resolve()
    await admitted
    await closing
    expect(done).toBe(true)
  })
})
