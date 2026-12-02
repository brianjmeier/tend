import "../../test-support/dom"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react"

import { answered, fakeClient } from "../../../../packages/client/src/fake"
import { TendyId, type LiveLine, type Row } from "../../../../packages/protocol/src/index"
import { FIXTURE_NOW, fixture, fixtureBodies } from "../../../../packages/view/src/fake"
import { manualClock, seqIds } from "../../../../packages/world/src/fake"
import { NO_ALERTS } from "../asks/alerts"
import { revealInBrowser } from "../files/downloads"
import { GardenApp } from "../garden-app"
import { WINDOW_REACH } from "../kit/offered"
import { openingOf } from "../shell/tabs"
import { fakeStored } from "../stored/fake"
import { RESTING_APPEARANCE } from "../../test-support/appearance"
import { pickingNothing } from "../../test-support/files"
import { answersBodies } from "../../test-support/pages"
import { DESK_SCREENS } from "../../test-support/screens"
import { fakeScroll, type FakeScroll } from "../../test-support/scroll"
import { memoryNotes } from "../../test-support/starts"
import { fakeVisibility, type FakeVisibility } from "../../test-support/visibility"
import type { Anchor } from "./scroll"

afterEach(cleanup)

const MOSS = TendyId.spelled("t-moss")

const rowsOf = (count: number): readonly Row[] =>
  Array.from({ length: count }, (_, n): Row => ({ n, at: "2026-11-11T11:30:00.000Z", row: { kind: "agent", words: `Moss put jar ${n} on the shelf.`, ended: { kind: "whole" } } }))

const standing = (rows: readonly Row[]): LiveLine => ({ kind: "stand", epoch: "e-1", n: rows.length, page: { rows, older: null, newer: null }, open: [], queued: [] })

type Device = { readonly kept: Map<string, string> }

const aDevice = (): Device => ({ kept: new Map() })

type Opened = { readonly scroll: FakeScroll; readonly clock: ReturnType<typeof manualClock>; readonly visibility: FakeVisibility; readonly client: ReturnType<typeof fakeClient> }

const opened = (device: Device, live: readonly LiveLine[]): Opened => {
  const clock = manualClock(FIXTURE_NOW)
  const scroll = fakeScroll()
  scroll.wide = 1440
  scroll.tall = 900
  const visibility = fakeVisibility()
  const client = fakeClient({
    live,
    reachable: true,
    stream: [fixture()],
    script: { "tendies.transcript": () => answered({ rows: [], older: null, newer: null }), "boards.page": answersBodies(fixtureBodies()), "tendies.picks": () => answered({ entries: [], ladders: ["agents"] }) },
  })
  render(
    <GardenApp
      stashes={(key) => ({ read: () => device.kept.get(key) ?? null, write: (text) => void device.kept.set(key, text) })}
      stored={fakeStored()}
      starts={memoryNotes().notes}
      client={client}
      clock={clock}
      every={() => () => {}}
      opening={openingOf([{ kind: "tendy", tendy: MOSS }], { kind: "tendy", tendy: MOSS })}
      viewer={{ timeZone: "UTC", locale: "en-US" }}
      outside={{ open: () => {}, copy: async () => {}, file: async () => ({ kind: "opened" }) }}
      leaves={{ random: () => 0, still: () => false }}
      appearance={RESTING_APPEARANCE}
      ids={seqIds()}
      scroll={scroll}
      visibility={visibility}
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
  return { scroll, clock, visibility, client }
}

const logOf = (): Promise<HTMLElement> =>
  waitFor(() => {
    const log = document.querySelector<HTMLElement>("[data-bubble] [role=log]")
    if (log === null) throw new Error("The bubble shows no transcript yet.")
    return log
  })

const shown = (words: string): Promise<void> =>
  waitFor(() => {
    if (!(document.querySelector("[data-bubble] [role=log]")?.textContent ?? "").includes(words)) throw new Error(`The transcript does not show ${words} yet.`)
  })

const shownRows = (): Promise<void> => shown("Moss put jar 0 on the shelf.")

const readTo = async (at: Opened, anchor: Anchor): Promise<void> => {
  at.scroll.close = false
  at.scroll.at = anchor
  fireEvent.scroll(await logOf())
}

const readToTheEnd = async (at: Opened): Promise<void> => {
  at.scroll.close = true
  fireEvent.scroll(await logOf())
}

const tendyPress = (): HTMLElement => document.querySelector<HTMLElement>("[data-tendy-press]")!

const JAR_30: Anchor = { row: 30, offset: -12 }

const settled = async (at: Opened): Promise<void> => {
  await act(async () => at.clock.advance(300))
}

describe("the chat's place is kept on this device for each Tendy", () => {
  test("a chat left in the middle comes back where it was left when the garden is opened again, and does not jump to the end", async () => {
    const device = aDevice()
    const first = opened(device, [standing(rowsOf(60))])
    await shownRows()
    await readTo(first, JAR_30)
    await settled(first)
    cleanup()
    const again = opened(device, [standing(rowsOf(60))])
    await shownRows()
    const bottoms = again.scroll.bottoms.count
    await settled(again)
    expect([again.scroll.held.at(-1), again.scroll.bottoms.count - bottoms]).toEqual([JAR_30, 0])
  })

  test("a chat left in the middle, the garden closed before its place was written, is still where it was left: closing the window keeps it", async () => {
    const device = aDevice()
    const first = opened(device, [standing(rowsOf(60))])
    await shownRows()
    await readTo(first, JAR_30)
    act(() => first.visibility.hide())
    cleanup()
    const again = opened(device, [standing(rowsOf(60))])
    await shownRows()
    expect(again.scroll.held.at(-1)).toEqual(JAR_30)
  })

  test("folding the bubble and opening it again brings the chat back where it was left", async () => {
    const device = aDevice()
    const at = opened(device, [standing(rowsOf(60))])
    await shownRows()
    await readTo(at, JAR_30)
    fireEvent.click(tendyPress())
    await settled(at)
    const held = at.scroll.held.length
    fireEvent.click(tendyPress())
    await shownRows()
    expect(at.scroll.held.slice(held).at(-1)).toEqual(JAR_30)
  })

  test("leaving for Home's tab and coming back brings the chat back where it was left", async () => {
    const device = aDevice()
    const at = opened(device, [standing(rowsOf(60))])
    await shownRows()
    await readTo(at, JAR_30)
    await settled(at)
    fireEvent.click(within(document.body).getByRole("tab", { name: /Home/ }))
    await act(async () => {})
    const held = at.scroll.held.length
    fireEvent.click(within(document.body).getByRole("tab", { name: /Moss/ }))
    await shownRows()
    expect(at.scroll.held.slice(held).at(-1)).toEqual(JAR_30)
  })

  test("the place is the entry and an offset in it, so new entries that came while away and a different width bring back the same entry", async () => {
    const device = aDevice()
    const first = opened(device, [standing(rowsOf(60))])
    await shownRows()
    await readTo(first, JAR_30)
    await settled(first)
    cleanup()
    const again = opened(device, [standing(rowsOf(90))])
    again.scroll.wide = 700
    await shownRows()
    expect(again.scroll.held.at(-1)).toEqual(JAR_30)
  })

  test("a kept place whose entry is further back than the newest two hundred is shown, not dropped for the end", async () => {
    const device = aDevice()
    const first = opened(device, [standing(rowsOf(60))])
    await shownRows()
    await readTo(first, JAR_30)
    await settled(first)
    cleanup()
    const again = opened(device, [standing(rowsOf(400))])
    await shown("Moss put jar 30 on the shelf.")
    expect(again.scroll.held.at(-1)).toEqual(JAR_30)
  })

  test("a chat left at the end comes back at the end and follows new words as they come", async () => {
    const device = aDevice()
    const first = opened(device, [standing(rowsOf(60))])
    await shownRows()
    await readTo(first, JAR_30)
    await readToTheEnd(first)
    await settled(first)
    cleanup()
    const again = opened(device, [standing(rowsOf(60))])
    await shownRows()
    const bottoms = again.scroll.bottoms.count
    act(() => again.client.tell({ kind: "change", n: 61, change: { kind: "row", row: { n: 60, at: "2026-11-11T11:31:00.000Z", row: { kind: "agent", words: "Moss put jar 60 on the shelf.", ended: { kind: "whole" } } } } }))
    await shown("Moss put jar 60 on the shelf.")
    expect([again.scroll.held, again.scroll.bottoms.count > bottoms]).toEqual([[], true])
  })

  test("a chat still loading its history waits for it, then comes back where it was left", async () => {
    const device = aDevice()
    const first = opened(device, [standing(rowsOf(60))])
    await shownRows()
    await readTo(first, JAR_30)
    await settled(first)
    cleanup()
    const again = opened(device, [])
    await logOf()
    act(() => again.client.tell(standing(rowsOf(60))))
    await shownRows()
    expect([again.scroll.held.at(-1), again.scroll.bottoms.count]).toEqual([JAR_30, 0])
  })
})
