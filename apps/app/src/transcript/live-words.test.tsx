import "../../test-support/dom"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react"

import type { FoundWord, WordsFound } from "../../../../packages/protocol/src/index"
import { manualClock } from "../../../../packages/world/src/fake"
import { TimersContext } from "../kit/timers"
import { AGAIN_MS, GATHER_MS, LiveWordsIn, liveWordsOf, piecesOf } from "./live-words"
import { Markdown, WordsContext, type Words } from "./markdown"
import { NO_TENDY_REFS } from "./tendy-refs"

afterEach(cleanup)

const WORDS: Words = { open: () => {}, copy: async () => {}, notice: () => {}, tendies: NO_TENDY_REFS, file: async () => ({ kind: "opened" }), machine: null }

const twelve = (words: string): FoundWord => ({ said: "#12", chip: { words, tone: "warn" }, card: `card of #12: ${words}` })

const found = (...words: readonly FoundWord[]): WordsFound => ({ found: words, plain: [] })

const mounted = (text: string, answer: () => WordsFound | null) => {
  const clock = manualClock(0)
  const asked: (readonly string[])[] = []
  const find = async (texts: readonly string[]) => (asked.push(texts), answer())
  const view = render(
    <TimersContext.Provider value={clock}>
      <WordsContext.Provider value={WORDS}>
        <LiveWordsIn find={find} draw={(card) => <p>{card}</p>}>
          <Markdown text={text} drawnIn="row" />
        </LiveWordsIn>
      </WordsContext.Provider>
    </TimersContext.Provider>,
  )
  const advance = async (ms: number) => act(async () => clock.advance(ms))
  return { view, asked, advance }
}

const chips = (view: { container: HTMLElement }): readonly string[] => Array.from(view.container.querySelectorAll("[data-live-word]")).map((chip) => chip.textContent ?? "")

describe("a word a garden's toolkits say more about is a live chip", () => {
  test("what is shown is asked about once, a word found is a chip of a dot, the word and what it says, and a word found nothing about stays text", async () => {
    const { view, asked, advance } = mounted("#12 waits, #9 does not", () => ({ found: [twelve("CI red")], plain: ["#9"] }))
    await advance(GATHER_MS)
    await waitFor(() => expect(chips(view)).toEqual(["#12CI red"]))
    expect([asked, view.container.textContent]).toEqual([[["#12 waits, #9 does not"]], "#12CI red waits, #9 does not"])
  })

  test("pressing the chip opens its card", async () => {
    const { view, advance } = mounted("see #12", () => found(twelve("CI red")))
    await advance(GATHER_MS)
    await waitFor(() => expect(chips(view)).toHaveLength(1))
    fireEvent.click(view.container.querySelector("[data-live-word]")!)
    await waitFor(() => expect(document.body.textContent).toContain("card of #12: CI red"))
  })

  test("it is asked about again each minute it is shown, and a word that no longer says anything goes back to text", async () => {
    const answers = [found(twelve("CI red")), found(twelve("in queue")), { found: [], plain: ["#12"] }]
    const { view, asked, advance } = mounted("see #12", () => answers[Math.min(asked.length - 1, 2)]!)
    await advance(GATHER_MS)
    await waitFor(() => expect(chips(view)).toEqual(["#12CI red"]))
    await advance(AGAIN_MS)
    await waitFor(() => expect(chips(view)).toEqual(["#12in queue"]))
    await advance(AGAIN_MS)
    await waitFor(() => expect(chips(view)).toEqual([]))
    expect(view.container.textContent).toBe("see #12")
  })

  test("a call that fails leaves every chip as it was, and a word that says nothing yet becomes a chip once it does", async () => {
    const answers = [{ found: [], plain: ["#12"] }, found(twelve("CI red")), null]
    const { view, asked, advance } = mounted("see #12", () => answers[Math.min(asked.length - 1, 2)]!)
    await advance(GATHER_MS)
    await waitFor(() => expect(asked).toHaveLength(1))
    expect(chips(view)).toEqual([])
    await advance(AGAIN_MS)
    await waitFor(() => expect(chips(view)).toEqual(["#12CI red"]))
    await advance(AGAIN_MS)
    await waitFor(() => expect(asked).toHaveLength(3))
    expect(chips(view)).toEqual(["#12CI red"])
  })

  test("once nothing is shown, nothing is asked again", async () => {
    const clock = manualClock(0)
    const asked: (readonly string[])[] = []
    const words = liveWordsOf(async (texts) => (asked.push(texts), found(twelve("CI red"))), clock)
    const unsee = words.see("see #12")
    clock.advance(GATHER_MS)
    unsee()
    clock.advance(AGAIN_MS)
    clock.advance(AGAIN_MS)
    expect([asked, clock.pending()]).toEqual([[["see #12"]], []])
  })

  test("a word found stands only as a word of its own: #12 is no chip inside #123 or o/r#12", () => {
    const heard = new Map([["#12", twelve("CI red")]])
    expect(piecesOf("#123 and o/r#12 and #12.", heard).map((piece) => (piece.kind === "text" ? piece.text : `[${piece.found.said}]`))).toEqual(["#123 and o/r#12 and ", "[#12]", "."])
  })
})
