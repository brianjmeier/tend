import { expect, test } from "bun:test"
import { boardToImage } from "./board-image"
import { readPng } from "../test-support/png"

test("a text-only board produces readable ink using bundled fonts without system font lookup", async () => {
  const image = await boardToImage({ revision: 1, shapes: [{ id: "note", kind: "text", x: 0, y: 0, text: "Orchestrator self-review ✓ ∈", size: "m" }] })
  expect(image.mimeType).toBe("image/png")
  const decoded = readPng(image.data)
  expect([decoded.width, decoded.height]).toEqual([image.width, image.height])
  let ink = 0
  for (let i = 0; i < decoded.pixels.length; i += 4) if (decoded.pixels[i]! < 128 && decoded.pixels[i + 3] === 255) ink++
  expect(ink).toBeGreaterThan(100)
  expect(decoded.pixels.slice(0, 4)).toEqual(new Uint8Array([255, 255, 255, 255]))
})

test("large board geometry yields bounded pixels and a response that fits the agent transport", async () => {
  const image = await boardToImage({ revision: 1, shapes: [{ id: "huge", kind: "rect", x: -100000, y: -100000, w: 200000, h: 200000 }] })
  expect(Math.max(image.width, image.height)).toBeLessThanOrEqual(2048)
  expect(Buffer.byteLength(JSON.stringify(image))).toBeLessThan(512 * 1024)
  expect(readPng(image.data).width).toBe(image.width)
})

test("concurrent first image reads share initialization, and empty boards are valid white PNGs", async () => {
  const images = await Promise.all(Array.from({ length: 3 }, () => boardToImage({ revision: 1, shapes: [] })))
  expect(images.every((image) => image.data === images[0]!.data)).toBe(true)
  const { pixels } = readPng(images[0]!.data)
  expect(pixels.every((channel) => channel === 255)).toBe(true)
})
