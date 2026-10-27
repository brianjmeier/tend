import { describe, expect, test } from "bun:test"
import { fileURLToPath } from "node:url"

const ROOT = fileURLToPath(new URL("../../../", import.meta.url))
const SCANNED = ["packages/renderer/src", "packages/kit/src"]
const OWNER = "packages/kit/src/filters.ts"

const FILTER_MACHINERY: ReadonlyArray<{ readonly shape: string; readonly pattern: RegExp }> = [
  { shape: "a filter command-center row", pattern: /["'`]filters:/ },
  { shape: "a way back to filters", pattern: /Back to filters/ },
  { shape: "filter settings", pattern: /Save as default|Reset filters|Clear filters/ },
  { shape: "an \"or\" clause", pattern: /Add an “or” clause/ },
  { shape: "a filter matcher or mode builder", pattern: /(?:const|function)\s+(?:matchFilter|filterCommandCenter|filterAsks|\w*[Ff]ilters?(?:Mode|CommandCenter))\b\s*[=(<]/ },
]

const isSource = (path: string): boolean => !/\.(test|spec)\.[jt]sx?$/.test(path)

const sources = async (): Promise<readonly { readonly path: string; readonly text: string }[]> => {
  const glob = new Bun.Glob("**/*.{ts,tsx}")
  const found = await Promise.all(SCANNED.map(async (root) => (await Array.fromAsync(glob.scan({ cwd: `${ROOT}${root}`, onlyFiles: true }))).map((path) => `${root}/${path}`)))
  return Promise.all(found.flat().filter(isSource).map(async (path) => ({ path, text: await Bun.file(`${ROOT}${path}`).text() })))
}

const files = await sources()

describe("one filter library", () => {
  test("the renderer and kit build filters only through kit's filter library, never a second copy", () => {
    const strays = files.flatMap(({ path, text }) =>
      path === OWNER ? [] : FILTER_MACHINERY.filter(({ pattern }) => pattern.test(text)).map(({ shape }) => `${path}: ${shape}`),
    )
    expect(strays).toEqual([])
  })

  test("the library itself still holds every shape the scan looks for", () => {
    const owner = files.find(({ path }) => path === OWNER)!.text
    expect(FILTER_MACHINERY.filter(({ shape, pattern }) => shape !== "a way back to filters" && !pattern.test(owner)).map(({ shape }) => shape)).toEqual([])
  })
})
