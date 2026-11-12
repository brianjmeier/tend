import "../../test-support/test-dom"
import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, render, waitFor } from "../../test-support/render"
import { bridgedPages } from "../../test-support/page-frames"
import { NO_PAGE_DIAGRAMS } from "../../test-support/page-diagrams"
import { HtmlShape, PLAIN_GOES, type HtmlShapeHooks, type PageDiagrams } from "./HtmlShape"
import { PAGE_KIT_CLASSES, PAGE_KIT_STYLE, PAGE_KIT_TONES, PAGE_KIT_WIDTHS } from "./page-kit"
import { TEND_TOOL_DEFINITIONS } from "../../../tend/src/catalogue"

afterEach(cleanup)

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><g id="node-a"><text>A</text></g></svg>'

const drawing = (theme: string, calls: string[]): PageDiagrams => ({
  theme,
  draw: (id, source) => {
    calls.push(`${theme}:${id}:${source.trim()}`)
    return Promise.resolve(source.includes("broken") ? { error: { message: "Parse error on line 1" } } : { svg: SVG })
  },
})

const pages = () => bridgedPages({ elementAt: () => null, height: 300 })

const page = (diagrams: PageDiagrams, frames = pages()): HtmlShapeHooks & { readonly docOf: () => Document | undefined } => ({
  onEdit: () => Promise.resolve(false),
  onEditing: () => {},
  regions: [],
  regionView: { phone: false, screenScale: 1, wheelPage: 800 },
  drawings: [],
  goes: PLAIN_GOES,
  picking: false,
  live: true,
  frames: frames.frames,
  diagrams,
  onFrame: () => {},
  onHeight: () => {},
  onSubmit: () => {},
  passwords: false,
  onButton: () => {},
  docOf: () => frames.pages.at(-1)?.doc,
})

describe("a Mermaid block in a page", () => {
  test("is drawn in place as a figure that keeps the block's id, so comments on it still find it", async () => {
    const calls: string[] = []
    const { docOf, ...hooks } = page(drawing("light", calls))
    render(<HtmlShape html={'<h1>Flow</h1><pre class="mermaid" id="flow">graph TD; A --- B</pre>'} title="report" {...hooks} />)
    await waitFor(() => expect(docOf()?.querySelector("figure#flow.tend-diagram svg") ?? null).not.toBeNull())
    const doc = docOf()!
    expect(doc.querySelector("pre.mermaid")).toBeNull()
    expect(doc.querySelector("#node-a")?.textContent).toBe("A")
    expect(new Set(calls)).toEqual(new Set(["light:page-report-0:graph TD; A --- B"]))
  })

  test("that does not parse shows the reason and its source instead of a blank", async () => {
    const { docOf, ...hooks } = page(drawing("light", []))
    render(<HtmlShape html={'<pre class="mermaid">broken -></pre>'} title="report" {...hooks} />)
    await waitFor(() => expect(docOf()?.querySelector("[data-tend-diagram-error]") ?? null).not.toBeNull())
    const figure = docOf()!.querySelector("[data-tend-diagram-error]")!
    expect(figure.textContent).toContain("Parse error on line 1")
    expect(figure.textContent).toContain("broken ->")
  })

  test("is drawn again in the new theme when the appearance changes", async () => {
    const calls: string[] = []
    const html = '<pre class="mermaid">graph TD; A --- B</pre>'
    const frames = pages()
    const { docOf, ...light } = page(drawing("light", calls), frames)
    const view = render(<HtmlShape html={html} title="report" {...light} />)
    await waitFor(() => expect(calls).toHaveLength(1))
    const { docOf: _, ...dark } = page(drawing("dark", calls), frames)
    view.rerender(<HtmlShape html={html} title="report" {...dark} />)
    await waitFor(() => expect(calls.at(-1)).toStartWith("dark:"))
    await waitFor(() => expect(docOf()?.querySelector("figure.tend-diagram svg") ?? null).not.toBeNull())
  })
})

describe("the page stylesheet", () => {
  test("gives an unstyled doc a centred reading column, heading scale, quiet metadata and full-width tables", () => {
    expect(PAGE_KIT_STYLE).toContain("max-width:680px")
    expect(PAGE_KIT_STYLE).toContain("margin-inline:auto")
    expect(PAGE_KIT_STYLE).toContain(":where(h1){font-size:32px")
    expect(PAGE_KIT_STYLE).toContain(":where(h2){font-size:24px")
    expect(PAGE_KIT_STYLE).toContain(":where(h3){font-size:18px")
    expect(PAGE_KIT_STYLE).toContain(":where(.tend-meta){color:var(--tend-muted)")
    expect(PAGE_KIT_STYLE).toContain(":where(table,.tend-table){width:100%")
  })
  test("styles every documented class and tone, at low specificity so a page's own CSS wins", () => {
    for (const name of [...PAGE_KIT_CLASSES, ...PAGE_KIT_TONES]) expect(PAGE_KIT_STYLE).toContain(`.${name}`)
    expect(PAGE_KIT_STYLE.split("}").filter(Boolean).every((rule) => rule.startsWith(":where("))).toBe(true)
    expect(PAGE_KIT_STYLE).not.toMatch(/:where\([^){]*::/)
  })

  test("sizes form controls only inside a tend-form, so another page's forms keep their own look", () => {
    expect(PAGE_KIT_STYLE).toContain(":where(.tend-form input[type=text]){width:100%")
    expect(PAGE_KIT_STYLE).not.toMatch(/:where\(form[ )]/)
  })

  test("names every class and tone in board.patch's description, so agents learn exactly what exists", () => {
    const described = TEND_TOOL_DEFINITIONS.find((tool) => tool.name === "board.patch")!.description
    for (const name of [...PAGE_KIT_CLASSES, ...PAGE_KIT_TONES]) expect(described).toContain(name)
    expect(described).toContain('<pre class=\"mermaid\">'.replaceAll("\\", ""))
  })

  test("tells agents the reading column is the body and how their own CSS widens it", () => {
    const described = TEND_TOOL_DEFINITIONS.find((tool) => tool.name === "board.patch")!.description
    expect(described).toContain("the column is the page's body")
    expect(described).toContain("body{max-width:none}")
  })

  test("rides in every page's own head and colours itself from Tend's tokens", async () => {
    const { docOf, ...hooks } = page(NO_PAGE_DIAGRAMS)
    render(<HtmlShape html='<div class="tend-callout is-warn">Check this</div>' title="report" {...hooks} />)
    await waitFor(() => expect(docOf()?.querySelector(".tend-callout") ?? null).not.toBeNull())
    const own = docOf()!.querySelector("style[data-tend-own]")!.textContent!
    expect(own).toContain(".tend-callout.is-warn")
    expect(PAGE_KIT_STYLE).not.toMatch(/#[0-9a-f]{3,6}\b/i)
  })

  test("keeps content off the frame and wraps it to the frame's width, leaving only what cannot wrap to scroll inside its own table", () => {
    expect(PAGE_KIT_STYLE).toMatch(/:where\(body\)\{box-sizing:border-box;padding:\d+px \d+px/)
    expect(PAGE_KIT_STYLE).toContain(":where(pre){")
    expect(PAGE_KIT_STYLE).toContain("white-space:pre-wrap")
    expect(PAGE_KIT_STYLE).toContain(":where(body *){max-width:100%;min-width:0}")
    expect(PAGE_KIT_STYLE).toContain(":where(table){display:block;overflow-x:auto}")
    expect(PAGE_KIT_STYLE).toMatch(/:where\(th,td\)\{[^}]*overflow-wrap:break-word/)
  })

  const rule = (selector: string, pseudo = "") => PAGE_KIT_STYLE.split("}").find((one) => one.startsWith(`:where(${selector})${pseudo}{`)) ?? ""

  test("keeps a plain tend-table's columns no narrower than their longest word, headers on one line, scrolling sideways when too wide", () => {
    expect(PAGE_KIT_STYLE).toContain(":where(table){display:block;overflow-x:auto}")
    expect(rule("th,td")).toContain("overflow-wrap:break-word")
    expect(rule("th,td")).not.toContain("anywhere")
    expect(rule("th")).toContain("white-space:nowrap")
    expect(rule("td")).toBe("")
    expect(PAGE_KIT_STYLE).not.toMatch(/:where\((table)?\.tend-table\)\{[^}]*table-layout/)
  })

  test("gives a tend-table is-fixed fixed columns whose cells stay one line and end in an ellipsis", () => {
    const table = rule("table.tend-table.is-fixed")
    expect(table).toContain("display:table")
    expect(table).toContain("table-layout:fixed")
    expect(PAGE_KIT_STYLE.indexOf(":where(table.tend-table.is-fixed)")).toBeGreaterThan(PAGE_KIT_STYLE.indexOf(":where(table){display:block"))
    const cells = rule(".tend-table.is-fixed :is(th,td)")
    expect(cells).toBe(":where(.tend-table.is-fixed :is(th,td)){white-space:nowrap;overflow:hidden;text-overflow:ellipsis;overflow-wrap:normal")
    expect(table).toBe(":where(table.tend-table.is-fixed){display:table;table-layout:fixed")
    expect(PAGE_KIT_STYLE.indexOf(":where(.tend-table.is-fixed :is(th,td))")).toBeGreaterThan(PAGE_KIT_STYLE.indexOf(":where(th,td)"))
  })

  test("sizes a fixed table's columns from data-width on its th or col, as shares of the table so unsized columns keep room on a narrow page", () => {
    expect(PAGE_KIT_WIDTHS).toEqual(["xs", "s", "m", "l"])
    for (const width of PAGE_KIT_WIDTHS) expect(rule(`.tend-table.is-fixed :is(th,col)[data-width=${width}]`)).toMatch(/\{width:\d+%$/)
  })

  test("lets a fixed table's tend-clamp cell text run to two lines, then ends it", () => {
    const clamp = rule(".tend-table.is-fixed .tend-clamp")
    for (const part of ["-webkit-line-clamp:2", "white-space:normal", "overflow:hidden"]) expect(clamp).toContain(part)
  })

  test("lays a tend-flow's lanes side by side on a wide page and one under another on a narrow one", () => {
    expect(rule(".tend-flow")).toContain("grid-template-columns:repeat(auto-fit,minmax(min(100%,360px),1fr))")
    expect(rule(".tend-lane")).toContain("counter-reset:tend-step")
    expect(rule(".tend-lane[data-label]", "::before")).toContain("content:attr(data-label)")
  })

  test("numbers each tend-step, joins it to the next, and gives each field its own place and label", () => {
    expect(rule(".tend-step", "::before")).toContain("content:counter(tend-step)")
    expect(rule(".tend-step:not(:last-child)", "::after")).toContain("border-left")
    expect(rule(".tend-step")).toContain('grid-template-areas:"n action" "line why" "line say" "line unblocks"')
    for (const field of ["action", "why", "say", "unblocks"]) expect(rule(`.tend-step>[data-field=${field}]`)).toContain(`grid-area:${field}`)
    expect(rule(".tend-step>[data-field=say]", "::before")).toContain('content:"Say"')
    expect(rule(".tend-step>[data-field=unblocks]", "::before")).toContain('content:"Unblocks"')
  })

  test("names the fixed table, its widths, the clamp and the flow fields in board.patch's description", () => {
    const described = TEND_TOOL_DEFINITIONS.find((tool) => tool.name === "board.patch")!.description
    for (const phrase of ["tend-table is-fixed", "data-width", "xs|s|m|l", "tend-clamp", "tend-flow", "tend-lane", "tend-step", "data-field", "action|why|say|unblocks"]) expect(described).toContain(phrase)
  })
})
