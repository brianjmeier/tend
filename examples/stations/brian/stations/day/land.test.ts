import { describe, expect, test } from "bun:test"

import { textName, type Block } from "./block"
import { askLand, decodeLand, encodeLand, heardLands, landDrawnOf, landInputOf, membersOf } from "./land"
import type { PrFeed, PrItem } from "./lib/pr-items"
import { decodeState, EMPTY_STATE, encodeState, type State } from "./memory"
import type { DrawnBlock } from "./presentation"

const NOW = Date.parse("2026-09-30T10:00:00Z")
const REF = { repository: "brian/tend", number: 12 }
const pr = (number: number, over: Partial<PrItem> = {}): PrItem => ({
  number, repository: "brian/tend", title: `PR ${number}`, url: `https://github.com/brian/tend/pull/${number}`, reason: "reviewing",
  stack: { root: number, position: 0, parent: null }, isDraft: false, isAutoMergeOn: false, isMine: true, landing: null, updatedAt: NOW, ...over,
})
const up = (number: number, root: number, position: number) => pr(number, { stack: { root, position, parent: number - 1 } })
const feedOf = (items: PrItem[], status: PrFeed["status"] = "fresh"): PrFeed => ({ repository: "brian/tend", publishedAt: NOW, items, status })
const BLOCK: Block = { id: "b-1", name: textName("Land #12 · PR 12", false), start: NOW + 3_600_000, end: NOW + 7_200_000, reason: "", repository: "", pr: REF }
const day: State = { ...EMPTY_STATE, blocks: [BLOCK] }

describe("the pull requests a Land block stands for", () => {
  test("a stack's root stands for the whole stack, bottom first; a PR in the middle, or one rooting nothing, stands alone", () => {
    const feed = feedOf([up(14, 12, 2), pr(12), up(13, 12, 1), pr(20)])
    expect(membersOf(REF, feed).map((item) => item.number)).toEqual([12, 13, 14])
    expect(landInputOf(REF, feed)).toEqual({ stackRoot: REF })
    expect(membersOf({ ...REF, number: 13 }, feed).map((item) => item.number)).toEqual([13])
    expect(landInputOf({ ...REF, number: 20 }, feed)).toEqual({ pr: { ...REF, number: 20 } })
    expect(membersOf({ repository: "other/repo", number: 12 }, feed)).toEqual([])
  })

  test("a block that names no pull request is drawn as it was", () => {
    const plain = { ...BLOCK, pr: undefined }
    const drawn = { id: "b-1", headline: "Not started", menu: [], children: [] } as unknown as DrawnBlock
    expect(landDrawnOf({ ...day, blocks: [plain] }, feedOf([pr(12)]), NOW)(drawn)).toBe(drawn)
  })
})

describe("asking PRs to land", () => {
  test("is refused on a block with no pull request and on one PRs lists no more", () => {
    expect(() => askLand({ ...day, blocks: [{ ...BLOCK, pr: undefined }] }, "b-1", feedOf([pr(12)]), NOW)).toThrow("only a Land block lands")
    expect(() => askLand(day, "b-1", feedOf([pr(20)]), NOW)).toThrow("#12 is not among PRs' pull requests")
  })

  test("an answer that is not a land is a refusal; a land taken keeps the PRs it lands", () => {
    const asked = askLand(day, "b-1", feedOf([pr(12)]), NOW)
    expect(asked.state.log.at(-1)!.what).toBe("asked PRs to land #12 · Land #12 · PR 12")
    const odd = heardLands(asked.state, new Map([["land-b-1", { state: "settled" as const, result: { accepted: false }, at: "" }]]), NOW)
    expect(odd.state.lands[0]).toMatchObject({ state: "refused", reason: "PRs answered with no land." })
    const taken = heardLands(asked.state, new Map([["land-b-1", { state: "settled" as const, result: { accepted: true, prs: [12] }, at: "" }]]), NOW)
    expect(taken).toMatchObject({ heard: ["land-b-1"], state: { lands: [{ state: "accepted", prs: [12] }] } })
    expect(() => askLand(taken.state, "b-1", feedOf([pr(12)]), NOW)).toThrow("PRs is landing it")
  })
})

test("a Land block and its land read back as written", () => {
  const ask = { block: "b-1", id: "land-b-1", state: "refused" as const, reason: "Draft.", prs: [], at: NOW }
  expect(decodeLand(JSON.parse(JSON.stringify(encodeLand(ask))))).toEqual(ask)
  const state = { ...day, lands: [ask] }
  expect(decodeState(JSON.parse(JSON.stringify(encodeState(state))))).toEqual(state)
  expect(() => decodeState({ ...JSON.parse(JSON.stringify(encodeState(state))), blocks: [{ ...encodeState(state).blocks[0], pr: { repository: "x", number: -1 } }] })).toThrow("block")
})
