import assert from "node:assert/strict"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import { createServer as reservePort } from "node:net"
import { chromium } from "playwright"
import { createServer } from "vite"

const repo = resolve(import.meta.dir, "../../..")
const manifestPath = process.argv[2]
assert.ok(manifestPath, "Pass the live verify-tend serve manifest")
const manifest = JSON.parse(await readFile(manifestPath, "utf8"))
const helper = join(repo, ".agents/skills/verify-tend/helpers/verify-tend.ts")
const evidence = join(manifest.evidence, "live-view")
await mkdir(evidence, { recursive: true })
const json = (name: string, value: unknown) => writeFile(join(evidence, name), JSON.stringify(value, null, 2) + "\n")
async function invoke(args: string[]) {
  const environment = { ...process.env }
  delete environment.TEND_SESSION_TOKEN
  const command = [process.execPath, helper, ...args]
  const child = Bun.spawn(command, { env: environment, stdout: "pipe", stderr: "pipe" })
  const timer = setTimeout(() => child.kill("SIGTERM"), 15000)
  try {
    const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited])
    await json(`invocation-${crypto.randomUUID()}.json`, { command, stdout, stderr, code })
    assert.equal(code, 0, stderr)
    return JSON.parse(stdout)
  } finally { clearTimeout(timer) }
}
const call = (name: string, input: object) => invoke(["call", manifestPath, name, JSON.stringify(input)])
await invoke(["doctor", manifestPath])
const sourceDirectory = join(manifest.scratch, "live-view-source")
const factsPath = join(manifest.scratch, "live-view-facts.json")
await mkdir(sourceDirectory)
await writeFile(factsPath, JSON.stringify({ line: "Original source", version: 1 }))
await writeFile(join(sourceDirectory, "tend.station.ts"), `
import { defineStation, local } from 'tend'
import { tmux } from 'tend/terminals'
const factsPath = ${JSON.stringify(factsPath)}
const read = () => Bun.file(factsPath).json()
async function save(tend, line) {
  const facts = await read()
  const next = { line, version: facts.version + 1 }
  await Bun.write(factsPath, JSON.stringify(next))
  await tend.draw(next)
  return next
}
export default defineStation({ id: 'live-proof', title: 'Live proof', machine: local({ terminal: tmux() }),
  loop: { every: '5m', async run(tend) { await tend.draw(await read()) } },
  actions: {
    initialize: { description: 'Initialize the isolated proof board.', input: {}, async run(tend) {
      await tend.board.patch({ station: 'live-proof', board: 'layout', create: true, expectedRevision: 0,
        ops: [{ op: 'add', shape: { id: 'bound', kind: 'view', x: 20, y: 30, w: 480, h: 280, source: { station: 'live-proof', view: 'Proof' } } }] })
      return {}
    } },
    refresh: { description: 'Publish a deterministic source update.', input: { line: 'string' }, async run(tend, input) { return save(tend, input.line) } },
    save: { description: 'Save the isolated source fact.', input: { line: 'string' }, async run(tend, input) {
      if (input.line === 'refuse') throw new Error('Fixture refused this edit')
      return save(tend, input.line)
    } },
  }
})
`)
await writeFile(join(sourceDirectory, "tend.view.tsx"), `
import { useState } from 'react'
import type { BoardViews, DeskProps, RegionProps, StationPresenter } from 'tend/kit'
type Facts = { line: string; version: number }
export const present: StationPresenter<Facts> = () => ({ navigation: { label: 'Proof', rows: [{ id: 'layout', title: 'Live layout', target: { desk: 'layout' } }] } })
export default function Region({ stage }: RegionProps) { return <button onClick={() => stage.open('layout')}>Open live layout</button> }
export function Desk({ Boards }: DeskProps) { return <div className="flex h-full min-h-0 flex-col">{Boards ? <Boards address={{ station: 'live-proof' }} boardId="layout" /> : <p>Board unavailable</p>}</div> }
function Proof({ draw, dispatch }: RegionProps<Facts>) {
  const [draft, setDraft] = useState(draw?.line ?? '')
  const [outcome, setOutcome] = useState('')
  return <div className="p-4">
    <p>Observed: {draw?.line} · version {draw?.version}</p>
    <label>Live draft<input aria-label="Live draft" className="block border border-line p-2" value={draft} onChange={e => setDraft(e.target.value)} /></label>
    <button className="mt-3 border border-line p-2" onClick={async () => {
      try { await dispatch('save', { line: draft }); setOutcome('Saved') }
      catch (error) { setOutcome(error instanceof Error ? error.message : 'Refused') }
    }}>Save live draft</button>
    <p role="status">{outcome}</p>
  </div>
}
export const boardViews = { Proof } satisfies BoardViews<Facts>
`)
const receipt = await call("stations.load", { requestId: crypto.randomUUID(), source: { machine: "local", directory: sourceDirectory }, destinationName: "live-proof", operation: { kind: "create" } })
await json("load-receipt.json", receipt)
assert.equal(receipt.viewStatus, "built")
await call("actions.live-proof.initialize", {})
const target = { station: "live-proof", board: "layout" }
const before = await call("board.read", target)
await json("board-before.json", before)
const reservation = reservePort()
await new Promise<void>((resolve, reject) => { reservation.once("error", reject); reservation.listen(0, "127.0.0.1", resolve) })
const port = (reservation.address() as { port: number }).port
await new Promise<void>((resolve, reject) => reservation.close(error => error ? reject(error) : resolve()))
const server = await createServer({
  configFile: join(repo, "apps/desktop/vite.config.ts"), root: import.meta.dir, cacheDir: join(evidence, "vite-cache"),
  server: { host: "127.0.0.1", port, strictPort: true, proxy: { "/v1": { target: { socketPath: manifest.socket, host: "tend.local", port: 0 } } }, fs: { allow: [repo] } },
})
await server.listen()
const browserUrl = new URL("live-view-browser.html", server.resolvedUrls!.local[0]).href
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined
const network: object[] = [], errors: string[] = [], external: string[] = []
let failure: unknown
try {
  browser = await chromium.launch({ executablePath: process.env.TEND_CHROMIUM ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" })
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  await context.tracing.start({ screenshots: true, snapshots: true, sources: true })
  const page = await context.newPage()
  page.setDefaultTimeout(20000)
  page.on("pageerror", error => errors.push(error.message))
  page.on("request", request => {
    if (request.url().includes("/v1/rpc/")) network.push({ url: request.url(), body: request.postData() })
    if (/^https?:/.test(request.url()) && new URL(request.url()).origin !== new URL(browserUrl).origin) external.push(request.url())
  })
  const capture = async (name: string) => {
    await page.screenshot({ path: join(evidence, `${name}.png`) })
    await writeFile(join(evidence, `${name}.aria.txt`), await page.locator("body").ariaSnapshot())
  }
  try {
    await page.goto(browserUrl)
    await page.getByRole("button", { name: "Live proof", exact: true }).click()
    await page.getByRole("button", { name: "Open live layout", exact: true }).click()
    const input = page.getByRole("textbox", { name: "Live draft", exact: true })
    await input.waitFor()
    await capture("01-compiled-view")
    const original = await input.elementHandle()
    await input.fill("Unsent local draft")
    const geometry = await page.locator('[data-board-view]').boundingBox()
    await call("actions.live-proof.refresh", { line: "Refreshed source" })
    await page.getByText("Observed: Refreshed source · version 2", { exact: true }).waitFor()
    assert.equal(await input.inputValue(), "Unsent local draft")
    assert.equal(await input.evaluate((node, previous) => node === previous, original), true)
    assert.equal(await input.evaluate(node => document.activeElement === node), true)
    assert.deepEqual(await page.locator('[data-board-view]').boundingBox(), geometry)
    assert.deepEqual(await call("board.read", target), before)
    await capture("02-refresh-draft-retained")
    await input.fill("refuse")
    await page.getByRole("button", { name: "Save live draft", exact: true }).click()
    await page.getByText("Fixture refused this edit", { exact: true }).waitFor()
    assert.equal(await input.inputValue(), "refuse")
    assert.equal(JSON.parse(await readFile(factsPath, "utf8")).line, "Refreshed source")
    await capture("03-action-refused")
    await input.fill("Saved through compiled view")
    await page.getByRole("button", { name: "Save live draft", exact: true }).click()
    await page.getByText("Observed: Saved through compiled view · version 3", { exact: true }).waitFor()
    await capture("04-action-saved")
    const after = await call("board.read", target)
    const source = JSON.parse(await readFile(factsPath, "utf8"))
    const document = JSON.parse(await readFile(join(manifest.scratch, "state/state-document.json"), "utf8"))
    assert.equal(source.line, "Saved through compiled view")
    assert.deepEqual(document.stations.find((station: any) => station.id === "live-proof").draw, source)
    assert.deepEqual(after, before)
    await json("source-after.json", source)
    await json("state-after.json", document)
    await json("board-after.json", after)
    assert.ok(network.some((request: any) => request.url.endsWith("/v1/rpc/actions.live-proof.save") && JSON.parse(request.body).line === source.line))
    assert.equal(network.some((request: any) => /sessions\.(spawn|prompt)|board\.patch/.test(request.url)), false)
    assert.deepEqual(errors, [])
    assert.deepEqual(external, [])
    await json("result.json", { status: "passed", compiledRegistry: true, sourceRefreshRetainedNodeFocusDraftGeometry: true, refusedActionRetainedDraft: true, durableAction: true, boardUnchanged: true, modelConfigured: false, modelCalls: 0, limits: ["Generic fixture, not Day Goals", "Native shell and mobile not covered", "Restart persistence proved separately by acceptance test", "No performance budget or resize gesture claim"] })
  } catch (error) { await capture("failure"); throw error }
  finally { await context.tracing.stop({ path: join(evidence, "trace.zip") }); await context.close() }
} catch (error) { failure = error; await json("result.json", { status: "failed", failure: String(error) }) }
finally {
  try { await browser?.close() } finally { await server.close() }
  await json("browser-requests.json", network)
  await json("browser-errors.json", { errors, external })
  await json("browser-cleanup.json", { closed: true, fixtureServerClosed: true })
}
if (failure) throw failure
console.log(`PASS: ${evidence}`)
