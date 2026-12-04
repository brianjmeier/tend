import { describe, expect, test } from "bun:test"

import type { Random } from "../../../../packages/world/src/index"
import { FAKE_START, manualClock, memFiles, seededRandom } from "../../../../packages/world/src/fake"
import { SEGMENT_BYTES } from "../../../../packages/protocol/src/index"
import { KEPT_BYTES, kept } from "./caps"
import { openedAfter, rowLine, STOPPED_NOTE, transcript, WHOLES_BYTES, type TurnRow } from "./transcript"

const PATH = "/tend/turns/t-builder/rows.ndjson"
const SEED = 20261204n
const WHOLE = { kind: "whole" } as const

type Draw = { readonly below: (n: number) => number; readonly pick: <T>(from: readonly T[]) => T; readonly coin: () => boolean }

const drawing = (random: Random): Draw => {
  const below = (n: number): number => {
    const bytes = new Uint8Array(4)
    random.fill(bytes)
    return new DataView(bytes.buffer).getUint32(0, true) % n
  }
  return { below, pick: (from) => from[below(from.length)]!, coin: () => below(2) === 0 }
}

const at = (seconds: number): string => new Date(FAKE_START + seconds * 1_000).toISOString()

const WORDS = ["build the shelf", "é", "naïve café", "😀 done", "日本語の行", "a\nb", " "] as const

type Meaning = { readonly kind: "opened"; readonly seconds: number } | { readonly kind: "settled" } | { readonly kind: "neither" }

type Line = { readonly text: string; readonly seconds: number | null; readonly meaning: Meaning }

const NEITHER: Meaning = { kind: "neither" }

const rowsOf = (draw: Draw): readonly [TurnRow, Meaning][] => {
  const words = draw.pick(WORDS)
  return [
    [{ kind: "person", words, id: null, files: [], how: { kind: "typed" } }, NEITHER],
    [{ kind: "mail", from: { kind: "tend" }, words, about: { kind: "nothing" } }, NEITHER],
    [{ kind: "agent", words, ended: WHOLE }, NEITHER],
    [STOPPED_NOTE, { kind: "settled" }],
    [{ kind: "note", words, detail: null }, NEITHER],
  ]
}

const lineDrawn = (draw: Draw): Line => {
  const roll = draw.below(7)
  if (roll === 5) return { text: `{"at":"${draw.pick(WORDS)}", not json}\n`, seconds: null, meaning: NEITHER }
  if (roll === 6) return { text: "\n", seconds: null, meaning: NEITHER }
  const [row, meaning] = rowsOf(draw)[roll]!
  const seconds = draw.below(20)
  const opens = roll === 0 || roll === 1
  return { text: rowLine(at(seconds), row), seconds, meaning: opens ? { kind: "opened", seconds } : meaning }
}

const forwardOracle = (lines: readonly Line[], since: number): string | null => {
  const seen = lines.flatMap((line): Meaning[] => {
    if (line.seconds === null) return []
    if (line.seconds <= since) return [{ kind: "settled" }]
    return line.meaning.kind === "neither" ? [] : [line.meaning]
  })
  const last = seen[seen.length - 1]
  return last !== undefined && last.kind === "opened" ? at(last.seconds) : null
}

const conversationDrawn = (draw: Draw): { readonly bytes: Uint8Array; readonly lines: readonly Line[] } => {
  const lines = Array.from({ length: draw.below(12) }, () => lineDrawn(draw))
  const whole = new TextEncoder().encode(lines.map((line) => line.text).join(""))
  const torn = new TextEncoder().encode(lineDrawn(draw).text)
  const tail = draw.coin() ? torn.subarray(0, draw.below(torn.length)) : new Uint8Array()
  const bytes = new Uint8Array(whole.length + tail.length)
  bytes.set(whole)
  bytes.set(tail, whole.length)
  return { bytes, lines }
}

describe("whether a conversation opened a turn after a time, over drawn conversations", () => {
  test("any chunk size gives what one whole read gives, and both give what a forward scan gives", async () => {
    const draw = drawing(seededRandom(SEED))
    const wrong: unknown[] = []
    for (let one = 0; one < 150; one += 1) {
      const { bytes, lines } = conversationDrawn(draw)
      const files = memFiles()
      await files.writePrivate(PATH, bytes)
      const since = draw.below(20)
      const expected = forwardOracle(lines, since)
      const chunks = [1 + draw.below(4), 1 + draw.below(64), 1 + draw.below(bytes.length + 2), bytes.length + 1]
      const found = await Promise.all(chunks.map((chunk) => openedAfter(files, PATH, at(since), chunk)))
      if (found.some((answer) => answer !== expected)) wrong.push({ text: new TextDecoder().decode(bytes), since, chunks, found, expected })
    }
    expect(wrong).toEqual([])
  })
})

const PIECES = ["a", "é", "€", "😀", "\n", "日"] as const

const textDrawn = (draw: Draw): string => {
  const runs: string[] = []
  let bytes = 0
  const target = KEPT_BYTES + SEGMENT_BYTES + draw.below(2 * SEGMENT_BYTES)
  while (bytes < target) {
    const piece = draw.pick(PIECES)
    const run = piece.repeat(1 + draw.below(SEGMENT_BYTES / 4))
    runs.push(run)
    bytes += new TextEncoder().encode(run).length
  }
  return runs.join("")
}

describe("the whole of a cut text, read in segments, over drawn texts", () => {
  test("no segment splits a character or passes 64 KiB, and the segments rejoined are the text", async () => {
    const draw = drawing(seededRandom(SEED + 1n))
    const wrong: unknown[] = []
    for (let one = 0; one < 6; one += 1) {
      const whole = textDrawn(draw)
      const made = kept(whole)
      const store = transcript(memFiles(), manualClock(FAKE_START), PATH, WHOLES_BYTES)
      const [row] = await store.keep([{ row: { kind: "tool", tool: "read", input: { kind: "unsaid" }, output: made.text, outcome: { kind: "done" }, cut: made.cut, edits: { files: [], cut: WHOLE } }, wholes: made.whole === null ? [] : [{ part: "output", text: made.whole }] }])
      const segments: string[] = []
      let from: number | null = 0
      while (from !== null) {
        const read = await store.whole(row!.n, "output", from)
        if (read.kind === "refused") throw new Error(read.why)
        segments.push(read.segment.text)
        from = read.segment.next
      }
      const oversized = segments.filter((segment) => new TextEncoder().encode(segment).length > SEGMENT_BYTES)
      const broken = segments.filter((segment) => segment.includes("�"))
      if (segments.join("") !== whole || oversized.length + broken.length > 0) wrong.push({ length: whole.length, segments: segments.length, oversized: oversized.length, broken: broken.length })
    }
    expect(wrong).toEqual([])
  })
})
