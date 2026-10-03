import { useRef, useState, type ReactElement } from "react"
import { Segmented } from "./primitives"
import { LOADER_SIZES, WAIT_DELAY_MS } from "./loader"
import { renderOnClock } from "../test-support/render-on-clock"
/**
 * The kit, tested the way a screen meets it: render a piece, press it,
 * read what it says. Behaviour and the state language — never a snapshot.
 */

import "../../renderer/test-support/test-dom"
import { overrideWindowDimensions, setScreenWidth } from "../../renderer/test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor, within } from "../../renderer/test-support/render"

import {
  BoardTabs,
  Chip,
  TOOL_TITLE,
  PHONE_STRIP_MORE,
  PHONE_STRIP_TOOLS,
  ToolStrip,
  SubagentCard,
  SubagentDeck,
  SidebarRow,
  Composer,
  Confirm,
  IconButton,
  LinkedCard,
  Menu,
  OptionCard,
  Palette,
  PaneTab,
  PaneTabs,
  SessionHeader,
  Plate,
  PrRow,
  Press,
  Refusal,
  Row,
  LandingBar,
  LandingLegend,
  StateDot,
  StateWord,
  Trace,
  UserTurn,
  type DotState,
  ICON_NAMES,
  ICONS,
} from "./index"
import { LONG_PRESS_MS } from "./rows"
import { useDismiss } from "./use-dismiss"

afterEach(cleanup)

test("an empty refusal announces nothing; a real refusal announces its reason", () => {
  const view = render(<Refusal text="" />)
  expect(view.queryByRole("alert")).toBeNull()
  view.rerender(<Refusal text="Calendar could not sync." />)
  expect(view.getByRole("alert").textContent).toBe("Calendar could not sync.")
})

test("session subtitles print separately from names, status and metadata across kit surfaces", () => {
  const view = render(<>
    <Row name="Literal name" subtitle="Row description" state="working" word="working" age="1m" hand="Agent status" />
    <SidebarRow name="Sidebar name" subtitle="Sidebar description" state="working" />
    <SubagentCard name="Child name" subtitle="Child description" state="working" word="working" age="1m" last="Child response" chips={["model"]} />
    <PaneTabs><PaneTab label="Tab name" subtitle="Tab description" kind="session" active /></PaneTabs>
    <SessionHeader name="Header name" subtitle="Header description" meta="Machine metadata" state="working" word="working" />
  </>)
  for (const text of ["Row description", "Sidebar description", "Child description", "Tab description", "Header description", "Agent status", "Child response", "Machine metadata"]) {
    expect(view.getByText(text).textContent).toBe(text)
  }
  expect(view.getByText("Tab description").closest('[role="tab"]')?.getAttribute("title")).toContain("Tab description")
  view.rerender(<Row name="Plain" state="working" word="working" age="" />)
  expect(view.container.querySelector("[data-session-subtitle]")).toBeNull()
})

const dot = (state: DotState) =>
  document.querySelector(`[data-state="${state}"]`) as HTMLElement

describe("the state dot", () => {
  test("a working, settled, needs, broken, lost or unread row wears a dot, a queued row the one hollow; a returned, resting, gone or idle row draws none and its word carries it", () => {
    const states: readonly DotState[] = [
      "working", "settled", "queued", "needs", "returned", "resting", "gone", "broken", "lost", "unread", "idle",
    ]
    render(
      <>
        {states.map((state) => (
          <StateDot key={state} state={state} />
        ))}
      </>,
    )
    for (const state of states) expect(dot(state)).not.toBeNull()
    const silent = states.filter((state) => dot(state).hasAttribute("data-silent"))
    expect(silent).toEqual(["returned", "resting", "gone", "idle"])
    for (const state of silent) expect(dot(state).className).toContain("border-transparent bg-transparent")
    expect(dot("queued").className).toContain("border-green bg-transparent")
    for (const state of states.filter((state) => !silent.includes(state) && state !== "queued")) expect(dot(state).className).not.toContain("transparent")
  })

  test("returned prints a check before the word; settled prints only the word", () => {
    const view = render(<StateWord state="returned">returned</StateWord>)
    expect(view.container.querySelector("svg")).not.toBeNull()
    expect(view.container.textContent).toBe("returned")
    view.rerender(<StateWord state="settled">settled</StateWord>)
    expect(view.container.querySelector("svg")).toBeNull()
  })
})

test("a resting sidebar child lets its connector meet the name; working keeps its dot", () => {
  const view = render(<SidebarRow name="Resting child" state="resting" child />)
  const quiet = view.getByRole("button", { name: /Resting child/ })
  expect(quiet.querySelector("[data-state]")).toBeNull()
  expect(quiet.querySelector("[aria-hidden='true']")?.nextElementSibling?.textContent).toContain("Resting child")

  view.rerender(<SidebarRow name="Working child" state="working" child />)
  expect(view.getByRole("button", { name: /Working child/ }).querySelector("[data-state='working']")).not.toBeNull()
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

  test("a busy press keeps its word, says aria-busy, and reserves the S leaf's footprint in the icon's slot from the first frame (TDA-28, Loaders rows 09/12)", () => {
    const { view, advance, rerender } = renderOnClock(<Press busy>Watch…</Press>)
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
    advance(WAIT_DELAY_MS)
    const leaf = button.querySelector("[data-loader]") as HTMLElement
    expect(leaf.getAttribute("data-loader")).toBe("sm")
    expect(leaf.className).toContain("-mx-[3px]")
    expect(LOADER_SIZES.sm.box).toBeLessThan(28)
    rerender(<Press>Watch</Press>)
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

  test("a segmented choice's arrows move the choice and the focus together, so Space confirms the new option; Tab leaves from it", async () => {
    function Appearance() {
      const [value, setValue] = useState<"light" | "dark" | "system">("light")
      return <Segmented label="Appearance" value={value} options={[{ value: "light", label: "Light" }, { value: "dark", label: "Dark" }, { value: "system", label: "System" }]} onChange={setValue} />
    }
    const view = render(<Appearance />)
    const light = view.getByRole("radio", { name: "Light" })
    light.focus()
    expect(document.activeElement).toBe(light)
    fireEvent.keyDown(light, { key: "ArrowRight" })
    await act(async () => {})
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
    await act(async () => {})
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "ArrowLeft" })
    await act(async () => {})
    const system = view.getByRole("radio", { name: "System" })
    expect(system.getAttribute("aria-checked")).toBe("true")
    expect(document.activeElement).toBe(system)
    /* Tab is not the group's key: it leaves from wherever focus stands. */
    fireEvent.keyDown(system, { key: "Tab" })
    expect(system.getAttribute("aria-checked")).toBe("true")
  })

  test("every radio-group arrow moves a segmented choice: Right and Down advance, Left and Up retreat, each wrapping at the ends, choice and focus together, the key's default prevented", async () => {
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
        await act(async () => {})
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
  test("a segmented option can be shut with a reason: it says it is disabled and why, a press asks nothing, and the arrows step over it", async () => {
    type Look = "light" | "dark" | "system"
    const chosen: Look[] = []
    function Appearance() {
      const [value, setValue] = useState<Look>("light")
      return (
        <Segmented
          label="Appearance"
          value={value}
          options={[{ value: "light", label: "Light" }, { value: "dark", label: "Dark", disabled: { reason: "The theme is locked." } }, { value: "system", label: "System" }]}
          onChange={(next) => { chosen.push(next); setValue(next) }}
        />
      )
    }
    const view = render(<Appearance />)
    const dark = view.getByRole("radio", { name: "Dark" })
    expect(dark.getAttribute("aria-disabled")).toBe("true")
    expect(dark.getAttribute("title")).toBe("The theme is locked.")
    expect(dark.className).toContain("data-disabled:opacity-40")
    expect(view.getByRole("radio", { name: "Light" }).getAttribute("aria-disabled")).not.toBe("true")
    expect(view.getByRole("radio", { name: "Light" }).getAttribute("title")).toBeNull()
    fireEvent.click(dark)
    expect(chosen).toEqual([])
    const light = view.getByRole("radio", { name: "Light" })
    light.focus()
    fireEvent.keyDown(light, { key: "ArrowRight" })
    await act(async () => {})
    const system = view.getByRole("radio", { name: "System" })
    expect(system.getAttribute("aria-checked")).toBe("true")
    expect(document.activeElement).toBe(system)
    expect(chosen).toEqual(["system"])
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

  /* R9: a rule between two groups is a line, never a row — no role the
     keys reach, nothing for Tab, and the focus walk lands past it. */
  test("a separator draws as a rule the keyboard never lands on; the phone's sheet draws it too", async () => {
    const view = render(
      <Menu label="Extract Sprint" items={[{ label: "Rename" }, { separator: true }, { label: "Archive" }, { label: "Kill…", danger: true }]} />,
    )
    const rules = view.getAllByRole("separator")
    expect(rules).toHaveLength(1)
    expect(rules[0]!.className.split(" ")).toEqual(expect.arrayContaining(["h-px", "bg-line", "my-1"]))
    expect(rules[0]!.hasAttribute("tabindex")).toBe(false)
    expect(view.getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Rename", "Archive", "Kill…"])
    const rename = view.getByRole("menuitem", { name: "Rename" })
    const kill = view.getByRole("menuitem", { name: "Kill…" })
    await waitFor(() => expect(document.activeElement).toBe(rename))
    /* ⇧Tab off the first row wraps to the last: the rule is no stop. */
    expect(fireEvent.keyDown(rename, { key: "Tab", shiftKey: true })).toBe(false)
    expect(document.activeElement).toBe(kill)
    view.unmount()
    setScreenWidth(390)
    try {
      const sheet = render(<Menu label="Extract Sprint" items={[{ label: "Rename" }, { separator: true }, { label: "Archive" }]} />)
      expect(sheet.getAllByRole("separator")).toHaveLength(1)
      expect(sheet.getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Rename", "Archive"])
    } finally {
      setScreenWidth(1440)
    }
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

  /* Brian (2026-09-23): the phone's line is [mark] [model] [effort],
     whatever the model is called. A long name ends in an ellipsis inside
     its own press; the mark, effort and facts keep their places. */
  test("on the phone a long model name truncates in its press and the mark, effort and facts keep their places", () => {
    const view = render(
      <Composer phone model="Qwen3-Coder-480B-A35B-Instruct-FP8" level="high" facts={["context 41.2k / 1m (4%)"]} state="settled" word="settled"
        provider={<div data-provider-control="" className="shrink-0">mark</div>} />,
    )
    const line = view.container.querySelector("[data-print-line]")!
    const model = view.getByRole("button", { name: "Qwen3-Coder-480B-A35B-Instruct-FP8" })
    /* The press keeps its box up to a third of the line; the name inside
       it is what truncates. */
    expect(model.className).toMatch(/\bshrink-0\b/)
    expect(model.className).toMatch(/\bmax-w-\[33%\]/)
    const word = model.querySelector(".truncate")!
    expect(word.textContent).toBe("Qwen3-Coder-480B-A35B-Instruct-FP8")
    /* With nothing to pick (no onLevel) the effort is a fact in the
       press's place, and keeps it just the same. */
    const effort = view.getByText("high")
    expect(effort.closest("button")).toBeNull()
    expect(effort.className).toMatch(/\bshrink-0\b/)
    /* The facts are what give way (they wrap), never the three boxes. */
    expect(view.getByText("context 41.2k / 1m (4%)").parentElement!.className).not.toMatch(/\bshrink-0\b/)
    /* In order, on the one line: mark, model, effort, facts. */
    const order = [...line.querySelectorAll("[data-provider-control], button, [data-level-fact]")].map((node) => node.getAttribute("aria-label") ?? node.textContent)
    expect(order).toEqual(["mark", "Qwen3-Coder-480B-A35B-Instruct-FP8", "high"])
    expect(view.queryByRole("button", { name: "Print line" })).toBeNull()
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

  /* Measured in Chromium on the conversation-pages fixture (2026-09-10): with
     a long single-line summary and none of these bounds, the turn's bubble
     stood 759px left of the 800px transcript column (1201px at phone width).
     JSDOM cannot measure that, so the classes themselves are the guard. */
  test("a turn and a trace cannot grow their column: every flex link can shrink", () => {
    const view = render(
      <UserTurn>
        <Trace kind="board" label="board" arg={"board planning @1 · 3 changes".repeat(8)} />
      </UserTurn>,
    )
    const bubble = view.container.querySelector("div.rounded-pane")!
    expect(bubble.className).toContain("max-w-full")
    expect(bubble.className).toContain("[overflow-wrap:anywhere]")
    for (const element of [bubble.parentElement!, bubble.parentElement!.parentElement!]) {
      expect(element.className).toContain("min-w-0")
    }
    const row = view.container.querySelector('[data-trace="board"] > div')!
    expect(row.className).toContain("min-w-0")
    expect(row.querySelector("span.truncate")!.className).toContain("min-w-0")
    /* Only the arg gives ground. A squeezed row broke the verb itself —
       'board' rendered as 'oa' over 'rd' (Brian, 2026-09-10). */
    expect(row.querySelector("span.font-medium")!.className).toContain("shrink-0")
    expect(row.querySelector("span.font-medium")!.className).toContain("whitespace-nowrap")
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

  test("a plate's sub-counts read inline after the count, folded or open (PR design ruling 4)", () => {
    const view = render(<Plate label="Later" count={7} open={false} facts={[{ word: "waiting", count: 1 }, { word: "with their author", count: 3 }, { word: "drafts", count: 3 }]} />)
    const plate = view.getByRole("button", { name: /Later/ })
    expect(plate.textContent).toBe("Later7waiting 1 · with their author 3 · drafts 3")
    expect(plate.querySelector("[data-plate-facts]")).not.toBeNull()
    expect(render(<Plate label="Yours" count={2} facts={[]} />).container.querySelector("[data-plate-facts]")).toBeNull()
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

  /* WK-03: a row's words are not for selecting, its name and its chips
     carry their whole values as tooltips, right-click is the view's, and a
     selected row says so. */
  test("a row is unselectable text with the name and the branch as tooltips, hands right-click to the view, and wears its selection", () => {
    const menus: Array<[number, number]> = []
    const view = render(
      <Row
        name="Fix the wheel focus ring"
        state="working"
        word="working"
        age="2h"
        chips={["tend", { text: "brian/the-4932-review-bot", title: "feature/brian/the-4932-review-bot" }]}
        selected
        onOpen={() => {}}
        onContextMenu={(event) => {
          event.preventDefault()
          menus.push([event.clientX, event.clientY])
        }}
      />,
    )
    const row = view.getByRole("button", { name: /Fix the wheel focus ring/ })
    expect(row.className.split(" ")).toContain("select-none")
    expect(row.hasAttribute("data-selected")).toBe(true)
    expect(view.getByText("Fix the wheel focus ring").getAttribute("title")).toBe("Fix the wheel focus ring")
    expect(view.getByText("tend").getAttribute("title")).toBe("tend")
    expect(view.getByText("brian/the-4932-review-bot").getAttribute("title")).toBe("feature/brian/the-4932-review-bot")
    expect(fireEvent.contextMenu(row, { clientX: 40, clientY: 12 })).toBe(false)
    expect(menus).toEqual([[40, 12]])
    /* The rename field keeps its text selectable inside the unselectable row. */
    view.rerender(<Row name="Fix the wheel focus ring" state="working" word="working" age="2h" editing={{ value: "Fix", onInput: () => {}, onCommit: () => {}, onCancel: () => {} }} />)
    expect(view.getByRole("textbox", { name: "Rename" }).className.split(" ")).toContain("select-text")
  })

  test("a row folds its background workers under it and counts them", () => {
    const view = render(
      <Row
        name="Extract"
        state="working"
        word="working"
        age="2h"
        inside={[
          { id: "s-rank", name: "rank worker", state: "working", word: "working", age: "14m" },
          { id: "s-deadline", name: "deadline worker", state: "needs", word: "needs you", age: "41m" },
        ]}
      />,
    )
    expect(view.getByText("2 inside")).not.toBeNull()
    expect(view.getByText("deadline worker")).not.toBeNull()
    expect(view.getAllByRole("button", { name: "Open beside" })).toHaveLength(3)
  })

  test("two workers inside one row may share a name: both stand, told apart by their ids", () => {
    const logged: unknown[][] = []
    const original = console.error
    console.error = (...args: unknown[]) => { logged.push(args) }
    try {
      const twin = (id: string, age: string) => ({ id, name: "Create Realtime Identity Boundary Ticket", state: "working" as const, word: "working", age })
      const view = render(<Row name="Plan" state="working" word="working" age="2h" open inside={[twin("s-1", "3m"), twin("s-2", "8m")]} />)
      view.rerender(<Row name="Plan" state="working" word="working" age="2h" open inside={[twin("s-2", "9m"), twin("s-1", "4m")]} />)
      expect(view.getAllByText("Create Realtime Identity Boundary Ticket")).toHaveLength(2)
      expect(view.getByText("9m")).not.toBeNull()
      expect(view.getByText("4m")).not.toBeNull()
    } finally {
      console.error = original
    }
    expect(logged.map((args) => args.map(String).join(" ")).filter((line) => line.includes("same key"))).toEqual([])
  })

  /* Brian's ruling 2026-09-11: "being able to close a tab that's not
     opened" — the × is on every closable tab, not the active one alone. */
  test("any tab closes on its ×; closing does not select", () => {
    let selected = 0
    let closed = 0
    let closedOther = 0
    const view = render(
      <PaneTabs>
        <PaneTab label="Workers" kind="station" active onSelect={() => selected++} onClose={() => closed++} />
        <PaneTab label="#3075" kind="desk" state="needs" onSelect={() => selected++} onClose={() => closedOther++} />
        <PaneTab label="Pinned" kind="home" closable={false} />
      </PaneTabs>,
    )
    expect(view.getAllByRole("tab")).toHaveLength(3)
    fireEvent.click(view.getByRole("button", { name: "Close Workers" }))
    expect(closed).toBe(1)
    /* The inactive tab's × is there (hover-revealed) and closes it without
       bringing it to the front. */
    const other = view.getByRole("button", { name: "Close #3075" })
    expect(other.className).toContain("group-hover:opacity-100")
    fireEvent.click(other)
    expect(closedOther).toBe(1)
    expect(selected).toBe(0)
    /* A tab that cannot close wears no ×. */
    expect(view.queryByRole("button", { name: "Close Pinned" })).toBeNull()
    fireEvent.click(view.getByRole("tab", { name: /Workers/ }))
    expect(selected).toBe(1)
  })

  test("a middle-click closes any tab; the label is the tab's tooltip", () => {
    let closed = 0
    let selected = 0
    const view = render(
      <PaneTabs>
        <PaneTab label="Workers" kind="station" active />
        <PaneTab label="Extract Sprint — the long one" kind="desk" onSelect={() => selected++} onClose={() => closed++} />
      </PaneTabs>,
    )
    const tab = view.getByRole("tab", { name: /Extract Sprint/ })
    expect(tab.getAttribute("title")).toBe("Extract Sprint — the long one")
    fireEvent(tab, new window.MouseEvent("auxclick", { button: 1, bubbles: true }))
    expect(closed).toBe(1)
    expect(selected).toBe(0)
    /* The right button is the context menu's, not a close. */
    fireEvent(tab, new window.MouseEvent("auxclick", { button: 2, bubbles: true }))
    expect(closed).toBe(1)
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

describe("a linked card (TDA-14, ledger 185)", () => {
  test("a live card with an opener is a link: Enter opens it and it carries the ↗", () => {
    let opened = 0
    const view = render(<LinkedCard title="rank by project" name="rank worker" state="working" word="working" age="14m" onOpen={() => opened++} />)
    const card = view.getByRole("link", { name: "Open rank worker" })
    expect(card.querySelector("svg.lucide-external-link")).not.toBeNull()
    fireEvent.keyDown(card, { key: "Enter" })
    fireEvent.click(card)
    expect(opened).toBe(2)
  })

  test("a gone card still says what it was — its title, its name and `gone` — and is no door: no ↗, no click, the whole identity in its tooltip", () => {
    let opened = 0
    const view = render(<LinkedCard title="first reviewer" name="review worker" state="gone" word="" age="3d" onOpen={() => opened++} />)
    const card = view.getByTitle("review worker · gone")
    expect(card.hasAttribute("data-gone")).toBe(true)
    expect(card.getAttribute("role")).toBeNull()
    expect(card.textContent).toContain("first reviewer")
    expect(card.textContent).toContain("review worker")
    expect(card.textContent).toContain("gone · 3d")
    expect(card.querySelector("svg.lucide-external-link")).toBeNull()
    fireEvent.click(card)
    expect(opened).toBe(0)
    /* Without a name of its own the title is the identity. */
    view.rerender(<LinkedCard title="first reviewer" state="gone" word="gone" age="3d" />)
    expect(view.getByTitle("first reviewer · gone")).toBeDefined()
  })

  test("its hand line prints in the UI voice, never the retired hand face (ledger g-q21)", () => {
    const view = render(<LinkedCard title="rank by project" state="working" word="working" age="14m" hand="one conflict left in registry.sql" />)
    const hand = view.getByText("one conflict left in registry.sql")
    expect(hand.className).not.toContain("font-hand")
    expect(hand.className).toContain("text-ui")
    expect(hand.className).toContain("truncate")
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
      />,
    )
    const chip = view.getByRole("button", { name: "1 stacked" })
    const title = view.getByText("ADR Approval Gate")
    /* The chip shares the title's line, never the facts' truncating span. */
    expect(chip.parentElement?.parentElement).toBe(title.parentElement)
    expect(view.getByText("changes requested").closest("div")?.contains(chip)).toBe(false)
  })

  /* PR design rulings 6, 9, 10, 11, 12: two lines; a fixed age cell; the
     visible press reserves its width on line two and the hover verbs
     overlay to its left; the landing bar before the age; the age's tone. */
  test("a PR line's age is a fixed 44px cell at line one's end, the press is reserved on line two with the hover verbs overlaying to its left, and the bar rides before the age", () => {
    let pressed = 0
    let watched = 0
    const view = render(
      <PrRow
        number={3075}
        title="feat(db): establish workspace document registry foundation"
        age="1d"
        ageTone="warm"
        state="needs"
        facts={[{ text: "rebase onto main — conflict", tone: "amber" }]}
        byline={<span>@brianjmeier</span>}
        trailing={<LandingBar steps={["bad", "bad", "bad", "none"]} />}
        lead={<Press kind="ghost" size="sm" onClick={() => pressed++}>Fix</Press>}
        verbs={<><button type="button">GitHub</button><Press kind="quiet" size="sm" onClick={() => watched++}>Watch</Press></>}
        onOpen={() => {}}
      />,
    )
    const title = view.getByText("feat(db): establish workspace document registry foundation")
    const lineOne = title.parentElement as HTMLElement
    const lineTwo = lineOne.nextElementSibling as HTMLElement
    /* Line one ends in the bar then the age, the age a fixed 44px cell in
       its tone; the state dot stands before the id. */
    const age = lineOne.lastElementChild!.lastElementChild as HTMLElement
    expect(age.textContent).toBe("1d")
    expect(age.className).toContain("w-11")
    expect(age.className).toContain("text-amber")
    expect(age.previousElementSibling).toBe(view.getByRole("img", { name: /^CI needs work/ }))
    expect(lineOne.parentElement!.parentElement!.firstElementChild!.querySelector("[data-state='needs'], [data-life='needs'], svg, span")).not.toBeNull()
    /* Line two: byline · facts · the press track; the lead in flow, the
       hover verbs — the row's own — in the overlay to its left; the age is
       not on this line. */
    expect(within(lineTwo).getByText("@brianjmeier")).toBeDefined()
    expect(within(lineTwo).getByText("rebase onto main — conflict")).toBeDefined()
    expect(within(lineTwo).queryByText("1d")).toBeNull()
    const fix = within(lineTwo).getByRole("button", { name: "Fix" })
    const track = fix.closest("[data-press]") as HTMLElement
    expect(track).not.toBeNull()
    expect(fix.closest(".opacity-0")).toBeNull()
    const cluster = within(lineTwo).getByRole("button", { name: "Watch" }).parentElement as HTMLElement
    expect(cluster.parentElement).toBe(track)
    expect(cluster.className).toContain("absolute")
    expect(cluster.className).toContain("right-full")
    expect(cluster.className).toContain("opacity-0")
    expect(within(cluster).getByRole("button", { name: "GitHub" })).toBeDefined()
    expect(cluster.nextElementSibling?.hasAttribute("data-lead")).toBe(true)
    /* Line two keeps its 24px whether or not a press stands on it. */
    expect(lineTwo.className).toContain("min-h-6")
    /* The presses never open the row. */
    fireEvent.click(fix)
    fireEvent.click(within(cluster).getByRole("button", { name: "Watch" }))
    expect([pressed, watched]).toEqual([1, 1])
    /* No dot, no lead, no hover press when none is given: the track is
       still there (its overlay holds the verbs) but reserves nothing. */
    view.rerender(<PrRow number={3303} title="least-privilege" age="21h" facts={[]} verbs={<button type="button">GitHub</button>} />)
    const quiet = view.getByText("least-privilege").parentElement!.nextElementSibling as HTMLElement
    expect(within(quiet).queryByRole("button", { name: "Watch" })).toBeNull()
    expect(quiet.querySelector("[data-lead]")).toBeNull()
    expect(quiet.querySelector("[data-press]")).not.toBeNull()
    expect(view.getByText("21h").className).toContain("text-faint")
  })

  test("the landing bar is four segments in the gates' tones, hollow when unjudged, titled so it reads without colour, in three sizes; the table size has a legend whose cells match its segments", () => {
    const view = render(<LandingBar steps={["ok", "warn", "bad"]} />)
    const bar = view.getByRole("img", { name: "CI passed · Review waiting · Rebase needs work · Merge not yet" })
    const segments = [...bar.children] as HTMLElement[]
    expect(segments.map((segment) => segment.getAttribute("data-step"))).toEqual(["CI", "Review", "Rebase", "Merge"])
    expect(segments.map((segment) => segment.getAttribute("data-tone"))).toEqual(["ok", "warn", "bad", "none"])
    expect(segments[0]!.className).toContain("bg-green")
    expect(segments[1]!.className).toContain("bg-amber")
    expect(segments[2]!.className).toContain("bg-red")
    expect(segments[3]!.className).toContain("border-line-strong")
    expect(segments[3]!.className).toContain("bg-transparent")
    /* sm is 14×4 a segment with a 3px gap (R14); lg 22×4. */
    expect(segments[0]!.className).toContain("w-[14px]")
    expect(segments[0]!.className).toContain("h-1")
    expect(bar.className).toContain("gap-[3px]")
    /* Each dash names the gate under the pointer (R14); the bar keeps its whole label. */
    expect(segments.map((segment) => segment.getAttribute("title"))).toEqual(["CI · passed", "Review · waiting", "Rebase · needs work", "Merge · not yet"])
    view.rerender(<LandingBar steps={["ok", "ok", "ok", "ok"]} size="lg" title="all four green" />)
    const big = view.getByRole("img", { name: "all four green" })
    expect((big.firstElementChild as HTMLElement).className).toContain("w-[22px]")
    expect((big.firstElementChild as HTMLElement).className).toContain("h-1")
    expect(big.getAttribute("title")).toBe("all four green")
    expect((big.firstElementChild as HTMLElement).getAttribute("title")).toBe("CI · passed")
    /* table: 40px a segment, under a legend of 40px cells naming the gates in the same order. */
    view.rerender(<LandingBar steps={["bad", "ok", "bad", "ok"]} size="table" />)
    const table = view.getByRole("img", { name: "CI needs work · Review passed · Rebase needs work · Merge passed" })
    for (const segment of table.children) expect(segment.className).toContain("w-10")
    const legend = render(<LandingLegend />).container.querySelector("[data-landing-legend]") as HTMLElement
    const cells = [...legend.children] as HTMLElement[]
    expect(cells.map((cell) => cell.textContent)).toEqual(["CI", "Review", "Rebase", "Merge"])
    for (const cell of cells) expect(cell.className).toEqual(expect.stringContaining("w-10 text-center font-mono"))
  })

  /* Visual review 2.1 / 2.2 / 2.3 (F1): the row is two lines, not seven
     tracks. Line one is dot · a flex run (name · word · fold · chips · the
     hover verbs at its right end) · the age in a FIXED track; line two is
     the hand, full width under the name. */
  test("a row is three tracks — dot · line · a fixed age — and the hand is its own second line (review 2.1–2.3)", () => {
    const view = render(<Row name="Extract Sprint Grooming Action Items" state="working" word="working" age="2h" chips={["monorepo", "main"]} hand="ranking by project now" />)
    const row = view.getByText("Extract Sprint Grooming Action Items").closest(".group") as HTMLElement
    expect(row.className).toContain("grid-cols-[14px_minmax(0,1fr)_40px]")
    expect(row.className).not.toContain("minmax(74px,auto)")
    /* Four grid items: the dot, the line, the age, the hand — the hand a
       grid row of its own that spans from the name to the right edge, in
       the hand face, truncating only past the whole width. */
    const cells = [...row.children] as HTMLElement[]
    expect(cells).toHaveLength(4)
    const [, line, age, hand] = cells
    expect(within(line!).getByText("Extract Sprint Grooming Action Items")).toBeDefined()
    expect(within(line!).getByText("working")).toBeDefined()
    expect(within(line!).getByText("monorepo")).toBeDefined()
    expect(age!.textContent).toBe("2h")
    expect(age!.className).toContain("tabular-nums")
    expect(hand!.textContent).toBe("ranking by project now")
    expect(hand!.hasAttribute("data-hand")).toBe(true)
    expect(hand!.className).not.toContain("font-hand")
    expect(hand!.className).toContain("text-ui")
    expect(hand!.className).toContain("col-[2/-1]")
    expect(hand!.className).toContain("truncate")
    /* Two lines: the grid grows a row; the row is no longer 38px. */
    expect(row.className).toContain("grid-rows-[22px_auto]")
    expect(row.className).not.toContain("h-[38px]")
    /* The name yields first: it shrinks, the word and the chips do not. */
    expect(view.getByText("Extract Sprint Grooming Action Items").parentElement?.className).toContain("shrink")
    expect(within(line!).getByText("working").className).toContain("shrink-0")
    expect(view.getByText("monorepo").parentElement?.className).toContain("shrink-0")
  })

  test("a resting child joins its connector to the name without an empty dot track", () => {
    const view = render(<Row name="Resting child" state="resting" word="resting" age="2h" child hand="Saved work" />)
    const child = view.getByText("Resting child").closest("[data-depth='1']") as HTMLElement
    expect(child.querySelector("[data-state]")).toBeNull()
    expect(child.className).toContain("grid-cols-[minmax(0,1fr)_40px]")
    expect(child.querySelector("[aria-hidden='true']")?.className).toContain("w-[10px]")
    expect(child.querySelector("[data-hand]")?.className).toContain("col-[1/-1]")

    view.rerender(<Row name="Working child" state="working" word="working" age="2h" child />)
    const working = view.getByText("Working child").closest("[data-depth='1']") as HTMLElement
    expect(working.querySelector("[data-state='working']")).not.toBeNull()
    expect(working.className).toContain("grid-cols-[14px_minmax(0,1fr)_40px]")
  })

  test("a row without a hand stays one compact 38px line, and the age column is there whether or not the row carries verbs", () => {
    const quiet = render(<Row name="Investigate" state="resting" word="resting" age="3d" />)
    const quietRow = quiet.getByText("Investigate").closest(".group") as HTMLElement
    expect(quietRow.className).toContain("h-[38px]")
    expect(quietRow.querySelector("[data-hand]")).toBeNull()
    expect(quietRow.children).toHaveLength(3)
    const quietAge = quietRow.children[2] as HTMLElement
    expect(quietAge.textContent).toBe("3d")
    expect(quietAge.className).toContain("tabular-nums")
    quiet.unmount()
    /* A row that carries a verb of its own: the age is the same third
       grid item, the verb inside the line before it — never a track of its
       own (that `auto` track is what put the ages at different x across
       plates) and never over the age (DK-05). */
    const verbed = render(
      <Row name="Simplify" state="settled" word="settled" age="3h" hovered verbs={<Press kind="ghost" size="sm">Archive</Press>} />,
    )
    const verbedRow = verbed.getByText("Simplify").closest(".group") as HTMLElement
    expect(verbedRow.className).toContain("grid-cols-[14px_minmax(0,1fr)_40px]")
    const cells = [...verbedRow.children] as HTMLElement[]
    expect(cells).toHaveLength(3)
    expect(cells[2]!.textContent).toBe("3h")
    expect(within(cells[1]!).getByRole("button", { name: "Archive" })).toBeDefined()
    expect(within(cells[1]!).getByRole("button", { name: "Open beside" })).toBeDefined()
    expect(within(cells[2]!).queryByRole("button")).toBeNull()
    /* The verbs end the line: the row's own before the shell's glyphs, in
       the press track's overlay — out of flow, to the left of where a lead
       press would stand — so their arrival widens nothing (ruling 10). */
    const cluster = within(cells[1]!).getByRole("button", { name: "Archive" }).parentElement as HTMLElement
    expect(cluster.className).toContain("absolute")
    expect(cluster.className).toContain("right-full")
    expect(cluster.contains(within(cells[1]!).getByRole("button", { name: "More" }))).toBe(true)
    expect(cluster.closest("[data-press]")).not.toBeNull()
  })

  /* Review 2.7 via F2: Answer on an asking row, Clear on a lost delegation,
     drawn at rest — a lead verb of the row's, not `hovered` + `verbs`, which
     painted the wash and ✎ ⫿ ⋯ for good. */
  test("a row's lead verb stands at rest beside the age, outside the hover cluster and without the hover wash; the cluster still arrives on hover", () => {
    let answered = 0
    const view = render(
      <Row name="deadline worker" state="needs" word="needs you" age="41m" onOpen={() => {}} lead={<Press kind="ghost" size="sm" onClick={() => answered++}>Answer</Press>} />,
    )
    const row = view.getByRole("button", { name: /deadline worker/ })
    expect(row.className.split(" ")).not.toContain("bg-hover")
    const answer = view.getByRole("button", { name: "Answer" })
    expect(answer.closest(".opacity-0")).toBeNull()
    expect(answer.closest("[data-lead]")).not.toBeNull()
    /* The lead stands IN FLOW in the press track — its width reserved — and
       the hover cluster (still hidden at rest) is the track's overlay to its
       left; the age is the grid's own column after the line, untouched. */
    const track = answer.closest("[data-press]") as HTMLElement
    expect(track.className).not.toContain("absolute")
    const cluster = view.getByRole("button", { name: "More" }).parentElement as HTMLElement
    expect(cluster.className).toContain("opacity-0")
    expect(cluster.className).toContain("absolute")
    expect(cluster.parentElement).toBe(track)
    expect(cluster.nextElementSibling?.hasAttribute("data-lead")).toBe(true)
    expect((row.children[2] as HTMLElement).textContent).toBe("41m")
    /* Pressing the lead never opens the row. */
    fireEvent.click(answer)
    expect(answered).toBe(1)
  })

  /* R8: the one verb the eye expects before the pointer arrives is ⋯, so
     it stands at rest — faint, muted under the pointer — in flow after the
     lead; pencil and split still arrive on hover to its left. Nothing
     widens: the track's in-flow width is the same at rest and hovered, and
     the age is the grid's own column. */
  test("atRest 'more' draws the ⋯ at rest in flow, faint until the row is under the pointer; rename and open beside stay behind hover to its left; the age column is unmoved", () => {
    let more = 0
    const view = render(
      <Row name="Assess Bun" state="settled" word="settled" age="2d" chips={["monorepo", "main"]} atRest="more" onOpen={() => {}} onMore={() => more++} onRename={() => {}} onOpenBeside={() => {}} />,
    )
    const row = view.getByRole("button", { name: /Assess Bun/ })
    const dots = view.getByRole("button", { name: "More" })
    /* At rest: not behind opacity, in the track's flow after where a lead
       would stand, never in the absolute cluster. */
    expect(dots.closest(".opacity-0")).toBeNull()
    const track = dots.closest("[data-press]") as HTMLElement
    expect(dots.parentElement).toBe(track)
    expect(track.className).not.toContain("absolute")
    const classes = dots.className.split(" ")
    expect(classes).toContain("text-faint")
    expect(classes).toContain("group-hover:text-muted")
    expect(classes).toContain("group-focus-within:text-muted")
    expect(classes).not.toContain("text-muted")
    /* Rename and open beside: still the hover cluster, to the ⋯'s left. */
    const rename = view.getByRole("button", { name: "Rename" })
    const cluster = rename.parentElement as HTMLElement
    expect(cluster.className).toContain("opacity-0")
    expect(cluster.className).toContain("group-hover:opacity-100")
    expect(cluster.className).toContain("absolute")
    expect(cluster.className).toContain("right-full")
    expect(cluster.contains(view.getByRole("button", { name: "Open beside" }))).toBe(true)
    expect(cluster.contains(dots)).toBe(false)
    expect(cluster.nextElementSibling).toBe(dots)
    /* The row wears no hover wash for it, and the age stays the third cell. */
    expect(row.className.split(" ")).not.toContain("bg-hover")
    expect(row.className).toContain("grid-cols-[14px_minmax(0,1fr)_40px]")
    expect(row.children).toHaveLength(3)
    expect((row.children[2] as HTMLElement).textContent).toBe("2d")
    /* Pressing it never opens the row. */
    fireEvent.click(dots)
    expect(more).toBe(1)
    /* Under the pointer (or with its menu open) the ⋯ reads muted. */
    view.rerender(<Row name="Assess Bun" state="settled" word="settled" age="2d" atRest="more" menuOpen onMore={() => {}} />)
    expect(view.getByRole("button", { name: "More" }).className.split(" ")).toContain("text-muted")
  })

  test("with a lead too, the ⋯ at rest stands after it: lead · ⋯, the cluster to their left; under the tablet width the ⋯ is back in the cluster", () => {
    const view = render(
      <Row name="Inspect the trace" state="settled" word="settled" age="13h" atRest="more" lead={<IconButton name="archive" label="Archive" size={13} box={24} />} onMore={() => {}} onRename={() => {}} />,
    )
    const archive = view.getByRole("button", { name: "Archive" })
    const dots = view.getByRole("button", { name: "More" })
    const lead = archive.closest("[data-lead]") as HTMLElement
    expect(lead.nextElementSibling).toBe(dots)
    expect(archive.closest(".opacity-0")).toBeNull()
    expect(dots.closest(".opacity-0")).toBeNull()
    expect((view.getByRole("button", { name: "Rename" }).parentElement as HTMLElement).className).toContain("opacity-0")
    view.unmount()
    setScreenWidth(1000)
    try {
      const tablet = render(<Row name="Inspect the trace" state="settled" word="settled" age="13h" atRest="more" onMore={() => {}} onRename={() => {}} />)
      const cluster = tablet.getByRole("button", { name: "Rename" }).parentElement as HTMLElement
      expect(cluster.contains(tablet.getByRole("button", { name: "More" }))).toBe(true)
      expect(tablet.getByRole("button", { name: "More" }).className.split(" ")).toContain("text-muted")
    } finally {
      setScreenWidth(1440)
    }
  })

  /* R10: an ask is the row's second line in ink, and its answer stands at
     that line's right end — never on line one, where the name starves. */
  test("the hand line in ink carries a line-two lead at its right end: the line yields to it, and pressing it never opens the row", () => {
    let opened = 0
    let chosen = 0
    const view = render(
      <Row name="Previews V2" state="needs" word="needs you" age="10d" onOpen={() => opened++} hand="Two scopes fit THE-4335 — which one?" handTone="ink" handLead={<Press kind="quiet" size="sm" onClick={() => chosen++}>shared</Press>} />,
    )
    const row = view.getByRole("button", { name: /Previews V2/ })
    const hand = row.querySelector("[data-hand]") as HTMLElement
    expect(hand.textContent).toBe("Two scopes fit THE-4335 — which one?")
    expect(hand.className).toContain("text-ink")
    expect(hand.className).not.toContain("text-muted")
    expect(hand.className).toContain("flex-1")
    /* The line and its lead share the second grid row; the lead is the
       line's end, in flow, and never covers the age. */
    const lineTwo = hand.parentElement as HTMLElement
    expect(lineTwo.className).toContain("col-[2/-1]")
    const lead = view.getByRole("button", { name: "shared" }).closest("[data-hand-lead]") as HTMLElement
    expect(lead.parentElement).toBe(lineTwo)
    expect(hand.nextElementSibling).toBe(lead)
    expect((row.children[2] as HTMLElement).textContent).toBe("10d")
    fireEvent.click(view.getByRole("button", { name: "shared" }))
    expect(chosen).toBe(1)
    expect(opened).toBe(0)
    /* Without a lead the hand is the plain muted line it always was. */
    view.rerender(<Row name="Previews V2" state="working" word="working" age="10d" hand="reading the ticket" />)
    const plain = view.getByText("reading the ticket")
    expect(plain.className).toContain("col-[2/-1]")
    expect(plain.className).toContain("text-muted")
  })

  test("a row's trailing slot sits after the press track, before the age, and the age wears its tone (ruling 11)", () => {
    const view = render(
      <Row name="Fix CI" state="needs" word="needs you" age="2d" ageTone="hot" lead={<Press kind="ghost" size="sm">Fix</Press>} trailing={<LandingBar steps={["bad", "none", "ok", "none"]} />} />,
    )
    const row = view.getByText("Fix CI").closest(".group") as HTMLElement
    const bar = view.getByRole("img", { name: "CI needs work · Review not yet · Rebase passed · Merge not yet" })
    const track = view.getByRole("button", { name: "Fix" }).closest("[data-press]") as HTMLElement
    /* Track, then bar, in the line's right group; the age after the line. */
    expect(track.nextElementSibling).toBe(bar)
    expect(row.children[1]!.contains(bar)).toBe(true)
    const age = row.children[2] as HTMLElement
    expect(age.textContent).toBe("2d")
    expect(age.className).toContain("text-red")
    expect(age.className).not.toContain("text-faint")
    /* Plain by default. */
    view.rerender(<Row name="Fix CI" state="needs" word="needs you" age="2h" />)
    expect((row.children[2] as HTMLElement).className).toContain("text-faint")
  })

  test("the kit's glyphs and the wire's names are the same list, both ways", () => {
    expect([...ICON_NAMES].map(String).sort()).toEqual(Object.keys(ICONS).sort())
  })

  test("the moon is a glyph a station may draw: Day's Wrap up wears it", () => {
    expect(ICON_NAMES).toContain("moon")
  })
})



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

  test("a picks row on the phone's sheet opens its options to check, and its verb takes the picks", () => {
    setScreenWidth(390)
    const taken: (readonly string[])[] = []
    const view = render(<Menu items={[{ label: "Start prep", picks: { options: [{ value: "a", label: "Alpha" }, { value: "b", label: "Beta" }], verb: "Start", onPick: (values) => taken.push(values) } }]} />)
    fireEvent.click(view.getByRole("menuitem", { name: /Start prep/ }))
    fireEvent.click(view.getByRole("menuitemcheckbox", { name: "Beta" }))
    fireEvent.click(view.getByRole("menuitemcheckbox", { name: "Alpha" }))
    fireEvent.click(view.getByRole("menuitem", { name: /^Start$/ }))
    expect(taken).toEqual([["a", "b"]])
  })

  test("a picks row on the desktop menu opens its options beside it; checking keeps it open, the verb takes them", () => {
    const taken: (readonly string[])[] = []
    const view = render(<Menu items={[{ label: "Start prep", picks: { options: [{ value: "a", label: "Alpha" }, { value: "b", label: "Beta" }], verb: "Start", onPick: (values) => taken.push(values) } }]} />)
    fireEvent.click(view.getByRole("menuitem", { name: /Start prep/ }))
    expect((view.getByRole("menuitem", { name: /^Start$/ }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(view.getByRole("menuitemcheckbox", { name: "Beta" }))
    fireEvent.click(view.getByRole("menuitem", { name: /^Start$/ }))
    expect(taken).toEqual([["b"]])
  })

  test("a disabled palette row stays printed, dimmed, and a press does nothing (ledger 249)", () => {
    let ran = 0
    const view = render(
      <Palette query="" sections={[{ label: "Actions", rows: [{ icon: "refresh", label: "Reload stations", sub: "Every station is current", kbd: "⌘⇧R", disabled: true, onSelect: () => (ran += 1) }] }]} />,
    )
    const row = view.getByRole("option", { name: /Reload stations/ })
    expect(row.getAttribute("aria-disabled")).toBe("true")
    expect(row.textContent).toContain("Every station is current")
    fireEvent.click(row)
    expect(ran).toBe(0)
  })

  test("the desktop strip ends in the Comment tool with its key N; a badge on it counts the drafts, and the phone's strip holds it one tap away, with Text behind its ⋯", () => {
    const picked: string[] = []
    const view = render(<ToolStrip active="select" badges={{ comment: 2 }} onPick={(tool) => picked.push(tool)} />)
    const strip = view.getByRole("toolbar", { name: "Tools" })
    const tools = within(strip).getAllByRole("button").map((button) => button.getAttribute("aria-label"))
    /* Comment stands last among the tools, before the colour well. */
    expect(tools.indexOf(TOOL_TITLE.comment)).toBe(tools.indexOf(TOOL_TITLE.eraser) + 1)
    expect(tools.indexOf(TOOL_TITLE.comment)).toBeLessThan(tools.findIndex((name) => name?.startsWith("Colour")))
    const comment = within(strip).getByRole("button", { name: TOOL_TITLE.comment })
    expect(comment.getAttribute("title")).toBe("Comment · N")
    expect(comment.querySelector("[data-badge]")?.textContent).toBe("2")
    expect(within(strip).getByRole("button", { name: TOOL_TITLE.rect }).querySelector("[data-badge]")).toBeNull()
    fireEvent.click(comment)
    expect(picked).toEqual(["comment"])
    view.rerender(<ToolStrip active="comment" badges={{}} onPick={() => {}} />)
    expect(within(strip).getByRole("button", { name: TOOL_TITLE.comment }).getAttribute("aria-pressed")).toBe("true")
    expect(strip.querySelector("[data-badge]")).toBeNull()

    cleanup()
    const phone = render(<ToolStrip companion="phone" active="comment" badges={{ comment: 3 }} onPick={(tool) => picked.push(tool)} />)
    const phoneStrip = phone.getByRole("toolbar", { name: "Tools" })
    const cell = within(phoneStrip).getByRole("button", { name: TOOL_TITLE.comment })
    expect(cell.getAttribute("aria-pressed")).toBe("true")
    expect(cell.querySelector("[data-badge]")?.textContent).toBe("3")
    fireEvent.click(cell)
    expect(picked).toEqual(["comment", "comment"])
    expect(within(phoneStrip).queryByRole("button", { name: TOOL_TITLE.text })).toBeNull()
    fireEvent.click(within(phoneStrip).getByRole("button", { name: "More tools" }))
    expect(phone.queryByRole("menuitem", { name: /Comment/ })).toBeNull()
    fireEvent.click(phone.getByRole("menuitem", { name: /Text/ }))
    expect(picked).toEqual(["comment", "comment", "text"])
  })

  test("the phone's strip: seven tools and a ⋯ sheet with the rest; a long press on rect offers diamond / ellipse, on arrow the line", async () => {
    const picked: string[] = []
    const { view, advance } = renderOnClock(<ToolStrip companion="phone" active="select" onPick={(tool) => picked.push(tool)} />)
    const strip = view.getByRole("toolbar", { name: "Tools" })
    for (const tool of PHONE_STRIP_TOOLS) expect(within(strip).getByRole("button", { name: TOOL_TITLE[tool] })).toBeDefined()
    expect(within(strip).queryByRole("button", { name: TOOL_TITLE.diamond })).toBeNull()
    fireEvent.click(within(strip).getByRole("button", { name: "More tools" }))
    for (const tool of PHONE_STRIP_MORE) expect(view.getByRole("menuitem", { name: new RegExp(TOOL_TITLE[tool]) })).toBeDefined()
    fireEvent.click(view.getByRole("menuitem", { name: new RegExp(TOOL_TITLE.eraser) }))
    expect(picked).toEqual(["eraser"])

    fireEvent.pointerDown(within(strip).getByRole("button", { name: TOOL_TITLE.rect }))
    advance(LONG_PRESS_MS - 1)
    expect(view.queryByRole("group", { name: `${TOOL_TITLE.rect} shapes` })).toBeNull()
    advance(1)
    const shapes = view.getByRole("group", { name: `${TOOL_TITLE.rect} shapes` })
    expect(within(shapes).getAllByRole("button").map((button) => button.getAttribute("aria-label"))).toEqual([TOOL_TITLE.diamond, TOOL_TITLE.ellipse])
    fireEvent.click(within(shapes).getByRole("button", { name: TOOL_TITLE.ellipse }))
    expect(picked).toEqual(["eraser", "ellipse"])

    /* One shape behind arrow: the hold picks it outright, no group. */
    fireEvent.pointerDown(within(strip).getByRole("button", { name: TOOL_TITLE.arrow }))
    advance(LONG_PRESS_MS)
    expect(picked).toEqual(["eraser", "ellipse", "line"])
    expect(view.queryByRole("group", { name: `${TOOL_TITLE.arrow} shapes` })).toBeNull()
  })

  test("a sidebar row's long press (450ms) is the row's menu, and its click tail never opens; a short press opens", async () => {
    const ran: string[] = []
    const { view, advance } = renderOnClock(<SidebarRow name="Extract Sprint" state="settled" phone onOpen={() => ran.push("open")} onLongPress={() => ran.push("long")} />)
    const row = view.getByRole("button", { name: /^Extract Sprint/ })
    fireEvent.pointerDown(row)
    advance(LONG_PRESS_MS)
    fireEvent.pointerUp(row)
    fireEvent.click(row)
    expect(ran).toEqual(["long"])
    fireEvent.pointerDown(row)
    fireEvent.pointerUp(row)
    fireEvent.click(row)
    expect(ran).toEqual(["long", "open"])
  })

  test("subagent model metadata has its own row so it cannot squeeze out the title", () => {
    const view = render(<SubagentCard name="deadline worker" state="working" word="working" age="4m" chips={["Kimi K3", "high"]} />)
    const title = view.getByText("deadline worker")
    const metadata = view.container.querySelector("[data-subagent-metadata]")!
    expect(metadata.textContent).toBe("Kimi K3high")
    expect(title.parentElement!.contains(metadata)).toBe(false)
  })

  test("the deck lays its cards out by its own width and folds them away behind a counted glance", () => {
    const view = render(
      <SubagentDeck
        count={3}
        states={[
          { state: "needs", word: "needs you", count: 1 },
          { state: "working", word: "working", count: 2 },
        ]}
        open
      >
        <SubagentCard name="deadline worker" state="working" word="working" age="4m" />
      </SubagentDeck>,
    )
    const deck = view.container.querySelector("[data-subagent-deck]") as HTMLElement
    /* Its own width, never the window's: a narrow split pane stacks the
       cards and a wide one sits them side by side. */
    expect(deck.className.split(" ")).toContain("@container")
    const cards = deck.querySelector("[data-deck-cards]") as HTMLElement
    expect(cards.className).toContain("repeat(auto-fit,minmax(min(100%,360px),1fr))")
    expect(view.container.querySelector("[data-subagent]")).not.toBeNull()
    /* Open, the header is the count alone — the states print on the cards. */
    expect(deck.querySelector("[data-deck-glance]")).toBeNull()
    expect(view.getByRole("button", { name: "Workers" }).getAttribute("aria-expanded")).toBe("true")
  })

  test("the folded deck keeps the glance: no card, but every state counted", () => {
    const view = render(
      <SubagentDeck
        count={3}
        states={[
          { state: "needs", word: "needs you", count: 1 },
          { state: "working", word: "working", count: 2 },
        ]}
        open={false}
      >
        <SubagentCard name="deadline worker" state="working" word="working" age="4m" />
      </SubagentDeck>,
    )
    expect(view.container.querySelector("[data-subagent]")).toBeNull()
    expect(view.container.querySelector("[data-deck-cards]")).toBeNull()
    const glance = view.container.querySelector("[data-deck-glance]") as HTMLElement
    expect([...glance.querySelectorAll("[data-state-chip]")].map((chip) => chip.textContent)).toEqual([
      "1 needs you",
      "2 working",
    ])
    expect(view.getByRole("button", { name: "Workers" }).getAttribute("aria-expanded")).toBe("false")
  })

  test("a card's ⋯ menu leaves the deck's scroll box: fixed at the card's corner on the body, so the 40vh cap cannot clip it", () => {
    let opened: string[] = []
    const view = render(
      <SubagentDeck count={1} open>
        <SubagentCard
          name="deadline worker"
          state="working"
          word="working"
          age="4m"
          onOpen={() => { opened = [...opened, "open"] }}
          menu={<div role="menu" aria-label="deadline worker"><button type="button" role="menuitem">Archive</button></div>}
        />
      </SubagentDeck>,
    )
    const cards = view.container.querySelector("[data-deck-cards]") as HTMLElement
    const menu = view.getByRole("menu", { name: "deadline worker" })
    expect(cards.contains(menu)).toBe(false)
    const box = menu.parentElement as HTMLElement
    expect(box.parentElement).toBe(document.body)
    expect(box.className.split(" ")).toContain("fixed")
    /* A press inside the menu is the menu's, never the card's open. */
    fireEvent.click(view.getByRole("menuitem", { name: "Archive" }))
    expect(opened).toEqual([])
  })

  test("the deck's header is the fold", () => {
    let folds = 0
    const view = render(<SubagentDeck count={1} open onToggle={() => { folds += 1 }} />)
    fireEvent.click(view.getByRole("button", { name: "Workers" }))
    expect(folds).toBe(1)
  })

  test("the live leaf shares the header's row as the trailing slot — beside the fold, never inside it", () => {
    const view = render(
      <SubagentDeck count={2} open trailing={<span data-leaf="">Tending…</span>}>
        <SubagentCard name="deadline worker" state="working" word="working" age="4m" />
      </SubagentDeck>,
    )
    const slot = view.container.querySelector("[data-deck-trailing]") as HTMLElement
    expect(slot.querySelector("[data-leaf]")).not.toBeNull()
    /* A status is not a control: it must not become part of the fold's name. */
    expect(view.getByRole("button", { name: "Workers" }).contains(slot)).toBe(false)
    /* Folded, the leaf stays — the strip over the composer is still live. */
    view.rerender(
      <SubagentDeck count={2} open={false} trailing={<span data-leaf="">Tending…</span>}>
        <SubagentCard name="deadline worker" state="working" word="working" age="4m" />
      </SubagentDeck>,
    )
    expect(view.container.querySelector("[data-deck-trailing] [data-leaf]")).not.toBeNull()
  })

  test("an open deck is capped, so a pinned deck of ten never squeezes the conversation out", () => {
    const view = render(<SubagentDeck count={10} open><SubagentCard name="one" state="working" word="working" age="4m" /></SubagentDeck>)
    const cards = view.container.querySelector("[data-deck-cards]") as HTMLElement
    expect(cards.className).toContain("max-h-[40vh]")
    expect(cards.className).toContain("overflow-y-auto")
  })

  test("the card draws everything at rest: model and effort chips, and a needs-you child's question as its last line (ledger 223, 127)", () => {
    const view = render(
      <SubagentCard
        name="deadline worker"
        state="needs"
        word="needs you"
        age="41m"
        chips={["Kimi K3", "xhigh"]}
        last="two scopes for THE-4335 — which one?"
      />,
    )
    const card = view.container.querySelector("[data-subagent]") as HTMLElement
    expect(card.querySelector("[data-state-chip='needs']")?.textContent).toBe("needs you")
    expect([...card.querySelectorAll("[class*='font-mono']")].map((chip) => chip.textContent)).toEqual([
      "41m",
      "Kimi K3",
      "xhigh",
    ])
    /* The question is the child's own words in sans — never the hand's Caveat. */
    const last = card.querySelector("[data-last]") as HTMLElement
    expect(last.textContent).toBe("two scopes for THE-4335 — which one?")
    expect(last.className).not.toContain("font-hand")
  })
})

/** A rect as the browser measures it: the element's own translate included. */
const measured = (element: HTMLElement, base: { left: number; top: number; right: number; bottom: number; width: number; height: number }): DOMRect => {
  const match = /translate\((-?[\d.]+)px, (-?[\d.]+)px\)/.exec(element.style.transform)
  const dx = match === null ? 0 : Number(match[1])
  const dy = match === null ? 0 : Number(match[2])
  return { ...base, left: base.left + dx, right: base.right + dx, top: base.top + dy, bottom: base.bottom + dy } as DOMRect
}

describe("floating menus and rows with a menu open (ledger 270)", () => {
  test("a menu past the window's right or bottom edge slides back into view with 8px of air", () => {
    const restoreDimensions = overrideWindowDimensions(600, 400)
    const original = HTMLElement.prototype.getBoundingClientRect
    HTMLElement.prototype.getBoundingClientRect = function () {
      return this.getAttribute("role") === "menu" ? measured(this, { left: 500, top: 350, right: 700, bottom: 550, width: 200, height: 200 }) : original.call(this)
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
    /* The chips keep to two fifths of the line, so the branch never
       starves the name (F1). */
    expect(repo!.parentElement?.className).toContain("max-w-[40%]")
  })

  test("a row's one chip keeps its whole word: the 12ch cap is for a first chip that shares the line with others", () => {
    const view = render(<Row name="Bring the Day station to life" state="working" word="" age="" chips={["Project · Linear · THE"]} />)
    const chip = view.container.querySelector("[title='Project · Linear · THE']") as HTMLElement
    expect(chip.className).not.toContain("max-w-[12ch]")
    expect(chip.className).toContain("max-w-full")
  })
})

describe("a phone's worker row (ledger 268 a)", () => {
  afterEach(() => setScreenWidth(1440))

  test("a primary lead stays visible and tappable without opening the row", () => {
    setScreenWidth(390)
    const ran: string[] = []
    const view = render(<Row name="Coffee break" state="working" word="AFK" age="" onOpen={() => ran.push("open")} lead={<IconButton name="home" label="Back" box={24} onClick={() => ran.push("back")} />} />)
    const row = view.getByRole("button", { name: /Coffee break/ })
    const back = within(row).getByRole("button", { name: "Back" })
    fireEvent.click(back)
    expect(ran).toEqual(["back"])
    expect(row.className).toContain("grid-cols-[14px_minmax(0,1fr)_auto_44px]")
  })

  test("the row is dot · name · word · age · chevron — no ⋯ in the line; a long press is the row's menu and its click tail never opens; a short press opens", async () => {
    setScreenWidth(390)
    const ran: string[] = []
    const { view, advance } = renderOnClock(
      <Row name="Extract Sprint" state="working" word="working" age="23h" chips={["monorepo"]} hand="reading" onOpen={() => ran.push("open")} onMore={(event) => ran.push(`more ${event.clientX},${event.clientY}`)} onRename={() => {}} />,
    )
    const row = view.getByRole("button", { name: /Extract Sprint/ })
    expect(within(row).queryByRole("button", { name: "More" })).toBeNull()
    expect(within(row).queryByRole("button", { name: "Rename" })).toBeNull()
    /* Four tracks, the last the chevron's — nothing stands between the
       word and the age but the one dot. */
    expect(row.className).toContain("grid-cols-[14px_minmax(0,1fr)_auto_14px]")
    expect(row.textContent).toBe("Extract Sprintworking·23h")
    expect(row.lastElementChild?.querySelector("svg.lucide-chevron-right")).not.toBeNull()
    expect(row.querySelector("svg.lucide-ellipsis")).toBeNull()
    fireEvent.pointerDown(row, { clientX: 40, clientY: 80 })
    advance(LONG_PRESS_MS)
    fireEvent.pointerUp(row)
    fireEvent.click(row)
    expect(ran).toEqual(["more 40,80"])
    fireEvent.pointerDown(row)
    fireEvent.pointerUp(row)
    fireEvent.click(row)
    expect(ran).toEqual(["more 40,80", "open"])
  })

  test("the desktop row keeps its ⋯, at the line's end before the fixed age", () => {
    const view = render(<Row name="Extract Sprint" state="working" word="working" age="23h" onMore={() => {}} />)
    const row = view.getByText("Extract Sprint").closest(".group") as HTMLElement
    const more = view.getByRole("button", { name: "More" })
    /* The ⋯ is in the line (the second grid item); the age is the last
       grid item, the one fixed column across every plate (F1, review 2.3)
       — the verbs never stand between the word and the age's column, and
       never in the age's place (DK-05). */
    expect(row.children[1]?.contains(more)).toBe(true)
    const age = row.lastElementChild as HTMLElement
    expect(age.textContent).toBe("23h")
    expect(age.contains(more)).toBe(false)
  })
})

describe("a menu's choice submenu (ledger 215 #3)", () => {
  const items = (chosen: string[]) => [
    { label: "Rename", onSelect: () => {} },
    { label: "Post review", choice: { value: "auto-post", options: [{ value: "agent-choice", label: "Agent decides" }, { value: "auto-post", label: "Auto post" }, { value: "approval-required", label: "Ask me" }], onChoose: (value: string) => chosen.push(value) } },
  ]

  /** The shell's hanging: the menu with its dismiss, as a caller mounts it. */
  function Hung({ onDismiss, chosen }: { readonly onDismiss: () => void; readonly chosen: string[] }) {
    useDismiss(true, () => true, onDismiss)
    return <Menu items={items(chosen)} />
  }

  test("↑↓ walk the options from the chosen one, wrapping at the ends; Esc closes only the submenu and hands focus back to its row; a second Esc closes the menu", () => {
    const chosen: string[] = []
    let dismissed = 0
    const view = render(<Hung chosen={chosen} onDismiss={() => dismissed++} />)
    const row = view.getByRole("menuitem", { name: /Post review/ })
    fireEvent.click(row)
    const option = (name: string) => view.getByRole("menuitemradio", { name })
    /* The chosen option takes focus, so the walk starts where the value is. */
    expect(document.activeElement).toBe(option("Auto post"))
    expect(fireEvent.keyDown(document.activeElement as HTMLElement, { key: "ArrowDown" })).toBe(false)
    expect(document.activeElement).toBe(option("Ask me"))
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "ArrowDown" })
    expect(document.activeElement).toBe(option("Agent decides"))
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "ArrowUp" })
    expect(document.activeElement).toBe(option("Ask me"))
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "Escape" })
    expect(view.queryByRole("menuitemradio", { name: "Ask me" })).toBeNull()
    expect(view.getByRole("menuitem", { name: /Post review/ })).toBeDefined()
    expect(document.activeElement).toBe(view.getByRole("menuitem", { name: /Post review/ }))
    expect(dismissed).toBe(0)
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "Escape" })
    expect(dismissed).toBe(1)
    expect(chosen).toEqual([])
  })

  test("Enter on a walked option chooses it", () => {
    const chosen: string[] = []
    const view = render(<Menu items={items(chosen)} />)
    fireEvent.click(view.getByRole("menuitem", { name: /Post review/ }))
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "ArrowDown" })
    fireEvent.click(document.activeElement as HTMLElement)
    expect(chosen).toEqual(["approval-required"])
  })
})

describe("menus in the window and the phone's sheets (ledger 285 #25 #27–#29)", () => {
  afterEach(() => setScreenWidth(1440))

  test("the phone strip's ⋯ sheet dismisses on its scrim and on Esc (#25)", () => {
    setScreenWidth(390)
    const view = render(<ToolStrip companion="phone" active="select" onPick={() => {}} />)
    const more = () => view.getByRole("button", { name: "More tools" })
    fireEvent.click(more())
    expect(document.querySelector("[data-menu-sheet]")).not.toBeNull()
    fireEvent.pointerDown(document.querySelector("[data-scrim]") as HTMLElement)
    expect(document.querySelector("[data-menu-sheet]")).toBeNull()
    expect(more().getAttribute("aria-pressed")).toBe("false")
    fireEvent.click(more())
    expect(document.querySelector("[data-menu-sheet]")).not.toBeNull()
    fireEvent.keyDown(document.body, { key: "Escape" })
    expect(document.querySelector("[data-menu-sheet]")).toBeNull()
    /* Its own ⋯ still toggles: a press on it is not an outside press. */
    fireEvent.pointerDown(more())
    fireEvent.click(more())
    expect(document.querySelector("[data-menu-sheet]")).not.toBeNull()
  })

  /* The strip's ⋯ has nothing of its own besides the sheet, which is
     portaled to the body: a finger on a row is the sheet's (use-dismiss),
     so the row's click still runs (UX-20). */
  test("a finger on a row of the phone strip's ⋯ sheet picks that tool, and the sheet lets go", () => {
    setScreenWidth(390)
    const picked: string[] = []
    const view = render(<ToolStrip companion="phone" active="select" onPick={(tool) => picked.push(tool)} />)
    fireEvent.click(view.getByRole("button", { name: "More tools" }))
    const sheet = document.querySelector("[data-menu-sheet]") as HTMLElement
    expect(view.container.contains(sheet)).toBe(false)
    const eraser = within(sheet).getByRole("menuitem", { name: new RegExp(TOOL_TITLE.eraser) })
    fireEvent.pointerDown(eraser, { pointerType: "touch", isPrimary: true })
    fireEvent.click(eraser)
    expect(picked).toEqual(["eraser"])
    expect(document.querySelector("[data-menu-sheet]")).toBeNull()
  })

  /** A shell's hanging of a Menu, as SessionPane and StationPage hang it:
   *  inside its own ref, with the dismiss over that ref. */
  function HungInRef({ onDismiss }: { readonly onDismiss: () => void }) {
    const ref = useRef<HTMLDivElement | null>(null)
    useDismiss(true, (target) => target instanceof Node && (ref.current?.contains(target) ?? false), onDismiss)
    return (
      <div ref={ref}>
        <Menu items={[{ label: "Rename", onSelect: () => {} }, { label: "Move to…", onSelect: () => {} }]} />
      </div>
    )
  }

  test("a finger on a row of the phone's sheet is not a press outside the menu that hung it, though the sheet is portaled past its ref (UX-20); the scrim still is", () => {
    setScreenWidth(390)
    let dismissed = 0
    const view = render(<HungInRef onDismiss={() => dismissed++} />)
    const sheet = document.querySelector("[data-menu-sheet]") as HTMLElement
    expect(view.container.contains(sheet)).toBe(false)
    fireEvent.pointerDown(within(sheet).getByRole("menuitem", { name: "Move to…" }), { pointerType: "touch", isPrimary: true })
    expect(dismissed).toBe(0)
    fireEvent.pointerDown(document.querySelector("[data-scrim]") as HTMLElement, { pointerType: "touch", isPrimary: true })
    expect(dismissed).toBe(1)
  })

  test("a submenu past the window's bottom slides up with 8px of air (#27)", () => {
    const restoreDimensions = overrideWindowDimensions(800, 400)
    const original = HTMLElement.prototype.getBoundingClientRect
    HTMLElement.prototype.getBoundingClientRect = function () {
      return this.hasAttribute("data-submenu") ? measured(this, { left: 300, top: 300, right: 480, bottom: 420, width: 180, height: 120 }) : original.call(this)
    }
    try {
      const view = render(<Menu items={[{ label: "Post review", choice: { value: "a", options: [{ value: "a", label: "A" }, { value: "b", label: "B" }], onChoose: () => {} } }]} />)
      fireEvent.click(view.getByRole("menuitem", { name: /Post review/ }))
      const submenu = document.querySelector("[data-submenu]") as HTMLElement
      expect(submenu.getAttribute("data-menu-shift")).toBe("0,-28")
      expect(submenu.style.transform).toBe("translate(0px, -28px)")
    } finally {
      HTMLElement.prototype.getBoundingClientRect = original
      restoreDimensions()
    }
  })

  test("the clamp follows the menu: the same count of items, a new place, a new shift (#28)", () => {
    const restoreDimensions = overrideWindowDimensions(600, 400)
    const original = HTMLElement.prototype.getBoundingClientRect
    let bottom = 300
    HTMLElement.prototype.getBoundingClientRect = function () {
      return this.getAttribute("role") === "menu" ? measured(this, { left: 100, top: bottom - 100, right: 300, bottom, width: 200, height: 100 }) : original.call(this)
    }
    try {
      const view = render(<Menu items={[{ label: "Rename", onSelect: () => {} }]} />)
      expect(view.getByRole("menu").getAttribute("data-menu-shift")).toBeNull()
      bottom = 500
      view.rerender(<Menu items={[{ label: "Archive", onSelect: () => {} }]} />)
      expect(view.getByRole("menu").getAttribute("data-menu-shift")).toBe("0,-108")
      /* The window shrinks under a standing menu: the clamp reruns. */
      Object.defineProperty(window, "innerHeight", { configurable: true, writable: true, value: 300 })
      fireEvent.resize(window)
      expect(view.getByRole("menu").getAttribute("data-menu-shift")).toBe("0,-208")
    } finally {
      HTMLElement.prototype.getBoundingClientRect = original
      restoreDimensions()
    }
  })

  test("a phone sheet stops short of the screen and scrolls its rows (#29)", () => {
    setScreenWidth(390)
    render(<Menu items={Array.from({ length: 20 }, (_, index) => ({ label: `Verb ${index}`, onSelect: () => {} }))} />)
    const sheet = document.querySelector("[data-menu-sheet]") as HTMLElement
    expect(sheet.className).toMatch(/max-h-\[/)
    expect(sheet.className).toContain("overflow-y-auto")
  })
})

describe("a gone linked card (ledger 185)", () => {
  test("wears no open glyph: its click only selects", () => {
    const view = render(<LinkedCard title="Review" name="old reviewer" state="working" word="working" age="2h" />)
    expect(view.container.querySelector("svg.lucide-external-link")).not.toBeNull()
    view.rerender(<LinkedCard title="Review" name="old reviewer" state="gone" word="gone" age="2h" />)
    expect(view.container.querySelector("svg.lucide-external-link")).toBeNull()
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

describe("the overlays' focus contract (UX-07, ledger 15): in on open, Tab kept inside, back to the opener on close", () => {
  afterEach(() => setScreenWidth(1440))

  /** A button standing in for whatever hung the overlay, with focus on it. */
  const opener = () => {
    const button = document.createElement("button")
    button.textContent = "⋯"
    document.body.append(button)
    button.focus()
    return button
  }

  test("a menu announces its name, focuses its first row, wraps Tab both ways, and hands focus back when it closes", async () => {
    const more = opener()
    try {
      const view = render(<Menu label="Extract Sprint" items={[{ label: "Rename", disabled: true }, { label: "Move…" }, { label: "Kill", danger: true }]} />)
      const menu = view.getByRole("menu", { name: "Extract Sprint" })
      const move = view.getByRole("menuitem", { name: "Move…" })
      const kill = view.getByRole("menuitem", { name: "Kill" })
      /* The disabled first row is skipped: focus lands on the first row a press can take. */
      await waitFor(() => expect(document.activeElement).toBe(move))
      /* Tab off the last row comes round to the first; ⇧Tab off the first goes to the last. */
      kill.focus()
      expect(fireEvent.keyDown(kill, { key: "Tab" })).toBe(false)
      expect(document.activeElement).toBe(move)
      expect(fireEvent.keyDown(move, { key: "Tab", shiftKey: true })).toBe(false)
      expect(document.activeElement).toBe(kill)
      view.unmount()
      expect(document.activeElement).toBe(more)
    } finally {
      more.remove()
    }
  })

  test("a menu's title names it when no label does; a menu drawn at rest (autoFocus false) neither takes nor returns focus", () => {
    const more = opener()
    try {
      const view = render(<Menu title={{ label: "Workers" }} autoFocus={false} items={[{ label: "Rename" }]} />)
      expect(view.getByRole("menu", { name: "Workers" })).toBeDefined()
      expect(document.activeElement).toBe(more)
      more.blur()
      view.unmount()
      expect(document.activeElement).not.toBe(more)
    } finally {
      more.remove()
    }
  })

  test("a verb that moved focus into what it opened keeps it: the closing menu never takes focus back from a living field", async () => {
    const more = opener()
    const field = document.createElement("input")
    document.body.append(field)
    try {
      const view = render(<Menu items={[{ label: "Rename", onSelect: () => field.focus() }]} />)
      await waitFor(() => expect(document.activeElement?.getAttribute("role")).toBe("menuitem"))
      fireEvent.click(view.getByRole("menuitem", { name: "Rename" }))
      expect(document.activeElement).toBe(field)
      view.unmount()
      expect(document.activeElement).toBe(field)
    } finally {
      more.remove()
      field.remove()
    }
  })

  test("the phone's sheet speaks the same contract: named, focused on its first row, Tab inside, focus back", async () => {
    setScreenWidth(390)
    const more = opener()
    try {
      const view = render(<Menu title={{ label: "Extract Sprint", fact: "dev-brian" }} items={[{ label: "Rename" }, { label: "Archive" }]} />)
      const sheet = document.querySelector("[data-menu-sheet]") as HTMLElement
      expect(sheet.getAttribute("aria-label")).toBe("Extract Sprint")
      const rename = view.getByRole("menuitem", { name: "Rename" })
      const archive = view.getByRole("menuitem", { name: "Archive" })
      await waitFor(() => expect(document.activeElement).toBe(rename))
      archive.focus()
      fireEvent.keyDown(archive, { key: "Tab" })
      expect(document.activeElement).toBe(rename)
      view.unmount()
      expect(document.activeElement).toBe(more)
    } finally {
      more.remove()
    }
  })

  test("⌘K: the field takes focus, Tab stays in the dialog, and focus returns to what opened it", async () => {
    const jump = opener()
    try {
      const view = render(<Palette size="shell" query="" sections={[{ label: "Actions", rows: [{ icon: "split", label: "Split right" }] }]} />)
      const field = view.getByRole("combobox", { name: "Jump to" })
      await waitFor(() => expect(document.activeElement).toBe(field))
      /* The rows are options, not stops: Tab has nowhere else to go and stays put. */
      expect(fireEvent.keyDown(field, { key: "Tab" })).toBe(false)
      expect(document.activeElement).toBe(field)
      view.unmount()
      expect(document.activeElement).toBe(jump)
    } finally {
      jump.remove()
    }
  })

  test("the ⌘K field is a query, not prose: no autocorrect, capitalisation, completion or spellcheck (CK-05)", () => {
    for (const size of ["shell", "sheet", "phone"] as const) {
      if (size === "phone") setScreenWidth(390)
      const view = render(<Palette size={size} query="" sections={[]} onCancel={() => {}} />)
      const field = view.getByRole("combobox", { name: "Jump to" })
      expect(field.getAttribute("autocorrect")).toBe("off")
      expect(field.getAttribute("autocapitalize")).toBe("off")
      expect(field.getAttribute("autocomplete")).toBe("off")
      expect(field.getAttribute("spellcheck")).toBe("false")
      view.unmount()
    }
  })

  test("the phone's search is modal and Tab cycles its field and Cancel", async () => {
    setScreenWidth(390)
    const view = render(<Palette size="phone" query="" sections={[]} onCancel={() => {}} />)
    const dialog = view.getByRole("dialog", { name: "Jump to" })
    expect(dialog.getAttribute("aria-modal")).toBe("true")
    const field = view.getByRole("combobox", { name: "Jump to" })
    const cancel = view.getByRole("button", { name: "Cancel" })
    await waitFor(() => expect(document.activeElement).toBe(field))
    fireEvent.keyDown(field, { key: "Tab", shiftKey: true })
    expect(document.activeElement).toBe(cancel)
    fireEvent.keyDown(cancel, { key: "Tab" })
    expect(document.activeElement).toBe(field)
  })

  /** The app's every Confirm: a ⋯ button hangs a menu whose row swaps the
   *  menu for the dialog in one commit — the row that "opened" the confirm
   *  is gone by the time it closes. */
  const Chain = ({ onKill }: { readonly onKill?: () => void }) => {
    const [menu, setMenu] = useState(false)
    const [confirm, setConfirm] = useState(false)
    return (
      <>
        <button type="button" data-menu-trigger onClick={() => setMenu(true)}>
          ⋯
        </button>
        {menu ? (
          <Menu
            label="Extract Sprint"
            items={[
              { label: "Rename" },
              {
                label: "Kill",
                danger: true,
                onSelect: () => {
                  setMenu(false)
                  setConfirm(true)
                },
              },
            ]}
          />
        ) : null}
        {confirm ? (
          <Confirm
            title="Kill Extract?"
            verb="Kill"
            onConfirm={() => {
              setConfirm(false)
              onKill?.()
            }}
            onCancel={() => setConfirm(false)}
          />
        ) : null}
      </>
    )
  }

  const openConfirmFromMenu = async (view: ReturnType<typeof render>) => {
    const more = view.getByRole("button", { name: "⋯" })
    more.focus()
    fireEvent.click(more)
    await waitFor(() => expect(document.activeElement).toBe(view.getByRole("menuitem", { name: "Rename" })))
    fireEvent.click(view.getByRole("menuitem", { name: "Kill" }))
    await waitFor(() => expect(document.activeElement).toBe(view.getByRole("button", { name: "Cancel" })))
    expect(view.queryByRole("menu")).toBeNull()
    return more
  }

  test("a confirm opened from a menu row hands focus back to the ⋯ that hung the menu — on Cancel, on Esc, and on the verb", async () => {
    let killed = 0
    const view = render(<Chain onKill={() => killed++} />)
    const more = await openConfirmFromMenu(view)
    fireEvent.click(view.getByRole("button", { name: "Cancel" }))
    expect(view.queryByRole("alertdialog")).toBeNull()
    expect(document.activeElement).toBe(more)

    await openConfirmFromMenu(view)
    fireEvent.keyDown(view.getByRole("button", { name: "Cancel" }), { key: "Escape" })
    expect(view.queryByRole("alertdialog")).toBeNull()
    expect(document.activeElement).toBe(more)

    await openConfirmFromMenu(view)
    fireEvent.click(view.getByRole("button", { name: "Kill" }))
    expect(killed).toBe(1)
    expect(view.queryByRole("alertdialog")).toBeNull()
    expect(document.activeElement).toBe(more)
  })

  test("a confirm lands on Cancel, keeps Tab between its two presses, and returns focus to the invoker", async () => {
    const kill = opener()
    try {
      const view = render(
        <Confirm title="Kill Extract?" verb="Kill" onConfirm={() => {}} onCancel={() => {}}>
          The clone is kept.
        </Confirm>,
      )
      const dialog = view.getByRole("alertdialog", { name: "Kill Extract?" })
      const cancel = view.getByRole("button", { name: "Cancel" })
      const verb = view.getByRole("button", { name: "Kill" })
      await waitFor(() => expect(document.activeElement).toBe(cancel))
      fireEvent.keyDown(verb, { key: "Tab" })
      expect(document.activeElement).toBe(cancel)
      fireEvent.keyDown(cancel, { key: "Tab", shiftKey: true })
      expect(document.activeElement).toBe(verb)
      expect(dialog.getAttribute("aria-modal")).toBe("true")
      view.unmount()
      expect(document.activeElement).toBe(kill)
    } finally {
      kill.remove()
    }
  })
})
