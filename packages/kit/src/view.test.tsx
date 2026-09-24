/**
 * The view runtime, tested the way a view meets it: the pieces that land
 * in the shell's title slot, the selection's gestures, the switch's state
 * language. Carried over from tend-ui.test when tend/ui left (slice 6).
 */

import "../../renderer/test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react"
import { useState, type ReactNode } from "react"

import type { TendBoardStation } from "../../protocol/src/client"
import type { ConversationProgram } from "../../tend/src/handle"
import { RegionActions, RegionIntake, Switch, TendViewProvider, useSelection, type RegionStart } from "./index"

const realMatchMedia = window.matchMedia

afterEach(() => {
  cleanup()
  window.matchMedia = realMatchMedia
})

const aContext = (overrides: Partial<TendBoardStation> = {}): TendBoardStation => ({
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

const aSession = (id: string): TendBoardStation["sessions"][number] => ({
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
      const [sessions, setSessions] = useState<TendBoardStation["sessions"]>([])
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
      const [sessions, setSessions] = useState<TendBoardStation["sessions"]>([])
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
    expect(still.getAttribute("aria-disabled")).toBe("true")
  })

  test("keeps its last state and puts its busy leaf inside the fixed-width track", () => {
    const view = render(<Switch label="Fixing" on busy onFlip={() => {}} />)
    const control = view.getByRole("switch", { name: "Fixing" })
    expect(control.getAttribute("aria-checked")).toBe("true")
    expect(control.getAttribute("aria-busy")).toBe("true")
    expect(control.getAttribute("aria-disabled")).toBe("true")
    expect(control.querySelector("[data-loader] svg")).not.toBeNull()
  })

  test("switch knobs use the shared foreground role in both states", () => {
    const off = render(<Switch label="Reviewing" on={false} onFlip={() => {}} />)
    const offKnob = off.getByRole("switch", { name: "Reviewing" }).firstElementChild as HTMLElement
    expect(offKnob.className).toContain("bg-control-thumb")
    expect(offKnob.className).toContain("shadow-thumb")
    cleanup()
    const on = render(<Switch label="Reviewing" on onFlip={() => {}} />)
    const onKnob = on.getByRole("switch", { name: "Reviewing" }).firstElementChild as HTMLElement
    expect(onKnob.className).toContain("bg-control-thumb")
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
    expect(held.getAttribute("aria-disabled")).toBe("true")
    expect(held.querySelector("[data-loader] svg")).not.toBeNull()
    cleanup()

    const inert = render(<Switch label="Allow connections" labelClassName="font-sans text-ui" on={false} />)
    const still = inert.getByRole("switch", { name: "Allow connections" })
    expect(still.getAttribute("aria-checked")).toBe("false")
    expect(still.getAttribute("aria-disabled")).toBe("true")
  })
})

/* ————— the start picker (AG-03) ————— */

/** The station's catalog as `contexts.programs` answers it: the declared
 *  agent ready, one program missing with the daemon's sentence, one more
 *  installed. */
const CATALOG: readonly ConversationProgram[] = [
  { id: "pi", label: "Pi", state: "ready", available: true },
  { id: "codex", label: "Codex", state: "missing", available: false, reason: 'Codex is not installed: "codex" is not on the launch PATH.' },
  { id: "claude-code", label: "Claude Code", state: "installed", available: true },
]

/** A region whose context declares an agent: the runtime lends the picker
 *  its read and the binding, and records every binding it is handed. */
function WithStart({ children, bound }: { readonly children: ReactNode; readonly bound: Array<string | null> }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  const start: RegionStart = {
    agent: "pi",
    programs: async () => ({ currentProgram: "pi", programs: CATALOG }),
    bind: (program) => {
      bound.push(program)
    },
  }
  return (
    <TendViewProvider runtime={{ context: aContext({ agent: "pi" }), titleId: "context-title-0", titleActions: slot, addsSessions: true, start }}>
      <span data-title-actions-for="workers" ref={setSlot} />
      {children}
    </TendViewProvider>
  )
}

/** The phone: the screen hook reads `matchMedia`, so a phone-wide answer
 *  is a phone. Restored after each test. */
const phoneScreen = () => {
  window.matchMedia = ((query: string) => ({
    matches: query === "(max-width: 699px)",
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    onchange: null,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia
}

describe("the intake's provider picker (AG-03)", () => {
  test("wears the station's agent by its mark before any read, and a submit without a pick binds nothing", async () => {
    const bound: Array<string | null> = []
    const order: string[] = []
    const view = render(
      <WithStart bound={bound}>
        <RegionIntake
          label="New worker"
          submitLabel="Delegate"
          onSubmit={() => {
            order.push(`submit:${String(bound.at(-1))}`)
            return Promise.resolve({})
          }}
        >
          <input aria-label="Goal" />
        </RegionIntake>
      </WithStart>,
    )
    fireEvent.click(view.getByRole("button", { name: "New worker" }))
    expect(view.getByText("Program")).toBeDefined()
    /* Icon first (Brian, 2026-09-23): the trigger is the mark and a chevron;
       the name is its tooltip and accessible name only. */
    const trigger = view.getByRole("button", { name: "Provider: pi" })
    expect(trigger.getAttribute("title")).toBe("pi")
    expect(trigger.querySelector("[data-program-mark]")?.getAttribute("data-program-mark")).toBe("pi")
    expect(trigger.textContent).toBe("")
    fireEvent.click(view.getByRole("button", { name: "Delegate" }))
    await waitFor(() => expect(order).toEqual(["submit:null"]))
    expect(bound).toEqual([null, null])
  })

  test("lists the station's catalog with the unavailable program blocked and its reason visible; a pick rides the submit's dispatches and is forgotten with the card", async () => {
    const bound: Array<string | null> = []
    const order: string[] = []
    let submit: () => Promise<unknown> = () => Promise.resolve({})
    const view = render(
      <WithStart bound={bound}>
        <RegionIntake label="New worker" submitLabel="Delegate" onSubmit={() => submit()}>
          <input aria-label="Goal" />
        </RegionIntake>
      </WithStart>,
    )
    fireEvent.click(view.getByRole("button", { name: "New worker" }))
    fireEvent.click(view.getByRole("button", { name: "Provider: pi" }))
    const menu = await view.findByRole("menu", { name: "Provider" })
    const rowNamed = (name: string) => view.getByRole("menuitemradio", { name })
    await waitFor(() => expect(rowNamed("Pi")).toBeDefined())
    expect(rowNamed("Pi").getAttribute("aria-checked")).toBe("true")
    expect(rowNamed("Codex").getAttribute("aria-disabled")).toBe("true")
    expect(menu.textContent).toContain('Codex is not installed: "codex" is not on the launch PATH.')
    expect(rowNamed("Claude Code").getAttribute("aria-disabled")).toBeNull()
    /* The read names the current program (its label, not its id); a
       blocked row is pressed and nothing changes. */
    expect(view.getByRole("button", { name: "Provider: Pi" })).toBeDefined()
    fireEvent.click(rowNamed("Codex"))
    expect(view.getByRole("menu", { name: "Provider" })).toBeDefined()
    expect(view.getByRole("button", { name: "Provider: Pi" })).toBeDefined()
    fireEvent.click(rowNamed("Claude Code"))
    expect(view.queryByRole("menu")).toBeNull()
    const picked = view.getByRole("button", { name: "Provider: Claude Code" })
    expect(picked.querySelector("[data-program-mark]")?.getAttribute("data-program-mark")).toBe("claude-code")
    /* The pick is bound before the view's submit runs and untied once it
       settles — a refusal unties it too, and keeps the pick on the open
       card. */
    submit = () => {
      order.push(`submit:${String(bound.at(-1))}`)
      return Promise.reject(new Error("The clone is busy."))
    }
    fireEvent.click(view.getByRole("button", { name: "Delegate" }))
    await waitFor(() => expect(view.getByText("The clone is busy.")).toBeDefined())
    expect(order).toEqual(["submit:claude-code"])
    expect(bound).toEqual(["claude-code", null])
    expect(view.getByRole("button", { name: "Provider: Claude Code" })).toBeDefined()
    submit = () => {
      order.push(`submit:${String(bound.at(-1))}`)
      return Promise.resolve({})
    }
    fireEvent.click(view.getByRole("button", { name: "Delegate" }))
    await waitFor(() => expect(view.queryByRole("dialog")).toBeNull())
    expect(order).toEqual(["submit:claude-code", "submit:claude-code"])
    expect(bound).toEqual(["claude-code", null, "claude-code", null])
    /* The next intake starts on the station's agent again. */
    fireEvent.click(view.getByRole("button", { name: "New worker" }))
    expect(view.getByRole("button", { name: "Provider: pi" })).toBeDefined()
  })

  test("a context declaring no agent gets no picker", () => {
    const view = render(
      <WithSlot>
        <RegionIntake label="Open shell" submitLabel="Open shell" onSubmit={() => Promise.resolve({})}>
          <input aria-label="Machine" />
        </RegionIntake>
      </WithSlot>,
    )
    fireEvent.click(view.getByRole("button", { name: "Open shell" }))
    expect(view.getByRole("dialog", { name: "Open shell" })).toBeDefined()
    expect(view.queryByText("Program")).toBeNull()
    expect(view.queryByRole("button", { name: /^Provider:/ })).toBeNull()
  })

  test("on the phone the picker is a row of the intake screen, the same trigger and the same rows", async () => {
    phoneScreen()
    const bound: Array<string | null> = []
    const view = render(
      <WithStart bound={bound}>
        <RegionIntake label="New worker" submitLabel="Delegate" onSubmit={() => Promise.resolve({})}>
          <input aria-label="Goal" />
        </RegionIntake>
      </WithStart>,
    )
    fireEvent.click(view.getByRole("button", { name: "New worker" }))
    const screen = view.getByRole("dialog", { name: "New worker" })
    expect(screen.hasAttribute("data-intake-screen")).toBe(true)
    expect(view.getByText("Program")).toBeDefined()
    fireEvent.click(view.getByRole("button", { name: "Provider: pi" }))
    await waitFor(() => expect(view.getByRole("menuitemradio", { name: "Codex" }).getAttribute("aria-disabled")).toBe("true"))
    fireEvent.click(view.getByRole("menuitemradio", { name: "Claude Code" }))
    expect(view.getByRole("button", { name: "Provider: Claude Code" })).toBeDefined()
    fireEvent.click(view.getByRole("button", { name: "Delegate" }))
    await waitFor(() => expect(bound).toEqual(["claude-code", null]))
  })
})
