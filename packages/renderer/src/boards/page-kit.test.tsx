import "../../test-support/test-dom"
import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, render, waitFor } from "../../test-support/render"
import { HtmlShape, NO_PAGE_DIAGRAMS, PLAIN_GOES, type HtmlShapeHooks, type PageDiagrams } from "./HtmlShape"
import { PAGE_KIT_CLASSES, PAGE_KIT_STYLE, PAGE_KIT_TONES } from "./page-kit"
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

const page = (diagrams: PageDiagrams): HtmlShapeHooks => ({
  goes: PLAIN_GOES,
  goesKey: "",
  picking: false,
  layout: { watchHeight: () => () => {}, elementAt: () => null },
  diagrams,
  onFrame: () => {},
  onHeight: () => {},
})

const frameOf = (view: ReturnType<typeof render>) => view.container.querySelector("iframe") as HTMLIFrameElement

describe("a Mermaid block in a page", () => {
  test("is drawn in place as a figure that keeps the block's id, so comments on it still find it", async () => {
    const calls: string[] = []
    const view = render(<HtmlShape html={'<h1>Flow</h1><pre class="mermaid" id="flow">graph TD; A --- B</pre>'} title="report" {...page(drawing("light", calls))} />)
    await waitFor(() => expect(frameOf(view).contentDocument?.querySelector("figure#flow.tend-diagram svg")).not.toBeNull())
    const doc = frameOf(view).contentDocument!
    expect(doc.querySelector("pre.mermaid")).toBeNull()
    expect(doc.querySelector("#node-a")?.textContent).toBe("A")
    expect(new Set(calls)).toEqual(new Set(["light:page-report-0:graph TD; A --- B"]))
  })

  test("that does not parse shows the reason and its source instead of a blank", async () => {
    const view = render(<HtmlShape html={'<pre class="mermaid">broken -></pre>'} title="report" {...page(drawing("light", []))} />)
    await waitFor(() => expect(frameOf(view).contentDocument?.querySelector("[data-tend-diagram-error]")).not.toBeNull())
    const figure = frameOf(view).contentDocument!.querySelector("[data-tend-diagram-error]")!
    expect(figure.textContent).toContain("Parse error on line 1")
    expect(figure.textContent).toContain("broken ->")
  })

  test("is drawn again in the new theme when the appearance changes", async () => {
    const calls: string[] = []
    const html = '<pre class="mermaid">graph TD; A --- B</pre>'
    const view = render(<HtmlShape html={html} title="report" {...page(drawing("light", calls))} />)
    await waitFor(() => expect(calls).toHaveLength(1))
    view.rerender(<HtmlShape html={html} title="report" {...page(drawing("dark", calls))} />)
    await waitFor(() => expect(calls.at(-1)).toStartWith("dark:"))
    await waitFor(() => expect(frameOf(view).contentDocument?.querySelector("figure.tend-diagram svg")).not.toBeNull())
  })
})

describe("the page stylesheet", () => {
  test("styles every documented class and tone, at low specificity so a page's own CSS wins", () => {
    for (const name of [...PAGE_KIT_CLASSES, ...PAGE_KIT_TONES]) expect(PAGE_KIT_STYLE).toContain(`.${name}`)
    expect(PAGE_KIT_STYLE.split("}").filter(Boolean).every((rule) => rule.startsWith(":where("))).toBe(true)
  })

  test("names every class and tone in board.patch's description, so agents learn exactly what exists", () => {
    const described = TEND_TOOL_DEFINITIONS.find((tool) => tool.name === "board.patch")!.description
    for (const name of [...PAGE_KIT_CLASSES, ...PAGE_KIT_TONES]) expect(described).toContain(name)
    expect(described).toContain('<pre class=\"mermaid\">'.replaceAll("\\", ""))
  })

  test("rides in every page's own head and colours itself from Tend's tokens", async () => {
    const view = render(<HtmlShape html='<div class="tend-callout is-warn">Check this</div>' title="report" {...page(NO_PAGE_DIAGRAMS)} />)
    await waitFor(() => expect(frameOf(view).contentDocument?.querySelector(".tend-callout")).not.toBeNull())
    const own = frameOf(view).contentDocument!.querySelector("style[data-tend-own]")!.textContent!
    expect(own).toContain(".tend-callout.is-warn")
    expect(PAGE_KIT_STYLE).not.toMatch(/#[0-9a-f]{3,6}\b/i)
  })
})
