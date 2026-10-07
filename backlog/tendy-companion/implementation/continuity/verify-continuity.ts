import assert from "node:assert/strict"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import { chromium } from "playwright"

const repo = resolve(import.meta.dir, "../../../..")
const [manifestPath, fixturePath] = process.argv.slice(2)
assert.ok(manifestPath && fixturePath, "Pass the owned verify-tend launch manifest and Day fixture receipt")
const manifest = JSON.parse(await readFile(manifestPath, "utf8"))
const fixture = JSON.parse(await readFile(fixturePath, "utf8"))
assert.equal(fixture.stationId, "day")
assert.ok(fixture.browserUrl, "The Day proof bootstrap must supply its desktop browser URL")
const evidence = join(manifest.evidence, "continuity")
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
const document = () => readFile(join(manifest.scratch, "state/state-document.json"), "utf8").then(JSON.parse)
const day = async () => (await document()).stations.find((station: any) => station.id === "day")
const inherited = async (id: string) => {
  const session = (await day()).sessions.find((session: any) => session.id === id)
  assert.ok(session, "The inherited Day session must remain in its original station")
  return session
}
async function until<T>(what: string, read: () => Promise<T | undefined>): Promise<T> {
  const deadline = Date.now() + 15000
  for (;;) {
    const found = await read()
    if (found !== undefined) return found
    assert.ok(Date.now() < deadline, `Timed out waiting for ${what}`)
    await Bun.sleep(25)
  }
}
await invoke(["doctor", manifestPath])
const beforeExplicitOpen = await day()
let id: string
let resumedPreparation = false
if (beforeExplicitOpen.sessions.length === 0) {
  await json("before-explicit-open.json", beforeExplicitOpen)
  const answer = await call("actions.day.openAssistant")
  id = answer.id
  await json("seed-session.json", { id })
} else {
  const original = JSON.parse(await readFile(join(evidence, "before-explicit-open.json"), "utf8"))
  assert.equal(original.sessions.length, 0, "Loading Day must not create an assistant")
  assert.equal(beforeExplicitOpen.sessions.length, 1, "A retry may resume only its single prepared fixture")
  const prepared = beforeExplicitOpen.sessions[0]
  assert.equal(prepared.run.draft, "Keep my unsent inherited words")
  assert.equal(prepared.run.boards.continuity.shapes[0].text, "Preserve my conversation board")
  assert.equal(await readFile(fixture.memoryPath, "utf8"), "Preserve the inherited assistant's authored memory.")
  id = prepared.id
  resumedPreparation = true
  await json("seed-session.json", { id, resumedPreparation: true })
}
assert.equal(typeof id, "string")
if (!resumedPreparation) {
  await call("sessions.configure", { id, setting: "model", value: "fake-2" })
  await call("sessions.prompt", { id, message: "Preserve this inherited conversation history", recall: null })
}
await until("the seeded history", async () => {
  const answer = await call("sessions.transcript", { id })
  return JSON.stringify(answer).includes("Preserve this inherited conversation history") ? answer : undefined
})
if (!resumedPreparation) await call("sessions.draft", { id, draft: "Keep my unsent inherited words" })
if (!(await inherited(id)).run.boards?.continuity) await call("board.patch", { session: id, board: "continuity", create: true, expectedRevision: 0, ops: [{ op: "add", shape: { id: "kept", kind: "rect", x: 25, y: 40, w: 180, h: 90, text: "Preserve my conversation board" } }] })
const held = await inherited(id)
const scopedRead = async (name: string, input: object = {}) => {
  const response = await fetch(`http://tend.local/v1/rpc/${name}`, {
    unix: manifest.socket, method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${held.token}` },
    body: JSON.stringify(input),
  })
  assert.equal(response.status, 200)
  return response.json()
}
if (!resumedPreparation) {
  const memoryResponse = await fetch("http://tend.local/v1/rpc/actions.day.remember", {
    unix: manifest.socket, method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${held.token}` },
    body: JSON.stringify({ text: "Preserve the inherited assistant's authored memory." }),
  })
  assert.equal(memoryResponse.status, 200, await memoryResponse.text())
}
const memoryBefore = await readFile(fixture.memoryPath, "utf8")
const stableSession = (session: any) => ({
  id: session.id, displayName: session.displayName, refs: session.refs, machine: session.machine,
  terminal: session.terminal, parentId: session.parentId, launch: session.launch,
  run: {
    kind: session.run.kind, program: session.run.program, stateDir: session.run.stateDir,
    files: session.run.files, skills: session.run.skills, configured: session.run.configured,
    draft: session.run.draft, boards: session.run.boards, archivedBoards: session.run.archivedBoards,
    resume: session.run.resume, sessionFile: session.run.sessionFile,
  },
})
const sessionBefore = stableSession(await inherited(id))
const historyBefore = await call("sessions.transcript", { id })
const boardBefore = await call("board.read", { session: id, board: "continuity" })
const grantPath = join(manifest.scratch, "state/session-grants.json")
const readGrants = async () => {
  try { return JSON.parse(await readFile(grantPath, "utf8")) }
  catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return null; throw error }
}
const grantsBefore = await readGrants()
const toolsBefore = await scopedRead("tools")
assert.ok(JSON.stringify(toolsBefore).includes("actions.day.recall"), "Inherited assistant retains its authored memory reach")
assert.ok(JSON.stringify(toolsBefore).includes("board.patch"), "Inherited assistant retains its authored board reach")
await json("session-before.json", sessionBefore)
await json("history-before.json", historyBefore)
await json("board-before.json", boardBefore)
await json("grants-before.json", grantsBefore)
await json("tools-before.json", toolsBefore)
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
  const assertDraft = async () => {
    const composer = page.getByRole("textbox", { name: "Message", exact: true })
    await composer.waitFor()
    assert.equal(await composer.inputValue(), "Keep my unsent inherited words")
    await page.getByText("Preserve this inherited conversation history", { exact: true }).first().waitFor()
  }
  try {
    await page.goto(fixture.browserUrl)
    await openToday()
    await capture("01-inherited-today")
    await page.getByRole("button", { name: "Context menu", exact: true }).click()
    await page.getByRole("menuitem", { name: "Talk to Tendy", exact: true }).click()
    await assertDraft()
    await capture("02-menu-same-history-draft")
    await openToday()
    await page.getByRole("button", { name: "Today commands", exact: true }).click()
    await page.getByRole("combobox").fill("Day assistant")
    await page.getByRole("option").filter({ hasText: "Tendy" }).click()
    await assertDraft()
    await capture("03-search-same-history-draft")
    const sessionAfter = stableSession(await inherited(id))
    const historyAfter = await call("sessions.transcript", { id })
    const boardAfter = await call("board.read", { session: id, board: "continuity" })
    const grantsAfter = await readGrants()
    const toolsAfter = await scopedRead("tools")
    assert.deepEqual(sessionAfter, sessionBefore)
    const { revision: historyRevisionBefore, ...historyFactsBefore } = historyBefore
    const { revision: historyRevisionAfter, ...historyFactsAfter } = historyAfter
    assert.deepEqual(historyFactsAfter, historyFactsBefore)
    assert.ok(historyRevisionAfter >= historyRevisionBefore)
    assert.deepEqual(boardAfter, boardBefore)
    assert.deepEqual(grantsAfter, grantsBefore)
    assert.deepEqual(toolsAfter, toolsBefore)
    assert.equal(await readFile(fixture.memoryPath, "utf8"), memoryBefore)
    assert.equal((await day()).sessions.length, 1)
    assert.equal(network.some(request => /sessions\.(spawn|prompt|send|configure|rename)|actions\.day\.openAssistant/.test(request.url)), false)
    assert.deepEqual(errors, [])
    assert.deepEqual(external, [])
    await json("session-after.json", sessionAfter)
    await json("history-after.json", historyAfter)
    await json("board-after.json", boardAfter)
    await json("grants-after.json", grantsAfter)
    await json("tools-after.json", toolsAfter)
    await json("result.json", { status: "passed", sameInheritedSession: id, menuAndTodaySearch: true, noComposeOrSendOnNavigation: true, draftHistoryBoardMemoryModelRoleLaunchAndGrantsPreserved: true, effectiveScopedToolsPreserved: true, explicitDurableGrantLedgerPresent: grantsBefore !== null, historyPublicationRevision: { before: historyRevisionBefore, after: historyRevisionAfter }, provider: "deterministic fakeAgent at the production transport boundary", limits: ["Production desktop renderer through private socket, without native Tauri shell", "No daily-driver installation or live provider", "Fixture uses authored session capabilities; no nonempty explicitly minted grant ledger", "Absent/moved/retired/refusal timing covered separately by authored tests"] })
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
