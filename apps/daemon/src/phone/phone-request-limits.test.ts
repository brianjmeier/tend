import { testRandom } from "../test-support/ids"
import { testIds } from "../test-support/ids"
import { testClock } from "../../../../packages/protocol/src/test-clock"
import { afterEach } from "bun:test"
import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { expect, test } from "bun:test"
import { createPhoneGateway } from "./phone-gateway"
import { sessionProofMessage, type LineAudience } from "../../../../packages/protocol/src/phone-gateway-wire"

const deviceKey = async () => {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"])
  const exported = await crypto.subtle.exportKey("jwk", pair.publicKey)
  const publicKey: JsonWebKey = { kty: "EC", crv: "P-256", x: exported.x, y: exported.y }
  const sign = async (nonce: string, deviceId: string, ts: number, audience: LineAudience) => ({
    kind: "signature",
    version: 2,
    nonce,
    ts,
    route: audience.route,
    fingerprint: audience.fingerprint,
    signature: Buffer.from(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, pair.privateKey, new TextEncoder().encode(sessionProofMessage(nonce, deviceId, ts, audience)))).toString("base64url"),
  })
  return { publicKey, sign }
}

test("the direct gateway applies body limits even without content-length", async () => {
  const gateway = await createPhoneGateway({ subtle: crypto.subtle, lan: "on", now: testClock({ startsAt: 0 }).now, random: testRandom(0), randomId: testIds(0), timers: testClock({ startsAt: 0 }).timers,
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
    const key = await deviceKey()
    const paired = await gateway.pair(code, "test phone", key.publicKey)
    if (paired.kind !== "paired") throw new Error("pairing failed")
    const fingerprint = gateway.status().fingerprint!
    const nonce = ((await (await gateway.answerFromAway(new Request("http://home/v1/session/nonce"))).json()) as { nonce: string }).nonce
    const session = await gateway.answerFromAway(new Request("http://home/v1/session", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ deviceId: paired.deviceId, proof: await key.sign(nonce, paired.deviceId, 0, { route: "home", fingerprint }) }),
    }))
    expect(session.status).toBe(200)
    const headers = { cookie: session.headers.get("set-cookie")!.split(";")[0]! }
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
