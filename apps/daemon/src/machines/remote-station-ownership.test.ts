import { testIds } from "../test-support/ids"
import { expect, test } from "bun:test"
import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { createRemoteStationOwnership } from "./remote-station-ownership"

const fixture = (replace: () => Promise<void>) => {
  const runtime = createDaemonRuntime()
  const scope = runtime.scope("services")
  const ownership = createRemoteStationOwnership({ randomId: testIds(0),
    scope, stateDirectory: "/unused",
    openOwnershipLedger: async () => ({ entries: [], replace }),
    gateway: { resolve: async () => { throw new Error("unexpected lookup") } },
    merger: { machine: () => { throw new Error("unexpected projection") } },
    stopped: () => false, hostedFor: () => undefined, onForget: () => {},
  })
  return { runtime, ownership }
}

test("ownership drains accepted FIFO writes after root closes, then refuses late submissions", async () => {
  const entered = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  const events: string[] = []
  let writes = 0
  const { runtime, ownership } = fixture(async () => {
    const write = ++writes
    events.push(`start ${write}`)
    if (write === 1) { entered.resolve(); await release.promise }
    events.push(`end ${write}`)
  })
  await ownership.ready()
  const first = ownership.persist()
  const second = ownership.persist()
  await entered.promise
  const root = runtime.dispose()
  const closing = ownership.close()
  await expect(ownership.persist()).rejects.toThrow("closed")
  expect(events).toEqual(["start 1"])
  release.resolve()
  await Promise.all([first, second, closing, root])
  expect(events).toEqual(["start 1", "end 1", "start 2", "end 2"])
})

test("a failed ownership write rejects its caller without poisoning the next accepted write", async () => {
  const primary = new Error("ledger write failed")
  let writes = 0
  const { runtime, ownership } = fixture(async () => { if (++writes === 1) throw primary })
  try {
    await ownership.ready()
    const first = ownership.persist()
    const second = ownership.persist()
    await expect(first).rejects.toBe(primary)
    await expect(second).resolves.toBeUndefined()
    expect(writes).toBe(2)
  } finally { await ownership.close(); await runtime.dispose() }
})

test("failed restoration settles readiness and still permits the owned worker to close", async () => {
  const runtime = createDaemonRuntime()
  const primary = new Error("invalid restored ledger")
  const ownership = createRemoteStationOwnership({ randomId: testIds(0),
    scope: runtime.scope("services"), stateDirectory: "/unused",
    openOwnershipLedger: async () => { throw primary },
    gateway: { resolve: async () => { throw new Error("unexpected lookup") } },
    merger: { machine: () => { throw new Error("unexpected projection") } },
    stopped: () => false, hostedFor: () => undefined, onForget: () => {},
  })
  await expect(ownership.ready()).rejects.toBe(primary)
  await ownership.close()
  await runtime.dispose()
})
