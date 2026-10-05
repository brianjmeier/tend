import { expect, test } from "bun:test"
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { brotliCompressSync, constants } from "node:zlib"
import { embeddedPhoneAppPlugin } from "./embedded-phone-app"
import { phoneAppFromEmbedded } from "../../apps/daemon/src/phone/phone-app"

test("concurrent builds embed their own assets without rewriting shared source", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-embed-"))
  try {
    const source = join(root, "phone-app.embedded.ts")
    const stub = "export const EMBEDDED_PHONE_APP = {};"
    await writeFile(source, stub)
    const builds = await Promise.all(["one", "two"].map(async (label) => {
      const directory = join(root, label)
      await mkdir(directory)
      await mkdir(join(directory, "assets"))
      const script = `console.log(${JSON.stringify(`${label}: café 🌱`)});`
      const binary = new Uint8Array([0, 1, 127, 128, 254, 255])
      await writeFile(join(directory, "index.html"), label)
      await writeFile(join(directory, "assets", "app.js"), script)
      await writeFile(join(directory, "assets", "icon.png"), binary)
      const plugin = await embeddedPhoneAppPlugin(directory, source)
      const result = await Bun.build({ entrypoints: [source], target: "bun", plugins: [plugin] })
      expect(result.success).toBe(true)
      const text = await result.outputs[0]!.text()
      const module = await import(`data:text/javascript;base64,${Buffer.from(text).toString("base64")}`)
      await rm(directory, { recursive: true })
      const app = phoneAppFromEmbedded(module.EMBEDDED_PHONE_APP)!
      const index = await app.file("/")
      expect(index?.cacheControl).toBe("no-store")
      const javascript = await app.file("/assets/app.js")
      expect(await javascript?.body.text()).toBe(script)
      expect(javascript?.contentType).toBe("text/javascript; charset=utf-8")
      expect(javascript?.cacheControl).toBe("public, max-age=31536000, immutable")
      expect(new Uint8Array(await (await app.file("/assets/icon.png"))!.body.arrayBuffer())).toEqual(binary)
      expect(await app.file("/missing.js")).toBeUndefined()
      return index?.body.text()
    }))
    expect(builds).toEqual(["one", "two"])
    expect(await readFile(source, "utf8")).toBe(stub)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("a missing mobile entry embeds no partial app", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-empty-embed-"))
  try {
    const source = join(root, "phone-app.embedded.ts")
    await writeFile(source, "export const EMBEDDED_PHONE_APP = {};")
    const plugin = await embeddedPhoneAppPlugin(join(root, "missing"), source)
    const result = await Bun.build({ entrypoints: [source], plugins: [plugin], target: "bun" })
    expect(result.success).toBe(true)
    const text = await result.outputs[0]!.text()
    const module = await import(`data:text/javascript;base64,${Buffer.from(text).toString("base64")}`)
    expect(module.EMBEDDED_PHONE_APP).toEqual({})
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})


test("large assets preserve distant repeated bytes within the daemon bundle budget", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-large-embed-"))
  try {
    const source = join(root, "phone-app.embedded.ts")
    await writeFile(source, "export const EMBEDDED_PHONE_APP = {};")
    const directory = join(root, "phone")
    await mkdir(directory)
    await writeFile(join(directory, "index.html"), "phone")
    const block = Buffer.alloc(64 * 1024)
    let seed = 0x12345678
    for (let index = 0; index < block.length; index++) {
      seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5
      block[index] = seed & 255
    }
    const large = Buffer.concat([block, Buffer.alloc(4 * 1024 * 1024), block])
    const small = Buffer.from("small: café 🌱")
    await writeFile(join(directory, "large.bin"), large)
    await writeFile(join(directory, "small.bin"), small)
    const plugin = await embeddedPhoneAppPlugin(directory, source)
    const result = await Bun.build({ entrypoints: [source], target: "bun", plugins: [plugin] })
    expect(result.success).toBe(true)
    const module = await import(`data:text/javascript;base64,${Buffer.from(await result.outputs[0]!.text()).toString("base64")}`)
    const defaultCompressed = (data: Buffer) => brotliCompressSync(data, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } })
    expect(Buffer.from(module.EMBEDDED_PHONE_APP["/large.bin"], "base64").byteLength).toBeLessThan(defaultCompressed(large).byteLength)
    expect(Buffer.from(module.EMBEDDED_PHONE_APP["/small.bin"], "base64")).toEqual(defaultCompressed(small))
    const app = phoneAppFromEmbedded(module.EMBEDDED_PHONE_APP)!
    expect(Buffer.from(await (await app.file("/large.bin"))!.body.arrayBuffer())).toEqual(large)
    expect(Buffer.from(await (await app.file("/small.bin"))!.body.arrayBuffer())).toEqual(small)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
