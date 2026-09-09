/** Embed compressed raster assets in both compiled and bundled daemons. */
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { gzipSync } from "node:zlib"

export const boardImageAssets = () => ({
  wasm: gzipSync(readFileSync(fileURLToPath(import.meta.resolve("@resvg/resvg-wasm/index_bg.wasm")))).toString("base64"),
  symbols: gzipSync(readFileSync(new URL("./assets/NotoSansSymbols2.ttf", import.meta.url))).toString("base64"),
  math: gzipSync(readFileSync(new URL("./assets/NotoSansMath.ttf", import.meta.url))).toString("base64"),
  font: gzipSync(readFileSync(new URL("./assets/Arimo.ttf", import.meta.url))).toString("base64"),
})
