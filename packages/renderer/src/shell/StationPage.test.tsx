
import "../../test-support/test-dom"
import { setScreenWidth } from "../../test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render, waitFor, within } from "../../test-support/render"

import { createFakeTendClient, type TendBoardSession, type TendBoardStation, type TendBoardMachinePin, type TendStationRequest, type TendStationChange } from "../../../protocol/src/client"
import type { HeaderStateAction, RegionStage } from "../../../kit/src/index"
import { FRAME_TRAITS, MACHINE_FRAME_TRAITS } from "../../../protocol/src/wire-vocabulary"
import { frameRecovery, StationPage, subtitleOf } from "./StationPage"

afterEach(cleanup)

import { MachineRecoveryProvider, NO_MACHINE_RECOVERY, type MachineRecovery } from "./machine-recovery"
const historyDate = (at: string) => new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short" })

const pin: TendBoardMachinePin = { stationId: "prs", machineId: "brian@dev-brian", isThisMachine: false, pinned: "brian@dev-brian", declared: "brian@dev-brian" }

const station = (extra: Partial<TendBoardStation>): TendBoardStation => ({
  id: "prs",
  title: "Pull requests",
  updatedRevision: 0,
  draw: null,
  view: null,
  sessions: [],
  frame: null,
  ...extra,
})

const verbs = { release: () => {}, reload: () => {}, history: () => {}, archiveResting: () => {}, openPage: () => {}, closeTab: () => {} }

const DESKTOP_RECOVERY: MachineRecovery = { signIn: async () => {}, retry: async () => {} }

const mount = (extra: Partial<TendBoardStation>, onRetry?: () => void, offers: readonly HeaderStateAction[] = [], recovery: MachineRecovery = DESKTOP_RECOVERY) =>
  render(
    <MachineRecoveryProvider value={recovery}>
    <StationPage now={0}
      station={station(extra)}
      pin={pin}
      client={createFakeTendClient({ status: "connecting" })}
      verbs={verbs}
      onRefuse={() => {}}
      {...(onRetry === undefined ? {} : { onRetry })}
      offers={offers}
      renderBody={() => <p>the body</p>}
    />
    </MachineRecoveryProvider>,
  )

const slot = () => document.querySelector("[data-page-header] [data-header-state]") as HTMLElement | null
const wordOf = () => slot()?.querySelector("button[aria-controls]") as HTMLButtonElement
const sentenceOf = () => slot()?.querySelector("[data-header-state-detail]")?.textContent ?? null

describe("the station page's frame in the header state slot", () => {
  test("a missing program wears its own word, the daemon's sentence behind it", () => {
    mount({ frame: { kind: "program-missing", detail: "zellij is not on PATH: install zellij 0.44.1 or newer (https://zellij.dev/documentation/installation)." } })
    expect(slot()!.getAttribute("data-header-state")).toBe("broken")
    expect(wordOf().textContent).toBe("Missing program · dev-brian")
    expect(sentenceOf()).toBe("zellij is not on PATH: install zellij 0.44.1 or newer (https://zellij.dev/documentation/installation).")
  })

  test("a failed build: the word and the machine, the detail behind it, and Reload runs the retry", () => {
    let retries = 0
    const view = mount(
      {
        frame: { kind: "reload-failing", detail: "team.view.tsx:88:23 — Cannot find name 'PrFact'." },
      },
      () => {
        retries += 1
      },
    )

    expect(slot()!.getAttribute("data-header-state")).toBe("broken")
    expect(slot()!.getAttribute("role")).toBe("alert")
    expect(wordOf().textContent).toBe("Build failed · dev-brian")
    expect(wordOf().title).toBe("team.view.tsx:88:23 — Cannot find name 'PrFact'.")
    expect(sentenceOf()).toBe("team.view.tsx:88:23 — Cannot find name 'PrFact'.")
    expect(view.queryByRole("button", { name: "Retry connection" })).toBeNull()
    fireEvent.click(view.getByRole("button", { name: "Reload station" }))
    expect(retries).toBe(1)
    expect(view.getAllByRole("alert")).toEqual([slot()!])
    expect(view.getByText("the body")).toBeDefined()
  })

  test("a station on a machine that needs sign-in reads signed out and offers Sign in, not a spinner", () => {
    let presses = 0
    const view = mount({ frame: { kind: "machine-sign-in", detail: 'The machine "dev-brian" needs you to sign in again.' } }, () => {
      presses += 1
    })

    expect(wordOf().textContent).toBe("Signed out · dev-brian")
    expect(sentenceOf()).toBe('The machine "dev-brian" needs you to sign in again.')
    fireEvent.click(view.getByRole("button", { name: "Sign in" }))
    expect(presses).toBe(1)
  })

  test("on a phone a signed-out or unreachable machine is named, with nothing to press", () => {
    for (const frame of [{ kind: "machine-sign-in" as const, detail: "needs sign-in" }, { kind: "machine-unreachable" as const, detail: "unreachable" }]) {
      const view = mount({ frame }, () => {}, undefined, NO_MACHINE_RECOVERY)
      expect(view.queryByRole("button", { name: "Sign in" })).toBeNull()
      expect(view.queryByRole("button", { name: "Retry connection" })).toBeNull()
      cleanup()
    }
  })

  test("every frame's press is the one its trait names, on a machine that can sign in and redial", () => {
    for (const [kind, trait] of [...Object.entries(FRAME_TRAITS), ...Object.entries(MACHINE_FRAME_TRAITS)]) {
      expect([kind, frameRecovery(kind, DESKTOP_RECOVERY)?.verb ?? null]).toEqual([kind, trait.recovery])
    }
  })

  test("a station whose owner is gone names the sessions still in it and offers Send them home", () => {
    let presses = 0
    const detail = 'The session that owned "wf-review" is gone. Inside stays here while it runs, then goes home.'
    const view = mount({ frame: { kind: "owner-gone", detail } }, () => {
      presses += 1
    })

    expect(view.getByText(detail)).toBeTruthy()
    expect(view.queryByRole("button", { name: "Retry connection" })).toBeNull()
    fireEvent.click(view.getByRole("button", { name: "Send them home" }))
    expect(presses).toBe(1)
  })

  test("a failing loop offers Retry, not Reload", () => {
    let retries = 0
    const view = mount({ frame: { kind: "loop-failing", detail: "The loop threw." } }, () => {
      retries += 1
    })

    expect(view.queryByRole("button", { name: "Reload station" })).toBeNull()
    fireEvent.click(view.getByRole("button", { name: "Retry connection" }))
    expect(retries).toBe(1)
  })

  test("a station stopped after a second failure says so with its failure and offers Restart", () => {
    let restarts = 0
    const view = mount({ frame: { kind: "stopped-after-failure", detail: "Stopped: its code failed again after a restart, with nobody listening: boom" } }, () => {
      restarts += 1
    })

    expect(wordOf().textContent).toBe("Stopped · dev-brian")
    expect(sentenceOf()).toBe("Stopped: its code failed again after a restart, with nobody listening: boom")
    expect(view.queryByRole("button", { name: "Retry connection" })).toBeNull()
    fireEvent.click(view.getByRole("button", { name: "Restart" }))
    expect(restarts).toBe(1)
  })

  test("a stopped station and a restarted one both wear the press another station lends, the stopped one beside Restart", () => {
    const fixes: string[] = []
    const lent = [{ label: "Fix in Upkeep", icon: "wrench" as const, onPress: () => fixes.push("pressed") }]
    const stopped = mount({ frame: { kind: "stopped-after-failure", detail: "Stopped: boom" } }, () => {}, lent)
    expect(stopped.getByRole("button", { name: "Restart" })).toBeDefined()
    fireEvent.click(stopped.getByRole("button", { name: "Fix in Upkeep" }))
    cleanup()
    const restarted = mount({ frame: { kind: "restarted-after-failure", detail: "Restarted after boom" } }, () => {}, lent)
    fireEvent.click(restarted.getByRole("button", { name: "Fix in Upkeep" }))
    expect(fixes).toEqual(["pressed", "pressed"])
  })

  test("a station restarted after a failure says so and offers nothing to press", () => {
    const view = mount({ frame: { kind: "restarted-after-failure", detail: "Restarted after its code failed with nobody listening: boom" } }, () => {})

    expect(wordOf().textContent).toBe("Restarted · dev-brian")
    expect(view.queryByRole("button", { name: "Retry connection" })).toBeNull()
    expect(view.queryByRole("button", { name: "Restart" })).toBeNull()
  })

  test("a failing station wears the presses other stations lend it, each with its station's glyph, beside its own recovery", () => {
    const fixes: number[] = []
    const view = mount({ frame: { kind: "loop-failing", detail: "Its loop threw." } }, () => {}, [{ label: "Fix in Upkeep", icon: "wrench", onPress: () => fixes.push(1) }])

    const press = view.getByRole("button", { name: "Fix in Upkeep" })
    expect(press.querySelector("svg.lucide-wrench")).not.toBeNull()
    fireEvent.click(press)
    expect(fixes).toEqual([1])
    expect(sentenceOf()).toBe("Its loop threw.")
  })

  test("a frame that is not a station's failure wears no lent press, and none is lent when no station offers one", () => {
    const lent = [{ label: "Fix in Upkeep", icon: "wrench" as const, onPress: () => {} }]
    const unreachable = mount({ frame: { kind: "station-unavailable", detail: "The machine is gone." } }, () => {}, lent)
    expect(unreachable.queryByRole("button", { name: "Fix in Upkeep" })).toBeNull()
    cleanup()
    const alone = mount({ frame: { kind: "reload-failing", detail: "The build did not finish." } }, () => {})
    expect(alone.queryByRole("button", { name: "Fix in Upkeep" })).toBeNull()
    expect(alone.getByRole("button", { name: "Reload station" })).toBeDefined()
  })

  test("a station its settings refused says it needs settings and offers Configure, never a lent fix or a reload", () => {
    let configures = 0
    const lent = [{ label: "Fix in Upkeep", icon: "wrench" as const, onPress: () => {} }]
    const view = mount({ frame: { kind: "settings-refused", detail: 'The setting "login" of "alpha" is not set.' } }, () => { configures += 1 }, lent)

    expect(wordOf().textContent).toBe("Needs settings · dev-brian")
    expect(view.queryByRole("button", { name: "Fix in Upkeep" })).toBeNull()
    expect(view.queryByRole("button", { name: /Retry|Reload/ })).toBeNull()
    fireEvent.click(view.getByRole("button", { name: "Configure" }))
    expect(configures).toBe(1)
  })

  test("a frame with no retry lent offers no verb", () => {
    const view = mount({ frame: { kind: "station-unavailable", detail: "dev-brian is unreachable." } })

    expect(wordOf().textContent).toBe("Unreachable · dev-brian")
    expect(view.queryByRole("button", { name: /Retry|Reload/ })).toBeNull()
  })

  test("a frame in motion is a status with the leaf in the wind and no verb", () => {
    const view = mount({ frame: { kind: "reconnecting", detail: "dev-brian answered nothing for 20s" } }, () => {})

    expect(slot()!.getAttribute("role")).toBe("status")
    expect(slot()!.getAttribute("data-header-state")).toBe("needs")
    expect(slot()!.querySelector("[data-busy] [data-loader]")).not.toBeNull()
    expect(wordOf().textContent).toBe("Reconnecting · dev-brian")
    expect(sentenceOf()).toBe("dev-brian answered nothing for 20s")
    expect(view.queryByRole("button", { name: /Retry|Reload/ })).toBeNull()
  })

  test("a station that is still building is a status with the leaf in the wind and no verb", () => {
    const view = mount({ frame: { kind: "building", detail: "Building this station; it goes live when its build finishes." } })

    expect(slot()!.getAttribute("role")).toBe("status")
    expect(slot()!.getAttribute("data-header-state")).toBe("needs")
    expect(slot()!.querySelector("[data-busy] [data-loader]")).not.toBeNull()
    expect(wordOf().textContent).toBe("Building · dev-brian")
    expect(sentenceOf()).toBe("Building this station; it goes live when its build finishes.")
    expect(view.queryByRole("button", { name: /Retry|Reload/ })).toBeNull()
  })

  test("no frame, no slot", () => {
    mount({})
    expect(slot()).toBeNull()
  })

  test("a frame that clears under the person's hand hands the focus to the page's title", () => {
    const failed = {
      frame: { kind: "reload-failing", detail: "team.view.tsx:88:23 — Cannot find name 'PrFact'." },
    } as const
    const view = mount(failed, () => {})
    const reload = view.getByRole("button", { name: "Reload station" })
    reload.focus()
    expect(document.activeElement).toBe(reload)

    view.rerender(
      <MachineRecoveryProvider value={DESKTOP_RECOVERY}>
      <StationPage offers={[]} now={0}
        station={station({})}
        pin={pin}
        client={createFakeTendClient({ status: "connecting" })}
        verbs={verbs}
        onRefuse={() => {}}
        onRetry={() => {}}
        renderBody={() => <p>the body</p>}
      />
      </MachineRecoveryProvider>,
    )

    expect(slot()).toBeNull()
    const title = document.querySelector("[data-page-header] [data-page-title]") as HTMLElement
    expect(title.textContent).toBe("Pull requests")
    expect(document.activeElement).toBe(title)
  })
})

describe("the station ⋯'s History (WC-08)", () => {
  test("History reads the change log and lists one row per change — date · author · subject · +a ~c −r — and a row opens to the body and the files", async () => {
    const asked: string[] = []
    const changes: TendStationChange[] = [
      { at: "2026-09-18T09:12:00.000Z", requestId: "replace-2", stationId: "prs", from: "a".repeat(64), to: "b".repeat(64),
        files: { added: ["lib/review-retry.ts"], changed: ["station.ts", "lib/handoff.ts"], removed: [], omitted: 0 },
        author: { kind: "session", id: "wf-review", machine: "brian@dev-brian" }, subject: "Retry a review the agent seat refused", body: "Why: the seat refused once and the PR stalled.\n\nTested: bun test lib/handoff.test.ts" },
      { at: "2026-09-17T18:40:00.000Z", requestId: "reload-1", stationId: "prs", from: null, to: "a".repeat(64),
        files: { added: ["station.ts", "tend.station.ts"], changed: [], removed: [], omitted: 3 }, author: { kind: "user" }, subject: "Reloaded from disk", body: "" },
    ]
    const client = createFakeTendClient({ status: "connecting" }, { stationHistory: async (stationId) => { asked.push(stationId); return changes } })
    const view = render(
      <StationPage offers={[]} now={0} station={station({})} pin={pin} client={client} verbs={verbs} onRefuse={() => {}} renderBody={() => <p>the body</p>} />,
    )
    fireEvent.click(view.getByRole("button", { name: "Context menu" }))
    fireEvent.click(view.getByRole("menuitem", { name: "History" }))
    expect(asked).toEqual(["prs"])
    await view.findByText("Retry a review the agent seat refused")
    const rows = document.querySelectorAll("[data-station-history] [data-station-change]")
    expect([...rows].map((row) => row.getAttribute("data-station-change"))).toEqual(["replace-2", "reload-1"])
    const first = rows[0]!.querySelector("button")!
    expect(first.textContent).toBe(`${historyDate("2026-09-18T09:12:00.000Z")}wf-review · dev-brianRetry a review the agent seat refused+1 ~2 −0`)
    expect(rows[1]!.querySelector("button")!.textContent).toBe(`${historyDate("2026-09-17T18:40:00.000Z")}youReloaded from disk+2 ~0 −0 +3 more`)
    expect(document.querySelector("[data-station-change-detail]")).toBeNull()
    fireEvent.click(first)
    const detail = document.querySelector("[data-station-change-detail]") as HTMLElement
    expect(detail.textContent).toContain("Why: the seat refused once and the PR stalled.")
    expect([...detail.querySelectorAll("li")].map((item) => item.textContent)).toEqual(["+ lib/review-retry.ts", "~ station.ts", "~ lib/handoff.ts"])
    fireEvent.click(first)
    expect(document.querySelector("[data-station-change-detail]")).toBeNull()
  })

  test("a change that landed in a carried tree names the resolved from, the subtree, the slot and the file count beside its delta", async () => {
    const changes: TendStationChange[] = [
      { at: "2026-10-09T09:12:00.000Z", requestId: "carry-back", stationId: "workers", from: "a".repeat(64), to: "b".repeat(64),
        files: { added: ["pi/agent/skills/foo.md"], changed: ["pi/agent/lessons.md"], removed: [], omitted: 0 },
        author: { kind: "session", id: "wf-setup", machine: "brian@dev-brian" }, subject: "Keep the lessons the devbox learned", body: "",
        carried: { slot: "setup", path: "pi/agent", from: "/Users/brian/dev/ai-sharing/brian-setup" } },
    ]
    const client = createFakeTendClient({ status: "connecting" }, { stationHistory: async () => changes })
    const view = render(
      <StationPage offers={[]} now={0} station={station({})} pin={pin} client={client} verbs={verbs} onRefuse={() => {}} renderBody={() => <p>the body</p>} />,
    )
    fireEvent.click(view.getByRole("button", { name: "Context menu" }))
    fireEvent.click(view.getByRole("menuitem", { name: "History" }))
    await view.findByText("Keep the lessons the devbox learned")
    const row = document.querySelector("[data-station-history] [data-station-change] button")!
    expect(row.textContent).toBe(`${historyDate("2026-10-09T09:12:00.000Z")}wf-setup · dev-brianKeep the lessons the devbox learned+1 ~1 −0`)
    fireEvent.click(row)
    const detail = document.querySelector("[data-station-change-detail]") as HTMLElement
    expect(detail.querySelector("[data-station-change-carried]")!.textContent).toBe("Carried back from the setup slot into /Users/brian/dev/ai-sharing/brian-setup/pi/agent")
    expect([...detail.querySelectorAll("li")].map((item) => item.textContent)).toEqual(["+ pi/agent/skills/foo.md", "~ pi/agent/lessons.md"])
  })

  test("on the phone, a tap on the ⋯ sheet's History row opens the history instead of dismissing the sheet", async () => {
    setScreenWidth(390)
    try {
      const asked: string[] = []
      const client = createFakeTendClient({ status: "connecting" }, { stationHistory: async (stationId) => { asked.push(stationId); return [] } })
      const view = render(
        <StationPage offers={[]} now={0} station={station({})} pin={pin} client={client} verbs={verbs} onRefuse={() => {}} renderBody={() => <p>the body</p>} phone />,
      )
      fireEvent.click(view.getByRole("button", { name: "Context menu" }))
      const sheet = document.querySelector("[data-menu-sheet]") as HTMLElement
      expect(view.container.contains(sheet)).toBe(false)
      const history = within(sheet).getByRole("menuitem", { name: "History" })
      fireEvent.pointerDown(history, { pointerType: "touch", isPrimary: true })
      fireEvent.click(history)
      expect(asked).toEqual(["prs"])
      expect(view.getByRole("menu", { name: "History" })).toBeDefined()
      await view.findByText("No in-place change yet")
    } finally {
      setScreenWidth(1440)
    }
  })
})

describe("the requests a station holds (SDK-08)", () => {
  const NOW = Date.parse("2026-09-23T12:00:00.000Z")
  const requests = [
    { id: "req-1", from: { kind: "station" as const, stationId: "backlog" }, to: "prs", kind: "babysit", input: { pr: 41, sessionId: "sess-9" }, openedAt: "2026-09-23T11:46:00.000Z", outcome: { state: "pending" as const } },
    { id: "req-2", from: { kind: "user" as const }, to: "prs", kind: "x-unheard-of", input: ["raw", 1], openedAt: "2026-09-23T10:00:00.000Z", outcome: { state: "pending" as const } },
  ]
  const LINE = "1 from Backlog waiting for an answer · 1 you sent, still waiting"
  const named = { station: (id: string) => ({ backlog: "Backlog", pantry: "Pantry" } as Record<string, string>)[id], session: () => undefined }
  const asked = (id: string, openedAt: string): TendStationRequest =>
    ({ id, from: { kind: "station", stationId: "prs" }, to: "pantry", kind: "database", input: null, openedAt, outcome: { state: "pending" } })
  const ignore = () => {}
  const page = (client: ReturnType<typeof createFakeTendClient>, extra: Partial<TendBoardStation>, onRefuse: (error: unknown) => void = ignore) => (
    <StationPage offers={[]}
      station={station(extra)}
      pin={pin}
      client={client}
      verbs={verbs}
      onRefuse={onRefuse}
      now={NOW}
      names={named}
      renderBody={() => <p>the body</p>}
    />
  )

  test("fresh, in-flight requests leave the header without a request line, however many stand", async () => {
    let reads = 0
    const fresh = [asked("db-1", "2026-09-23T11:59:00.000Z"), { ...requests[0]!, openedAt: "2026-09-23T11:58:00.000Z" }]
    const view = render(page(createFakeTendClient({ status: "connecting" }, { listRequests: async () => { reads += 1; return fresh } }), { requests: { waiting: 8, asked: 9 } }))
    await Promise.resolve()
    await Promise.resolve()
    expect(reads).toBe(1)
    expect(document.querySelector("[data-request-count]")).toBeNull()
    expect(view.container.textContent).not.toContain("outgoing")
  })

  test("two database requests to Pantry past the threshold read as one line, and pressing it lists both with their age", async () => {
    const stuck = [asked("db-1", "2026-09-23T11:50:00.000Z"), asked("db-2", "2026-09-23T11:40:00.000Z"), asked("db-3", "2026-09-23T11:59:00.000Z")]
    const view = render(page(createFakeTendClient({ status: "connecting" }, { listRequests: async () => stuck }), { requests: { waiting: 0, asked: 3 } }))
    fireEvent.click(await view.findByRole("button", { name: "2 waiting on Pantry for a database" }))
    const rows = [...document.querySelectorAll("[data-request-list] [data-request]")]
    expect(rows.map((row) => row.getAttribute("data-request"))).toEqual(["db-1", "db-2"])
    expect(rows[0]!.textContent).toContain("10m")
    expect(rows[1]!.textContent).toContain("20m")
  })

  test("its bounded wider popover lists literal kinds and discloses exact JSON", async () => {
    const view = render(page(createFakeTendClient({ status: "connecting" }, { listRequests: async () => requests }), { requests: { waiting: 2, asked: 0 } }))
    const count = await view.findByRole("button", { name: LINE })
    fireEvent.click(count)
    await view.findByText("from Backlog")
    const popover = view.getByRole("region", { name: "Requests" })
    expect(popover.className).toContain("w-[560px]")
    expect(popover.className).toContain("max-h-[70vh]")
    const rows = [...document.querySelectorAll("[data-request-list] [data-request]")]
    expect(rows.map((row) => row.querySelector("[data-request-kind]")!.textContent)).toEqual(["babysit", "x-unheard-of"])
    expect([...document.querySelectorAll("[data-request-list] pre")].map((block) => block.textContent)).toEqual([
      JSON.stringify({ pr: 41, sessionId: "sess-9" }, null, 2),
      JSON.stringify(["raw", 1], null, 2),
    ])
    expect(rows[0]!.textContent).toContain("14m")
    expect(rows[0]!.querySelector("[data-request-full='input']")?.hasAttribute("open")).toBe(false)
    expect(rows[1]!.textContent).toContain("from you")
    expect([...document.querySelector("[data-request-list]")!.querySelectorAll("button")].map((button) => button.textContent)).toEqual(["Refuse", "Refuse"])
    expect(document.body.textContent!.toLowerCase()).not.toContain("inbox")
    fireEvent.click(count)
    expect(document.querySelector("[data-request-list]")).toBeNull()
  })

  test("the requests are read again as the station's requests move, and the line follows them", async () => {
    let answer: typeof requests = requests
    let reads = 0
    const client = createFakeTendClient({ status: "connecting" }, { listRequests: async () => { reads += 1; return answer } })
    const view = render(page(client, { requests: { waiting: 2, asked: 0 }, updatedRevision: 7 }))
    fireEvent.click(await view.findByRole("button", { name: LINE }))
    await view.findByText("from you")
    expect(reads).toBe(1)

    answer = [requests[0]!]
    view.rerender(page(client, { requests: { waiting: 1, asked: 0 }, updatedRevision: 8 }))
    await view.findByRole("button", { name: "1 from Backlog waiting for an answer" })
    expect(reads).toBe(2)
    expect(view.queryByText("from you")).toBeNull()

    view.rerender(page(client, { requests: { waiting: 1, asked: 0 }, updatedRevision: 8, title: "Renamed" }))
    expect(reads).toBe(2)
  })

  test("a station nothing waits for and that asked nothing reads nothing and shows no line", async () => {
    let reads = 0
    render(page(createFakeTendClient({ status: "connecting" }, { listRequests: async () => { reads += 1; return requests } }), {}))
    await Promise.resolve()
    expect(reads).toBe(0)
    expect(document.querySelector("[data-request-count]")).toBeNull()
  })

  test("Refuse by hand: a pending row's reason goes to requests.settle as the person, and the refused row leaves the stuck list", async () => {
    const refusals: [string, string, string][] = []
    let answer: readonly TendStationRequest[] = requests
    const client = createFakeTendClient({ status: "connecting" }, {
      listRequests: async () => answer,
      refuseRequest: async (stationId, id, refusal) => {
        refusals.push([stationId, id, refusal])
        answer = answer.map((request) => (request.id === id
          ? { ...request, outcome: { state: "refused" as const, refusal, at: "2026-09-23T11:59:00.000Z", by: { kind: "user" as const } } }
          : request))
      },
    })
    const view = render(page(client, { requests: { waiting: 2, asked: 0 } }))
    fireEvent.click(await view.findByRole("button", { name: LINE }))
    await view.findByText("from Backlog")
    fireEvent.click(view.getByRole("button", { name: "Refuse babysit from Backlog" }))
    const field = view.getByRole("textbox", { name: "Why not, in one line" })
    fireEvent.input(field, { target: { value: "PRs is not taking hand-offs today." } })
    fireEvent.keyDown(field, { key: "Enter" })
    expect(refusals).toEqual([["prs", "req-1", "PRs is not taking hand-offs today."]])
    await view.findByRole("button", { name: "1 you sent, still waiting" })
    expect(document.querySelector('[data-request="req-1"]')).toBeNull()
    expect(view.getByRole("button", { name: "Refuse x-unheard-of from you" })).toBeDefined()
  })

  test("a refusal the daemon refuses stands under the row's field, and the row stays pending", async () => {
    const client = createFakeTendClient({ status: "connecting" }, {
      listRequests: async () => requests,
      refuseRequest: async (_stationId, id) => { throw new Error(`Request "${id}" is already settled; a request is answered once.`) },
    })
    const shellRefusals: unknown[] = []
    const view = render(page(client, { requests: { waiting: 2, asked: 0 } }, (error) => shellRefusals.push(error)))
    fireEvent.click(await view.findByRole("button", { name: LINE }))
    await view.findByText("from Backlog")
    fireEvent.click(view.getByRole("button", { name: "Refuse babysit from Backlog" }))
    fireEvent.input(view.getByRole("textbox"), { target: { value: "No." } })
    fireEvent.click(view.getByRole("button", { name: /^Refuse$/ }))
    const alert = await view.findByRole("alert")
    expect(alert.textContent).toBe('Request "req-1" is already settled; a request is answered once.')
    expect(document.querySelector('[data-request="req-1"]')!.getAttribute("data-request-state")).toBe("pending")
    expect(shellRefusals).toEqual([])
  })

  test("Escape in the reason field puts the field away and leaves the list open, focus back on the row's Refuse; the next Escape closes the list", async () => {
    const view = render(page(createFakeTendClient({ status: "connecting" }, { listRequests: async () => requests }), { requests: { waiting: 2, asked: 0 } }))
    fireEvent.click(await view.findByRole("button", { name: LINE }))
    await view.findByText("from Backlog")
    fireEvent.click(view.getByRole("button", { name: "Refuse babysit from Backlog" }))
    const field = view.getByRole("textbox", { name: "Why not, in one line" })
    fireEvent.input(field, { target: { value: "Later." } })
    fireEvent.keyDown(field, { key: "Escape" })
    expect(document.querySelector("[data-request-list]")).not.toBeNull()
    expect(view.queryByRole("textbox")).toBeNull()
    const refuse = view.getByRole("button", { name: "Refuse babysit from Backlog" })
    expect(document.activeElement).toBe(refuse)
    fireEvent.keyDown(refuse, { key: "Escape" })
    expect(document.querySelector("[data-request-list]")).toBeNull()
    expect(document.activeElement).toBe(view.getByRole("button", { name: LINE }))
  })

  test("a press outside that closes the list while a row's Refuse holds focus hands focus back to the line", async () => {
    const view = render(page(createFakeTendClient({ status: "connecting" }, { listRequests: async () => requests }), { requests: { waiting: 2, asked: 0 } }))
    fireEvent.click(await view.findByRole("button", { name: LINE }))
    await view.findByText("from Backlog")
    view.getByRole("button", { name: "Refuse babysit from Backlog" }).focus()
    fireEvent.pointerDown(view.getByText("the body"))
    expect(document.querySelector("[data-request-list]")).toBeNull()
    expect(document.activeElement).toBe(view.getByRole("button", { name: LINE }))
  })
})

describe("an authored ⋯ entry that opens something the view owns", () => {
  test("the shell hands the view its opaque key and asks the daemon nothing; the author's groups lead the one menu", () => {
    const opened: string[] = []
    const dispatched: string[] = []
    const client = { ...createFakeTendClient({ status: "connecting" }), dispatchAction: async (_station: string, action: string) => { dispatched.push(action); return {} } }
    render(
      <StationPage offers={[]} now={0}
        station={station({ presentation: { menu: [{ id: "now", label: "Do it now", action: "now", group: "acts" }, { id: "sheet", label: "Open the sheet", opens: "any-opaque-key", group: "reads" }] } })}
        pin={pin}
        client={client}
        verbs={verbs}
        onRefuse={() => {}}
        onOpen={(key) => opened.push(key)}
        renderBody={() => <p>the body</p>}
      />,
    )
    fireEvent.click(document.querySelector("button[aria-label='Context menu']")!)
    const menu = document.querySelector("[role='menu']") as HTMLElement
    const rows = [...menu.querySelectorAll("[role='menuitem'], [role='separator']")].map((row) => row.getAttribute("role") === "separator" ? "—" : row.textContent)
    expect(rows.slice(0, 4)).toEqual(["Do it now", "—", "Open the sheet", "—"])
    fireEvent.click(within(menu).getByText("Open the sheet"))
    expect(opened).toEqual(["any-opaque-key"])
    expect(dispatched).toEqual([])
    expect(document.querySelector("[role='menu']")).toBeNull()
  })
})

describe("an authored ⋯ entry disabled with a reason", () => {
  test("draws disabled with the reason as its tooltip, dispatches and opens nothing, and focus walks past it", () => {
    const opened: string[] = []
    const dispatched: string[] = []
    const client = { ...createFakeTendClient({ status: "connecting" }), dispatchAction: async (_station: string, action: string) => { dispatched.push(action); return {} } }
    render(
      <StationPage offers={[]} now={0}
        station={station({ presentation: { menu: [
          { id: "wrap", label: "Wrap up now", action: "wrap", disabled: { reason: "AFK is on" } },
          { id: "sheet", label: "Calendars", opens: "calendars", disabled: { reason: "No calendars yet" } },
          { id: "now", label: "Do it now", action: "now" },
        ] } })}
        pin={pin}
        client={client}
        verbs={verbs}
        onRefuse={() => {}}
        onOpen={(key) => opened.push(key)}
        renderBody={() => <p>the body</p>}
      />,
    )
    fireEvent.click(document.querySelector("button[aria-label='Context menu']")!)
    const menu = document.querySelector("[role='menu']") as HTMLElement
    const wrap = within(menu).getByText("Wrap up now").closest("button") as HTMLButtonElement
    const calendars = within(menu).getByText("Calendars").closest("button") as HTMLButtonElement
    expect([wrap.disabled, wrap.title]).toEqual([true, "AFK is on"])
    expect([calendars.disabled, calendars.title]).toEqual([true, "No calendars yet"])
    expect(document.activeElement).toBe(within(menu).getByText("Do it now").closest("button"))
    fireEvent.click(wrap)
    fireEvent.click(calendars)
    expect(dispatched).toEqual([])
    expect(opened).toEqual([])
    expect(document.querySelector("[role='menu']")).not.toBeNull()
  })
})

describe("phone station recovery keeps navigation separate", () => {
  afterEach(() => setScreenWidth(1440))

  const STUCK_ASK: TendStationRequest = { id: "db-1", from: { kind: "station", stationId: "prs" }, to: "pantry", kind: "database", input: null, openedAt: "2026-09-23T11:00:00.000Z", outcome: { state: "pending" } }
  const phonePage = (extra: Partial<TendBoardStation>, calls: string[]) => (
    <StationPage
      phone
      station={station(extra)}
      pin={pin}
      client={createFakeTendClient({ status: "connecting" }, { listRequests: async (id) => { calls.push(`requests:${id}`); return [STUCK_ASK] } })}
      verbs={verbs}
      nav={{ back: "Home", forward: "Workers", onBack: () => calls.push("back"), onForward: () => calls.push("forward") }}
      onRefuse={() => {}}
      onRetry={() => calls.push("retry")}
      offers={[{ label: "Fix in Upkeep", icon: "wrench", onPress: () => calls.push("fix") }]}
      now={Date.parse("2026-09-23T12:00:00.000Z")}
      names={{ station: (id) => (id === "pantry" ? "Pantry" : undefined), session: () => undefined }}
      renderBody={() => <p>the body</p>}
    />
  )

  test("Reload station and outgoing requests retain their actions beneath the navigation row", async () => {
    setScreenWidth(390)
    const calls: string[] = []
    const view = render(phonePage({ frame: { kind: "reload-failing", detail: "The station could not load." }, requests: { waiting: 0, asked: 1 } }, calls))
    const status = view.getByRole("group", { name: "Station status and requests" })
    const header = view.container.querySelector("[data-page-header]") as HTMLElement
    expect(within(header).getByText("Pull requests")).toBeDefined()
    expect(within(header).getByRole("button", { name: "Context menu" })).toBeDefined()
    fireEvent.click(within(header).getByRole("button", { name: "Back" }))
    fireEvent.click(within(header).getByRole("button", { name: "Forward" }))
    expect(within(header).queryByRole("alert")).toBeNull()
    const recovery = within(status).getByRole("button", { name: "Reload station" })
    fireEvent.click(recovery)
    fireEvent.click(within(status).getByRole("button", { name: "Fix in Upkeep" }))
    const requests = await within(status).findByRole("button", { name: "1 waiting on Pantry for a database" })
    fireEvent.click(requests)
    await view.findByRole("region", { name: "Requests" })
    expect(calls).toEqual(["requests:prs", "back", "forward", "retry", "fix"])
    expect(view.getAllByRole("alert")).toHaveLength(1)
  })

  test("recovering while the secondary action holds focus returns focus to the station title", async () => {
    setScreenWidth(390)
    const calls: string[] = []
    const view = render(phonePage({ frame: { kind: "loop-failing", detail: "Loop failed." }, requests: { waiting: 0, asked: 1 } }, calls))
    const group = view.getByRole("group", { name: "Station status and requests" })
    within(group).getByRole("button", { name: "Retry connection" }).focus()
    view.rerender(phonePage({ requests: { waiting: 0, asked: 1 } }, calls))
    const title = view.container.querySelector("[data-page-title]") as HTMLElement
    expect(title.contains(document.activeElement)).toBe(true)
    expect(document.activeElement?.textContent).toBe("Pull requests")
    expect(await view.findByRole("button", { name: "1 waiting on Pantry for a database" })).toBeDefined()
  })

  test("a healthy station without requests has no empty secondary group", () => {
    setScreenWidth(390)
    const view = render(phonePage({}, []))
    expect(view.queryByRole("group", { name: "Station status and requests" })).toBeNull()
    expect(view.getByRole("button", { name: "Context menu" })).toBeDefined()
    expect(view.getByText("Pull requests")).toBeDefined()
  })
})

describe("the station's model menu", () => {
  const live: TendBoardSession = {
    id: "s-1", callsign: "called-s-1", identityRevision: 0, displayName: "one", alive: true, machine: "local", terminal: "zellij",
    mail: { revision: 0, count: 0 }, card: { station: null, agent: null },
    conversation: { program: "pi", status: "idle", revision: 1, epoch: 1, pendingRequests: 0, asks: { waiting: 0, open: 0 } },
  }
  const catalog = { models: [{ provider: "litellm", id: "openai/us/gpt-5.6-luna", name: "GPT 5.6 Luna" }] }

  test("reopened while discovery is still out, it shows the last known list at once", async () => {
    const fake = createFakeTendClient({ status: "connecting" })
    let answer: (value: unknown) => void = () => {}
    let reads = 0
    const agentInfo = () => {
      reads += 1
      return reads === 1 ? Promise.resolve(catalog) : new Promise<unknown>((resolve) => { answer = resolve })
    }
    const client = { ...fake, chat: { ...fake.chat, agentInfo } }
    const open = (view: ReturnType<typeof render>) => {
      fireEvent.click(view.getByRole("button", { name: "Context menu" }))
      fireEvent.click(view.getByRole("menuitem", { name: /Default model/ }))
    }
    const view = render(
      <StationPage now={0} station={station({ sessions: [live] })} pin={pin} client={client} verbs={verbs} onRefuse={() => {}} offers={[]} renderBody={() => null} />,
    )
    open(view)
    await view.findByRole("menuitemradio", { name: /GPT 5.6 Luna/ })
    cleanup()

    const again = render(
      <StationPage now={0} station={station({ sessions: [live] })} pin={pin} client={client} verbs={verbs} onRefuse={() => {}} offers={[]} renderBody={() => null} />,
    )
    open(again)
    expect(reads).toBe(2)
    expect(again.getByRole("menuitemradio", { name: /GPT 5.6 Luna/ })).toBeDefined()
    expect(again.getByRole("status").textContent).toBe("Refreshing the list…")
    answer(catalog)
    await waitFor(() => expect(again.queryByRole("status")).toBeNull())
  })
})

describe("the station header counts every session the station holds", () => {
  const reviewer = (id: string, alive: boolean): TendBoardStation["sessions"][number] => ({
    id,
    callsign: `called-${id}`,
    identityRevision: 0,
    displayName: "Safety reviewer",
    alive,
    machine: "dev-brian",
    terminal: "zellij",
    mail: { revision: 0, count: 0 },
    card: { station: null, agent: null },
    unlisted: true,
    ...(alive ? { conversation: { program: "pi", status: "running", revision: 1, epoch: 1, pendingRequests: 0, asks: { waiting: 0, open: 0 } } } : {}),
  })

  test("reviewers spawned unlisted, as Safety spawns them, count as sessions and live ones", () => {
    const safety = station({ id: "safety", title: "Safety", sessions: [reviewer("r1", true), reviewer("r2", true), reviewer("r3", false)] })
    expect(subtitleOf(safety, "dev-brian")).toBe("dev-brian · 3 sessions · 2 live")
  })
})
