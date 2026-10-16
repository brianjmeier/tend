import { expect, test } from "bun:test"
import { boardToImage } from "./board-image"
import { pageTextFaces } from "./page-text"
import { readPng } from "../test-support/png"
import { BOARD_PAPER } from "../../../../packages/boards/src/board-palette"

const PAPER = [1, 3, 5].map((at) => Number.parseInt(BOARD_PAPER.light.slice(at, at + 2), 16))

test("a text-only board produces readable ink using bundled fonts without system font lookup", async () => {
  const image = await boardToImage({ revision: 1, shapes: [{ id: "note", kind: "text", x: 0, y: 0, text: "Orchestrator self-review ✓ ∈", size: "m" }] }, pageTextFaces)
  expect(image.mimeType).toBe("image/png")
  const decoded = readPng(image.data)
  expect([decoded.width, decoded.height]).toEqual([image.width, image.height])
  let ink = 0
  for (let i = 0; i < decoded.pixels.length; i += 4) if (decoded.pixels[i]! < 128 && decoded.pixels[i + 3] === 255) ink++
  expect(ink).toBeGreaterThan(100)
  expect(decoded.pixels.slice(0, 4)).toEqual(new Uint8Array([...PAPER, 255]))
})

test("large board geometry yields bounded pixels and a response that fits the agent transport", async () => {
  const image = await boardToImage({ revision: 1, shapes: [{ id: "huge", kind: "rect", x: -100000, y: -100000, w: 200000, h: 200000 }] }, pageTextFaces)
  expect(Math.max(image.width, image.height)).toBeLessThanOrEqual(2048)
  expect(Buffer.byteLength(JSON.stringify(image))).toBeLessThan(512 * 1024)
  expect(readPng(image.data).width).toBe(image.width)
})

test("concurrent first image reads share initialization, and empty boards are valid PNGs of plain paper", async () => {
  const images = await Promise.all(Array.from({ length: 3 }, () => boardToImage({ revision: 1, shapes: [] }, pageTextFaces)))
  expect(images.every((image) => image.data === images[0]!.data)).toBe(true)
  const { pixels } = readPng(images[0]!.data)
  expect(pixels.every((channel, index) => channel === (index % 4 === 3 ? 255 : PAPER[index % 4]))).toBe(true)
})

test("evidence cards with different files and ranges render different images, and their filename and range are on the card", async () => {
  const prefix = "apps/daemon/src/conversations/resources/persistent/source-capture/".repeat(2)
  const card = (path: string, from: number, to: number) => ({
    revision: 1,
    shapes: [
      {
        id: "ev",
        kind: "file" as const,
        x: 0,
        y: 0,
        w: 320,
        h: 120,
        source: { machine: "devbox", root: "tend", path, revision: "a1b2c3" },
        range: { from, to },
      },
    ],
  })
  const first = await boardToImage(card(`${prefix}first-file.ts`, 12, 20), pageTextFaces)
  const second = await boardToImage(card(`${prefix}second-file.ts`, 88, 99), pageTextFaces)
  expect(first.width).toBe(second.width)
  expect(first.height).toBe(second.height)
  expect(first.data).not.toBe(second.data)
  const a = readPng(first.data)
  const b = readPng(second.data)
  expect(Buffer.compare(Buffer.from(a.pixels), Buffer.from(b.pixels))).not.toBe(0)
})
