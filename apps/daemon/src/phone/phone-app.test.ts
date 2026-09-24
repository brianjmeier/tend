import { afterAll as removeTemporaryDirectoriesAfterAll } from "bun:test"
import { rm as removeTemporaryDirectory } from "node:fs/promises"

const createdTemporaryDirectories: string[] = []
const mkdtemp = async (prefix: string): Promise<string> => {
  const directory = await createTemporaryDirectory(prefix)
  createdTemporaryDirectories.push(directory)
  return directory
}

import { describe, expect, test } from "bun:test"
import { mkdir, mkdtemp as createTemporaryDirectory, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { brotliCompressSync } from "node:zlib"

import {
  contentTypeFor,
  PHONE_PAGE_CSP,
  phoneAppFromDirectory,
  phoneAppFromEmbedded,
  normalizePhoneAppPath,
  resolvePhoneApp,
} from "./phone-app"

const dist = async () => {
  const directory = await mkdtemp(join(tmpdir(), "tend-mobile-dist-"))
  await mkdir(join(directory, "assets"))
  await writeFile(join(directory, "index.html"), "<h1>Tend</h1>")
  await writeFile(join(directory, "assets", "app-abc.js"), "console.log(1)")
  await writeFile(join(directory, "manifest.webmanifest"), "{}")
  return directory
}

describe("paths", () => {
  test("/ is the index; dot segments and empty segments are refused", () => {
    expect(normalizePhoneAppPath("/")).toBe("/index.html")
    expect(normalizePhoneAppPath("/assets/a.js")).toBe("/assets/a.js")
    expect(normalizePhoneAppPath("/../etc/passwd")).toBeUndefined()
    expect(normalizePhoneAppPath("/assets//a.js")).toBeUndefined()
    expect(normalizePhoneAppPath("/./x")).toBeUndefined()
    expect(normalizePhoneAppPath("assets/a.js")).toBeUndefined()
  })

  test("content types by extension, octet-stream otherwise", () => {
    expect(contentTypeFor("/index.html")).toBe("text/html; charset=utf-8")
    expect(contentTypeFor("/manifest.webmanifest")).toBe(
      "application/manifest+json; charset=utf-8",
    )
    expect(contentTypeFor("/fonts/caveat.woff2")).toBe("font/woff2")
    expect(contentTypeFor("/x.unknown")).toBe("application/octet-stream")
  })
})

describe("a directory", () => {
  test("serves its files with the right caching, and nothing outside it", async () => {
    const directory = await dist()
    const outside = await mkdtemp(join(tmpdir(), "tend-outside-"))
    await writeFile(join(outside, "secret.txt"), "no")
    await symlink(join(outside, "secret.txt"), join(directory, "link.txt"))
    const source = phoneAppFromDirectory(directory)

    const index = await source.file("/")
    expect(await index?.body.text()).toBe("<h1>Tend</h1>")
    expect(index?.contentType).toBe("text/html; charset=utf-8")
    expect(index?.cacheControl).toBe("no-store")
    /* The page carries the policy that keeps a drawing off the network; a script does not. */
    expect(index?.contentSecurityPolicy).toBe(PHONE_PAGE_CSP)
    expect(PHONE_PAGE_CSP).toContain("img-src 'self' data:")
    expect(PHONE_PAGE_CSP).toContain("default-src 'self'")

    const asset = await source.file("/assets/app-abc.js")
    expect(asset?.cacheControl).toBe("public, max-age=31536000, immutable")
    expect(asset?.contentSecurityPolicy).toBeUndefined()

    expect(await source.file("/missing.js")).toBeUndefined()
    expect(await source.file("/assets")).toBeUndefined()
    expect(await source.file("/link.txt")).toBeUndefined()
    expect(await source.file("/../secret.txt")).toBeUndefined()
  })
})

describe("the embedded build", () => {
  test("owns its bytes after build time instead of depending on source files", async () => {
    const embedded = (value: string | Uint8Array): string =>
      brotliCompressSync(value).toString("base64")
    expect(phoneAppFromEmbedded({})).toBeUndefined()
    expect(
      phoneAppFromEmbedded({
        "/assets/a.js": embedded("console.log(1)"),
      }),
    ).toBeUndefined()
    const source = phoneAppFromEmbedded({
      "/index.html": embedded("<h1>Tend</h1>"),
      "/assets/app-abc.js": embedded("console.log(1)"),
      "/icons/tend.png": embedded(new Uint8Array([0, 1, 2, 255])),
    })!
    expect(await (await source.file("/"))?.body.text()).toBe("<h1>Tend</h1>")
    expect((await source.file("/assets/app-abc.js"))?.contentType).toBe(
      "text/javascript; charset=utf-8",
    )
    expect(
      new Uint8Array(await (await source.file("/icons/tend.png"))!.body.arrayBuffer()),
    ).toEqual(new Uint8Array([0, 1, 2, 255]))
    expect(await source.file("/manifest.webmanifest")).toBeUndefined()
  })

  test("the environment's directory wins over the embedded build", async () => {
    const directory = await dist()
    const fromEnv = resolvePhoneApp({
      env: { TEND_MOBILE_APP_DIR: directory },
      embedded: {},
    })
    expect(await (await fromEnv?.file("/"))?.body.text()).toBe("<h1>Tend</h1>")
    expect(resolvePhoneApp({ env: {}, embedded: {} })).toBeUndefined()
    expect(resolvePhoneApp({ env: { TEND_MOBILE_APP_DIR: "" }, embedded: {} })).toBeUndefined()
  })
})

removeTemporaryDirectoriesAfterAll(async () => {
  await Promise.all(createdTemporaryDirectories.splice(0).map((directory) => removeTemporaryDirectory(directory, { recursive: true, force: true })))
})
