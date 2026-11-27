import "../../test-support/dom"
import { HOME_RUNS } from "../../test-support/home-runs"
import { WINDOW_REACH } from "../kit/offered"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react"

import { answered, failed, fakeClient, type Script } from "../../../../packages/client/src/fake"
import { BuildId, TendyId, type DaemonReport, type MachineLink } from "../../../../packages/protocol/src/index"
import type { Data } from "../../../../packages/view/src/index"
import { PALETTE_TITLE } from "../../../../packages/view/src/palette"
import { FIXTURE_NOW, fixture, fixtureBodies, linkDownFixture } from "../../../../packages/view/src/fake"
import { manualClock, seqIds } from "../../../../packages/world/src/fake"
import { RESTING_APPEARANCE } from "../../test-support/appearance"
import { DESK_SCREENS } from "../../test-support/screens"
import { pickingNothing } from "../../test-support/files"
import { answersBodies } from "../../test-support/pages"
import { fakeScroll } from "../../test-support/scroll"
import { NO_ALERTS } from "../asks/alerts"
import { revealInBrowser } from "../files/downloads"
import { GardenApp, HOME_OPENING, NOW_EVERY_MS } from "../garden-app"
import { NOWHERE, openingOf, type Opening } from "../shell/tabs"
import { fakeVisibility } from "../../test-support/visibility"
import { memoryNotes } from "../../test-support/starts"

afterEach(cleanup)

const MOSS = TendyId.spelled("t-moss")
const HEALTH_OPENING = openingOf([{ kind: "health" }], { kind: "health" })

const reportOf = (startedAt: string, groups: DaemonReport["groups"]): DaemonReport => ({
  build: BuildId.spelled("tend-2026.11.11-b4"),
  startedAt,
  phases: [
    { name: "the folder", ms: 3 },
    { name: "the socket", ms: 9 },
  ],
  groups,
})

const TROUBLE: DaemonReport["groups"] = [{ kind: "error", reason: "failed", subject: "carrying mail", words: "carrying mail: the link to devbox is down", count: 2, firstSeen: "2026-11-11T10:40:00.000Z", lastSeen: "2026-11-11T11:20:00.000Z" }]

const DEVBOX_DOWN = "the link to devbox is down, so daemon.report got no answer"

const scriptOf = (reports: Script["daemon.report"], links: readonly MachineLink[]): Script => ({
  "tendies.transcript": () => answered({ rows: [], older: null, newer: null }),
  "boards.page": answersBodies(fixtureBodies()),
  "tendies.picks": () => answered({ entries: [], ladders: ["agents"] }),
  "settings.listHere": () => answered([]),
  "settings.list": () => answered(HOME_RUNS),
  "machines.links": () => answered(links),
  "daemon.report": reports,
})

const bothAnswer: Script["daemon.report"] = (input) => answered(input.machine === "local" ? reportOf("2026-11-11T09:15:00.000Z", TROUBLE) : reportOf("2026-11-11T10:02:00.000Z", []))

type Every = (ms: number, act: () => void) => () => void

const mountedOn = (data: Data, script: Script, opening: Opening) => {
  const ticks = new Set<{ readonly ms: number; readonly act: () => void }>()
  const every: Every = (ms, act) => {
    const entry = { ms, act }
    ticks.add(entry)
    return () => ticks.delete(entry)
  }
  const client = fakeClient({ live: [], reachable: true, script, stream: [data] })
  render(
    <GardenApp
      stashes={() => NOWHERE}
      starts={memoryNotes().notes}
      client={client}
      clock={manualClock(FIXTURE_NOW)}
      every={every}
      opening={opening}
      viewer={{ timeZone: "UTC", locale: "en-US" }}
      outside={{ open: () => {}, copy: async () => {}, file: async () => ({ kind: "opened" }) }}
      leaves={{ random: () => 0, still: () => false }}
      appearance={RESTING_APPEARANCE}
      ids={seqIds()}
      scroll={fakeScroll()} visibility={fakeVisibility()}
      files={pickingNothing}
      reveal={revealInBrowser}
      alerts={NO_ALERTS}
      updates={null} overlay={null}
      screens={DESK_SCREENS}
      reach={WINDOW_REACH}
    />,
  )
  const tick = (ms: number) => act(async () => [...ticks].filter((entry) => entry.ms === ms).forEach((entry) => entry.act()))
  return { client, tick }
}

const body = () => within(document.body)
const selected = (): string => document.querySelector('[role="tab"][aria-selected="true"]')!.textContent!.trim()
const machineCard = (machine: string): HTMLElement => document.querySelector(`[data-health-machine="${machine}"]`) as HTMLElement
const reportsAsked = (client: ReturnType<typeof fakeClient>): readonly unknown[] => client.calls.filter((call) => call.name === "daemon.report").map((call) => call.input)
const ready = () => waitFor(() => document.querySelector(`[data-region="gardens"] [data-garden="${MOSS}"]`) as HTMLElement)

describe("the health page", () => {
  test("Health in the palette opens its tab, which asks each connected machine for its report, addressed to it, this machine first", async () => {
    const { client } = mountedOn(fixture(), scriptOf(bothAnswer, []), HOME_OPENING)
    await ready()
    await act(async () => void fireEvent.keyDown(document.body, { key: "k", metaKey: true }))
    await act(async () => void fireEvent.change(body().getByRole("combobox", { name: PALETTE_TITLE }), { target: { value: "> health" } }))
    await act(async () => void fireEvent.keyDown(body().getByRole("combobox", { name: PALETTE_TITLE }), { key: "Enter" }))
    expect(selected()).toBe("Health")
    await waitFor(() => expect(machineCard("devbox").textContent).toContain("Build"))
    expect(reportsAsked(client)).toEqual([{ machine: "local" }, { machine: "devbox" }])
    expect([...document.querySelectorAll("[data-health-machine]")].map((card) => card.getAttribute("data-health-machine"))).toEqual(["local", "devbox"])
  })

  test("a machine's report reads its build, since when it runs, its start's phases and what went wrong; a daemon with nothing wrong says so", async () => {
    mountedOn(fixture(), scriptOf(bothAnswer, []), HEALTH_OPENING)
    await waitFor(() => expect(machineCard("devbox").textContent).toContain("Build"))
    const here = within(machineCard("local"))
    expect(here.getByRole("heading", { level: 2 }).textContent).toBe("Home's machinethis machine")
    expect(here.getByText("tend-2026.11.11-b4")).toBeDefined()
    expect(here.getByText("9:15 AM")).toBeDefined()
    expect(here.getByText("Started in 12 ms")).toBeDefined()
    expect(within(here.getByRole("region", { name: "Its start" })).getAllByRole("listitem").map((item) => item.textContent)).toEqual(["the folder3 ms", "the socket9 ms"])
    const [line] = within(here.getByRole("region", { name: "What went wrong" })).getAllByRole("listitem")
    expect(line!.textContent).toBe("carrying mail: the link to devbox is downAbout carrying mail, 2 times, first at 10:40 AM, last at 11:20 AM")
    expect(within(machineCard("devbox")).getByText("Nothing has gone wrong since it started.")).toBeDefined()
  })

  test("a report that fails says why, and the rest of the page stands", async () => {
    const reports: Script["daemon.report"] = (input) => (input.machine === "local" ? answered(reportOf("2026-11-11T09:15:00.000Z", [])) : failed(502, "machine", DEVBOX_DOWN))
    mountedOn(fixture(), scriptOf(reports, []), HEALTH_OPENING)
    await waitFor(() => expect(within(machineCard("devbox")).getByRole("alert").textContent).toBe(`Its report could not be read: ${DEVBOX_DOWN}`))
    expect(within(machineCard("local")).getByText("Nothing has gone wrong since it started.")).toBeDefined()
  })

  test("a machine that is not connected shows the daemon's standing for it in the place of a report, and is not asked", async () => {
    const down: MachineLink = { machine: "devbox", host: "devbox-host", link: { kind: "down", since: "2026-11-11T11:24:00.000Z" }, seen: null, build: null, start: { kind: "steady" }, ownHandOff: { kind: "clear" } }
    const { client } = mountedOn(linkDownFixture(), scriptOf(bothAnswer, [down]), HEALTH_OPENING)
    await waitFor(() => expect(within(machineCard("devbox")).getByRole("status").textContent).toBe("Out of reach since 11:25 AM: no connection could be opened."))
    expect(reportsAsked(client)).toEqual([{ machine: "local" }])
  })

  test("it reads on opening and on Read again, and never on a timer", async () => {
    const { client, tick } = mountedOn(fixture(), scriptOf(bothAnswer, []), HEALTH_OPENING)
    await waitFor(() => expect(reportsAsked(client)).toHaveLength(2))
    await tick(NOW_EVERY_MS)
    await tick(NOW_EVERY_MS)
    expect(reportsAsked(client)).toHaveLength(2)
    await act(async () => void fireEvent.click(body().getByRole("button", { name: "Read again" })))
    await waitFor(() => expect(reportsAsked(client)).toHaveLength(4))
  })

  test("the settings page's This machine section opens Health in its tab", async () => {
    mountedOn(fixture(), scriptOf(bothAnswer, []), HOME_OPENING)
    await ready()
    await act(async () => void fireEvent.keyDown(document.body, { key: ",", metaKey: true }))
    await act(async () => void fireEvent.click(body().getByRole("button", { name: "This machine" })))
    await act(async () => void fireEvent.click(body().getByRole("button", { name: "Health of every machine" })))
    expect(selected()).toBe("Health")
    expect(await body().findByRole("tabpanel", { name: "Health" })).toBeDefined()
  })
})
