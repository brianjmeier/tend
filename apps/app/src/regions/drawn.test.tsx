import "../../test-support/dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"

import { PageId, TendyId, type PageBody, type View } from "../../../../packages/protocol/src/index"
import type { Drawing, DrawingView } from "../../../../packages/view/src/index"
import { fakeClient } from "../../../../packages/client/src/fake"
import { FIXTURE_NOW } from "../../../../packages/view/src/fake"
import { seqIds } from "../../../../packages/world/src/fake"
import { drawnWith } from "../../test-support/boards"
import { CommentsGiven } from "../../test-support/comments"
import { answersBodies, namedBy } from "../../test-support/pages"
import { voicesOf } from "../../test-support/voices"
import { RENDERS } from "./regions"

afterEach(cleanup)

const OTTER = TendyId.spelled("t-dusk-otter")
const HANDOFF = PageId.spelled("handoff")

const POLICY = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">`

const MARKDOWN = ["# Rounding handed to review", "", "- Line totals round once.", "- Credits too.", "", "```ts", "roundHalfEven(total, 2)", "```", "", "A <script>alert(1)</script> stays words."].join("\n")

const words: View = { kind: "stack", items: [{ kind: "heading", text: "Retries", level: 2 }, { kind: "prose", markdown: "Retries back off." }] }

type Paged = { readonly drawing: Drawing; readonly body: PageBody }

const paged = (body: PageBody): Paged => ({ drawing: { kind: "page", tendy: OTTER, page: HANDOFF, format: body.kind, revision: 1 }, body })

const markdownPage = paged({ kind: "markdown", markdown: MARKDOWN })

const htmlPage = paged({ kind: "html", html: "<h1>Invoice 1042</h1>" })

const HEADINGS = ["# One", "## Two", "### Three", "#### Four", "##### Five", "###### Six"].join("\n\n")

const headingsPage = paged({ kind: "markdown", markdown: HEADINGS })

type Shown = { readonly view: DrawingView; readonly body: PageBody | null }

const by = (drawn: Paged | Drawing): Shown => ("body" in drawn ? { view: { by: "dusk otter", drawing: drawn.drawing }, body: drawn.body } : { view: { by: "dusk otter", drawing: drawn }, body: null })

const shown = async (ui: ReactNode, body: PageBody | null) => {
  const bodies = body === null ? [] : [{ tendy: OTTER, page: HANDOFF, revision: 1, body }]
  const call = fakeClient({ live: [], reachable: true, script: { "boards.page": answersBodies(bodies) }, stream: [] }).call
  const { container } = drawnWith(
    <CommentsGiven call={call} ids={seqIds()} threads={[]} waiting={[]} named={namedBy(bodies)} now={FIXTURE_NOW}>
      {ui}
    </CommentsGiven>,
  ).view
  await waitFor(() => expect(container.querySelector("[data-page-fetching]")).toBeNull())
  return container
}

const canvas = (drawn: Shown | null) => {
  const Canvas = RENDERS.canvas
  return shown(<Canvas title={null} view={{ tendy: OTTER, drawn: drawn === null ? null : drawn.view }} />, drawn === null ? null : drawn.body)
}

const region = (drawn: Shown) => {
  const Drawn = RENDERS.drawn
  return shown(<Drawn title="Plan" view={drawn.view} />, drawn.body)
}

describe("a canvas", () => {
  test("nobody drew on says it has nothing yet", async () => {
    expect((await canvas(null)).textContent).toBe("This Tendy has no canvas yet.")
  })

  test("with a markdown page shows its heading, list and code as elements, with no title of the canvas's own over them, only the Comment press", async () => {
    const shownOn = await canvas(by(markdownPage))
    expect(shownOn.querySelector("h4")!.textContent).toBe("Rounding handed to review")
    expect([...shownOn.querySelectorAll("li")].map((item) => item.textContent)).toEqual(["Line totals round once.", "Credits too."])
    expect(shownOn.querySelector("pre code")!.textContent).toBe("roundHalfEven(total, 2)")
    expect(shownOn.querySelector("h3")).toBeNull()
    expect(shownOn.querySelector("header")!.textContent).toBe("Comment")
    expect(shownOn.textContent).not.toContain("This Tendy has no canvas yet.")
  })

  test("with a markdown page lets no html through: a script tag in it is words", async () => {
    const shownOn = await canvas(by(markdownPage))
    expect(shownOn.querySelector("script")).toBeNull()
    expect(shownOn.textContent).toContain("A <script>alert(1)</script> stays words.")
  })

  test("with a markdown page gives its first three heading levels three voices, the largest first, and levels four to six the third", async () => {
    expect(voicesOf(await canvas(by(headingsPage)))).toEqual(["text-wordmark", "text-page-heading", "text-touch", "text-touch", "text-touch", "text-touch"])
  })

  test("with an html page shows it in a frame that runs nothing and reaches nothing, filling the canvas", async () => {
    const frame = (await canvas(by(htmlPage))).querySelector("iframe")!
    expect(frame.getAttribute("sandbox")).toBe("")
    expect(frame.getAttribute("srcdoc")!.startsWith(POLICY)).toBe(true)
    expect(frame.getAttribute("srcdoc")!.endsWith("<h1>Invoice 1042</h1>")).toBe(true)
    expect(frame.className).toContain("flex-1")
  })

  test("with a page whose body is not here says so in words", async () => {
    const shownOn = await canvas(by({ kind: "unheld", page: HANDOFF }))
    expect(shownOn.textContent).toBe("dusk otter put the page handoff here, but its words have not arrived.")
    expect(shownOn.querySelector("iframe")).toBeNull()
  })

  test("with a view shows its words and who drew it", async () => {
    const shownOn = await canvas(by({ kind: "view", view: words }))
    expect([...shownOn.querySelectorAll("[data-drawn] p")].map((each) => each.textContent)).toEqual(["Retries", "Retries back off."])
    expect(shownOn.textContent).toContain("drawn by dusk otter")
  })
})

describe("a drawing region", () => {
  test("keeps its title and who drew it over a markdown page, and lets no html through", async () => {
    const shownOn = await region(by(markdownPage))
    expect(shownOn.querySelector("header")!.textContent).toBe("Plandrawn by dusk otterComment")
    expect(shownOn.querySelector("h4")!.textContent).toBe("Rounding handed to review")
    expect(shownOn.querySelector("script")).toBeNull()
  })

  test("shows an html page in the same locked frame", async () => {
    const frame = (await region(by(htmlPage))).querySelector("iframe")!
    expect(frame.getAttribute("sandbox")).toBe("")
    expect(frame.getAttribute("srcdoc")!.startsWith(POLICY)).toBe(true)
  })

  test("with a page whose body is not here says so under its title", async () => {
    const shownOn = await region(by({ kind: "unheld", page: HANDOFF }))
    expect(shownOn.querySelector("header")!.textContent).toBe("Plandrawn by dusk otter")
    expect(shownOn.textContent).toContain("dusk otter put the page handoff here, but its words have not arrived.")
  })

  test("with a view still shows its words", async () => {
    const shownOn = await region(by({ kind: "view", view: words }))
    expect([...shownOn.querySelectorAll("[data-drawn] p")].map((each) => each.textContent)).toEqual(["Retries", "Retries back off."])
  })
})
