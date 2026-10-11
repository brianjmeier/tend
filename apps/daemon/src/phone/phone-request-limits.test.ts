import { testRandom } from "../test-support/ids"
import { testIds } from "../test-support/ids"
import { testClock } from "../../../../packages/protocol/src/test-clock"
import { afterEach } from "bun:test"
import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { expect, test } from "bun:test"
import { createPhoneGateway } from "./phone-gateway"

test("the direct gateway applies body limits even without content-length", async () => {
  const gateway = await createPhoneGateway({ lan: "on", now: testClock({ startsAt: 0 }).now, random: testRandom(0), randomId: testIds(0), timers: testClock({ startsAt: 0 }).timers,
    scope: fixtureScope(),
    document: { load: async () => ({ enabled: true, port: 0, devices: [] }), save: async () => {} },
    bind: "127.0.0.1", addresses: () => [],
    listen: () => ({ port: 12345, stop: async () => {} }),
  })
  let received = 0
  await gateway.open({ health: () => new Response(), wire: async request => {
    received = (await request.arrayBuffer()).byteLength
    return new Response(null, { status: 204 })
  } })
  try {
    const code = gateway.mintCode().code!.code
    const paired = await gateway.pair(code, "test phone")
    if (paired.kind !== "paired") throw new Error("pairing failed")
    const headers = { authorization: `Bearer ${paired.token}` }
    const upload = await gateway.answerFromAway(new Request("http://home/v1/rpc/machines.upload.append", { method: "POST", headers, body: "x".repeat(136633) }))
    expect(upload.status).toBe(204)
    expect(received).toBe(136633)
    received = 0
    const ordinary = await gateway.answerFromAway(new Request("http://home/v1/rpc/tools", { method: "POST", headers, body: "x".repeat(65537) }))
    expect(ordinary.status).toBe(413)
    expect(received).toBe(0)
  } finally { await gateway.stop() }
})

const runtimes: ReturnType<typeof createDaemonRuntime>[] = []
afterEach(async () => { for (const runtime of runtimes.splice(0)) await runtime.dispose() })
const fixtureScope = () => { const runtime = createDaemonRuntime(); runtimes.push(runtime); return runtime.scope("services") }
