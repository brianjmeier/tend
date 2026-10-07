import assert from "node:assert/strict"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import { createServer as reservePort } from "node:net"
import { chromium } from "playwright"
import { createServer } from "vite"

const repo = resolve(import.meta.dir, "../../../..")
const manifestPath = process.argv[2]
assert.ok(manifestPath, "Pass the live verify-tend serve manifest")
const manifest = JSON.parse(await readFile(manifestPath, "utf8"))
const helper = join(repo, ".agents/skills/verify-tend/helpers/verify-tend.ts")
const evidence = join(manifest.evidence, "isolated-board")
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
const sourceDirectory = join(manifest.scratch, "isolated-board-source")
const factsPath = join(manifest.scratch, "isolated-board-facts.json")
await mkdir(sourceDirectory, { recursive: true })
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
export default defineStation({ id: 'isolated-proof', title: 'Isolated proof', machine: local({ terminal: tmux() }),
  loop: { every: '5m', async run(tend) { await tend.draw(await read()) } },
  actions: {
    initialize: { description: 'Initialize the isolated proof board.', input: {}, async run(tend) {
      await tend.board.patch({ station: 'isolated-proof', board: 'layout', create: true, expectedRevision: 0,
        ops: [{ op: 'add', shape: { id: 'bound', kind: 'view', x: 20, y: 30, w: 340, h: 460, source: { station: 'isolated-proof', view: 'Proof' } } }] })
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
export const present: StationPresenter<Facts> = () => ({ navigation: { label: 'Proof', rows: [{ id: 'layout', title: 'Isolated layout', target: { desk: 'layout' } }] } })
export default function Region({ stage }: RegionProps) { return <button onClick={() => stage.open('layout')}>Open live layout</button> }
export function Desk({ Boards }: DeskProps) { return <div className="flex h-full min-h-0 flex-col">{Boards ? <Boards address={{ station: 'isolated-proof' }} boardId="layout" focus={null} /> : <p>Board unavailable</p>}</div> }
if (typeof window !== 'undefined') {
  if (window === window.parent) throw new Error('Authored module executed in privileged parent')
  Reflect.set(globalThis, 'isolatedAuthoredProof', true)
}
function Proof({ draw, dispatch, stage }: RegionProps<Facts>) {
  const [draft, setDraft] = useState(draw?.line ?? '')
  const [outcome, setOutcome] = useState('')
  return <div className="h-full overflow-auto whitespace-normal break-words p-3">
    <p>Observed: {draw?.line} · version {draw?.version}</p>
    <label>Isolated draft<input aria-label="Isolated draft" className="block min-h-11 w-full border border-line bg-card p-2 text-ink" style={{ fontSize: 16 }} value={draft} onChange={e => setDraft(e.target.value)} /></label>
    <button className="mt-3 min-h-11 border border-line bg-card px-3 py-2 text-ink" onClick={async () => {
      try { await dispatch('save', { line: draft }); setOutcome('Saved') }
      catch (error) { setOutcome(error instanceof Error ? error.message : 'Refused') }
    }}>Save isolated draft</button>
    <p role="status">{outcome}</p>
    <label>Choice<select aria-label="Isolated choice" className="block min-h-11 w-full border border-line bg-card p-2 text-ink" style={{fontSize:16}}><option>First</option><option>Second</option></select></label>
    <button className="mt-3 min-h-11 border border-line bg-card p-2 text-ink" onClick={() => stage.open('details','beside')}>Open source details</button>
    {Array.from({length:12},(_,id)=><p key={id}>Scrollable source row {id+1}</p>)}
  </div>
}
export const boardViews = { Proof } satisfies BoardViews<Facts>
`)
const priorReceipt = await readFile(join(evidence,"load-receipt.json"),"utf8").then(JSON.parse).catch(()=>null)
const receipt = await call("stations.load", { requestId: crypto.randomUUID(), source: { machine: "local", directory: sourceDirectory }, destinationName: "isolated-proof", operation: priorReceipt === null ? { kind: "create" } : {kind:"replace",expectedStationId:priorReceipt.stationId,expectedSourceDigest:priorReceipt.sourceDigest}, ...(priorReceipt === null ? {} : {change:{subject:"Refine isolated mobile proof fixture",body:"Why: exercise current isolated host controls and wrapping. Tested: scoped renderer tests and browser recipe."}}) })
await json("load-receipt.json", receipt)
assert.equal(receipt.viewStatus, "built")
if (priorReceipt === null) await call("actions.isolated-proof.initialize", {})
const target = { station: "isolated-proof", board: "layout" }
if (priorReceipt !== null) {
  const existing = await call("board.read", target)
  await call("board.patch", { ...target, expectedRevision: existing.boards.layout.revision, ops: [
    { op: "set", id: "bound", fields: { x: 20, y: 30, w: 340, h: 460, source: { station: "isolated-proof", view: "Proof" } } },
    { op: "select", ids: [] },
  ] })
}
const before = await call("board.read", target)
await json("board-before.json", before)
const reservation = reservePort()
await new Promise<void>((resolve, reject) => { reservation.once("error", reject); reservation.listen(0, "127.0.0.1", resolve) })
const port = (reservation.address() as { port: number }).port
await new Promise<void>((resolve, reject) => reservation.close(error => error ? reject(error) : resolve()))
const server = await createServer({
  configFile: join(repo, "apps/desktop/vite.config.ts"), root: repo, cacheDir: join(evidence, "vite-cache"),
  server: { host: "127.0.0.1", port, strictPort: true, cors: true, proxy: { "/v1": { target: { socketPath: manifest.socket, host: "tend.local", port: 0 } } }, fs: { allow: [repo] } },
})
await server.listen()
const browserUrl = new URL("backlog/tendy-companion/implementation/mobile/isolated-board-browser.html", server.resolvedUrls!.local[0]).href
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined
const network: object[] = [], errors: string[] = [], external: string[] = []
let failure: unknown
try {
  browser = await chromium.launch({ executablePath: process.env.TEND_CHROMIUM ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" })
  const context = await browser.newContext({ viewport: { width: 393, height: 852 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 })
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
    await page.getByRole("button", { name: "Isolated proof", exact: true }).click()
    await page.frameLocator('iframe[title="Isolated proof isolated view"]').getByRole("button", { name: "Open live layout", exact: true }).click()
    const frameLocator = page.frameLocator('iframe[title="Isolated proof — Proof isolated board view"]')
    const input = frameLocator.getByRole("textbox", { name: "Isolated draft", exact: true })
    await input.waitFor()
    await page.getByRole('button',{name:'Zoom to 100%',exact:true}).click()
    await input.tap()
    await page.getByRole('toolbar',{name:'Tools',exact:true}).waitFor({state:'hidden'})
    await capture("01-phone-compiled-view")
    assert.equal(await input.evaluate(node => getComputedStyle(node).fontSize), "16px")
    const button = frameLocator.getByRole("button", { name: "Save isolated draft", exact: true })
    assert.ok((await button.boundingBox())!.height >= 44)
    assert.equal(await page.evaluate(() => Reflect.get(globalThis, 'isolatedAuthoredProof')), undefined)
    const selectedFrame = await input.evaluate(() => { try { return parent.document.title } catch(error) { return error instanceof DOMException ? error.name : String(error) } })
    assert.equal(selectedFrame, 'SecurityError')
    await frameLocator.getByRole('combobox', {name:'Isolated choice'}).selectOption('Second')
    const svg = page.locator('svg[data-board="layout"]')
    const transform = await svg.locator('g').first().getAttribute('transform')
    await input.press('Control+A')
    await input.press('Backspace')
    assert.deepEqual(await call('board.read',target),before)
    assert.equal(await svg.locator('g').first().getAttribute('transform'),transform)
    const original = await input.elementHandle()
    await input.fill("Unsent local draft")
    const geometry = await page.locator('[data-board-view]').boundingBox()
    await call("actions.isolated-proof.refresh", { line: "Refreshed source" })
    await frameLocator.getByText("Observed: Refreshed source · version 2", { exact: true }).waitFor()
    assert.equal(await input.inputValue(), "Unsent local draft")
    assert.equal(await input.evaluate((node, previous) => node === previous, original), true)
    assert.equal(await input.evaluate(node => document.activeElement === node), true)
    assert.deepEqual(await page.locator('[data-board-view]').boundingBox(), geometry)
    assert.deepEqual(await call("board.read", target), before)
    await capture("02-refresh-draft-retained")
    await input.fill("refuse")
    await frameLocator.getByRole("button", { name: "Save isolated draft", exact: true }).click()
    await frameLocator.getByText("Fixture refused this edit", { exact: true }).waitFor()
    assert.equal(await input.inputValue(), "refuse")
    assert.equal(JSON.parse(await readFile(factsPath, "utf8")).line, "Refreshed source")
    await capture("03-action-refused")
    await input.fill("Saved through compiled view")
    await frameLocator.getByRole("button", { name: "Save isolated draft", exact: true }).click()
    await frameLocator.getByText("Observed: Saved through compiled view · version 3", { exact: true }).waitFor()
    await capture("04-action-saved")
    const boardGeometryBeforeScroll = await page.locator('[data-board-view]').boundingBox()
    const scrollArea = frameLocator.locator('.overflow-auto')
    const scrollBefore = await scrollArea.evaluate(node=>node.scrollTop)
    await frameLocator.getByRole('combobox',{name:'Isolated choice'}).hover()
    await page.mouse.wheel(0,180)
    await page.waitForTimeout(100)
    const scrollAfter = await scrollArea.evaluate(node=>node.scrollTop)
    assert.ok(scrollAfter>scrollBefore, 'The authored content actually scrolls')
    await json('isolated-scroll.json',{before:scrollBefore,after:scrollAfter})
    assert.deepEqual(await call('board.read',target),before)
    assert.deepEqual(await page.locator('[data-board-view]').boundingBox(),boardGeometryBeforeScroll)
    await capture("04b-scroll-isolated-content")
    await input.scrollIntoViewIfNeeded()
    await input.focus()
    await input.press('Escape')
    assert.equal(await page.locator('svg[data-board="layout"]').evaluate(node=>document.activeElement===node),true)
    await page.getByRole('toolbar',{name:'Tools',exact:true}).waitFor()
    assert.equal(await input.inputValue(),'Saved through compiled view')
    await page.setViewportSize({width:820,height:1180})
    await input.waitFor()
    await capture("05-tablet-view")
    await input.evaluate(node=>{document.documentElement.style.zoom='1.25'; node.focus()})
    await capture("06-tablet-text-enlarged")
    assert.equal(await input.inputValue(),'Saved through compiled view')
    await page.setViewportSize({width:393,height:500})
    await input.focus()
    await input.scrollIntoViewIfNeeded()
    await capture("07-reduced-viewport-keyboard-proxy")
    assert.equal(await input.inputValue(),'Saved through compiled view')
    const after = await call("board.read", target)
    const source = JSON.parse(await readFile(factsPath, "utf8"))
    const document = JSON.parse(await readFile(join(manifest.scratch, "state/state-document.json"), "utf8"))
    assert.equal(source.line, "Saved through compiled view")
    assert.deepEqual(document.stations.find((station: any) => station.id === "isolated-proof").draw, source)
    assert.deepEqual(after, before)
    await page.setViewportSize({width:393,height:852})
    await page.waitForTimeout(250)
    await page.getByRole('button',{name:'Zoom to 100%',exact:true}).click()
    const border = await page.locator('[data-shape="bound"] [data-view-frame]').boundingBox()
    assert.ok(border)
    await page.mouse.click(border.x+2,border.y+border.height/2)
    const handle = page.locator('[data-handle="se"]').last()
    await handle.waitFor()
    const handleBox = await handle.boundingBox()
    assert.ok(handleBox)
    await page.evaluate(() => {
      Reflect.set(globalThis,'observedTouchPointers',[])
      for(const kind of ['pointerdown','pointermove','pointerup','pointercancel'])document.addEventListener(kind,event=>{
        const target=event.target as Element
        Reflect.get(globalThis,'observedTouchPointers').push({kind,pointerType:(event as PointerEvent).pointerType,x:(event as PointerEvent).clientX,y:(event as PointerEvent).clientY,target:target.tagName,handle:target.getAttribute('data-handle')})
      },true)
    })
    const touch = await context.newCDPSession(page)
    const x = handleBox.x+handleBox.width+4, y=handleBox.y+handleBox.height+4
    await json('touch-hit-targets.json',await page.evaluate(({x,y})=>document.elementsFromPoint(x,y).map(element=>({tag:element.tagName,attributes:[...element.attributes].map(a=>[a.name,a.value])})),{x,y}))
    await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y,radiusX:1,radiusY:1,force:1}]})
    await page.waitForTimeout(50)
    await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x+20,y:y+20,radiusX:1,radiusY:1,force:1}]})
    await page.waitForTimeout(50)
    await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
    await touch.detach()
    await json('touch-pointer-events.json',await page.evaluate(()=>Reflect.get(globalThis,'observedTouchPointers')))
    let resized = await call('board.read',target)
    for(let turn=0;turn<20 && resized.boards.layout.shapes[0].w===after.boards.layout.shapes[0].w;turn++) {
      await page.waitForTimeout(50)
      resized = await call('board.read',target)
    }
    assert.ok(resized.boards.layout.revision>after.boards.layout.revision)
    assert.ok(resized.boards.layout.shapes[0].w>after.boards.layout.shapes[0].w)
    assert.equal(await input.inputValue(),'Saved through compiled view')
    await json('board-after-touch-resize.json',resized)
    await capture('08-touch-resize-frame')
    const placement = ({x,y,w,h}:any) => ({x,y,w,h})
    const preserved = placement(resized.boards.layout.shapes[0])
    await call('board.patch',{...target,expectedRevision:resized.boards.layout.revision,ops:[{op:'set',id:'bound',fields:{source:{station:'isolated-proof',view:'Absent'}}}]})
    await page.getByRole('status').filter({hasText:'does not export board view “Absent”'}).waitFor()
    const missing = await call('board.read',target)
    assert.deepEqual(placement(missing.boards.layout.shapes[0]),preserved)
    assert.deepEqual(missing.boards.layout.selection,resized.boards.layout.selection)
    await capture('09-missing-entry-retains-frame-placement')
    await call('board.patch',{...target,expectedRevision:missing.boards.layout.revision,ops:[{op:'set',id:'bound',fields:{source:{station:'isolated-proof',view:'Proof'}}}]})
    await input.waitFor()
    assert.equal(await input.inputValue(),'Saved through compiled view')
    const recovered = await call('board.read',target)
    assert.deepEqual(placement(recovered.boards.layout.shapes[0]),preserved)
    assert.deepEqual(recovered.boards.layout.selection,resized.boards.layout.selection)
    await json('board-after-missing-recovery.json',recovered)
    await capture('10-missing-entry-recovered')
    await json("source-after.json", source)
    await json("state-after.json", document)
    await json("board-after.json", after)
    assert.ok(network.some((request: any) => request.url.endsWith("/v1/rpc/actions.isolated-proof.save") && JSON.parse(request.body).line === source.line))
    assert.equal(network.some((request: any) => /sessions\.(spawn|prompt)/.test(request.url)), false)
    assert.deepEqual(errors, [])
    assert.deepEqual(external, [])
    await json("result.json", { status: "passed", compiledRegistry: true, isolatedOrigin: true, fullTendAppDeskBridge: true, phoneTabletBrowser: true, touchFrameResize: true, actual100PercentControls: true, focusedToolsClearanceAndReturn: true, namedEntryRecoveryPlacementSelection: true, isolatedScrollPreservesCanvas: true, sourceSelectionActionNoParentImport: true, sourceRefreshRetainedNodeFocusDraftGeometry: true, refusedActionRetainedDraft: true, durableAction: true, boardUnchanged: true, modelConfigured: false, modelCalls: 0, limits: ["Phone/tablet browser emulation; no packaged shell or physical device", "Viewport reduction simulates keyboard occlusion; no OS keyboard proof", "Frame CSS zoom125% exercises enlargement; no OS font-size or native accessibility claim", "Generic fixture, not Day Goals", "Restart persistence proved separately; drafts intentionally ephemeral across renderer restart", "Frame selection uses mouse; resize uses native browser touch in the44pxouterhitarea; no complete touch selection or physical touch claim", "No performance budget claim"] })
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
