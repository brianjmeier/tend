/** Decode the bounded RGBA PNGs produced by the rasterizer for pixel tests. */
import { inflateSync } from "node:zlib"
export const readPng = (data: string) => {
  const png = Buffer.from(data, "base64")
  if (png.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a") throw new Error("not PNG")
  const width = png.readUInt32BE(16), height = png.readUInt32BE(20)
  if (png[24] !== 8 || png[25] !== 6 || png[28] !== 0) throw new Error("expected noninterlaced RGBA8")
  const chunks: Buffer[] = []
  for (let offset = 8; offset < png.length;) {
    const length = png.readUInt32BE(offset)
    if (png.toString("ascii", offset + 4, offset + 8) === "IDAT") chunks.push(png.subarray(offset + 8, offset + 8 + length))
    offset += length + 12
  }
  const scan = inflateSync(Buffer.concat(chunks)), stride = width * 4
  const pixels = new Uint8Array(stride * height)
  for (let y = 0; y < height; y++) {
    const filter = scan[y * (stride + 1)]!
    for (let x = 0; x < stride; x++) {
      const i = y * stride + x
      const left = x >= 4 ? pixels[i - 4]! : 0
      const up = y > 0 ? pixels[i - stride]! : 0
      const upperLeft = y > 0 && x >= 4 ? pixels[i - stride - 4]! : 0
      const prediction = left + up - upperLeft
      const dl = Math.abs(prediction - left), du = Math.abs(prediction - up), dc = Math.abs(prediction - upperLeft)
      const paeth = dl <= du && dl <= dc ? left : du <= dc ? up : upperLeft
      const predictors = [0, left, up, Math.floor((left + up) / 2), paeth]
      if (predictors[filter] === undefined) throw new Error("unknown PNG filter")
      pixels[i] = (scan[y * (stride + 1) + 1 + x]! + predictors[filter]!) & 255
    }
  }
  return { width, height, pixels }
}
