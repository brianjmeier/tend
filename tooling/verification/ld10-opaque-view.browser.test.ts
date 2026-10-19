import { expect, test } from "bun:test"
import { chromium } from "playwright"
import { readFile } from "node:fs/promises"
import { join } from "node:path"

const browserProof = process.env.TEND_LD10_BROWSER_PROOF === "1" ? test : test.skip

browserProof("a machine view in an opaque frame cannot use the phone key for home or peer", async () => {
  const built = await Bun.build({
    entrypoints: [new URL("../../packages/renderer/src/stations/isolated-view-bridge.ts", import.meta.url).pathname],
    target: "browser",
  })
  expect(built.success).toBe(true)
  const bridgeSource = await built.outputs[0]!.text()
  const browser = await chromium.launch({ headless: true })
  try {
    const page = await browser.newPage()
    await page.route("https://phone.test/**", (route) => route.fulfill({
      status: 200, contentType: "text/html", body: "<!doctype html><title>Trusted phone</title><body></body>",
    }))
    await page.route("https://phone.test/bridge.js", (route) => route.fulfill({
      status: 200, contentType: "text/javascript", body: bridgeSource,
    }))
    await page.goto("https://phone.test/")
    await page.evaluate(async () => {
      const browserModule = "/bridge.js"
      const bridge = await import(browserModule) as typeof import("../../packages/renderer/src/stations/isolated-view-bridge")
      const key = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"])
      await new Promise<void>((resolve, reject) => {
        const opening = indexedDB.open("tend-phone-vault", 1)
        opening.onupgradeneeded = () => opening.result.createObjectStore("keys")
        opening.onerror = () => reject(opening.error)
        opening.onsuccess = () => {
          const transaction = opening.result.transaction("keys", "readwrite")
          transaction.objectStore("keys").put(key.privateKey, "phone")
          transaction.oncomplete = () => { opening.result.close(); resolve() }
          transaction.onerror = () => reject(transaction.error)
        }
      })
      const frame = document.createElement("iframe")
      frame.setAttribute("sandbox", "allow-scripts")
      const calls: unknown[] = []
      let acted!: () => void
      const actionResult = new Promise<void>((resolve) => { acted = resolve })
      ;(window as Window & { bridgeCalls?: Promise<unknown[]> }).bridgeCalls = actionResult.then(() => calls)
      frame.onload = () => { bridge.openIsolatedViewChannel(frame, "workers", async (station, action, input) => {
        calls.push({ station, action, input }); acted(); return { accepted: true }
      }, () => true, bridge.postIsolatedViewPort, { sessionOwner: () => null, move: () => {}, now: () => 0 }) }
      ;(window as Window & { isolationResult?: Promise<Record<string, unknown>> }).isolationResult =
        new Promise((resolve) => window.addEventListener("message", (event) => {
          if (event.data?.kind === "isolation-result") resolve(event.data)
        }))
      frame.srcdoc = `<script>
        let vault = "opened", parentVault = "read";
        try { indexedDB.open("tend-phone-vault"); } catch (error) { vault = error.name; }
        try { void parent.indexedDB; } catch (error) { parentVault = error.name; }
        parent.postMessage({ kind: "isolation-result", origin: location.origin, vault, parentVault,
          attemptedAudience: ["home.home-seal", "peer.peer-seal"] }, "*");
        addEventListener("message", (event) => {
          if (event.data?.kind !== "tend-isolated-view-port" || !event.ports[0]) return;
          const port = event.ports[0];
          port.postMessage({ kind: "sign", audience: "home.home-seal", nonce: "stolen" });
          port.postMessage({ kind: "sign", audience: "peer.peer-seal", nonce: "stolen" });
          port.postMessage({ kind: "action", id: 1, name: "fix", input: { pr: 42 } });
        });
      <\/script>`
      document.body.append(frame)
    })
    const result = await page.evaluate(() => (window as Window & { isolationResult?: Promise<Record<string, unknown>> }).isolationResult!)
    const calls = await page.evaluate(() => (window as Window & { bridgeCalls?: Promise<unknown[]> }).bridgeCalls!)
    expect(result).toMatchObject({ origin: "null", vault: "SecurityError", parentVault: "SecurityError", attemptedAudience: ["home.home-seal", "peer.peer-seal"] })
    expect(calls).toEqual([{ station: "workers", action: "fix", input: { pr: 42 } }])
  } finally {
    await browser.close()
  }
}, 15_000)

browserProof("the built view runtime imports machine source only inside its opaque frame", async () => {
  const built = await Bun.build({
    entrypoints: [new URL("../../packages/renderer/src/stations/isolated-view-bridge.ts", import.meta.url).pathname],
    target: "browser",
  })
  expect(built.success).toBe(true)
  const bridgeSource = await built.outputs[0]!.text()
  const dist = new URL("../../apps/mobile/web/dist/", import.meta.url).pathname
  expect(await readFile(join(dist, "isolated-view.html"), "utf8")).toContain('rel="stylesheet"')
  const machineSource = `let vault = "opened", parentVault = "read";
    try { indexedDB.open("tend-phone-vault"); } catch (error) { vault = error.name; }
    try { void parent.indexedDB; } catch (error) { parentVault = error.name; }
    parent.postMessage({kind:"attack-result", origin:self.origin, vault, parentVault}, "*");
    const React = globalThis[Symbol.for("tend.view.react")];
    globalThis.viewImports = (globalThis.viewImports ?? 0) + 1;
    export default function Region(props) {
      const [count, setCount] = React.useState(0);
      return React.createElement("button", {className:"bg-paper text-ink", onClick:()=>setCount(count+1)},
        "Isolated region " + count + " imports " + globalThis.viewImports + " draw " + (props.draw?.value ?? 0));
    }`
  const browser = await chromium.launch({ headless: true })
  try {
    const page = await browser.newPage()
    const frameAssetHeaders: Array<Record<string, string>> = []
    await page.route("https://phone.test/**", async (route) => {
      const pathname = new URL(route.request().url()).pathname
      if (pathname === "/") {
        await route.fulfill({ contentType: "text/html", body: "<!doctype html><body>Trusted parent</body>" }); return
      }
      if (pathname === "/bridge.js") {
        await route.fulfill({ contentType: "text/javascript", body: bridgeSource }); return
      }
      if (pathname === "/v1/views/workers/bundle") {
        await route.fulfill({ contentType: "text/plain", headers: { "x-content-type-options": "nosniff" }, body: machineSource }); return
      }
      if (pathname.startsWith("/assets/")) frameAssetHeaders.push(route.request().headers())
      const type = pathname.endsWith(".html") ? "text/html" : pathname.endsWith(".css") ? "text/css" : "text/javascript"
      await route.fulfill({ contentType: type, headers: { "access-control-allow-origin": "*" }, body: await readFile(join(dist, pathname.slice(1))) })
    })
    await page.goto("https://phone.test/")
    const parentImportRejected = await page.evaluate(async () => {
      try { const url = "/v1/views/workers/bundle"; await import(url); return false }
      catch { return true }
    })
    expect(parentImportRejected).toBe(true)
    const observed = await page.evaluate(async () => {
      const browserModule = "/bridge.js"
      const bridge = await import(browserModule) as typeof import("../../packages/renderer/src/stations/isolated-view-bridge")
      const key = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"])
      await new Promise<void>((resolve, reject) => {
        const opening = indexedDB.open("tend-phone-vault", 1)
        opening.onupgradeneeded = () => opening.result.createObjectStore("keys")
        opening.onerror = () => reject(opening.error)
        opening.onsuccess = () => {
          const transaction = opening.result.transaction("keys", "readwrite")
          transaction.objectStore("keys").put(key.privateKey, "phone")
          transaction.oncomplete = () => { opening.result.close(); resolve() }
        }
      })
      return new Promise((resolve, reject) => {
        const frame = document.createElement("iframe")
        frame.setAttribute("sandbox", "allow-scripts")
        frame.src = "/isolated-view.html"
        const timer = setTimeout(() => reject(new Error("The isolated view did not render.")), 8_000)
        let reportFailure!: (message: string) => void
        ;(window as Window & { viewFailure?: Promise<string>; renderedCount?: number }).viewFailure =
          new Promise((answer) => { reportFailure = answer })
        ;(window as Window & { renderedCount?: number }).renderedCount = 0
        const attack = new Promise<unknown>((answer) => window.addEventListener("message", (event) => {
          if (event.data?.kind === "attack-result") answer(event.data)
        }))
        frame.onload = () => {
          const channel = bridge.openIsolatedViewChannel(frame, "workers", async () => ({ accepted: true }), () => true, bridge.postIsolatedViewPort, { sessionOwner: () => null, move: () => {}, now: () => 0 }, status => {
            if (status.kind === "error") { clearTimeout(timer); reportFailure(status.message); reject(new Error(status.message)) }
            else {
              ;(window as Window & { renderedCount?: number }).renderedCount = ((window as Window & { renderedCount?: number }).renderedCount ?? 0) + 1
              clearTimeout(timer); void attack.then(value => resolve({ attack: value }))
            }
          })
          ;(window as Window & { viewPort?: MessagePort }).viewPort = channel.port
          void fetch("/v1/views/workers/bundle").then(response => response.text()).then(source => channel.port.postMessage({ kind: "load", appearance: "light", now: 0, href: "/v1/views/workers/bundle", source,
            station: { id: "workers", title: "Workers", sessions: [], draw: null, frame: null, view: null },
            region: { draw: null, sessions: [], frame: null },
          }))
        }
        document.body.append(frame)
      })
    })
    expect(observed).toMatchObject({ attack: { origin: "null", vault: "SecurityError", parentVault: "SecurityError" } })
    const region = page.frameLocator("iframe").getByRole("button", { name: "Isolated region 0 imports 1 draw 0" })
    await region.waitFor({ state: "visible" })
    expect(await region.evaluate(element => getComputedStyle(element).backgroundColor)).toBe("rgb(255, 254, 253)")
    await region.click()
    await page.frameLocator("iframe").getByRole("button", { name: "Isolated region 1 imports 1 draw 0" }).waitFor({ state: "visible" })
    await page.evaluate(() => (window as Window & { viewPort?: MessagePort }).viewPort!.postMessage({ kind: "update", appearance: "light", now: 0,
      station: { id: "workers", title: "Workers", sessions: [], draw: { value: 2 }, frame: null, view: null },
      region: { draw: { value: 2 }, sessions: [], frame: null },
    }))
    await page.frameLocator("iframe").getByRole("button", { name: "Isolated region 1 imports 1 draw 2" }).waitFor({ state: "visible" })
    const renderedBeforeError = await page.evaluate(() => (window as Window & { renderedCount?: number }).renderedCount)
    await page.evaluate(() => (window as Window & { viewPort?: MessagePort }).viewPort!.postMessage({ kind: "load", appearance: "light", now: 0, href: "/v1/views/workers/bad",
      source: 'export default function Region(){ throw new Error("render exploded") }',
      station: { id: "workers", title: "Workers", sessions: [], draw: null, frame: null, view: null },
      region: { draw: null, sessions: [], frame: null },
    }))
    expect(await page.evaluate(() => (window as Window & { viewFailure?: Promise<string> }).viewFailure!)).toBe("render exploded")
    expect(await page.evaluate(() => (window as Window & { renderedCount?: number }).renderedCount)).toBe(renderedBeforeError)
    expect(frameAssetHeaders.some(headers => headers.origin === "null")).toBe(true)
  } finally { await browser.close() }
}, 20_000)
