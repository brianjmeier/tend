import { describe, expect, test } from "bun:test"

import { textName, type Block } from "./block"
import { askClearLand, askLand, decodeLand, encodeLand, endedLands, heardLands, landCornerOf, landDrawnOf, landInputOf, membersOf, type LandAsk } from "./land"
import type { PrFeed, PrItem, PrLand } from "./lib/pr-items"
import { decodeState, EMPTY_STATE, encodeState, type State } from "./memory"
import { NO_CORNER, type DrawnBlock } from "./presentation"

const NOW = Date.parse("2026-09-30T10:00:00Z")
const REF = { repository: "brian/tend", number: 12 }
const pr = (number: number, over: Partial<PrItem> = {}): PrItem => ({
  number, repository: "brian/tend", title: `PR ${number}`, url: `https://github.com/brian/tend/pull/${number}`, reason: "reviewing",
  stack: { root: number, position: 0, parent: null }, isDraft: false, isMerged: false, isAutoMergeOn: false, isMine: true, landing: null, updatedAt: NOW, ...over,
})
const up = (number: number, root: number, position: number) => pr(number, { stack: { root, position, parent: number - 1 } })
const feedOf = (items: PrItem[], status: PrFeed["status"] = "fresh", lands: PrLand[] = []): PrFeed => ({ repository: "brian/tend", publishedAt: NOW, items, lands, status })
const landOn = (state: PrLand["state"], reason = "", prs = [12, 13]): PrLand => ({ root: 12, prs, state, reason, endedAt: state === "Landing" ? null : NOW })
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

  test("a pull request closed without merging is no stack's: a closed root stands for nothing, a closed PR above leaves the stack", () => {
    const closed = { isClosed: true, reason: "Closed" }
    expect(membersOf(REF, feedOf([pr(12), { ...up(13, 12, 1), ...closed }, up(14, 12, 2)])).map((item) => item.number)).toEqual([12, 14])
    expect(membersOf(REF, feedOf([pr(12, closed), up(13, 12, 1)]))).toEqual([])
  })

  test("while PRs holds a land there, the land's own PRs, bottom first, merged ones listed too (ruling 4)", () => {
    const feed = feedOf([pr(12, { isMerged: true, reason: "Merged", landing: "Merged" }), up(13, 12, 1), up(14, 12, 2)], "fresh", [landOn("Landing", "", [12, 13])])
    expect(membersOf(REF, feed).map((item) => item.number)).toEqual([12, 13])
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

  test("is refused while PRs holds a land there, and once one ended until it is cleared", () => {
    expect(() => askLand(day, "b-1", feedOf([pr(12)], "fresh", [landOn("Landing")]), NOW)).toThrow("PRs is landing it")
    expect(() => askLand(day, "b-1", feedOf([pr(12)], "fresh", [landOn("Held", "#13 CI · failing")]), NOW)).toThrow("Clear it from the block's ⋯ before landing again")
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

const accepted: LandAsk = { block: "b-1", id: "land-b-1", state: "accepted", reason: "", prs: [12, 13], at: NOW - 60_000, end: null }
const drawnBlock = { id: "b-1", title: "Land #12 · PR 12", state: "resting", word: "", headline: "Not started", headlineTone: "none", menu: [{ label: "Delegate to a worker", action: "delegate" }, { label: "Drop", action: "drop", danger: true }], children: [], press: null } as unknown as DrawnBlock

describe("a land ends by itself (rulings 3 and 4)", () => {
  const withAsk = { ...day, lands: [accepted] }

  test("its state is the block's own: Landing, Landed, Held with PRs' reason, Cancelled; a Held land needs Brian", () => {
    const drawn = (land: PrLand) => landDrawnOf(withAsk, feedOf([pr(12), up(13, 12, 1)], "fresh", [land]), NOW)(drawnBlock)
    expect(drawn(landOn("Landing"))).toMatchObject({ state: "working", headline: "Landing", headlineTone: "none", press: { reason: "PRs is landing it; its words stand on each pull request." } })
    expect(drawn(landOn("Landed"))).toMatchObject({ state: "settled", headline: "Landed", headlineTone: "none" })
    expect(drawn(landOn("Held", "#13 CI · failing"))).toMatchObject({ state: "needs", headline: "Held · #13 CI · failing", headlineTone: "warn", needsYou: true })
    expect(drawn(landOn("Cancelled"))).toMatchObject({ state: "resting", headline: "Cancelled" })
    expect(drawn(landOn("Landed")).needsYou).toBeUndefined()
  })

  test("merged members stay as Merged rows; an ended land offers Clear in the block's ⋯ and Land waits until then", () => {
    const feed = feedOf([pr(12, { isMerged: true, reason: "Merged", landing: "Merged" }), up(13, 12, 1)], "fresh", [landOn("Held", "#13 closed without merging")])
    const drawn = landDrawnOf(withAsk, feed, NOW)(drawnBlock)
    expect(drawn.children.map((child) => [child.id, child.word, child.state])).toEqual([["#12", "Merged", "settled"], ["#13", "reviewing", "resting"]])
    expect(drawn.menu).toEqual([{ label: "Drop", action: "drop", danger: true }, { label: "Clear", action: "clearLand" }])
    expect(drawn.press).toMatchObject({ action: "land", reason: "The land ended; Clear it from the block's ⋯ before landing again." })
    expect(landDrawnOf(withAsk, feedOf([pr(12)], "fresh", [landOn("Landing")]), NOW)(drawnBlock).menu.map((item) => item.action)).not.toContain("clearLand")
  })

  test("Day keeps how a land it asked for ended, once, with a Log line; one still landing is left alone", () => {
    expect(endedLands(withAsk, feedOf([pr(12)], "fresh", [landOn("Landing")]), NOW)).toEqual({ state: withAsk, ended: [] })
    const held = endedLands(withAsk, feedOf([pr(12)], "fresh", [landOn("Held", "#13 CI · failing")]), NOW)
    expect(held.state.lands[0]!.end).toEqual({ state: "Held", reason: "#13 CI · failing", at: NOW })
    expect(held.state.log.at(-1)).toEqual({ at: NOW, what: "Land held · #13 CI · failing · Land #12 · PR 12", refers: { kind: "block", id: "b-1" } })
    expect(endedLands(held.state, feedOf([pr(12)], "fresh", [landOn("Held", "#13 CI · failing")]), NOW + 1).state).toBe(held.state)
    expect(endedLands(withAsk, feedOf([pr(12)], "fresh", [landOn("Landed")]), NOW).state.log.at(-1)!.what).toBe("Landed · Land #12 · PR 12")
  })

  test("a land that ended Landed or Held is one corner line that fades, and goes at Brian's next act; a cancelled one is not", () => {
    const landed = endedLands(withAsk, feedOf([pr(12)], "fresh", [landOn("Landed")]), NOW).state
    expect(landCornerOf(landed, NO_CORNER)).toEqual({ key: `land:land-b-1:${NOW}`, words: "Landed · Land #12 · PR 12", reason: "", press: { action: "showRecord", label: "Show in Log", icon: "chevron_r" }, fades: true })
    const acted = { ...landed, undo: { ...landed.undo, last: { ...landed.undo.last, what: "moved", at: NOW + 1 } } }
    expect(landCornerOf(acted, NO_CORNER)).toBe(NO_CORNER)
    const cancelled = endedLands(withAsk, feedOf([pr(12)], "fresh", [landOn("Cancelled")]), NOW).state
    expect(landCornerOf(cancelled, NO_CORNER)).toBe(NO_CORNER)
  })

  test("Clear asks PRs to clear the land by its root; its answer forgets Day's record, its refusal leaves the land ended", () => {
    const feed = feedOf([pr(12)], "fresh", [landOn("Landed")])
    const ended = endedLands(withAsk, feed, NOW).state
    const cleared = askClearLand(ended, "b-1", feed, NOW)
    expect(cleared.request).toEqual({ id: "clear-land-b-1", kind: "clear-land", input: { root: REF } })
    expect(cleared.state.lands[0]!.state).toBe("clearing")
    expect(landDrawnOf(cleared.state, feed, NOW)(drawnBlock).menu.at(-1)).toEqual({ label: "Clear", action: "clearLand", reason: "Clearing is asked; PRs answers on its next pass." })
    const refused = heardLands(cleared.state, new Map([["clear-land-b-1", { state: "refused" as const, refusal: "No land holds #12.", at: "" }]]), NOW)
    expect(refused).toMatchObject({ heard: ["clear-land-b-1"], state: { lands: [{ state: "accepted", end: { state: "Landed" } }] } })
    expect(refused.state.log.at(-1)!.what).toBe("PRs did not clear the land · No land holds #12.")
    const done = heardLands(cleared.state, new Map([["clear-land-b-1", { state: "settled" as const, result: { cleared: true }, at: "" }]]), NOW)
    expect(done.state.lands).toEqual([])
    expect(done.state.log.at(-1)!.what).toBe("Land cleared")
  })

  test("a land PRs lists no more is cleared in Day at once; one still standing is not Clear's", () => {
    const ended = { ...day, lands: [{ ...accepted, end: { state: "Landed" as const, reason: "", at: NOW } }] }
    expect(askClearLand(ended, "b-1", feedOf([pr(12)]), NOW)).toMatchObject({ request: null, state: { lands: [] } })
    expect(() => askClearLand({ ...day, lands: [accepted] }, "b-1", feedOf([pr(12)], "fresh", [landOn("Landing")]), NOW)).toThrow("has no ended land to clear")
  })
})

test("a Land block and its land read back as written; a land written before lands ended by themselves has no end", () => {
  const ask: LandAsk = { block: "b-1", id: "land-b-1", state: "refused", reason: "Draft.", prs: [], at: NOW, end: null }
  expect(decodeLand(JSON.parse(JSON.stringify(encodeLand(ask))))).toEqual(ask)
  const ended: LandAsk = { ...ask, state: "accepted", end: { state: "Held", reason: "#13 CI · failing", at: NOW } }
  expect(decodeLand(JSON.parse(JSON.stringify(encodeLand(ended))))).toEqual(ended)
  const { end: _end, ...older } = encodeLand(ask)
  expect(decodeLand(older)).toEqual(ask)
  const state = { ...day, lands: [ask] }
  expect(decodeState(JSON.parse(JSON.stringify(encodeState(state))))).toEqual(state)
  expect(() => decodeState({ ...JSON.parse(JSON.stringify(encodeState(state))), blocks: [{ ...encodeState(state).blocks[0], pr: { repository: "x", number: -1 } }] })).toThrow("block")
})
