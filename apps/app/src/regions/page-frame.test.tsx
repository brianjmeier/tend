import "../../test-support/dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, waitFor } from "@testing-library/react"

import { PAGE_CONTRACT, RegionId, TendyId, type Press } from "../../../../packages/protocol/src/index"
import type { PressedOn } from "../../../../packages/view/src/index"
import { answered, fakeClient, type FakeClient, type Script } from "../../../../packages/client/src/fake"
import { drawnWith } from "../../test-support/boards"
import { NONCE_NAME, type PageAnswer, type PageAsks } from "./framing"
import { ASKS_AREA, NO_NONCE, NOTHING_ASKED, PageFrame, TELL_PENDING, type FramedBody } from "./page-frame"
import { PressCallContext } from "./press"

const NONCE = "8641975320"

const ON: PressedOn = { board: { kind: "tendy", tendy: TendyId.spelled("t-otter") }, region: RegionId.spelled("canvas") }

const SHIP: Press = { label: "Ship it", tool: "pr.merge", input: { pr: 42 }, open: [], glyph: null }

const scripted = (presses: readonly Press[], tells: boolean): FramedBody => ({ kind: "scripted", html: "<h1>Pick</h1><script>document.title = 'picked'</script>", presses, tells })

const windowGives = (nonce: string | null): void => {
  document.querySelectorAll(`meta[name="${NONCE_NAME}"]`).forEach((meta) => meta.remove())
  if (nonce === null) return
  const meta = document.createElement("meta")
  meta.setAttribute("name", NONCE_NAME)
  meta.setAttribute("content", nonce)
  document.head.append(meta)
}

afterEach(() => {
  cleanup()
  windowGives(null)
})

const framed = (body: FramedBody, script: Script) => {
  const client: FakeClient = fakeClient({ live: [], reachable: true, script, stream: [] })
  const { container } = drawnWith(
    <PressCallContext.Provider value={client.call}>
      <PageFrame title="Pick" body={body} on={ON} tendyName="dusk otter" />
    </PressCallContext.Provider>,
  ).view
  const frame = container.querySelector("iframe")!
  return { client, container, frame }
}

const answersTo = (frame: HTMLIFrameElement): PageAnswer[] => {
  const heard: PageAnswer[] = []
  frame.contentWindow!.addEventListener("message", (event) => heard.push((event as MessageEvent).data as PageAnswer))
  return heard
}

const asks = (from: Window, asked: PageAsks["asked"], id: number): void => {
  const data: PageAsks = { kind: "asks", id, asked }
  window.dispatchEvent(new window.MessageEvent("message", { data, source: from as never }))
}

const scriptsOf = (srcdoc: string): readonly Element[] => [...new window.DOMParser().parseFromString(srcdoc, "text/html").querySelectorAll("script")] as never

describe("a page in a region", () => {
  test("without scripts is framed exactly as before: nothing runs, no nonce, no object, only its policy and its words", () => {
    windowGives(NONCE)
    const { frame } = framed({ kind: "html", html: "<h1>Invoice 1042</h1>" }, {})
    expect([frame.getAttribute("sandbox"), frame.getAttribute("srcdoc")]).toEqual(["", `<meta http-equiv="Content-Security-Policy" content="${PAGE_CONTRACT.words.policy}"><base target="_blank"><h1>Invoice 1042</h1>`])
  })

  test("with scripts runs them under the window's nonce and the page's own policy first in its head, Tend's object the only script before its own", () => {
    windowGives(NONCE)
    const { frame } = framed(scripted([SHIP], false), {})
    const srcdoc = frame.getAttribute("srcdoc")!
    const head = new window.DOMParser().parseFromString(srcdoc, "text/html").head
    expect([frame.getAttribute("sandbox"), head.firstElementChild?.getAttribute("content"), scriptsOf(srcdoc).map((one) => one.getAttribute("nonce")), scriptsOf(srcdoc)[1]?.textContent]).toEqual(["allow-scripts", PAGE_CONTRACT.scripted.policy, [NONCE, NONCE], "document.title = 'picked'"])
    expect(scriptsOf(srcdoc)[0]?.textContent).toContain(`"${PAGE_CONTRACT.object}"`)
  })

  test("with scripts in a window that gives no nonce shows its words only, says so, and runs nothing", () => {
    const { container, frame } = framed(scripted([SHIP], true), {})
    expect([frame.getAttribute("sandbox"), frame.getAttribute("srcdoc")!.includes("nonce"), container.textContent]).toEqual(["", false, NO_NONCE])
  })
})

describe("what a page's script asks", () => {
  test("is heard only from the page's own frame: the same ask from any other window shows nothing and sends nothing", async () => {
    windowGives(NONCE)
    const { client, container, frame } = framed(scripted([SHIP], true), { "boards.tell": () => answered({ kind: "done", done: { sent: "canvas" } }) })
    const heard = answersTo(frame)
    asks(window as never, { kind: "press", label: "Ship it" }, 1)
    asks(window as never, { kind: "tell", words: "from elsewhere" }, 2)
    asks(frame.contentWindow!, { kind: "tell", words: "from the page" }, 3)
    await waitFor(() => expect(container.querySelector("[data-page-told]")).not.toBeNull())
    expect([heard, container.querySelector("[data-page-asks] [data-press]") !== null, client.calls.map((one) => one.input)]).toEqual([[{ kind: "answer", id: 3, refused: null }], false, [{ board: ON.board, region: ON.region, words: "from the page" }]])
  })

  test("for a declared press shows Tend's own press under the page, and nothing runs until the person clicks it", async () => {
    windowGives(NONCE)
    const { client, container, frame } = framed(scripted([SHIP], false), { "boards.press": () => answered({ kind: "done", done: { merged: 42 } }) })
    const heard = answersTo(frame)
    asks(frame.contentWindow!, { kind: "press", label: "Ship it" }, 1)
    await waitFor(() => expect(heard).toEqual([{ kind: "answer", id: 1, refused: null }]))
    const shown = container.querySelector("[data-page-asks] [data-press]")!
    expect([shown.querySelector("button")?.textContent, shown.querySelector("[data-runs]")?.textContent, client.calls]).toEqual(["Ship it", 'Runs pr.merge with {"pr":42}', []])
    fireEvent.click(shown.querySelector("button")!)
    await waitFor(() => expect(client.calls).toEqual([{ name: "boards.press", input: { board: ON.board, region: ON.region, at: 0, label: "Ship it", tool: "pr.merge", input: { pr: 42 } } }]))
  })

  test("for a press it was not drawn with, or for words when it was drawn to send none, is refused in words, shows no press and sends nothing", async () => {
    windowGives(NONCE)
    const { client, container, frame } = framed(scripted([SHIP], false), {})
    const heard = answersTo(frame)
    asks(frame.contentWindow!, { kind: "press", label: "Close it" }, 1)
    asks(frame.contentWindow!, { kind: "tell", words: "ship it" }, 2)
    await waitFor(() => expect(heard).toHaveLength(2))
    expect(heard).toEqual([
      { kind: "answer", id: 1, refused: 'The page asked for a press "Close it", and it was drawn with the presses "Ship it": nothing was shown.' },
      { kind: "answer", id: 2, refused: "This page was drawn without words to send its Tendy, so nothing was sent." },
    ])
    expect([container.querySelector("[data-page-asks] [data-press]") !== null, client.calls]).toEqual([false, []])
  })

  test("to tell its Tendy something sends the words through the daemon as the page's, and shows the person what was sent", async () => {
    windowGives(NONCE)
    const { client, container, frame } = framed(scripted([], true), { "boards.tell": () => answered({ kind: "done", done: { sent: "canvas" } }) })
    const heard = answersTo(frame)
    asks(frame.contentWindow!, { kind: "tell", words: "The second layout" }, 7)
    await waitFor(() => expect(heard).toEqual([{ kind: "answer", id: 7, refused: null }]))
    expect([client.calls, container.querySelector("[data-page-told]")?.textContent]).toEqual([[{ name: "boards.tell", input: { board: ON.board, region: ON.region, words: "The second layout" } }], "The page sent dusk otter, marked as written by its script: “The second layout”"])
  })

  test("to tell its Tendy something while its last words are still on their way is refused in words, and only the first is sent", async () => {
    windowGives(NONCE)
    const { client, frame } = framed(scripted([], true), { "boards.tell": () => answered({ kind: "done", done: { mailed: "t-otter" } }) })
    const heard = answersTo(frame)
    const release = client.holds()
    asks(frame.contentWindow!, { kind: "tell", words: "the first" }, 1)
    asks(frame.contentWindow!, { kind: "tell", words: "the second" }, 2)
    await waitFor(() => expect(heard).toHaveLength(1))
    expect(heard).toEqual([{ kind: "answer", id: 2, refused: TELL_PENDING }])
    release()
    await waitFor(() => expect(heard).toHaveLength(2))
    expect([heard[1], client.calls.map((one) => (one.input as { readonly words: string }).words)]).toEqual([{ kind: "answer", id: 1, refused: null }, ["the first"]])
  })

  test("to tell a Tendy that sleeps keeps the words for it, answers the page that they wait, and shows the person what they wait for", async () => {
    windowGives(NONCE)
    const { container, frame } = framed(scripted([], true), { "boards.tell": () => answered({ kind: "queued", condition: { waitsFor: "t-otter to have a run on devbox", on: { kind: "tendy" } } }) })
    const heard = answersTo(frame)
    asks(frame.contentWindow!, { kind: "tell", words: "The second layout" }, 7)
    await waitFor(() => expect(heard).toEqual([{ kind: "answer", id: 7, refused: null }]))
    expect(container.querySelector("[data-page-told]")?.textContent).toBe("The page's words wait for t-otter to have a run on devbox, and reach dusk otter then, marked as written by its script: “The second layout”")
  })
})

describe("the place for Tend's press under a page", () => {
  test("is there before anything is asked whenever the page declares a press, and showing a press in it changes neither that place nor the frame", async () => {
    windowGives(NONCE)
    const { container, frame } = framed(scripted([SHIP], false), {})
    const area = container.querySelector("[data-page-asks]")
    const before = [area?.className, area?.textContent, frame.className]
    asks(frame.contentWindow!, { kind: "press", label: "Ship it" }, 1)
    await waitFor(() => expect(container.querySelector("[data-page-asks] [data-press]")).not.toBeNull())
    expect(before).toEqual([ASKS_AREA, NOTHING_ASKED, frame.className])
    expect([container.querySelector("[data-page-asks]") === area, area?.className, frame.className]).toEqual([true, ASKS_AREA, before[2]])
    expect(["flex-none", "h-32", "overflow-y-auto"].map((one) => ASKS_AREA.split(" ").includes(one))).toEqual([true, true, true])
  })

  test("is not there for a page that declares no press and sends no words", () => {
    windowGives(NONCE)
    const { container } = framed(scripted([], false), {})
    expect(container.querySelector("[data-page-asks]")).toBeNull()
  })
})
