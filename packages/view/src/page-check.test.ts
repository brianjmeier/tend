import { describe, expect, test } from "bun:test"

import { PAGE_ALL_WORDS, PAGE_COLOURS, PAGE_RUN_WORDS, PAGE_SHOWING_WORDS, type PageBody } from "../../protocol/src/index"
import { pageRefusal } from "./page-check"

const html = (written: string): PageBody => ({ kind: "html", html: written })
const markdown = (written: string): PageBody => ({ kind: "markdown", markdown: written })
const scripted = (written: string): PageBody => ({ kind: "scripted", html: written, presses: [], tells: false })

const sentence = (words: number, word = "alder"): string => Array.from({ length: words }, () => word).join(" ")

const lines = (count: number, words: number): string => Array.from({ length: count }, () => `<li>${sentence(words)}</li>`).join("")

describe("a page that names its own colours is refused, with what to write instead", () => {
  test("a hex, an rgb(), an hsl() and a named colour in a style attribute are each refused, naming the colour and where it is", () => {
    const refusals = ["#f4e3c1", "#fff", "rgb(20 30 40)", "rgba(0,0,0,0.5)", "hsl(120 40% 50%)", "white", "Black"].map((colour) => pageRefusal("plan", html(`<div style="background: ${colour}; padding: 4px">Alder</div>`)))
    expect(refusals).toEqual(["#f4e3c1", "#fff", "rgb(20 30 40)", "rgba(0,0,0,0.5)", "hsl(120 40% 50%)", "white", "Black"].map((colour) => `page plan names its own colours: ${colour} in a style attribute. ${PAGE_COLOURS}`))
  })

  test("a colour in a <style> element and in an svg presentation attribute is refused, and the refusal names the first three it found", () => {
    const page = `<style>.lane { border: 1px solid #c0ffee; color: navy }</style><svg><rect fill="lightyellow" stroke="none"/><stop stop-color="red"/></svg><table bgcolor="#eee"></table>`
    expect(pageRefusal("plan", html(page))).toBe(`page plan names its own colours: #c0ffee in a <style> element, navy in a <style> element, fill="lightyellow". ${PAGE_COLOURS}`)
  })

  test("a scripted page is held to the same colours", () => {
    expect(pageRefusal("plan", scripted(`<p style="color:#333">Birch</p><script>document.body.style.color = "red"</script>`))).toBe(`page plan names its own colours: #333 in a style attribute. ${PAGE_COLOURS}`)
  })

  test("Tend's custom properties, the tone classes, currentColor, transparent, inherit and none pass, as do words that only look like colours", () => {
    const page = [
      `<style>.lane { border: 1px solid var(--line); background: var(--tone-good-fill); color: var(--ink) } .tan-label:hover { color: currentColor } #ab12 { outline: none }</style>`,
      `<div class="tone-warn" style="border-color: var(--tone-warn-edge); background: transparent; color: inherit">Cedar waits on red tape</div>`,
      `<svg><rect class="tone-good" fill="currentColor" stroke="none"/><path fill="url(#fade)" stroke="var(--line)"/><text font-family="'Snow White'">Alder</text></svg>`,
      `<p>The #1 colour is green, and white paper is fine to mention.</p>`,
    ].join("")
    expect(pageRefusal("plan", html(page))).toBeNull()
  })

  test("markdown lets no html through, so html written in it names no colour", () => {
    expect(pageRefusal("plan", markdown(`<span style="color:red">Alder</span>`))).toBeNull()
  })
})

describe("a page is not an essay", () => {
  test(`a page showing ${PAGE_SHOWING_WORDS} words is kept, and one more is refused with the count against the bound and what a board is for`, () => {
    const at = html(`<ul>${lines(PAGE_SHOWING_WORDS / 10, 10)}</ul>`)
    const over = html(`<ul>${lines(PAGE_SHOWING_WORDS / 10, 10)}<li>Birch</li></ul>`)
    expect([pageRefusal("notes", at), pageRefusal("notes", over)]).toEqual([
      null,
      `page notes shows ${PAGE_SHOWING_WORDS + 1} words before anything is pressed, and a page shows at most ${PAGE_SHOWING_WORDS}. A board is a picture, a table, or one short line per item: put reference behind <details> with a <summary> that says what is inside, and draw the page again`,
    ])
  })

  test("words inside a closed fold do not show, its summary does, and an open fold's words show", () => {
    const folded = (open: string) => html(`<p>Alder</p><details${open}><summary>Birch notes</summary><ul>${lines(30, 10)}</ul></details>`)
    expect([pageRefusal("notes", folded("")), pageRefusal("notes", folded(" open"))?.startsWith("page notes shows 303 words before anything is pressed")]).toEqual([null, true])
  })

  test(`a page holding more than ${PAGE_ALL_WORDS.toLocaleString("en-US")} words, folds included, is refused`, () => {
    const fold = (index: number) => `<details><summary>Part ${index}</summary><ul>${lines(10, 10)}</ul></details>`
    const page = html(Array.from({ length: 13 }, (_, index) => fold(index)).join(""))
    expect(pageRefusal("notes", page)).toBe(
      `page notes holds 1,326 words in all, and a page holds at most ${PAGE_ALL_WORDS.toLocaleString("en-US")}. A board is a picture, a table, or one short line per item: put reference behind <details> with a <summary> that says what is inside, and draw the page again`,
    )
  })

  test(`a paragraph or list item over ${PAGE_RUN_WORDS} words is refused, even in a fold, and a table's cells count each on their own`, () => {
    const refusals = [html(`<p>${sentence(PAGE_RUN_WORDS)}</p>`), html(`<details><summary>More</summary><ul><li>${sentence(PAGE_RUN_WORDS + 1)}</li></ul></details>`), html(`<table><tr><td>${sentence(30)}</td><td>${sentence(30)}</td></tr></table>`)].map((page) => pageRefusal("notes", page))
    expect(refusals).toEqual([
      null,
      `page notes has a paragraph or list item of ${PAGE_RUN_WORDS + 1} words, and each holds at most ${PAGE_RUN_WORDS}. A board is a picture, a table, or one short line per item: put reference behind <details> with a <summary> that says what is inside, and draw the page again`,
      null,
    ])
  })

  test("over several bounds at once, the refusal names each", () => {
    expect(pageRefusal("notes", html(`<p>${sentence(250)}</p>`))).toBe(
      `page notes shows 250 words before anything is pressed, and a page shows at most ${PAGE_SHOWING_WORDS}; it has a paragraph or list item of 250 words, and each holds at most ${PAGE_RUN_WORDS}. A board is a picture, a table, or one short line per item: put reference behind <details> with a <summary> that says what is inside, and draw the page again`,
    )
  })

  test("a scripted page counts the words its html holds as written, and not its scripts", () => {
    const script = `<script>const said = "${sentence(400)}"</script>`
    expect([pageRefusal("notes", scripted(`<p>Alder</p>${script}`)), pageRefusal("notes", scripted(`<p>${sentence(201)}</p>`))?.startsWith("page notes shows 201 words")]).toEqual([null, true])
  })

  test("markdown is counted as it is drawn, and holds a fold written as <details> with a <summary> line", () => {
    const list = Array.from({ length: 30 }, (_, index) => `- ${sentence(9)} ${index}`).join("\n")
    const folded = `# Twelve tickets\n\nAll twelve are read.\n\n<details>\n<summary>What each one says</summary>\n\n${list}\n\n</details>\n`
    const unfolded = `# Twelve tickets\n\n${list}\n`
    expect([pageRefusal("notes", markdown(folded)), pageRefusal("notes", markdown(unfolded))?.startsWith("page notes shows 302 words before anything is pressed")]).toEqual([null, true])
  })
})

test("a page of 131,072 characters made of nothing but tags is read in one pass", () => {
  const started = performance.now()
  pageRefusal("notes", html("<b>".repeat(131_072 / 3)))
  pageRefusal("notes", html(`<style>${"<".repeat(131_000)}`))
  expect(performance.now() - started).toBeLessThan(500)
})

test("a page of 131,072 characters whose tags never close, as '<a\"' or \"<a '\" over and over, is read in one pass", () => {
  const started = performance.now()
  pageRefusal("notes", html(`<a"`.repeat(131_072 / 3)))
  pageRefusal("notes", html(`<a '`.repeat(131_072 / 4)))
  expect(performance.now() - started).toBeLessThan(2000)
})
