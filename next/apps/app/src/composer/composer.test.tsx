import "../../test-support/dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render } from "@testing-library/react"
import { useState } from "react"

import { FileId, SENT_AS_FILE } from "../../../../packages/protocol/src/index"
import type { Slot } from "./attachments"
import { Composer, type Route, type Stop } from "./composer"
import { NO_PRINT_LINE, type PrintLine } from "./print-line"

afterEach(cleanup)

const NO_ROUTE: Route | null = null

const NOT_STOPPING: Stop = { kind: "none" }

const NO_FILES: readonly Slot[] = []

const composing = (working: boolean, route: Route | null = NO_ROUTE, stop: Stop = NOT_STOPPING, files: readonly Slot[] = NO_FILES, printLine: PrintLine = NO_PRINT_LINE) => {
  const sent: string[] = []
  const attaches: string[] = []
  const given: string[] = []
  const removed: string[] = []
  const stops: string[] = []
  const routes: string[] = []
  const Held = () => {
    const [draft, setDraft] = useState("")
    return (
      <Composer
        placeholder="Message…"
        draft={draft}
        onDraft={setDraft}
        working={working}
        route={route}
        onRoute={() => routes.push("route")}
        picker={null}
        routeRefusal={null}
        stop={stop}
        onSend={() => sent.push(draft)}
        onBox={() => false}
        stash={[]}
        onRestore={() => {}}
        onDiscard={() => {}}
        onStop={() => stops.push("stop")}
        files={files}
        onAttach={() => attaches.push("attach")}
        onFiles={(chosen) => given.push(...chosen.map((file) => file.name))}
        onRemove={(key) => removed.push(key)}
        printLine={printLine}
      />
    )
  }
  const view = render(<Held />)
  return { view, sent, attaches, given, removed, stops, routes, field: view.getByRole("textbox", { name: "Message" }) as HTMLTextAreaElement }
}

describe("the composer box", () => {
  test("⏎ sends, ⇧⏎ is a newline, the round press sends", () => {
    const { view, sent, field } = composing(false)
    expect(field.getAttribute("placeholder")).toBe("Message…")
    fireEvent.change(field, { target: { value: "put jam on the shelf" } })
    fireEvent.keyDown(field, { key: "Enter", shiftKey: true })
    expect(sent).toEqual([])
    fireEvent.keyDown(field, { key: "Enter" })
    fireEvent.click(view.getByRole("button", { name: "Send" }))
    expect(sent).toEqual(["put jam on the shelf", "put jam on the shelf"])
  })

  test("a composing ⏎ is left to the IME", () => {
    const { sent, field } = composing(false)
    fireEvent.change(field, { target: { value: "にほん" } })
    fireEvent.keyDown(field, { key: "Enter", isComposing: true })
    expect(sent).toEqual([])
  })

  test("the bottom bar keeps attach, what it runs on and the round send in their places, each with a glyph", () => {
    const { view } = composing(false)
    const bar = view.container.querySelector("[data-composer] textarea + div")!
    expect([...bar.querySelectorAll("button")].map((button) => button.getAttribute("aria-label"))).toEqual(["Attach", "Runs on: Choose a program", "Send"])
    expect([...bar.querySelectorAll("button")].every((button) => button.querySelector("svg") !== null)).toBe(true)
    const send = view.getByRole("button", { name: "Send" })
    expect(send.className).toContain("size-[26px]")
    expect(send.className).toContain("bg-ink")
  })

  test("the paperclip asks for the picker; the route press asks for the route picker", () => {
    const { view, attaches, routes } = composing(false)
    fireEvent.click(view.getByRole("button", { name: "Attach" }))
    fireEvent.click(view.getByRole("button", { name: "Runs on: Choose a program" }))
    expect([attaches, routes]).toEqual([["attach"], ["route"]])
  })

  test("the route press names the program, the short model and the effort; with no route it asks for a program, and a route with no model names the program's own choice", () => {
    const { view } = composing(false, { program: "work-pi", model: "litellm/anthropic/us/Claude Opus 5 us-east-1 (bedrock)", effort: "high" })
    const press = view.getByRole("button", { name: "Runs on: work-pi · Claude Opus 5 · high" })
    expect([press.textContent, press.getAttribute("title"), press.querySelector("svg") !== null]).toEqual(["work-pi · Claude Opus 5 · high", "work-pi · Claude Opus 5 · high", true])
    cleanup()
    const bare = composing(false)
    expect(bare.view.getByRole("button", { name: "Runs on: Choose a program" }).textContent).toBe("Choose a program")
    cleanup()
    const own = composing(false, { program: "work-pi", model: null, effort: null })
    expect(own.view.getByRole("button", { name: "Runs on: work-pi · the program's own choice" }).textContent).toBe("work-pi · the program's own choice")
  })

  test("while the Tendy works and the box is empty, the send press is a red Stop; words make it Send again", () => {
    const { view, sent, stops, field } = composing(true)
    const stop = view.getByRole("button", { name: "Stop" })
    expect(stop.className).toContain("bg-red")
    expect(view.queryByRole("button", { name: "Send" })).toBeNull()
    fireEvent.click(stop)
    expect(stops).toEqual(["stop"])
    fireEvent.change(field, { target: { value: "and also this" } })
    fireEvent.click(view.getByRole("button", { name: "Send" }))
    expect(sent).toEqual(["and also this"])
  })

  test("while a Stop is on its way the press and the line above the box say Stopping…, then Still stopping…", () => {
    const { view } = composing(true, NO_ROUTE, { kind: "stopping" })
    expect(view.getByRole("button", { name: "Stopping…" }).className).toContain("bg-red")
    expect(view.getByRole("status").textContent).toBe("Stopping…")
    cleanup()
    const late = composing(true, NO_ROUTE, { kind: "stillStopping" })
    expect(late.view.getByRole("button", { name: "Still stopping…" })).toBeDefined()
    expect(late.view.getByRole("status").textContent).toBe("Still stopping…")
  })
})

const kept = (id: string, name: string, sizeBytes: number): Slot => ({ kind: "attached", key: id, file: { id: FileId.spelled(id), name, mimeType: "text/plain", sizeBytes } })

describe("files in the box", () => {
  test("each attached file is a chip with its name and size and a press that removes it, and one chip says attaching… while any upload runs", () => {
    const attaching: Slot = { kind: "attaching", key: "k-3", picked: { name: "c.png", mimeType: "image/png", sizeBytes: 9, bytes: async () => new Uint8Array(9) } }
    const { view, removed } = composing(false, NO_ROUTE, NOT_STOPPING, [kept("f-1.md", "plan.md", 2048), kept("f-2.txt", "notes.txt", 10), attaching])
    const chips = view.container.querySelector("[data-box-files]")!
    expect([...chips.querySelectorAll("[data-file-chip]")].map((chip) => chip.textContent)).toEqual(["plan.md · 2kb", "notes.txt · 1kb", "attaching…"])
    fireEvent.click(view.getByRole("button", { name: "Remove notes.txt" }))
    expect(removed).toEqual(["f-2.txt"])
    expect(view.queryByRole("button", { name: "Remove c.png" })).toBeNull()
  })

  test("a paste of files hands them over and keeps them out of the words; a paste of words is left alone", () => {
    const { given, field } = composing(false)
    const png = new File([new Uint8Array(3)], "shot.png", { type: "image/png" })
    const pasted = fireEvent.paste(field, { clipboardData: { items: [{ kind: "file", getAsFile: () => png }] } })
    expect([given, pasted]).toEqual([["shot.png"], false])
    const words = fireEvent.paste(field, { clipboardData: { items: [{ kind: "string", getAsFile: () => null }] } })
    expect([given, words]).toEqual([["shot.png"], true])
  })

  test("with files in the box and no words the round press sends rather than stops", () => {
    const { view } = composing(true, NO_ROUTE, NOT_STOPPING, [kept("f-1.md", "plan.md", 2048)])
    expect(view.getByRole("button", { name: "Send" })).toBeTruthy()
  })

  test("a draft too long to send as words says it will be sent as an attachment while it is typed, and stops saying so once short again", () => {
    const { view, field } = composing(false)
    fireEvent.change(field, { target: { value: "x".repeat(16 * 1024) } })
    expect(view.getByRole("status").textContent).toBe(SENT_AS_FILE)
    fireEvent.change(field, { target: { value: "short again" } })
    expect(view.queryByText(SENT_AS_FILE)).toBeNull()
  })
})

describe("the line under the box", () => {
  const lineOf = (printLine: PrintLine): HTMLElement => composing(false, NO_ROUTE, NOT_STOPPING, NO_FILES, printLine).view.container.querySelector("[data-print-line]") as HTMLElement

  test("prints the program's facts in the faint mono voice, and is empty when there are none", () => {
    const line = lineOf({ facts: ["context 12k / 200k (6%) · cost $0.04"], mark: null })
    expect([line.textContent, line.className.includes("font-mono"), line.className.includes("text-faint")]).toEqual(["context 12k / 200k (6%) · cost $0.04", true, true])
    cleanup()
    expect(lineOf(NO_PRINT_LINE).textContent).toBe("")
  })

  test("an exhausted limit is the amber chip titled with the whole sentence, with the reason and what Tend did on the line below it", () => {
    const line = lineOf({ facts: ["context 12k / 200k (6%)"], mark: { kind: "spent", words: "work · five-hour window · free again at 11:20", below: "out of extra usage · moved to codex", title: "work hit its five-hour window (out of extra usage); moved to codex." } })
    const chip = line.querySelector("[data-usage-limit='exhausted']") as HTMLElement
    expect([chip.textContent, chip.getAttribute("title"), chip.className.includes("amber"), line.querySelector("[data-usage-limit-reason]")?.textContent]).toEqual([
      "work · five-hour window · free again at 11:20",
      "work hit its five-hour window (out of extra usage); moved to codex.",
      true,
      "out of extra usage · moved to codex",
    ])
  })

  test("a warning is a plain word on the line, with no chip", () => {
    const line = lineOf({ facts: [], mark: { kind: "warning", words: "seven-day limit 82% used" } })
    expect([line.querySelector("[data-usage-limit='warning']")?.textContent, line.querySelector("[data-usage-limit='exhausted']")]).toEqual(["seven-day limit 82% used", null])
  })
})
