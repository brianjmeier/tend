/** Desktop and tablet BoardCanvas evidence in an isolated local browser. */
import { copyFile, mkdtemp, readFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { extname, join, resolve } from "node:path"
import { chromium } from "playwright"

const here = import.meta.dir
const root = resolve(here, "../../../..")
const out = join(root, ".cache/mermaid-harness")
const source = await readFile(join(here, "fixture.mmd"), "utf8")
const chrome = process.env.TEND_CHROMIUM ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
const built = Bun.spawn([join(root, "node_modules/.bin/vite"), "build", "--config", join(root, "tooling/visual/mermaid-harness.vite.ts")], {
  cwd: root, stdout: "pipe", stderr: "pipe",
})
const [code, output, errors] = await Promise.all([built.exited, new Response(built.stdout).text(), new Response(built.stderr).text()])
if (code !== 0) throw new Error(`ER harness build failed:\n${output}\n${errors}`)

const server = Bun.serve({
  port: 0,
  async fetch(request) {
    const url = new URL(request.url)
    const path = resolve(out, `.${url.pathname === "/" ? "/mermaid-types.html" : url.pathname}`)
    if (!path.startsWith(`${out}/`)) return new Response("outside harness", { status: 403 })
    const file = Bun.file(path)
    if (!(await file.exists())) return new Response("missing", { status: 404 })
    return new Response(file, { headers: { "content-type": file.type || (extname(path) === ".js" ? "text/javascript" : "application/octet-stream") } })
  },
})
const browser = await chromium.launch({ executablePath: chrome, headless: true })
const address = (native: "1" | "compare" | "diagram", companion?: "tablet") => {
  const query = new URLSearchParams({ source, ...(native === "diagram" ? {} : { "native-er": native }), ...(companion === undefined ? {} : { companion }) })
  return `http://127.0.0.1:${server.port}/mermaid-types.html?${query}`
}

try {
  for (const profile of [
    { name: "desktop", viewport: { width: 1440, height: 1000 }, companion: undefined },
    { name: "ipad", viewport: { width: 1024, height: 768 }, companion: "tablet" as const },
  ]) {
    for (const mode of ["1", "compare", "diagram"] as const) {
      const context = await browser.newContext({ viewport: profile.viewport, deviceScaleFactor: 1, hasTouch: profile.companion === "tablet" })
      const page = await context.newPage()
      const pageErrors: string[] = []
      page.on("pageerror", error => pageErrors.push(error.message))
      await page.goto(address(mode, profile.companion))
      await page.locator(mode === "diagram" ? '[data-shape="flow"]' : '[data-shape="erproof:0:er:node:CUSTOMER"]').waitFor()
      await page.getByRole("button", { name: "Fit the drawing" }).click()
      if (mode !== "1") await page.locator(mode === "compare" ? '[data-shape="prior-er-diagram"] [data-diagram="drawn"]' : '[data-shape="flow"] [data-diagram="drawn"]').waitFor({ timeout: 30_000 })
      await page.screenshot({ path: join(here, `${profile.name}-${mode === "1" ? "native" : mode}-fit.png`) })
      if (pageErrors.length > 0) throw new Error(`${profile.name} ${mode}: ${pageErrors.join("; ")}`)
      await context.close()
    }
  }
  const videoDir = await mkdtemp(join(tmpdir(), "tend-er-drag-"))
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, recordVideo: { dir: videoDir } })
  const page = await context.newPage()
  const dragErrors: string[] = []
  page.on("pageerror", error => dragErrors.push(error.message))
  await page.goto(address("1"))
  await page.locator('[data-shape="erproof:0:er:node:ORDER"]').waitFor()
  await page.getByRole("button", { name: "Fit the drawing" }).click()
  await page.getByRole("button", { name: "Select" }).click()
  const rect = page.locator('svg[data-board] [data-shape="erproof:0:er:node:ORDER"] > rect').first()
  const box = await rect.boundingBox()
  if (box === null) throw new Error("ER entity has no drag box")
  const before = await page.evaluate(() => (window as unknown as { tendErBoard: () => { shapes: { id: string; x?: number }[] } }).tendErBoard().shapes.find(shape => shape.id === "erproof:0:er:node:ORDER")?.x)
  const line = page.locator('svg[data-board] [data-shape^="erproof:0:er:edge:"]').first()
  const beforeLine = await line.boundingBox()
  const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(from.x - 130, from.y + 90, { steps: 16 })
  await page.mouse.up()
  const after = await page.evaluate(() => (window as unknown as { tendErBoard: () => { shapes: { id: string; x?: number }[] } }).tendErBoard().shapes.find(shape => shape.id === "erproof:0:er:node:ORDER")?.x)
  const afterLine = await line.boundingBox()
  if (before === undefined || after === undefined || after >= before - 30 || beforeLine === null || afterLine === null || Math.abs(afterLine.x - beforeLine.x) < 5)
    throw new Error(`ER drag or bound line did not move: entity ${before} → ${after}, line ${beforeLine?.x} → ${afterLine?.x}`)
  const customer = page.locator('svg[data-board] [data-shape="erproof:0:er:node:CUSTOMER"] > rect').first()
  const customerBox = await customer.boundingBox()
  if (customerBox === null) throw new Error("CUSTOMER has no drag box")
  const customerBefore = await page.evaluate(() => (window as unknown as { tendErBoard: () => { shapes: { id: string; x?: number; y?: number }[] } }).tendErBoard().shapes.find(shape => shape.id === "erproof:0:er:node:CUSTOMER"))
  const loopBefore = await page.evaluate(() => (window as unknown as { tendErBoard: () => { shapes: { id: string; kind: string; from?: string; points?: { x: number; y: number }[] }[] } }).tendErBoard().shapes.find(shape => shape.kind === "arrow" && shape.from === "erproof:0:er:node:CUSTOMER")?.points)
  const customerFrom = { x: customerBox.x + customerBox.width / 2, y: customerBox.y + customerBox.height / 2 }
  await page.mouse.move(customerFrom.x, customerFrom.y)
  await page.mouse.down()
  await page.mouse.move(customerFrom.x + 80, customerFrom.y - 60, { steps: 16 })
  await page.mouse.up()
  const customerAfter = await page.evaluate(() => (window as unknown as { tendErBoard: () => { shapes: { id: string; x?: number; y?: number }[] } }).tendErBoard().shapes.find(shape => shape.id === "erproof:0:er:node:CUSTOMER"))
  const loopAfter = await page.evaluate(() => (window as unknown as { tendErBoard: () => { shapes: { id: string; kind: string; from?: string; points?: { x: number; y: number }[] }[] } }).tendErBoard().shapes.find(shape => shape.kind === "arrow" && shape.from === "erproof:0:er:node:CUSTOMER")?.points)
  const dx = (customerAfter?.x ?? 0) - (customerBefore?.x ?? 0)
  const dy = (customerAfter?.y ?? 0) - (customerBefore?.y ?? 0)
  if (Math.abs(dx) < 30 || Math.abs(dy) < 30 || loopBefore === undefined || loopAfter === undefined || loopAfter.length !== loopBefore.length ||
    loopAfter.some((point, index) => Math.abs(point.x - loopBefore[index]!.x - dx) > 1 || Math.abs(point.y - loopBefore[index]!.y - dy) > 1))
    throw new Error(`ER self-loop points did not move with CUSTOMER: ${JSON.stringify(loopBefore)} → ${JSON.stringify(loopAfter)}`)
  if (dragErrors.length > 0) throw new Error(`ER drag: ${dragErrors.join("; ")}`)
  await page.screenshot({ path: join(here, "desktop-drag-after.png") })
  const video = page.video()
  await context.close()
  if (video === null) throw new Error("ER drag was not recorded")
  await copyFile(await video.path(), join(here, "entity-drag.webm"))
} finally {
  await browser.close()
  server.stop(true)
}
