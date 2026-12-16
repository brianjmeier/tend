import { tipSaid } from "../../test-support/dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render } from "@testing-library/react"
import { useState, type ReactNode } from "react"

import { FileId, SENT_AS_FILE } from "../../../../packages/protocol/src/index"
import { manualClock } from "../../../../packages/world/src/fake"
import { TimersContext } from "../kit/timers"
import { ScrollContext } from "../transcript/scroll"
import { fakeScroll } from "../../test-support/scroll"
import type { Slot } from "./attachments"
import { TEND_COMMANDS, type CommandRow } from "./commands"
import { markBeside, markOf, PLAIN } from "../../test-support/program-marks"
import { Composer, continueShows, FORKS_CLOSED, NO_CARRY_ON, type BoxCommand, type CarryOn, type Forks, type Route, type RouteShown, type Stop } from "./composer"
import type { Mentionable } from "./mentions"
import { NO_PRINT_LINE, type PrintLine } from "./print-line"
import type { RingShown } from "../kit/usage-ring"

afterEach(cleanup)

const Timed = ({ children }: { readonly children: ReactNode }) => (
  <ScrollContext.Provider value={fakeScroll()}>
    <TimersContext.Provider value={manualClock(0)}>{children}</TimersContext.Provider>
  </ScrollContext.Provider>
)

const NO_ROUTE: RouteShown = { kind: "none" }

const chosen = (route: Route): RouteShown => ({ kind: "chosen", route })

const NOT_STOPPING: Stop = { kind: "none" }

const NO_FILES: readonly Slot[] = []

const composing = (working: boolean, route: RouteShown = NO_ROUTE, stop: Stop = NOT_STOPPING, files: readonly Slot[] = NO_FILES, printLine: PrintLine = NO_PRINT_LINE) => {
  const sent: string[] = []
  const attaches: string[] = []
  const given: string[] = []
  const removed: string[] = []
  const stops: string[] = []
  const gardened: string[] = []
  const Held = () => {
    const [draft, setDraft] = useState("")
    return (
      <Composer
        shared={null}
        platform="other"
        placeholder="Message…"
        draft={draft}
        onDraft={setDraft}
        working={working}
        route={route}
        routing={{ open: false, drops: (press) => press }}
        routeRefusal={null}
        stop={stop}
        carryOn={NO_CARRY_ON}
        commands={{ tend: [], program: [], foot: null }}
        tendies={[]}
        own="t-own"
        onSend={() => sent.push(draft)}
        onBox={() => false}
        stash={[]}
        onRestore={() => {}}
        onDiscard={() => {}}
        onStop={working ? () => stops.push("stop") : null}
        files={files}
        onAttach={() => attaches.push("attach")}
        onFiles={(chosen) => given.push(...chosen.map((file) => file.name))}
        onRemove={(key) => removed.push(key)}
        cards={[]}
        onPutBack={() => {}}
        printLine={printLine}
        forks={FORKS_CLOSED}
        garden={{ move: null, name: "Moss", tend: () => gardened.push("tend"), start: () => gardened.push("start"), escStops: true }}
      />
    )
  }
  const view = render(<Held />, { wrapper: Timed })
  return { view, sent, attaches, given, removed, stops, gardened, field: view.getByRole("textbox", { name: "Message" }) as HTMLTextAreaElement }
}

describe("markdown in the box", () => {
  const looks = (view: ReturnType<typeof composing>["view"]): readonly (readonly [string, string])[] =>
    [...view.container.querySelectorAll("[data-highlight] [data-look]")].map((span) => [span.getAttribute("data-look") ?? "", span.textContent ?? ""] as const)

  test("the layer behind the words draws the same text styled: bold, code and a link, with the marks left faint", () => {
    const { view, field } = composing(false)
    const text = "put **jam** on `shelf` see [list](https://tend.dev)"
    fireEvent.change(field, { target: { value: text } })
    expect([view.container.querySelector("[data-highlight]")?.textContent, looks(view)]).toEqual([
      `${text} `,
      [
        ["plain", "put "],
        ["marker", "**"],
        ["bold", "jam"],
        ["marker", "**"],
        ["plain", " on "],
        ["marker", "`"],
        ["code", "shelf"],
        ["marker", "`"],
        ["plain", " see "],
        ["marker", "["],
        ["link", "list"],
        ["marker", "](https://tend.dev)"],
      ],
    ])
  })

  test("marks nested inside bold or italic are drawn with both, and a star inside a word is styled as the sent message is", () => {
    const { view, field } = composing(false)
    fireEvent.change(field, { target: { value: "**a `b` [c](https://tend.dev)** a*b*c" } })
    expect(looks(view)).toEqual([
      ["marker", "**"],
      ["bold", "a "],
      ["marker", "`"],
      ["code", "b"],
      ["marker", "`"],
      ["bold", " "],
      ["marker", "["],
      ["link", "c"],
      ["marker", "](https://tend.dev)"],
      ["marker", "**"],
      ["plain", " a"],
      ["marker", "*"],
      ["italic", "b"],
      ["marker", "*"],
      ["plain", "c"],
    ])
    expect([...view.container.querySelectorAll('[data-highlight] [data-look="code"]')].map((span) => span.className.includes("[-webkit-text-stroke"))).toEqual([true])
  })

  test("⌘B wraps the selection in bold and keeps the words selected, typed in as the box's own edit; ⌘K links the selection with the caret where the address goes, and with nothing selected is left alone", () => {
    const { field } = composing(false)
    const typed: string[] = []
    field.addEventListener("input", (event) => typed.push((event as InputEvent).inputType))
    fireEvent.change(field, { target: { value: "put jam on" } })
    field.focus()
    field.setSelectionRange(4, 7)
    fireEvent.keyDown(field, { key: "b", ctrlKey: true })
    expect([field.value, field.selectionStart, field.selectionEnd]).toEqual(["put **jam** on", 6, 9])
    field.setSelectionRange(12, 14)
    fireEvent.keyDown(field, { key: "k", ctrlKey: true })
    expect([field.value, field.selectionStart, typed.filter((one) => one === "insertText").length]).toEqual(["put **jam** [on]()", 17, 2])
    field.setSelectionRange(0, 0)
    expect(fireEvent.keyDown(field, { key: "k", ctrlKey: true })).toBe(true)
    expect(field.value).toBe("put **jam** [on]()")
  })

  test("⌘I makes the selection italic and ⌘E makes it code", () => {
    const { field } = composing(false)
    fireEvent.change(field, { target: { value: "put jam on" } })
    field.focus()
    field.setSelectionRange(0, 3)
    fireEvent.keyDown(field, { key: "i", ctrlKey: true })
    field.setSelectionRange(6, 9)
    fireEvent.keyDown(field, { key: "e", ctrlKey: true })
    expect([field.value, field.selectionStart, field.selectionEnd]).toEqual(["*put* `jam` on", 7, 10])
  })

  test("the words are drawn by the layer behind the box, which scrolls with it, while the box shows only its caret", () => {
    const { view, field } = composing(false)
    const layer = view.container.querySelector<HTMLElement>("[data-highlight]")!
    field.scrollTop = 40
    fireEvent.scroll(field)
    expect([layer.scrollTop, field.classList.contains("text-transparent"), field.classList.contains("caret-ink")]).toEqual([40, true, true])
  })

  test("a web address pasted over a selection makes the selection a link; pasted over nothing it is left to the box", () => {
    const { field } = composing(false)
    fireEvent.change(field, { target: { value: "see the list" } })
    field.focus()
    field.setSelectionRange(4, 12)
    const clipboard = (text: string) => ({ items: [], getData: () => text })
    const made = fireEvent.paste(field, { clipboardData: clipboard("https://tend.dev/list") })
    expect([made, field.value, field.selectionStart]).toEqual([false, "see [the list](https://tend.dev/list)", 37])
    field.setSelectionRange(0, 0)
    expect(fireEvent.paste(field, { clipboardData: clipboard("https://tend.dev") })).toBe(true)
  })
})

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

  test("a soft keyboard's return key says send, since ⏎ sends, and starts each sentence with a capital", () => {
    const { field } = composing(false)
    expect([field.getAttribute("enterkeyhint"), field.getAttribute("autocapitalize")]).toEqual(["send", "sentences"])
  })

  test("what it runs on says its program and model whole in the kit's tooltip and its name", async () => {
    const { view } = composing(false, chosen({ program: "pi-stand-in", credential: null, model:"plain", effort: null, ran: null, kind: "pi" }))
    const press = view.getByRole("button", { name: "Choose the program and model. Runs on pi-stand-in · plain." })
    fireEvent.focus(press)
    expect([(await view.findByRole("tooltip")).textContent, press.hasAttribute("title")]).toEqual(["Choose the program and model. Runs on pi-stand-in · plain.", false])
  })

  test("the box around the field is one rounded white field with a soft line all round, the same on desktop and touch", () => {
    const { view } = composing(false)
    const box = view.container.querySelector("[data-composer] textarea")!.parentElement!.parentElement!
    expect(["rounded-card", "border", "border-line", "bg-surface", "border-t"].map((name) => box.classList.contains(name))).toEqual([true, true, true, true, false])
    expect([...box.classList].some((name) => name.startsWith("touch:"))).toBe(false)
  })

  test("a composing ⏎ is left to the IME", () => {
    const { sent, field } = composing(false)
    fireEvent.change(field, { target: { value: "にほん" } })
    fireEvent.keyDown(field, { key: "Enter", isComposing: true })
    expect(sent).toEqual([])
  })

  test("one row of glyphs under the field: attach, what it runs on, then Tend, New Tendy and Send, the one filled press, each named by its plain action", () => {
    const { view } = composing(false)
    const row = view.container.querySelector("[data-composer] textarea")!.parentElement!.nextElementSibling!
    const presses = [...row.querySelectorAll("button")]
    expect(presses.map((button) => button.getAttribute("aria-label"))).toEqual(["Attach a file", "Choose the program and model.", "Tend: go to what waits on you", "New Tendy", "Send"])
    expect(presses.every((button) => button.querySelector("svg") !== null)).toBe(true)
    expect(presses.map((button) => button.textContent)).toEqual(["", "No model to run on", "", "", ""])
    expect(view.getByRole("button", { name: "Send" }).querySelector("[data-glyph]")?.getAttribute("data-glyph")).toBe("up")
    expect(presses.filter((button) => button.classList.contains("bg-accent")).map((button) => button.getAttribute("aria-label"))).toEqual(["Send"])
    expect(presses.some((button) => button.hasAttribute("title") && button.getAttribute("data-route-press") === null)).toBe(false)
  })

  test("a glyph press is named by its plain action, and its tooltip on keyboard focus shows the key as a key after the words", async () => {
    const { view } = composing(false)
    fireEvent.focus(view.getByRole("button", { name: "New Tendy" }))
    expect(tipSaid(await view.findByRole("tooltip"))).toEqual(["New Tendy", "⌘N"])
  })

  test("Tend goes to what waits on you and New Tendy starts one, from the row", () => {
    const { view, gardened } = composing(false)
    fireEvent.click(view.getByRole("button", { name: "Tend: go to what waits on you" }))
    fireEvent.click(view.getByRole("button", { name: "New Tendy" }))
    expect(gardened).toEqual(["tend", "start"])
  })

  const drawn = (press: HTMLElement): readonly (string | null)[] => [press.querySelector("[data-route-model]")?.textContent ?? null, press.querySelector("[data-route-effort]")?.textContent ?? null]

  test("the route press draws the short model and, in the muted colour, the effort; its name and tip keep the whole sentence with the program", () => {
    const { view } = composing(false, chosen({ program: "work-pi", credential: null, model:"litellm/anthropic/us/Claude Opus 5 us-east-1 (bedrock)", effort: "high", ran: null, kind: "pi" }))
    const press = view.getByRole("button", { name: "Choose the program and model. Runs on work-pi · Claude Opus 5 · high." })
    expect([drawn(press), press.querySelector("[data-route-effort]")!.classList.contains("text-muted"), press.getAttribute("title"), press.querySelector("svg") !== null]).toEqual([["Claude Opus 5", "high"], true, null, true])
  })

  test("a route names the account it stands on: one the person added is drawn beside the model and gives way where the presses are narrow, the machine's own sign-in is said in the name and tip alone", () => {
    const onSeat = { program: "work-pi", credential: { kind: "home", name: "seat one" }, model: "lab/Kimi K3", effort: "high", ran: null, kind: "pi" } as const
    const onOwn = { ...onSeat, credential: { kind: "own" }, effort: null } as const
    const seat = composing(false, chosen(onSeat)).view.getByRole("button", { name: "Choose the program and model. Runs on work-pi · seat one · Kimi K3 · high." })
    const account = seat.querySelector("[data-route-account]") as HTMLElement
    expect([account.textContent, [...account.classList].filter((one) => one.includes("/presses")), account.classList.contains("truncate"), drawn(seat)]).toEqual(["seat one", ["@max-[360px]/presses:hidden"], true, ["Kimi K3", "high"]])
    cleanup()
    const own = composing(false, chosen(onOwn)).view.getByRole("button", { name: "Choose the program and model. Runs on work-pi · the machine's own sign-in · Kimi K3." })
    expect([own.querySelector("[data-route-account]"), drawn(own)]).toEqual([null, ["Kimi K3", null]])
  })

  test("a route with a model and no effort draws the model alone", () => {
    const { view } = composing(false, chosen({ program: "work-pi", credential: null, model:"lab/Kimi K3", effort: null, ran: null, kind: "pi" }))
    expect(drawn(view.getByRole("button", { name: "Choose the program and model. Runs on work-pi · Kimi K3." }))).toEqual(["Kimi K3", null])
  })

  test("a route with no model of its own draws the program's own choice, and a press with no route says there is no model to run on", () => {
    const own = composing(false, chosen({ program: "work-pi", credential: null, model:null, effort: null, ran: null, kind: "pi" }))
    expect(drawn(own.view.getByRole("button", { name: "Choose the program and model. Runs on work-pi · the program's own choice." }))).toEqual(["the program's own choice", null])
    cleanup()
    const bare = composing(false)
    expect(drawn(bare.view.getByRole("button", { name: "Choose the program and model." }))).toEqual(["No model to run on", null])
  })

  test("the program's own choice is drawn whole, and where the presses are narrow it is drawn as default beside the program's mark; neither is cut, and the name and tip keep the whole sentence", async () => {
    const { view } = composing(false, chosen({ program: "work-pi", credential: null, model:null, effort: null, ran: null, kind: "pi" }))
    const press = view.getByRole("button", { name: "Choose the program and model. Runs on work-pi · the program's own choice." })
    const whole = press.querySelector("[data-route-model]") as HTMLElement
    const short = press.querySelector("[data-route-short]") as HTMLElement
    const narrow = (element: HTMLElement): string[] => [...element.classList].filter((one) => one.includes("/presses"))
    expect([whole.textContent, short.textContent, narrow(whole), narrow(short), short.classList.contains("hidden"), [whole, short].some((one) => one.classList.contains("truncate"))]).toEqual(["the program's own choice", "default", ["@max-[392px]/presses:hidden", "touch:@max-[460px]/presses:hidden"], ["@max-[392px]/presses:inline", "touch:@max-[460px]/presses:inline"], true, false])
    fireEvent.focus(press)
    expect((await view.findByRole("tooltip")).textContent).toBe("Choose the program and model. Runs on work-pi · the program's own choice.")
  })

  test("the program's own choice is drawn as the model the program last ran on, with no short phrase, and the name and tip say it is the program's own choice", async () => {
    const { view } = composing(false, chosen({ program: "Claude Code", credential: null, model: null, effort: null, ran: "claude-opus-9", kind: "claude-code" }))
    const press = view.getByRole("button", { name: "Choose the program and model. Runs on Claude Code · claude-opus-9 (the program's own choice)." })
    expect([drawn(press), press.querySelector("[data-route-short]")]).toEqual([["claude-opus-9", null], null])
  })

  test("a chosen model is drawn as chosen, whatever the program last ran on", () => {
    const { view } = composing(false, chosen({ program: "work-pi", credential: null, model: "lab/Kimi K3", effort: null, ran: "claude-opus-9", kind: "pi" }))
    expect(drawn(view.getByRole("button", { name: "Choose the program and model. Runs on work-pi · Kimi K3." }))).toEqual(["Kimi K3", null])
  })

  test("a chosen model is drawn by the one short-name rule, its date stamp dropped, and has no short phrase of its own", () => {
    const { view } = composing(false, chosen({ program: "work-pi", credential: null, model:"anthropic/claude-sonnet-4-5-20250929", effort: null, ran: null, kind: "pi" }))
    const press = view.getByRole("button", { name: "Choose the program and model. Runs on work-pi · claude-sonnet-4-5." })
    expect([drawn(press), press.querySelector("[data-route-short]")]).toEqual([["claude-sonnet-4-5", null], null])
  })

  test("a route still being read draws that it is reading, and one that could not be read draws no words, for the line under it says why", () => {
    const reading = composing(false, { kind: "reading" })
    expect(drawn(reading.view.getByRole("button", { name: "Choose the program and model. Reading the program…" }))).toEqual(["Reading…", null])
    cleanup()
    const unread = composing(false, { kind: "unread", why: "Thistle has ended." })
    expect(unread.view.getByRole("button", { name: "Choose the program and model. Runs on an unknown program." }).textContent).toBe("")
  })

  test("in a narrow row the quiet presses give way before the route press, which takes the room left with no width of its own and keeps the model's name whole on one line while the account beside it is cut first; Send never gives way; the tip carries the name whole", async () => {
    const { view } = composing(false, chosen({ program: "work-pi", credential: null, model:"lab/A Very Long Model Name That Goes On And On", effort: "high", ran: null, kind: "pi" }))
    const press = view.getByRole("button", { name: "Choose the program and model. Runs on work-pi · A Very Long Model Name That Goes On And On · high." })
    const model = press.querySelector("[data-route-model]")!
    const row = [...press.parentElement!.querySelectorAll("button")]
    const quiet = row.filter((one) => one !== press && !one.classList.contains("bg-accent"))
    const send = view.getByRole("button", { name: "Send" })
    expect([press.classList.contains("flex-none"), press.classList.contains("min-w-0"), model.classList.contains("truncate"), model.classList.contains("whitespace-nowrap"), [...model.classList].some((one) => one.startsWith("max-w-")), model.textContent]).toEqual([false, true, false, true, false, "A Very Long Model Name That Goes On And On"])
    expect(model.classList.contains("overflow-x-auto")).toBe(true)
    expect(quiet.map((one) => [one.classList.contains("flex-none"), one.classList.contains("shrink-[10000]"), one.classList.contains("min-w-6")])).toEqual(quiet.map(() => [false, true, true]))
    expect(send.classList.contains("flex-none")).toBe(true)
    expect(press.querySelector("[data-route-effort]")!.classList.contains("@max-[288px]/presses:hidden")).toBe(true)
    fireEvent.focus(press)
    expect((await view.findByRole("tooltip")).textContent).toBe("Choose the program and model. Runs on work-pi · A Very Long Model Name That Goes On And On · high.")
  })

  test("a program not read again keeps its press and says why in a line under it; one never read says why there too; neither says it again in a hover title", () => {
    const stale = composing(false, { kind: "stale", route: { program: "work-pi", credential: null, model:null, effort: null, ran: null, kind: "pi" }, why: "nothing answers at the daemon's address" })
    const press = stale.view.getByRole("button", { name: "Choose the program and model. Runs on work-pi · the program's own choice." })
    expect(press.getAttribute("title")).toBeNull()
    expect(stale.view.container.querySelector("[data-route-unread]")?.textContent).toBe("The program was not read again: nothing answers at the daemon's address.")
    cleanup()
    const unread = composing(false, { kind: "unread", why: "Thistle has ended." })
    const bare = unread.view.getByRole("button", { name: "Choose the program and model. Runs on an unknown program." })
    expect([bare.textContent, bare.getAttribute("title")]).toEqual(["", null])
    expect(unread.view.container.querySelector("[data-route-unread]")?.textContent).toBe("The program could not be read: Thistle has ended.")
    cleanup()
    const fresh = composing(false, chosen({ program: "work-pi", credential: null, model:null, effort: null, ran: null, kind: "pi" }))
    expect(fresh.view.container.querySelector("[data-route-unread]")).toBeNull()
  })

  test("the route press draws the mark of the kind it is handed before the program's name, and the plain glyph when the kind is not known", () => {
    const marked = composing(false, chosen({ program: "work-pi", credential: null, model:null, effort: null, ran: null, kind: "pi" }))
    expect(markBeside(marked.view.getByRole("button", { name: /^Choose the program and model\. Runs on work-pi/ }))).toBe(markOf("pi"))
    cleanup()
    const unknown = composing(false, chosen({ program: "gone", credential: null, model:null, effort: null, ran: null, kind: null }))
    expect(markBeside(unknown.view.getByRole("button", { name: /^Choose the program and model\. Runs on gone/ }))).toBe(PLAIN)
  })

  test("what it runs on is a finger's height on touch", () => {
    const { view } = composing(false, chosen({ program: "stand-in", credential: null, model:null, effort: null, ran: null, kind: "claude-code" }))
    const press = view.getByRole("button", { name: "Choose the program and model. Runs on stand-in · the program's own choice." })
    expect([press.classList.contains("h-6"), press.classList.contains("min-h-6"), press.classList.contains("touch:min-h-11")]).toEqual([false, true, true])
  })

  test("while the Tendy works a Stop press stands before Send, named with the Tendy and Esc, and Send still sends words into the run", () => {
    const { view, sent, stops, field } = composing(true)
    const row = view.container.querySelector("[data-composer] textarea")!.parentElement!.nextElementSibling!
    expect([...row.querySelectorAll("button")].slice(-2).map((button) => button.getAttribute("aria-label"))).toEqual(["Stop Moss", "Send"])
    fireEvent.click(view.getByRole("button", { name: "Stop Moss" }))
    expect(stops).toEqual(["stop"])
    fireEvent.change(field, { target: { value: "and also this" } })
    fireEvent.click(view.getByRole("button", { name: "Send" }))
    expect(sent).toEqual(["and also this"])
  })

  test("with no live run there is no stop to hand in, and so no Stop press", () => {
    const { view } = composing(false)
    expect(view.queryByRole("button", { name: "Stop Moss" })).toBeNull()
  })

  test("while a Stop is on its way the Stop press stays in the row under its own name, says no stopping step, and cannot be pressed again", () => {
    const { view, stops } = composing(true, NO_ROUTE, { kind: "asked" })
    const press = view.getByRole("button", { name: "Stop Moss" }) as HTMLButtonElement
    fireEvent.click(press)
    expect([press.getAttribute("aria-disabled"), stops, view.queryByRole("status"), view.queryByText(/stopping/i)]).toEqual(["true", [], null, null])
  })
})

const kept = (id: string, name: string, sizeBytes: number): Slot => ({ kind: "attached", key: id, file: { id: FileId.spelled(id), name, mimeType: "text/plain", sizeBytes } })

describe("files in the box", () => {
  test("the Continue press shows only while a turn can be carried on and the box holds no words and no files", () => {
    const offered: CarryOn = { kind: "offered", onContinue: () => undefined }
    expect(continueShows(offered, "", [])).toBe(true)
    expect(continueShows({ kind: "going" }, "", [])).toBe(true)
    expect(continueShows(offered, "  \n", [])).toBe(true)
    expect(continueShows(NO_CARRY_ON, "", [])).toBe(false)
    expect(continueShows(offered, "Fern, look again", [])).toBe(false)
    expect(continueShows(offered, "", [kept("f-1.md", "plan.md", 2048)])).toBe(false)
  })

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

  test("with files in the box and no words the filled press sends", () => {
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
  const lineOf = (printLine: PrintLine) => {
    const { view } = composing(false, NO_ROUTE, NOT_STOPPING, NO_FILES, printLine)
    return { view, line: view.container.querySelector("[data-print-line]") as HTMLElement }
  }
  const context: RingShown = { kind: "context", share: 0.04, tone: "calm", says: "Moss has used 4% of what it can keep in mind.", detail: "8.1k of 200k tokens" }
  const usage: RingShown = { kind: "usage", share: 0.82, tone: "near", says: "Claude Code's weekly allowance is 82% used, so it's getting low.", detail: "team-seat" }

  test("prints the program's facts in the faint mono voice, and is empty when there are none", () => {
    const { line } = lineOf({ facts: ["$0.04", "125 tok/s"], rings: [] })
    expect([[...line.querySelectorAll("[data-fact]")].map((one) => one.textContent), line.className.includes("font-mono"), line.className.includes("text-faint")]).toEqual([["$0.04", "125 tok/s"], true, true])
    cleanup()
    expect(lineOf(NO_PRINT_LINE).line.textContent).toBe("")
  })

  test("context and usage are two rings, each one focusable and named by its whole sentence, drawn in the colour of its tone", () => {
    const { line } = lineOf({ facts: [], rings: [context, usage] })
    const rings = [...line.querySelectorAll<HTMLElement>("[data-ring]")]
    expect(rings.map((ring) => [ring.dataset["ring"], ring.tabIndex, ring.getAttribute("aria-label"), ring.classList.contains("text-amber")])).toEqual([
      ["context", 0, "Moss has used 4% of what it can keep in mind. 8.1k of 200k tokens.", false],
      ["usage", 0, "Claude Code's weekly allowance is 82% used, so it's getting low. team-seat.", true],
    ])
  })

  test("a ring's tooltip says the sentence, with the numbers on a second line", async () => {
    const { view, line } = lineOf({ facts: [], rings: [context] })
    fireEvent.focus(line.querySelector("[data-ring]")!)
    const tip = await view.findByRole("tooltip")
    expect([tip.querySelector("[data-tip-detail]")?.textContent, tip.textContent]).toEqual(["8.1k of 200k tokens", "Moss has used 4% of what it can keep in mind.8.1k of 200k tokens"])
  })
})

const PROGRAM_ROWS: readonly CommandRow[] = [
  { id: "review", description: "Review the branch" },
  { id: "reload", description: null },
]

const TENDIES: readonly Mentionable[] = [
  { id: "t-own", name: "Fern" },
  { id: "t-1", name: "Moss Tayberry" },
  { id: "t-2", name: "sage" },
  { id: "t-3", name: "mossy" },
]

const menuing = (working: boolean, first: string) => {
  const sent: string[] = []
  const boxed: string[] = []
  const shell: string[] = []
  const heard = (event: KeyboardEvent): void => {
    shell.push(event.key)
  }
  window.addEventListener("keydown", heard)
  const Held = () => {
    const [draft, setDraft] = useState(first)
    return (
      <Composer
        shared={null}
        platform="other"
        placeholder="Message…"
        draft={draft}
        onDraft={setDraft}
        working={working}
        route={NO_ROUTE}
        routing={{ open: false, drops: (press) => press }}
        routeRefusal={null}
        stop={NOT_STOPPING}
        carryOn={NO_CARRY_ON}
        commands={{ tend: TEND_COMMANDS, program: PROGRAM_ROWS, foot: null }}
        tendies={TENDIES}
        own="t-own"
        onSend={() => sent.push(draft)}
        onBox={(command: BoxCommand) => {
          boxed.push(command.kind)
          return true
        }}
        stash={[]}
        onRestore={() => {}}
        onDiscard={() => {}}
        onStop={() => {}}
        files={NO_FILES}
        onAttach={() => {}}
        onFiles={() => {}}
        onRemove={() => {}}
        cards={[]}
        onPutBack={() => {}}
        printLine={NO_PRINT_LINE}
        forks={FORKS_CLOSED}
        garden={{ move: null, name: "Moss", tend: () => {}, start: null, escStops: true }}
      />
    )
  }
  const view = render(<Held />, { wrapper: Timed })
  const field = view.getByRole("textbox", { name: "Message" }) as HTMLTextAreaElement
  const typeAt = (value: string, caret: number): void => {
    fireEvent.change(field, { target: { value, selectionStart: caret, selectionEnd: caret } })
  }
  const type = (value: string): void => typeAt(value, value.length)
  const rows = (name: string): readonly string[] => {
    const list = view.queryByRole("listbox", { name })
    return list === null ? [] : [...list.querySelectorAll("[role=option]")].map((row) => row.textContent ?? "")
  }
  const chosen = (name: string): string | null => view.queryByRole("listbox", { name })?.querySelector("[aria-selected=true]")?.textContent ?? null
  const done = (): void => window.removeEventListener("keydown", heard)
  return { view, field, sent, boxed, shell, type, typeAt, rows, chosen, done }
}

describe("the / menu over the box (from SessionSurface.tsx)", () => {
  test("a box that opens on a draft holding / shows no menu; the menu opens when / is typed", () => {
    const box = menuing(false, "/")
    const opened = box.rows("Commands")
    box.type("/r")
    expect([opened, box.rows("Commands").length > 0]).toEqual([[], true])
    box.done()
  })

  test("/ opens the Commands list over the box with Tend's rows first, then the program's, each with its description; typing narrows it to one row and a space closes it", () => {
    const box = menuing(false, "")
    box.type("/")
    expect(box.rows("Commands")).toEqual(["/compactCompact the context", "/modelChoose the model", "/effortSet the thinking level", "/forkReturn to a previous message to edit it", "/reviewReview the branch", "/reload"])
    expect(box.view.container.querySelector("[data-composer] > [data-menu]")?.compareDocumentPosition(box.field)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    box.type("/rev")
    expect(box.rows("Commands")).toEqual(["/reviewReview the branch"])
    box.type("/review now")
    expect(box.rows("Commands")).toEqual([])
    box.type("hello /model")
    expect(box.rows("Commands")).toEqual([])
    box.done()
  })

  test("↓ and ↑ walk the rows and wrap, Enter completes /id and a space, Tab completes too, and the next Enter sends", () => {
    const box = menuing(false, "")
    box.type("/")
    expect(box.chosen("Commands")).toBe("/compactCompact the context")
    fireEvent.keyDown(box.field, { key: "ArrowUp" })
    expect(box.chosen("Commands")).toBe("/reload")
    fireEvent.keyDown(box.field, { key: "ArrowDown" })
    fireEvent.keyDown(box.field, { key: "ArrowDown" })
    expect(box.chosen("Commands")).toBe("/modelChoose the model")
    fireEvent.keyDown(box.field, { key: "Enter" })
    expect([box.field.value, box.rows("Commands"), box.sent]).toEqual(["/model ", [], []])
    box.type("/rel")
    fireEvent.keyDown(box.field, { key: "Tab" })
    expect(box.field.value).toBe("/reload ")
    fireEvent.keyDown(box.field, { key: "Enter" })
    expect(box.sent).toEqual(["/reload "])
    box.done()
  })

  test("a click on a row completes it", () => {
    const box = menuing(false, "")
    box.type("/e")
    fireEvent.click(box.view.getByRole("option", { name: /effort/ }))
    expect(box.field.value).toBe("/effort ")
    box.done()
  })

  test("Esc closes the list for this query alone; another query opens it again; each change of the draft selects the first row", () => {
    const box = menuing(false, "")
    box.type("/")
    fireEvent.keyDown(box.field, { key: "ArrowDown" })
    fireEvent.keyDown(box.field, { key: "Escape" })
    expect(box.rows("Commands")).toEqual([])
    box.type("/r")
    expect([box.rows("Commands").length, box.chosen("Commands")]).toEqual([4, "/reviewReview the branch"])
    fireEvent.keyDown(box.field, { key: "ArrowDown" })
    box.type("/re")
    expect(box.chosen("Commands")).toBe("/reviewReview the branch")
    box.done()
  })

  test("while the list is open its keys are its own: Enter does not send, ↑ walks no history, Tab queues nothing, and none of them, Esc too, reaches the window to stop the run or close a tray", () => {
    const box = menuing(true, "")
    box.type("/")
    fireEvent.keyDown(box.field, { key: "ArrowUp" })
    fireEvent.keyDown(box.field, { key: "ArrowDown" })
    fireEvent.keyDown(box.field, { key: "Enter" })
    box.type("/r")
    fireEvent.keyDown(box.field, { key: "Tab" })
    box.type("/")
    fireEvent.keyDown(box.field, { key: "Escape" })
    expect([box.sent, box.boxed, box.shell, box.field.value]).toEqual([[], [], [], "/"])
    fireEvent.keyDown(box.field, { key: "Escape" })
    expect(box.shell).toEqual(["Escape"])
    box.done()
  })

  test("the list leaves a foot under its rows with nothing drawn in it", () => {
    const box = menuing(false, "")
    box.type("/")
    const foot = box.view.container.querySelector("[data-menu] [data-menu-foot]")
    expect([foot !== null, foot?.textContent, foot?.previousElementSibling?.getAttribute("role")]).toEqual([true, "", "listbox"])
    box.done()
  })
})

describe("the @ menu over the box (from SessionSurface.tsx and composer-keys.ts)", () => {
  test("@ at a word's start lists the other Tendies, never the one typing; names that start with the query first; an @ inside a word opens nothing", () => {
    const box = menuing(false, "")
    box.type("ask @")
    expect(box.rows("Tendies")).toEqual(["@Moss Tayberry", "@sage", "@mossy"])
    box.type("ask @mo")
    expect(box.rows("Tendies")).toEqual(["@Moss Tayberry", "@mossy"])
    box.type("mail me@mo")
    expect(box.rows("Tendies")).toEqual([])
    box.type("ask @fe")
    expect(box.rows("Tendies")).toEqual([])
    box.done()
  })

  test("Enter puts @name and a space at the caret, a two-word name whole, and the words after it stay", () => {
    const box = menuing(false, "")
    box.typeAt("ask @mo about it", 7)
    expect(box.rows("Tendies")).toEqual(["@Moss Tayberry", "@mossy"])
    fireEvent.keyDown(box.field, { key: "Enter" })
    expect([box.field.value, box.field.selectionStart, box.sent]).toEqual(["ask @Moss Tayberry  about it", 19, []])
    box.done()
  })

  test("↓ walks to the next Tendy, Tab completes it, and Esc closes the list for this query", () => {
    const box = menuing(false, "")
    box.type("@")
    fireEvent.keyDown(box.field, { key: "ArrowDown" })
    fireEvent.keyDown(box.field, { key: "Tab" })
    expect(box.field.value).toBe("@sage ")
    box.type("@s")
    fireEvent.keyDown(box.field, { key: "Escape" })
    expect(box.rows("Tendies")).toEqual([])
    box.done()
  })
})

describe("the list of earlier messages /fork opens over the box (from SessionSurface.tsx's fork float)", () => {
  const forking = (labels: readonly string[]) => {
    const chosen: string[] = []
    const closed: string[] = []
    const sent: string[] = []
    const Held = () => {
      const [forks, setForks] = useState<Forks>({ kind: "open", rows: labels.map((label, at) => ({ key: `${at}`, label, choose: () => chosen.push(label) })), onClose: () => { closed.push("closed"); setForks(FORKS_CLOSED) } })
      return (
        <Composer
          shared={null}
          platform="other"
          placeholder="Message…"
          draft=""
          onDraft={() => {}}
          working={false}
          route={NO_ROUTE}
          routing={{ open: false, drops: (press) => press }}
          routeRefusal={null}
          stop={NOT_STOPPING}
          carryOn={NO_CARRY_ON}
        commands={{ tend: TEND_COMMANDS, program: [], foot: null }}
          tendies={[]}
          own="t-own"
          onSend={() => sent.push("sent")}
          onBox={() => false}
          stash={[]}
          onRestore={() => {}}
          onDiscard={() => {}}
          onStop={() => {}}
          files={NO_FILES}
          onAttach={() => {}}
          onFiles={() => {}}
          onRemove={() => {}}
          cards={[]}
          onPutBack={() => {}}
          printLine={NO_PRINT_LINE}
          forks={forks}
          garden={{ move: null, name: "Moss", tend: () => {}, start: null, escStops: true }}
        />
      )
    }
    const view = render(<Held />, { wrapper: Timed })
    const field = view.getByRole("textbox", { name: "Message" }) as HTMLTextAreaElement
    const options = () => [...(view.queryByRole("listbox", { name: "Fork from a message" })?.querySelectorAll<HTMLElement>("[role=option]") ?? [])]
    const selected = () => options().find((one) => one.getAttribute("aria-selected") === "true")?.textContent ?? null
    return { view, field, chosen, closed, sent, options, selected }
  }

  test("is a list named Fork from a message, one row per message labelled by its words, the first selected", () => {
    const box = forking(["the newest words", "older words"])
    expect([box.options().map((one) => one.textContent), box.selected()]).toEqual([["the newest words", "older words"], "the newest words"])
  })

  test("↓ and ↑ move with wrap, Enter chooses and never sends, Escape closes", () => {
    const box = forking(["three", "two", "one"])
    fireEvent.keyDown(box.field, { key: "ArrowUp" })
    const wrapped = box.selected()
    fireEvent.keyDown(box.field, { key: "ArrowDown" })
    fireEvent.keyDown(box.field, { key: "ArrowDown" })
    const moved = box.selected()
    fireEvent.keyDown(box.field, { key: "Enter" })
    fireEvent.keyDown(box.field, { key: "Escape" })
    expect([wrapped, moved, box.chosen, box.sent, box.closed, box.options()]).toEqual(["one", "two", ["two"], [], ["closed"], []])
  })

  test("a row under the pointer is selected, and a click chooses it", () => {
    const box = forking(["three", "two", "one"])
    fireEvent.pointerMove(box.options()[2]!)
    const hovered = box.selected()
    fireEvent.click(box.options()[1]!)
    expect([hovered, box.chosen]).toEqual(["one", ["two"]])
  })
})

describe("the composer drawn with no window around it, as the seal bed draws it", () => {
  test("draws its box, and ⏎ sends", () => {
    const sent: string[] = []
    const Bare = ({ children }: { readonly children: ReactNode }) => (
      <ScrollContext.Provider value={fakeScroll()}>
        <TimersContext.Provider value={manualClock(0)}>{children}</TimersContext.Provider>
      </ScrollContext.Provider>
    )
    const Held = () => {
      const [draft, setDraft] = useState("")
      return (
        <Composer
          shared={null}
          platform="mac"
          placeholder="Message…"
          draft={draft}
          onDraft={setDraft}
          working={false}
          route={NO_ROUTE}
          routing={{ open: false, drops: (press) => press }}
          routeRefusal={null}
          stop={NOT_STOPPING}
          carryOn={NO_CARRY_ON}
          commands={{ tend: [], program: [], foot: null }}
          tendies={[]}
          own="t-own"
          onSend={() => sent.push(draft)}
          onBox={() => false}
          stash={[]}
          onRestore={() => {}}
          onDiscard={() => {}}
          onStop={null}
          files={NO_FILES}
          onAttach={() => {}}
          onFiles={() => {}}
          onRemove={() => {}}
          cards={[]}
          onPutBack={() => {}}
          printLine={NO_PRINT_LINE}
          forks={FORKS_CLOSED}
          garden={{ move: null, name: "Moss", tend: () => {}, start: null, escStops: true }}
        />
      )
    }
    const view = render(<Held />, { wrapper: Bare })
    const field = view.getByRole("textbox", { name: "Message" })
    fireEvent.change(field, { target: { value: "dust the shelf" } })
    fireEvent.keyDown(field, { key: "Enter" })
    expect(sent).toEqual(["dust the shelf"])
  })
})

describe("a shared draft in the box", () => {
  const sharing = (busy: boolean) => {
    const pressed: string[] = []
    const shared = { id: "share-1", text: "a link to keep", files: [], busy, status: null, failure: null, delivered: false, edit: () => {}, remove: () => {}, send: () => pressed.push("send"), discard: () => pressed.push("discard"), later: () => pressed.push("later") }
    const view = render(
      <Composer
        shared={shared}
        platform="other"
        placeholder="Message…"
        draft=""
        onDraft={() => {}}
        working={false}
        route={NO_ROUTE}
        routing={{ open: false, drops: (press) => press }}
        routeRefusal={null}
        stop={NOT_STOPPING}
        carryOn={NO_CARRY_ON}
        commands={{ tend: [], program: [], foot: null }}
        tendies={[]}
        own="t-own"
        onSend={() => {}}
        onBox={() => false}
        stash={[]}
        onRestore={() => {}}
        onDiscard={() => {}}
        onStop={null}
        files={NO_FILES}
        onAttach={null}
        onFiles={null}
        onRemove={() => {}}
        cards={[]}
        onPutBack={() => {}}
        printLine={NO_PRINT_LINE}
        forks={FORKS_CLOSED}
        garden={{ move: null, name: "Moss", tend: () => {}, start: null, escStops: true }}
      />,
      { wrapper: Timed },
    )
    return { view, pressed }
  }

  test("Later and Discard say their words beside their glyphs, a finger's height on touch, keep the draft in the box, and each does its own job", () => {
    const { view, pressed } = sharing(false)
    const later = view.getByRole("button", { name: "Later" })
    const discard = view.getByRole("button", { name: "Discard" })
    fireEvent.click(later)
    fireEvent.click(discard)
    expect([later.textContent, discard.textContent, [later, discard].map((press) => press.querySelector("svg") !== null && press.classList.contains("touch:min-h-11")), (view.getByRole("textbox", { name: "Message" }) as HTMLTextAreaElement).value, pressed]).toEqual(["Later", "Discard", [true, true], "a link to keep", ["later", "discard"]])
  })

  test("while the draft is busy, Later and Discard stay in place but do nothing", () => {
    const { view, pressed } = sharing(true)
    const presses = ["Later", "Discard"].map((name) => view.getByRole("button", { name }))
    presses.forEach((press) => fireEvent.click(press))
    expect([presses.map((press) => press.getAttribute("aria-disabled")), pressed]).toEqual([["true", "true"], []])
  })
})
