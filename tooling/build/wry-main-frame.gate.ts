/** Browser proof of the two locked Wry serialization expressions. This tests
 * script visibility, not Android's real Tauri command ACL; signed Android
 * commands from opaque/srcdoc/blob frames remain a separate release gate. */
import { expect, test } from "bun:test"
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { chromium } from "playwright"
import type { Frame, Page } from "playwright"
import { preparePatchedWry } from "./prepare-wry-android"

const root = resolve(import.meta.dir, "../..")
// These fixtures use the actual framework script shapes: property writes and
// an IIFE with its own strict directive and private lexical variables. The
// guard does not promise equivalent semantics for arbitrary global let/const.
const flagged = `Object.defineProperty(window, "isTauri", { value: true });
;(function () { "use strict"; const key = "fixture-key";
  Object.defineProperty(window, "__TAURI_INTERNALS__", { value: {
    invoke: function (cmd) { return { key, cmd, strict: (function () { return this; })() === undefined }; }
  } });
})()`
const unflagged = 'window.allFramesMarker = (window.allFramesMarker || 0) + 1;'

const run = async (cmd: string[], cwd: string) => {
  const child = Bun.spawn(cmd, { cwd, stdout: "pipe", stderr: "pipe" })
  const [code, stdout, stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()])
  if (code !== 0) throw new Error(`${cmd[0]} exited ${code}: ${stderr}`)
  return stdout
}

const expression = (source: string, end: string): string => {
  const anchor = "let script = ", at = source.indexOf(anchor), last = source.indexOf(end, at)
  if (at < 0 || last < 0 || source.indexOf(anchor, at + anchor.length) >= 0) throw new Error("The reviewed Wry serialization site moved.")
  return source.slice(at + anchor.length, last)
}

const serialized = async (directory: string): Promise<{ modern: string[]; fallback: string[] }> => {
  const prepared = await preparePatchedWry({ repositoryRoot: root, cacheRoot: join(directory, "sources") })
  const modern = expression(await readFile(join(prepared.sourceDirectory, "src/android/main_pipe.rs"), "utf8"), ";\n            self.env.set_object_array_element")
  const fallback = expression(await readFile(join(prepared.sourceDirectory, "src/inject_initialization_scripts.rs"), "utf8"), ";\n    let script_tag")
  // Compile the actual Rust expressions, without JNI/DOM mocks or dependencies.
  // Android passes modern's String to Kotlin; fallback passes its str to DOM.
  const fixture = `struct InitializationScript { script: String, for_main_frame_only: bool }
fn modern(init_script: InitializationScript) -> String { ${modern} }
fn fallback(init_script: &InitializationScript) -> String { let guarded; let script = ${fallback}; script.to_owned() }
fn emit(script: String) { for byte in script.as_bytes() { print!("{:02x}", byte); } println!(); }
fn main() { for render in 0..2 { for flagged in [true, false] {
  let script = InitializationScript { script: if flagged { r###"${flagged}"### } else { r###"${unflagged}"### }.to_owned(), for_main_frame_only: flagged };
  emit(if render == 0 { modern(script) } else { fallback(&script) });
} } }`
  const input = join(directory, "serialize.rs"), output = join(directory, "serialize")
  await writeFile(input, fixture)
  await run(["rustc", "--edition=2024", input, "-o", output], directory)
  const scripts = (await run([output], directory)).trim().split("\n").map(line => Buffer.from(line, "hex").toString("utf8"))
  expect(scripts).toHaveLength(4)
  return { modern: scripts.slice(0, 2), fallback: scripts.slice(2) }
}

const readState = () => {
  const frame = window as unknown as { isTauri?: boolean; allFramesMarker?: number; __TAURI_INTERNALS__?: { invoke?: (cmd: string) => { key: string; cmd: string; strict: boolean } } }
  return { isTauri: frame.isTauri === true, authority: typeof frame.__TAURI_INTERNALS__?.invoke === "function",
    allFrames: frame.allFramesMarker, reply: frame.__TAURI_INTERNALS__?.invoke?.("fixture-command") ?? null }
}

const loadedFrame = async (owner: Page | Frame, name: string, urlReady: (url: string) => boolean): Promise<Frame> => {
  const expiresAt = Date.now() + 15_000
  const remaining = () => Math.max(1, expiresAt - Date.now())
  const element = owner.locator(`iframe[name="${name}"]`)
  // Bind through the DOM owner, which also disambiguates a nested iframe from
  // unrelated documents. No runtime window/frame name selects the document.
  const handle = await element.elementHandle({ timeout: remaining() })
  try {
    await element.contentFrame().locator("body").waitFor({ state: "attached", timeout: remaining() })
    const frame = await handle.contentFrame()
    if (frame === null) throw new Error(`The ${name} iframe has no document.`)
    if (name === "srcdoc") {
      // Full Chrome can omit srcdoc's CDP navigation URL even when its real
      // opaque document is complete. Verify that document through its owner.
      await frame.waitForFunction(() => location.href === "about:srcdoc" && document.URL === "about:srcdoc" &&
        document.readyState === "complete" && document.body?.textContent === "srcdoc" &&
        (window as unknown as { allFramesMarker?: number }).allFramesMarker === 1,
      undefined, { timeout: remaining() })
    } else {
      await frame.waitForURL(url => urlReady(url.href), { waitUntil: "domcontentloaded", timeout: remaining() })
    }
    // Require the unflagged script in the actual document; an initial blank
    // frame, detached owner or withheld initializer cannot pass.
    await frame.waitForFunction(() => document.readyState !== "loading" &&
      (window as unknown as { allFramesMarker?: number }).allFramesMarker === 1,
    undefined, { timeout: remaining() })
    return frame
  } catch (error) {
    const page = "frames" in owner ? owner : owner.page()
    const inventory = page.frames().map(frame => ({ name: frame.name(), url: frame.url() }))
    const dom = await handle.evaluate(element => ({ name: element.getAttribute("name"), src: element.getAttribute("src"), srcdoc: element.hasAttribute("srcdoc"), connected: element.isConnected })).catch(() => null)
    throw new Error(`The ${name} iframe did not become ready: ${JSON.stringify({ dom, inventory })}`, { cause: error })
  } finally { await handle.dispose() }
}

test("locked Android main-only serialization withholds flagged authority from nested opaque, srcdoc and blob frames", async () => {
  const directory = await mkdtemp(join(tmpdir(), "tend-wry-browser-"))
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined
  let server: ReturnType<typeof Bun.serve> | undefined
  try {
    const scripts = await serialized(directory)
    expect(scripts.modern[1]).toBe(unflagged)
    expect(scripts.fallback[1]).toBe(unflagged)
    expect(scripts.fallback).toEqual(scripts.modern)
    server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch(request) {
      const url = new URL(request.url)
      const body = url.pathname === "/nested" ? `<iframe name="nested-opaque" sandbox="allow-scripts" src="/leaf?mode=${url.searchParams.get("mode")}"></iframe>` : '<p>frame</p>'
      const inline = url.searchParams.get("mode") === "fallback" ? scripts.fallback.map(script => `<script>${script}</script>`).join("") : ""
      return new Response(`<!doctype html><html><head>${inline}</head><body>${body}</body></html>`, { headers: { "content-type": "text/html" } })
    } })
    const origin = `http://127.0.0.1:${server.port}`
    browser = await chromium.launch({ headless: true, ...(process.env.TEND_CHROMIUM ? { executablePath: process.env.TEND_CHROMIUM } : {}) })
    // The unsafe control reproduces the upstream flag loss: wildcard document
    // initialization gives even an opaque frame the fixture's invoke closure.
    const control = await browser.newContext()
    await control.addInitScript({ content: `${flagged}\n${unflagged}` })
    const unsafe = await control.newPage()
    await unsafe.goto(origin)
    await unsafe.evaluate(url => { const frame = document.createElement("iframe"); frame.name = "unsafe-opaque"; frame.sandbox.add("allow-scripts"); frame.src = url; document.body.append(frame) }, `${origin}/leaf`)
    const unsafeFrame = await loadedFrame(unsafe, "unsafe-opaque", url => url === `${origin}/leaf`)
    expect((await unsafeFrame.evaluate(readState)).authority).toBe(true)
    await control.close()

    for (const mode of ["modern", "fallback"] as const) {
      const station = await browser.newContext()
      if (mode === "modern") await station.addInitScript({ content: scripts.modern.join("\n") })
      const page = await station.newPage(), errors: string[] = []
      page.on("pageerror", error => errors.push(error.message))
      await page.goto(`${origin}/?mode=${mode}`)
      expect(await page.evaluate(readState)).toEqual({ isTauri: true, authority: true, allFrames: 1, reply: { key: "fixture-key", cmd: "fixture-command", strict: true } })
      await page.evaluate(({ origin, mode, fallback }) => {
        const inline = mode === "fallback" ? fallback.map(script => `<script>${script}</script>`).join("") : ""
        for (const kind of ["opaque", "srcdoc", "blob"]) {
          const frame = document.createElement("iframe"); frame.name = kind; frame.sandbox.add("allow-scripts")
          if (kind === "opaque") frame.src = `${origin}/nested?mode=${mode}`
          else if (kind === "srcdoc") frame.srcdoc = `<!doctype html><head>${inline}</head><body>srcdoc</body>`
          else frame.src = URL.createObjectURL(new Blob([`<!doctype html><head>${inline}</head><body>blob</body>`], { type: "text/html" }))
          document.body.append(frame)
        }
      }, { origin, mode, fallback: scripts.fallback })
      // Each nested document must finish navigation before inspecting its state.
      await page.waitForFunction(() => document.querySelectorAll("iframe").length === 3)
      const wanted = ["opaque", "srcdoc", "blob", "nested-opaque"]
      let opaque: Frame | undefined
      for (const name of wanted) {
        if (name === "nested-opaque" && opaque === undefined) throw new Error("The opaque owner was not loaded.")
        const frame = await loadedFrame(name === "nested-opaque" ? opaque! : page, name, url => name === "srcdoc" ? url === "about:srcdoc" :
          name === "blob" ? url.startsWith(`blob:${origin}/`) :
          url === `${origin}/${name === "opaque" ? "nested" : "leaf"}?mode=${mode}`)
        if (name === "opaque") opaque = frame
        const held = await frame.evaluate(readState)
        expect(held.isTauri).toBe(false)
        expect(held.authority).toBe(false)
        expect(held.reply).toBe(null)
        // The fallback injector applies only to HTML it intercepts, so the
        // nested leaf URL asks for fallback injection as well.
        expect(held.allFrames).toBe(1)
      }
      expect(errors).toEqual([])
      await station.close()
    }
  } finally { await browser?.close(); await server?.stop(true); await rm(directory, { recursive: true, force: true }) }
}, 30_000)
