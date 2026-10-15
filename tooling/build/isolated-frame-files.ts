import type { Plugin } from "vite"

export const ISOLATED_FRAME_PAGE = "isolated-view.html"
export const ISOLATED_FRAME_FILES = "isolated-frame-files.json"

type Chunk = {
  readonly type: "chunk"
  readonly fileName: string
  readonly isEntry: boolean
  readonly facadeModuleId: string | null
  readonly imports: readonly string[]
  readonly dynamicImports: readonly string[]
  readonly viteMetadata?: { readonly importedCss: ReadonlySet<string>; readonly importedAssets: ReadonlySet<string> }
}
type Asset = { readonly type: "asset"; readonly fileName: string; readonly source: string | Uint8Array }
export type FrameBundle = Readonly<Record<string, Chunk | Asset | { readonly type: string }>>

const isChunk = (item: FrameBundle[string] | undefined): item is Chunk => item?.type === "chunk"
const isAsset = (item: FrameBundle[string] | undefined): item is Asset => item?.type === "asset"

const absoluteUrls = (css: string): string[] =>
  [...css.matchAll(/url\(\s*["']?(\/[^"')\s]+)["']?\s*\)/g)].flatMap(match => match[1]!.startsWith("//") ? [] : [match[1]!])

export const isolatedFrameFiles = (bundle: FrameBundle, page: string): readonly string[] => {
  const entry = Object.values(bundle).find((item): item is Chunk => isChunk(item) && item.isEntry && (item.facadeModuleId ?? "").endsWith(`/${page}`))
  if (entry === undefined) throw new Error(`The build emitted no entry for ${page}.`)
  const files = new Set<string>([page])
  const waiting = [entry.fileName]
  const seen = new Set<string>()
  while (waiting.length > 0) {
    const name = waiting.pop()!
    if (seen.has(name)) continue
    seen.add(name)
    files.add(name)
    const item = bundle[name]
    if (isChunk(item)) {
      waiting.push(...item.imports, ...item.dynamicImports)
      for (const css of item.viteMetadata?.importedCss ?? []) waiting.push(css)
      for (const asset of item.viteMetadata?.importedAssets ?? []) waiting.push(asset)
    } else if (isAsset(item) && name.endsWith(".css")) {
      const text = typeof item.source === "string" ? item.source : new TextDecoder().decode(item.source)
      for (const url of absoluteUrls(text)) files.add(url.slice(1))
    }
  }
  return [...files].map(file => `/${file}`).sort()
}

export const isolatedFrameFilesPlugin = (): Plugin => ({
  name: "tend-isolated-frame-files",
  enforce: "post",
  generateBundle(_options, bundle) {
    this.emitFile({
      type: "asset",
      fileName: ISOLATED_FRAME_FILES,
      source: `${JSON.stringify(isolatedFrameFiles(bundle as unknown as FrameBundle, ISOLATED_FRAME_PAGE), null, 2)}\n`,
    })
  },
})
