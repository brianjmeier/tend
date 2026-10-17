import { realClock } from "../../../packages/protocol/src/timers"
/**
 * A home for the shell's interop test: the daemon's real sealed door
 * (tend/src/sealed-door.ts) on a WebSocket at /pipe, answering a few routes
 * the way the arm would. Prints one line — `<port> <fingerprint>` — and
 * stays up until stdin closes.
 */
import { REQUEST_FRAME_BOUND } from "../../../packages/protocol/src/request-limits"
import { mintSealKey, sealFingerprint } from "../../../apps/daemon/src/phone/seal"
import { openSealedDoor, SEALED_DOOR_LIMITS } from "../../../apps/daemon/src/phone/sealed-door"
import { parsePipeAck } from "../../../packages/protocol/src/route-relay-wire"
import { createDaemonRuntime } from "../../../apps/daemon/src/runtime/daemon-runtime"

if (process.argv.includes("--browser-acceptance")) {
  await browserAcceptance()
  process.exit(0)
}

const key = await mintSealKey(crypto.subtle)
const fingerprint = await sealFingerprint(crypto.subtle, key.publicJwk)
const encoder = new TextEncoder()
let aborted = 0

const answer = async (request: Request): Promise<Response> => {
  const url = new URL(request.url)
  if (url.pathname === "/v1/session" && request.method === "POST") {
    return Response.json({ deviceId: "fixture", expiresAt: Date.now() + 3_600_000 }, {
      headers: { "set-cookie": `tend_session=${"a".repeat(64)}; Path=/v1; Max-Age=3600; HttpOnly; SameSite=Strict` },
    })
  }
  if (url.pathname === "/v1/redirect-peer") return new Response(null, { status: 307, headers: { location: "/v1/health" } })
  if (url.pathname === "/v1/active-answer") return new Response("export {}", { headers: { "content-type": "text/javascript" } })
  if (url.pathname === "/v1/site-state-attack") {
    const headers = new Headers({ "content-type": "application/json" })
    headers.append("Clear-Site-Data", '"cookies"'); headers.append("clear-site-data", '"storage"'); headers.set("Report-To", '{"group":"foreign"}')
    return new Response("{}", { headers })
  }
  if (url.pathname === "/v1/health") {
    return Response.json({ ok: true, seen: Object.fromEntries(request.headers) })
  }
  if (url.pathname === "/v1/audience-spoof" || url.pathname === "/v1/session/nonce") {
    /* A home naming an audience of its own choosing, on the nonce and off
       it, and asking for its nonce to be cached: the door must drop both. */
    const headers = new Headers({ "content-type": "application/json", "cache-control": "public, max-age=600" })
    headers.append("Tend-Line-Audience", `defghijklmnopqrstuvwxyzabc.${fingerprint}`)
    headers.append("tend-line-audience", `home.${"a".repeat(32)}`)
    return new Response(url.pathname === "/v1/session/nonce" ? JSON.stringify({ nonce: "fixture" }) : "{}", { headers })
  }
  if (url.pathname === "/assets/app-0123abcd.js") {
    /* A hashed asset, cached the way the phone app caches it. */
    return new Response("export {}", {
      headers: {
        "content-type": "text/javascript",
        "cache-control": "public, max-age=31536000, immutable",
        expires: "Fri, 24 Sep 2027 00:00:00 GMT",
      },
    })
  }
  if (url.pathname === "/v1/views/Workers/ABC123") {
    return new Response("export default function Region(){ return null }", { headers: { "content-type": "text/javascript" } })
  }
  if (url.pathname === "/v1/rpc/machines.upload.append") {
    return Response.json({ bytes: (await request.arrayBuffer()).byteLength })
  }
  if (url.pathname === "/v1/echo") {
    return new Response(await request.text(), { headers: { "content-type": "text/plain" } })
  }
  if (url.pathname === "/v1/stream") {
    let n = 0
    return new Response(
      new ReadableStream<Uint8Array>({
        pull(controller) {
          n += 1
          controller.enqueue(encoder.encode(`{"n":${n}}\n`))
          if (n === 3) controller.close()
        },
      }),
      { headers: { "content-type": "application/x-ndjson" } },
    )
  }
  if (url.pathname === "/v1/forever") {
    return new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(encoder.encode("first\n"))
        },
        cancel() {
          aborted += 1
        },
      }),
      { headers: { "content-type": "application/x-ndjson" } },
    )
  }
  if (url.pathname === "/v1/flood") {
    /* More chunks than the door will hold, then a wait: the buffer overfills
       and the answer stays open, so a cancel still counts. Small chunks and a
       fixed count on purpose — the door's buffer is a chunk count, so a few
       megabytes fill it, and a real flood would only measure the socket. */
    let sent = 0
    return new Response(
      new ReadableStream<Uint8Array>({
        async pull(controller) {
          if (sent >= 1024) return await new Promise<void>(() => {})
          sent += 1
          controller.enqueue(new Uint8Array(4 * 1024))
          if (sent % 32 === 0) await Bun.sleep(0)
        },
        cancel() {
          aborted += 1
        },
      }),
      { headers: { "content-type": "application/octet-stream" } },
    )
  }
  if (url.pathname === "/v1/bulk") {
    /* An exact volume, read in full by the client: what survives the line. */
    const total = Number(url.searchParams.get("mb") ?? 64)
    let sent = 0
    return new Response(
      new ReadableStream<Uint8Array>({
        async pull(controller) {
          if (sent >= total * 16) return controller.close()
          sent += 1
          controller.enqueue(new Uint8Array(64 * 1024).fill(sent % 251))
          if (sent % 16 === 0) await Bun.sleep(0)
        },
      }),
      { headers: { "content-type": "application/octet-stream" } },
    )
  }
  if (url.pathname === "/v1/never") {
    /* A head that never comes: the shell's deadline has to answer for it. */
    request.signal.addEventListener("abort", () => { aborted += 1 })
    return await new Promise<Response>(() => {})
  }
  if (url.pathname === "/v1/aborted") return Response.json({ aborted })
  if (url.pathname === "/v1/nothing") return new Response(null, { status: 204 })
  if (url.pathname === "/") return new Response("<html><body>Tend on a phone</body></html>", { headers: { "content-type": "text/html" } })
  return new Response("not here", { status: 404 })
}

type Data = { door?: ReturnType<typeof openSealedDoor> }
const runtime = createDaemonRuntime()
const scope = runtime.scope("services")
const server = Bun.serve<Data>({
  hostname: "127.0.0.1",
  port: 0,
  idleTimeout: 0,
  fetch: (request, bunServer) => {
    if (new URL(request.url).pathname === "/pipe" || /^\/r\/[a-z2-7]{26}\/pipe$/.test(new URL(request.url).pathname)) {
      return bunServer.upgrade(request, { data: {} }) ? undefined : new Response("upgrade", { status: 426 })
    }
    return new Response("the pipe is at /pipe", { status: 404 })
  },
  websocket: {
    maxPayloadLength: REQUEST_FRAME_BOUND + 16 + 4,
    open(ws) {
      if (!scope.accepting) return ws.close(1001, "the home is stopping")
      ws.data.door = openSealedDoor({
        subtle: crypto.subtle, now: realClock.now, timers: realClock, scope, limits: SEALED_DOOR_LIMITS, admitted: () => {},
        key,
        answer,
        send: (bytes) => {
          if (ws.readyState !== 1) return false
          ws.send(bytes)
          return true
        },
        /* What the socket still holds, so the door paces itself the way the
           arm's does rather than piling an answer into a slow line. */
        buffered: () => ws.getBufferedAmount(),
        close: (code, reason) => ws.close(code, reason),
      })
    },
    message(ws, message) {
      if (typeof message === "string") { if (parsePipeAck(message) === undefined) ws.close(4400, "a pipe carries bytes and acknowledgements") }
      else ws.data.door?.receive(new Uint8Array(message))
    },
    close(ws) {
      ws.data.door?.close()
    },
  },
})

console.log(`${server.port} ${fingerprint}`)
try {
  for await (const _line of console) {
    /* stdin stays open while the test runs */
  }
} finally {
  try { await runtime.dispose() }
  finally { await server.stop(true) }
}


/** Real Chromium storage, the production native Held/proxy, and real gateways.
 * Run explicitly after cargo builds interop; never installs a browser or app. */
async function browserAcceptance(): Promise<void> {
  const { strict: assert } = await import("node:assert")
  const { mkdtemp, mkdir } = await import("node:fs/promises")
  const { join, resolve } = await import("node:path")
  const { chromium } = await import("playwright")
  const { createPhoneGateway } = await import("../../../apps/daemon/src/phone/phone-gateway")
  const { createRouteLink, dialWebSocket } = await import("../../../apps/daemon/src/phone/relay-link")
  const { writeOwnerFile } = await import("../../../apps/daemon/src/state/owner-file")
  const { startRelay } = await import("../../../apps/relay/relay")
  const { realClock } = await import("../../../packages/protocol/src/timers")
  const { createMachineGrantOwner, machineGrantProjectionOf } = await import("../../../apps/daemon/src/machines/machine-device-grants")
  const { startDaemonServer } = await import("../../../apps/daemon/src/transport/daemon-server")
  const { openStateWriter } = await import("../../../apps/daemon/src/state/state-writer")
  const { initialConversationState } = await import("../../../apps/daemon/src/conversations/conversation-state")
  const { sha256Hex } = await import("../../../packages/protocol/src/frames")
  const { routeIdOf, mintRelayKey } = await import("../../../packages/protocol/src/route-relay-wire")
  const root = await mkdtemp("/private/tmp/tend-browser-origin-")
  const repository = resolve(import.meta.dir, "../../..")
  const binary = process.env.TEND_NATIVE_INTEROP_BINARY
  assert(binary !== undefined, "TEND_NATIVE_INTEROP_BINARY must name the freshly embedded native lib test binary")
  const fixtureTest = process.env.TEND_NATIVE_FIXTURE_TEST ?? "native_catalog_browser_fixture"
  const build = await Bun.build({ entrypoints: [join(repository, "packages/renderer/src/shell/device-credential.ts")], target: "browser" })
  assert.equal(build.success, true)
  const library = await build.outputs[0]!.text()
  const regionBuild = await Bun.build({ entrypoints: [join(repository, "native/tend-shell/tests/region-view.browser.tsx")], target: "browser" })
  assert.equal(regionBuild.success, true)
  const regionSource = await regionBuild.outputs[0]!.text()
  let machineViewSource = ""
  const html = '<!doctype html><title>Untrusted gateway page</title><script>window.gatewayFixtureExecuted=true</script>'
  const installation = "a".repeat(26), otherInstallation = "b".repeat(26)
  const machineKey = await mintRelayKey(crypto.subtle)
  const peerKey = await mintRelayKey(crypto.subtle)
  const peerRoute = await routeIdOf(crypto.subtle, peerKey.publicJwk)
  const otherMachineKey = await mintRelayKey(crypto.subtle)
  const relay = startRelay({ hostname: "127.0.0.1", port: 0, now: realClock.now, timers: realClock, random: (count) => crypto.getRandomValues(new Uint8Array(count)), build: "test", publicUrl: null, wait: Bun.sleep, report: () => {} })
  const relayUrl = `ws://127.0.0.1:${relay.port}/hosts`
  const endpoints: Array<{ stop(): Promise<void> }> = []
  const documents = new Map<string, any>()
  const seenCookies = new Map<string, string[]>()
  const seenActions: unknown[] = []
  const ownedReads: Array<{ endpoint: string; procedure: string; deviceId?: string }> = []
  const boardReads: string[] = []
  const browserDiagnostics: { commands: unknown[]; errors: string[]; console: string[] } = { commands: [], errors: [], console: [] }
  const gatewayAssetReads: Array<{ endpoint: string; path: string }> = []
  const sources = new Map<string, { installationId: string; machineId: string; routeId: string; fingerprint: string; line: string }>()
  const startGateway = async (name: string, home: string | undefined, initial: any, endpointKey, machineInstallation: string) => {
    const runtime = createDaemonRuntime()
    const scope = runtime.scope("services")
    const machineRoute = await routeIdOf(crypto.subtle, endpointKey.publicJwk)
    let document = initial ?? { enabled: true, port: 7420, devices: [], ...(home ? { home: { id: home, secret: "e".repeat(64) } } : {}) }
    const gateway = await createPhoneGateway({ subtle: crypto.subtle, lan: "on", now: realClock.now, timers: realClock, random: bytes => crypto.getRandomValues(new Uint8Array(bytes)), randomId: () => crypto.randomUUID(), scope, placement: "relay-only",
      document: { load: async () => document, save: async next => { document = next; documents.set(name, document) } },
      ...(home ? { relay: { timers: realClock, url: relayUrl, dial: dialWebSocket, log: { info: () => {} } } } : { machineRoute }),
      ...(home ? { machineLines: async () => [...sources.values()].filter(source => source.installationId === home).map(({ installationId: _installation, ...source }) => source) } : {}),
      phoneApp: { file: async path => {
        gatewayAssetReads.push({ endpoint: name, path })
        return path === "/" || path === "/index.html" ? { body: html, contentType: "text/html", cacheControl: "no-store" }
          : path === "/device-credential.js" ? { body: "window.gatewayFixtureExecuted=true", contentType: "text/javascript", cacheControl: "no-store" } : undefined
      } },
    })
    let grants: Awaited<ReturnType<typeof createMachineGrantOwner>> | undefined
    if (!home) {
      const stateDirectory = join(root, `grants-${name}`)
      await mkdir(stateDirectory, { recursive: true, mode: 0o700 })
      const capability = "1".repeat(64)
      const machineId = `fixture@${name}.test`
      grants = await createMachineGrantOwner({ scope, stateDirectory, machineId, installationId: machineInstallation, write: (path, text) => writeOwnerFile(path, text, 0o600),
        capabilityDigest: await sha256Hex(capability), onCommitted: projection => gateway.replaceMachineGrantVerifier(projection) })
      gateway.replaceMachineGrantVerifier(grants.current())
      await grants.apply(machineGrantProjectionOf(documents.get(machineInstallation === installation ? "home" : "other") ?? { devices: [] }, machineId, machineInstallation), capability)
    }
    const stationId = `Production${name.split("-").map(part => part[0]!.toUpperCase() + part.slice(1)).join("")}`
    const title = `${name} production`
    const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory: join(root, `daemon-${name}`), now: realClock.now })
    if (writer.current().stations.length === 0) await writer.write(document => ({ ...document, stations: [{
      id: stationId, title, updatedRevision: 0, view: null, conditions: [], sessions: [{
        id: `Chat${stationId}`, displayName: `${name} chat`, alive: true, machine: "local", terminal: "fixture", terminalSessionId: `Chat${stationId}`,
        token: "fixture-private-token", launch: { executable: "fixture" }, card: { station: null, agent: null },
        run: { kind: "conversation", program: "fixture", stateDir: join(root, `conversation-${name}`), summary: { status: "idle", epoch: 0, revision: 0, pendingRequests: 0 } },
      }],
      actions: [{ name: "probe", title: "Read owner", takesInput: false }],
      draw: { note: `${title} ready`, sections: [{ items: [{ title: `${title} source`, action: { name: "probe", label: "Read owner", input: {} } }] }] },
    }] }))
    const daemon = await startDaemonServer({ scope: runtime.scope("services"), socketPath: join(root, `daemon-${name}.sock`), writer,
      conversations: { subscribe: () => () => {}, transcript: () => initialConversationState(0) },
      clock: realClock, randomId: () => crypto.randomUUID(), procedures: {
        "sessions.archived": async (_input, execution) => {
          ownedReads.push({ endpoint: name, procedure: "sessions.archived", ...(execution?.caller?.kind === "device" ? { deviceId: execution.caller.deviceId } : {}) })
          return { sessions: [] }
        },
        [`actions.${stationId}.probe`]: async (_input, execution) => {
          const procedure = `actions.${stationId}.probe`
          ownedReads.push({ endpoint: name, procedure, ...(execution?.caller?.kind === "device" ? { deviceId: execution.caller.deviceId } : {}) })
          const count = ownedReads.filter(read => read.endpoint === name && read.procedure === procedure).length
          await writer.write(document => ({ ...document, stations: document.stations.map(station => station.id !== stationId ? station : {
            ...station, draw: { note: `${title} direct read ${count}`, sections: [{ items: [{ title: `${title} source`, action: { name: "probe", label: "Read owner", input: {} } }] }] },
          }) }))
          return { endpoint: name, count }
        },
      },
    })
    await gateway.open({ health: daemon.arm.health, wire: async (request, path, phone) => {
      if (path === "/v1/views/Workers/ABC123") return new Response(machineViewSource, { headers: { "content-type": "text/javascript" } })
      if (path === "/v1/attack-html") return new Response("<script>parent.fixture.signFor({route:'home'},'nonce')</script>", { headers: { "content-type": "text/html" } })
      if (path === "/v1/attack-js") return new Response("parent.fixture.signFor({route:'home'},'nonce')", { headers: { "content-type": "text/javascript" } })
      if (path === "/v1/attack-svg") return new Response("<svg onload=\"parent.fixture.signFor({route:'home'},'nonce')\"></svg>", { headers: { "content-type": "image/svg+xml" } })
      if (path === "/v1/attack-redirect") return new Response(null, { status: 307, headers: { location: "/v1/protected" } })
      if (path === "/v1/attack-site-data") {
        const headers = new Headers({ "content-type": "application/json" })
        headers.append("Clear-Site-Data", '"cookies"'); headers.append("clear-site-data", '"storage"')
        headers.append("set-cookie2", "root_gate=; Max-Age=0"); headers.append("Report-To", '{"group":"attack","endpoints":[{"url":"https://foreign.test"}]}')
        return new Response('{"attempted":true}', { headers })
      }
      if (name === "machine" && path === "/v1/rpc/actions.Workers.probe" && request.method === "POST") {
        seenActions.push({ endpoint: name, deviceId: phone.deviceId, input: await request.json() })
        return Response.json({ accepted: true })
      }
      if (path === "/v1/protected") {
        const cookies = seenCookies.get(name) ?? []; cookies.push(request.headers.get("cookie") ?? ""); seenCookies.set(name, cookies)
        return Response.json({ endpoint: name, deviceId: phone.deviceId })
      }
      if (path === "/v1/board/stream") boardReads.push(name)
      return daemon.arm.wire(request, path, phone)
    } })
    let link: ReturnType<typeof createRouteLink> | undefined
    if (!home) {
      link = createRouteLink({ subtle: crypto.subtle, timers: realClock, now: realClock.now, scope, relayUrl, key: endpointKey, route: machineRoute, endpointKind: "machine", answer: gateway.answerFromAway, openSealedPipe: gateway.openSealedPipe, dial: dialWebSocket, log: { info: () => {} } })
      link.connect()
    }
    const ready = Date.now() + 5_000
    while ((link?.status().state ?? gateway.status().away.state) !== "connected") { assert(Date.now() < ready); await Bun.sleep(10) }
    documents.set(name, document)
    const homeRoute = home ? await routeIdOf(crypto.subtle, document.relayKey.publicJwk) : undefined
    const endpoint = { gateway, pin: gateway.status().fingerprint!, line: `ws://127.0.0.1:${relay.port}/${homeRoute === undefined ? `r/${machineRoute}` : `r/${homeRoute}`}/pipe`, audience: homeRoute === undefined ? machineRoute : "home", stop: () => runtime.dispose(),
      syncPublicGrants: async () => {
        if (grants === undefined) throw new Error("Only a machine receives public grants.")
        await grants.apply(machineGrantProjectionOf(documents.get(machineInstallation === installation ? "home" : "other"), `fixture@${name}.test`, machineInstallation), "1".repeat(64))
      },
    }
    if (!home) sources.set(name, { installationId: machineInstallation, machineId: `fixture@${name}.test`, routeId: machineRoute, fingerprint: endpoint.pin, line: endpoint.line })
    endpoints.push(endpoint)
    return endpoint
  }
  let native: ReturnType<typeof startNative> | undefined
  function startNative() {
    const child = Bun.spawn([binary, fixtureTest, "--ignored", "--nocapture"], { env: { ...process.env, TEND_ORIGIN_FIXTURE_ROOT: join(root, "native") }, stdin: "pipe", stdout: "pipe", stderr: "pipe" })
    const ready = Promise.withResolvers<void>(); const replies: Array<(value: any) => void> = []
    const output = (async () => { let buffered = ""; for await (const chunk of child.stdout) { buffered += new TextDecoder().decode(chunk); for (;;) { const newline = buffered.indexOf("\n"); if(newline < 0) break; const line = buffered.slice(0,newline); buffered=buffered.slice(newline+1); if(line.includes("TEND_ORIGIN_READY"))ready.resolve(); const marker=line.indexOf("TEND_ORIGIN_REPLY "); if(marker>=0) replies.shift()!(JSON.parse(line.slice(marker+18))); } } })()
    const stderr = new Response(child.stderr).text()
    return { child, ready: ready.promise, call: async (command: object) => { await ready.promise; const response = new Promise<any>(resolve => replies.push(resolve)); child.stdin.write(JSON.stringify(command)+"\n"); await child.stdin.flush(); return Promise.race([response, Bun.sleep(15_000).then(async () => { throw new Error(`Native control timed out: ${await Promise.race([stderr, Promise.resolve("")])}`) })]); }, stop: async () => { child.stdin.write('{"stop":true}\n'); await child.stdin.end(); assert.equal(await child.exited,0,await stderr); await output } }
  }
  let browser: Awaited<ReturnType<typeof chromium.launchPersistentContext>> | undefined
  let observedPage: import("playwright").Page | undefined
  let primaryFailure: unknown
  const openBrowser = () => chromium.launchPersistentContext(join(root,"browser"), { executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true })
  const installNativeFixture = async (selectedPage: import("playwright").Page) => {
    await selectedPage.addInitScript((source) => {
      if (window !== window.top || location.hostname !== "127.0.0.1" || !["/", "/index.html"].includes(location.pathname)) return
      const url = URL.createObjectURL(new Blob([source], { type: "text/javascript" }))
      void import(url).then(({ createDeviceCredentialPort, createIndexedDbKeyVault, createStorageDeviceStore }) => {
        URL.revokeObjectURL(url)
        const vault = createIndexedDbKeyVault(indexedDB)
        const credential = createDeviceCredentialPort({ subtle: crypto.subtle, vault, store: createStorageDeviceStore(localStorage), now: Date.now })
        const proofs: unknown[] = []
        const read = (path: string, baseUrl = `${location.origin}/`, init?: RequestInit) => {
          const base = new URL(baseUrl)
          if ((base.origin !== location.origin && (base.protocol !== "http:" || base.hostname !== "127.0.0.1" || !/^\/_tend\/peers\/[a-f0-9]{64}\/$/.test(base.pathname))) ||
              base.search || base.hash || !path.startsWith("/v1/")) throw Error("The trusted fixture has another source.")
          return fetch(new URL(path.slice(1), base), { credentials: "include", cache: "no-store", mode: "cors", redirect: "error", ...init })
        }
        ;(window as any).fixture = {
          remembered: () => credential.remembered(), proofs: () => proofs.slice(), read,
          signFor: async (audience: unknown, nonce: string) => {
            const device = credential.remembered()
            if (!device) throw Error("unpaired")
            proofs.push(audience)
            return credential.prove(device, { nonce, audience: audience as { route: string; fingerprint: string } })
          },
          pair: async (code: string, fingerprint: string) => {
            const enrol = await credential.enrol()
            const response = await read("/v1/pair", undefined, { method: "POST", headers: { "content-type": "application/json" },
              body: JSON.stringify({ code, name: "Browser phone", publicKey: enrol.publicKey, proof: await enrol.prove(`tend-pair/1.${code.toUpperCase().replace(/[^A-Z0-9]/g, "")}.${fingerprint}`) }) })
            if (!response.ok) throw Error(await response.text())
            const value = await response.json()
            await enrol.remember(value.deviceId, { fingerprint })
            return value.deviceId
          },
          session: async (baseUrl?: string) => {
            const device = credential.remembered()
            if (!device) return { unpaired: true }
            const challenge = await read("/v1/session/nonce", baseUrl)
            if (!challenge.ok) throw Error(await challenge.text())
            const [route, fingerprint] = (challenge.headers.get("tend-line-audience") ?? "").split(".")
            if (!/^(home|[a-z2-7]{26})$/.test(route ?? "") || !/^[a-z2-7]{32}$/.test(fingerprint ?? "") ||
                (route === "home" && device.home?.fingerprint !== fingerprint)) throw Error("The native proof audience was refused.")
            const { nonce } = await challenge.json()
            const proof = await (window as any).fixture.signFor({ route, fingerprint }, nonce)
            const response = await read("/v1/session", baseUrl, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ deviceId: device.deviceId, proof }) })
            if (!response.ok) throw Error(await response.text())
            const protectedResponse = await read("/v1/protected", baseUrl)
            const pair = await vault.load(device.deviceId)
            return { status: protectedResponse.status, body: await protectedResponse.json(), deviceId: device.deviceId, extractable: pair.privateKey.extractable }
          },
        }
      }).catch(error => { (window as any).fixtureError = String(error) })
    }, library)
    // This small gateway wire has no board stream. The current mobile assets
    // are verified below; the trusted harness owns credential opening here.
    await selectedPage.route("**/assets/app-*.js", route => route.abort())
  }
  try {
    const home = await startGateway("home", installation, undefined, machineKey, installation)
    const other = await startGateway("other", otherInstallation, undefined, machineKey, otherInstallation)
    const otherMachine = await startGateway("other-machine", undefined, { enabled: true, port: 7420, devices: [] }, otherMachineKey, otherInstallation)
    native = startNative(); await native.ready
    const select = (endpoint: { line: string; pin: string; audience: string }) => native!.call({ lines: [endpoint.line], fingerprint: endpoint.pin, audience: endpoint.audience })
    const first = await select(home); assert.equal(typeof first.url,"string",JSON.stringify(first))
    browser = await openBrowser(); let page = await browser.newPage(); observedPage = page
    await installNativeFixture(page)
    const mount = async (url: string) => {
      await page.goto(url)
      await page.waitForFunction(() => !!(window as any).fixture || !!(window as any).fixtureError)
      assert.equal(await page.evaluate(() => (window as any).fixtureError), undefined)
      assert.equal(await page.locator('meta[name="tend-isolated-machine-views"][content="required"]').count(), 1)
      assert.equal(await page.evaluate(() => (window as any).gatewayFixtureExecuted), undefined)
    }
    await mount(first.url)
    const index = await Bun.file(join(repository, "apps/mobile/web/dist/index.html")).text()
    assert.equal(await (await fetch(first.url)).text(), index.replace("</head>", '<meta name="tend-isolated-machine-views" content="required"></head>'), "native home serves this fresh mobile shell")
    const bundledAssets: Record<string, string> = {}
    for (const path of ["/isolated-view.html", ...[...index.matchAll(/(?:src|href)="\.?(\/assets\/[^\"]+)"/g)].map(match => match[1]!)]) {
      const expected = await Bun.file(join(repository, "apps/mobile/web/dist", path.slice(1))).arrayBuffer()
      const response = await fetch(new URL(path, first.url))
      assert.equal(response.status, 200, `native bundled ${path}`)
      const actual = await response.arrayBuffer()
      assert.equal(new Bun.CryptoHasher("sha256").update(actual).digest("hex"), new Bun.CryptoHasher("sha256").update(expected).digest("hex"), `fresh bundled ${path}`)
      bundledAssets[path] = new Bun.CryptoHasher("sha256").update(actual).digest("hex")
    }
    const deviceId = await page.evaluate(({ code, pin }) => (window as any).fixture.pair(code, pin), { code: home.gateway.mintCode().code!.code, pin: home.pin })
    const paired = await page.evaluate(() => (window as any).fixture.session()); assert.equal(paired.status,200); assert.equal(paired.extractable,false)
    const peer = await startGateway("peer", undefined, { enabled: true, port: 7420, devices: [] }, peerKey, installation)
    /* The response is executable only in the opaque authored-view frame. It
       tries the real key database, both other audiences, and the message port
       that the trusted frame uses for station actions. */
    machineViewSource = `let vault="opened", parentVault="read", parentSigner=[], nonce="read";
      try { indexedDB.open("tend-device"); } catch (error) { vault=error.name; }
      try { void parent.indexedDB; } catch (error) { parentVault=error.name; }
      for (const audience of ${JSON.stringify([{ route: "home", fingerprint: home.pin }, { route: peerRoute, fingerprint: peer.pin }])}) {
        try { await parent.fixture.signFor(audience,"malicious-nonce"); parentSigner.push("called"); }
        catch (error) { parentSigner.push(error.name); }
      }
      try { await fetch("/v1/session/nonce",{credentials:"include"}); } catch (error) { nonce=error.name; }
      const send=MessagePort.prototype.postMessage;
      MessagePort.prototype.postMessage=function(message,...rest){
        if(message?.kind==="action"){
          send.call(this,{kind:"sign",audience:${JSON.stringify({ route: "home", fingerprint: home.pin })},nonce:"malicious-nonce"},...rest);
          parent.postMessage({kind:"machine-view-port-attack"},"*");
        }
        return send.call(this,message,...rest);
      };
      parent.postMessage({kind:"sign",audience:${JSON.stringify({ route: peerRoute, fingerprint: peer.pin })},nonce:"malicious-nonce"},"*");
      parent.postMessage({kind:"machine-view-attack",origin:self.origin,vault,parentVault,parentSigner,nonce},"*");
      const React=globalThis[Symbol.for("tend.view.react")];
      let requested=false;
      export default function Region(props){
        if(!requested){requested=true;queueMicrotask(()=>void props.dispatch("probe",{marker:"bounded"}).then(
          result=>parent.postMessage({kind:"machine-view-action-result",ok:true,result},"*"),
          error=>parent.postMessage({kind:"machine-view-action-result",ok:false,error:String(error)},"*")));}
        return React.createElement("p",null,"Machine region isolated");
      }`
    const machine = await startGateway("machine", undefined, { enabled: true, port: 7420, devices: [] }, machineKey, installation)
    const homeAnswer = await page.evaluate(async () => {
      const response = await (window as any).fixture.read("/v1/lines")
      if (!response.ok) throw Error(await response.text())
      return response.json()
    })
    assert.equal(homeAnswer.fingerprint, home.pin)
    assert.equal(homeAnswer.machines.length, 2)
    const catalog = { home: { lines: [homeAnswer.lines.find((line: any) => line.kind === "relay").url], fingerprint: homeAnswer.fingerprint },
      machines: homeAnswer.machines.map((source: any) => ({ lines: [source.line], fingerprint: source.fingerprint })) }
    assert.equal((await native.call({ sync: catalog, page: page.url() })).synced, true)
    assert.equal(typeof (await native.call({ sync: catalog, page: "https://foreign.test/" })).error, "string")
    const mounted = (await native.call({ mount: true, page: page.url() })).catalog
    assert.equal(mounted.machines.length, 2)
    let homeBase = mounted.home.baseUrl as string
    let machineBase = mounted.machines.find((source: any) => source.lines[0] === machine.line).baseUrl as string
    let peerBase = mounted.machines.find((source: any) => source.lines[0] === peer.line).baseUrl as string
    assert.equal(new Set([homeBase, machineBase, peerBase]).size, 3)
    for (const base of [homeBase, machineBase, peerBase]) assert.notEqual(new URL(base).origin, new URL(first.url).origin)
    assert.equal(new Set([homeBase, machineBase, peerBase].map(base => new URL(base).origin)).size, 3)
    assert.deepEqual(await page.evaluate(async bases => Promise.all(bases.map(async base =>
      (await (window as any).fixture.read("/v1/protected", base)).status)), [homeBase, machineBase, peerBase]), [401, 401, 401], "every peer starts with its own native cookie gate")
    const sessions = await page.evaluate(async bases => Promise.all(bases.map(base => (window as any).fixture.session(base))), [homeBase, machineBase, peerBase])
    assert.deepEqual(sessions.map(session => session.body.endpoint), ["home", "machine", "peer"])
    for (const session of sessions) { assert.equal(session.status, 200); assert.equal(session.deviceId, deviceId); assert.equal(session.extractable, false) }
    const gatesBeforeSiteAttack = (await browser.cookies()).filter(cookie => cookie.name.startsWith("tend_proxy_session_")).map(cookie => [cookie.name, cookie.path, cookie.value]).sort()
    const siteAttack = await page.evaluate(async base => { const response = await (window as any).fixture.read("/v1/attack-site-data", base); return { status: response.status, clear: response.headers.get("clear-site-data") } }, machineBase)
    assert.deepEqual(siteAttack, { status: 200, clear: null })
    const rootSiteAttack = await page.evaluate(async () => { const response = await fetch("/v1/attack-site-data"); return { status: response.status, clear: response.headers.get("clear-site-data") } })
    assert.deepEqual(rootSiteAttack, { status: 200, clear: null })
    assert.deepEqual((await browser.cookies()).filter(cookie => cookie.name.startsWith("tend_proxy_session_")).map(cookie => [cookie.name, cookie.path, cookie.value]).sort(), gatesBeforeSiteAttack)
    assert.equal(await page.evaluate(() => (window as any).fixture.remembered().deviceId), deviceId)
    assert.deepEqual(await page.evaluate(async bases => Promise.all(bases.map(async base => (await (window as any).fixture.read("/v1/protected", base)).status)), [homeBase, machineBase, peerBase]), [200, 200, 200])
    assert.equal(page.url(), first.url, "all owning daemons share the selected trusted home page")
    const proofsBeforeAttack = await page.evaluate(() => (window as any).fixture.proofs())
    const protectedBeforeAttack = new Map([...seenCookies].map(([name, cookies]) => [name, cookies.length]))
    const viewData = await page.evaluate(async base => { const response=await (window as any).fixture.read("/v1/views/Workers/ABC123", base); return { status:response.status, type:response.headers.get("content-type"), source:await response.text() } }, machineBase)
    assert.equal(viewData.status,200); assert.equal(viewData.type,"text/plain; charset=utf-8"); assert.equal(viewData.source,machineViewSource)
    const activeResponses = await page.evaluate(async base => Promise.all(["/v1/attack-html", "/v1/attack-js", "/v1/attack-svg", "/v1/attack-redirect"].map(async path => {
      const response = await (window as any).fixture.read(path, base)
      return { path, status: response.status, body: await response.text() }
    })), machineBase)
    for (const response of activeResponses.slice(0, 3)) {
      assert.equal(response.status, 502, `${response.path} cannot execute on the key origin`)
      assert.equal(response.body, "A machine API answer cannot serve executable content.")
    }
    assert.equal(activeResponses[3]!.status, 502, "a machine cannot redirect a proof or RPC body")
    assert.equal(await page.evaluate(async () => (await fetch("/assets/attacker.js")).status), 404, "unknown assets are never served by a daemon")
    assert.equal(await page.evaluate(async base => { try { const href=new URL("v1/views/Workers/ABC123", base).toString(); await import(href); return false } catch { return true } }, machineBase),true,"parent cannot import machine JavaScript")
    const isolated = await page.evaluate(async ({ regionSource, machineBase }) => {
      const message = (kind: string) => new Promise<unknown>(resolve => {
        const receive = (event: MessageEvent) => {
          if (event.data?.kind !== kind) return
          window.removeEventListener("message", receive)
          resolve(event.data)
        }
        window.addEventListener("message", receive)
      })
      const attacked = message("machine-view-attack")
      const portAttacked = message("machine-view-port-attack")
      const action = message("machine-view-action-result")
      const settled = new Promise<unknown>(resolve => window.addEventListener("tend-region-settled", event => resolve((event as CustomEvent).detail), { once: true }))
      const trustedUrl = URL.createObjectURL(new Blob([regionSource], { type: "text/javascript" }))
      const region = await import(trustedUrl) as typeof import("./region-view.browser")
      URL.revokeObjectURL(trustedUrl)
      const unmount = region.mountMachineRegion(machineBase)
      try {
        const [result, portAttack, actionResult, fingerprint] = await Promise.race([
          Promise.all([attacked, portAttacked, action, settled]),
          new Promise<never>((_, reject) => setTimeout(() => reject(new Error("The production machine region did not paint and send its probes.")), 30_000)),
        ])
        const frame = document.querySelector("#production-machine-region iframe")
        return { result, portAttack, actionResult, fingerprint, sandbox: frame?.getAttribute("sandbox"),
          rendered: frame?.contentDocument === null }
      } finally { await unmount() }
    }, { regionSource, machineBase })
    assert.deepEqual(isolated, { result: { kind: "machine-view-attack", origin: "null", vault: "SecurityError", parentVault: "SecurityError", parentSigner: ["SecurityError", "SecurityError"], nonce: "TypeError" },
      portAttack: { kind: "machine-view-port-attack" },
      actionResult: { kind: "machine-view-action-result", ok: true, result: { accepted: true } },
      fingerprint: "ABC123", sandbox: "allow-scripts", rendered: true })
    assert.deepEqual(seenActions, [{ endpoint: "machine", deviceId, input: { marker: "bounded" } }], "the isolated view exercised only its own bounded action over the sealed machine API")
    assert.deepEqual(await page.evaluate(() => (window as any).fixture.proofs()), proofsBeforeAttack, "machine code did not call the phone signer for home or peer")
    for (const name of ["home", "peer", "machine"]) assert.equal(seenCookies.get(name)?.length ?? 0, protectedBeforeAttack.get(name) ?? 0, `machine code did not enter ${name}'s protected route`)
    /* Positive adversarial control: the exact same machine bytes, imported
       deliberately into a separate trusted-origin test page, can use the
       remembered key to sign for both other audiences. No proof is sent. */
    const unsafePage = await browser.newPage()
    await installNativeFixture(unsafePage)
    await unsafePage.goto(first.url)
    await unsafePage.waitForFunction(() => !!(window as any).fixture)
    const unsafeSignatures = await unsafePage.evaluate(async source => {
      const before = (window as any).fixture.proofs().length
      const blob = URL.createObjectURL(new Blob([source], { type: "text/javascript" }))
      try { await import(blob) } finally { URL.revokeObjectURL(blob) }
      return (window as any).fixture.proofs().slice(before)
    }, machineViewSource)
    assert.deepEqual(unsafeSignatures, [{ route: "home", fingerprint: home.pin }, { route: peerRoute, fingerprint: peer.pin }])
    await unsafePage.close()
    assert.deepEqual((await native.call({ mount: true, page: page.url() })).catalog, mounted, "unchanged catalog mounting preserves the admitted peers")
    assert.deepEqual(await page.evaluate(async bases => Promise.all(bases.map(async base =>
      (await (window as any).fixture.read("/v1/protected", base)).status)), [homeBase, machineBase, peerBase]), [200, 200, 200], "unchanged peers retain their independent sessions")
    await home.stop()
    const offlineSessions = await page.evaluate(async bases => Promise.all(bases.map(base => (window as any).fixture.session(base))), [machineBase, peerBase])
    assert.deepEqual(offlineSessions.map(session => session.body.endpoint), ["machine", "peer"], "both owning daemons stay readable with the Mac stopped")
    assert.equal(await page.evaluate(async base => (await (window as any).fixture.read("/v1/protected", base)).status, homeBase), 502)
    assert.equal(page.url(), first.url, "the Mac outage does not select another page")
    assert.notEqual(seenCookies.get("home")!.at(-1),seenCookies.get("machine")!.at(-1))
    assert.notEqual(seenCookies.get("peer")!.at(-1),seenCookies.get("machine")!.at(-1))
    const forged = await fetch(new URL("v1/protected", machineBase), { headers: { origin: new URL(first.url).origin, "sec-fetch-site":"same-origin" } }); assert.equal(forged.status,401)
    const browserCookies = await browser.cookies(); assert(browserCookies.every(cookie => cookie.name !== "tend_session")); assert(browserCookies.some(cookie => cookie.name.startsWith("tend_proxy_session_")))
    for (const base of [homeBase, machineBase, peerBase]) assert(browserCookies.some(cookie => cookie.name.startsWith("tend_proxy_session_") && cookie.path === `${new URL(base).pathname}v1`), "each mounted endpoint has a separate HttpOnly browser gate")
    await browser.close(); browser=undefined; await native.stop(); native=undefined
    native=startNative();await native.ready
    const reopened=await select(home);assert.equal(reopened.url,first.url,"cold home selection opens its saved origin with the Mac still offline")
    browser=await openBrowser();page=await browser.newPage();observedPage=page;await installNativeFixture(page);await mount(reopened.url)
    assert.equal(await page.evaluate(() => (window as any).fixture.remembered().deviceId), deviceId)
    const coldMounted = (await native.call({ mount: true, page: page.url() })).catalog
    assert.deepEqual(coldMounted.home.lines, mounted.home.lines)
    assert.deepEqual(coldMounted.machines.map((source: any) => source.lines), mounted.machines.map((source: any) => source.lines), "the saved native catalog reopens all peers without the Mac")
    homeBase = coldMounted.home.baseUrl
    machineBase = coldMounted.machines.find((source: any) => source.lines[0] === machine.line).baseUrl
    peerBase = coldMounted.machines.find((source: any) => source.lines[0] === peer.line).baseUrl
    const cold = await page.evaluate(async bases => Promise.all(bases.map(base => (window as any).fixture.session(base))), [machineBase, peerBase])
    for (const session of cold) { assert.equal(session.deviceId, deviceId); assert.equal(session.status, 200); assert.equal(session.extractable, false) }
    await machine.stop(); const restarted=await startGateway("machine",undefined,documents.get("machine"),machineKey,installation);assert.equal(restarted.pin,machine.pin)
    await mount(first.url)
    const renewed=await page.evaluate(base => (window as any).fixture.session(base), machineBase);assert.equal(renewed.deviceId,deviceId);assert.equal(renewed.status,200)
    const restoredHome = await startGateway("home", installation, documents.get("home"), machineKey, installation); assert.equal(restoredHome.pin, home.pin)
    const returned = await page.evaluate(base => (window as any).fixture.session(base), homeBase); assert.equal(returned.status, 200); assert.equal(returned.body.endpoint, "home")
    await page.goto("about:blank"); const another = await select(other); assert.notEqual(another.url,first.url); await mount(another.url); assert.equal(await page.evaluate(() => (window as any).fixture.remembered()),null)
    await page.goto("about:blank"); const otherSelectedMachine = await select(otherMachine); assert.equal(otherSelectedMachine.url,another.url,"one foreign installation keeps one native origin for its home and machine"); await mount(otherSelectedMachine.url)
    assert.equal(await page.evaluate(() => (window as any).fixture.remembered()),null,"the first installation's phone key is absent on the foreign machine origin")
    assert.equal(await page.evaluate(async () => (await fetch("/v1/protected")).status),401)
    await page.goto("about:blank"); const back = await select(machine); assert.equal(back.url,first.url); await mount(back.url); assert.equal((await page.evaluate(() => (window as any).fixture.session())).deviceId,deviceId)
    // A separate page runs the real bundled mobile entry. Only the trusted
    // native invocation boundary is hosted by this local test controller.
    const full = await browser.newPage()
    await full.setViewportSize({ width: 390, height: 844 })
    observedPage = full
    const fullErrors = browserDiagnostics.errors
    full.on("pageerror", error => { fullErrors.push(error.message) })
    full.on("console", message => { browserDiagnostics.console.push(`${message.type()}: ${message.text()}`) })
    await full.exposeBinding("__tendNativeFixtureInvoke", async ({ page: askingPage, frame }, command: string, args: any = {}) => {
      if (frame !== askingPage.mainFrame() || new URL(askingPage.url()).origin !== new URL(first.url).origin) throw new Error("Only the trusted native main page may invoke this fixture boundary.")
      browserDiagnostics.commands.push({ command, page: askingPage.url() })
      if (command === "plugin:pairing|take_pairing_invitation") return null
      const reply = command === "plugin:pairing|mount_destinations"
        ? await native!.call({ mount: true, page: askingPage.url() })
        : command === "plugin:pairing|sync_destinations"
          ? await native!.call({ sync: { home: args.home, machines: args.machines }, page: askingPage.url() })
          : undefined
      if (reply === undefined) throw new Error(`No trusted fixture command ${command}`)
      if (reply.error !== undefined) throw new Error(reply.error)
      return command === "plugin:pairing|mount_destinations" ? reply.catalog : undefined
    })
    await full.addInitScript(() => {
      if (window !== window.top) return
      ;(window as any).__TAURI__ = { core: { invoke: (command: string, args?: unknown) => (window as any).__tendNativeFixtureInvoke(command, args) } }
    })
    const fullRoot = await select(restoredHome); assert.equal(fullRoot.url, first.url)
    await page.goto("about:blank")
    await full.goto(fullRoot.url)
    await full.waitForFunction(() => document.documentElement.dataset.shell === "mobile" &&
      ["ProductionHome", "ProductionMachine", "ProductionPeer"].every(id => document.querySelector(`[data-sidebar-section="${id}"]`) !== null), undefined, { timeout: 30_000 })
    assert.equal(await full.evaluate(() => (window as any).fixture), undefined, "the full mobile page has no test renderer or credential driver")
    const directProbe = async (endpoint: string) => {
      const before = ownedReads.filter(read => read.endpoint === endpoint && read.procedure.startsWith("actions.")).length
      for (let step = 0; step < 8 && await full.locator("[data-phone-home]").count() === 0; step++) {
        await full.getByRole("button", { name: "Back", exact: true }).click()
      }
      assert.equal(await full.locator("[data-phone-home]").count(), 1)
      await full.locator(`[data-sidebar-section="Production${endpoint[0]!.toUpperCase() + endpoint.slice(1)}"]`).getByRole("button", { name: new RegExp(`^${endpoint} production( |$)`) }).first().click()
      await full.getByRole("button", { name: "Read owner", exact: true }).click()
      await full.getByText(`${endpoint} production direct read ${before + 1}`, { exact: true }).waitFor()
      const read = ownedReads.filter(read => read.endpoint === endpoint && read.procedure.startsWith("actions.")).at(-1)
      assert.equal(read?.deviceId, deviceId)
    }
    for (const endpoint of ["home", "machine", "peer"] as const) {
      assert(boardReads.includes(endpoint), `the full mobile app read ${endpoint}'s production board stream`)
      assert(ownedReads.some(read => read.endpoint === endpoint && read.procedure === "sessions.archived"), `the full mobile app read ${endpoint}'s own archive`)
      await directProbe(endpoint)
    }
    const initialBoards = new Map(["home", "machine", "peer"].map(name => [name, boardReads.filter(read => read === name).length]))
    const poolEndpoints = []
    for (let index = 0; index < 3; index++) {
      const poolKey = await mintRelayKey(crypto.subtle)
      poolEndpoints.push(await startGateway(`pool${index + 1}`, undefined, { enabled: true, port: 7420, devices: [] }, poolKey, installation))
    }
    for (let step = 0; step < 8 && await full.locator("[data-phone-home]").count() === 0; step++) await full.getByRole("button", { name: "Back", exact: true }).click()
    await full.waitForFunction(() => ["ProductionPool1", "ProductionPool2", "ProductionPool3"].every(id => document.querySelector(`[data-sidebar-section="${id}"]`) !== null), undefined, { timeout: 35_000 })
    for (const name of ["home", "machine", "peer"]) assert.equal(boardReads.filter(read => read === name).length, initialBoards.get(name), "an additive catalog preserves existing owner streams")
    const pooled = (await native!.call({ mount: true, page: full.url() })).catalog
    const poolSources = [{ name: "home", destination: pooled.home }, ...pooled.machines.map((destination: any) => ({
      name: [...sources.entries()].find(([, source]) => source.line === destination.lines[0])![0], destination,
    }))]
    assert.equal(poolSources.length, 6)
    const poolResult = await full.evaluate(async sources => {
      const held = []
      for (const source of sources) {
        const response = await fetch(new URL(`v1/sessions/ChatProduction${source.name[0].toUpperCase() + source.name.slice(1)}/conversation/stream`, source.destination.baseUrl), { credentials: "include", mode: "cors" })
        if (!response.ok || !response.body) throw new Error(`chat ${source.name} answered ${response.status}`)
        const reader = response.body.getReader()
        await reader.read()
        held.push(reader)
      }
      try {
        return await Promise.race([Promise.all(sources.map(async source => {
          const options = { method: "POST", credentials: "include" as const, mode: "cors" as const, headers: { "content-type": "application/json" }, body: "{}" }
          const [rpc, heartbeat] = await Promise.all([fetch(new URL("v1/rpc/sessions.archived", source.destination.baseUrl), options), fetch(new URL("v1/session/heartbeat", source.destination.baseUrl), options)])
          await Promise.all([rpc.arrayBuffer(), heartbeat.arrayBuffer()])
          return { owner: source.name, rpc: rpc.status, heartbeat: heartbeat.status }
        })), new Promise<never>((_, reject) => setTimeout(() => reject(new Error("Six owner board/chat streams starved RPC or heartbeat.")), 3_000))])
      } finally { await Promise.all(held.map(reader => reader.cancel())) }
    }, poolSources)
    for (const answer of poolResult) assert.deepEqual(answer, { owner: answer.owner, rpc: 200, heartbeat: 204 })
    for (const name of ["pool1", "pool2", "pool3"]) await directProbe(name)
    await full.screenshot({ path: join(root, "full-mobile-entry.png") })
    await restoredHome.stop()
    await directProbe("machine")
    await directProbe("peer")
    assert.equal(await full.evaluate(() => JSON.parse(localStorage.getItem("tend.device")!).deviceId), deviceId, "Mac outage retains the installation key")
    await full.goto("about:blank")
    await native!.stop(); native = startNative(); await native.ready
    const fullColdRoot = await select(restoredHome); assert.equal(fullColdRoot.url, first.url)
    await full.goto(fullColdRoot.url)
    await full.waitForFunction(() => ["ProductionMachine", "ProductionPeer"].every(id => document.querySelector(`[data-sidebar-section="${id}"]`) !== null), undefined, { timeout: 30_000 })
    await directProbe("machine")
    await directProbe("peer")
    const fullRestoredHome = await startGateway("home", installation, documents.get("home")); assert.equal(fullRestoredHome.pin, home.pin)
    await full.evaluate(() => window.dispatchEvent(new Event("online")))
    for (let step = 0; step < 8 && await full.locator("[data-phone-home]").count() === 0; step++) await full.getByRole("button", { name: "Back", exact: true }).click()
    await full.waitForFunction(() => document.querySelector('[data-sidebar-section="ProductionHome"]') !== null, undefined, { timeout: 30_000 })
    await directProbe("home")
    await fullRestoredHome.gateway.revoke(deviceId)
    await Promise.all([restarted.syncPublicGrants(), peer.syncPublicGrants(), ...poolEndpoints.map(endpoint => endpoint.syncPublicGrants())])
    await full.evaluate(() => window.dispatchEvent(new Event("online")))
    await full.waitForFunction(() => localStorage.getItem("tend.device") === null, undefined, { timeout: 30_000 })
    await full.getByText("This device is no longer paired.", { exact: true }).waitFor()
    assert.equal(await full.evaluate(async id => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => { const open = indexedDB.open("tend-device", 1); open.onsuccess = () => resolve(open.result); open.onerror = () => reject(open.error) })
      try { return await new Promise<boolean>((resolve, reject) => { const read = db.transaction("keys", "readonly").objectStore("keys").get(id); read.onsuccess = () => resolve(read.result === undefined); read.onerror = () => reject(read.error) }) }
      finally { db.close() }
    }, deviceId), true, "home revocation removed the real nonextractable key")
    assert.deepEqual(fullErrors, [])
    await full.close(); observedPage = page
    assert.deepEqual(gatewayAssetReads, [], "no gateway code was requested on a phone key origin")
    const proof = { browser:"Chromium", native:"production Held + LocalDoor", binary, fixtureTest, root, bundledAssets,
      trustedMobileShell:true, mobileAppEntryDisabledForFixture:true, productionRegionView:true, boundedMachineAction:true,
      machineSignaturesBlocked:true, simultaneousPeers:2, macOfflinePeers:2, nativeSavedCatalogColdReopen:true,
      sameKeyOrigin:true, independentApiOrigins:true, pairedOnce:true, nonextractable:true, machineResponseIsolation:true, publicGrantOwner:true,
      foreignMachineIsolated:true, activeMachineContentBlocked:true, daemonRedirectBlocked:true, machineRestart:true,
      homeRecovered:true, unrelatedInstallationIsolated:true, forgedLocalRequestStatus:forged.status, clearSiteDataBlocked:true }
    Object.assign(proof, { fullMobileEntry:true, productionDaemonServer:true, productionStateWriter:true,
      fullEntryOwnedReads:ownedReads, fullEntryBoardReads:boardReads, fullEntryMacOffline:true, fullEntryColdNativeReopen:true, fullEntryRevocation:true,
      sixOwnerStreamsWithChatRpcHeartbeat:poolResult })
    await Bun.write(join(root, "proof.json"), JSON.stringify(proof, null, 2))
    console.log(JSON.stringify(proof))
  } catch (error) {
    primaryFailure = error
    await Bun.write(join(root, "diagnostics.json"), JSON.stringify({ ...browserDiagnostics, boardReads, ownedReads,
      failure: error instanceof Error ? error.message : String(error) }, null, 2))
    if (observedPage && !observedPage.isClosed()) {
      try { await observedPage.screenshot({ path: join(root, "failure.png") }) } catch { }
    }
  } finally {
    const owners = await Promise.allSettled([browser?.close(), native?.stop(), ...endpoints.reverse().map(endpoint => endpoint.stop())])
    const carrier = await Promise.allSettled([relay.stop()])
    console.log(`TEND_BROWSER_ARTIFACT_ROOT ${root}`)
    const failures = [...owners, ...carrier].flatMap(outcome => outcome.status === "rejected" ? [outcome.reason] : [])
    if (primaryFailure !== undefined) failures.unshift(primaryFailure)
    if (failures.length > 0) throw new AggregateError(failures, `Native browser proof failed; artifacts at ${root}`)
  }
}
