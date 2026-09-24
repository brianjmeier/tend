/**
 * LD-10a live harness: a real relay, a real home daemon and a real machine
 * daemon (both `daemon-sidecar.ts` processes from the branch under test),
 * and a Bun stand-in for the native shell's local door
 * (native/tend-shell/src/connection/proxy.rs), so headless Chromium can be
 * the phone. Every secret is minted here, at random, for this run only.
 *
 * Run with cwd = the worktree under test:  bun <this file> <out-dir>
 * It writes <out-dir>/state.json and serves a control port for the driver.
 */
import { mkdir, readFile, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { randomBytes } from "node:crypto"

const REPO = process.cwd()
const imp = (path: string) => import(join(REPO, path))
const { startRelay } = await imp("apps/relay/relay.ts")
const { createMemoryMachineFenceRegistry } = await imp("apps/relay/machine-fence.ts")
const { sha256Hex } = await imp("packages/protocol/src/frames.ts")
const { openSealedLine } = await imp("apps/daemon/src/phone/seal-client.ts")
const { createDaemonChannelClient } = await imp("apps/daemon/src/transport/daemon-channel-client.ts")
const { machineEndpointCredentialPath } = await imp("apps/daemon/src/machines/machine-endpoint-credential.ts")
const { digestEncodedContextTransferFiles } = await imp("apps/daemon/src/contexts/context-transfer.ts")

const OUT = process.argv[2]!
/* A line closed under an in-flight stream rejects that stream; the door already answered. */
process.on("unhandledRejection", (error) => console.log(`(closed line) ${String(error)}`))
const ROOT = join(OUT, "world")
await rm(ROOT, { recursive: true, force: true })
await mkdir(ROOT, { recursive: true })
const log: string[] = []
const note = (line: string) => {
  const stamped = `${new Date().toISOString()} ${line}`
  log.push(stamped)
  console.log(stamped)
}

/* ---- the relay, with the machine's fence enrolled once the home is known */
const fences = createMemoryMachineFenceRegistry()
const relay = startRelay({ hostname: "127.0.0.1", port: 0, machineFences: fences })
const relayUrl = `ws://127.0.0.1:${relay.port}/hosts`
note(`relay listening on 127.0.0.1:${relay.port}`)

/* ---- daemons ---------------------------------------------------------- */
type Sidecar = { process: ReturnType<typeof Bun.spawn>; socketPath: string; root: string }
const rpc = async (sidecar: Sidecar, name: string, body: object) => {
  const response = await fetch(`http://tend.local/v1/rpc/${name}`, {
    unix: sidecar.socketPath, method: "POST",
    headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  })
  const text = await response.text()
  if (!response.ok) throw new Error(`${name} -> ${response.status} ${text}`)
  return text.length === 0 ? undefined : JSON.parse(text)
}
const waitHealthy = async (sidecar: Sidecar) => {
  const deadline = Date.now() + 60_000
  for (;;) {
    const ok = await fetch("http://tend.local/v1/health", { unix: sidecar.socketPath }).then((r) => r.ok).catch(() => false)
    if (ok) return
    if (Date.now() > deadline) throw new Error(`daemon at ${sidecar.root} never answered`)
    await Bun.sleep(100)
  }
}
const spawnSidecar = async (name: string, options: { machineId?: string; gatewayDocument?: object; machineCredential?: object; contexts?: Record<string, string> }): Promise<Sidecar> => {
  const root = join(ROOT, name)
  const state = join(root, "state")
  const contexts = join(root, "contexts")
  await mkdir(state, { recursive: true, mode: 0o700 })
  await mkdir(contexts, { recursive: true, mode: 0o700 })
  for (const [dir, source] of Object.entries(options.contexts ?? {})) {
    await mkdir(join(contexts, dir), { recursive: true })
    await writeFile(join(contexts, dir, "tend.context.ts"), source)
  }
  if (options.gatewayDocument !== undefined) await writeFile(join(state, "gateway.json"), `${JSON.stringify(options.gatewayDocument)}\n`, { mode: 0o600 })
  if (options.machineCredential !== undefined) await writeFile(machineEndpointCredentialPath(state), `${JSON.stringify(options.machineCredential)}\n`, { mode: 0o600 })
  const role = options.machineId !== undefined
    ? await (async () => {
        const active = join(root, "active")
        await mkdir(active, { recursive: true, mode: 0o700 })
        await writeFile(join(active, "manifest"), `runtime ${"a".repeat(64)}\ndaemon ${"b".repeat(64)}\n`, { mode: 0o600 })
        return ["--machine-id", options.machineId, "--artifact-manifest-path", join(active, "manifest")]
      })()
    : ["--linux-runtime-path", join(root, "unused.gz"), "--linux-daemon-bundle-path", join(root, "unused.mjs"), "--linux-artifact-descriptor-path", join(root, "unused.json")]
  const socketPath = join(state, "tend.sock")
  const child = Bun.spawn([process.execPath, join(REPO, "apps/daemon/src/bootstrap/daemon-sidecar.ts"), "--socket-path", socketPath, "--contexts-directory", contexts, ...role], {
    cwd: REPO,
    env: {
      PATH: process.env.PATH!, HOME: join(root, "home"), LANG: "C.UTF-8",
      XDG_CONFIG_HOME: join(root, "home/.config"), XDG_STATE_HOME: join(root, "xdg/state"), XDG_CACHE_HOME: join(root, "xdg/cache"), XDG_DATA_HOME: join(root, "xdg/data"),
      TEND_RELAY_URL: relayUrl,
      TEND_GATEWAY_BIND: options.machineId === undefined ? "127.0.0.1" : "203.0.113.1",
      TEND_MOBILE_APP_DIR: join(REPO, "apps/mobile/web/dist"),
    },
    stdout: Bun.file(join(root, "stdout.log")), stderr: Bun.file(join(root, "stderr.log")),
  })
  const sidecar = { process: child, socketPath, root }
  await waitHealthy(sidecar)
  note(`${name} daemon up (pid ${child.pid}${options.machineId === undefined ? ", local" : `, machine ${options.machineId}`})`)
  return sidecar
}

const fakeTerminal = `const terminal: Terminal = {
  id: "fake",
  spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
  alive: async () => true,
  kill: async () => {},
  attach: () => ({ argv: ["fake", "attach"] }),
}`

const home = await spawnSidecar("home", {
  gatewayDocument: { enabled: true, port: 0, devices: [] },
  contexts: {
    "home-shells": `import { defineStation, local, type Terminal } from "tend"
${fakeTerminal}
export default defineStation({ id: "home-shells", title: "Home shells", machine: local({ terminal }) })
`,
  },
})
const homeDocument = JSON.parse(await readFile(join(home.root, "state/gateway.json"), "utf8"))
const HOME_ID: string = homeDocument.home.id
let homeStatus = await rpc(home, "gateway.status", {})
for (let i = 0; homeStatus.away?.state !== "connected" && i < 100; i++) { await Bun.sleep(100); homeStatus = await rpc(home, "gateway.status", {}) }
const HOME_FINGERPRINT: string = homeStatus.fingerprint
note(`home id ${HOME_ID}, seal fingerprint ${HOME_FINGERPRINT}, relay ${homeStatus.away?.state}`)
await rpc(home, "sessions.spawn", { contextId: "home-shells", displayName: "Shell at home", launch: { executable: "sh" } }).catch((e) => note(`home spawn: ${e}`))

/* ---- the machine: credential and fence minted here, at random ---------- */
const MACHINE_ID = "tend@devbox.test"
const ROUTE = Array.from(randomBytes(26), (b) => "abcdefghijklmnopqrstuvwxyz234567"[b % 32]).join("")
const MACHINE_SECRET = randomBytes(32).toString("hex")
await fences.enroll({ installationId: HOME_ID, machineRouteId: ROUTE, generation: 0, secretDigest: await sha256Hex(MACHINE_SECRET) })
let machine: Sidecar | undefined
let MACHINE_FINGERPRINT: string | undefined

const startMachine = async () => {
  /* What the maintenance bootstrap copies: the key-holding phones only. */
  const paired = JSON.parse(await readFile(join(home.root, "state/gateway.json"), "utf8"))
  const devices = (paired.devices as Array<{ credential: { kind: string } }>).filter((device) => device.credential.kind === "publicKey")
  machine = await spawnSidecar("machine", {
    machineId: MACHINE_ID,
    machineCredential: { version: 1, machineId: MACHINE_ID, installationId: HOME_ID, machineRouteId: ROUTE, generation: 0, secret: MACHINE_SECRET },
    gatewayDocument: { enabled: true, port: 7420, devices },
  })
  const client = createDaemonChannelClient({ socketPath: machine.socketPath, machineId: MACHINE_ID })
  for (let i = 0; ; i++) {
    try {
      const binding = await client.readMachineSealBinding({ version: 1, machineId: MACHINE_ID, installationId: HOME_ID, machineRouteId: ROUTE })
      MACHINE_FINGERPRINT = binding.fingerprint
      break
    } catch (error) {
      if (i > 100) throw error
      await Bun.sleep(100)
    }
  }
  /* A context the desktop deploys to that machine, and one session in it. */
  const source = `import { defineContext, ssh, type Terminal } from "tend"
${fakeTerminal}
export default defineContext({ id: "devbox-shells", title: "Devbox shells", machine: ssh({ host: "devbox", terminal }) })
`
  const files = [{ path: "tend.context.ts", contents: Buffer.from(source).toString("base64") }]
  const identity = { machineId: MACHINE_ID, contextId: "devbox-shells", fingerprint: "fp-ld10a-live", transferDigest: digestEncodedContextTransferFiles(files) }
  await rpc(machine, "host.sync", { ...identity, files })
  await rpc(machine, "host.activate", identity)
  await rpc(machine, "sessions.spawn", { contextId: "devbox-shells", displayName: "Shell on the devbox", launch: { executable: "sh" } }).catch((e) => note(`machine spawn: ${e}`))
  note(`machine daemon: route ${ROUTE}, seal fingerprint ${MACHINE_FINGERPRINT}, ${devices.length} key-holding device(s) copied`)
}

/* ---- the door: proxy.rs's behaviour, in Bun ------------------------------ */
type Keeper = { name: "home" | "machine"; line: any; audience?: string; servesHome: boolean }
let keeper: Keeper | undefined
let session: { value: string; gate: string } | undefined
let cookieName = ""
const doorLog: string[] = []
const openKeeper = async (name: "home" | "machine", stampAudience: boolean): Promise<Keeper> => {
  const path = name === "home" ? `h/${HOME_ID}/pipe` : `i/${HOME_ID}/m/${ROUTE}/pipe`
  const fingerprint = name === "home" ? HOME_FINGERPRINT : MACHINE_FINGERPRINT!
  const line = await openSealedLine({ socket: new WebSocket(`ws://127.0.0.1:${relay.port}/${path}`), fingerprint, handshakeTimeoutMs: 5_000 })
  const route = name === "home" ? "home" : ROUTE
  return { name, line, servesHome: name === "home", ...(stampAudience ? { audience: `${route}.${fingerprint}` } : {}) }
}
const select = async (name: "home" | "machine", stampAudience = true) => {
  keeper?.line.close()
  keeper = await openKeeper(name, stampAudience)
  /* A session belongs to its endpoint, never to the shared origin. */
  session = undefined
  cookieName = `tend_proxy_session_${new Bun.CryptoHasher("sha256").update(`${name}:${Math.random()}`).digest("hex").slice(0, 16)}`
  note(`door line -> ${name}${stampAudience ? ` (stamps ${keeper.audience})` : " (a door from before LD-10a: stamps no audience)"}`)
}

const HOP = new Set(["connection", "keep-alive", "transfer-encoding", "upgrade", "content-length", "proxy-connection"])
const plain = (status: number, text: string) => new Response(text, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } })
const harnessPage = await readFile(join(import.meta.dir, "cross-route.html"), "utf8")

const door = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  idleTimeout: 0,
  async fetch(request) {
    const url = new URL(request.url)
    const origin = `http://127.0.0.1:${door.port}`
    if (url.pathname === "/__harness/cross-route") {
      /* The harness's own page on the door's origin (not proxied): it holds
         the same IndexedDB key the app does. Marked as a harness page. */
      return new Response(harnessPage, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } })
    }
    if (request.headers.get("origin") !== null && request.headers.get("origin") !== origin) return plain(403, "The request does not belong to this local connection origin.")
    const site = request.headers.get("sec-fetch-site")
    if (site !== null && site !== "same-origin" && site !== "none") return plain(403, "The request does not belong to this local connection origin.")
    if (request.headers.has("service-worker")) return plain(403, "A service worker would outlive this connection; the local door serves none.")
    if (keeper === undefined) return plain(502, "No line selected.")
    const path = `${url.pathname}${url.search}`
    const nonce = request.method === "GET" && url.pathname === "/v1/session/nonce"
    const headers: Record<string, string> = {}
    request.headers.forEach((value, name) => { if (!HOP.has(name) && name !== "cookie" && name !== "origin" && name !== "host") headers[name] = value })
    if (path === "/v1" || path.startsWith("/v1/")) {
      const gates = (request.headers.get("cookie") ?? "").split(";").map((p) => p.trim().split("=")).filter(([n]) => n === cookieName).map(([, v]) => v)
      if (session !== undefined && gates.length === 1 && gates[0] === session.gate) headers.cookie = session.value
    }
    const body = request.method === "GET" || request.method === "HEAD" ? undefined : new Uint8Array(await request.arrayBuffer())
    let answered: Response
    try {
      answered = await keeper.line.fetch(path, { method: request.method, headers, ...(body !== undefined && body.length > 0 ? { body } : {}) })
    } catch (error) {
      return plain(502, `Tend at home is not on the line (${String(error)}).`)
    }
    const out = new Headers()
    const uncached = nonce || !keeper.servesHome
    answered.headers.forEach((value, name) => {
      const lower = name.toLowerCase()
      if (lower === "set-cookie" || lower === "tend-line-audience" || HOP.has(lower)) return
      if (uncached && (lower === "cache-control" || lower === "expires")) return
      out.append(name, value)
    })
    if (url.pathname === "/v1/session" && request.method === "POST" && answered.status === 200) {
      const cookie = answered.headers.get("set-cookie") ?? ""
      const token = /^tend_session=([0-9a-f]{64})/.exec(cookie)?.[1]
      const age = /Max-Age=(\d+)/.exec(cookie)?.[1]
      if (token !== undefined && age !== undefined) {
        session = { value: `tend_session=${token}`, gate: randomBytes(32).toString("hex") }
        out.append("set-cookie", `${cookieName}=${session.gate}; Path=/v1; Max-Age=${age}; HttpOnly; SameSite=Strict`)
      }
    }
    if (uncached) out.set("cache-control", "no-store")
    if (nonce && keeper.audience !== undefined) out.set("tend-line-audience", keeper.audience)
    if (url.pathname.startsWith("/v1/session")) {
      doorLog.push(`${new Date().toISOString()} ${keeper.name} ${request.method} ${url.pathname} -> ${answered.status}${nonce ? ` [tend-line-audience: ${keeper.audience ?? "(none)"}]` : ""}`)
    }
    return new Response(answered.body, { status: answered.status, headers: out })
  },
})
note(`door on http://127.0.0.1:${door.port}/`)

/* ---- control -------------------------------------------------------------- */
const control = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  async fetch(request) {
    const url = new URL(request.url)
    try {
      if (url.pathname === "/pair-code") {
        const answer = await rpc(home, "devices.pair", {})
        return Response.json(answer)
      }
      if (url.pathname === "/start-machine") { await startMachine(); return Response.json({ ok: true }) }
      if (url.pathname === "/select") {
        await select(url.searchParams.get("line") as "home" | "machine", url.searchParams.get("stamp") !== "no")
        return Response.json({ ok: true })
      }
      if (url.pathname === "/devices") return Response.json({
        home: JSON.parse(await readFile(join(home.root, "state/gateway.json"), "utf8")).devices.map((d: any) => ({ id: d.id, name: d.name, kind: d.credential.kind })),
      })
      if (url.pathname === "/state") return Response.json({ HOME_ID, HOME_FINGERPRINT, ROUTE, MACHINE_FINGERPRINT, door: door.port, line: keeper?.name, audience: keeper?.audience ?? null })
      if (url.pathname === "/log") return new Response([...log, "", "door session log:", ...doorLog].join("\n"))
      if (url.pathname === "/stop") {
        setTimeout(async () => {
          keeper?.line.close()
          for (const s of [machine, home]) { s?.process.kill("SIGTERM"); await s?.process.exited }
          await relay.stop()
          door.stop(true); control.stop(true)
          process.exit(0)
        }, 10)
        return Response.json({ ok: true })
      }
      return new Response("?", { status: 404 })
    } catch (error) {
      note(`control ${url.pathname} failed: ${String(error)}`)
      return new Response(String(error), { status: 500 })
    }
  },
})
await select("home")
await writeFile(join(OUT, "state.json"), JSON.stringify({ control: control.port, door: door.port, HOME_ID, HOME_FINGERPRINT, ROUTE }, null, 2))
note(`control on 127.0.0.1:${control.port}`)
