/** Chrome desktop and touch-tablet screenshots from the shipped BoardCanvas. */
import { createHash } from "node:crypto"
import { readFile } from "node:fs/promises"
import { extname, join, resolve } from "node:path"
import { chromium } from "playwright"

const here = import.meta.dir
const root = resolve(here, "../../../..")
const out = join(root, ".cache/bd56-harness")
const legacyPng = await readFile(join(root, "backlog/board/evidence/BD-53/canvas/06-stateDiagram-desktop-light.png"))
const legacySha256 = createHash("sha256").update(legacyPng).digest("hex")
if (legacySha256 !== "9b277e3d447b68584bc42164c19dff24eda7d1dfc79f2ddf7d759bda16926c07")
  throw new Error(`BD-53 stored state screenshot changed: ${legacySha256}`)
const legacySource = await readFile(join(root, "packages/boards/src/board-mermaid-fixtures/06-stateDiagram.mmd"))
const sourceSha256 = createHash("sha256").update(legacySource).digest("hex")
if (sourceSha256 !== "fc35188de9f919aa10f7bb302574c3bcdc2fc74a54434a5bc4ee33c57cff8d64")
  throw new Error(`BD-53 stored state source changed: ${sourceSha256}`)
const chrome = process.env.TEND_CHROMIUM ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
const built = Bun.spawn([join(root, "node_modules/.bin/vite"), "build", "--config", join(here, "harness.vite.ts")], {
  cwd: root, stdout: "pipe", stderr: "pipe",
})
const [code, output, errors] = await Promise.all([built.exited, new Response(built.stdout).text(), new Response(built.stderr).text()])
if (code !== 0) throw new Error(`BD-56 harness build failed:\n${output}\n${errors}`)

const server = Bun.serve({ port: 0, async fetch(request) {
  const url = new URL(request.url)
  const path = resolve(out, `.${url.pathname === "/" ? "/harness.html" : url.pathname}`)
  if (!path.startsWith(`${out}/`)) return new Response("outside harness", { status: 403 })
  const file = Bun.file(path)
  if (!(await file.exists())) return new Response("missing", { status: 404 })
  return new Response(file, { headers: { "content-type": file.type || (extname(path) === ".js" ? "text/javascript" : "application/octet-stream") } })
} })
const browser = await chromium.launch({ executablePath: chrome, headless: true })
try {
  for (const profile of [
    { name: "desktop", viewport: { width: 1440, height: 1000 }, tablet: false },
    { name: "ipad", viewport: { width: 1024, height: 1366 }, tablet: true },
  ]) for (const mode of ["native", "comparison"] as const) {
    const context = await browser.newContext({ viewport: profile.viewport, deviceScaleFactor: 1, hasTouch: profile.tablet })
    const page = await context.newPage()
    const pageErrors: string[] = []
    page.on("pageerror", error => pageErrors.push(error.message))
    const query = new URLSearchParams({ mode, ...(profile.tablet ? { companion: "tablet" } : {}) })
    await page.goto(`http://127.0.0.1:${server.port}/harness.html?${query}`)
    await page.locator('[data-shape="stateproof:0:state:TB:node:Draft"]').waitFor()
    if (mode === "comparison") await page.locator('[data-shape="legacy-restored-state"] [data-diagram="drawn"]').waitFor({ timeout: 30_000 })
    const fit = page.getByRole("button", { name: "Fit the drawing" })
    const count = await fit.count()
    if (count !== (mode === "comparison" ? 2 : 1)) throw new Error(`Expected ${mode === "comparison" ? 2 : 1} Fit buttons, found ${count}`)
    for (let index = 0; index < count; index++) await fit.nth(index).click()
    await page.screenshot({ path: join(here, `${profile.name}-${mode}-fit.png`) })
    if (pageErrors.length > 0) throw new Error(`${profile.name} ${mode}: ${pageErrors.join("; ")}`)
    await context.close()
  }
} finally {
  await browser.close()
  server.stop(true)
}
