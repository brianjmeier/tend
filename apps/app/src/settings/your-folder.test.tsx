import { ScrollContext } from "../transcript/scroll"
import { fakeScroll } from "../../test-support/scroll"
import "../../test-support/dom"

import { renderOnTheMac } from "../../test-support/reach"
import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, waitFor, within } from "@testing-library/react"

import { answered, fakeClient } from "../../../../packages/client/src/fake"
import { SettingId, TendyId, type Control, type ListedSetting } from "../../../../packages/protocol/src/index"
import { manualClock } from "../../../../packages/world/src/fake"
import { TimersContext } from "../kit/timers"
import { RESTING_APPEARANCE } from "../../test-support/appearance"
import { TEST_VIEWER } from "../../test-support/picker"
import { SettingsPage } from "../descriptions/parts/settings/settings-page"
import { YOUR_FOLDER_EVERY_MS } from "./your-folder"

afterEach(cleanup)

const HOME = TendyId.spelled("t-home")
const LABEL = "Your folder of toolkits/ and roles/"
const FOLDER = "/Users/you/tend-code"
const OLDER = `${FOLDER}/roles/older.ts: role "older": listens must be a list`
const SHIPPED = { roles: ["builder", "fixer", "gardener", "reviewer"], toolkits: ["GitHub", "Pull requests", "Safety rules"] }

const NOTHING_HANDED = { kind: "unnamed", from: "handed" }

type Answers = { readonly [machine: string]: readonly unknown[] }

const daemonWith = (control: Control, named: string | null, answers: Answers) => {
  let own = named ?? ""
  const asked = new Map<string, number>()
  const listedOn = (): ListedSetting[] => (named === null ? [] : [
    {
      setting: { id: SettingId.spelled("code.own"), path: [], label: LABEL, control, value: own },
      heading: "Tend",
      chosen: own !== "",
      from: own === "" ? { kind: "default" } : { kind: "machine" },
      above: { kind: "default" },
      default: "",
      items: null,
    },
  ])
  const client = fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: {
      "settings.list": () => answered([]),
      "settings.listHere": () => answered(listedOn()),
      "settings.listOn": () => answered([]),
      "accounts.list": () => answered([]),
      "settings.writeHere": (choice) => {
        own = typeof choice.value === "string" ? choice.value : ""
        return answered({ kind: "done", done: { written: choice.id } })
      },
      "code.yours": ({ machine }) => {
        const each = answers[machine] ?? []
        const at = asked.get(machine) ?? 0
        asked.set(machine, at + 1)
        return answered(each.length === 0 ? NOTHING_HANDED : each[Math.min(at, each.length - 1)])
      },
    },
  })
  const called = (machine: string) => client.calls.filter((call) => call.name === "code.yours" && (call.input as { machine: string }).machine === machine).length
  return { client, called }
}

const daemon = (named: string | null, answers: Answers) => daemonWith({ kind: "text", trims: false }, named, answers)

const openedAt = async (client: ReturnType<typeof daemonWith>["client"], here: string) => {
  const clock = manualClock(0)
  const page = (now: number) => (
    <ScrollContext.Provider value={fakeScroll()}><TimersContext.Provider value={clock}>
      <SettingsPage title="Settings"
        first="machines"
        onShown={() => {}}
        call={client.call}
        here={here}
        home={HOME}
        gardens={[]}
        appearance={RESTING_APPEARANCE}
        heard={null}
        secrets={{ given: "given", notGiven: "not given" }}
        machines={[
          { value: "mac", label: here === "mac" ? "This machine" : "mac" },
          { value: "devbox", label: here === "devbox" ? "This machine" : "devbox" },
        ]}
        daemons={new Map()}
        roles={[]}
        mapRoles={[]}
        now={now}
        viewer={TEST_VIEWER}
        onHealth={() => {}} onKit={() => {}}
        updates={null} overlay={null} repositoryBack={() => "Use the way back"} reviewers={null}
      />
    </TimersContext.Provider></ScrollContext.Provider>
  )
  const view = await act(async () => renderOnTheMac(page(0)))
  const ticked = (now: number) => act(async () => void view.rerender(page(now)))
  return { view, clock, ticked }
}

const opened = (client: ReturnType<typeof daemonWith>["client"]) => openedAt(client, "mac")

const folderOf = (machine: string): HTMLElement => document.querySelector(`[data-your-folder="${machine}"]`) as HTMLElement

const said = async (machine: string, words: string): Promise<HTMLElement> => {
  await waitFor(() => expect(folderOf(machine)?.textContent).toContain(words))
  return folderOf(machine)
}

const linesIn = (machine: string): readonly (readonly string[])[] => [...folderOf(machine).querySelectorAll("[data-your-folder-line]")].map((line) => [...line.children].map((one) => one.textContent ?? ""))

describe("your folder in this machine's settings", () => {
  test("with no folder named, the field sits alone: its label says what naming one does, and nothing is said under it", async () => {
    const shown = daemon("", { mac: [{ kind: "unnamed", from: "here" }] })
    await opened(shown.client)
    await waitFor(() => expect(within(folderOf("mac")).queryByRole("status")).toBeNull())
    const folder = folderOf("mac")
    expect([(within(folder).getByRole("textbox", { name: LABEL }) as HTMLInputElement).value, within(folder).queryByRole("alert"), folder.querySelectorAll("p").length, linesIn("mac")]).toEqual(["", null, 0, []])
  })

  test("naming a folder writes the setting, says it is loading, and asks again until the machine says the roles and toolkits that came from it", async () => {
    const shown = daemon("", { mac: [{ kind: "unnamed", from: "here" }, { kind: "unnamed", from: "here" }, { kind: "loading", from: "here", folder: FOLDER }, { kind: "current", plugins: [], from: "here", notes: [], refused: [], folder: FOLDER, roles: ["greeter", "lighter"], toolkits: ["Lamp"] }] })
    const { clock } = await opened(shown.client)
    await waitFor(() => expect(within(folderOf("mac")).queryByRole("status")).toBeNull())
    const field = within(folderOf("mac")).getByRole("textbox", { name: LABEL })
    await act(async () => void fireEvent.change(field, { target: { value: FOLDER } }))
    await act(async () => void fireEvent.keyDown(field, { key: "Enter" }))
    await said("mac", `Loading ${FOLDER}.`)
    await act(async () => clock.advance(YOUR_FOLDER_EVERY_MS))
    await said("mac", "Loaded.")
    expect(linesIn("mac")).toEqual([
      ["Roles from your folder", "greeter, lighter"],
      ["Toolkits from your folder", "Lamp"],
    ])
  })

  test("a page left open learns that the folder became refused: it asks on the beat while it is shown, and no more once it is closed", async () => {
    const current = { kind: "current", plugins: [], from: "here", notes: [], refused: [], folder: FOLDER, roles: ["lighter"], toolkits: [] }
    const shown = daemon(FOLDER, { mac: [current, current, current, { kind: "refused", plugins: [], from: "here", folder: FOLDER, why: OLDER, roles: ["lighter"], toolkits: [], shipped: SHIPPED }] })
    const { view, clock } = await opened(shown.client)
    await said("mac", "Loaded.")
    await act(async () => clock.advance(YOUR_FOLDER_EVERY_MS))
    await act(async () => clock.advance(YOUR_FOLDER_EVERY_MS))
    await said("mac", `Refused: ${OLDER}`)
    const asked = shown.called("mac")
    view.unmount()
    await act(async () => clock.advance(YOUR_FOLDER_EVERY_MS * 3))
    expect([asked, shown.called("mac"), clock.pending()]).toEqual([4, 4, []])
  })

  test("the field is as wide as the path it holds, so the folder reads whole", async () => {
    const long = "/Users/you/work/projects/tend-code-for-the-kettle-team"
    const shown = daemon(long, { mac: [{ kind: "current", plugins: [], from: "here", notes: [], refused: [], folder: long, roles: [], toolkits: [] }] })
    await opened(shown.client)
    const field = within(await said("mac", "Loaded")).getByRole("textbox", { name: LABEL }) as HTMLInputElement
    expect([field.value, field.size > long.length]).toEqual([long, true])
  })

  test("a folder loaded with nothing in it says so", async () => {
    const shown = daemon(FOLDER, { mac: [{ kind: "current", plugins: [], from: "here", notes: [], refused: [], folder: FOLDER, roles: [], toolkits: [] }] })
    await opened(shown.client)
    await said("mac", "Loaded, and it holds no toolkit or role yet.")
    expect(linesIn("mac")).toEqual([])
  })

  test("a folder loaded with some of it refused says so, and shows each refused toolkit or role on its own line under it, its name and then its reason whole", async () => {
    const why = "toolkits/kettle.ts:2:1: Unexpected end of file, and the words after it run on so the line is longer than the column it sits in"
    const shown = daemon(FOLDER, { mac: [{ kind: "current", plugins: [], from: "here", notes: [], refused: [{ name: "toolkits/kettle.ts", why }, { name: "roles/brewer.ts", why: "brewer carries kettle, and toolkits/kettle.ts, which holds it, is refused" }], folder: FOLDER, roles: [], toolkits: ["Lamp"] }] })
    await opened(shown.client)
    await said("mac", "Loaded, but Tend refused 2 of its toolkits and roles.")
    expect(linesIn("mac")).toEqual([
      ["toolkits/kettle.ts", why],
      ["roles/brewer.ts", "brewer carries kettle, and toolkits/kettle.ts, which holds it, is refused"],
      ["Roles from your folder", "none"],
      ["Toolkits from your folder", "Lamp"],
    ])
  })

  test("a refused folder says the daemon's words whole, in sight, and what still runs from it and from Tend's own folder", async () => {
    const shown = daemon(FOLDER, { mac: [{ kind: "refused", plugins: [], from: "here", folder: FOLDER, why: OLDER, roles: ["lighter"], toolkits: ["Lamp"], shipped: SHIPPED }] })
    await opened(shown.client)
    const folder = await said("mac", OLDER)
    const alert = within(folder).getByRole("alert")
    expect([alert.textContent, alert.className.includes("truncate"), alert.getAttribute("title")]).toEqual([`Refused: ${OLDER}`, false, null])
    expect(linesIn("mac")).toEqual([
      ["Roles still running from your folder", "lighter"],
      ["Toolkits still running from your folder", "Lamp"],
      ["Still running from Tend itself", "4 roles and 3 toolkits"],
    ])
  })
})

describe("your folder on a linked machine", () => {
  const onDevboxGroup = (): HTMLElement => document.querySelector('[data-machine-group="devbox"]') as HTMLElement

  const onDevbox = async (answer: unknown) => {
    const shown = daemon(FOLDER, { mac: [{ kind: "unnamed", from: "here" }], devbox: [answer] })
    const opening = await opened(shown.client)
    const macBefore = shown.called("mac")
    return { ...opening, shown, macBefore }
  }

  test("its section says what it was handed from the machine you sit at, under the path named there, asking that machine alone, and holds no field to type a folder in", async () => {
    const { view, shown, macBefore } = await onDevbox({ kind: "current", plugins: [], from: "handed", notes: [], refused: [], folder: FOLDER, roles: ["lighter"], toolkits: [] })
    const folder = await said("devbox", "Loaded.")
    expect([within(folder).getByText("Your folder").textContent, linesIn("devbox"), within(folder).queryByRole("textbox"), within(folder).queryByRole("button"), within(onDevboxGroup()).queryByRole("textbox", { name: LABEL }), within(onDevboxGroup()).queryByRole("button", { name: "Browse" }), shown.called("devbox"), shown.called("mac") - macBefore]).toEqual([
      "Your folder",
      [
        ["Handed from the machine you sit at", FOLDER],
        ["Roles from your folder", "lighter"],
        ["Toolkits from your folder", "none"],
      ],
      null,
      null,
      null,
      null,
      1,
      0,
    ])
  })

  test("with nothing handed it says so, and a folder refused there says that machine's words whole", async () => {
    await onDevbox({ kind: "unnamed", from: "handed" })
    expect((await said("devbox", "Nothing is handed from the machine you sit at.")).querySelectorAll("[data-your-folder-line]").length).toBe(0)
    cleanup()
    await onDevbox({ kind: "refused", plugins: [], from: "handed", folder: FOLDER, why: OLDER, roles: [], toolkits: [], shipped: SHIPPED })
    expect(within(await said("devbox", OLDER)).getByRole("alert").textContent).toBe(`Refused: ${OLDER}`)
  })

  test("the page drawn again, as each tick of the app draws it, asks no machine again", async () => {
    const { ticked, shown } = await onDevbox({ kind: "current", plugins: [], from: "handed", notes: [], refused: [], folder: FOLDER, roles: ["lighter"], toolkits: [] })
    await said("devbox", "lighter")
    await ticked(1_000)
    await ticked(2_000)
    expect(shown.called("devbox")).toBe(1)
  })
})

describe("your folder on a linked machine's own page, as an app talking straight to its daemon sees it", () => {
  test("This machine shows what was handed from the machine you sit at, with no field and no Browse, though its settings list no folder of yours", async () => {
    const shown = daemon(null, { devbox: [{ kind: "current", plugins: [], from: "handed", notes: [], refused: [], folder: FOLDER, roles: ["lighter"], toolkits: [] }] })
    const { view } = await openedAt(shown.client, "devbox")
    const folder = await said("devbox", "Loaded.")
    expect([within(folder).getByText("Your folder").textContent, linesIn("devbox"), within(folder).queryByRole("textbox"), view.queryByRole("button", { name: "Browse" })]).toEqual([
      "Your folder",
      [
        ["Handed from the machine you sit at", FOLDER],
        ["Roles from your folder", "lighter"],
        ["Toolkits from your folder", "none"],
      ],
      null,
      null,
    ])
  })

  test("with nothing handed, This machine there says so", async () => {
    await openedAt(daemon(null, { devbox: [{ kind: "unnamed", from: "handed" }] }).client, "devbox")
    expect((await said("devbox", "Nothing is handed from the machine you sit at.")).querySelectorAll("[data-your-folder-line]").length).toBe(0)
  })

  test("on the machine you sit at, whose daemon names its own folder, the folder is its field with Browse alone, and no handed section is drawn as the page stays open", async () => {
    const shown = daemonWith({ kind: "folder" }, FOLDER, { mac: [{ kind: "current", plugins: [], from: "here", notes: [], refused: [], folder: FOLDER, roles: ["lighter"], toolkits: [] }] })
    const { view, clock } = await openedAt(shown.client, "mac")
    await said("mac", "Loaded.")
    await act(async () => clock.advance(YOUR_FOLDER_EVERY_MS))
    await act(async () => clock.advance(YOUR_FOLDER_EVERY_MS))
    expect([document.querySelectorAll(`[data-your-folder="mac"]`).length, view.queryByText("Handed from the machine you sit at"), view.getAllByRole("button", { name: "Browse" }).length]).toEqual([1, null, 1])
  })
})
