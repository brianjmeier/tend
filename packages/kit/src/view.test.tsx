/**
 * The view runtime, tested the way a view meets it: the pieces that land
 * in the shell's title slot, the selection's gestures, the switch's state
 * language. Carried over from tend-ui.test when tend/ui left (slice 6).
 */

import "../../renderer/test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react"
import { useState, type ReactNode } from "react"

import type { TendBoardContext } from "../../protocol/src/client"
import { RegionActions, RegionIntake, Switch, TendViewProvider, useSelection } from "./index"

afterEach(cleanup)

const aContext = (overrides: Partial<TendBoardContext> = {}): TendBoardContext => ({
  id: "workers",
  title: "Workers",
  updatedRevision: 0,
  draw: null,
  view: null,
  pendingVersion: null,
  sessions: [],
  frame: null,
  ...overrides,
})

const aSession = (id: string): TendBoardContext["sessions"][number] => ({
  id,
  displayName: id,
  alive: true,
  machine: "local",
  terminal: "zellij",
  mail: { revision: 0, count: 0 },
  card: { context: null, agent: null },
})

/** A region with the shell's title slot lent, the way ContextPage lends it. */
function WithSlot({ children, addsSessions = true }: { readonly children: ReactNode; readonly addsSessions?: boolean }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  return (
    <TendViewProvider runtime={{ context: aContext(), titleId: "context-title-0", titleActions: slot, addsSessions }}>
      <span data-title-actions-for="workers" ref={setSlot} />
      {children}
    </TendViewProvider>
  )
}

describe("the region's intake (h5, the page-3 card)", () => {
  test("a primary press in the title slot opens the intake; submit closes it on success and prints the refusal on failure", async () => {
    let answers: Array<() => Promise<unknown>> = []
    const view = render(
      <WithSlot>
        <RegionIntake label="New worker" submitLabel="Delegate" onSubmit={() => answers.shift()!()}>
          <input aria-label="Goal" />
        </RegionIntake>
      </WithSlot>,
    )
    const press = view.getByRole("button", { name: "New worker" })
    expect(press.closest("[data-title-actions-for]")).not.toBeNull()
    fireEvent.click(press)
    expect(view.getByRole("textbox", { name: "Goal" })).toBeDefined()

    answers = [() => Promise.reject(new Error("No such repository."))]
    fireEvent.click(view.getByRole("button", { name: "Delegate" }))
    await waitFor(() => expect(view.getByText("No such repository.")).toBeDefined())

    answers = [() => Promise.resolve({})]
    fireEvent.click(view.getByRole("button", { name: "Delegate" }))
    await waitFor(() => expect(view.queryByRole("textbox", { name: "Goal" })).toBeNull())
  })

  test("closes as soon as a session of the context arrives, long before the action answers (ledger 124)", async () => {
    /* The context answers when the seat is ready; the row is on the board
       first. A submit that never resolves stands for that minute. */
    function Standing() {
      const [sessions, setSessions] = useState<TendBoardContext["sessions"]>([])
      const [slot, setSlot] = useState<HTMLElement | null>(null)
      return (
        <TendViewProvider runtime={{ context: aContext({ sessions }), titleId: "context-title-0", titleActions: slot, addsSessions: true }}>
          <span data-title-actions-for="workers" ref={setSlot} />
          <button type="button" onClick={() => setSessions([aSession("w-1")])}>
            Land
          </button>
          <RegionIntake label="New worker" submitLabel="Delegate" onSubmit={() => new Promise(() => {})}>
            <input aria-label="Goal" />
          </RegionIntake>
        </TendViewProvider>
      )
    }
    const view = render(<Standing />)
    fireEvent.click(view.getByRole("button", { name: "New worker" }))
    fireEvent.click(view.getByRole("button", { name: "Delegate" }))
    expect(view.getByRole("textbox", { name: "Goal" })).toBeDefined()

    fireEvent.click(view.getByRole("button", { name: "Land" }))
    await waitFor(() => expect(view.queryByRole("textbox", { name: "Goal" })).toBeNull())
    /* The + stands ready again: nothing is left pending on the press. */
    expect(view.getByRole("button", { name: "New worker" })).toBeDefined()
  })

  test("a refused dispatch still prints its refusal, even after an arrival closed the card (ledger 124)", async () => {
    let refuse: ((failure: unknown) => void) | undefined
    function Standing() {
      const [sessions, setSessions] = useState<TendBoardContext["sessions"]>([])
      const [slot, setSlot] = useState<HTMLElement | null>(null)
      return (
        <TendViewProvider runtime={{ context: aContext({ sessions }), titleId: "context-title-0", titleActions: slot, addsSessions: true }}>
          <span data-title-actions-for="workers" ref={setSlot} />
          <button type="button" onClick={() => setSessions([aSession("w-1")])}>
            Land
          </button>
          <RegionIntake
            label="New worker"
            submitLabel="Delegate"
            onSubmit={() => new Promise((_resolve, reject) => {
              refuse = reject
            })}
          >
            <input aria-label="Goal" />
          </RegionIntake>
        </TendViewProvider>
      )
    }
    const view = render(<Standing />)
    fireEvent.click(view.getByRole("button", { name: "New worker" }))
    fireEvent.click(view.getByRole("button", { name: "Delegate" }))
    fireEvent.click(view.getByRole("button", { name: "Land" }))
    await waitFor(() => expect(view.queryByRole("textbox", { name: "Goal" })).toBeNull())

    refuse!(new Error("No such repository."))
    await waitFor(() => expect(view.getByText("No such repository.")).toBeDefined())
  })

  test("renders nothing where the shell lends no slot, or where the region adds nothing", () => {
    const bare = render(
      <TendViewProvider runtime={{ context: aContext(), titleId: "context-title-0" }}>
        <RegionIntake label="New worker" submitLabel="Delegate" onSubmit={() => Promise.resolve()}>
          <input aria-label="Goal" />
        </RegionIntake>
      </TendViewProvider>,
    )
    expect(bare.queryByRole("button")).toBeNull()
    cleanup()
    const listing = render(
      <WithSlot addsSessions={false}>
        <RegionIntake label="New worker" submitLabel="Delegate" onSubmit={() => Promise.resolve()}>
          <input aria-label="Goal" />
        </RegionIntake>
      </WithSlot>,
    )
    expect(listing.queryByRole("button", { name: "New worker" })).toBeNull()
  })
})

describe("the region's actions", () => {
  test("land in the title slot, in one row, and press through", () => {
    let pressed = 0
    const view = render(
      <WithSlot>
        <RegionActions>
          <button type="button" onClick={() => (pressed += 1)}>
            Refresh
          </button>
        </RegionActions>
      </WithSlot>,
    )
    const button = view.getByRole("button", { name: "Refresh" })
    expect(button.closest("[data-region-actions]")).not.toBeNull()
    expect(button.closest("[data-title-actions-for]")).not.toBeNull()
    button.click()
    expect(pressed).toBe(1)
  })

  test("render nothing without a slot", () => {
    const view = render(
      <TendViewProvider runtime={{ context: aContext(), titleId: "context-title-0" }}>
        <RegionActions>
          <button type="button">Refresh</button>
        </RegionActions>
      </TendViewProvider>,
    )
    expect(view.queryByRole("button", { name: "Refresh" })).toBeNull()
  })
})

function Picker({ order }: { readonly order: readonly string[] }) {
  const selection = useSelection(order)
  return (
    <div data-picker="" data-selected={[...selection.keys].sort().join(" ")} tabIndex={0} onKeyDown={(event) => selection.onKeyDown(event)}>
      {order.map((key) => (
        <button
          key={key}
          type="button"
          aria-pressed={selection.has(key)}
          onClick={(event) => selection.pick(key, { extend: event.metaKey || event.ctrlKey, range: event.shiftKey })}
        >
          {key}
        </button>
      ))}
      <button type="button" onClick={() => selection.all()}>
        all
      </button>
      <button type="button" onClick={() => selection.none()}>
        none
      </button>
    </div>
  )
}

describe("useSelection", () => {
  const selected = (view: ReturnType<typeof render>) => view.container.querySelector("[data-picker]")!.getAttribute("data-selected")

  test("a plain press picks one; ⌘ toggles; ⇧ spans from the anchor", () => {
    const view = render(<Picker order={["f0", "f1", "f2", "f3"]} />)
    fireEvent.click(view.getByRole("button", { name: "f1" }))
    expect(selected(view)).toBe("f1")
    expect(view.getByRole("button", { name: "f1" }).getAttribute("aria-pressed")).toBe("true")
    fireEvent.click(view.getByRole("button", { name: "f3" }), { metaKey: true })
    expect(selected(view)).toBe("f1 f3")
    fireEvent.click(view.getByRole("button", { name: "f3" }), { ctrlKey: true })
    expect(selected(view)).toBe("f1")
    /* The anchor is f3 (the last ⌘ press), so ⇧ on f0 spans f0..f3. */
    fireEvent.click(view.getByRole("button", { name: "f0" }), { shiftKey: true })
    expect(selected(view)).toBe("f0 f1 f2 f3")
    fireEvent.click(view.getByRole("button", { name: "f2" }))
    expect(selected(view)).toBe("f2")
  })

  test("all and none, by press and by key; Esc on nothing is left for the shell", () => {
    const view = render(<Picker order={["f0", "f1", "f2"]} />)
    const picker = view.container.querySelector("[data-picker]")!
    fireEvent.click(view.getByRole("button", { name: "all" }))
    expect(selected(view)).toBe("f0 f1 f2")
    fireEvent.click(view.getByRole("button", { name: "none" }))
    expect(selected(view)).toBe("")
    expect(fireEvent.keyDown(picker, { key: "Escape" })).toBe(true)
    expect(fireEvent.keyDown(picker, { key: "a", metaKey: true })).toBe(false)
    expect(selected(view)).toBe("f0 f1 f2")
    expect(fireEvent.keyDown(picker, { key: "Escape" })).toBe(false)
    expect(selected(view)).toBe("")
  })

  test("keys that leave the order leave the selection", () => {
    const view = render(<Picker order={["f0", "f1", "f2"]} />)
    fireEvent.click(view.getByRole("button", { name: "all" }))
    view.rerender(<Picker order={["f0", "f2"]} />)
    expect(selected(view)).toBe("f0 f2")
    fireEvent.click(view.getByRole("button", { name: "f2" }), { shiftKey: true })
    expect(selected(view)).toBe("f0 f2")
  })
})

describe("the kit's switch", () => {
  test("says its state, flips to the other one, and is inert without a flip", () => {
    const flips: boolean[] = []
    const view = render(<Switch label="Reviewing" on={false} onFlip={(on) => flips.push(on)} />)
    const control = view.getByRole("switch", { name: "Reviewing" })
    expect(control.getAttribute("aria-checked")).toBe("false")
    control.click()
    expect(flips).toEqual([true])

    const inert = render(<Switch label="Fixing" on />)
    const still = inert.getByRole("switch", { name: "Fixing" })
    expect(still.getAttribute("aria-checked")).toBe("true")
    expect((still as HTMLButtonElement).disabled).toBe(true)
  })

  test("keeps its last state and puts its busy leaf inside the fixed-width track", () => {
    const view = render(<Switch label="Fixing" on busy onFlip={() => {}} />)
    const control = view.getByRole("switch", { name: "Fixing" })
    expect(control.getAttribute("aria-checked")).toBe("true")
    expect(control.getAttribute("aria-busy")).toBe("true")
    expect((control as HTMLButtonElement).disabled).toBe(true)
    expect(control.querySelector("[data-loader] svg")).not.toBeNull()
  })

  test("the off knob wears line-strong in dark, paper in light; the on knob is paper on the accent track (PR design ruling 27)", () => {
    const off = render(<Switch label="Reviewing" on={false} onFlip={() => {}} />)
    const offKnob = off.getByRole("switch", { name: "Reviewing" }).firstElementChild as HTMLElement
    expect(offKnob.className).toContain("bg-paper")
    expect(offKnob.className).toContain("dark:bg-line-strong")
    cleanup()
    const on = render(<Switch label="Reviewing" on onFlip={() => {}} />)
    const onKnob = on.getByRole("switch", { name: "Reviewing" }).firstElementChild as HTMLElement
    expect(onKnob.className).toContain("bg-paper")
    expect(onKnob.className).not.toContain("dark:")
  })

  test("wears the mono fact on its word by default, and a caller's voice when given one", () => {
    const plain = render(<Switch label="Reviewing" on onFlip={() => {}} />)
    expect(plain.getByText("Reviewing").className).toBe("type-mono-fact text-muted")
    cleanup()

    const flips: boolean[] = []
    const view = render(
      <Switch label="Allow connections" labelClassName="font-sans text-ui text-ink" on={false} onFlip={(on) => flips.push(on)} />,
    )
    const word = view.getByText("Allow connections")
    expect(word.className).toBe("font-sans text-ui text-ink")
    /* The voice is the word's alone: the control keeps its name, sits in
       the same label, and still flips. */
    const control = view.getByRole("switch", { name: "Allow connections" })
    expect(word.closest("label")?.contains(control)).toBe(true)
    expect(control.getAttribute("aria-checked")).toBe("false")
    control.click()
    expect(flips).toEqual([true])
  })

  test("a styled word changes nothing about busy or inert", () => {
    const busy = render(<Switch label="Allow connections" labelClassName="font-sans text-ui" on busy onFlip={() => {}} />)
    const held = busy.getByRole("switch", { name: "Allow connections" })
    expect(held.getAttribute("aria-busy")).toBe("true")
    expect((held as HTMLButtonElement).disabled).toBe(true)
    expect(held.querySelector("[data-loader] svg")).not.toBeNull()
    cleanup()

    const inert = render(<Switch label="Allow connections" labelClassName="font-sans text-ui" on={false} />)
    const still = inert.getByRole("switch", { name: "Allow connections" })
    expect(still.getAttribute("aria-checked")).toBe("false")
    expect((still as HTMLButtonElement).disabled).toBe(true)
  })
})
