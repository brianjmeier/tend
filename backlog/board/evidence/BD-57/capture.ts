/** Browser proof of native and legacy Mermaid at Fit, with no live Tend install. */
import { readFile } from "node:fs/promises"
import { extname, join, resolve } from "node:path"
import { chromium } from "playwright"

const here = import.meta.dir
const root = resolve(here, "../../../..")
const out = join(root, ".cache/bd57-harness")
const source = await readFile(join(here, "fixture.mmd"), "utf8")
const chrome = process.env.TEND_CHROMIUM ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
const built = Bun.spawn([join(root, "node_modules/.bin/vite"), "build", "--config", join(here, "vite.config.ts")], { cwd: root, stdout: "pipe", stderr: "pipe" })
const [code, output, errors] = await Promise.all([built.exited, new Response(built.stdout).text(), new Response(built.stderr).text()])
if (code !== 0) throw new Error(`BD-57 harness build failed:\n${output}\n${errors}`)
const browser = await chromium.launch({ executablePath: chrome, headless: true })
try {
  for (const profile of [
    { name: "desktop", viewport: { width: 1440, height: 1000 }, touch: false },
    { name: "ipad", viewport: { width: 1024, height: 1366 }, touch: true },
  ]) for (const mode of ["native", "compare", "diagram"] as const) {
    const context = await browser.newContext({ viewport: profile.viewport, deviceScaleFactor: 1, hasTouch: profile.touch })
    await context.route("**/*", async route => {
      const url = new URL(route.request().url())
      const path = resolve(out, `.${url.pathname}`)
      if (!path.startsWith(`${out}/`)) return route.fulfill({ status: 403, body: "outside harness" })
      const file = Bun.file(path)
      if (!(await file.exists())) return route.fulfill({ status: 404, body: "missing" })
      const ext = extname(path)
      const contentType = ext === ".js" ? "text/javascript" : ext === ".css" ? "text/css" : ext === ".html" ? "text/html" : file.type
      return route.fulfill({ body: await readFile(path), contentType })
    })
    const page = await context.newPage(), pageErrors: string[] = []
    page.on("pageerror", error => pageErrors.push(error.message))
    const query = new URLSearchParams({ source, mode, ...(profile.touch ? { companion: "tablet" } : {}) })
    await page.goto(`http://127.0.0.1/backlog/board/evidence/BD-57/harness.html?${query}`, { waitUntil: "domcontentloaded" })
    await page.locator(mode === "diagram" ? '[data-shape="flow"]' : '[data-shape="proof:node:i:plan"]').waitFor()
    await page.getByRole("button", { name: "Fit the drawing" }).click()
    if (mode !== "native") await page.locator(mode === "diagram" ? '[data-shape="flow"] [data-diagram="drawn"]' : '[data-shape="legacy-mindmap"] [data-diagram="drawn"]').waitFor({ timeout: 30_000 })
    await page.screenshot({ path: join(here, `${profile.name}-${mode}-fit.png`) })
    if (pageErrors.length > 0) throw new Error(`${profile.name} ${mode}: ${pageErrors.join("; ")}`)
    await context.close()
  }
} finally { await browser.close() }
