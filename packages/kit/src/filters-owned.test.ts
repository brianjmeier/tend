import { describe, expect, test } from "bun:test"
import { fileURLToPath } from "node:url"

const ROOT = fileURLToPath(new URL("../../../", import.meta.url))
const SCANNED = ["packages/renderer/src", "packages/kit/src", "examples/stations"]
const OWNER = "packages/kit/src/filters.ts"

const FILTER_MACHINERY: ReadonlyArray<{ readonly shape: string; readonly pattern: RegExp }> = [
  { shape: "a filter command-center row", pattern: /["'`]filters:/ },
  { shape: "a way back to filters", pattern: /Back to filters/ },
  { shape: "filter settings", pattern: /Save as default|Reset filters|Clear filters/ },
  { shape: "an \"or\" clause", pattern: /Add an “or” clause/ },
  { shape: "a filter matcher or mode builder", pattern: /(?:const|function)\s+(?:matchFilter|filterCommandCenter|filterAsks|matches\w*Filters?|\w*[Ff]ilters?(?:Mode|CommandCenter))\b\s*(?:=(?!\s*useRef\b)|[(<])/ },
  { shape: "facet toggling", pattern: /\btoggled?\(\s*(?:filters?|clause)\b|(?:const|function)\s+(?:withFacet|withoutFacet|facetMode|filterSections)\b/ },
]

const isSource = (path: string): boolean => !/\.(test|spec)\.[jt]sx?$/.test(path) && !path.includes("/node_modules/")
const isAdapter = (path: string): boolean => /(?:^|[/-])filter-adapter\.tsx?$/.test(path)

const sources = async (): Promise<readonly { readonly path: string; readonly text: string }[]> => {
  const glob = new Bun.Glob("**/*.{ts,tsx}")
  const found = await Promise.all(SCANNED.map(async (root) => (await Array.fromAsync(glob.scan({ cwd: `${ROOT}${root}`, onlyFiles: true, followSymlinks: false }))).map((path) => `${root}/${path}`)))
  return Promise.all(found.flat().filter(isSource).map(async (path) => ({ path, text: await Bun.file(`${ROOT}${path}`).text() })))
}

const strayShapes = (text: string): readonly string[] => FILTER_MACHINERY.filter(({ pattern }) => pattern.test(text)).map(({ shape }) => shape)

const files = await sources()

describe("one filter library", () => {
  test("the renderer, kit and every example station build filters only through kit's filter library and a page's adapter, never a second copy", () => {
    const strays = files.flatMap(({ path, text }) => (path === OWNER || isAdapter(path) ? [] : strayShapes(text).map((shape) => `${path}: ${shape}`)))
    expect(strays).toEqual([])
  })

  test("the scan catches a station's own command center, facet toggler and matcher", () => {
    expect(strayShapes(`onSelect: () => applyFacet({ ...filters, authors: toggle(filters.authors, author) })`)).toEqual(["facet toggling"])
    expect(strayShapes(`if (facet === "status") return { ...clause, status: toggled(clause.status ?? NOT_DONE, value) }`)).toEqual(["facet toggling"])
    expect(strayShapes(`{ id: "clear", title: "Clear filters", subtitle: "All pull requests" }`)).toEqual(["filter settings"])
    expect(strayShapes(`export const matchesPrFilters = (row, filters, query = "") => true`)).toEqual(["a filter matcher or mode builder"])
  })

  test("the scan reaches the example stations", () => {
    expect(files.some(({ path }) => path.startsWith("examples/stations/brian/lib/pr-station/"))).toBe(true)
    expect(files.some(({ path }) => path.startsWith("examples/stations/brian/stations/backlog/"))).toBe(true)
  })

  test("the library itself still holds every shape the scan looks for", () => {
    const owner = files.find(({ path }) => path === OWNER)!.text
    expect(FILTER_MACHINERY.filter(({ shape, pattern }) => shape !== "a way back to filters" && shape !== "facet toggling" && !pattern.test(owner)).map(({ shape }) => shape)).toEqual([])
  })
})
