/**
 * The kit, tested the way a screen meets it: render a piece, press it,
 * read what it says. Behaviour and the state language — never a snapshot.
 */

import "../test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render } from "@testing-library/react"

import {
  Chip,
  Composer,
  Confirm,
  IconButton,
  Menu,
  OptionCard,
  Palette,
  PaneTab,
  PaneTabs,
  Press,
  Row,
  StateDot,
  StateWord,
  ToolStrip,
  Trace,
  isHollow,
  type DotState,
} from "./index"

afterEach(cleanup)

const dot = (state: DotState) =>
  document.querySelector(`[data-state="${state}"]`) as HTMLElement

describe("the state dot", () => {
  test("hollow for queued, returned, resting and gone; filled otherwise", () => {
    const states: readonly DotState[] = [
      "working", "settled", "queued", "needs", "returned", "resting", "gone", "broken", "unread",
    ]
    render(
      <>
        {states.map((state) => (
          <StateDot key={state} state={state} />
        ))}
      </>,
    )
    for (const state of states) {
      expect(dot(state).className.includes("bg-transparent")).toBe(isHollow(state))
    }
  })

  test("colours follow h1, ring and fill together", () => {
    const pairs: ReadonlyArray<readonly [DotState, string]> = [
      ["working", "border-green bg-green"],
      ["settled", "border-green bg-green"],
      ["queued", "border-green bg-transparent"],
      ["needs", "border-amber bg-amber"],
      ["returned", "border-faint bg-transparent"],
      ["resting", "border-faint bg-transparent"],
      ["gone", "border-faint bg-transparent"],
      ["broken", "border-red bg-red"],
      ["unread", "border-accent bg-accent"],
    ]
    render(
      <>
        {pairs.map(([state]) => (
          <StateDot key={state} state={state} />
        ))}
      </>,
    )
    for (const [state, look] of pairs) {
      expect(dot(state).className).toContain(look)
    }
  })

  test("only working pulses", () => {
    render(
      <>
        <StateDot state="working" />
        <StateDot state="settled" />
      </>,
    )
    expect(dot("working").className).toContain("animate-working")
    expect(dot("settled").className).not.toContain("animate-working")
  })

  test("returned prints a green check before the word", () => {
    const view = render(<StateWord state="returned">returned</StateWord>)
    const check = view.container.querySelector("svg")
    expect(check).not.toBeNull()
    expect(check?.getAttribute("class")).toContain("text-green")
    expect(view.container.textContent).toBe("returned")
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

  test("md is 28px and sm is 24px", () => {
    const view = render(
      <>
        <Press>md</Press>
        <Press size="sm">sm</Press>
      </>,
    )
    expect(view.getByRole("button", { name: "md" }).className).toContain("h-7")
    expect(view.getByRole("button", { name: "sm" }).className).toContain("h-6")
  })

  test("an icon button speaks its label and its active state", () => {
    const view = render(<IconButton name="plus" label="New tab" active />)
    const button = view.getByRole("button", { name: "New tab" })
    expect(button.getAttribute("aria-pressed")).toBe("true")
    expect(button.getAttribute("title")).toBe("New tab")
  })

  test("a chip is mono for ids and sans for words", () => {
    const view = render(
      <>
        <Chip>main</Chip>
        <Chip tone="amber" mono={false}>needs you</Chip>
      </>,
    )
    expect(view.getByText("main").className).toContain("font-mono")
    const word = view.getByText("needs you")
    expect(word.className).toContain("font-sans")
    expect(word.getAttribute("data-tone")).toBe("amber")
  })
})

describe("menus and the palette", () => {
  test("a menu item runs its verb; Kill wears red; a disabled item stays put", () => {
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
    expect(view.getByRole("menuitem", { name: "Kill" }).className).toContain("text-red")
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
    fireEvent.input(view.getByRole("textbox", { name: "Jump to" }), {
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
    view.rerender(<OptionCard letter="B" title="Emit + deliver" body="~3 days" faded />)
    expect(view.getByRole("radio", { name: /Emit \+ deliver/ }).className).toContain(
      "opacity-60",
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
