import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { brotliCompressSync, constants } from "node:zlib"

const compress = (bytes: Uint8Array) => brotliCompressSync(bytes, {
  params: { [constants.BROTLI_PARAM_QUALITY]: 6 },
}).toString("base64")

export const boardImageAssets = () => ({
  wasm: compress(readFileSync(fileURLToPath(import.meta.resolve("@resvg/resvg-wasm/index_bg.wasm")))),
  symbols: compress(readFileSync(new URL("./assets/NotoSansSymbols2.ttf", import.meta.url))),
  math: compress(readFileSync(new URL("./assets/NotoSansMath.ttf", import.meta.url))),
  font: compress(readFileSync(new URL("./assets/Arimo.ttf", import.meta.url))),
})
