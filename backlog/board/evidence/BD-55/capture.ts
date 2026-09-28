/** Desktop and iPad-size BoardCanvas screenshots, native beside legacy. */
import { readFile } from "node:fs/promises"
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
if (code !== 0) throw new Error(`Class harness build failed:\n${output}\n${errors}`)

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
const address = (mode: "1" | "compare" | "diagram", companion?: "tablet") => {
  const query = new URLSearchParams({ source, ...(mode === "diagram" ? {} : { "native-class": mode }), ...(companion === undefined ? {} : { companion }) })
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
      await page.locator(mode === "diagram" ? '[data-shape="flow"]' : '[data-shape="classproof:0:class:TB:Animal"]').waitFor()
      await page.getByRole("button", { name: "Fit the drawing" }).click()
      if (mode !== "1") await page.locator(mode === "compare" ? '[data-shape="prior-class-diagram"] [data-diagram="drawn"]' : '[data-shape="flow"] [data-diagram="drawn"]').waitFor({ timeout: 30_000 })
      await page.screenshot({ path: join(here, `${profile.name}-${mode === "1" ? "native" : mode}-fit.png`) })
      if (pageErrors.length > 0) throw new Error(`${profile.name} ${mode}: ${pageErrors.join("; ")}`)
      await context.close()
    }
  }
} finally {
  await browser.close()
  server.stop(true)
}
