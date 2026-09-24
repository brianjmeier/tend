import { expect, test } from "bun:test"
import { chromium } from "playwright"

const browserProof = process.env.TEND_LD10_BROWSER_PROOF === "1" ? test : test.skip

browserProof("a machine view in an opaque frame cannot use the phone key for home or peer", async () => {
  const browser = await chromium.launch({ headless: true })
  try {
    const page = await browser.newPage()
    await page.route("https://phone.test/**", (route) => route.fulfill({
      status: 200, contentType: "text/html", body: "<!doctype html><title>Trusted phone</title><body></body>",
    }))
    await page.goto("https://phone.test/")
    await page.evaluate(async () => {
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
      <\/script>`
      document.body.append(frame)
    })
    const result = await page.evaluate(() => (window as Window & { isolationResult?: Promise<Record<string, unknown>> }).isolationResult!)
    expect(result).toMatchObject({ origin: "null", vault: "SecurityError", parentVault: "SecurityError", attemptedAudience: ["home.home-seal", "peer.peer-seal"] })
  } finally {
    await browser.close()
  }
}, 15_000)
