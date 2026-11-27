import "../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"

import { answered, fakeClient } from "../../../../packages/client/src/fake"
import { TendyId } from "../../../../packages/protocol/src/index"
import { manualClock } from "../../../../packages/world/src/fake"
import { OnTheMac } from "../../test-support/reach"
import { TimersContext } from "../kit/timers"
import { BarStop } from "./bar-stop"
import { NOTHING_HELD, type Held } from "./conversation"
import { OwnFrame } from "../descriptions/frame-state"

afterEach(cleanup)

const MOSS = TendyId.spelled("t-moss")

const Around = ({ children }: { readonly children: ReactNode }) => (
  <TimersContext.Provider value={manualClock(0)}>
    <OnTheMac>
      <OwnFrame>{children}</OwnFrame>
    </OnTheMac>
  </TimersContext.Provider>
)

const stopping = (working: boolean) => {
  const client = fakeClient({ live: [], reachable: true, stream: [], script: { "tendies.stop": () => answered({ kind: "stopped", stopping: true, withdrawn: [{ words: "and also this", files: [] }] }) } })
  const held: Held[] = []
  const refused: string[] = []
  const view = render(<BarStop client={client} tendy={MOSS} working={working} onHeld={(change) => void held.push(change(NOTHING_HELD))} onRefused={(why) => void refused.push(why)} />, { wrapper: Around })
  return { view, client, held, refused }
}

test("Stop in the bar stops the Tendy's turn, says it is stopping, and what was queued goes back into its empty box", async () => {
  const { view, client, held } = stopping(true)
  fireEvent.click(view.getByRole("button", { name: "Stop" }))
  expect(await view.findByRole("button", { name: "Stopping…" })).toBeTruthy()
  expect(client.calls.filter((call) => call.name === "tendies.stop").map((call) => call.input)).toEqual([{ tendy: MOSS }])
  await waitFor(() => expect(held.map((one) => one.draft)).toEqual(["and also this"]))
})

test("a Tendy that is not working has nothing to stop", () => {
  const { view } = stopping(false)
  expect((view.getByRole("button", { name: "Stop" }) as HTMLButtonElement).disabled).toBe(true)
})
