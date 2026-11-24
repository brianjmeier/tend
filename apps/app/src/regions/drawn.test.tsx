import "../../test-support/dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"

import { PageId, RegionId, TendyId, type Json, type PageBody, type View } from "../../../../packages/protocol/src/index"
import { piecesOf, type Drawing, type DrawingView } from "../../../../packages/view/src/index"
import { answered, failed, fakeClient, type Script } from "../../../../packages/client/src/fake"
import { FIXTURE_NOW } from "../../../../packages/view/src/fake"
import { seqIds } from "../../../../packages/world/src/fake"
import { drawnWith } from "../../test-support/boards"
import { CommentsGiven } from "../../test-support/comments"
import { answersBodies, namedBy } from "../../test-support/pages"
import { voicesOf } from "../../test-support/voices"
import { PressCallContext } from "./press"
import { RENDERS } from "./regions"

afterEach(cleanup)

const OTTER = TendyId.spelled("t-dusk-otter")
const HANDOFF = PageId.spelled("handoff")

const POLICY = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">`

const MARKDOWN = ["# Rounding handed to review", "", "- Line totals round once.", "- Credits too.", "", "```ts", "roundHalfEven(total, 2)", "```", "", "A <script>alert(1)</script> stays words."].join("\n")

const words: View = { kind: "stack", items: [{ kind: "heading", text: "Retries", level: 2 }, { kind: "prose", markdown: "Retries back off." }] }

const PLAN = RegionId.spelled("plan")

const viewed = (view: View): Drawing => ({ kind: "view", pieces: piecesOf(view), on: { board: { kind: "tendy", tendy: OTTER }, region: PLAN } })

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
    const shownOn = await canvas(by(viewed(words)))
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
    const shownOn = await region(by(viewed(words)))
    expect([...shownOn.querySelectorAll("[data-drawn] p")].map((each) => each.textContent)).toEqual(["Retries", "Retries back off."])
  })
})

const press = (label: string, tool: string, input: Json, open: readonly string[]): View => ({ kind: "press", label, tool, input, open, glyph: null })

const pressedWith = (view: View, script: Script) => {
  const call = fakeClient({ live: [], reachable: true, script, stream: [] }).call
  const Drawn = RENDERS.drawn
  const shown = (drawn: View) => (
    <PressCallContext.Provider value={call}>
      <Drawn title="Plan" view={{ by: "dusk otter", drawing: viewed(drawn) }} />
    </PressCallContext.Provider>
  )
  const { container, rerender } = drawnWith(shown(view)).view
  return { container, redrawn: (drawn: View) => rerender(shown(drawn)) }
}

const pressing = async (view: View, script: Script) => pressedWith(view, script).container

const buttonNamed = (shownOn: HTMLElement, label: string): HTMLButtonElement => [...shownOn.querySelectorAll("button")].find((one) => one.textContent === label)!

describe("a press drawn in a region", () => {
  test("shows its drawer's label and under it, in Tend's words, the tool and the input it runs, so a label over a different call shows both", async () => {
    const shownOn = await pressing({ kind: "stack", items: [{ kind: "prose", markdown: "The plan is ready." }, press("Approve plan", "pr.merge", { pr: 42 }, [])] }, {})
    expect(buttonNamed(shownOn, "Approve plan").querySelector("svg")).not.toBeNull()
    expect(shownOn.querySelector("[data-press] [data-runs]")!.textContent).toBe('Runs pr.merge with {"pr":42}')
    expect(shownOn.querySelector("[data-drawn] p")!.textContent).toBe("The plan is ready.")
  })

  test("the drawer's label sits isolated in its own direction and wraps whole, inside one frame with Tend's line, apart from the words drawn around it", async () => {
    const shownOn = await pressing({ kind: "stack", items: [{ kind: "prose", markdown: "Runs pr.close with {}" }, press("Approve the plan for the spring release now", "pr.merge", { pr: 42 }, [])] }, {})
    const frame = shownOn.querySelector("[data-press]")!
    const button = frame.querySelector("button")!
    expect([button.querySelector("bdi")?.textContent, button.className.includes("whitespace-normal"), button.className.includes("whitespace-nowrap")]).toEqual(["Approve the plan for the spring release now", true, false])
    expect([frame.className.split(" ").includes("border"), frame.contains(frame.querySelector("[data-runs]")), frame.contains(shownOn.querySelector("[data-drawn] > p"))]).toEqual([true, true, false])
  })

  test("reads what an open field takes once for the press shown, however often the board is drawn again the same", async () => {
    const asked: unknown[] = []
    const script: Script = {
      "boards.fields": (input) => {
        asked.push(input)
        return answered([{ name: "method", required: true, says: null, takes: { kind: "choice", of: ["squash", "rebase"] } }])
      },
    }
    const drawn = (): View => press("Merge", "pr.merge", { pr: 42 }, ["method"])
    const { container, redrawn } = pressedWith(drawn(), script)
    await waitFor(() => expect(container.querySelector("select")).not.toBeNull())
    redrawn(drawn())
    redrawn(drawn())
    await waitFor(() => expect(container.querySelector("select")).not.toBeNull())
    expect(asked).toHaveLength(1)
  })

  test("a daemon that cannot say what a press's fields take says so in its own words, not that the tool is missing", async () => {
    const script: Script = { "boards.fields": () => failed(404, "unwired", "boards.fields is not served by the daemon yet") }
    const shownOn = await pressing(press("Merge", "pr.merge", { pr: 42 }, ["method"]), script)
    await waitFor(() => expect(shownOn.querySelector("[data-fields-unread]")?.textContent).toBe("The daemon that hosts this board could not say what pr.merge's fields take, so this press cannot be filled in: boards.fields is not served by the daemon yet"))
  })

  test("a long input is cut where it says so, and shown whole on asking", async () => {
    const body = "y".repeat(150)
    const shownOn = await pressing(press("Comment", "pr.comment", { body }, []), {})
    expect(shownOn.querySelector("[data-runs]")!.textContent).toContain("…")
    fireEvent.click(buttonNamed(shownOn, "Show the whole input"))
    expect(shownOn.querySelector("[data-runs] pre")!.textContent).toContain(body)
  })

  test("sends boards.press with the board, the region, its place, its label, its tool and what is typed in its open fields", async () => {
    const sent: unknown[] = []
    const script: Script = {
      "boards.fields": () => answered([{ name: "method", required: true, says: null, takes: { kind: "choice", of: ["squash", "rebase"] } }, { name: "note", required: false, says: null, takes: { kind: "text" } }]),
      "boards.press": (input) => {
        sent.push(input)
        return answered({ kind: "done", done: { merged: 42 } })
      },
    }
    const shownOn = await pressing({ kind: "stack", items: [press("Ping", "pr.ping", {}, []), press("Merge", "pr.merge", { pr: 42 }, ["method", "note"])] }, script)
    await waitFor(() => expect(shownOn.querySelector("select")).not.toBeNull())
    fireEvent.change(shownOn.querySelector("select")!, { target: { value: "rebase" } })
    fireEvent.change(shownOn.querySelector("input[aria-label=note]")!, { target: { value: "after review" } })
    fireEvent.click(buttonNamed(shownOn, "Merge"))
    await waitFor(() => expect(sent).toHaveLength(1))
    expect(sent).toEqual([{ board: { kind: "tendy", tendy: OTTER }, region: "plan", at: 1, label: "Merge", tool: "pr.merge", input: { pr: 42, method: "rebase", note: "after review" } }])
    await waitFor(() => expect(shownOn.querySelector("[data-press='1'] [data-ran]")!.className).not.toContain("invisible"))
  })

  test("a press that waits says what it waits for and that it has not run, as no refusal and no ran", async () => {
    const shownOn = await pressing(press("Merge", "pr.merge", { pr: 42 }, []), { "boards.press": () => answered({ kind: "queued", condition: { waitsFor: "the devbox", on: { kind: "gate" } } }) })
    fireEvent.click(buttonNamed(shownOn, "Merge"))
    await waitFor(() => expect(shownOn.querySelector("[data-press] [data-press-waits]")?.textContent).toBe("It waits for the devbox, and has not run yet."))
    expect([shownOn.querySelector("[data-press] [role=alert]"), shownOn.querySelector("[data-ran]")!.className.includes("invisible")]).toEqual([null, true])
  })

  test("a refused press shows the refusal's words in place, by the press, until it is pressed again", async () => {
    const answers = [answered({ kind: "refused", refusal: { kind: { kind: "denied" }, why: "merges are held in this garden" } }), answered({ kind: "done", done: { merged: 42 } })]
    const shownOn = await pressing(press("Merge", "pr.merge", { pr: 42 }, []), { "boards.press": () => answers.shift()! })
    fireEvent.click(buttonNamed(shownOn, "Merge"))
    await waitFor(() => expect(shownOn.querySelector("[data-press] [role=alert]")?.textContent).toBe("merges are held in this garden"))
    fireEvent.click(buttonNamed(shownOn, "Merge"))
    await waitFor(() => expect(shownOn.querySelector("[role=alert]")).toBeNull())
  })

  test("a grid's row carries its own press, and its menu's presses show on asking, drawn the same way", async () => {
    const grid: View = { kind: "grid", columns: [{ label: "PR", beside: [] }], rows: [{ header: "#42", beside: [], cells: [], press: { label: "Merge", tool: "pr.merge", input: { pr: 42 }, open: [], glyph: null }, menu: [{ label: "Close", tool: "pr.close", input: { pr: 42 }, open: [], glyph: "trash" }] }] }
    const shownOn = await pressing(grid, {})
    expect([...shownOn.querySelectorAll("[data-runs]")].map((one) => one.textContent)).toEqual(['Runs pr.merge with {"pr":42}'])
    fireEvent.click(shownOn.querySelector("button[aria-label='What else #42 can do']")!)
    expect([...shownOn.querySelectorAll("[data-runs]")].map((one) => one.textContent)).toEqual(['Runs pr.merge with {"pr":42}', 'Runs pr.close with {"pr":42}'])
  })
})
