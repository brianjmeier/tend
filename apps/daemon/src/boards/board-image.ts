import { brotliDecompressSync } from "node:zlib"
import { initWasm, Resvg } from "@resvg/resvg-wasm"
import type { BoardRecord } from "../../../../packages/boards/src/board-geometry"
import type { PageFaces } from "../../../../packages/boards/src/board-page-face"
import { boardToSvg } from "../../../../packages/boards/src/board-svg"
import { boardImageAssets } from "./board-image-assets.macro" with { type: "macro" }

const assets = boardImageAssets()
const MAX_SIDE = 2048
const MAX_PNG_BYTES = 350 * 1024
let ready: Promise<void> | undefined
let fonts: Uint8Array[] | undefined

export const boardToImage = async (board: BoardRecord, faces: PageFaces): Promise<{
  mimeType: "image/png"; data: string; width: number; height: number
}> => {
  const image = boardToSvg(board, faces)
  if (![image.width, image.height].every((value) => Number.isFinite(value) && value > 0)) {
    throw new Error("The board's drawing bounds cannot be rendered as an image.")
  }
  await (ready ??= initWasm(brotliDecompressSync(Buffer.from(assets.wasm, "base64"))))
  fonts ??= [assets.font, assets.symbols, assets.math].map((data) => brotliDecompressSync(Buffer.from(data, "base64")))
  const longest = Math.max(image.width, image.height)
  for (let side = Math.min(MAX_SIDE, Math.ceil(longest * 2)); side >= 128; side = Math.floor(side * 0.75)) {
    const renderer = new Resvg(image.svg, {
      background: "white",
      fitTo: { mode: image.width >= image.height ? "width" : "height", value: side },
      font: { fontBuffers: fonts, defaultFontFamily: "Arimo", sansSerifFamily: "Arimo" },
    })
    try {
      const rendered = renderer.render()
      try {
        const png = rendered.asPng()
        if (png.length <= MAX_PNG_BYTES) {
          return { mimeType: "image/png", data: Buffer.from(png).toString("base64"), width: rendered.width, height: rendered.height }
        }
      } finally { rendered.free() }
    } finally { renderer.free() }
  }
  throw new Error("The board image is too detailed to fit in a tool response.")
}
