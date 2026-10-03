/**
 * The view runtime, tested the way a view meets it: the pieces that land
 * in the shell's title slot, the selection's gestures, the switch's state
 * language. Carried over from tend-ui.test when tend/ui left (slice 6).
 */

import "../../renderer/test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor, within } from "../../renderer/test-support/render"
import { useState, type ReactNode } from "react"

import type { TendBoardStation } from "../../protocol/src/client"
import type { ConversationProgram } from "../../tend/src/handle"
import { IntakeChoice, RegionActions, RegionIntake, Switch, TendViewProvider, useSelection, type RegionStart } from "./index"

const realMatchMedia = window.matchMedia

afterEach(() => {
  cleanup()
  window.matchMedia = realMatchMedia
})

const aStation = (overrides: Partial<TendBoardStation> = {}): TendBoardStation => ({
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
  card: { station: null, agent: null },
})

/** A region with the shell's title slot lent, the way StationPage lends it. */
function WithSlot({ children, addsSessions = true }: { readonly children: ReactNode; readonly addsSessions?: boolean }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  return (
    <TendViewProvider runtime={{ station: aStation(), titleId: "station-title-0", now: 0, titleActions: slot, addsSessions }}>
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

  test("closes as soon as a session of the station arrives, long before the action answers (ledger 124)", async () => {
    /* The station answers when the seat is ready; the row is on the board
       first. A submit that never resolves stands for that minute. */
    function Standing() {
      const [sessions, setSessions] = useState<TendBoardStation["sessions"]>([])
      const [slot, setSlot] = useState<HTMLElement | null>(null)
      return (
        <TendViewProvider runtime={{ station: aStation({ sessions }), titleId: "station-title-0", now: 0, titleActions: slot, addsSessions: true }}>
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
        <TendViewProvider runtime={{ station: aStation({ sessions }), titleId: "station-title-0", now: 0, titleActions: slot, addsSessions: true }}>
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
      <TendViewProvider runtime={{ station: aStation(), titleId: "station-title-0", now: 0 }}>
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
      <TendViewProvider runtime={{ station: aStation(), titleId: "station-title-0", now: 0 }}>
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

  test("over things only some of which are on, it reads mixed — neither on nor off — and its flip turns them all on", () => {
    const flips: boolean[] = []
    const view = render(<Switch label="" title="Act in other stations" on="mixed" onFlip={(on) => flips.push(on)} />)
    const control = view.getByRole("switch", { name: "Act in other stations" })
    expect(control.getAttribute("aria-checked")).toBe("mixed")
    expect(control.hasAttribute("data-mixed")).toBe(true)
    control.click()
    expect(flips).toEqual([true])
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

/** The station's catalog as `stations.programs` answers it: the declared
 *  agent ready, one program missing with the daemon's sentence, one more
 *  installed. */
const CATALOG: readonly ConversationProgram[] = [
  { id: "pi", label: "Pi", state: "ready", available: true },
  { id: "codex", label: "Codex", state: "missing", available: false, reason: 'Codex is not installed: "codex" is not on the launch PATH.' },
  { id: "claude-code", label: "Claude Code", state: "installed", available: true },
]

/** A region whose station declares an agent: the runtime lends the picker
 *  its read and the start's run, and records every program a run was
 *  handed, then `null` as the run returned. `agent` is the station's
 *  declared program as the snapshot names it. */
function WithStart({
  children,
  bound,
  agent = { program: "pi", label: "Pi" },
  programs = async () => ({ currentProgram: "pi", programs: CATALOG }),
}: {
  readonly children: ReactNode
  readonly bound: Array<string | null>
  readonly agent?: RegionStart["agent"]
  readonly programs?: RegionStart["programs"]
}) {
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  const start: RegionStart = {
    agent,
    programs,
    run: (program, submit) => {
      bound.push(program)
      try {
        return submit()
      } finally {
        bound.push(null)
      }
    },
  }
  return (
    <TendViewProvider
      runtime={{
        station: aStation({ agent: agent.program, ...(agent.label === undefined ? {} : { agentLabel: agent.label }), ...(agent.icon === undefined ? {} : { agentIcon: agent.icon }) }),
        titleId: "station-title-0",
        now: 0,
        titleActions: slot,
        addsSessions: true,
        start,
      }}
    >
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
  test("shows a pending read separately from an empty answer, then shows loaded programs", async () => {
    let answerFirst: (answer: { currentProgram: string; programs: readonly ConversationProgram[] }) => void = () => {}
    let reads = 0
    const programs: RegionStart["programs"] = () => {
      reads += 1
      if (reads === 1) return new Promise((resolve) => { answerFirst = resolve })
      return Promise.resolve({ currentProgram: "pi", programs: CATALOG })
    }
    const view = render(
      <WithStart bound={[]} programs={programs}>
        <RegionIntake label="New worker" submitLabel="Delegate" onSubmit={() => Promise.resolve({})}>
          <input aria-label="Goal" />
        </RegionIntake>
      </WithStart>,
    )
    fireEvent.click(view.getByRole("button", { name: "New worker" }))
    fireEvent.click(view.getByRole("button", { name: "Provider: Pi" }))
    expect(view.getByRole("menu", { name: "Provider" }).textContent).toContain("Loading programs…")
    expect(view.queryByText("No programs")).toBeNull()

    /* Even a null current id from a caller cannot stand in for read status. */
    await act(async () => { answerFirst({ currentProgram: null, programs: [] } as never) })
    expect(view.getByRole("menu", { name: "Provider" }).textContent).toContain("No programs")
    expect(view.queryByText("Loading programs…")).toBeNull()

    fireEvent.click(view.getByRole("button", { name: "Provider: Pi" }))
    fireEvent.click(view.getByRole("button", { name: "Provider: Pi" }))
    await waitFor(() => expect(view.getByRole("menuitemradio", { name: "Claude Code" })).toBeDefined())
    expect(view.queryByText("No programs")).toBeNull()
  })

  test("shows an initial catalog failure without calling it an empty catalog", async () => {
    const view = render(
      <WithStart bound={[]} programs={async () => { throw new Error("The machine is unreachable.") }}>
        <RegionIntake label="New worker" submitLabel="Delegate" onSubmit={() => Promise.resolve({})}>
          <input aria-label="Goal" />
        </RegionIntake>
      </WithStart>,
    )
    fireEvent.click(view.getByRole("button", { name: "New worker" }))
    fireEvent.click(view.getByRole("button", { name: "Provider: Pi" }))
    await waitFor(() => expect(view.getByRole("status").textContent).toBe("The machine is unreachable."))
    expect(view.queryByText("No programs")).toBeNull()
    expect(view.queryByText("Loading programs…")).toBeNull()
  })

  test("closing with the opener forgets the pick before the next intake", async () => {
    const bound: Array<string | null> = []
    const view = render(
      <WithStart bound={bound}>
        <RegionIntake label="New worker" submitLabel="Delegate" onSubmit={() => Promise.resolve({})}>
          <input aria-label="Goal" />
        </RegionIntake>
      </WithStart>,
    )
    fireEvent.click(view.getByRole("button", { name: "New worker" }))
    fireEvent.click(view.getByRole("button", { name: "Provider: Pi" }))
    fireEvent.click(await view.findByRole("menuitemradio", { name: "Claude Code" }))
    fireEvent.click(view.getByRole("button", { name: "New worker" }))
    expect(view.queryByRole("dialog", { name: "New worker" })).toBeNull()
    fireEvent.click(view.getByRole("button", { name: "New worker" }))
    expect(view.getByRole("button", { name: "Provider: Pi" })).toBeDefined()
    fireEvent.click(view.getByRole("button", { name: "Delegate" }))
    await waitFor(() => expect(bound).toEqual([null, null]))
  })

  test("an arriving session closes the pending intake and the next one defaults to the station agent", async () => {
    let land: (() => void) | undefined
    const bound: Array<string | null> = []
    function Standing() {
      const [sessions, setSessions] = useState<TendBoardStation["sessions"]>([])
      const [slot, setSlot] = useState<HTMLElement | null>(null)
      land = () => setSessions([aSession("w-1")])
      return (
        <TendViewProvider runtime={{
          station: aStation({ agent: "pi", agentLabel: "Pi", sessions }), titleId: "station-title-0", now: 0,
          titleActions: slot, addsSessions: true,
          start: {
            agent: { program: "pi", label: "Pi" },
            programs: async () => ({ currentProgram: "pi", programs: CATALOG }),
            run: (program, submit) => { bound.push(program); return submit() },
          },
        }}>
          <span data-title-actions-for="workers" ref={setSlot} />
          <RegionIntake label="New worker" submitLabel="Delegate" onSubmit={() => new Promise(() => {})}>
            <input aria-label="Goal" />
          </RegionIntake>
        </TendViewProvider>
      )
    }
    const view = render(<Standing />)
    fireEvent.click(view.getByRole("button", { name: "New worker" }))
    fireEvent.click(view.getByRole("button", { name: "Provider: Pi" }))
    fireEvent.click(await view.findByRole("menuitemradio", { name: "Claude Code" }))
    fireEvent.click(view.getByRole("button", { name: "Delegate" }))
    expect(bound).toEqual(["claude-code"])
    land?.()
    await waitFor(() => expect(view.queryByRole("dialog", { name: "New worker" })).toBeNull())
    fireEvent.click(view.getByRole("button", { name: "New worker" }))
    expect(view.getByRole("button", { name: "Provider: Pi" })).toBeDefined()
  })

  test("wears the station's agent by its mark, named by the snapshot before any read, and a submit without a pick runs on nothing", async () => {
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
    /* The field's word is the one the control and the menu answer to. */
    expect(view.getByText("Provider")).toBeDefined()
    expect(view.queryByText("Program")).toBeNull()
    /* Icon first (Brian, 2026-09-23): the trigger is the mark and a chevron;
       the program's full name — not its id — is its tooltip and accessible
       name, from the first paint, with nothing read. */
    const trigger = view.getByRole("button", { name: "Provider: Pi" })
    expect(trigger.getAttribute("title")).toBe("Pi")
    expect(trigger.querySelector("[data-program-mark]")?.getAttribute("data-program-mark")).toBe("pi")
    expect(trigger.textContent).toBe("")
    fireEvent.click(view.getByRole("button", { name: "Delegate" }))
    await waitFor(() => expect(order).toEqual(["submit:null"]))
    expect(bound).toEqual([null, null])
  })

  test("an authored agent wears its own mark and name from the snapshot, before the menu has ever opened", () => {
    const view = render(
      <WithStart bound={[]} agent={{ program: "acme-agent", label: "Acme agent", icon: "M12 3 L22 20 L2 20 Z" }}>
        <RegionIntake label="New chat" submitLabel="Start" onSubmit={() => Promise.resolve({})}>
          <input aria-label="Name" />
        </RegionIntake>
      </WithStart>,
    )
    fireEvent.click(view.getByRole("button", { name: "New chat" }))
    const trigger = view.getByRole("button", { name: "Provider: Acme agent" })
    expect(trigger.getAttribute("title")).toBe("Acme agent")
    const mark = trigger.querySelector("[data-program-mark]")!
    expect(mark.getAttribute("data-program-mark")).toBe("acme-agent")
    expect(mark.getAttribute("data-mark")).toBe("path")
    expect(mark.querySelector("path")?.getAttribute("d")).toBe("M12 3 L22 20 L2 20 Z")
  })

  test("lists the station's catalog with the unavailable program blocked and its reason visible; a pick rides the submit's own run and is forgotten with the card", async () => {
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
    fireEvent.click(view.getByRole("button", { name: "Provider: Pi" }))
    const menu = await view.findByRole("menu", { name: "Provider" })
    const rowNamed = (name: string) => view.getByRole("menuitemradio", { name })
    await waitFor(() => expect(rowNamed("Pi")).toBeDefined())
    expect(rowNamed("Pi").getAttribute("aria-checked")).toBe("true")
    expect(rowNamed("Codex").getAttribute("aria-disabled")).toBe("true")
    expect(menu.textContent).toContain('Codex is not installed: "codex" is not on the launch PATH.')
    expect(rowNamed("Claude Code").getAttribute("aria-disabled")).toBeNull()
    /* The read agrees with the snapshot's name; a blocked row is pressed
       and nothing changes. */
    expect(view.getByRole("button", { name: "Provider: Pi" })).toBeDefined()
    fireEvent.click(rowNamed("Codex"))
    expect(view.getByRole("menu", { name: "Provider" })).toBeDefined()
    expect(view.getByRole("button", { name: "Provider: Pi" })).toBeDefined()
    fireEvent.click(rowNamed("Claude Code"))
    expect(view.queryByRole("menu")).toBeNull()
    const picked = view.getByRole("button", { name: "Provider: Claude Code" })
    expect(picked.querySelector("[data-program-mark]")?.getAttribute("data-program-mark")).toBe("claude-code")
    /* The pick is bound for the view's submit's own run and no longer —
       a refusal keeps the pick on the open card. */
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
    expect(view.getByRole("button", { name: "Provider: Pi" })).toBeDefined()
  })

  test("a submit that throws instead of answering is a refusal, and its pick is untied as it returns", async () => {
    const bound: Array<string | null> = []
    const view = render(
      <WithStart bound={bound}>
        <RegionIntake
          label="New worker"
          submitLabel="Delegate"
          onSubmit={() => {
            throw new Error("The goal is empty.")
          }}
        >
          <input aria-label="Goal" />
        </RegionIntake>
      </WithStart>,
    )
    fireEvent.click(view.getByRole("button", { name: "New worker" }))
    fireEvent.click(view.getByRole("button", { name: "Provider: Pi" }))
    fireEvent.click(await view.findByRole("menuitemradio", { name: "Claude Code" }))
    fireEvent.click(view.getByRole("button", { name: "Delegate" }))
    await waitFor(() => expect(view.getByText("The goal is empty.")).toBeDefined())
    expect(bound).toEqual(["claude-code", null])
    /* The card stands, ready for another try. */
    expect(view.getByRole("button", { name: "Delegate" })).toBeDefined()
  })

  test("a pick or Esc hands focus back to the trigger, never to the body of the open intake", async () => {
    const view = render(
      <WithStart bound={[]}>
        <RegionIntake label="New worker" submitLabel="Delegate" onSubmit={() => Promise.resolve({})}>
          <input aria-label="Goal" />
        </RegionIntake>
      </WithStart>,
    )
    fireEvent.click(view.getByRole("button", { name: "New worker" }))
    const trigger = view.getByRole("button", { name: "Provider: Pi" })
    trigger.focus()
    fireEvent.click(trigger)
    const row = await view.findByRole("menuitemradio", { name: "Claude Code" })
    row.focus()
    fireEvent.click(row)
    expect(view.queryByRole("menu")).toBeNull()
    expect(document.activeElement).toBe(view.getByRole("button", { name: "Provider: Claude Code" }))

    const picked = view.getByRole("button", { name: "Provider: Claude Code" })
    fireEvent.click(picked)
    const pi = await view.findByRole("menuitemradio", { name: "Pi" })
    pi.focus()
    fireEvent.keyDown(pi, { key: "Escape" })
    expect(view.queryByRole("menu")).toBeNull()
    /* Esc closed the menu alone: the intake still stands. */
    expect(view.getByRole("dialog", { name: "New worker" })).toBeDefined()
    expect(document.activeElement).toBe(picked)
  })

  test("a station declaring no agent gets no picker", () => {
    const view = render(
      <WithSlot>
        <RegionIntake label="Open shell" submitLabel="Open shell" onSubmit={() => Promise.resolve({})}>
          <input aria-label="Machine" />
        </RegionIntake>
      </WithSlot>,
    )
    fireEvent.click(view.getByRole("button", { name: "Open shell" }))
    expect(view.getByRole("dialog", { name: "Open shell" })).toBeDefined()
    expect(view.queryByText("Provider")).toBeNull()
    expect(view.queryByRole("button", { name: /^Provider:/ })).toBeNull()
  })

  test("on the phone the picker is a whole row of the intake screen — the row is the press and its rows open as a bottom sheet, as the screen's other choice rows do — with the same trigger name and the same rows", async () => {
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
    /* The whole 44px line is the press, the field's word inside it, as
       every other choice row of the form (G6): no chip beside a dead label. */
    const trigger = view.getByRole("button", { name: "Provider: Pi" })
    expect(trigger.className).toContain("h-11")
    expect(trigger.className).toContain("flex-1")
    expect(trigger.textContent).toBe("Provider")
    expect(view.getByText("Provider").closest("button")).toBe(trigger as HTMLButtonElement)
    trigger.focus()
    fireEvent.click(trigger)
    /* The rows stand in a bottom sheet on the body (h7: every menu on the
       phone is one), never in a popover hung inside the screen's scrolling
       column: the same rows, the blocked one blocked with its reason, the
       current one checked. */
    const sheet = await waitFor(() => {
      const found = document.body.querySelector<HTMLElement>("[data-menu-sheet][aria-label='Provider']")
      if (found === null) throw new Error("no sheet")
      return found
    })
    expect(screen.contains(sheet)).toBe(false)
    expect(document.querySelector("[data-scrim]")).not.toBeNull()
    expect(within(screen).queryByRole("menu")).toBeNull()
    const rowNamed = (name: string) => within(sheet).getByRole("menuitemradio", { name })
    await waitFor(() => expect(rowNamed("Codex").getAttribute("aria-disabled")).toBe("true"))
    expect(rowNamed("Pi").getAttribute("aria-checked")).toBe("true")
    expect(sheet.textContent).toContain('Codex is not installed: "codex" is not on the launch PATH.')
    /* The sheet's rows are the phone's 48px rows. */
    expect(rowNamed("Pi").className).toContain("min-h-12")
    /* The scrim is outside the picker: a press on it closes the sheet and
       hands focus back to the row — and the sheet's scrim is the picker's
       alone, so the intake screen under it stands, the same screen. */
    fireEvent.pointerDown(document.querySelector("[data-scrim]")!)
    await waitFor(() => expect(document.body.querySelector("[data-menu-sheet]")).toBeNull())
    expect(view.getByRole("dialog", { name: "New worker" })).toBe(screen)
    expect(document.activeElement).toBe(trigger)
    /* A pick from the sheet is the pick, and closes it. */
    fireEvent.click(trigger)
    const claude = await waitFor(() => {
      const found = document.body.querySelector<HTMLElement>("[data-menu-sheet]")
      if (found === null) throw new Error("no sheet")
      return within(found).getByRole("menuitemradio", { name: "Claude Code" })
    })
    fireEvent.pointerDown(claude)
    fireEvent.click(claude)
    await waitFor(() => expect(document.body.querySelector("[data-menu-sheet]")).toBeNull())
    expect(view.getByRole("button", { name: "Provider: Claude Code" })).toBeDefined()
    /* The intake screen still stands behind the closed sheet. */
    expect(view.getByRole("dialog", { name: "New worker" })).toBeDefined()
    fireEvent.click(view.getByRole("button", { name: "Delegate" }))
    await waitFor(() => expect(bound).toEqual(["claude-code", null]))
  })

  test("on the phone a choice row's sheet and its scrim are that row's alone: a press on the scrim, or a choice from the sheet, leaves the intake screen standing", async () => {
    phoneScreen()
    const chosen: string[] = []
    const view = render(
      <WithStart bound={[]}>
        <RegionIntake label="New worker" submitLabel="Delegate" onSubmit={() => Promise.resolve({})}>
          <IntakeChoice
            value="main · fresh clone"
            options={[{ label: "main · fresh clone", value: "fresh" }, { label: "reuse spare", value: "spare" }]}
            onChoose={(value) => chosen.push(value)}
          />
        </RegionIntake>
      </WithStart>,
    )
    fireEvent.click(view.getByRole("button", { name: "New worker" }))
    const screen = view.getByRole("dialog", { name: "New worker" })
    const rowSheet = async () =>
      waitFor(() => {
        const found = document.body.querySelector<HTMLElement>("[data-menu-sheet]")
        if (found === null) throw new Error("no sheet")
        return found
      })
    fireEvent.click(view.getByRole("button", { name: "main · fresh clone" }))
    await rowSheet()
    /* The scrim closes the row's sheet and nothing under it. */
    fireEvent.pointerDown(document.querySelector("[data-scrim]")!)
    await waitFor(() => expect(document.body.querySelector("[data-menu-sheet]")).toBeNull())
    expect(view.getByRole("dialog", { name: "New worker" })).toBe(screen)
    /* A choice from the sheet is the row's; the screen stands with it. */
    fireEvent.click(view.getByRole("button", { name: "main · fresh clone" }))
    const spare = within(await rowSheet()).getByRole("menuitem", { name: "reuse spare" })
    fireEvent.pointerDown(spare)
    fireEvent.click(spare)
    await waitFor(() => expect(document.body.querySelector("[data-menu-sheet]")).toBeNull())
    expect(chosen).toEqual(["spare"])
    expect(view.getByRole("dialog", { name: "New worker" })).toBe(screen)
    /* The screen itself still leaves on Esc. */
    fireEvent.keyDown(document.body, { key: "Escape" })
    await waitFor(() => expect(view.queryByRole("dialog", { name: "New worker" })).toBeNull())
  })
})
