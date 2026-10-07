import assert from "node:assert/strict"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import { chromium } from "playwright"

const repo = resolve(import.meta.dir, "../../../..")
const [manifestPath, fixturePath] = process.argv.slice(2)
assert.ok(manifestPath && fixturePath, "Pass the owned verify-tend manifest and Day fixture receipt")
const manifest = JSON.parse(await readFile(manifestPath, "utf8"))
const fixture = JSON.parse(await readFile(fixturePath, "utf8"))
assert.equal(fixture.stationId, "day")
const evidence = join(manifest.evidence, "goals", crypto.randomUUID().slice(0, 8))
await mkdir(evidence, { recursive: true })
const json = (name: string, value: unknown) => writeFile(join(evidence, name), JSON.stringify(value, (key, item) => key === "token" ? "<isolated credential omitted>" : item, 2) + "\n")
const helper = join(repo, ".agents/skills/verify-tend/helpers/verify-tend.ts")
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
const call = (name: string, input: object = {}) => invoke(["call", manifestPath, name, JSON.stringify(input)])
const source = () => readFile(fixture.statePath, "utf8").then(JSON.parse)
const document = () => readFile(join(manifest.scratch, "state/state-document.json"), "utf8").then(JSON.parse)
const target = { station: "day", board: "today" }
const board = async () => (await call("board.read", target)).boards.today
const bound = (value: any) => value.shapes.find((shape: any) => shape.id === "today-goals")
const note = (value: any) => value.shapes.find((shape: any) => shape.id === "goals-proof-note")
const geometry = (shape: any) => ({ id: shape.id, kind: shape.kind, x: shape.x, y: shape.y, w: shape.w, h: shape.h })
async function until<T>(what: string, read: () => Promise<T | undefined>) {
  const deadline = Date.now() + 15000
  for (;;) {
    const found = await read()
    if (found !== undefined) return found
    assert.ok(Date.now() < deadline, `Timed out waiting for ${what}`)
    await Bun.sleep(25)
  }
}
await invoke(["doctor", manifestPath])
const initialDocument = await document()
const day = initialDocument.stations.find((station: any) => station.id === "day")
const assistants = day.sessions.filter((session: any) => session.refs?.some((ref: any) => ref.kind === "day-assistant"))
assert.equal(assistants.length, 1, "The continuity fixture supplies exactly one inherited fake assistant")
assert.equal(assistants[0].run.program, "fake-agent")
if (assistants[0].alive) await call("sessions.rest", { id: assistants[0].id })
const rested = (await document()).stations.find((station: any) => station.id === "day").sessions.find((session: any) => session.id === assistants[0].id)
assert.equal(rested.alive, false)
await json("model-unavailable.json", { id: rested.id, program: rested.run.program, alive: rested.alive, representedBoundary: "The deterministic inherited agent process is stopped; no live provider outage is simulated" })
let goal = (await source()).goals.find((candidate: any) => candidate.line === "Original actual Goal")
if (goal === undefined) {
  await call("actions.day.createGoal", { line: "Original actual Goal" })
  goal = (await source()).goals.find((candidate: any) => candidate.line === "Original actual Goal")
}
assert.ok(goal)
const goalId = goal.id
await json("source-before.json", await source())
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined
const network: { url: string; body: string | null }[] = [], errors: string[] = [], external: string[] = []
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
    if (/^https?:/.test(request.url()) && new URL(request.url()).origin !== new URL(fixture.browserUrl).origin) external.push(request.url())
  })
  const capture = async (name: string) => {
    await page.screenshot({ path: join(evidence, `${name}.png`) })
    await writeFile(join(evidence, `${name}.aria.txt`), await page.locator("body").ariaSnapshot())
  }
  const openToday = async () => {
    await page.getByRole("button", { name: "Today", exact: true }).first().click()
    await page.locator("[data-day-page]:visible").waitFor()
  }
  const svg = page.locator('svg[data-board="today"]:visible')
  const layoutUI = async () => ({
    camera: await svg.getAttribute("viewBox"),
    selection: await svg.locator("[data-shape][data-selected]").evaluateAll(nodes => nodes.map(node => ({ id: node.getAttribute("data-shape"), selected: node.getAttribute("data-selected") }))),
    view: await page.locator("[data-board-view]:visible").boundingBox(),
  })
  const drag = async (x: number, y: number, dx: number, dy: number) => {
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + dx, y + dy, { steps: 16 })
    await page.mouse.up()
  }
  try {
    await page.goto(fixture.browserUrl)
    await openToday()
    await page.getByRole("button", { name: "Open board", exact: true }).click()
    await svg.waitFor()
    await svg.locator(`[data-goal="${goalId}"] [data-goal-line]`).getByText("Original actual Goal", { exact: true }).waitFor()
    assert.deepEqual(bound(await board()).source, { station: "day", view: "Goals" })
    const initialized = await board()
    if (note(initialized) === undefined) await call("board.patch", { ...target, expectedRevision: initialized.revision, ops: [{ op: "add", shape: { id: "goals-proof-note", kind: "text", x: 20, y: 520, text: "My annotation survives Goals updates" } }] })
    await svg.locator('[data-shape="goals-proof-note"]').waitFor()
    const beforeMove = await board()
    const frame = svg.locator('[data-shape="today-goals"] [data-view-frame]')
    const frameBox = await frame.boundingBox()
    assert.ok(frameBox)
    await page.mouse.click(frameBox.x + 2, frameBox.y + frameBox.height / 2)
    await svg.locator('[data-shape="today-goals"][data-selected]').waitFor()
    await drag(frameBox.x + 2, frameBox.y + frameBox.height / 2, 70, 35)
    const moved = await until("the physical frame move to commit", async () => {
      const value = await board()
      return bound(value).x !== bound(beforeMove).x || bound(value).y !== bound(beforeMove).y ? value : undefined
    })
    assert.equal(bound(moved).w, bound(beforeMove).w)
    assert.equal(bound(moved).h, bound(beforeMove).h)
    assert.deepEqual(note(moved), note(beforeMove))
    await svg.locator('[data-shape="today-goals"][data-selected]').waitFor()
    const handle = await svg.locator('[data-handle="se"]:not([data-hit])').boundingBox()
    assert.ok(handle)
    await drag(handle.x + handle.width / 2, handle.y + handle.height / 2, 80, 50)
    const arranged = await until("the physical resize to commit", async () => {
      const value = await board()
      return bound(value).w > bound(moved).w && bound(value).h > bound(moved).h ? value : undefined
    })
    assert.equal(bound(arranged).x, bound(moved).x)
    assert.equal(bound(arranged).y, bound(moved).y)
    assert.deepEqual(note(arranged), note(beforeMove))
    await json("board-before-gestures.json", beforeMove)
    await json("board-after-move.json", moved)
    await json("board-after-resize.json", arranged)
    await capture("01-actual-goals-custom-layout")
    await svg.locator(`[data-goal="${goalId}"]`).getByRole("button", { name: "Edit Goal", exact: true }).click()
    const input = page.getByRole("textbox", { name: "Goal", exact: true })
    await input.fill("Unsent actual Goals draft")
    const inputNode = await input.elementHandle()
    const layoutBeforeSource = await layoutUI()
    const boardBeforeSource = await board()
    const rpcCountBeforeSource = network.length
    await call("actions.day.reviseGoal", { id: goalId, line: "Refreshed source fact while editing" })
    await svg.locator(`[data-goal="${goalId}"] [data-goal-line]`).getByText("Refreshed source fact while editing", { exact: true }).waitFor()
    assert.equal(await input.inputValue(), "Unsent actual Goals draft")
    assert.equal(await input.evaluate((node, original) => node === original, inputNode), true)
    assert.equal(await input.evaluate(node => node === document.activeElement), true)
    assert.deepEqual(await layoutUI(), layoutBeforeSource)
    assert.deepEqual(await board(), boardBeforeSource)
    assert.equal(network.slice(rpcCountBeforeSource).some(request => request.url.endsWith("/v1/rpc/board.patch")), false)
    await json("source-refresh-layout-ui.json", { before: layoutBeforeSource, after: await layoutUI() })
    await capture("02-source-refresh-keeps-draft-focus")
    const sourceBeforeRefusal = await source()
    const invalidLine = "x".repeat(201)
    await input.fill(invalidLine)
    await page.getByRole("button", { name: "Save", exact: true }).click()
    await page.getByText("A Goal is one line of at most 200 characters, with nothing around it.", { exact: true }).waitFor()
    assert.equal(await input.inputValue(), invalidLine)
    assert.equal(await input.evaluate((node, original) => node === original, inputNode), true)
    assert.deepEqual((await source()).goals, sourceBeforeRefusal.goals)
    assert.deepEqual(await board(), boardBeforeSource)
    await capture("03-refusal-keeps-draft")
    const savedLine = "Saved from the actual Goals board registry"
    await input.fill(savedLine)
    await page.getByRole("button", { name: "Save", exact: true }).click()
    await input.waitFor({ state: "hidden" })
    await svg.locator(`[data-goal="${goalId}"] [data-goal-line]`).getByText(savedLine, { exact: true }).waitFor()
    const savedSource = await source()
    const savedDocument = await document()
    const savedDay = savedDocument.stations.find((station: any) => station.id === "day")
    const savedGoal = savedSource.goals.find((candidate: any) => candidate.id === goalId)
    assert.equal(savedGoal.line, savedLine)
    assert.equal(savedDay.draw.goals.find((candidate: any) => candidate.id === goalId).line, savedLine)
    assert.equal(savedDay.sessions.find((session: any) => session.id === rested.id).alive, false)
    assert.equal(savedDay.sessions.length, day.sessions.length)
    assert.deepEqual(await board(), boardBeforeSource)
    assert.deepEqual(note(await board()), note(beforeMove))
    await json("source-after.json", savedSource)
    await json("daemon-after.json", savedDocument)
    await json("board-after-save.json", await board())
    await capture("04-action-saved-model-resting")
    const customized = await board()
    const recoverSource = async (sourceBinding: { station: string; view: string }, placeholder: string, name: string) => {
      const before = await board()
      await call("board.patch", { ...target, expectedRevision: before.revision, ops: [{ op: "set", id: "today-goals", fields: { source: sourceBinding } }] })
      await page.getByText(placeholder, { exact: true }).waitFor()
      const missing = await board()
      assert.deepEqual(geometry(bound(missing)), geometry(bound(customized)))
      assert.deepEqual(note(missing), note(beforeMove))
      assert.deepEqual(bound(missing).source, sourceBinding)
      await json(`${name}-board.json`, missing)
      await capture(name)
      await call("board.patch", { ...target, expectedRevision: missing.revision, ops: [{ op: "set", id: "today-goals", fields: { source: { station: "day", view: "Goals" } } }] })
      await svg.locator(`[data-goal="${goalId}"] [data-goal-line]`).getByText(savedLine, { exact: true }).waitFor()
      assert.deepEqual(geometry(bound(await board())), geometry(bound(customized)))
      assert.deepEqual(note(await board()), note(beforeMove))
    }
    await recoverSource({ station: "missing-goals-source", view: "Goals" }, "View unavailable — station “missing-goals-source” is unavailable.", "05-source-unavailable")
    await recoverSource({ station: "day", view: "MissingGoals" }, "This station does not export board view “MissingGoals”.", "06-entry-unavailable")
    await capture("07-binding-recovered")
    const beforeReopen = await board()
    await openToday()
    await page.getByRole("button", { name: "Open board", exact: true }).click()
    await svg.waitFor()
    await svg.locator(`[data-goal="${goalId}"] [data-goal-line]`).getByText(savedLine, { exact: true }).waitFor()
    assert.deepEqual(await board(), beforeReopen)
    await json("board-after-reopen.json", await board())
    await capture("08-reopen-keeps-layout-note")
    const saves = network.filter(request => request.url.endsWith("/v1/rpc/actions.day.reviseGoal")).map(request => JSON.parse(request.body!))
    assert.ok(saves.some(input => input.id === goalId && input.line === invalidLine))
    assert.ok(saves.some(input => input.id === goalId && input.line === savedLine))
    assert.ok(network.some(request => request.url.endsWith("/v1/rpc/board.patch")), "Physical board input must issue real patches")
    assert.equal(network.some(request => /sessions\.(spawn|prompt|send|configure)/.test(request.url)), false)
    assert.deepEqual(errors, [])
    assert.deepEqual(external, [])
    await json("result.json", {
      status: "passed", actualDayGoalsRegistry: true, physicalMouseMoveResizeDurable: true,
      sourceRefreshKeepsInputNodeFocusDraftBoardLayoutSelectionCamera: true,
      refusedBoundRetainsDraftAndSource: true, authoredSaveVerifiedIndependently: true,
      unavailableSourceAndEntryPreserveBindingGeometryAndRecover: true, reopenedArrangementAndAnnotationPreserved: true,
      inheritedFakeModelRestingThroughout: true, browserModelSpawnPromptSendCalls: 0,
      limits: ["Production desktop renderer; native Tauri shell and physical touch/Pencil not covered", "Rested deterministic fake transport represents model unavailable, not a live-provider outage", "No draft preservation claim across compatible renderer replacement", "Restart durability is proved by the separate actual Day Goals acceptance test", "reviseGoal has no expectedRevision guard; no stale-write refusal claim", "No measured performance budget"],
    })
  } catch (error) { await capture("failure"); throw error }
  finally { await context.tracing.stop({ path: join(evidence, "trace.zip") }); await context.close() }
} catch (error) { failure = error; await json("result.json", { status: "failed", failure: String(error) }) }
finally {
  await browser?.close()
  await json("browser-requests.json", network)
  await json("browser-errors.json", { errors, external })
  await json("browser-cleanup.json", { closed: true, sharedDaemonAndServerRemainOwnedByBootstrap: true })
}
if (failure) throw failure
console.log(`PASS: ${evidence}`)
