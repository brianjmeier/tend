import { afterAll, beforeAll, expect, test } from "bun:test"
import { chromium, webkit, type BrowserType } from "playwright"
import { basename } from "node:path"
import { compile } from "tailwindcss"
import themeCss from "tailwindcss/theme.css" with { type: "text" }
import utilitiesCss from "tailwindcss/utilities.css" with { type: "text" }

import { tailwindCandidatesFrom } from "../../../../apps/daemon/src/stations/station-view-styles"
import designSystemCss from "../../../kit/src/design-system.css" with { type: "text" }

const PANE = 900
const ROWS = 40

const parentSource = `
import { useState } from "react"
import { RegionView } from "${new URL("./RegionView.tsx", import.meta.url).pathname}"
import { noStage } from "${new URL("./RegionView.tsx", import.meta.url).pathname}"
import { postIsolatedViewPort } from "${new URL("./isolated-view-bridge.ts", import.meta.url).pathname}"
import { TendViewProvider } from "${new URL("../../../kit/src/view.tsx", import.meta.url).pathname}"
import { createRendererRoot } from "${new URL("../platform/renderer-io.tsx", import.meta.url).pathname}"
import { makeMinuteClock, MINUTE_MS } from "${new URL("../shell/clock.ts", import.meta.url).pathname}"
import { testClock } from "${new URL("../../../protocol/src/test-clock.ts", import.meta.url).pathname}"
import type { TendBoardStation } from "${new URL("../../../protocol/src/client.ts", import.meta.url).pathname}"

const clock = testClock({ startsAt: 1_000, settle: async () => {} })
const station: TendBoardStation = {
  id: "workers", title: "Workers", updatedRevision: 1, draw: {}, sessions: [],
  frame: null, view: { href: "/authored", fingerprint: "workers-view" },
}
const source = \`
const react = globalThis[Symbol.for("tend.view.react")]
const kit = globalThis[Symbol.for("tend.view.tend/kit")]
export default function View({ stage }) {
  return react.createElement("div", null,
    react.createElement(kit.RegionActions, null,
      react.createElement("button", { type: "button", onClick: () => stage.open("session:review") }, "Review")),
    react.createElement("button", { type: "button", onClick: () => stage.openSession?.("lead", "beside") }, "Open lead"),
    react.createElement("button", { type: "button", onClick: () => stage.open("pr-42") }, "Open desk"),
    ...Array.from({ length: ${ROWS} }, (_, index) => react.createElement("button", {
      key: index, type: "button", "data-row": index, style: { display: "block", height: "40px" },
      onClick: () => stage.open("session:w" + index, "tab"),
    }, "Worker " + index)),
  )
}
\`
const client = {
  fetchViewBundle: async () => { throw new Error("Authored code must not run in the parent.") },
  dispatchAction: async () => ({}),
  stationPrograms: async () => { throw new Error("No program request in this fixture.") },
  isolatedViews: { frameUrl: "/isolated-view.html", fetchBundle: async () => source, sharesMachine: () => true, runsIsolated: () => true, postFrame: postIsolatedViewPort },
}
function Parent() {
  const [moves, setMoves] = useState<string[]>([])
  const note = (move: string) => setMoves(previous => [...previous, move])
  const stage = {
    ...noStage,
    open: (key: string, how?: string) => note("open " + key + " " + (how ?? "here")),
    openSession: (id: string, how: string) => note("session " + id + " " + how),
  }
  return <TendViewProvider runtime={{ station, titleId: "workers-title", now: clock.now() }}>
    <output data-moves="">{moves.join("|")}</output>
    <div style={{ display: "flex", flexDirection: "column", height: "${PANE}px", overflowY: "auto" }} data-pane="">
      <div className="flex min-h-0 flex-1 flex-col">
        <RegionView station={station} client={client} revision={1} stage={stage} sessionOwner={() => "workers"} />
      </div>
    </div>
  </TendViewProvider>
}
createRendererRoot(document.getElementById("root")!, {
  timers: { ...clock.timers, now: clock.now },
  clock: makeMinuteClock({ timers: clock.timers, read: clock.now, period: MINUTE_MS }),
  mintId: () => "workers-root",
}).render(<Parent />)
`

const sheet = async (): Promise<string> => {
  const text = (value: unknown) => value as unknown as string
  const compiler = await compile(text(designSystemCss), {
    base: ".",
    loadStylesheet: async (id: string, base: string) => {
      if (id === "tailwindcss/theme.css") return { path: id, content: text(themeCss), base }
      if (id === "tailwindcss/utilities.css") return { path: id, content: text(utilitiesCss), base }
      throw new Error(`The sheet imports only Tailwind's theme and utilities; "${id}" is neither.`)
    },
  })
  const files = ["./RegionView.tsx", "./isolated-frame/isolated-view.tsx"]
  const sources = await Promise.all(files.map(async file => ({
    content: await Bun.file(new URL(file, import.meta.url)).text(), extension: "tsx", path: file, relativePath: file,
  })))
  return compiler.build([...tailwindCandidatesFrom(sources).keys(), "flex", "min-h-0", "flex-1", "flex-col"])
}

let server: ReturnType<typeof Bun.serve> | null = null

beforeAll(async () => {
  const built = await Bun.build({
    entrypoints: ["isolated-stage-parent", new URL("./isolated-frame/isolated-view.tsx", import.meta.url).pathname],
    target: "browser",
    external: ["/fonts/*"],
    define: { "process.env.NODE_ENV": JSON.stringify("development") },
    plugins: [{
      name: "controlled-parent",
      setup(build) {
        build.onResolve({ filter: /^isolated-stage-parent$/ }, () => ({ path: "isolated-stage-parent", namespace: "stage-parent" }))
        build.onLoad({ filter: /.*/, namespace: "stage-parent" }, () => ({ contents: parentSource, loader: "tsx", resolveDir: import.meta.dir }))
      },
    }],
  })
  if (!built.success) throw new AggregateError(built.logs, "The isolated stage fixture did not build.")
  const artifacts = new Map<string, string>(await Promise.all(built.outputs.map(async output => [`/${basename(output.path)}`, await output.text()] as const)))
  const css = await sheet()
  const html = (entry: string) => `<!doctype html><html><head><style>${css}</style></head><body><div id="title-actions"></div><div id="root"></div><script type="module" src="/${entry}.js"></script></body></html>`
  server = Bun.serve({
    hostname: "127.0.0.1", port: 0,
    fetch(request) {
      const path = new URL(request.url).pathname
      if (path === "/") return new Response(html("isolated-stage-parent"), { headers: { "content-type": "text/html" } })
      if (path === "/isolated-view.html") return new Response(html("isolated-view"), { headers: { "content-type": "text/html" } })
      const body = artifacts.get(path)
      if (body === undefined || path.endsWith(".css")) return new Response("Not found", { status: 404 })
      return new Response(body, { headers: { "content-type": "text/javascript", "access-control-allow-origin": "*" } })
    },
  })
}, 30_000)

afterAll(() => { server?.stop(true) })

const engines: readonly (readonly [string, BrowserType])[] = [["Chromium", chromium], ["WebKit", webkit]]

for (const [name, engine] of engines) {
  test(`${name}: a machine view fills its pane, scrolls to its last row, and its presses open sessions in the shell`, async () => {
    const browser = await engine.launch()
    try {
      const page = await browser.newPage({ viewport: { width: 1200, height: 1100 } })
      const warnings: string[] = []
      page.on("console", message => { if (message.type() === "warning") warnings.push(message.text()) })
      await page.goto(server!.url.toString())
      const view = page.frameLocator('iframe[title="Workers isolated view"]')
      await view.getByRole("button", { name: "Worker 0", exact: true }).waitFor({ timeout: 5_000 })

      const box = await page.locator("iframe").boundingBox()
      expect(box?.height).toBe(PANE)

      const last = view.getByRole("button", { name: `Worker ${ROWS - 1}`, exact: true })
      await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2)
      await page.mouse.wheel(0, ROWS * 40 * 2)
      const frame = page.frames().find(value => value.url().endsWith("/isolated-view.html"))
      if (frame === undefined) throw new Error("The isolated frame did not load.")
      await frame.waitForFunction((row) => {
        const bottom = document.querySelector(`[data-row="${row}"]`)?.getBoundingClientRect().bottom
        return bottom !== undefined && bottom <= innerHeight
      }, ROWS - 1, { timeout: 5_000 })

      expect(await view.getByRole("button", { name: "Review" }).isVisible()).toBe(true)
      await last.click()
      await view.getByRole("button", { name: "Open lead" }).click()
      await view.getByRole("button", { name: "Open desk" }).click()
      await view.getByRole("button", { name: "Worker 0", exact: true }).click()
      await page.locator("[data-moves]").filter({ hasText: "open session:w0 tab" }).waitFor({ timeout: 5_000 })
      expect(await page.locator("[data-moves]").textContent()).toBe(`open session:w${ROWS - 1} tab|session lead beside|open session:w0 tab`)
      expect(warnings.some(text => text.includes('nothing opens for "pr-42"'))).toBe(true)
    } finally {
      await browser.close()
    }
  }, 30_000)
}
