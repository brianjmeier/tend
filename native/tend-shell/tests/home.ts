/**
 * A home for the shell's interop test: the daemon's real sealed door
 * (tend/src/sealed-door.ts) on a WebSocket at /pipe, answering a few routes
 * the way the arm would. Prints one line — `<port> <fingerprint>` — and
 * stays up until stdin closes.
 */
import { REQUEST_FRAME_BOUND } from "../../../packages/protocol/src/request-limits"
import { mintSealKey, sealFingerprint } from "../../../apps/daemon/src/phone/seal"
import { openSealedDoor } from "../../../apps/daemon/src/phone/sealed-door"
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
  if (url.pathname === "/v1/rpc/machines.upload") {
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
    if (new URL(request.url).pathname === "/pipe" || /^\/(?:h\/[a-z2-7]{26}|i\/[a-z2-7]{26}\/m\/[a-z2-7]{26})\/pipe$/.test(new URL(request.url).pathname)) {
      return bunServer.upgrade(request, { data: {} }) ? undefined : new Response("upgrade", { status: 426 })
    }
    return new Response("the pipe is at /pipe", { status: 404 })
  },
  websocket: {
    maxPayloadLength: REQUEST_FRAME_BOUND + 16 + 4,
    open(ws) {
      if (!scope.accepting) return ws.close(1001, "the home is stopping")
      ws.data.door = openSealedDoor({
        scope,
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
      if (typeof message === "string") ws.close(4400, "a pipe carries bytes")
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
  const { mkdtemp, rm } = await import("node:fs/promises")
  const { join, resolve } = await import("node:path")
  const { chromium } = await import("playwright")
  const { createPhoneGateway } = await import("../../../apps/daemon/src/phone/phone-gateway")
  const { createMachineLink } = await import("../../../apps/daemon/src/phone/relay-link")
  const { startRelay } = await import("../../../apps/relay/relay")
  const { createMemoryHomeFenceStore } = await import("../../../apps/relay/home-fence")
  const { createMemoryMachineFenceRegistry } = await import("../../../apps/relay/machine-fence")
  const { sha256Hex } = await import("../../../packages/protocol/src/frames")
  const root = await mkdtemp("/tmp/tend-browser-origin-")
  const repository = resolve(import.meta.dir, "../../..")
  const binary = process.env.TEND_NATIVE_INTEROP_BINARY ?? (() => {
    const binaries = [...new Bun.Glob("interop-*").scanSync(join(repository, ".cache/cargo/debug/deps"))].filter(name => /^interop-[a-f0-9]+$/.test(name))
    assert.equal(binaries.length, 1, "build the current native interop test first")
    return join(repository, ".cache/cargo/debug/deps", binaries[0]!)
  })()
  const build = await Bun.build({ entrypoints: [join(repository, "packages/renderer/src/shell/device-credential.ts")], target: "browser" })
  assert.equal(build.success, true)
  const library = await build.outputs[0]!.text()
  const regionBuild = await Bun.build({ entrypoints: [join(repository, "native/tend-shell/tests/region-view.browser.tsx")], target: "browser" })
  assert.equal(regionBuild.success, true)
  const regionSource = await regionBuild.outputs[0]!.text()
  let machineViewSource = ""
  const html = `<!doctype html><title>Tend credential continuity fixture</title><script type="module">
import { createDeviceCredentialPort, createIndexedDbKeyVault, createStorageDeviceStore } from '/device-credential.js';
const vault=createIndexedDbKeyVault(indexedDB);
const credential=createDeviceCredentialPort({subtle:crypto.subtle,vault,store:createStorageDeviceStore(localStorage)});
const proofs=[];
window.fixture={
 remembered:()=>credential.remembered(),
 proofs:()=>proofs.slice(),
 signFor:async(audience,nonce)=>{const device=credential.remembered();if(!device)throw Error('unpaired');proofs.push(audience);return credential.prove(device,{nonce,audience});},
 pair:async(code)=>{const enrol=await credential.enrol();const response=await fetch('/v1/pair',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({code,name:'Browser phone',publicKey:enrol.publicKey})});if(!response.ok)throw Error(await response.text());const value=await response.json();await enrol.remember(value.deviceId,value.token);return value.deviceId;},
 session:async()=>{const device=credential.remembered();if(!device)return {unpaired:true};const challenge=await fetch('/v1/session/nonce');const [route,fingerprint]=(challenge.headers.get('tend-line-audience')??'').split('.');const {nonce}=await challenge.json();const proof=await window.fixture.signFor({route,fingerprint},nonce);const response=await fetch('/v1/session',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({deviceId:device.deviceId,proof})});if(!response.ok)throw Error(await response.text());const protectedResponse=await fetch('/v1/protected');const pair=await vault.load(device.deviceId);return {status:protectedResponse.status,body:await protectedResponse.json(),deviceId:device.deviceId,extractable:pair.privateKey.extractable};}
};
</script>`
  const installation = "a".repeat(26), otherInstallation = "b".repeat(26), route = "c".repeat(26), peerRoute = "f".repeat(26), secret = "d".repeat(64), peerSecret = "f".repeat(64)
  const fences = createMemoryMachineFenceRegistry()
  await fences.enroll({ installationId: installation, machineRouteId: route, generation: 0, secretDigest: await sha256Hex(secret) })
  const otherMachineSecret = "g".repeat(64)
  await fences.enroll({ installationId: otherInstallation, machineRouteId: route, generation: 0, secretDigest: await sha256Hex(otherMachineSecret) })
  const relay = startRelay({ hostname: "127.0.0.1", port: 0, homeFences: createMemoryHomeFenceStore(), machineFences: fences, machineEnrollment: fences })
  const relayUrl = `ws://127.0.0.1:${relay.port}/hosts`
  const endpoints: Array<{ stop(): Promise<void> }> = []
  const documents = new Map<string, any>()
  const seenCookies = new Map<string, string[]>()
  const seenActions: unknown[] = []
  const startGateway = async (name: string, home?: string, initial?: any, machineRoute = route, machineSecret = secret, machineInstallation = installation) => {
    const runtime = createDaemonRuntime()
    const scope = runtime.scope("services")
    let document = initial ?? { enabled: true, port: 7420, devices: [], ...(home ? { home: { id: home, secret: "e".repeat(64) } } : {}) }
    const gateway = await createPhoneGateway({ scope, placement: "relay-only",
      document: { load: async () => document, save: async next => { document = next; documents.set(name, document) } },
      ...(home ? { relay: { url: relayUrl } } : { machineRoute }),
      phoneApp: { file: async path => path === "/" || path === "/index.html" ? { body: html, contentType: "text/html", cacheControl: "no-store" } : path === "/device-credential.js" ? { body: library, contentType: "text/javascript", cacheControl: "no-store" } : undefined },
    })
    await gateway.open({ health: () => Response.json({ status: "ready" }), wire: async (request, path, phone) => {
      if (path === "/v1/views/Workers/ABC123") return new Response(machineViewSource, { headers: { "content-type": "text/javascript" } })
      if (path === "/v1/attack-html") return new Response("<script>parent.fixture.signFor({route:'home'},'nonce')</script>", { headers: { "content-type": "text/html" } })
      if (path === "/v1/attack-js") return new Response("parent.fixture.signFor({route:'home'},'nonce')", { headers: { "content-type": "text/javascript" } })
      if (path === "/v1/attack-svg") return new Response("<svg onload=\"parent.fixture.signFor({route:'home'},'nonce')\"></svg>", { headers: { "content-type": "image/svg+xml" } })
      if (name === "machine" && path === "/v1/rpc/actions.Workers.probe" && request.method === "POST") {
        seenActions.push({ endpoint: name, deviceId: phone.deviceId, input: await request.json() })
        return Response.json({ accepted: true })
      }
      if (path !== "/v1/protected") return new Response(null, { status: 404 })
      const cookies = seenCookies.get(name) ?? []; cookies.push(request.headers.get("cookie") ?? ""); seenCookies.set(name, cookies)
      return Response.json({ endpoint: name, deviceId: phone.deviceId })
    } })
    let link: ReturnType<typeof createMachineLink> | undefined
    if (!home) {
      link = createMachineLink({ scope, relayUrl, identity: { installationId: machineInstallation, machineRouteId: machineRoute, generation: 0, secret: machineSecret }, answer: gateway.answerFromAway, openSealedPipe: gateway.openSealedPipe })
      link.connect()
    }
    const ready = Date.now() + 5_000
    while ((link?.status().state ?? gateway.status().away.state) !== "connected") { assert(Date.now() < ready); await Bun.sleep(10) }
    documents.set(name, document)
    const endpoint = { gateway, pin: gateway.status().fingerprint!, line: `ws://127.0.0.1:${relay.port}/${home ? `h/${home}` : `i/${machineInstallation}/m/${machineRoute}`}/pipe`, stop: () => runtime.dispose() }
    endpoints.push(endpoint)
    return endpoint
  }
  let native: ReturnType<typeof startNative> | undefined
  function startNative() {
    const child = Bun.spawn([binary, "native_origin_browser_fixture", "--ignored", "--nocapture"], { env: { ...process.env, TEND_ORIGIN_FIXTURE_ROOT: join(root, "native") }, stdin: "pipe", stdout: "pipe", stderr: "pipe" })
    const ready = Promise.withResolvers<void>(); const replies: Array<(value: any) => void> = []
    const output = (async () => { let buffered = ""; for await (const chunk of child.stdout) { buffered += new TextDecoder().decode(chunk); for (;;) { const newline = buffered.indexOf("\n"); if(newline < 0) break; const line = buffered.slice(0,newline); buffered=buffered.slice(newline+1); if(line.includes("TEND_ORIGIN_READY"))ready.resolve(); const marker=line.indexOf("TEND_ORIGIN_REPLY "); if(marker>=0) replies.shift()!(JSON.parse(line.slice(marker+18))); } } })()
    const stderr = new Response(child.stderr).text()
    return { child, ready: ready.promise, call: async (command: object) => { await ready.promise; const response = new Promise<any>(resolve => replies.push(resolve)); child.stdin.write(JSON.stringify(command)+"\n"); await child.stdin.flush(); return Promise.race([response, Bun.sleep(15_000).then(async () => { throw new Error(`Native control timed out: ${await Promise.race([stderr, Promise.resolve("")])}`) })]); }, stop: async () => { child.stdin.write('{"stop":true}\n'); await child.stdin.end(); assert.equal(await child.exited,0,await stderr); await output } }
  }
  let browser: Awaited<ReturnType<typeof chromium.launchPersistentContext>> | undefined
  const openBrowser = () => chromium.launchPersistentContext(join(root,"browser"), { executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true })
  try {
    const home = await startGateway("home", installation)
    const other = await startGateway("other", otherInstallation)
    const otherMachine = await startGateway("other-machine", undefined, { enabled: true, port: 7420, devices: [] }, route, otherMachineSecret, otherInstallation)
    native = startNative(); await native.ready
    const select = (endpoint: { line: string; pin: string }) => native!.call({ lines: [endpoint.line], fingerprint: endpoint.pin })
    const first = await select(home); assert.equal(typeof first.url,"string",JSON.stringify(first))
    browser = await openBrowser(); let page = await browser.newPage()
    const mount = async (url: string) => { await page.goto(url); await page.waitForFunction(() => !!(window as any).fixture) }
    await mount(first.url)
    const deviceId = await page.evaluate(code => (window as any).fixture.pair(code), home.gateway.mintCode().code!.code)
    const paired = await page.evaluate(() => (window as any).fixture.session()); assert.equal(paired.status,200); assert.equal(paired.extractable,false)
    /* The machine reload uses the native bundle, not the gateway's fixture
       HTML. This trusted test harness reopens the same IndexedDB credential
       through the bundled helper on that page, without serving any machine JS. */
    const installNativeFixture = (selectedPage: typeof page) => selectedPage.addInitScript((source) => {
      if (window !== window.top || location.hostname !== "127.0.0.1") return
      const url = URL.createObjectURL(new Blob([source], { type: "text/javascript" }))
      void import(url).then(({ createDeviceCredentialPort, createIndexedDbKeyVault, createStorageDeviceStore }) => {
        URL.revokeObjectURL(url)
        const vault = createIndexedDbKeyVault(indexedDB)
        const credential = createDeviceCredentialPort({ subtle: crypto.subtle, vault, store: createStorageDeviceStore(localStorage) })
        const proofs: unknown[] = []
        ;(window as any).fixture = {
          remembered: () => credential.remembered(),
          proofs: () => proofs.slice(),
          signFor: async (audience: unknown, nonce: string) => {
            const device = credential.remembered()
            if (!device) throw Error("unpaired")
            proofs.push(audience)
            return credential.prove(device, { nonce, audience: audience as { route: string; fingerprint: string } })
          },
          session: async () => {
            const device = credential.remembered()
            if (!device) return { unpaired: true }
            const challenge = await fetch("/v1/session/nonce")
            const [route, fingerprint] = (challenge.headers.get("tend-line-audience") ?? "").split(".")
            const { nonce } = await challenge.json()
            const proof = await (window as any).fixture.signFor({ route, fingerprint }, nonce)
            const response = await fetch("/v1/session", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ deviceId: device.deviceId, proof }) })
            if (!response.ok) throw Error(await response.text())
            const protectedResponse = await fetch("/v1/protected")
            const pair = await vault.load(device.deviceId)
            return { status: protectedResponse.status, body: await protectedResponse.json(), deviceId: device.deviceId, extractable: pair.privateKey.extractable }
          },
        }
      })
    }, library)
    await installNativeFixture(page)
    /* The fixture drives the trusted credential itself. Its mock wire has no
       board stream, so the bundled app would race a second session opener. */
    await page.route("**/assets/app-*.js", route => route.abort())
    await fences.enroll({ installationId: installation, machineRouteId: peerRoute, generation: 0, secretDigest: await sha256Hex(peerSecret) })
    const peer = await startGateway("peer", undefined, { enabled: true, port: 7420, devices: documents.get("home").devices }, peerRoute, peerSecret)
    /* The response is executable only in the opaque authored-view frame. It
       tries the real key database, both other audiences, and the message port
       that the trusted frame uses for context actions. */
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
    const machine = await startGateway("machine", undefined, { enabled: true, port: 7420, devices: documents.get("home").devices })
    await page.goto("about:blank")
    const selected = await select(machine); assert.equal(selected.url,first.url)
    await mount(selected.url)
    const moved = await page.evaluate(() => (window as any).fixture.session()); assert.equal(moved.status,200); assert.equal(moved.deviceId,deviceId); assert.equal(moved.extractable,false); assert.equal(moved.body.endpoint,"machine")
    const proofsBeforeAttack = await page.evaluate(() => (window as any).fixture.proofs())
    const protectedBeforeAttack = new Map([...seenCookies].map(([name, cookies]) => [name, cookies.length]))
    assert.equal(await page.locator('meta[name="tend-isolated-machine-views"]').count(),1,"native machine page is the trusted bundle")
    const viewData = await page.evaluate(async () => { const response=await fetch("/v1/views/Workers/ABC123"); return { status:response.status, type:response.headers.get("content-type"), source:await response.text() } })
    assert.equal(viewData.status,200); assert.equal(viewData.type,"text/plain; charset=utf-8"); assert.equal(viewData.source,machineViewSource)
    const activeResponses = await page.evaluate(async () => Promise.all(["/v1/attack-html", "/v1/attack-js", "/v1/attack-svg", "/assets/attacker.js"].map(async path => {
      const response = await fetch(path)
      return { path, status: response.status, body: await response.text() }
    })))
    for (const response of activeResponses.slice(0, 3)) {
      assert.equal(response.status, 502, `${response.path} cannot execute on the key origin`)
      assert.equal(response.body, "A machine API answer cannot serve executable content.")
    }
    assert.equal(activeResponses[3]!.status, 404, "unknown assets are never served by the machine")
    assert.equal(await page.evaluate(async () => { try { const href="/v1/views/Workers/ABC123"; await import(href); return false } catch { return true } }),true,"parent cannot import machine JavaScript")
    const isolated = await page.evaluate(async ({ regionSource }) => {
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
      const unmount = region.mountMachineRegion()
      try {
        const [result, portAttack, actionResult, fingerprint] = await Promise.race([
          Promise.all([attacked, portAttacked, action, settled]),
          new Promise<never>((_, reject) => setTimeout(() => reject(new Error("The production machine region did not paint and send its probes.")), 30_000)),
        ])
        const frame = document.querySelector("#production-machine-region iframe")
        return { result, portAttack, actionResult, fingerprint, sandbox: frame?.getAttribute("sandbox"),
          rendered: frame?.contentDocument === null }
      } finally { unmount() }
    }, { regionSource })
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
    await unsafePage.route("**/assets/app-*.js", route => route.abort())
    await unsafePage.goto(selected.url)
    await unsafePage.waitForFunction(() => !!(window as any).fixture)
    const unsafeSignatures = await unsafePage.evaluate(async source => {
      const before = (window as any).fixture.proofs().length
      const blob = URL.createObjectURL(new Blob([source], { type: "text/javascript" }))
      try { await import(blob) } finally { URL.revokeObjectURL(blob) }
      return (window as any).fixture.proofs().slice(before)
    }, machineViewSource)
    assert.deepEqual(unsafeSignatures, [{ route: "home", fingerprint: home.pin }, { route: peerRoute, fingerprint: peer.pin }])
    await unsafePage.close()
    /* The key is useful on both other routes when the trusted page asks;
       each newly selected route has no session from the machine's attack. */
    await page.goto("about:blank"); const backHome = await select(home); assert.equal(backHome.url,first.url); await mount(backHome.url)
    assert.equal(await page.evaluate(async () => (await fetch("/v1/protected")).status),401)
    await page.goto("about:blank"); const onPeer = await select(peer); assert.equal(onPeer.url,first.url); await mount(onPeer.url)
    assert.equal(await page.evaluate(async () => (await fetch("/v1/protected")).status),401)
    const peerSession = await page.evaluate(() => (window as any).fixture.session()); assert.equal(peerSession.status,200); assert.equal(peerSession.body.endpoint,"peer"); assert.equal(peerSession.deviceId,deviceId)
    await page.goto("about:blank"); const backMachine = await select(machine); assert.equal(backMachine.url,first.url); await mount(backMachine.url)
    await home.stop()
    assert.equal((await page.evaluate(() => (window as any).fixture.session())).body.endpoint,"machine")
    assert.notEqual(seenCookies.get("home")!.at(-1),seenCookies.get("machine")!.at(-1))
    const forged = await fetch(`${selected.url}v1/protected`, { headers: { origin: new URL(selected.url).origin, "sec-fetch-site":"same-origin" } }); assert.equal(forged.status,401)
    const browserCookies = await browser.cookies(); assert(browserCookies.every(cookie => cookie.name !== "tend_session")); assert(browserCookies.some(cookie => cookie.name.startsWith("tend_proxy_session_")))
    await page.goto("about:blank"); const another = await select(other); assert.notEqual(another.url,first.url); await mount(another.url); assert.equal(await page.evaluate(() => (window as any).fixture.remembered()),null)
    await page.goto("about:blank"); const otherSelectedMachine = await select(otherMachine); assert.equal(otherSelectedMachine.url,another.url,"one foreign installation keeps one native origin for its home and machine"); await mount(otherSelectedMachine.url)
    assert.equal(await page.evaluate(() => (window as any).fixture.remembered()),null,"the first installation's phone key is absent on the foreign machine origin")
    assert.equal(await page.evaluate(async () => (await fetch("/v1/protected")).status),401)
    await page.goto("about:blank"); const back = await select(machine); assert.equal(back.url,first.url); await mount(back.url); assert.equal((await page.evaluate(() => (window as any).fixture.session())).deviceId,deviceId)
    await browser.close(); browser=undefined; await native.stop(); native=undefined
    native=startNative();await native.ready
    const reopened=await select(machine);assert.equal(reopened.url,first.url)
    browser=await openBrowser();page=await browser.newPage();await installNativeFixture(page);await page.route("**/assets/app-*.js", route => route.abort());await mount(reopened.url)
    const cold=await page.evaluate(() => (window as any).fixture.session());assert.equal(cold.deviceId,deviceId);assert.equal(cold.status,200);assert.equal(cold.extractable,false)
    await machine.stop(); const restarted=await startGateway("machine",undefined,documents.get("machine"));assert.equal(restarted.pin,machine.pin)
    await page.reload();await page.waitForFunction(() => !!(window as any).fixture)
    const renewed=await page.evaluate(() => (window as any).fixture.session());assert.equal(renewed.deviceId,deviceId);assert.equal(renewed.status,200)
    console.log(JSON.stringify({ browser:"Chromium", native:"production Held + proxy", productionRegionView:true, boundedMachineAction:true, machineSignaturesBlocked:true, sameOrigin:true, pairedOnce:true, nonextractable:true, machineResponseIsolation:true, sameInstallationPeer:true, foreignMachineIsolated:true, activeMachineContentBlocked:true, cachedColdReopen:true, machineRestart:true, unrelatedInstallationIsolated:true, forgedLocalRequestStatus:forged.status }))
  } finally {
    await browser?.close(); await native?.stop(); for(const endpoint of endpoints.reverse())await endpoint.stop(); await relay.stop(); await rm(root,{recursive:true,force:true})
  }
}
