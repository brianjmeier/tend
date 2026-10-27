
import "../../renderer/test-support/test-dom"
import { openMenu, setScreenWidth } from "../../renderer/test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor, within } from "../../renderer/test-support/render"

import { renderOnClock } from "../test-support/render-on-clock"
import { ContextMenu, MenuButton, Suggestion, menuGroups, type MenuEntry } from "./index"
import { SUGGESTION_LEAVE_MS } from "./overlays"

const realMatchMedia = window.matchMedia

afterEach(() => {
  cleanup()
  window.matchMedia = realMatchMedia
  setScreenWidth(1440)
})

const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))

const suggestionOf = (onPress: () => void, onDismiss: () => void) => {
  const { view, advance } = renderOnClock(
    <Suggestion action={{ label: "Draft all", icon: "git", onPress }} onDismiss={onDismiss}>
      Draft the 2 PRs stacked on #3394 too?
    </Suggestion>,
  )
  return Object.assign(view, { pass: advance })
}

const reducedMotion = () => {
  window.matchMedia = ((query: string) => ({
    matches: query.includes("reduce"),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    onchange: null,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia
}

describe("a suggestion", () => {
  test("says the sentence and offers the one press with its glyph; the press runs it at once and the card leaves, the x leaves the same way", () => {
    let pressed = 0
    let dismissed = 0
    const view = suggestionOf(() => { pressed += 1 }, () => { dismissed += 1 })
    const status = view.getByRole("status")
    expect(status.textContent).toContain("Draft the 2 PRs stacked on #3394 too?")
    const press = view.getByRole("button", { name: "Draft all" })
    expect(press.querySelector("svg")).not.toBeNull()
    fireEvent.click(press)
    expect([pressed, dismissed]).toEqual([1, 0])
    expect(status.getAttribute("data-phase")).toBe("leaving")
    view.pass(SUGGESTION_LEAVE_MS)
    expect([pressed, dismissed]).toEqual([1, 1])
    cleanup()
    const again = suggestionOf(() => { pressed += 1 }, () => { dismissed += 1 })
    fireEvent.click(again.getByRole("button", { name: "Dismiss" }))
    expect(again.getByRole("status").getAttribute("data-phase")).toBe("leaving")
    expect([pressed, dismissed]).toEqual([1, 1])
    again.pass(SUGGESTION_LEAVE_MS)
    expect([pressed, dismissed]).toEqual([1, 2])
  })

  test("leaves by itself once its ttl has run, and not a moment before — the slide out is the last slice of the stand", () => {
    let dismissed = 0
    const view = suggestionOf(() => {}, () => { dismissed += 1 })
    view.pass(8_000 - SUGGESTION_LEAVE_MS - 1)
    expect(view.getByRole("status").getAttribute("data-phase")).toBe("standing")
    view.pass(1)
    expect(view.getByRole("status").getAttribute("data-phase")).toBe("leaving")
    view.pass(SUGGESTION_LEAVE_MS - 1)
    expect(dismissed).toBe(0)
    view.pass(1)
    expect(dismissed).toBe(1)
  })

  test("stays while the pointer is over it, and the clock starts over once the pointer leaves", () => {
    let dismissed = 0
    const view = suggestionOf(() => {}, () => { dismissed += 1 })
    view.pass(5_000)
    fireEvent.mouseEnter(view.getByRole("status"))
    view.pass(20_000)
    expect(dismissed).toBe(0)
    fireEvent.mouseLeave(view.getByRole("status"))
    view.pass(7_999)
    expect(dismissed).toBe(0)
    view.pass(1)
    expect(dismissed).toBe(1)
  })

  test("the hairline along its foot shrinks over the stand with no number, holds still under the pointer, and starts over full once the pointer leaves", () => {
    const view = suggestionOf(() => {}, () => {})
    const status = view.getByRole("status")
    const bar = () => within(status).getByRole("progressbar", { name: "Time left" })
    expect(bar().getAttribute("data-time-left")).toBe("running")
    expect(bar().style.animationDuration).toBe(`${8_000 - SUGGESTION_LEAVE_MS}ms`)
    expect(status.textContent).not.toMatch(/\d+\s*s\b/)
    view.pass(3_000)
    fireEvent.mouseEnter(status)
    expect(bar().getAttribute("data-time-left")).toBe("paused")
    const held = bar()
    view.pass(1_000)
    fireEvent.mouseLeave(status)
    expect(bar().getAttribute("data-time-left")).toBe("running")
    expect(bar()).not.toBe(held)
    expect(bar().style.animationDelay).toBe("0ms")
  })

  test("with no ttl it stands until pressed or dismissed, and draws no hairline", () => {
    let dismissed = 0
    const { view, advance } = renderOnClock(
      <Suggestion ttl={null} action={{ label: "Open", icon: "external", onPress: () => {} }} onDismiss={() => { dismissed += 1 }}>
        A worker is blocked on you
      </Suggestion>,
    )
    advance(24 * 60 * 60 * 1000)
    expect(view.getByRole("status").getAttribute("data-phase")).toBe("standing")
    expect(within(view.getByRole("status")).queryByRole("progressbar")).toBeNull()
    fireEvent.click(view.getByRole("button", { name: "Dismiss" }))
    advance(SUGGESTION_LEAVE_MS)
    expect(dismissed).toBe(1)
  })

  test("a card that stays on its press runs the press and keeps standing; its x wears the caller's word and still lets go", () => {
    let pressed = 0
    let dismissed = 0
    const { view, advance } = renderOnClock(
      <Suggestion ttl={null} staysOnPress dismissLabel="Clear" action={{ label: "Open", icon: "external", onPress: () => { pressed += 1 } }} onDismiss={() => { dismissed += 1 }}>
        A worker is blocked on you
      </Suggestion>,
    )
    fireEvent.click(view.getByRole("button", { name: "Open" }))
    advance(SUGGESTION_LEAVE_MS)
    expect(pressed).toBe(1)
    expect(dismissed).toBe(0)
    expect(view.getByRole("status").getAttribute("data-phase")).toBe("standing")
    fireEvent.click(view.getByRole("button", { name: "Clear" }))
    advance(SUGGESTION_LEAVE_MS)
    expect(dismissed).toBe(1)
  })

  test("at rest it stands in its container's flow, so several can stack", () => {
    const { view } = renderOnClock(
      <Suggestion rest action={{ label: "Open", icon: "external", onPress: () => {} }} onDismiss={() => {}}>
        Landed
      </Suggestion>,
    )
    expect(view.getByRole("status").className).not.toContain("fixed")
  })

  test("under reduced motion nothing slides: the card stands at once and the x dismisses at once", () => {
    reducedMotion()
    let dismissed = 0
    const view = suggestionOf(() => {}, () => { dismissed += 1 })
    expect(view.getByRole("status").getAttribute("data-phase")).toBe("standing")
    fireEvent.click(view.getByRole("button", { name: "Dismiss" }))
    expect(dismissed).toBe(1)
  })
})

const openFrom = async (trigger: HTMLElement): Promise<void> => {
  await act(async () => {
    openMenu(trigger)
    await frame()
  })
}

describe("a menu button", () => {
  test("opens from the ⋯, states the popup's name, and reads its rows around a rule", async () => {
    const seen: boolean[] = []
    const items = menuGroups([{ label: "Mute" }], [{ label: "Open on GitHub" }])
    const view = render(
      <MenuButton items={items} label="More on #3473" menuLabel="Pull request actions" onOpenChange={(next: boolean) => { seen.push(next) }} />,
    )
    const trigger = view.getByRole("button", { name: "More on #3473" })
    expect(trigger.getAttribute("aria-expanded")).toBe("false")
    await openFrom(trigger)
    expect(trigger.getAttribute("aria-expanded")).toBe("true")
    expect(trigger.className).toContain("bg-selected")
    const menu = view.getByRole("menu", { name: "Pull request actions" })
    const rows = within(menu).getAllByRole("menuitem")
    expect(rows.map((row) => row.querySelector("span")?.textContent)).toEqual(["Mute", "Open on GitHub"])
    const separators = within(menu).getAllByRole("separator")
    expect(separators).toHaveLength(1)
    expect(rows as HTMLElement[]).not.toContain(separators[0])
    expect(seen).toContain(true)
  })

  test("walks the rows with the arrows, runs the row Enter lands on, and hands focus back", async () => {
    let ran = 0
    const items: MenuEntry[] = [{ label: "Mute" }, { label: "Open on GitHub", onSelect: () => { ran += 1 } }]
    const view = render(<MenuButton items={items} label="More on #3473" menuLabel="Pull request actions" />)
    const trigger = view.getByRole("button", { name: "More on #3473" })
    await openFrom(trigger)
    const rows = within(view.getByRole("menu", { name: "Pull request actions" })).getAllByRole("menuitem")
    expect(document.activeElement).toBe(rows[0]!)
    expect(rows[0]!.getAttribute("data-highlighted")).not.toBeNull()
    await act(async () => {
      fireEvent.keyDown(document.activeElement ?? document, { key: "ArrowDown" })
      await frame()
    })
    expect(document.activeElement).toBe(rows[1]!)
    expect(rows[1]!.getAttribute("data-highlighted")).not.toBeNull()
    await act(async () => {
      fireEvent.keyDown(document.activeElement ?? document, { key: "Enter" })
      await frame()
    })
    expect(ran).toBe(1)
    expect(view.queryByRole("menu")).toBeNull()
    await waitFor(() => expect(document.activeElement).toBe(trigger))
  })

  test("Escape closes it and hands focus back", async () => {
    const seen: boolean[] = []
    const items: MenuEntry[] = [{ label: "Mute" }]
    const view = render(
      <MenuButton items={items} label="More on #3473" menuLabel="Pull request actions" onOpenChange={(next: boolean) => { seen.push(next) }} />,
    )
    const trigger = view.getByRole("button", { name: "More on #3473" })
    await openFrom(trigger)
    await act(async () => {
      fireEvent.keyDown(document.activeElement ?? document, { key: "Escape" })
      await frame()
    })
    expect(view.queryByRole("menu")).toBeNull()
    await waitFor(() => expect(document.activeElement).toBe(trigger))
    expect(seen).toContain(false)
  })

  test("a disabled row wears its reason and Enter runs nothing", async () => {
    let ran = 0
    const items: MenuEntry[] = [{ label: "Delete", disabled: true, title: "It is protected", onSelect: () => { ran += 1 } }]
    const view = render(<MenuButton items={items} label="More on #3473" menuLabel="Pull request actions" />)
    const trigger = view.getByRole("button", { name: "More on #3473" })
    await openFrom(trigger)
    const row = within(view.getByRole("menu", { name: "Pull request actions" })).getByRole("menuitem")
    expect(row.getAttribute("data-disabled")).not.toBeNull()
    expect(row.getAttribute("title")).toBe("It is protected")
    await act(async () => {
      fireEvent.keyDown(row, { key: "Enter" })
      await frame()
    })
    expect(ran).toBe(0)
  })

  test("a long label stays on one truncated line inside its h-7 row, with the full text on hover", async () => {
    const long = `Rebase onto ${"x".repeat(108)}`
    expect(long.length).toBe(120)
    const items: MenuEntry[] = [{ label: "Turn auto-merge on" }, { label: long }, { label: "Squash to one commit" }]
    const view = render(<MenuButton items={items} label="More on #3473" menuLabel="Pull request actions" />)
    await openFrom(view.getByRole("button", { name: "More on #3473" }))
    const rows = within(view.getByRole("menu", { name: "Pull request actions" })).getAllByRole("menuitem")
    const row = rows[1]!
    expect(row.getAttribute("title")).toBe(long)
    const words = within(row).getByText(long)
    expect(words.className.split(" ")).toEqual(expect.arrayContaining(["min-w-0", "flex-1", "truncate"]))
    for (const each of rows) expect(each.className.split(" ")).toContain("h-7")
    const [above, below] = [rows[0]!.getBoundingClientRect(), rows[2]!.getBoundingClientRect()]
    const box = row.getBoundingClientRect()
    expect(above.bottom <= box.top || box.bottom <= above.top || box.height === 0).toBe(true)
    expect(box.bottom <= below.top || below.bottom <= box.top || box.height === 0).toBe(true)
  })

  test("a switch row toggles in place and the menu stands", async () => {
    let toggles = 0
    const items: MenuEntry[] = [{ label: "Mute", switch: { on: false, onToggle: () => { toggles += 1 } } }]
    const view = render(<MenuButton items={items} label="More on #3473" menuLabel="Pull request actions" />)
    const trigger = view.getByRole("button", { name: "More on #3473" })
    await openFrom(trigger)
    const row = view.getByRole("menuitemcheckbox")
    expect(row.getAttribute("aria-checked")).toBe("false")
    await act(async () => {
      fireEvent.click(row)
      await frame()
    })
    expect(toggles).toBe(1)
    expect(view.queryByRole("menu")).not.toBeNull()
  })

  test("a choice row opens its options beside it, and choosing keeps the menu", async () => {
    let chosen = ""
    const items: MenuEntry[] = [
      {
        label: "Sort",
        choice: {
          value: "recent",
          options: [
            { value: "recent", label: "Recent" },
            { value: "old", label: "Oldest" },
          ],
          onChoose: (value: string) => { chosen = value },
        },
      },
    ]
    const view = render(<MenuButton items={items} label="More on #3473" menuLabel="Pull request actions" />)
    const trigger = view.getByRole("button", { name: "More on #3473" })
    await openFrom(trigger)
    const chooser = view.getByRole("menuitem", { name: /Sort/ })
    await act(async () => {
      fireEvent.mouseDown(chooser, { button: 0 })
      await frame()
      await frame()
    })
    const options = view.getAllByRole("menuitemradio")
    expect(options.map((option) => option.querySelector("span")?.textContent)).toEqual(["Recent", "Oldest"])
    await act(async () => {
      fireEvent.click(options[1]!)
      await frame()
    })
    expect(chosen).toBe("old")
    expect(view.getByRole("menu", { name: "Pull request actions" })).not.toBeNull()
  })

  test("a picks row checks several options in place and its verb takes every one picked, in the options' order; none picked, the verb is disabled", async () => {
    const taken: (readonly string[])[] = []
    const items: MenuEntry[] = [{
      label: "Start prep",
      picks: { options: [{ value: "deadlines", label: "Deadlines" }, { value: "billing", label: "Billing" }, { value: "relay", label: "Relay" }], verb: "Start with these", onPick: (values) => { taken.push(values) } },
    }]
    const view = render(<MenuButton items={items} label="More on grooming" menuLabel="Grooming actions" />)
    await openFrom(view.getByRole("button", { name: "More on grooming" }))
    await act(async () => {
      fireEvent.mouseDown(view.getByRole("menuitem", { name: /Start prep/ }), { button: 0 })
      await frame()
      await frame()
    })
    const verb = () => view.getByRole("menuitem", { name: /Start with these/ })
    expect(verb().getAttribute("aria-disabled") === "true" || verb().hasAttribute("data-disabled")).toBe(true)
    for (const name of ["Relay", "Deadlines"]) {
      await act(async () => {
        fireEvent.click(view.getByRole("menuitemcheckbox", { name }))
        await frame()
      })
    }
    expect(view.getByRole("menuitemcheckbox", { name: "Relay" }).getAttribute("aria-checked")).toBe("true")
    expect(view.getByRole("menuitem", { name: /Start prep/ }).textContent).toContain("2 picked")
    await act(async () => {
      fireEvent.click(verb())
      await frame()
    })
    expect(taken).toEqual([["deadlines", "relay"]])
  })

  test("stands without a backdrop over the page, so the outside press closes it", async () => {
    const view = render(
      <div>
        <MenuButton items={[{ label: "Mute" }]} label="More on #3473" menuLabel="Pull request actions" />
        <button>elsewhere</button>
      </div>,
    )
    const trigger = view.getByRole("button", { name: "More on #3473" })
    await openFrom(trigger)
    expect(document.body.querySelector('[data-base-ui-inert][role="presentation"]')).toBeNull()
    await act(async () => {
      fireEvent.pointerDown(view.getByRole("button", { name: "elsewhere" }), { pointerType: "mouse", button: 0 })
      await frame()
      await frame()
    })
    expect(view.queryByRole("menu")).toBeNull()
  })

  test("a press word stands beside the glyph and opens the same menu", async () => {
    const view = render(<MenuButton items={[{ label: "Mute" }]} label="Group by" menuLabel="Pull request actions" press={{ word: "By folder" }} />)
    const trigger = view.getByRole("button", { name: "Group by" })
    expect(trigger.textContent).toContain("By folder")
    expect(trigger.querySelector("svg")).not.toBeNull()
    await openFrom(trigger)
    expect(view.getByRole("menu", { name: "Pull request actions" })).not.toBeNull()
  })

  test("a busy trigger says so", () => {
    const view = render(<MenuButton items={[{ label: "Mute" }]} label="More on #3473" busy />)
    expect(view.getByRole("button", { name: "More on #3473" }).getAttribute("aria-busy")).toBe("true")
  })

  test("on the phone the menu is the sheet, and its scrim, keys and focus are the kit's", async () => {
    setScreenWidth(390)
    const items: MenuEntry[] = [
      { label: "Mute", onSelect: () => {} },
      { label: "Open on GitHub", onSelect: () => {} },
    ]
    const view = render(<MenuButton items={items} label="#3473" />)
    const trigger = view.getByRole("button", { name: "#3473" })
    trigger.focus()
    await act(async () => {
      fireEvent.click(trigger)
      await frame()
    })
    const sheet = document.body.querySelector('[data-menu-sheet][aria-label="#3473"]')
    expect(sheet).not.toBeNull()
    expect(sheet?.querySelector("kbd")).toBeNull()
    await act(async () => {
      fireEvent.pointerDown(document.body.querySelector("[data-scrim]")!, { pointerType: "mouse", button: 0 })
      await frame()
    })
    expect(document.body.querySelector("[data-menu-sheet]")).toBeNull()
    trigger.focus()
    await act(async () => {
      fireEvent.click(trigger)
      await frame()
    })
    expect(document.body.querySelector("[data-menu-sheet]")).not.toBeNull()
    await act(async () => {
      fireEvent.keyDown(document.activeElement ?? document, { key: "Escape" })
      await frame()
    })
    expect(document.body.querySelector("[data-menu-sheet]")).toBeNull()
    await waitFor(() => expect(document.activeElement).toBe(trigger))
  })

  test("on the phone an ordinary row runs once and the sheet lets go, while a switch row keeps it standing", async () => {
    setScreenWidth(390)
    let ran = 0
    let toggles = 0
    const items: MenuEntry[] = [
      { label: "Mute", switch: { on: false, onToggle: () => { toggles += 1 } } },
      { label: "Open on GitHub", onSelect: () => { ran += 1 } },
    ]
    const view = render(<MenuButton items={items} label="#3473" />)
    const trigger = view.getByRole("button", { name: "#3473" })
    trigger.focus()
    await act(async () => {
      fireEvent.click(trigger)
      await frame()
    })
    await act(async () => {
      fireEvent.pointerDown(view.getByRole("menuitemcheckbox"), { pointerType: "touch", isPrimary: true })
      fireEvent.click(view.getByRole("menuitemcheckbox"))
      await frame()
    })
    expect(toggles).toBe(1)
    expect(document.body.querySelector("[data-menu-sheet]")).not.toBeNull()
    await act(async () => {
      fireEvent.pointerDown(view.getByRole("menuitem", { name: "Open on GitHub" }), { pointerType: "touch", isPrimary: true })
      fireEvent.click(view.getByRole("menuitem", { name: "Open on GitHub" }))
      await frame()
    })
    expect(ran).toBe(1)
    expect(document.body.querySelector("[data-menu-sheet]")).toBeNull()
  })
})

describe("a context menu", () => {
  test("stands at the point with its rows and lets go on Escape", async () => {
    let closes = 0
    const items: MenuEntry[] = [{ label: "Copy" }, { label: "Open" }]
    const view = render(<ContextMenu items={items} at={{ x: 40, y: 60 }} label="Context actions" onClose={() => { closes += 1 }} />)
    const menu = view.getByRole("menu", { name: "Context actions" })
    expect(document.body.contains(menu)).toBe(true)
    expect(within(menu).getAllByRole("menuitem").map((row) => row.querySelector("span")?.textContent)).toEqual(["Copy", "Open"])
    await act(async () => {
      fireEvent.keyDown(document.activeElement ?? document, { key: "Escape" })
      await frame()
    })
    expect(closes).toBe(1)
  })

  test("at null draws nothing", () => {
    const view = render(<ContextMenu items={[{ label: "Copy" }]} at={null} label="Context actions" onClose={() => {}} />)
    expect(view.queryByRole("menu")).toBeNull()
  })

  test("a row's press runs it, then lets go", async () => {
    const order: string[] = []
    const view = render(
      <ContextMenu
        items={[{ label: "Copy", onSelect: () => { order.push("select") } }]}
        at={{ x: 40, y: 60 }}
        label="Context actions"
        onClose={() => { order.push("close") }}
      />,
    )
    const row = view.getByRole("menuitem", { name: "Copy" })
    await act(async () => {
      fireEvent.click(row)
      await frame()
    })
    expect(order).toEqual(["select", "close"])
  })
})
