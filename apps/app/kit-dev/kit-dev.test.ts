import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { createServer, type ViteDevServer } from "vite"

const PORT = 5431

const at = (path: string): string => `http://127.0.0.1:${PORT}${path}`

describe("the kit page with no daemon", () => {
  let server: ViteDevServer

  beforeAll(async () => {
    server = await createServer({ configFile: new URL("./vite.config.ts", import.meta.url).pathname, server: { port: PORT, strictPort: true }, logLevel: "silent" })
    await server.listen()
  })

  afterAll(async () => {
    await server.close()
  })

  test("serves its page on the port it is given", async () => {
    const page = await fetch(at("/"))
    expect(page.status).toBe(200)
    expect(await page.text()).toContain('<meta name="tend-dev-only" content="the kit page" />')
  })

  test("answers no /v1 call, whatever is asked", async () => {
    const asked = await Promise.all([fetch(at("/v1/boards")), fetch(at("/v1/rpc"), { method: "POST", body: "{}" })])
    expect(asked.map((one) => one.status)).toEqual([404, 404])
    expect(await asked[0]!.text()).toBe("The kit page has no daemon.")
  })

  test("serves the app's own fonts, so the page draws in its typefaces", async () => {
    const fonts = await Promise.all([fetch(at("/fonts/geist-latin.woff2")), fetch(at("/fonts/caveat-latin.woff2"))])
    const heads = await Promise.all(fonts.map(async (one) => new TextDecoder().decode(new Uint8Array(await one.arrayBuffer()).slice(0, 4))))
    expect([fonts.map((one) => one.status), heads]).toEqual([[200, 200], ["wOF2", "wOF2"]])
  })
})
