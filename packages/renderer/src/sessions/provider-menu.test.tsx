import "../../test-support/test-dom"
import { afterEach, expect, test } from "bun:test"
import { StrictMode } from "react"
import { act, cleanup, fireEvent, render, renderHook, waitFor, within } from "../../test-support/render"
import type { ConversationProgram, ConversationProgramsAnswer } from "../../../tend/src/index"
import type { TendChatPort } from "../../../protocol/src/client"
import { createChatController } from "../chat/chat-session"
import { testClock } from "../../../protocol/src/test-clock"
import { manualTimers } from "../shell/manual-timers.test-support"
import { useProgramAvailability } from "../../../kit/src/index"
import { ProviderMenu } from "./provider-menu"

afterEach(cleanup)

/** The glance's program, as the trigger draws from it before any read. */
const PI = { program: "pi", label: "pi" } as const

const answer = (
  currentProgram: string,
  programs: ConversationProgramsAnswer["programs"],
): ConversationProgramsAnswer => ({ currentProgram, programs })

const row = (id: string, available: boolean, reason?: string): ConversationProgram => ({
  id,
  label: id,
  state: available ? "ready" : "missing",
  available,
  ...(reason === undefined ? {} : { reason }),
})

/** A row in one of the daemon's five states, with the sentence it wrote. */
const stated = (id: string, state: ConversationProgram["state"], reason?: string): ConversationProgram => ({
  id,
  label: id,
  state,
  available: state === "ready" || state === "installed",
  ...(reason === undefined ? {} : { reason }),
})

/* ————— the read loop ————— */

test("the menu reads immediately while open, refreshes after each settlement, and stops on close", async () => {
  const clock = manualTimers()
  let calls = 0
  const load = async (): Promise<ConversationProgramsAnswer> => {
    calls += 1
    return answer("pi", [row("pi", true)])
  }
  const { rerender } = renderHook(
    (props) => useProgramAvailability({ ...props, load, intervalMs: 40, timers: clock.timers }),
    { initialProps: { open: true, active: true, key: "s1" } },
  )
  await waitFor(() => expect(calls).toBe(1))
  /* The next read waits one interval after the first settles, never overlapping. */
  await waitFor(() => expect(clock.pending()).toEqual([40]))
  await act(async () => { await clock.fire() })
  await waitFor(() => expect(calls).toBe(2))
  await waitFor(() => expect(clock.pending()).toEqual([40]))
  /* Closing clears the wait: nothing is left to read again. */
  rerender({ open: false, active: true, key: "s1" })
  expect(clock.pending()).toEqual([])
  expect(calls).toBe(2)
})

test("closing never reads while the dropdown is shut", async () => {
  const clock = manualTimers()
  let calls = 0
  const load = async (): Promise<ConversationProgramsAnswer> => {
    calls += 1
    return answer("pi", [])
  }
  renderHook(() => useProgramAvailability({ open: false, active: true, key: "s1", load, intervalMs: 10, timers: clock.timers }))
  await act(async () => {})
  expect(calls).toBe(0)
  expect(clock.pending()).toEqual([])
})

test("a hidden surface reads nothing", async () => {
  const clock = manualTimers()
  let calls = 0
  const load = async (): Promise<ConversationProgramsAnswer> => {
    calls += 1
    return answer("pi", [])
  }
  renderHook(() => useProgramAvailability({ open: true, active: false, key: "s1", load, intervalMs: 10, timers: clock.timers }))
  await act(async () => {})
  expect(calls).toBe(0)
  expect(clock.pending()).toEqual([])
})

test("a read that settles after close never paints", async () => {
  const clock = testClock({ now: 0 })
  let release: (value: ConversationProgramsAnswer) => void = () => {}
  const load = (): Promise<ConversationProgramsAnswer> =>
    new Promise((resolve) => {
      release = resolve
    })
  const { result, rerender } = renderHook(
    (props) => useProgramAvailability({ ...props, load, intervalMs: 1000, timers: clock.timers }),
    { initialProps: { open: true, active: true, key: "s1" } },
  )
  await waitFor(() => expect(release).not.toBe(undefined))
  rerender({ open: false, active: true, key: "s1" })
  await act(async () => {
    release(answer("pi", [row("pi", true)]))
  })
  expect(result.current.rows).toEqual([])
})

test("changing the session clears rows and drops the old session's late answer", async () => {
  const clock = testClock({ now: 0 })
  const pending = new Map<string, (value: ConversationProgramsAnswer) => void>()
  let current = "s1"
  const load = (): Promise<ConversationProgramsAnswer> =>
    new Promise((resolve) => {
      pending.set(current, resolve)
    })
  const { result, rerender } = renderHook(
    (props) => useProgramAvailability({ ...props, load, intervalMs: 1000, timers: clock.timers }),
    { initialProps: { open: true, active: true, key: "s1" } },
  )
  await waitFor(() => expect(pending.has("s1")).toBe(true))
  current = "s2"
  rerender({ open: true, active: true, key: "s2" })
  expect(result.current.rows).toEqual([])
  expect(result.current.loading).toBe(true)
  await waitFor(() => expect(pending.has("s2")).toBe(true))
  await act(async () => {
    pending.get("s1")?.(answer("pi", [row("pi", true)]))
  })
  expect(result.current.rows).toEqual([])
  await act(async () => {
    pending.get("s2")?.(answer("claude", [row("claude", true)]))
  })
  await waitFor(() => expect(result.current.rows.map((entry) => entry.id)).toEqual(["claude"]))
  expect(result.current.currentProgram).toBe("claude")
  expect(result.current.loading).toBe(false)
})

test("a failed read keeps the previous rows and surfaces the error while open", async () => {
  const clock = testClock({ now: 0 })
  let calls = 0
  const load = async (): Promise<ConversationProgramsAnswer> => {
    calls += 1
    if (calls === 1) return answer("pi", [row("pi", true)])
    throw new Error("the machine is unreachable")
  }
  const { result } = renderHook(() =>
    useProgramAvailability({ open: true, active: true, key: "s1", load, intervalMs: 20, timers: clock.timers }),
  )
  await waitFor(() => expect(result.current.rows.map((entry) => entry.id)).toEqual(["pi"]))
  await act(async () => clock.advance(20))
  expect(result.current.error).toBe("the machine is unreachable")
  expect(result.current.rows.map((entry) => entry.id)).toEqual(["pi"])
})

test("a read already in flight when a switch is accepted never overwrites the accepted name", async () => {
  const clock = testClock({ now: 0 })
  let release: ((value: ConversationProgramsAnswer) => void) | null = null
  const load = (): Promise<ConversationProgramsAnswer> =>
    new Promise((resolve) => {
      release = resolve
    })
  const { result } = renderHook(() =>
    useProgramAvailability({ open: true, active: true, key: "s1", load, intervalMs: 1000, timers: clock.timers }),
  )
  await waitFor(() => expect(release).not.toBeNull())
  await act(async () => {
    result.current.accept("claude")
  })
  expect(result.current.currentProgram).toBe("claude")
  await act(async () => {
    release?.(answer("pi", [row("pi", true)]))
  })
  expect(result.current.currentProgram).toBe("claude")
})

/* ————— the selector ————— */

const controllerFor = (options: {
  programs: () => Promise<ConversationProgramsAnswer>
  configure?: (change: { setting: string; value: unknown }) => Promise<void>
}) => {
  const port: TendChatPort = {
    subscribe: () => () => {},
    transcript: async () => ({}),
    programs: () => options.programs(),
    prompt: async () => {},
    draft: async () => {},
    fork: async () => ({ cancelled: true, text: "" }),
    abort: async () => {},
    respond: async () => {},
    configure: async (_id, change) => {
      await options.configure?.(change)
    },
  }
  return createChatController(port, "sess-1", { schedule: (run) => run(), timers: testClock().timers, mintId: () => "invocation" })
}

const peers = answer("pi", [
  row("pi", true),
  row("claude", false, "the claude executable is not installed"),
  row("custom", true),
])

test("the conversation menu separates a pending read from a completed empty catalog", async () => {
  let answerFirst: (value: ConversationProgramsAnswer) => void = () => {}
  const view = render(
    <ProviderMenu face={PI} controller={controllerFor({ programs: () => new Promise((resolve) => { answerFirst = resolve }) })} sessionId="sess-1" active busy={false} />,
  )
  fireEvent.click(view.getByRole("button", { name: "Provider: pi" }))
  expect(view.getByRole("menu", { name: "Provider" }).textContent).toContain("Loading programs…")
  expect(view.queryByText("No programs")).toBeNull()

  await act(async () => { answerFirst(answer(null as never, [])) })
  expect(view.getByRole("menu", { name: "Provider" }).textContent).toContain("No programs")
  expect(view.queryByText("Loading programs…")).toBeNull()
})

test("the conversation menu shows an initial catalog failure without an empty-catalog message", async () => {
  const view = render(
    <ProviderMenu face={PI} controller={controllerFor({ programs: async () => { throw new Error("The machine is unreachable.") } })} sessionId="sess-1" active busy={false} />,
  )
  fireEvent.click(view.getByRole("button", { name: "Provider: pi" }))
  await waitFor(() => expect(view.getByRole("status").textContent).toBe("The machine is unreachable."))
  expect(view.queryByText("No programs")).toBeNull()
  expect(view.queryByText("Loading programs…")).toBeNull()
})

test("the dropdown lists every peer, checks the current one, and blocks the missing with its reason as visible text", async () => {
  const view = render(
    <ProviderMenu face={PI} controller={controllerFor({ programs: async () => peers })} sessionId="sess-1" active busy={false} />,
  )
  fireEvent.click(view.getByRole("button", { name: /Provider/ }))
  const current = await view.findByRole("menuitemradio", { name: "pi" })
  expect(current.getAttribute("aria-checked")).toBe("true")
  const missing = view.getByRole("menuitemradio", { name: "claude" })
  expect(missing.getAttribute("aria-disabled")).toBe("true")
  /* Blocked, never `disabled`: the row stays in the Tab order, so a
     keyboard or a touch reaches the reason (A6, T3). */
  expect((missing as HTMLButtonElement).disabled).toBe(false)
  expect(missing.getAttribute("title")).toBeNull()
  const reason = document.getElementById(missing.getAttribute("aria-describedby")!)!
  expect(reason.textContent).toBe("the claude executable is not installed")
  expect(reason.classList.contains("sr-only")).toBe(false)
  expect(view.getByRole("menuitemradio", { name: "custom" }).getAttribute("aria-checked")).toBe("false")
})

test("the trigger keeps the 24px box of the model and effort presses beside it, on the phone too", () => {
  const view = render(<ProviderMenu face={PI} controller={controllerFor({ programs: async () => peers })} sessionId="sess-1" active busy={false} />)
  const trigger = view.getByRole("button", { name: /Provider/ })
  expect(trigger.className).toContain("h-6")
  expect(trigger.className).not.toContain("phone:h-9")
})

test("on the phone every row, blocked or not, is a 44px touch target", async () => {
  const view = render(
    <ProviderMenu face={PI} controller={controllerFor({ programs: async () => peers })} sessionId="sess-1" active busy={false} />,
  )
  fireEvent.click(view.getByRole("button", { name: /Provider/ }))
  await view.findByRole("menuitemradio", { name: "pi" })
  for (const row of view.getAllByRole("menuitemradio")) expect(row.className).toContain("phone:min-h-11")
})

/* ————— each state says what it is (C8, A6) ————— */

const states = answer("pi", [
  stated("pi", "ready"),
  stated("peer", "signed-out", "Peer is not signed in: run `peer login` in a terminal."),
  stated("claude", "missing", "Claude Code is not on the launch PATH."),
  stated("opencode", "installed"),
  stated("custom", "installed", "Sign-in status unavailable."),
  stated("broken", "unavailable", "The launch PATH is not absolute."),
])

test("a missing row is focusable, prints its reason, and a press or Enter leaves the menu open with the current name unchanged", async () => {
  const accepted: unknown[] = []
  const view = render(
    <ProviderMenu
      face={PI}
      controller={controllerFor({ programs: async () => states, configure: async (change) => { accepted.push(change) } })}
      sessionId="sess-1"
      active
      busy={false}
    />,
  )
  fireEvent.click(view.getByRole("button", { name: /Provider/ }))
  const missing = await view.findByRole("menuitemradio", { name: "claude" })
  missing.focus()
  expect(document.activeElement).toBe(missing)
  expect(view.getByText("Claude Code is not on the launch PATH.")).toBeDefined()
  fireEvent.click(missing)
  fireEvent.keyDown(missing, { key: "Enter" })
  await act(async () => {
    await Promise.resolve()
  })
  expect(accepted).toEqual([])
  expect(view.getByRole("menu", { name: "Provider" })).toBeDefined()
  expect(view.getByRole("button", { name: "Provider: pi" })).toBeDefined()
})

test("a signed-out row prints its sign-in sentence and is not selectable", async () => {
  const accepted: unknown[] = []
  const view = render(
    <ProviderMenu
      face={PI}
      controller={controllerFor({ programs: async () => states, configure: async (change) => { accepted.push(change) } })}
      sessionId="sess-1"
      active
      busy={false}
    />,
  )
  fireEvent.click(view.getByRole("button", { name: /Provider/ }))
  const signedOut = await view.findByRole("menuitemradio", { name: "peer" })
  expect(signedOut.getAttribute("aria-disabled")).toBe("true")
  expect(view.getByText("Peer is not signed in: run `peer login` in a terminal.")).toBeDefined()
  fireEvent.click(signedOut)
  await act(async () => {
    await Promise.resolve()
  })
  expect(accepted).toEqual([])
})

test("an installed row stays compact unless its sign-in status needs a note", async () => {
  const accepted: unknown[] = []
  const view = render(
    <ProviderMenu
      face={PI}
      controller={controllerFor({ programs: async () => states, configure: async (change) => { accepted.push(change) } })}
      sessionId="sess-1"
      active
      busy={false}
    />,
  )
  fireEvent.click(view.getByRole("button", { name: /Provider/ }))
  const installed = await view.findByRole("menuitemradio", { name: "opencode" })
  expect(installed.getAttribute("aria-disabled")).toBeNull()
  expect(installed.getAttribute("aria-describedby")).toBeNull()
  expect(view.getByText("Sign-in status unavailable.")).toBeDefined()
  expect(view.getByRole("menuitemradio", { name: "pi" }).getAttribute("aria-describedby")).toBeNull()
  fireEvent.click(view.getByRole("menuitemradio", { name: "custom" }))
  await waitFor(() => expect(accepted).toEqual([{ setting: "program", value: "custom" }]))
  await waitFor(() => expect(view.getByRole("button", { name: "Provider: custom" })).toBeDefined())
})

test("a dev-shell program stays selectable while its unverified inner executable is stated", async () => {
  const chosen: unknown[] = []
  const programs = answer("pi", [stated("pi", "installed", "Dev shell · executable unverified")])
  const view = render(<ProviderMenu face={PI} controller={controllerFor({ programs: async () => programs, configure: async change => { chosen.push(change) } })} sessionId="sess-1" active busy={false} />)
  fireEvent.click(view.getByRole("button", { name: /Provider/ }))
  const row = await view.findByRole("menuitemradio", { name: "pi" })
  expect(row.getAttribute("aria-disabled")).toBeNull()
  expect(view.getByText("Dev shell · executable unverified")).toBeDefined()
  fireEvent.click(row)
  await waitFor(() => expect(chosen).toEqual([{ setting: "program", value: "pi" }]))
})

test("one shared dev-shell note describes four compact selectable rows", async () => {
  const note = "Dev shell · executable unverified"
  const programs = answer("pi", ["pi", "claude-code", "codex", "opencode"].map(id => stated(id, "installed", note)))
  const view = render(<ProviderMenu face={PI} controller={controllerFor({ programs: async () => programs })} sessionId="sess-1" active busy={false} />)
  fireEvent.click(view.getByRole("button", { name: /Provider/ }))
  const menu = await view.findByRole("menu", { name: "Provider" })
  expect(within(menu).getAllByText(note)).toHaveLength(1)
  const describedBy = within(menu).getAllByRole("menuitemradio").map(row => row.getAttribute("aria-describedby"))
  expect(new Set(describedBy).size).toBe(1)
  expect(document.getElementById(describedBy[0]!)?.textContent).toBe(note)
})

test("an unavailable row prints the daemon's reason and is blocked", async () => {
  const view = render(
    <ProviderMenu face={PI} controller={controllerFor({ programs: async () => states })} sessionId="sess-1" active busy={false} />,
  )
  fireEvent.click(view.getByRole("button", { name: /Provider/ }))
  const broken = await view.findByRole("menuitemradio", { name: "broken" })
  expect(broken.getAttribute("aria-disabled")).toBe("true")
  expect(view.getByText("The launch PATH is not absolute.")).toBeDefined()
})

test("choosing a peer sends its exact id and closes", async () => {
  const accepted: { setting: string; value: unknown }[] = []
  const view = render(
    <ProviderMenu
      face={PI}
      controller={controllerFor({ programs: async () => peers, configure: async (change) => { accepted.push(change) } })}
      sessionId="sess-1"
      active
      busy={false}
    />,
  )
  fireEvent.click(view.getByRole("button", { name: /Provider/ }))
  fireEvent.click(await view.findByRole("menuitemradio", { name: "custom" }))
  await waitFor(() => expect(accepted).toEqual([{ setting: "program", value: "custom" }]))
  await waitFor(() => expect(view.queryByRole("menu", { name: "Provider" })).toBeNull())
})

test("a refused choice stays visible and keeps the dropdown open", async () => {
  const view = render(
    <ProviderMenu
      face={PI}
      controller={controllerFor({
        programs: async () => peers,
        configure: async () => {
          throw new Error("the provider change was refused")
        },
      })}
      sessionId="sess-1"
      active
      busy={false}
    />,
  )
  fireEvent.click(view.getByRole("button", { name: /Provider/ }))
  fireEvent.click(await view.findByRole("menuitemradio", { name: "custom" }))
  await waitFor(() => expect(view.getByText("the provider change was refused")).toBeDefined())
  expect(view.getByRole("menu", { name: "Provider" })).toBeDefined()
})

test("a busy conversation disables the chooser without adding a visible message", () => {
  const view = render(
    <ProviderMenu face={PI} controller={controllerFor({ programs: async () => peers })} sessionId="sess-1" active busy busyReason="Answer request first" />,
  )
  const trigger = view.getByRole("button", { name: /Provider/ }) as HTMLButtonElement
  expect(trigger.disabled).toBe(true)
  const reason = view.getByText("Answer request first")
  expect(trigger.getAttribute("aria-describedby")).toBe(reason.id)
  expect(reason.classList.contains("sr-only")).toBe(true)
  fireEvent.click(trigger)
  expect(view.queryByRole("menu", { name: "Provider" })).toBeNull()
  expect(trigger.getAttribute("aria-expanded")).toBe("false")
})

test("an active turn disables the chooser without visible copy; it opens when idle", async () => {
  const view = render(
    <ProviderMenu face={PI} controller={controllerFor({ programs: async () => peers })} sessionId="sess-1" active busy />,
  )
  const disabled = view.getByRole("button", { name: /Provider/ }) as HTMLButtonElement
  expect(disabled.disabled).toBe(true)
  expect(view.getByText("Available when idle").classList.contains("sr-only")).toBe(true)
  view.rerender(<ProviderMenu face={PI} controller={controllerFor({ programs: async () => peers })} sessionId="sess-1" active busy={false} />)
  const trigger = view.getByRole("button", { name: /Provider/ }) as HTMLButtonElement
  expect(trigger.disabled).toBe(false)
  expect(view.queryByText("Available when idle")).toBeNull()
  expect(trigger.getAttribute("aria-disabled")).toBeNull()
  expect(trigger.getAttribute("aria-describedby")).toBeNull()
  fireEvent.click(trigger)
  expect(await view.findByRole("menu", { name: "Provider" })).toBeDefined()
})

test("a running turn closes an already open provider menu", async () => {
  const controller = controllerFor({ programs: async () => peers })
  const view = render(<ProviderMenu face={PI} controller={controller} sessionId="sess-1" active busy={false} />)
  fireEvent.click(view.getByRole("button", { name: /Provider/ }))
  expect(await view.findByRole("menu", { name: "Provider" })).toBeDefined()
  view.rerender(<ProviderMenu face={PI} controller={controller} sessionId="sess-1" active busy />)
  expect((view.getByRole("button", { name: /Provider/ }) as HTMLButtonElement).disabled).toBe(true)
  expect(view.queryByRole("menu", { name: "Provider" })).toBeNull()
})

test("an accepted switch names the chosen provider at once, without reopening", async () => {
  const view = render(
    <ProviderMenu
      face={PI}
      controller={controllerFor({ programs: async () => peers, configure: async () => {} })}
      sessionId="sess-1"
      active
      busy={false}
    />,
  )
  fireEvent.click(view.getByRole("button", { name: /Provider/ }))
  fireEvent.click(await view.findByRole("menuitemradio", { name: "custom" }))
  await waitFor(() => expect(view.getByRole("button", { name: "Provider: custom" })).toBeDefined())
  expect(view.queryByRole("menu", { name: "Provider" })).toBeNull()
})

test("a refused switch keeps the prior provider name and shows the failure", async () => {
  const view = render(
    <ProviderMenu
      face={PI}
      controller={controllerFor({
        programs: async () => peers,
        configure: async () => {
          throw new Error("the provider change was refused")
        },
      })}
      sessionId="sess-1"
      active
      busy={false}
    />,
  )
  fireEvent.click(view.getByRole("button", { name: /Provider/ }))
  fireEvent.click(await view.findByRole("menuitemradio", { name: "custom" }))
  await waitFor(() => expect(view.getByText("the provider change was refused")).toBeDefined())
  expect(view.getByRole("button", { name: "Provider: pi" })).toBeDefined()
  expect(view.getByRole("menu", { name: "Provider" })).toBeDefined()
})

test("every submission is blocked while one configure is in flight", async () => {
  let release: () => void = () => {}
  let configures = 0
  const view = render(
    <ProviderMenu
      face={PI}
      controller={controllerFor({
        programs: async () => peers,
        configure: () => new Promise<void>((resolve) => {
          configures += 1
          release = resolve
        }),
      })}
      sessionId="sess-1"
      active
      busy={false}
    />,
  )
  fireEvent.click(view.getByRole("button", { name: /Provider/ }))
  fireEvent.click(await view.findByRole("menuitemradio", { name: "custom" }))
  await waitFor(() => expect(view.getByRole("menuitemradio", { name: "pi" }).getAttribute("aria-disabled")).toBe("true"))
  expect(view.getByRole("menuitemradio", { name: "custom" }).getAttribute("aria-disabled")).toBe("true")
  /* A second press while the first is in flight sends nothing. */
  fireEvent.click(view.getByRole("menuitemradio", { name: "pi" }))
  expect(configures).toBe(1)
  await act(async () => {
    release()
  })
  await waitFor(() => expect(view.getByRole("button", { name: "Provider: custom" })).toBeDefined())
})

test("a refusal that settles after unmount never reads the controller again", async () => {
  let release: () => void = () => {}
  const base = controllerFor({
    programs: async () => peers,
    configure: () => new Promise<void>((_resolve, reject) => {
      release = () => reject(new Error("late refusal"))
    }),
  })
  let reads = 0
  const original = base.getModel
  base.getModel = () => {
    reads += 1
    return original()
  }
  const view = render(<ProviderMenu face={PI} controller={base} sessionId="sess-1" active busy={false} />)
  fireEvent.click(view.getByRole("button", { name: /Provider/ }))
  fireEvent.click(await view.findByRole("menuitemradio", { name: "custom" }))
  view.unmount()
  await act(async () => {
    release()
  })
  await act(async () => {
    await Promise.resolve()
  })
  expect(reads).toBe(0)
})

test("a new session key starts the chooser clean of the prior session's failure", async () => {
  const controllers = {
    s1: controllerFor({
      programs: async () => peers,
      configure: async () => {
        throw new Error("s1 refused")
      },
    }),
    s2: controllerFor({ programs: async () => answer("other", [row("other", true)]) }),
  }
  const Harness = ({ sessionId }: { sessionId: keyof typeof controllers }) => (
    <ProviderMenu face={PI} key={sessionId} controller={controllers[sessionId]} sessionId={sessionId} active busy={false} />
  )
  const view = render(<Harness sessionId="s1" />)
  fireEvent.click(view.getByRole("button", { name: /Provider/ }))
  fireEvent.click(await view.findByRole("menuitemradio", { name: "custom" }))
  await waitFor(() => expect(view.getByText("s1 refused")).toBeDefined())
  view.rerender(<Harness sessionId="s2" />)
  expect(view.queryByText("s1 refused")).toBeNull()
  expect(view.queryByRole("menu", { name: "Provider" })).toBeNull()
  fireEvent.click(view.getByRole("button", { name: /Provider/ }))
  await view.findByRole("menuitemradio", { name: "other" })
  expect(view.queryByRole("menuitemradio", { name: "custom" })).toBeNull()
})

test("a later authoritative read supersedes an accepted switch after reopening", async () => {
  const rows = [row("pi", true), row("claude", true)]
  const view = render(
    <ProviderMenu
      face={PI}
      controller={controllerFor({ programs: async () => answer("pi", rows), configure: async () => {} })}
      sessionId="sess-1"
      active
      busy={false}
    />,
  )
  fireEvent.click(view.getByRole("button", { name: /Provider/ }))
  fireEvent.click(await view.findByRole("menuitemradio", { name: "claude" }))
  await waitFor(() => expect(view.getByRole("button", { name: "Provider: claude" })).toBeDefined())
  fireEvent.click(view.getByRole("button", { name: "Provider: claude" }))
  await waitFor(() => expect(view.getByRole("button", { name: "Provider: pi" })).toBeDefined())
  expect(view.getByRole("menuitemradio", { name: "pi" }).getAttribute("aria-checked")).toBe("true")
  expect(view.getByRole("menuitemradio", { name: "claude" }).getAttribute("aria-checked")).toBe("false")
})

test("a failed read after an accepted switch keeps the accepted provider named", async () => {
  let calls = 0
  const view = render(
    <ProviderMenu
      face={PI}
      controller={controllerFor({
        programs: async () => {
          calls += 1
          if (calls === 1) return answer("pi", [row("pi", true), row("claude", true)])
          throw new Error("the machine is unreachable")
        },
        configure: async () => {},
      })}
      sessionId="sess-1"
      active
      busy={false}
    />,
  )
  fireEvent.click(view.getByRole("button", { name: /Provider/ }))
  fireEvent.click(await view.findByRole("menuitemradio", { name: "claude" }))
  await waitFor(() => expect(view.getByRole("button", { name: "Provider: claude" })).toBeDefined())
  fireEvent.click(view.getByRole("button", { name: "Provider: claude" }))
  await waitFor(() => expect(view.getByText("the machine is unreachable")).toBeDefined())
  expect(view.getByRole("button", { name: "Provider: claude" })).toBeDefined()
  expect(view.getByRole("menuitemradio", { name: "claude" }).getAttribute("aria-checked")).toBe("true")
})

test("a StrictMode effect replay still closes on an accepted selection", async () => {
  const view = render(
    <StrictMode>
      <ProviderMenu
        face={PI}
        controller={controllerFor({ programs: async () => peers, configure: async () => {} })}
        sessionId="sess-1"
        active
        busy={false}
      />
    </StrictMode>,
  )
  fireEvent.click(view.getByRole("button", { name: /Provider/ }))
  fireEvent.click(await view.findByRole("menuitemradio", { name: "custom" }))
  await waitFor(() => expect(view.getByRole("button", { name: "Provider: custom" })).toBeDefined())
  expect(view.queryByRole("menu", { name: "Provider" })).toBeNull()
})

/* ————— the trigger is the program's mark (Brian, 2026-09-23) ————— */

const visibleText = (element: HTMLElement): string =>
  [...element.querySelectorAll("*")]
    .filter((node) => !node.classList.contains("sr-only") && node.getAttribute("aria-hidden") !== "true")
    .flatMap((node) => [...node.childNodes].filter((child) => child.nodeType === 3).map((child) => child.textContent ?? ""))
    .join("")

test("the trigger draws the glance's mark before the menu has ever opened, names the program only in its accessible name and tooltip, and reads nothing", async () => {
  let calls = 0
  const load = async (): Promise<ConversationProgramsAnswer> => {
    calls += 1
    return peers
  }
  const view = render(
    <ProviderMenu face={{ program: "claude-code", label: "Claude Code" }} controller={controllerFor({ programs: load })} sessionId="sess-1" active busy={false} />,
  )
  await act(async () => {})
  const trigger = view.getByRole("button", { name: "Provider: Claude Code" })
  expect(trigger.getAttribute("title")).toBe("Claude Code")
  expect(trigger.querySelector("svg[data-program-mark='claude-code'][data-mark='path']")).not.toBeNull()
  expect(visibleText(view.container)).not.toContain("Claude Code")
  expect(visibleText(view.container)).not.toContain("claude-code")
  expect(calls).toBe(0)
})

test("an authored program's own mark is drawn from the glance; an unknown program without one wears its initial", async () => {
  const d = "M12 2 22 22H2z"
  const authored = render(
    <ProviderMenu face={{ program: "acme", label: "Acme agent", icon: d }} controller={controllerFor({ programs: async () => peers })} sessionId="sess-1" active busy={false} />,
  )
  expect(authored.getByRole("button", { name: "Provider: Acme agent" }).querySelector("path")?.getAttribute("d")).toBe(d)
  cleanup()
  const plain = render(
    <ProviderMenu face={{ program: "acme", label: "Acme agent" }} controller={controllerFor({ programs: async () => peers })} sessionId="sess-2" active busy={false} />,
  )
  const mark = plain.getByRole("button", { name: "Provider: Acme agent" }).querySelector("svg[data-program-mark='acme']")!
  expect(mark.getAttribute("data-mark")).toBe("initial")
  expect(mark.querySelector("text")?.textContent).toBe("A")
})

test("a glance without a label names the program by its id", () => {
  const view = render(
    <ProviderMenu face={{ program: "fake-agent" }} controller={controllerFor({ programs: async () => peers })} sessionId="sess-1" active busy={false} />,
  )
  expect(view.getByRole("button", { name: "Provider: fake-agent" }).querySelector("svg[data-mark='path']")).not.toBeNull()
})

test("the open menu's rows show each program's mark beside its name, and a blocked row keeps its reason", async () => {
  const d = "M2 2h20v20H2z"
  const rows: ConversationProgram[] = [
    { id: "pi", label: "Pi", state: "ready", available: true },
    { id: "codex", label: "Codex", state: "signed-out", available: false, reason: "Codex is not signed in." },
    { id: "acme", label: "Acme agent", icon: d, state: "ready", available: true },
  ]
  const view = render(
    <ProviderMenu face={PI} controller={controllerFor({ programs: async () => answer("pi", rows) })} sessionId="sess-1" active busy={false} />,
  )
  fireEvent.click(view.getByRole("button", { name: /Provider/ }))
  const codex = await view.findByRole("menuitemradio", { name: "Codex" })
  expect(codex.querySelector("svg[data-program-mark='codex'][data-mark='path']")).not.toBeNull()
  expect(codex.getAttribute("aria-disabled")).toBe("true")
  expect(document.getElementById(codex.getAttribute("aria-describedby")!)?.textContent).toBe("Codex is not signed in.")
  expect(view.getByRole("menuitemradio", { name: "Pi" }).querySelector("svg[data-program-mark='pi']")).not.toBeNull()
  expect(view.getByRole("menuitemradio", { name: "Acme agent" }).querySelector("path")?.getAttribute("d")).toBe(d)
})

test("an accepted switch paints the chosen row's mark until the glance catches up, and a moved glance wins", async () => {
  const rows: ConversationProgram[] = [
    { id: "pi", label: "Pi", state: "ready", available: true },
    { id: "claude-code", label: "Claude Code", state: "ready", available: true },
  ]
  const controller = controllerFor({ programs: async () => answer("pi", rows), configure: async () => {} })
  const view = render(<ProviderMenu face={{ program: "pi", label: "Pi" }} controller={controller} sessionId="sess-1" active busy={false} />)
  fireEvent.click(view.getByRole("button", { name: /Provider/ }))
  fireEvent.click(await view.findByRole("menuitemradio", { name: "Claude Code" }))
  const trigger = await view.findByRole("button", { name: "Provider: Claude Code" })
  expect(trigger.querySelector("svg[data-program-mark='claude-code']")).not.toBeNull()
  /* The glance names the chosen program: the two agree. */
  view.rerender(<ProviderMenu face={{ program: "claude-code", label: "Claude Code" }} controller={controller} sessionId="sess-1" active busy={false} />)
  expect(view.getByRole("button", { name: "Provider: Claude Code" })).toBeDefined()
  /* The glance moves on (a switch made elsewhere): the glance wins. */
  view.rerender(<ProviderMenu face={{ program: "opencode", label: "OpenCode" }} controller={controller} sessionId="sess-1" active busy={false} />)
  expect(view.getByRole("button", { name: "Provider: OpenCode" }).querySelector("svg[data-program-mark='opencode']")).not.toBeNull()
})
