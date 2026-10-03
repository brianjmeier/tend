import "../../renderer/test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, render } from "../../renderer/test-support/render"

import { Row } from "./rows"
import { HourRail, TimeBand, type RailBounds } from "./time-rail"

afterEach(cleanup)

const HOUR = 60 * 60 * 1000
const utc = (iso: string): number => Date.parse(iso)

const WORKING: RailBounds = { start: utc("2026-09-23T06:00:00Z"), end: utc("2026-09-23T14:00:00Z"), hours: 8 }
const LABELS = ["08:00", "09:00", "10:00", "11:00", "12:00", "13:00", "14:00", "15:00"]

const railOf = (view: ReturnType<typeof render>): HTMLElement => view.container.querySelector("[data-hour-rail]") as HTMLElement
const nowLineOf = (view: ReturnType<typeof render>): HTMLElement | null => view.container.querySelector("[data-now-line]")
const bandsOf = (view: ReturnType<typeof render>): HTMLElement[] => [...view.container.querySelectorAll<HTMLElement>("[data-time-band]")]

describe("the hour rail", () => {
  test("a rail beginning at 16:40 places whole-hour marks at 17:00, 18:00 and 19:00, not at 16:40, and ends at 20:00", () => {
    const start = utc("2026-09-21T19:40:00Z")
    const end = utc("2026-09-21T23:00:00Z")
    const firstHourAt = utc("2026-09-21T20:00:00Z")
    const partial: RailBounds = { start, end, hours: (end - start) / HOUR }
    const view = render(
      <HourRail bounds={partial} firstHourAt={firstHourAt} hours={["17:00", "18:00", "19:00"]} now={start} nowLabel="16:40">
        <TimeBand span={{ start: utc("2026-09-21T21:30:00Z"), end: utc("2026-09-21T22:00:00Z") }}>Review the intake</TimeBand>
      </HourRail>,
    )
    const rail = railOf(view)
    const offset = (at: number): number => ((at - start) / HOUR) * 64
    const ruleOffsets = [...rail.querySelectorAll<HTMLElement>("[data-hour-rule]")].map((rule) => parseFloat(rule.style.top))
    for (const [index, at] of [firstHourAt, firstHourAt + HOUR, firstHourAt + 2 * HOUR].entries()) expect(ruleOffsets[index]).toBeCloseTo(offset(at), 5)
    expect([...rail.querySelectorAll<HTMLElement>("[data-hour]")].map((label) => label.textContent)).toEqual(["17:00", "18:00", "19:00"])
    expect(parseFloat((rail.querySelector("[data-rail-lanes]") as HTMLElement).style.height)).toBeCloseTo(offset(end), 5)
    expect((rail.querySelector("[data-now-line]") as HTMLElement).style.top).toBe("0px")
    expect(parseFloat(bandsOf(view)[0]!.style.top)).toBeCloseTo(offset(utc("2026-09-21T21:30:00Z")), 5)
    expect(bandsOf(view)[0]!.style.height).toBe("32px")
  })

  test("draws the caller's label at each hour, in order, and stands as tall as its hours", () => {
    const view = render(<HourRail bounds={WORKING} firstHourAt={WORKING.start} hours={LABELS} />)
    const labels = [...railOf(view).querySelectorAll("[data-hour]")]
    expect(labels.map((label) => label.textContent)).toEqual(LABELS)
    expect(labels.map((label) => (label as HTMLElement).style.top)).toEqual(LABELS.map((_, index) => `${index * 64 - 6}px`))
    expect((railOf(view).querySelector("[data-rail-hours]") as HTMLElement).style.height).toBe(`${8 * 64}px`)
  })

  test("a rule crosses the rail at every hour, under the lanes", () => {
    const view = render(<HourRail bounds={WORKING} firstHourAt={WORKING.start} hours={LABELS} />)
    const rules = [...railOf(view).querySelectorAll<HTMLElement>("[data-hour-rule]")]
    expect(rules.map((rule) => rule.style.top)).toEqual(LABELS.map((_, index) => `${index * 64}px`))
  })

  test("the now-line crosses the rail at now's offset, in the accent, carrying the caller's stamp", () => {
    const view = render(<HourRail bounds={WORKING} firstHourAt={WORKING.start} hours={LABELS} now={utc("2026-09-23T08:15:00Z")} nowLabel="10:15" />)
    const line = nowLineOf(view)!
    expect(line.style.top).toBe("144px")
    expect(line.className).toContain("border-accent")
    expect(line.textContent).toBe("10:15")
  })

  test("the stamp stands in the hour column, off the lanes: right-aligned to the rule's start, never over a lane's right edge", () => {
    const view = render(<HourRail bounds={WORKING} firstHourAt={WORKING.start} hours={LABELS} now={utc("2026-09-23T08:15:00Z")} nowLabel="10:15" />)
    const stamp = nowLineOf(view)!.querySelector("[data-now-stamp]") as HTMLElement
    expect(stamp.textContent).toBe("10:15")
    expect(stamp.style.left).toBe("0px")
    expect(stamp.style.width).toBe("44px")
    expect(stamp.className).toContain("text-right")
    expect(stamp.className).not.toContain("right-0")
  })

  test("outside the rail's hours there is no now-line", () => {
    const before = render(<HourRail bounds={WORKING} firstHourAt={WORKING.start} hours={LABELS} now={WORKING.start - HOUR} nowLabel="07:00" />)
    expect(nowLineOf(before)).toBeNull()
    cleanup()
    const after = render(<HourRail bounds={WORKING} firstHourAt={WORKING.start} hours={LABELS} now={WORKING.end + HOUR} nowLabel="17:00" />)
    expect(nowLineOf(after)).toBeNull()
    cleanup()
    const unknown = render(<HourRail bounds={WORKING} firstHourAt={WORKING.start} hours={LABELS} />)
    expect(nowLineOf(unknown)).toBeNull()
  })

  test("the caller's lanes stand beside the hours, on a column as tall as the rail", () => {
    const view = render(
      <HourRail bounds={WORKING} firstHourAt={WORKING.start} hours={LABELS}>
        <div data-lane="you" />
        <div data-lane="workers" />
      </HourRail>,
    )
    const lanes = railOf(view).querySelector("[data-rail-lanes]") as HTMLElement
    expect(lanes.style.height).toBe(`${8 * 64}px`)
    expect(lanes.querySelectorAll("[data-lane]").length).toBe(2)
  })
})

describe("the time band", () => {
  test("positions its rows on the rail by its span", () => {
    const view = render(
      <HourRail bounds={WORKING} firstHourAt={WORKING.start} hours={LABELS}>
        <TimeBand span={{ start: WORKING.start + 2 * HOUR, end: WORKING.start + 3.5 * HOUR }}>
          <Row name="Close the loop" state="working" word="working" age="" />
        </TimeBand>
      </HourRail>,
    )
    const [band] = bandsOf(view)
    expect(band!.style.top).toBe("128px")
    expect(band!.style.height).toBe("96px")
    expect(band!.textContent).toContain("Close the loop")
  })

  test("a band that begins before the rail is cut at the top and keeps what is on the rail", () => {
    const view = render(
      <HourRail bounds={WORKING} firstHourAt={WORKING.start} hours={LABELS}>
        <TimeBand span={{ start: WORKING.start - HOUR, end: WORKING.start + HOUR }}>early</TimeBand>
      </HourRail>,
    )
    const [band] = bandsOf(view)
    expect(band!.style.top).toBe("0px")
    expect(band!.style.height).toBe("64px")
  })

  test("a band wholly outside the rail draws nothing", () => {
    const view = render(
      <HourRail bounds={WORKING} firstHourAt={WORKING.start} hours={LABELS}>
        <TimeBand span={{ start: WORKING.end + HOUR, end: WORKING.end + 2 * HOUR }}>tonight</TimeBand>
      </HourRail>,
    )
    expect(bandsOf(view)).toEqual([])
    expect(view.queryByText("tonight")).toBeNull()
  })

  test("a band scales with the rail's own hour-height", () => {
    const view = render(
      <HourRail bounds={WORKING} firstHourAt={WORKING.start} hours={LABELS} hourPx={40}>
        <TimeBand span={{ start: WORKING.start + HOUR, end: WORKING.start + 2 * HOUR }}>one hour</TimeBand>
      </HourRail>,
    )
    const [band] = bandsOf(view)
    expect(band!.style.top).toBe("40px")
    expect(band!.style.height).toBe("40px")
  })

  test("a band carries the caller's class and attributes, so a click can select it", () => {
    let selected = 0
    const view = render(
      <HourRail bounds={WORKING} firstHourAt={WORKING.start} hours={LABELS}>
        <TimeBand span={{ start: WORKING.start, end: WORKING.start + HOUR }} className="ring-1" data-selected="" onClick={() => selected++}>
          mine
        </TimeBand>
      </HourRail>,
    )
    const [band] = bandsOf(view)
    expect(band!.className).toContain("ring-1")
    expect(band!.hasAttribute("data-selected")).toBe(true)
    band!.click()
    expect(selected).toBe(1)
  })
})
