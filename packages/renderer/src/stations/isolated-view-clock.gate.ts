import { expect, test } from "bun:test"
import { chromium } from "playwright"
import { basename } from "node:path"

const START = 137_000

const parentSource = `
import { useNow } from "${new URL("../shell/clock.ts", import.meta.url).pathname}"
import { RegionView } from "${new URL("./RegionView.tsx", import.meta.url).pathname}"
import { postIsolatedViewPort } from "${new URL("./isolated-view-bridge.ts", import.meta.url).pathname}"
import { TendViewProvider } from "${new URL("../../../kit/src/view.tsx", import.meta.url).pathname}"
import { createRendererRoot } from "${new URL("../platform/renderer-io.tsx", import.meta.url).pathname}"
import { makeMinuteClock, MINUTE_MS } from "${new URL("../shell/clock.ts", import.meta.url).pathname}"
import { testClock } from "${new URL("../../../protocol/src/test-clock.ts", import.meta.url).pathname}"
import type { TendBoardStation } from "${new URL("../../../protocol/src/client.ts", import.meta.url).pathname}"

const clock = testClock({ startsAt: ${START}, settle: async () => {} })
const station: TendBoardStation = {
  id: "clock", title: "Clock", updatedRevision: 1, draw: { notes: "n".repeat(2 * 1024 * 1024) }, sessions: [],
  frame: null, view: { href: "/authored", fingerprint: "clock-view" },
}
const source = \`
const react = globalThis[Symbol.for("tend.view.react")]
const kit = globalThis[Symbol.for("tend.view.tend/kit")]
export default function View(props) {
  const now = kit.useNow()
  const [id] = react.useState(kit.useMintId())
  const [draft, setDraft] = react.useState("")
  return react.createElement("div", null,
    react.createElement("p", { "data-now": now, "data-owner-id": id, "data-draw-length": props.draw.notes.length }, String(now)),
    react.createElement("input", { "aria-label": "Draft", value: draft, onChange: event => setDraft(event.target.value) }),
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
  const now = useNow()
  return <TendViewProvider runtime={{ station, titleId: "clock-title", now }}>
    <button onClick={() => void clock.advance(MINUTE_MS)}>Advance minute</button>
    <RegionView station={station} client={client} revision={1} sessionOwner={() => null} />
  </TendViewProvider>
}
createRendererRoot(document.getElementById("root")!, {
  timers: { ...clock.timers, now: clock.now },
  clock: makeMinuteClock({ timers: clock.timers, read: clock.now, period: MINUTE_MS }),
  mintId: () => "clock-root",
}).render(<Parent />)
`

test("an opaque authored iframe reads each shell minute and a large draw without losing its draft", async () => {
  const built = await Bun.build({
    entrypoints: ["isolated-clock-parent", new URL("./isolated-frame/isolated-view.tsx", import.meta.url).pathname],
    target: "browser",
    external: ["/fonts/*"],
    define: { "process.env.NODE_ENV": JSON.stringify("development") },
    plugins: [{
      name: "controlled-parent",
      setup(build) {
        build.onResolve({ filter: /^isolated-clock-parent$/ }, () => ({ path: "isolated-clock-parent", namespace: "clock-parent" }))
        build.onLoad({ filter: /.*/, namespace: "clock-parent" }, () => ({ contents: parentSource, loader: "tsx", resolveDir: import.meta.dir }))
      },
    }],
  })
  if (!built.success) throw new AggregateError(built.logs, "The isolated clock fixture did not build.")
  const artifacts = new Map<string, string>(await Promise.all(built.outputs.map(async output => [`/${basename(output.path)}`, await output.text()] as const)))
  const html = (entry: string) => `<!doctype html><html><body><div id="title-actions"></div><div id="root"></div><script type="module" src="/${entry}.js"></script></body></html>`
  const server = Bun.serve({
    hostname: "127.0.0.1", port: 0,
    fetch(request) {
      const path = new URL(request.url).pathname
      if (path === "/") return new Response(html("isolated-clock-parent"), { headers: { "content-type": "text/html" } })
      if (path === "/isolated-view.html") return new Response(html("isolated-view"), { headers: { "content-type": "text/html" } })
      const body = artifacts.get(path)
      if (body === undefined) return new Response("Not found", { status: 404 })
      const contentType = path.endsWith(".css") ? "text/css" : "text/javascript"
      return new Response(body, { headers: { "content-type": contentType, "access-control-allow-origin": "*" } })
    },
  })
  try {
    const browser = await chromium.launch()
    try {
      const page = await browser.newPage()
      await page.goto(server.url.toString())
      const iframe = page.frameLocator('iframe[title="Clock isolated view"]')
      await iframe.locator("[data-now]").waitFor({ timeout: 5_000 })
      expect(await iframe.locator("[data-now]").textContent()).toBe(String(START))
      expect(await iframe.locator("[data-now]").getAttribute("data-draw-length")).toBe(String(2 * 1024 * 1024))
      const ownedId = await iframe.locator("[data-owner-id]").getAttribute("data-owner-id")
      expect(ownedId).toBeTruthy()
      expect(ownedId).not.toBe("clock-root")
      await iframe.getByRole("textbox", { name: "Draft" }).fill("Keep these words")
      await page.getByRole("button", { name: "Advance minute" }).click()
      await iframe.locator(`[data-now="${START + 60_000}"]`).waitFor({ timeout: 5_000 })
      expect(await iframe.getByRole("textbox", { name: "Draft" }).inputValue()).toBe("Keep these words")
      expect(await iframe.locator("[data-owner-id]").getAttribute("data-owner-id")).toBe(ownedId)
      expect(await page.locator("iframe").getAttribute("sandbox")).toBe("allow-scripts")
      const frame = page.frames().find(value => value.url().endsWith("/isolated-view.html"))
      if (frame === undefined) throw new Error("The isolated frame did not load.")
      expect(await frame.evaluate(() => {
        try { return parent.document.title }
        catch (error) { return error instanceof DOMException ? error.name : "unexpected" }
      })).toBe("SecurityError")
    } finally {
      await browser.close()
    }
  } finally {
    server.stop(true)
  }
}, 30_000)
