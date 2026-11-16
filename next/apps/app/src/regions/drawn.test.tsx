import "../../test-support/dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup } from "@testing-library/react"
import type { ReactNode } from "react"

import { PageId, TendyId, type View } from "../../../../packages/protocol/src/index"
import type { Drawing, DrawingView } from "../../../../packages/view/src/index"
import { fakeClient } from "../../../../packages/client/src/fake"
import { FIXTURE_NOW } from "../../../../packages/view/src/fake"
import { seqIds } from "../../../../packages/world/src/fake"
import { drawnWith } from "../../test-support/boards"
import { CommentsGiven } from "../../test-support/comments"
import { voicesOf } from "../../test-support/voices"
import { RENDERS } from "./regions"

afterEach(cleanup)

const OTTER = TendyId.spelled("t-dusk-otter")
const HANDOFF = PageId.spelled("handoff")

const POLICY = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">`

const MARKDOWN = ["# Rounding handed to review", "", "- Line totals round once.", "- Credits too.", "", "```ts", "roundHalfEven(total, 2)", "```", "", "A <script>alert(1)</script> stays words."].join("\n")

const words: View = { kind: "stack", items: [{ kind: "heading", text: "Retries", level: 2 }, { kind: "prose", markdown: "Retries back off." }] }

const markdownPage: Drawing = { kind: "page", tendy: OTTER, page: HANDOFF, body: { kind: "markdown", markdown: MARKDOWN } }

const htmlPage: Drawing = { kind: "page", tendy: OTTER, page: HANDOFF, body: { kind: "html", html: "<h1>Invoice 1042</h1>" } }

const HEADINGS = ["# One", "## Two", "### Three", "#### Four", "##### Five", "###### Six"].join("\n\n")

const headingsPage: Drawing = { kind: "page", tendy: OTTER, page: HANDOFF, body: { kind: "markdown", markdown: HEADINGS } }

const by = (drawing: Drawing): DrawingView => ({ by: "dusk otter", drawing })

const shown = (ui: ReactNode) =>
  drawnWith(
    <CommentsGiven call={fakeClient({ reachable: true, script: {}, stream: [] }).call} ids={seqIds()} threads={[]} now={FIXTURE_NOW}>
      {ui}
    </CommentsGiven>,
  ).view.container

const canvas = (drawn: DrawingView | null) => {
  const Canvas = RENDERS.canvas
  return shown(<Canvas title={null} view={{ tendy: OTTER, drawn }} />)
}

const region = (drawn: DrawingView) => {
  const Drawn = RENDERS.drawn
  return shown(<Drawn title="Plan" view={drawn} />)
}

describe("a canvas", () => {
  test("nobody drew on says it has nothing yet", () => {
    expect(canvas(null).textContent).toBe("This Tendy has no canvas yet.")
  })

  test("with a markdown page shows its heading, list and code as elements, with no title of the canvas's own over them, only the Comment press", () => {
    const shownOn = canvas(by(markdownPage))
    expect(shownOn.querySelector("h4")!.textContent).toBe("Rounding handed to review")
    expect([...shownOn.querySelectorAll("li")].map((item) => item.textContent)).toEqual(["Line totals round once.", "Credits too."])
    expect(shownOn.querySelector("pre code")!.textContent).toBe("roundHalfEven(total, 2)")
    expect(shownOn.querySelector("h3")).toBeNull()
    expect(shownOn.querySelector("header")!.textContent).toBe("Comment")
    expect(shownOn.textContent).not.toContain("This Tendy has no canvas yet.")
  })

  test("with a markdown page lets no html through: a script tag in it is words", () => {
    const shownOn = canvas(by(markdownPage))
    expect(shownOn.querySelector("script")).toBeNull()
    expect(shownOn.textContent).toContain("A <script>alert(1)</script> stays words.")
  })

  test("with a markdown page gives its first three heading levels three voices, the largest first, and levels four to six the third", () => {
    expect(voicesOf(canvas(by(headingsPage)))).toEqual(["text-wordmark", "text-page-heading", "text-touch", "text-touch", "text-touch", "text-touch"])
  })

  test("with an html page shows it in a frame that runs nothing and reaches nothing, filling the canvas", () => {
    const frame = canvas(by(htmlPage)).querySelector("iframe")!
    expect(frame.getAttribute("sandbox")).toBe("")
    expect(frame.getAttribute("srcdoc")!.startsWith(POLICY)).toBe(true)
    expect(frame.getAttribute("srcdoc")!.endsWith("<h1>Invoice 1042</h1>")).toBe(true)
    expect(frame.className).toContain("flex-1")
  })

  test("with a page whose body is not here says so in words", () => {
    const shownOn = canvas(by({ kind: "unheld", page: HANDOFF }))
    expect(shownOn.textContent).toBe("dusk otter put the page handoff here, but its words have not arrived.")
    expect(shownOn.querySelector("iframe")).toBeNull()
  })

  test("with a view shows its words and who drew it", () => {
    const shownOn = canvas(by({ kind: "view", view: words }))
    expect([...shownOn.querySelectorAll("[data-drawn] p")].map((each) => each.textContent)).toEqual(["Retries", "Retries back off."])
    expect(shownOn.textContent).toContain("drawn by dusk otter")
  })
})

describe("a drawing region", () => {
  test("keeps its title and who drew it over a markdown page, and lets no html through", () => {
    const shownOn = region(by(markdownPage))
    expect(shownOn.querySelector("header")!.textContent).toBe("Plandrawn by dusk otterComment")
    expect(shownOn.querySelector("h4")!.textContent).toBe("Rounding handed to review")
    expect(shownOn.querySelector("script")).toBeNull()
  })

  test("shows an html page in the same locked frame", () => {
    const frame = region(by(htmlPage)).querySelector("iframe")!
    expect(frame.getAttribute("sandbox")).toBe("")
    expect(frame.getAttribute("srcdoc")!.startsWith(POLICY)).toBe(true)
  })

  test("with a page whose body is not here says so under its title", () => {
    const shownOn = region(by({ kind: "unheld", page: HANDOFF }))
    expect(shownOn.querySelector("header")!.textContent).toBe("Plandrawn by dusk otter")
    expect(shownOn.textContent).toContain("dusk otter put the page handoff here, but its words have not arrived.")
  })

  test("with a view still shows its words", () => {
    const shownOn = region(by({ kind: "view", view: words }))
    expect([...shownOn.querySelectorAll("[data-drawn] p")].map((each) => each.textContent)).toEqual(["Retries", "Retries back off."])
  })
})
