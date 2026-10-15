import { expect, test } from "bun:test"
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { build } from "vite"

import { ISOLATED_FRAME_FILES, isolatedFrameFiles, type FrameBundle } from "./isolated-frame-files"

const chunk = (fileName: string, facade: string | null, imports: string[], dynamicImports: string[], css: string[] = []) =>
  ({ type: "chunk", fileName, isEntry: facade !== null, facadeModuleId: facade, imports, dynamicImports, viteMetadata: { importedCss: new Set(css), importedAssets: new Set<string>() } }) as const

test("the frame's files are its page, its entry, every chunk it imports or loads lazily, their stylesheets and what those reference, and nothing of the main window's", () => {
  const bundle: FrameBundle = {
    "assets/app.js": chunk("assets/app.js", "/repo/apps/desktop/index.html", ["assets/shared.js", "assets/app-only.js"], ["assets/mermaid.js"], ["assets/app.css"]),
    "assets/app-only.js": chunk("assets/app-only.js", null, [], []),
    "assets/mermaid.js": chunk("assets/mermaid.js", null, [], []),
    "assets/frame.js": chunk("assets/frame.js", "/repo/apps/desktop/isolated-view.html", ["assets/shared.js"], ["assets/lazy.js"]),
    "assets/shared.js": chunk("assets/shared.js", null, ["assets/design.js"], []),
    "assets/design.js": chunk("assets/design.js", null, [], [], ["assets/design.css"]),
    "assets/lazy.js": chunk("assets/lazy.js", null, ["assets/lazier.js"], []),
    "assets/lazier.js": chunk("assets/lazier.js", null, [], []),
    "assets/design.css": { type: "asset", fileName: "assets/design.css", source: "@font-face{src:url(/fonts/hand.woff2)}a{background:url('/assets/paper.png')}b{background:url(//cdn.example/x.png)}" },
    "assets/app.css": { type: "asset", fileName: "assets/app.css", source: "@font-face{src:url(/fonts/app-only.woff2)}" },
  }
  expect(isolatedFrameFiles(bundle, "isolated-view.html")).toEqual([
    "/assets/design.css", "/assets/design.js", "/assets/frame.js", "/assets/lazier.js", "/assets/lazy.js", "/assets/paper.png", "/assets/shared.js",
    "/fonts/hand.woff2", "/isolated-view.html",
  ])
})

test("a build without the frame page refuses to name its files", () => {
  expect(() => isolatedFrameFiles({}, "isolated-view.html")).toThrow("The build emitted no entry for isolated-view.html.")
})

test("the desktop build lists exactly the frame's files beside its page, leaving the main window's entry and chunks out", async () => {
  const outDir = await mkdtemp(join(tmpdir(), "tend-frame-files-"))
  try {
    await build({ configFile: new URL("../../apps/desktop/vite.config.ts", import.meta.url).pathname, logLevel: "silent", build: { outDir, emptyOutDir: true } })
    const listed: string[] = JSON.parse(await readFile(join(outDir, ISOLATED_FRAME_FILES), "utf8"))
    const page = await readFile(join(outDir, "isolated-view.html"), "utf8")
    for (const reference of page.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)) expect(listed).toContain(reference[1]!)
    const app = await readFile(join(outDir, "index.html"), "utf8")
    const appEntry = /<script type="module" crossorigin src="(\/assets\/[^"]+)"/.exec(app)![1]!
    expect(listed).not.toContain(appEntry)
    const assets = await readdir(join(outDir, "assets"))
    expect(listed.length).toBeLessThan(assets.length)
    for (const file of listed) expect(await Bun.file(join(outDir, file)).exists()).toBe(true)
  } finally {
    await rm(outDir, { recursive: true, force: true })
  }
}, 120_000)
