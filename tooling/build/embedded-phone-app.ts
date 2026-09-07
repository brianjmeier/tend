import { readFile, readdir, realpath } from "node:fs/promises"
import { join, relative, resolve } from "node:path"
import { brotliCompressSync, constants } from "node:zlib"

/** Each build captures its own immutable assets. No source file is rewritten. */
export const embeddedPhoneAppPlugin = async (
  directory: string,
  modulePath: string,
): Promise<Bun.BunPlugin> => {
  let paths: string[] = []
  try {
    const entries = await readdir(directory, { recursive: true, withFileTypes: true })
    paths = entries.filter((entry) => entry.isFile()).map((entry) =>
      "/" + relative(directory, join(entry.parentPath, entry.name)).split("\\").join("/"),
    ).sort()
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error
  }
  const assets: Record<string, string> = {}
  if (paths.includes("/index.html")) {
    for (const path of paths) {
      // The matching private reader is phoneAppFromEmbedded; every host ships both.
      assets[path] = brotliCompressSync(await readFile(join(directory, path.slice(1))), {
        params: { [constants.BROTLI_PARAM_QUALITY]: 11 },
      }).toString("base64")
    }
  }
  const canonicalModulePath = await realpath(modulePath)
  const contents = `export const EMBEDDED_PHONE_APP = ${JSON.stringify(assets)};`
  return {
    name: "embedded-phone-app",
    setup(build) {
      build.onLoad({ filter: /phone-app\.embedded\.ts$/ }, (args) => {
        if (resolve(args.path) !== canonicalModulePath) return undefined
        return { contents, loader: "ts" }
      })
    },
  }
}
