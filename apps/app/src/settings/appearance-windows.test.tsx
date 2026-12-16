import "../../test-support/dom"
import { TURNS_AT_ONCE } from "../../test-support/garden-app-harness"

import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react"

import { answered, fakeClient, type FakeClient } from "../../../../packages/client/src/fake"
import type { Data } from "../../../../packages/view/src/index"
import { FIXTURE_NOW, fixture } from "../../../../packages/view/src/fake"
import { manualClock, seqIds } from "../../../../packages/world/src/fake"
import { NO_ALERTS } from "../asks/alerts"
import { revealInBrowser } from "../files/downloads"
import { GardenApp, HOME_OPENING } from "../garden-app"
import { WINDOW_REACH } from "../kit/offered"
import { fakeStored } from "../stored/fake"
import { DAEMON_HOLDS_NOTHING, fakeAppearanceEdge } from "../../test-support/appearance"
import { pickingNothing } from "../../test-support/files"
import { ON_THE_PAGE } from "../../test-support/page"
import { DESK_SCREENS } from "../../test-support/screens"
import { fakeScroll } from "../../test-support/scroll"
import { memoryNotes } from "../../test-support/starts"
import { fakeVisibility } from "../../test-support/visibility"
import { appearanceKept, hearing, keptAppearance, type Appearance } from "./appearance"

afterEach(cleanup)

const HERE = "local"

const saying = (appearance: Appearance): Data => ({ ...fixture(), appearances: [{ machine: HERE, appearance }] })

const listedAs = (value: Appearance) =>
  answered([{ setting: { id: "appearance", path: [], label: "Appearance", control: { kind: "select", options: [{ value: "light", words: "Light" }, { value: "dark", words: "Dark" }, { value: "system", words: "System" }] }, value }, heading: "Tend", chosen: true, from: { kind: "machine" }, above: { kind: "default" }, critical: null, aboveValue: "system", default: "system", items: null }])

const windowOn = async (client: FakeClient) => {
  const edge = fakeAppearanceEdge(DAEMON_HOLDS_NOTHING, false)
  const appearance = await keptAppearance({ ...edge, ...appearanceKept(client.call) })
  const view = render(
    <GardenApp
      stashes={() => ({ read: () => null, write: () => {} })}
      stored={fakeStored()}
      starts={memoryNotes().notes}
      client={hearing(client, appearance)}
      clock={manualClock(FIXTURE_NOW)}
      every={() => () => {}}
      opening={HOME_OPENING}
      viewer={{ timeZone: "UTC", locale: "en-US" }}
      outside={{ open: () => {}, copy: async () => {}, file: async () => ({ kind: "opened" }) }}
      leaves={{ random: () => 0, still: () => false }} turn={TURNS_AT_ONCE}
      appearance={appearance}
      ids={seqIds()}
      scroll={fakeScroll()}
      visibility={fakeVisibility()}
      files={pickingNothing}
      reveal={revealInBrowser}
      alerts={NO_ALERTS}
      updates={null}
      overlay={null}
      screens={DESK_SCREENS}
      reach={WINDOW_REACH}
      platform="other"
    />,
  )
  return { edge, view }
}

test("the theme changed in one window is read in another window of the same daemon without a reload, from the data both are sent", async () => {
  let kept: Appearance = "light"
  const client: FakeClient = fakeClient({
    reachable: true,
    live: [],
    stream: [saying(kept)],
    script: {
      ...ON_THE_PAGE,
      "settings.listHere": () => listedAs(kept),
      "settings.writeHere": (input) => {
        kept = input.value as Appearance
        client.show(saying(kept))
        return answered({ kind: "done", done: { written: "appearance" } })
      },
    },
  })
  const first = await windowOn(client)
  const second = await windowOn(client)
  await act(async () => void fireEvent.click(await waitFor(() => within(first.view.container).getByRole("button", { name: "Dark" }))))
  await waitFor(() => expect(second.edge.painted().at(-1)).toBe("dark"))
  expect([first.edge.painted(), second.edge.painted(), client.calls.filter((call) => call.name === "settings.listHere").length]).toEqual([["light", "dark"], ["light", "dark"], 2])
})
