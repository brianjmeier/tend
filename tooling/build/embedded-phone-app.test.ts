import { expect, test } from "bun:test"
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { embeddedPhoneAppPlugin } from "./embedded-phone-app"

test("concurrent builds embed their own assets without rewriting shared source", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-embed-"))
  try {
    const source = join(root, "phone-app.embedded.ts")
    const stub = "export const EMBEDDED_PHONE_APP = {};"
    await writeFile(source, stub)
    const builds = await Promise.all(["one", "two"].map(async (label) => {
      const directory = join(root, label)
      await mkdir(directory)
      await writeFile(join(directory, "index.html"), label)
      const plugin = await embeddedPhoneAppPlugin(directory, source)
      const result = await Bun.build({ entrypoints: [source], target: "bun", plugins: [plugin] })
      expect(result.success).toBe(true)
      const text = await result.outputs[0]!.text()
      const module = await import(`data:text/javascript;base64,${Buffer.from(text).toString("base64")}`)
      return new TextDecoder().decode(Bun.gunzipSync(Buffer.from(module.EMBEDDED_PHONE_APP["/index.html"], "base64")))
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
