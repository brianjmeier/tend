import { act, fireEvent, render, waitFor, within } from "@testing-library/react"

import { answered, fakeClient, type Script } from "../../../packages/client/src/fake"
import type { Data } from "../../../packages/view/src/index"
import { PALETTE_TITLE } from "../../../packages/view/src/palette"
import { FIXTURE_NOW, fixtureBodies } from "../../../packages/view/src/fake"
import { manualClock, seqIds } from "../../../packages/world/src/fake"
import { NO_ALERTS } from "../src/asks/alerts"
import { revealInBrowser } from "../src/files/downloads"
import { GardenApp, HOME_OPENING } from "../src/garden-app"
import { WINDOW_REACH, type GardenReach } from "../src/kit/offered"
import type { UpdatesPort } from "../src/updates/updates"
import { NOWHERE } from "../src/shell/tabs"
import { RESTING_APPEARANCE } from "./appearance"
import { pickingNothing } from "./files"
import { HOME_RUNS } from "./home-runs"
import { answersBodies } from "./pages"
import { DESK_SCREENS } from "./screens"
import { fakeScroll } from "./scroll"
import { memoryNotes } from "./starts"
import { fakeVisibility } from "./visibility"

export const ON_THE_PAGE: Script = {
  "tendies.transcript": () => answered({ rows: [], older: null, newer: null }),
  "boards.page": answersBodies(fixtureBodies()),
  "tendies.picks": () => answered({ entries: [], ladders: ["agents"] }),
  "settings.listHere": () => answered([]),
  "settings.list": () => answered(HOME_RUNS),
}

type Tick = { readonly ms: number; readonly act: () => void }

export const pageOn = (data: Data, script: Script) => pageAs(data, script, WINDOW_REACH, null)

export const pageAs = (data: Data, script: Script, reach: GardenReach, updates: UpdatesPort | null) => {
  const ticks = new Set<Tick>()
  const every = (ms: number, act: () => void) => {
    const entry = { ms, act }
    ticks.add(entry)
    return () => void ticks.delete(entry)
  }
  const client = fakeClient({ live: [], reachable: true, script: { ...ON_THE_PAGE, ...script }, stream: [data] })
  render(
    <GardenApp
      stashes={() => NOWHERE}
      starts={memoryNotes().notes}
      client={client}
      clock={manualClock(FIXTURE_NOW)}
      every={every}
      opening={HOME_OPENING}
      viewer={{ timeZone: "UTC", locale: "en-US" }}
      outside={{ open: () => {}, copy: async () => {}, file: async () => ({ kind: "opened" }) }}
      leaves={{ random: () => 0, still: () => false }}
      appearance={RESTING_APPEARANCE}
      ids={seqIds()}
      scroll={fakeScroll()}
      visibility={fakeVisibility()}
      files={pickingNothing}
      reveal={revealInBrowser}
      alerts={NO_ALERTS}
      updates={updates}
      overlay={null}
      screens={DESK_SCREENS}
      reach={reach}
    />,
  )
  const tick = (ms: number) => act(async () => [...ticks].filter((entry) => entry.ms === ms).forEach((entry) => entry.act()))
  const callsTo = (name: string): readonly unknown[] => client.calls.filter((call) => call.name === name).map((call) => call.input)
  return { client, tick, callsTo }
}

const page = () => within(document.body)

export const frameShown = (): Promise<HTMLElement> => waitFor(() => document.querySelector<HTMLElement>("[data-shell]")!)

export const jumpedTo = async (query: string): Promise<void> => {
  const shell = await frameShown()
  await act(async () => void fireEvent.click(within(within(shell).getByRole("navigation", { name: "Gardens" })).getByRole("button", { name: /^Jump/ })))
  await act(async () => void fireEvent.change(page().getByRole("combobox", { name: PALETTE_TITLE }), { target: { value: query } }))
  await act(async () => void fireEvent.keyDown(page().getByRole("combobox", { name: PALETTE_TITLE }), { key: "Enter" }))
}

export const glyphed = (press: HTMLElement): readonly [string, boolean] => [press.textContent!.trim(), press.querySelector("svg") !== null]
