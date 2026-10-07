import assert from "node:assert/strict"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import { tmpdir } from "node:os"
import { chromium, type Locator, type Page } from "playwright"
import type { Goal, Sample } from "./browser-probe"

const repo = resolve(import.meta.dir, "../../..")
const evidence = resolve(Bun.argv[2] ?? join(repo, ".cache/verification/interactions", new Date().toISOString().replaceAll(":", "-")))
await mkdir(evidence, { recursive: true })
const home = await mkdtemp(join(tmpdir(), "tend-audit-home-"))
const env: Record<string, string | undefined> = { ...process.env, HOME: home, CODEX_HOME: join(home, "codex"), CLAUDE_CONFIG_DIR: join(home, "claude"), PATH: "/usr/bin:/bin" }
delete env.TEND_SOCKET
delete env.TEND_SESSION_TOKEN
const child = Bun.spawn([process.execPath, join(import.meta.dir, "serve.ts"), evidence], { cwd: repo, env, stdin: "ignore", stdout: "pipe", stderr: "pipe" })
const ready = Promise.withResolvers<any>()
const launchTimeout = setTimeout(() => ready.reject(new Error("Audit server did not become ready within 60 seconds")), 60000)
const stdout: string[] = []
const pump = (async () => {
  let pending = ""
  const decoder = new TextDecoder()
  for await (const bytes of child.stdout) {
    pending += decoder.decode(bytes)
    let end: number
    while ((end = pending.indexOf("\n")) !== -1) {
      const line = pending.slice(0, end); pending = pending.slice(end + 1); stdout.push(line)
      if (line.startsWith('{"pid"')) ready.resolve(JSON.parse(line))
    }
  }
  if (pending) stdout.push(pending)
})()
const stderr = new Response(child.stderr).text()
const earlyExit = child.exited.then(code => { throw new Error(`Audit server exited before ready (${code}): ${stdout.join("\n")}`) })
void earlyExit.catch(() => {})
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined
let failure: unknown
const scenarios: { name: string; sampleIds: string[]; screenshot: string }[] = []
const blockers: { name: string; reason: string }[] = []
try {
  const manifest = await Promise.race([ready.promise, earlyExit])
  clearTimeout(launchTimeout)
  const health = await (await fetch(new URL("/v1/health", manifest.url))).json()
  assert.equal(health.daemonInstanceId, manifest.daemonInstanceId)
  assert.equal(health.buildId, manifest.buildId)
  await writeFile(join(evidence, "doctor.json"), JSON.stringify({ manifest, health }, null, 2))
  const rpc = async (name: string, input: object) => {
    const answer = await fetch(new URL(`/v1/rpc/${name}`, manifest.url), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(input) })
    const body = await answer.json()
    assert.equal(answer.status, 200, JSON.stringify(body))
    return body
  }
  const { id: chatId } = await rpc("actions.latency.start", { name: "Conversation fixture", prompt: "Earlier words." })
  browser = await chromium.launch({ executablePath: process.env.TEND_CHROMIUM ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" })
  const browserSession = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  const page = await browserSession.newPage()
  page.setDefaultTimeout(10000)
  const errors: string[] = []
  const external: string[] = []
  page.on("pageerror", error => errors.push(String(error)))
  page.on("request", request => { const url = new URL(request.url()); if (!["127.0.0.1", "localhost"].includes(url.hostname) && !["data:", "blob:"].includes(url.protocol)) external.push(url.href) })
  await browserSession.tracing.start({ screenshots: true, snapshots: true, sources: true })
  await page.goto(manifest.url)
  await page.getByRole("button", { name: "Latency lab", exact: true }).waitFor()
  let counter = 0
  const screenshots = new Map<string, string>()
  const capture = async (name: string) => {
    const filename = `${String(scenarios.length + 1).padStart(2, "0")}-${name.replaceAll(/[^a-z0-9]+/gi, "-").toLowerCase()}`
    await page.screenshot({ path: join(evidence, `${filename}.png`) })
    await writeFile(join(evidence, `${filename}.aria.txt`), await page.locator("body").ariaSnapshot())
    return filename
  }
  const measure = async (name: string, target: Locator, goal: Goal, action: () => Promise<unknown>, event = "click") => {
    const id = `${name}:${++counter}`
    await target.evaluate((node, key) => node.setAttribute("data-audit-trigger", key), id)
    await page.evaluate(input => (window as any).__tendInteractionAudit.arm(input), { id, event, target: `[data-audit-trigger="${id}"]`, goal })
    await action()
    await page.waitForFunction(key => (window as any).__tendInteractionAudit.samples.some((sample: Sample) => sample.id === key), id)
    if (!screenshots.has(name)) screenshots.set(name, await capture(name))
    return id
  }
  const record = async (name: string, work: () => Promise<string[]>) => {
    try { const sampleIds = await work(); scenarios.push({ name, sampleIds, screenshot: screenshots.get(name) ?? await capture(name) }) }
    catch (error) {
      blockers.push({ name, reason: String(error) })
      await writeFile(join(evidence, `blocked-${name}.aria.txt`), await page.locator("body").ariaSnapshot())
      const pending = await page.evaluate(() => (window as any).__tendInteractionAudit.snapshot())
      await writeFile(join(evidence, "probe-at-blocker.json"), JSON.stringify(pending, null, 2))
      throw error
    }
  }
  const activeTab: Goal = { selector: '[role="tab"][aria-selected="true"]', kind: "text" }
  await record("sidebar-navigation", async () => {
    const ids: string[] = []
    for (let index = 0; index < 10; index++) {
      const name = index % 2 === 0 ? "Latency lab" : "Notes lab"
      const target = page.getByRole("complementary", { name: "Sidebar" }).getByRole("button", { name, exact: true })
      ids.push(await measure("sidebar-navigation", target, { ...activeTab, value: name }, () => target.click()))
    }
    return ids
  })
  await page.getByRole("button", { name: "Latency lab", exact: true }).click()
  await record("open-chat", async () => {
    const target = page.getByRole("complementary", { name: "Sidebar" }).getByRole("button", { name: /^Conversation fixture/ })
    return [await measure("open-chat", target, { selector: '[aria-label="Message"]', kind: "exists" }, () => target.click())]
  })
  const field = page.getByRole("textbox", { name: "Message", exact: true })
  await record("composer-typing", async () => {
    const ids: string[] = []
    for (let index = 0; index < 10; index++) { const value = `Typing sample ${index}`; ids.push(await measure("composer-typing", field, { selector: 'textarea[aria-label="Message"]', kind: "value", value }, () => field.fill(value), "input")) }
    return ids
  })
  await field.fill("")
  await record("model-menu-open", async () => {
    const ids: string[] = []
    for (let index = 0; index < 10; index++) {
      const trigger = page.getByRole("button", { name: /Provider and model:/ })
      ids.push(await measure("model-menu-open", trigger, { selector: '[role="dialog"][aria-label="Provider and model"]', kind: "exists" }, () => trigger.click()))
      await page.keyboard.press("Escape")
    }
    return ids
  })
  await page.getByRole("button", { name: /Provider and model:/ }).click()
  await page.getByRole("tab", { name: "Fixture B", exact: true }).waitFor()
  await record("provider-tab", async () => {
    const ids: string[] = []
    for (let index = 0; index < 10; index++) {
      const name = index % 2 === 0 ? "Fixture B" : "Fixture A"
      const target = page.getByRole("tab", { name, exact: true })
      ids.push(await measure("provider-tab", target, { selector: `[role="tab"][aria-label="${name}"]`, kind: "attribute", attribute: "aria-selected", value: "true" }, () => target.click()))
    }
    return ids
  })
  await record("model-search", async () => {
    const target = page.getByRole("searchbox", { name: "Search models" })
    const ids: string[] = []
    for (let index = 0; index < 10; index++) {
      const value = index % 2 === 0 ? "no-such-model" : ""
      const goal: Goal = index % 2 === 0 ? { selector: '[role="menu"]', kind: "text", value: "No matching models" } : { selector: '[role="menuitemradio"]', kind: "exists" }
      ids.push(await measure("model-search", target, goal, () => target.fill(value), "input"))
    }
    return ids
  })
  await page.keyboard.press("Escape")
  await record("jump-menu-open", async () => {
    const target = page.getByRole("button", { name: "New tab", exact: true })
    const ids: string[] = []
    for (let index = 0; index < 10; index++) {
      ids.push(await measure("jump-menu-open", target, { selector: '[role="dialog"][aria-label="Jump to"]', kind: "exists" }, () => target.click()))
      await page.keyboard.press("Escape")
    }
    return ids
  })
  await page.getByRole("button", { name: "New tab", exact: true }).click()
  await record("jump-search", async () => {
    const target = page.getByRole("combobox", { name: "Jump to", exact: true })
    return [await measure("jump-search", target, { selector: '[role="dialog"][aria-label="Jump to"]', kind: "text", value: "No matches" }, () => target.fill("no-such-destination"), "input")]
  })
  await page.keyboard.press("Escape")
  await record("effort-menu-open", async () => {
    const target = page.getByRole("button", { name: "high", exact: true })
    const id = await measure("effort-menu-open", target, { selector: '[role="dialog"] input[aria-label="Thinking level"]', kind: "exists" }, () => target.click())
    await page.keyboard.press("Escape")
    return [id]
  })
  await record("send-optimistic-feedback", async () => {
    await field.fill("Measured send.")
    await page.route("**/v1/rpc/sessions.prompt", async route => { await new Promise(resolve => setTimeout(resolve, 300)); await route.continue() })
    const target = page.getByRole("button", { name: "Send", exact: true })
    const id = await measure("send-optimistic-feedback", target, { selector: 'textarea[aria-label="Message"]', kind: "value", value: "" }, () => target.click())
    await page.getByText("You said: Measured send.", { exact: true }).waitFor()
    await page.unrouteAll({ behavior: "wait" })
    return [id]
  })
  await record("stop-feedback-with-held-rpc", async () => {
    const ids: string[] = []
    for (let index = 0; index < 10; index++) {
      await rpc("sessions.prompt", { id: chatId, message: "sleep", delivery: "queue", recall: "sleep" })
      const target = page.getByRole("button", { name: "Stop", exact: true })
      await target.waitFor()
      await page.route("**/v1/rpc/sessions.abort", async route => { await new Promise(resolve => setTimeout(resolve, 300)); await route.continue() })
      ids.push(await measure("stop-feedback-with-held-rpc", target, { selector: 'button[aria-label="Stop"]', kind: "absent", alternatives: [{ selector: '[role="status"]', kind: "text", value: "Stopping…" }] }, () => target.click()))
      await page.unrouteAll({ behavior: "wait" })
      await page.getByRole("button", { name: "Continue", exact: true }).waitFor()
    }
    return ids
  })
  await record("continue-feedback-with-held-rpc", async () => {
    const target = page.getByRole("button", { name: "Continue", exact: true })
    await target.waitFor()
    await page.route("**/v1/rpc/sessions.configure", async route => { await new Promise(resolve => setTimeout(resolve, 300)); await route.continue() })
    const id = await measure("continue-feedback-with-held-rpc", target, { selector: 'button[aria-label="Continue"]', kind: "attribute", attribute: "disabled", value: "" }, () => target.click())
    await page.unrouteAll({ behavior: "wait" })
    await page.getByRole("button", { name: "Send", exact: true }).waitFor()
    return [id]
  })
  await record("permission-answer-feedback", async () => {
    await rpc("sessions.prompt", { id: chatId, message: "ask me", delivery: "queue", recall: "ask me" })
    const target = page.getByRole("radio", { name: /^A Yes/ })
    await target.waitFor()
    await page.route("**/v1/rpc/sessions.respond", async route => { await new Promise(resolve => setTimeout(resolve, 300)); await route.continue() })
    const id = await measure("permission-answer-feedback", target, { selector: '[data-ask]', kind: "attribute", attribute: "aria-busy", value: "true" }, () => target.click())
    await page.unrouteAll({ behavior: "wait" })
    await page.getByRole("button", { name: "Send", exact: true }).waitFor()
    return [id]
  })
  await record("board-open", async () => {
    const target = page.getByRole("button", { name: "Board · B", exact: true })
    return [await measure("board-open", target, { selector: '[aria-label="Board"][data-sheet]', kind: "exists" }, () => target.click())]
  })
  await record("board-reopen-warm", async () => {
    const target = page.getByRole("button", { name: "Board · B", exact: true })
    const ids: string[] = []
    for (let index = 0; index < 10; index++) {
      await target.click()
      ids.push(await measure("board-reopen-warm", target, { selector: '[aria-label="Board"][data-sheet]', kind: "exists" }, () => target.click()))
    }
    return ids
  })
  await record("board-tool-selection", async () => {
    const target = page.getByRole("button", { name: "Rectangle", exact: true })
    return [await measure("board-tool-selection", target, { selector: '[aria-label="Board"][data-sheet]', kind: "attribute", attribute: "data-tool", value: "rect" }, () => target.click())]
  })
  await record("board-draw-preview", async () => {
    const target = page.locator("svg[data-board]")
    const box = await target.boundingBox(); assert.ok(box)
    await page.mouse.move(box.x + 180, box.y + 160)
    await page.mouse.down()
    const id = await measure("board-draw-preview", target, { selector: '[data-preview="rect"] rect', kind: "attribute", attribute: "width", value: "120" }, () => page.mouse.move(box.x + 300, box.y + 230), "pointermove")
    await page.mouse.up()
    return [id]
  })
  await record("board-tool-selection-500-shapes", async () => {
    const board = await page.locator("svg[data-board]").getAttribute("data-board")
    const shapes = Array.from({ length: 499 }, (_, index) => ({ op: "add", shape: { id: `dense-${index}`, kind: "rect", x: (index % 25) * 20, y: Math.floor(index / 25) * 20, w: 16, h: 16 } }))
    for (let start = 0; start < shapes.length; start += 200) await rpc("board.patch", { session: chatId, board, ops: shapes.slice(start, start + 200) })
    await page.locator('[data-shape="dense-498"]').waitFor()
    const ids: string[] = []
    for (let index = 0; index < 10; index++) {
      const name = index % 2 === 0 ? "Ellipse" : "Rectangle"
      const tool = index % 2 === 0 ? "ellipse" : "rect"
      const target = page.getByRole("button", { name, exact: true })
      ids.push(await measure("board-tool-selection-500-shapes", target, { selector: '[aria-label="Board"][data-sheet]', kind: "attribute", attribute: "data-tool", value: tool }, () => target.click()))
    }
    return ids
  })
  await page.getByRole("button", { name: "Board · B", exact: true }).click()
  await record("archive-feedback-with-held-rpc", async () => {
    await rpc("actions.latency.start", { name: "Archive sample", prompt: "Hello" })
    const row = page.getByRole("complementary", { name: "Sidebar" }).getByRole("button", { name: /^Archive sample/ })
    await row.waitFor()
    await row.evaluate(node => node.setAttribute("data-audit-session", "archive-sample"))
    await row.click({ button: "right" })
    const target = page.getByRole("menuitem", { name: /^Archive/ })
    await page.route("**/v1/rpc/sessions.archive", async route => { await new Promise(resolve => setTimeout(resolve, 300)); await route.continue() })
    const id = await measure("archive-feedback-with-held-rpc", target, { selector: '[data-audit-session="archive-sample"]', kind: "absent" }, () => target.click())
    await page.unrouteAll({ behavior: "wait" })
    return [id]
  })
  await record("split-pane", async () => {
    const target = page.getByRole("button", { name: "Split right", exact: true })
    return [await measure("split-pane", target, { selector: "[data-pane-path]", kind: "count", count: 2 }, () => target.click())]
  })
  const probe = await page.evaluate(() => (window as any).__tendInteractionAudit.snapshot())
  await writeFile(join(evidence, "samples.json"), JSON.stringify({ scenarios, blockers, probe, browser: await browser.version(), mode: manifest.mode, viewport: { width: 1440, height: 1000 } }, null, 2))
  await writeFile(join(evidence, "browser-errors.json"), JSON.stringify({ errors, external }, null, 2))
  assert.deepEqual(errors, [])
  assert.deepEqual(external, [])
  await browserSession.tracing.stop({ path: join(evidence, "trace.zip") })
  await browserSession.close()
  console.log(`Audit captured: ${evidence}`)
} catch (error) { failure = error; await writeFile(join(evidence, "failure.txt"), String(error)); throw error }
finally {
  clearTimeout(launchTimeout)
  await browser?.close()
  if (child.exitCode === null) child.kill("SIGTERM")
  await child.exited
  await pump
  await writeFile(join(evidence, "server.log"), stdout.join("\n") + "\n" + await stderr)
  await rm(home, { recursive: true, force: true })
  await writeFile(join(evidence, "result.json"), JSON.stringify({ status: failure ? "failed" : "captured", scenarios: scenarios.length, blockers, failure: failure ? String(failure) : undefined }, null, 2))
}
