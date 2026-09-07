import { useState } from "react"
import { Segmented } from "./primitives"
import { LOADER_SIZES } from "./loader"
/**
 * The kit, tested the way a screen meets it: render a piece, press it,
 * read what it says. Behaviour and the state language — never a snapshot.
 */

import "../../renderer/test-support/test-dom"
import { overrideWindowDimensions, setScreenWidth } from "../../renderer/test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render, within } from "@testing-library/react"

import {
  BoardTabs,
  Chip,
  TOOL_TITLE,
  PHONE_STRIP_MORE,
  PHONE_STRIP_TOOLS,
  ToolStrip,
  SubagentCard,
  SidebarRow,
  Composer,
  Confirm,
  IconButton,
  InboxRow,
  Menu,
  OptionCard,
  Palette,
  PaneTab,
  PaneTabs,
  Plate,
  PrRow,
  Press,
  Row,
  StateDot,
  StateWord,
  Trace,
  isHollow,
  type DotState,
  ICON_NAMES,
  ICONS,
} from "./index"
import { LONG_PRESS_MS } from "./rows"

afterEach(cleanup)

const dot = (state: DotState) =>
  document.querySelector(`[data-state="${state}"]`) as HTMLElement

describe("the state dot", () => {
  test("every state wears its own dot; queued, returned, resting and gone are hollow", () => {
    const states: readonly DotState[] = [
      "working", "settled", "queued", "needs", "returned", "resting", "gone", "broken", "lost", "unread",
    ]
    render(
      <>
        {states.map((state) => (
          <StateDot key={state} state={state} />
        ))}
      </>,
    )
    for (const state of states) expect(dot(state)).not.toBeNull()
    expect(states.filter(isHollow)).toEqual(["queued", "returned", "resting", "gone"])
  })

  test("returned prints a check before the word; settled prints only the word", () => {
    const view = render(<StateWord state="returned">returned</StateWord>)
    expect(view.container.querySelector("svg")).not.toBeNull()
    expect(view.container.textContent).toBe("returned")
    view.rerender(<StateWord state="settled">settled</StateWord>)
    expect(view.container.querySelector("svg")).toBeNull()
  })
})

describe("presses", () => {
  test("a press fires once per click and not at all while disabled", () => {
    let presses = 0
    const view = render(<Press onClick={() => presses++}>Watch</Press>)
    fireEvent.click(view.getByRole("button", { name: "Watch" }))
    expect(presses).toBe(1)
    view.rerender(
      <Press onClick={() => presses++} disabled title="Nothing to watch">
        Watch
      </Press>,
    )
    const button = view.getByRole("button", { name: "Watch" })
    fireEvent.click(button)
    expect(presses).toBe(1)
    expect(button.getAttribute("title")).toBe("Nothing to watch")
  })

  test("a busy press keeps its word, says aria-busy, and reserves the S leaf's footprint in the icon's slot from the first frame (TDA-28, Loaders rows 09/12)", async () => {
    const view = render(<Press busy>Watch…</Press>)
    const button = view.getByRole("button", { name: "Watch…" })
    expect(button.getAttribute("aria-busy")).toBe("true")
    /* Not disabled by the leaf — that is the caller's truth. */
    expect((button as HTMLButtonElement).disabled).toBe(false)
    /* The slot is held at the S leaf's box, pulled 3px into the press each
       side so it takes the icon's 14px, before the leaf shows… */
    const held = button.firstElementChild as HTMLElement
    expect(held.getAttribute("data-held-slot")).toBe("")
    expect(held.className).toContain("-mx-[3px]")
    expect((held.firstElementChild as HTMLElement).style.width).toBe(`${LOADER_SIZES.sm.box}px`)
    /* …and the S leaf that then appears wears the same footprint, so the
       word never moves; the press stays 28px, the box is 20. */
    await new Promise((resolve) => setTimeout(resolve, 350))
    const leaf = button.querySelector("[data-loader]") as HTMLElement
    expect(leaf.getAttribute("data-loader")).toBe("sm")
    expect(leaf.className).toContain("-mx-[3px]")
    expect(LOADER_SIZES.sm.box).toBeLessThan(28)
    view.rerender(<Press>Watch</Press>)
    expect(view.getByRole("button", { name: "Watch" }).getAttribute("aria-busy")).toBeNull()
  })

  test("a segmented choice is a radio group: the chosen option is checked and washed, the others are quiet words (TDA-40)", () => {
    const chosen: string[] = []
    const view = render(
      <Segmented label="Filter" value="all" options={[{ value: "needs", label: "Needs you" }, { value: "all", label: "All" }]} onChange={(value) => chosen.push(value)} />,
    )
    expect(view.getByRole("radiogroup", { name: "Filter" })).toBeDefined()
    const all = view.getByRole("radio", { name: "All" })
    const needs = view.getByRole("radio", { name: "Needs you" })
    expect(all.getAttribute("aria-checked")).toBe("true")
    expect(all.className).toContain("bg-selected")
    expect(needs.className).not.toMatch(/border-line|shadow-card/)
    expect(all.className).not.toMatch(/border-line|shadow-card/)
    fireEvent.click(needs)
    expect(chosen).toEqual(["needs"])
  })

  test("a segmented choice's arrows move the choice and the focus together, so Space confirms the new option; Tab leaves from it", () => {
    function Appearance() {
      const [value, setValue] = useState<"light" | "dark" | "system">("light")
      return <Segmented label="Appearance" value={value} options={[{ value: "light", label: "Light" }, { value: "dark", label: "Dark" }, { value: "system", label: "System" }]} onChange={setValue} />
    }
    const view = render(<Appearance />)
    const light = view.getByRole("radio", { name: "Light" })
    light.focus()
    expect(document.activeElement).toBe(light)
    fireEvent.keyDown(light, { key: "ArrowRight" })
    const dark = view.getByRole("radio", { name: "Dark" })
    expect(dark.getAttribute("aria-checked")).toBe("true")
    expect(document.activeElement).toBe(dark)
    /* Roving tabIndex follows the choice: only Dark is in the Tab order. */
    expect(dark.getAttribute("tabindex")).toBe("0")
    expect(light.getAttribute("tabindex")).toBe("-1")
    /* Space on the focused option activates it — the button's click — and
       confirms Dark, not the Light the finger left. */
    fireEvent.click(document.activeElement as HTMLElement)
    expect(view.getByRole("radio", { name: "Light" }).getAttribute("aria-checked")).toBe("false")
    /* Left from the first wraps to the last, focus with it. */
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "ArrowLeft" })
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "ArrowLeft" })
    const system = view.getByRole("radio", { name: "System" })
    expect(system.getAttribute("aria-checked")).toBe("true")
    expect(document.activeElement).toBe(system)
    /* Tab is not the group's key: it leaves from wherever focus stands. */
    fireEvent.keyDown(system, { key: "Tab" })
    expect(system.getAttribute("aria-checked")).toBe("true")
  })

  test("every radio-group arrow moves a segmented choice: Right and Down advance, Left and Up retreat, each wrapping at the ends, choice and focus together, the key's default prevented", () => {
    type Look = "light" | "dark" | "system"
    function Appearance() {
      const [value, setValue] = useState<Look>("dark")
      return <Segmented label="Appearance" value={value} options={[{ value: "light", label: "Light" }, { value: "dark", label: "Dark" }, { value: "system", label: "System" }]} onChange={setValue} />
    }
    /* From the middle to its neighbour, then off that end to the other. */
    const arrows = [
      { key: "ArrowRight", adjacent: "System", wrapped: "Light" },
      { key: "ArrowDown", adjacent: "System", wrapped: "Light" },
      { key: "ArrowLeft", adjacent: "Light", wrapped: "System" },
      { key: "ArrowUp", adjacent: "Light", wrapped: "System" },
    ] as const
    for (const { key, adjacent, wrapped } of arrows) {
      const view = render(<Appearance />)
      view.getByRole("radio", { name: "Dark" }).focus()
      for (const name of [adjacent, wrapped]) {
        /* fireEvent reports false when the handler prevented the default. */
        expect(fireEvent.keyDown(document.activeElement as HTMLElement, { key })).toBe(false)
        const radio = view.getByRole("radio", { name })
        expect(radio.getAttribute("aria-checked")).toBe("true")
        expect(document.activeElement).toBe(radio)
        /* The chosen option alone is checked and alone in the Tab order. */
        expect(view.getAllByRole("radio", { checked: true })).toEqual([radio])
        expect(view.getAllByRole("radio").filter((each) => each.getAttribute("tabindex") === "0")).toEqual([radio])
      }
      view.unmount()
    }
  })


  test("an icon button speaks its label and its active state", () => {
    const view = render(<IconButton name="plus" label="New tab" active />)
    const button = view.getByRole("button", { name: "New tab" })
    expect(button.getAttribute("aria-pressed")).toBe("true")
    expect(button.getAttribute("title")).toBe("New tab")
  })

  test("a chip says its tone", () => {
    const view = render(
      <>
        <Chip>main</Chip>
        <Chip tone="amber" mono={false}>needs you</Chip>
      </>,
    )
    expect(view.getByText("main").getAttribute("data-tone")).toBe("neutral")
    expect(view.getByText("needs you").getAttribute("data-tone")).toBe("amber")
  })
})

describe("menus and the palette", () => {
  test("a menu item runs its verb; a disabled item stays put", () => {
    const ran: string[] = []
    const view = render(
      <Menu
        items={[
          { label: "Rename", kbd: "R", onSelect: () => ran.push("rename") },
          { label: "Kill", danger: true, onSelect: () => ran.push("kill") },
          { label: "Revive", disabled: true, title: "Still alive", onSelect: () => ran.push("revive") },
        ]}
      />,
    )
    fireEvent.click(view.getByRole("menuitem", { name: /Rename/ }))
    fireEvent.click(view.getByRole("menuitem", { name: "Revive" }))
    expect(ran).toEqual(["rename"])
    expect(view.getByRole("menuitem", { name: "Revive" }).getAttribute("title")).toBe(
      "Still alive",
    )
  })

  test("the palette prints one muted line when nothing matches, and rows when they do", () => {
    const view = render(<Palette query="zzz" sections={[{ label: "Actions", rows: [] }]} />)
    expect(view.getByText("No matches")).not.toBeNull()
    expect(view.queryByText("Actions")).toBeNull()
    let opened = ""
    view.rerender(
      <Palette
        query="split"
        sections={[
          {
            label: "Actions",
            rows: [
              { icon: "split", label: "Split right", kbd: "⌘\\", selected: true, onSelect: () => (opened = "split") },
            ],
          },
        ]}
      />,
    )
    const row = view.getByRole("option", { name: /Split right/ })
    expect(row.getAttribute("aria-selected")).toBe("true")
    fireEvent.click(row)
    expect(opened).toBe("split")
  })

  test("typing in the palette reports the query", () => {
    let query = ""
    const view = render(<Palette query="" onQuery={(next) => (query = next)} sections={[]} />)
    fireEvent.input(view.getByRole("combobox", { name: "Jump to" }), {
      target: { value: "new" },
    })
    expect(query).toBe("new")
  })
})

describe("the conversation", () => {
  test("an option card is the answer: press it, and it says whether it was chosen", () => {
    let answered = 0
    const view = render(
      <OptionCard letter="A" title="Emit only" body="~1 day" lean onAnswer={() => answered++} />,
    )
    const card = view.getByRole("radio", { name: /Emit only/ })
    expect(card.getAttribute("aria-checked")).toBe("false")
    expect(view.getByText("lean")).not.toBeNull()
    fireEvent.click(card)
    expect(answered).toBe(1)
    view.rerender(<OptionCard letter="A" title="Emit only" body="~1 day" chosen />)
    expect(view.getByRole("radio", { name: /Emit only/ }).getAttribute("aria-checked")).toBe(
      "true",
    )
  })

  test("Enter sends, Shift+Enter does not, and a running session offers Stop", () => {
    let sent = 0
    let stopped = 0
    const view = render(
      <Composer model="Kimi K3" level="high" state="settled" word="settled" onSend={() => sent++} />,
    )
    const field = view.getByRole("textbox", { name: "Message" })
    expect(field.getAttribute("placeholder")).toBe("Message…")
    fireEvent.keyDown(field, { key: "Enter", shiftKey: true })
    expect(sent).toBe(0)
    fireEvent.keyDown(field, { key: "Enter" })
    expect(sent).toBe(1)
    fireEvent.click(view.getByRole("button", { name: "Send" }))
    expect(sent).toBe(2)
    view.rerender(
      <Composer model="Kimi K3" level="high" state="working" word="working" running onStop={() => stopped++} />,
    )
    expect(view.queryByRole("button", { name: "Send" })).toBeNull()
    fireEvent.click(view.getByRole("button", { name: "Stop" }))
    expect(stopped).toBe(1)
  })

  test("a primary verb replaces the send circle", () => {
    const view = render(<Composer model="sol" level="high" state="settled" word="settled" primary="Fix" />)
    expect(view.queryByRole("button", { name: "Send" })).toBeNull()
    expect(view.getByRole("button", { name: "Fix" })).not.toBeNull()
  })

  test("a trace folds open and says so", () => {
    let open = false
    const view = render(
      <Trace kind="bash" label="bash" arg="rg deadline" open={open} onToggle={() => (open = !open)}>
        output
      </Trace>,
    )
    const row = view.getByRole("button", { name: /bash/ })
    expect(row.getAttribute("aria-expanded")).toBe("false")
    expect(view.queryByText("output")).toBeNull()
    fireEvent.click(row)
    expect(open).toBe(true)
    view.rerender(
      <Trace kind="bash" label="bash" arg="rg deadline" open onToggle={() => {}}>
        output
      </Trace>,
    )
    expect(view.getByText("output")).not.toBeNull()
  })
})

describe("rows and tabs", () => {
  test("a plate folds and says so", () => {
    let open = true
    const view = render(<Plate label="Live" count={5} open={open} onToggle={() => (open = !open)} />)
    const plate = view.getByRole("button", { name: /Live/ })
    expect(plate.getAttribute("aria-expanded")).toBe("true")
    expect(view.getByText("5")).not.toBeNull()
    fireEvent.click(plate)
    expect(open).toBe(false)
  })

  test("a failed launch offers Retry and mark read, never open beside", () => {
    let retried = 0
    const view = render(
      <InboxRow kind="failed" title="fix lane for #3202" what="launch failed" source="Pull requests" age="6h" onRetry={() => retried++} />,
    )
    fireEvent.click(view.getByRole("button", { name: "Retry" }))
    expect(retried).toBe(1)
    expect(view.getByRole("button", { name: "Mark read" })).not.toBeNull()
    expect(view.queryByRole("button", { name: "Open beside" })).toBeNull()
    view.rerender(
      <InboxRow kind="needs" title="deadline worker" what="asks" source="Workers" age="41m" />,
    )
    expect(view.getByRole("button", { name: "Open beside" })).not.toBeNull()
  })

  test("a row's verbs slot rides beside rename · open beside · ⋯", () => {
    let watched = 0
    const view = render(
      <Row name="Extract" state="working" word="working" age="2h" verbs={<Press size="sm" onClick={() => watched++}>Watch</Press>} />,
    )
    fireEvent.click(view.getByRole("button", { name: "Watch" }))
    expect(watched).toBe(1)
    expect(view.getByRole("button", { name: "More" })).not.toBeNull()
  })

  test("a row folds its background workers under it and counts them", () => {
    const view = render(
      <Row
        name="Extract"
        state="working"
        word="working"
        age="2h"
        inside={[
          { name: "rank worker", state: "working", word: "working", age: "14m" },
          { name: "deadline worker", state: "needs", word: "needs you", age: "41m" },
        ]}
      />,
    )
    expect(view.getByText("2 inside")).not.toBeNull()
    expect(view.getByText("deadline worker")).not.toBeNull()
    expect(view.getAllByRole("button", { name: "Open beside" })).toHaveLength(3)
  })

  test("only the active tab closes, and closing does not select", () => {
    let selected = 0
    let closed = 0
    const view = render(
      <PaneTabs>
        <PaneTab label="Workers" kind="context" active onSelect={() => selected++} onClose={() => closed++} />
        <PaneTab label="#3075" kind="desk" state="needs" />
      </PaneTabs>,
    )
    expect(view.getAllByRole("tab")).toHaveLength(2)
    expect(view.queryByRole("button", { name: "Close #3075" })).toBeNull()
    fireEvent.click(view.getByRole("button", { name: "Close Workers" }))
    expect(closed).toBe(1)
    expect(selected).toBe(0)
    fireEvent.click(view.getByRole("tab", { name: /Workers/ }))
    expect(selected).toBe(1)
  })
})

describe("confirm", () => {
  test("the verb confirms, Cancel and the scrim do not", () => {
    let confirmed = 0
    let cancelled = 0
    const view = render(
      <Confirm title="Kill Extract?" verb="Kill" onConfirm={() => confirmed++} onCancel={() => cancelled++}>
        The clone is kept.
      </Confirm>,
    )
    fireEvent.click(view.getByRole("button", { name: "Cancel" }))
    fireEvent.click(view.getByRole("alertdialog").parentElement as HTMLElement)
    fireEvent.click(view.getByRole("alertdialog"))
    expect(cancelled).toBe(2)
    expect(confirmed).toBe(0)
    fireEvent.click(view.getByRole("button", { name: "Kill" }))
    expect(confirmed).toBe(1)
  })
})

describe("rows at the drawn pane width (slice 4 fixes)", () => {
  test("a PR line's fold chip sits after the title, outside the facts line (ledger 144)", () => {
    const view = render(
      <PrRow
        number={3075}
        title="ADR Approval Gate"
        age="28h"
        facts={[{ text: "changes requested", tone: "amber" }, { text: "conflict", tone: "muted" }]}
        chip={<button type="button">1 stacked</button>}
        verb="Watch"
      />,
    )
    const chip = view.getByRole("button", { name: "1 stacked" })
    const title = view.getByText("ADR Approval Gate")
    /* The chip shares the title's line, never the facts' truncating span. */
    expect(chip.parentElement?.parentElement).toBe(title.parentElement)
    expect(view.getByText("changes requested").closest("div")?.contains(chip)).toBe(false)
  })

  test("a row's grid keeps minimums for the hand and branch while the branch can grow (ledger 136)", () => {
    const view = render(<Row name="Extract" state="working" word="working" age="2h" hand="ranking by project now" />)
    const row = view.getByText("Extract").closest(".group")
    /* Aligned columns (Brian, notes 3): the branch has a floor but takes a
       larger share of spare room; the verbs stay fixed. */
    expect(row?.className).toContain("minmax(60px,1fr)")
    expect(row?.className).toContain("minmax(120px,1fr)")
    expect(row?.className).toContain("minmax(150px,2fr)_40px_74px]")
  })
})

describe("the icon vocabulary (ledger 177)", () => {
  test("the kit's glyphs and the wire's names are the same list, both ways", () => {
    expect([...ICON_NAMES].map(String).sort()).toEqual(Object.keys(ICONS).sort())
  })
})

const settle = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

describe("the phone's pieces (slice 5 coverage, ledger 257)", () => {
  afterEach(() => setScreenWidth(1440))

  test("a menu on the phone is a sheet and prints no key hints (h10); its choice row opens the options", () => {
    setScreenWidth(390)
    const chosen: string[] = []
    const view = render(
      <Menu
        items={[
          { label: "Rename", kbd: "R", onSelect: () => {} },
          { label: "Post review", choice: { value: "draft", options: [{ value: "draft", label: "Draft" }, { value: "publish", label: "Publish" }], onChoose: (value) => chosen.push(value) } },
        ]}
      />,
    )
    /* The sheet portals to the body (ledger 283): it must not sit inside a
       transformed ancestor. */
    expect(view.container.querySelector("[data-menu-sheet]")).toBeNull()
    expect(document.querySelector("[data-menu-sheet]")).not.toBeNull()
    expect(document.querySelector("[data-menu-sheet] kbd")).toBeNull()
    fireEvent.click(view.getByRole("menuitem", { name: /Post review/ }))
    fireEvent.click(view.getByRole("menuitemradio", { name: "Publish" }))
    expect(chosen).toEqual(["publish"])
  })

  test("a disabled palette row stays printed, dimmed, and a press does nothing (ledger 249)", () => {
    let ran = 0
    const view = render(
      <Palette query="" sections={[{ label: "Actions", rows: [{ icon: "refresh", label: "Reload contexts", sub: "Every context is current", kbd: "⌘⇧R", disabled: true, onSelect: () => (ran += 1) }] }]} />,
    )
    const row = view.getByRole("option", { name: /Reload contexts/ })
    expect(row.getAttribute("aria-disabled")).toBe("true")
    expect(row.textContent).toContain("Every context is current")
    fireEvent.click(row)
    expect(ran).toBe(0)
  })

  test("the phone's strip: seven tools and a ⋯ sheet with the rest; a long press on rect offers diamond / ellipse, on arrow the line", async () => {
    const picked: string[] = []
    const view = render(<ToolStrip companion="phone" active="select" onPick={(tool) => picked.push(tool)} />)
    const strip = view.getByRole("toolbar", { name: "Tools" })
    for (const tool of PHONE_STRIP_TOOLS) expect(within(strip).getByRole("button", { name: TOOL_TITLE[tool] })).toBeDefined()
    expect(within(strip).queryByRole("button", { name: TOOL_TITLE.diamond })).toBeNull()
    fireEvent.click(within(strip).getByRole("button", { name: "More tools" }))
    for (const tool of PHONE_STRIP_MORE) expect(view.getByRole("menuitem", { name: new RegExp(TOOL_TITLE[tool]) })).toBeDefined()
    fireEvent.click(view.getByRole("menuitem", { name: new RegExp(TOOL_TITLE.eraser) }))
    expect(picked).toEqual(["eraser"])

    fireEvent.pointerDown(within(strip).getByRole("button", { name: TOOL_TITLE.rect }))
    await settle(LONG_PRESS_MS + 40)
    const shapes = view.getByRole("group", { name: `${TOOL_TITLE.rect} shapes` })
    expect(within(shapes).getAllByRole("button").map((button) => button.getAttribute("aria-label"))).toEqual([TOOL_TITLE.diamond, TOOL_TITLE.ellipse])
    fireEvent.click(within(shapes).getByRole("button", { name: TOOL_TITLE.ellipse }))
    expect(picked).toEqual(["eraser", "ellipse"])

    /* One shape behind arrow: the hold picks it outright, no group. */
    fireEvent.pointerDown(within(strip).getByRole("button", { name: TOOL_TITLE.arrow }))
    await settle(LONG_PRESS_MS + 40)
    expect(picked).toEqual(["eraser", "ellipse", "line"])
    expect(view.queryByRole("group", { name: `${TOOL_TITLE.arrow} shapes` })).toBeNull()
  })

  test("a sidebar row's long press (450ms) is the row's menu, and its click tail never opens; a short press opens", async () => {
    const ran: string[] = []
    const view = render(<SidebarRow name="Extract Sprint" state="settled" phone onOpen={() => ran.push("open")} onLongPress={() => ran.push("long")} />)
    const row = view.getByRole("button", { name: /^Extract Sprint/ })
    fireEvent.pointerDown(row)
    await settle(LONG_PRESS_MS + 40)
    fireEvent.pointerUp(row)
    fireEvent.click(row)
    expect(ran).toEqual(["long"])
    fireEvent.pointerDown(row)
    fireEvent.pointerUp(row)
    fireEvent.click(row)
    expect(ran).toEqual(["long", "open"])
  })

  test("the subagent card is its own container: the chips fold under 400px, the name keeps its width (ledger 251)", () => {
    const view = render(<SubagentCard name="deadline worker" state="working" word="working" age="4m" chips={["Kimi K3"]} />)
    const card = view.container.querySelector("[data-subagent]") as HTMLElement
    expect(card.className.split(" ")).toContain("@container")
    expect(view.getByText("Kimi K3").closest("span[class*='@max-[400px]:hidden']")).not.toBeNull()
    expect(card.querySelector("svg.lucide-bot")).not.toBeNull()
  })
})

describe("floating menus and rows with a menu open (ledger 270)", () => {
  test("a menu past the window's right or bottom edge slides back into view with 8px of air", () => {
    const restoreDimensions = overrideWindowDimensions(600, 400)
    const original = HTMLElement.prototype.getBoundingClientRect
    HTMLElement.prototype.getBoundingClientRect = function () {
      return this.getAttribute("role") === "menu" ? ({ left: 500, top: 350, right: 700, bottom: 550, width: 200, height: 200 } as DOMRect) : original.call(this)
    }
    try {
      const view = render(<Menu items={[{ label: "Rename", onSelect: () => {} }, { label: "Kill", onSelect: () => {} }]} />)
      const menu = view.getByRole("menu")
      expect(menu.getAttribute("data-menu-shift")).toBe("-108,-158")
      expect(menu.style.transform).toBe("translate(-108px, -158px)")
    } finally {
      HTMLElement.prototype.getBoundingClientRect = original
      restoreDimensions()
    }
  })

  test("a menu that fits stays where it was hung", () => {
    const view = render(<Menu items={[{ label: "Rename", onSelect: () => {} }]} />)
    expect(view.getByRole("menu").getAttribute("data-menu-shift")).toBeNull()
  })

  test("a row whose menu is open keeps the hover state — the wash and the verbs — and its ⋯ reads pressed", () => {
    const view = render(<Row name="Extract Sprint" state="settled" word="settled" age="2h" chips={["monorepo", "brian/the-longest-branch-name-there-is"]} menuOpen onMore={() => {}} onRename={() => {}} />)
    const row = view.getByText("Extract Sprint").closest("[class*='grid']") as HTMLElement
    expect(row.className).toContain("bg-hover")
    expect(view.getByRole("button", { name: "Rename" })).toBeDefined()
    const more = view.getByRole("button", { name: "More" })
    expect(more.getAttribute("aria-pressed") ?? more.className).toMatch(/true|bg-selected/)
    /* The repo chip keeps its word (up to 12ch); the branch absorbs the truncation. */
    const [repo, branch] = [...row.querySelectorAll("[title='monorepo'], [title='brian/the-longest-branch-name-there-is']")] as HTMLElement[]
    expect(repo!.className).toContain("shrink-0")
    expect(repo!.className).toContain("max-w-[12ch]")
    expect(branch!.className).toContain("min-w-0")
    expect(row.className).toContain("minmax(150px,2fr)")
  })
})

describe("the boards island's ⋯ (ledger 272)", () => {
  test("the ⋯ sits in the island's own hover box — padding, never a gap — and stays pressed while its menu stands", () => {
    const view = render(<BoardTabs boards={[{ id: "b1", name: "diagram-proof", active: true }]} onMore={() => {}} />)
    const more = view.container.querySelector("[data-boards-more]") as HTMLElement
    expect(more.parentElement?.getAttribute("data-boards-island")).toBe("")
    expect(more.className).toContain("pl-1")
    expect(more.className).not.toMatch(/\bml-/)
    expect(more.className).toContain("group-hover/boards:inline-flex")
    view.rerender(<BoardTabs boards={[{ id: "b1", name: "diagram-proof", active: true }]} onMore={() => {}} menuOpen />)
    const held = view.container.querySelector("[data-boards-more]") as HTMLElement
    expect(held.className).not.toContain("hidden")
    expect(view.getByRole("button", { name: "Board menu · diagram-proof" }).getAttribute("aria-pressed")).toBe("true")
  })
})
