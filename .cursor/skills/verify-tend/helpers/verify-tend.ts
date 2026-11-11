#!/usr/bin/env bun
import assert from "node:assert/strict"
import { cp, lstat, mkdir, readFile, writeFile } from "node:fs/promises"
import { isAbsolute, join, resolve } from "node:path"
import { createServer as createPortReservation } from "node:net"
import { pathToFileURL } from "node:url"

const repo = resolve(import.meta.dir, "../../../..")
const skill = resolve(import.meta.dir, "..")
const json = (path: string, value: unknown) => writeFile(path, JSON.stringify(value, null, 2) + "\n")
const exists = async (path: string) => lstat(path).then(() => true, error => {
  if (error.code === "ENOENT") return false
  throw error
})
type Manifest = { pid: number; nonce: string; url: string; socket: string; scratch: string; evidence: string; buildId: string; daemonInstanceId: string }

async function doctor(manifest: Manifest) {
  assert.equal(new URL(manifest.url).hostname, "127.0.0.1")
  const { TEND_BUILD_ID } = await import(pathToFileURL(join(repo, "packages/protocol/src/wire-vocabulary.ts")).href)
  assert.equal(manifest.buildId, TEND_BUILD_ID, "Instance must match this checkout's build")
  process.kill(manifest.pid, 0)
  const response = await fetch(new URL("/__verify_tend", manifest.url), { signal: AbortSignal.timeout(5000) })
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), manifest)
  const healthResponse = await fetch(new URL("/v1/health", manifest.url), { signal: AbortSignal.timeout(5000) })
  assert.equal(healthResponse.status, 200)
  const health = await healthResponse.json()
  assert.equal(health.status, "ready")
  assert.equal(health.buildId, manifest.buildId)
  assert.equal(health.daemonInstanceId, manifest.daemonInstanceId)
  assert.equal(health.protocolVersion, 1)
  assert.ok(await exists(manifest.socket))
  return { status: "passed", manifest, health }
}

async function cli(manifest: Manifest, name: string, input: object) {
  const command = [process.execPath, join(repo, "apps/cli/src/cli-entry.ts"), "--socket", manifest.socket, "call", name, "--input", JSON.stringify(input)]
  const environment = { ...process.env }
  delete environment.TEND_SESSION_TOKEN
  const child = Bun.spawn(command, { cwd: repo, env: environment, stdin: "ignore", stdout: "pipe", stderr: "pipe" })
  const timer = setTimeout(() => child.kill("SIGTERM"), 15000)
  let stdout: string, stderr: string, exitCode: number
  try { [stdout, stderr, exitCode] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]) }
  finally { clearTimeout(timer) }
  await json(join(manifest.evidence, `cli-${name}-${crypto.randomUUID()}.json`), { command, stdout, stderr, exitCode })
  assert.equal(exitCode, 0, stderr)
  return JSON.parse(stdout)
}

async function requests(manifest: Manifest, chromiumPath: string) {
  const { chromium } = await import("playwright")
  const browser = await chromium.launch({ executablePath: chromiumPath })
  try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  const page = await context.newPage()
  page.setDefaultTimeout(20000)
  const errors: string[] = [], network: object[] = [], unexpected: string[] = []
  page.on("pageerror", error => errors.push(String(error)))
  page.on("request", request => {
    const url = new URL(request.url())
    if (!["127.0.0.1", "localhost"].includes(url.hostname) && !["blob:", "data:"].includes(url.protocol)) unexpected.push(request.url())
    if (url.pathname.startsWith("/v1/rpc/")) network.push({ method: request.method(), url: request.url(), body: request.postData() })
  })
  await context.tracing.start({ screenshots: true, snapshots: true, sources: true })
  const capture = async (name: string) => {
    await page.screenshot({ path: join(manifest.evidence, name + ".png"), fullPage: true })
    await writeFile(join(manifest.evidence, name + ".aria.txt"), await page.locator("body").ariaSnapshot())
  }
  const id = `verify-${manifest.nonce}`
  const reason = "Isolated verification refusal."
  try {
    await cli(manifest, "actions.verify-requester.ask", { id, goal: "Prove the station request refusal path." })
    const pending = await cli(manifest, "requests.list", { id })
    assert.equal(pending.requests[0].outcome.state, "pending")
    await json(join(manifest.evidence, "request-before.json"), pending)
    await page.goto(manifest.url)
    await page.getByRole("button", { name: "Verification receiver", exact: true }).click()
    await page.getByRole("button", { name: "1 request waiting", exact: true }).click()
    await page.getByRole("button", { name: "Refuse verification from Verification requester", exact: true }).waitFor()
    await capture("01-waiting")
    await page.getByRole("button", { name: "Refuse verification from Verification requester", exact: true }).click()
    await page.getByRole("textbox", { name: "Why not, in one line", exact: true }).fill(reason)
    await capture("02-reason")
    const settlement = page.waitForResponse(response => response.url().endsWith("/v1/rpc/requests.settle") && response.request().method() === "POST")
    await page.getByRole("button", { name: "Refuse", exact: true }).click()
    assert.equal((await settlement).status(), 200)
    const after = await cli(manifest, "requests.list", { id })
    assert.equal(after.requests[0].outcome.state, "refused")
    assert.equal(after.requests[0].outcome.refusal, reason)
    assert.deepEqual(after.requests[0].outcome.by, { kind: "user" })
    await json(join(manifest.evidence, "request-after.json"), after)
    await page.getByRole("button", { name: "Verification requester", exact: true }).click()
    await page.getByRole("button", { name: "1 asked", exact: true }).click()
    await page.getByText(reason, { exact: false }).waitFor()
    await capture("03-refused")
    const persisted = JSON.parse(await readFile(join(manifest.scratch, "state/state-document.json"), "utf8"))
    assert.ok(JSON.stringify(persisted).includes(reason), "Refusal was written to the real durable document")
    await json(join(manifest.evidence, "state-after.json"), persisted)
    assert.deepEqual(errors, [], "No browser errors")
    assert.deepEqual(unexpected, [], "No external browser requests")
    assert.ok(network.some((request: any) => request.url.endsWith("/v1/rpc/requests.settle") && JSON.parse(request.body).refusal === reason))
    return { feature: "requests", entryPoints: ["CLI station action", "receiver header", "requester header"], requestId: id, refusal: reason, durable: true, authoredByUser: true, pageErrors: errors, externalRequests: unexpected }
  } catch (error) {
    await capture("failure").catch(() => {})
    throw error
  } finally {
    await json(join(manifest.evidence, "browser-requests.json"), network)
    await json(join(manifest.evidence, "browser-errors.json"), { errors, unexpected })
    await context.tracing.stop({ path: join(manifest.evidence, "trace.zip") })
  }
  } finally { await browser.close() }
}

type Seeded = { billing: string; wren: string; pairing: string }

const PAIRING_QUESTION = "Fall back to a six-digit code, or show an error?"

const SPROUT = "Add the missing products test"

async function seedGardens(world: any, acceptance: any): Promise<Seeded> {
  await acceptance.installStation(world, "workers")
  const worker = async (goal: string, scenario: object): Promise<string> => {
    const { sessionId } = await acceptance.delegateWorker(world, { role: "frontline", goal, scenario })
    await acceptance.expectOk(world, "sessions.rename", { id: sessionId, displayName: goal, expectedIdentityRevision: acceptance.sessionById(world, sessionId).identityRevision })
    return sessionId
  }
  const billing = await worker("Billing rewrite", { kind: "idle", tag: "billing" })
  const wren = await worker("Retry webhook deliveries", { kind: "idle", tag: "wren" })
  const heron = await worker("Tax rounding follow-up", { kind: "idle", tag: "heron" })
  const moth = await worker("List the rounding cases", { kind: "idle", tag: "moth" })
  const pairing = await worker("Phone pairing", { kind: "asker", tag: "pairing", question: PAIRING_QUESTION, options: ["Six-digit code", "Show an error"] })
  for (const [id, parent] of [[wren, billing], [heron, billing], [moth, heron]]) await acceptance.expectOk(world, "sessions.adopt", { id, parent })
  const running = { id: "running", title: "Always running", area: { column: 1, row: 5, columns: 12, rows: 1 }, component: "always-running", source: { name: "garden.running", params: {} } }
  await acceptance.expectOk(world, "gardens.board.propose", { garden: billing, edit: { kind: "add", region: running } })
  return { billing, wren, pairing }
}

async function gardens(manifest: Manifest, chromiumPath: string, seeded: Seeded) {
  const { chromium } = await import("playwright")
  const browser = await chromium.launch({ executablePath: chromiumPath })
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    page.setDefaultTimeout(20000)
    const errors: string[] = []
    page.on("pageerror", error => errors.push(String(error)))
    const capture = async (name: string) => {
      await page.waitForTimeout(1000)
      await page.screenshot({ path: join(manifest.evidence, name + ".png") })
      await writeFile(join(manifest.evidence, name + ".aria.txt"), await page.locator("body").ariaSnapshot())
    }
    try {
    await page.goto(manifest.url)
    await page.locator(`[data-tendy="${seeded.billing}"]`).waitFor()
    assert.equal(await page.locator("[data-station-id]").count(), 0, "Nothing from the station shell")
    const ask = page.locator(`[data-ask="${seeded.pairing}"]`)
    await ask.getByText(PAIRING_QUESTION, { exact: true }).waitFor()
    await capture("01-home")
    const responded = page.waitForResponse(response => response.url().endsWith("/v1/rpc/sessions.respond") && response.request().method() === "POST")
    await ask.getByRole("button", { name: "A · Six-digit code", exact: true }).click()
    assert.equal((await responded).status(), 200)
    await ask.waitFor({ state: "detached" })
    await page.locator(`[data-tendy="${seeded.billing}"]`).click()
    await page.locator(`[data-tendy="${seeded.wren}"]`).waitFor()
    await page.getByText("1 change", { exact: true }).waitFor()
    await capture("02-garden")
    await page.locator(`[data-region="tendy"]`).getByRole("button", { name: "New Tendy", exact: true }).click()
    const starting = page.getByRole("dialog", { name: "New Tendy in Billing rewrite" })
    await starting.getByRole("textbox", { name: "What it is for" }).fill(SPROUT)
    await capture("04-new-tendy")
    const spawned = page.waitForResponse(response => response.url().endsWith("/v1/rpc/sessions.spawn") && response.request().method() === "POST")
    await starting.getByRole("button", { name: "Start", exact: true }).click()
    assert.equal((await spawned).status(), 200)
    await page.getByRole("tab", { name: SPROUT, selected: true }).waitFor()
    await page.locator(`[data-region="tendy"]`).getByText("in Billing rewrite", { exact: false }).waitFor()
    await capture("05-new-tendy-started")
    await page.getByRole("tab", { name: "Billing rewrite" }).click()
    await page.locator(`[data-tendy="${seeded.wren}"]`).getByRole("button", { name: "More", exact: true }).click()
    await page.getByRole("menu", { name: "More" }).getByRole("menuitem", { name: /^Grows in/ }).hover()
    await page.getByRole("menuitemradio", { name: "Home", exact: true }).waitFor()
    await capture("06-menu")
    await page.keyboard.press("Escape")
    await page.keyboard.press("Escape")
    await page.getByRole("menu").first().waitFor({ state: "detached" })
    await page.keyboard.press("Meta+k")
    const palette = page.locator("[data-palette]")
    await palette.getByRole("combobox").fill("webhook")
    await palette.getByRole("option", { name: /Retry webhook deliveries/ }).waitFor()
    await capture("07-palette")
    await page.keyboard.press("Enter")
    await palette.waitFor({ state: "detached" })
    await page.getByRole("tab", { name: "Retry webhook deliveries", selected: true }).waitFor()
    await page.locator(`[data-conversation="${seeded.wren}"] textarea, [data-conversation="${seeded.wren}"] [contenteditable="true"]`).first().waitFor()
    await capture("03-tendy")
    await page.getByRole("tab", { name: "Home" }).click()
    await page.getByRole("button", { name: "Talk to Home", exact: true }).click()
    const homeTendy = page.waitForResponse(response => response.url().endsWith("/v1/rpc/gardens.home.set") && response.request().method() === "POST")
    await page.locator("[data-chat-tray]").getByRole("button", { name: "Billing rewrite", exact: true }).click()
    assert.equal((await homeTendy).status(), 200)
    await page.locator(`[data-chat-tray] [data-tray-conversation="${seeded.billing}"]`).waitFor()
    await capture("08-home-tendy")
    assert.deepEqual(errors, [], "No browser errors")
    return { feature: "gardens", tendies: seeded, pageErrors: errors }
    } catch (error) {
      await capture("failure").catch(() => {})
      throw error
    }
  } finally { await browser.close() }
}

async function run(mode: "run" | "serve" | "gardens") {
  assert.ok(Bun.semver.satisfies(Bun.version, ">=1.4.2"), "Use an installed Bun >=1.4.2; this helper installs nothing.")
  const evidence = process.env.VERIFY_TEND_EVIDENCE ?? join(repo, ".cache/verification/tend", new Date().toISOString().replace(/[:.]/g, "-") + "-" + crypto.randomUUID().slice(0, 8))
  await mkdir(evidence, { recursive: true })
  let world: any, server: any, closeWorlds: (() => Promise<void>) | undefined
  let failure: unknown
  const cleanupErrors: string[] = []
  let proof: unknown
  console.log(`Evidence: ${evidence}`)
  try {
    assert.ok(await exists(join(repo, "node_modules")), "Use the verify-tend executable wrapper to prepare existing dependencies before Bun starts.")
    const acceptance = await import(pathToFileURL(join(repo, "tests/acceptance/world.ts")).href)
    closeWorlds = acceptance.closeWorlds
    world = await acceptance.openWorld()
    if (mode !== "gardens") for (const name of ["requester", "receiver"]) await cp(join(skill, "fixtures", name), join(world.stationsRoot, name), { recursive: true })
    await world.host.tick()
    const seeded = mode === "gardens" ? await seedGardens(world, acceptance) : null
    const { shellDefine } = await import(pathToFileURL(join(repo, "tooling/build/build-id.ts")).href)
    const health = await (await fetch("http://tend.local/v1/health", { unix: world.socketPath } as any)).json()
    const { createServer } = await import("vite")
    // Vite treats port 0 as its default 5173. Reserve an OS-selected port,
    // release it, then bind strictly; a competitor wins by making us refuse.
    const reservation = createPortReservation()
    await new Promise<void>((done, fail) => { reservation.once("error", fail); reservation.listen(0, "127.0.0.1", done) })
    const port = (reservation.address() as { port: number }).port
    await new Promise<void>((done, fail) => reservation.close(error => error ? fail(error) : done()))
    const manifest: Manifest = { pid: process.pid, nonce: crypto.randomUUID(), url: "", socket: world.socketPath, scratch: world.root, evidence, buildId: health.buildId, daemonInstanceId: health.daemonInstanceId }
    server = await createServer({
      configFile: join(repo, "apps/desktop/vite.config.ts"),
      root: import.meta.dir,
      cacheDir: join(evidence, "vite-cache"),
      define: shellDefine(seeded === null ? undefined : "gardens"),
      server: { host: "127.0.0.1", port, strictPort: true, proxy: { "/v1": { target: { socketPath: world.socketPath, host: "tend.local", port: 0 } as any } }, fs: { allow: [repo] } },
      plugins: [{ name: "verification-doctor", configureServer(vite) { vite.middlewares.use("/__verify_tend", (_req, res) => { res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(manifest)) }) } }],
    })
    await server.listen()
    manifest.url = server.resolvedUrls.local[0]
    await json(join(evidence, "launch.json"), manifest)
    await json(join(evidence, "doctor.json"), await doctor(manifest))
    console.log(`Ready: ${manifest.url} (${manifest.buildId})`)
    if (mode === "serve") {
      console.log(`Doctor: ${process.execPath} ${join(import.meta.dir, "verify-tend.ts")} doctor ${join(evidence, "launch.json")}`)
      await new Promise<void>(resolve => { process.once("SIGINT", resolve); process.once("SIGTERM", resolve) })
      proof = { mode: "serve", driven: false }
    } else {
      const chromium = process.env.TEND_CHROMIUM
      assert.ok(chromium && isAbsolute(chromium) && await exists(chromium), "Set TEND_CHROMIUM to an already installed Chrome/Chromium executable.")
      proof = seeded === null ? await requests(manifest, chromium) : await gardens(manifest, chromium, seeded)
    }
  } catch (error) {
    failure = error
    await writeFile(join(evidence, "failure.txt"), String(error) + "\n" + ((error as Error).stack ?? ""))
  } finally {
    for (const cleanup of [() => server?.close(), () => closeWorlds?.()]) {
      try { await cleanup() } catch (error) { cleanupErrors.push(String(error)) }
    }
    const scratchRemoved = world ? !await exists(world.root) : true
    const socketRemoved = world ? !await exists(world.socketPath) : true
    if (!scratchRemoved || !socketRemoved) cleanupErrors.push("Scratch state or socket survived cleanup")
    await json(join(evidence, "cleanup.json"), { scratchRemoved, socketRemoved, errors: cleanupErrors })
  }
  await json(join(evidence, "result.json"), { status: !failure && !cleanupErrors.length ? "passed" : "failed", proof, cleanupErrors, failure: failure ? String(failure) : undefined })
  assert.ok(await exists(join(evidence, "result.json")), "Evidence survived cleanup")
  if (failure || cleanupErrors.length) throw new AggregateError([...(failure ? [failure] : []), ...cleanupErrors], `Verification failed; evidence: ${evidence}`)
  console.log(`PASS: ${evidence}`)
}

const [mode, manifestPath, procedure, input, extra] = Bun.argv.slice(2)
if ((mode === "run" || mode === "serve" || mode === "gardens") && !manifestPath) await run(mode)
else if (mode === "doctor" && manifestPath && !procedure) console.log(JSON.stringify(await doctor(JSON.parse(await readFile(manifestPath, "utf8"))), null, 2))
else if (mode === "call" && manifestPath && procedure && input && !extra) {
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"))
  await doctor(manifest)
  console.log(JSON.stringify(await cli(manifest, procedure, JSON.parse(input)), null, 2))
} else throw new Error("Usage: verify-tend.ts run | serve | gardens | doctor /absolute/path/to/launch.json | call /absolute/path/to/launch.json procedure input-json")
