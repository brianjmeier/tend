import { ringOf } from "../../test-support/dom"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react"

import { refusal, type Refused } from "../../../../packages/client/src/index"
import { ProgramName, type AccountRow, type Answer, type DailyReset, type ProgramAccounts, type SignInAccount, type SignInStarted, type SignInStatus } from "../../../../packages/protocol/src/index"
import { TEST_VIEWER } from "../../test-support/picker"
import { markBeside, markOf, PLAIN } from "../../test-support/program-marks"
import { manualClock } from "../../../../packages/world/src/fake"
import { TimersContext } from "../kit/timers"
import { AccountsSection, type AccountCalls } from "../descriptions/parts/settings/accounts"

afterEach(cleanup)

const NOW = Date.parse("2026-01-05T09:00:00.000Z")

const CLAUDE = ProgramName.spelled("claude-code")
const PI = ProgramName.spelled("work-pi")
const OPENCODE = ProgramName.spelled("opencode")

const NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/

const refused = (why: string): Answer => ({ kind: "refused", refusal: { kind: { kind: "invalid" }, why } })

const done = (said: string): Answer => ({ kind: "done", done: { [said]: true } as never })

const STARTING: readonly ProgramAccounts[] = [
  {
    program: CLAUDE,
    shown: "Claude Code", adapter: "claude-code",
    takes: "home",
    signsIn: true,
    accounts: [
      { kind: "own", spent: null },
      { kind: "home", name: "night", home: "/tend/homes/claude-code/night", state: "signedOut", signIn: { command: "CLAUDE_CONFIG_DIR=/tend/homes/claude-code/night /bin/claude", then: "/login" }, spent: { window: "signed_out", until: null, reason: null } },
    ],
  },
  {
    program: PI,
    shown: "Pi", adapter: "pi",
    takes: "tag",
    signsIn: false,
    accounts: [
      { kind: "own", spent: null },
      { kind: "tag", name: "team", reset: { at: "09:00", zone: "Europe/Berlin" }, spent: null },
      { kind: "tag", name: "spare", reset: null, spent: { window: "budget", until: "2026-01-05T11:00:00.000Z", reason: "budget exceeded" } },
    ],
  },
  { program: OPENCODE, shown: "OpenCode", adapter: "opencode", takes: "none", signsIn: false, accounts: [{ kind: "own", spent: null }] },
]

type Signing = {
  readonly started: (program: ProgramName, account: SignInAccount) => SignInStarted | Refused
  readonly finish: (code: string) => SignInStatus | Refused
  readonly status: () => SignInStatus | Refused
}

const NO_SIGN_IN: Signing = {
  started: () => refusal("invalid", "No sign-in is offered here."),
  finish: () => refusal("invalid", "No sign-in is offered here."),
  status: () => refusal("invalid", "No sign-in is offered here."),
}

const kept = (start: readonly ProgramAccounts[], signing: Signing) => {
  let held: readonly ProgramAccounts[] = start
  const sent: string[] = []
  const change = (program: ProgramName, rows: (was: readonly AccountRow[]) => readonly AccountRow[]): void => {
    held = held.map((one) => (one.program === program ? { ...one, accounts: rows(one.accounts) } : one))
  }
  const calls: AccountCalls = {
    copy: async () => {},
    list: async () => held,
    add: async (program, name) => {
      sent.push(`add ${program} ${name}`)
      if (!NAME.test(name)) return refused(`The account name ${JSON.stringify(name)} must be letters, digits, hyphens or underscores.`)
      const takes = held.find((one) => one.program === program)!.takes
      const row: AccountRow = takes === "tag" ? { kind: "tag", name, reset: null, spent: null } : { kind: "home", name, home: `/tend/homes/${program}/${name}`, state: "signedOut", signIn: null, spent: null }
      change(program, (was) => [...was, row])
      return done("added")
    },
    remove: async (program, name) => {
      sent.push(`remove ${program} ${name}`)
      change(program, (was) => was.filter((one) => one.kind === "own" || one.name !== name))
      return done("removed")
    },
    schedule: async (program, name, reset: DailyReset | null) => {
      sent.push(`schedule ${program} ${name} ${reset === null ? "none" : `${reset.at} ${reset.zone}`}`)
      if (reset !== null && !/^\d\d:\d\d$/.test(reset.at)) return refused(`The reset time ${JSON.stringify(reset.at)} must be HH:MM, 00:00 to 23:59.`)
      change(program, (was) => was.map((one) => (one.kind === "tag" && one.name === name ? { ...one, reset } : one)))
      return done("scheduled")
    },
    signIn: async (program, account) => {
      sent.push(`sign in ${program} ${account.kind === "own" ? "own" : account.name}`)
      return signing.started(program, account)
    },
    finishSignIn: async (key, code) => {
      sent.push(`finish ${key} ${code}`)
      return signing.finish(code)
    },
    signInStatus: async () => signing.status(),
  }
  return { calls, sent, change }
}

const shown = async (calls: AccountCalls) => {
  const view = await act(async () =>
    render(
      <TimersContext.Provider value={manualClock(0)}>
        <AccountsSection calls={calls} machine="devbox" named="the box" now={NOW} viewer={TEST_VIEWER} />
      </TimersContext.Provider>,
    ),
  )
  await waitFor(() => expect(document.querySelector("[data-account-program]")).not.toBeNull())
  return view
}

const program = (name: string): HTMLElement => document.querySelector(`[data-account-program="${name}"]`) as HTMLElement

const rowsOf = (name: string): readonly string[] => [...program(name).querySelectorAll("[data-account-row]")].map((one) => [...one.querySelectorAll("[data-said]")].map((part) => part.textContent).join(" | "))

const press = (element: HTMLElement): Promise<void> => act(async () => void fireEvent.click(element))

const key = (element: HTMLElement, name: string): Promise<void> => act(async () => void fireEvent.keyDown(element, { key: name }))

describe("a machine's accounts (from AccountSettings.tsx)", () => {
  test("one part per program the machine lists, the machine's own sign-in first on each; a home says its state, a key tag its daily reset, a spent one what it is under, in the person's zone", async () => {
    await shown(kept(STARTING, NO_SIGN_IN).calls)
    expect([rowsOf("claude-code"), rowsOf("work-pi"), rowsOf("opencode")]).toEqual([
      ["The machine's own sign-in", "night | signed out | /tend/homes/claude-code/night | Signed out · until you sign in"],
      ["The machine's own sign-in", "team | key tag | Resets daily 09:00 Europe/Berlin", "spare | key tag | Set daily reset | budget · frees at 11:00 AM · budget exceeded"],
      ["The machine's own sign-in"],
    ])
  })

  test("a program that takes a home offers Add account, one that takes a key tag Add key tag, and one that takes none offers nothing and says it runs on its own sign-in", async () => {
    const view = await shown(kept(STARTING, NO_SIGN_IN).calls)
    expect([
      within(program("claude-code")).getByRole("button", { name: "Add account" }),
      within(program("work-pi")).getByRole("button", { name: "Add key tag" }),
      within(program("opencode")).queryByRole("button", { name: /^Add/ }),
      within(program("opencode")).getByText("OpenCode takes no accounts: it runs on the machine's own sign-in.").textContent,
    ].map((one) => (one === null ? null : typeof one === "string" ? one : one.textContent))).toEqual(["Add account", "Add key tag", null, "OpenCode takes no accounts: it runs on the machine's own sign-in."])
    expect(view.queryByRole("button", { name: "Remove The machine's own sign-in" })).toBeNull()
  })

  test("Add's name field draws the app's one focus ring and nothing takes it off", async () => {
    const fake = kept(STARTING, NO_SIGN_IN)
    await shown(fake.calls)
    await press(within(program("work-pi")).getByRole("button", { name: "Add key tag" }))
    expect(ringOf(within(program("work-pi")).getByRole("textbox", { name: "New Pi key tag name" }))).toEqual([[], false])
  })

  test("Add opens a name field: Enter adds and closes it, Escape closes it and sends nothing", async () => {
    const fake = kept(STARTING, NO_SIGN_IN)
    await shown(fake.calls)
    await press(within(program("work-pi")).getByRole("button", { name: "Add key tag" }))
    const field = within(program("work-pi")).getByRole("textbox", { name: "New Pi key tag name" })
    await key(field, "Escape")
    expect(within(program("work-pi")).queryByRole("textbox")).toBeNull()
    await press(within(program("work-pi")).getByRole("button", { name: "Add key tag" }))
    const again = within(program("work-pi")).getByRole("textbox", { name: "New Pi key tag name" })
    fireEvent.change(again, { target: { value: "night-shift" } })
    await key(again, "Enter")
    await waitFor(() => expect(rowsOf("work-pi").at(-1)).toBe("night-shift | key tag | Set daily reset"))
    expect([fake.sent, within(program("work-pi")).queryByRole("textbox")]).toEqual([["add work-pi night-shift"], null])
  })

  test("a refused name is said in the daemon's words under the field, which stays open with what was typed", async () => {
    await shown(kept(STARTING, NO_SIGN_IN).calls)
    await press(within(program("claude-code")).getByRole("button", { name: "Add account" }))
    const field = within(program("claude-code")).getByRole("textbox", { name: "New Claude Code account name" }) as HTMLInputElement
    fireEvent.change(field, { target: { value: "../away" } })
    await key(field, "Enter")
    await waitFor(() => expect(within(program("claude-code")).getByRole("alert").textContent).toBe('The account name "../away" must be letters, digits, hyphens or underscores.'))
    expect(field.value).toBe("../away")
  })

  test("a signed-out account in a folder of its own says how to sign it in on its machine, with a press that copies the command; a key tag says nothing of it", async () => {
    const view = await shown(kept(STARTING, NO_SIGN_IN).calls)
    const night = within(program("claude-code").querySelector(`[data-account-row="claude-code/night"]`) as HTMLElement)
    expect(night.getByText("To sign night in on the box, run this, then type /login in it.")).toBeDefined()
    expect(night.getByText("CLAUDE_CONFIG_DIR=/tend/homes/claude-code/night /bin/claude")).toBeDefined()
    expect(night.getByRole("button", { name: "Copy" })).toBeDefined()
    expect(within(program("work-pi")).queryByRole("button", { name: "Copy" })).toBeNull()
    expect(within(view.container).queryAllByText(/^To sign /).length).toBe(1)
  })

  test("the trash press removes an account and the list is read again", async () => {
    const fake = kept(STARTING, NO_SIGN_IN)
    await shown(fake.calls)
    await press(within(program("claude-code").querySelector(`[data-account-row="claude-code/night"]`) as HTMLElement).getByRole("button", { name: "Remove night" }))
    await waitFor(() => expect(rowsOf("claude-code")).toEqual(["The machine's own sign-in"]))
    expect(fake.sent).toEqual(["remove claude-code night"])
  })

  test("a key tag's daily reset opens with its time and zone, Save sets it, No daily reset clears it, the time is picked as a time of day and the zone from the platform's zones, never typed", async () => {
    const fake = kept(STARTING, NO_SIGN_IN)
    await shown(fake.calls)
    await press(within(program("work-pi")).getByRole("button", { name: "Set daily reset" }))
    const panel = within(program("work-pi").querySelector("[data-account-schedule]") as HTMLElement)
    expect(panel.getByText("Budget resets daily at")).toBeDefined()
    const at = panel.getByLabelText("spare resets daily at") as HTMLInputElement
    const zone = panel.getByRole("button", { name: "UTC" })
    expect([at.value, zone.textContent, zone.querySelector("svg") !== null, panel.queryByRole("textbox"), panel.queryByRole("button", { name: "No daily reset" })]).toEqual(["00:00", "UTC", true, null, null])
    expect(at.getAttribute("type")).toBe("time")
    fireEvent.change(at, { target: { value: "06:30" } })
    await press(zone)
    const zones = within(document.body).getByRole("dialog", { name: "The zone spare resets in" })
    fireEvent.change(within(zones).getByRole("combobox"), { target: { value: "asia/tok" } })
    await press(within(zones).getAllByRole("option")[0]!)
    expect([document.querySelector('[role="dialog"]'), Intl.supportedValuesOf("timeZone").includes("Asia/Tokyo"), panel.getByRole("button", { name: "Asia/Tokyo" }).textContent]).toEqual([null, true, "Asia/Tokyo"])
    await press(panel.getByRole("button", { name: "Save" }))
    await waitFor(() => expect(rowsOf("work-pi")[2]).toBe("spare | key tag | Resets daily 06:30 Asia/Tokyo | budget · frees at 11:00 AM · budget exceeded"))
    await press(within(program("work-pi")).getByRole("button", { name: "Resets daily 09:00 Europe/Berlin" }))
    await press(within(program("work-pi").querySelector("[data-account-schedule]") as HTMLElement).getByRole("button", { name: "No daily reset" }))
    await waitFor(() => expect(rowsOf("work-pi")[1]).toBe("team | key tag | Set daily reset"))
    expect(fake.sent).toEqual(["schedule work-pi spare 06:30 Asia/Tokyo", "schedule work-pi team none"])
  })

  test("a list the machine does not answer says why", async () => {
    const calls: AccountCalls = { ...kept(STARTING, NO_SIGN_IN).calls, list: async () => refusal("machine", "the link to devbox is down, so accounts.list got no answer") }
    const view = await act(async () => render(<AccountsSection calls={calls} machine="devbox" named="the box" now={NOW} viewer={TEST_VIEWER} />))
    await waitFor(() => expect(view.getByRole("alert").textContent).toBe("the link to devbox is down, so accounts.list got no answer"))
  })
})

describe("a machine's accounts draw each program's mark", () => {
  test("each program's part is headed by its name with the mark of its kind, and a kind Tend has no mark for the plain glyph", async () => {
    const listed: readonly ProgramAccounts[] = [
      ...STARTING,
      { program: ProgramName.spelled("codex"), shown: "Codex", adapter: "codex", takes: "none", signsIn: false, accounts: [{ kind: "own", spent: null }] },
      { program: ProgramName.spelled("mine"), shown: "mine", adapter: "my-own-agent", takes: "none", signsIn: false, accounts: [{ kind: "own", spent: null }] },
    ]
    await shown({ ...kept(STARTING, NO_SIGN_IN).calls, list: async () => listed })
    const heads = ["claude-code", "work-pi", "opencode", "codex", "mine"].map((name) => program(name).firstElementChild!)
    expect(heads.map(markBeside)).toEqual([markOf("claude-code"), markOf("pi"), markOf("opencode"), markOf("codex"), PLAIN])
    expect(within(program("work-pi")).getByText("Pi")).toBeDefined()
  })
})
