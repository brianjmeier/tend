import { describe, expect, test } from "bun:test"

import type { TendBoardFrame, TendBoardStation } from "../../../protocol/src/client"
import { UNREACHABLE_AFTER_MS } from "../../../protocol/src/connection-state"
import { testClock } from "../../../protocol/src/test-clock"
import { createMachineReach, isMachineAway, RECONNECTING_SENTENCE } from "./machine-reach"

const AWAY = 'The machine "brian@dev-brian" is unreachable. Reconnecting (the connection went silent past its deadline).'

const station = (id: string, frame: TendBoardFrame | null): TendBoardStation =>
  ({ id, title: id, updatedRevision: 1, draw: null, view: null, sessions: [], frame })

const away = (id: string, reason: TendBoardFrame["reason"] = "deadline") =>
  station(id, { kind: "reconnecting", detail: AWAY, ...(reason === undefined ? {} : { reason }) })

const sameMachine = (): string => "dev-brian"

describe("one reach per machine, resolved from the clock", () => {
  test("a machine reconnecting inside the window reads calm: reconnecting, never unreachable", async () => {
    const clock = testClock({ startsAt: 0 })
    const reach = createMachineReach(clock)
    const stop = reach.subscribe(() => {})
    const [prs] = reach.resolve([away("prs")], sameMachine)
    expect(prs!.frame).toEqual({ kind: "reconnecting", reason: "deadline", detail: RECONNECTING_SENTENCE })
    await clock.advance(UNREACHABLE_AFTER_MS - 1)
    expect(reach.resolve([away("prs")], sameMachine)[0]!.frame?.detail).not.toContain("unreachable")
    stop()
  })

  test("a machine away past the window turns unreachable on its own, with the daemon's sentence, for every station it holds", async () => {
    const clock = testClock({ startsAt: 0 })
    const reach = createMachineReach(clock)
    let crossings = 0
    const stop = reach.subscribe(() => { crossings += 1 })
    reach.resolve([away("prs")], sameMachine)
    await clock.advance(30_000)
    reach.resolve([away("prs"), away("backlog")], sameMachine)
    await clock.advance(UNREACHABLE_AFTER_MS - 30_000)
    expect(crossings).toBe(1)
    const frames = reach.resolve([away("prs"), away("backlog")], sameMachine).map(each => each.frame)
    expect(frames).toEqual([
      { kind: "station-unavailable", detail: AWAY },
      { kind: "station-unavailable", detail: AWAY },
    ])
    stop()
  })

  test("coming back inside the window forgets the absence: the next drop starts a fresh window", async () => {
    const clock = testClock({ startsAt: 0 })
    const reach = createMachineReach(clock)
    const stop = reach.subscribe(() => {})
    reach.resolve([away("prs")], sameMachine)
    await clock.advance(UNREACHABLE_AFTER_MS - 10_000)
    expect(reach.resolve([station("prs", null)], sameMachine)[0]!.frame).toBeNull()
    await clock.advance(5_000)
    reach.resolve([away("prs")], sameMachine)
    await clock.advance(UNREACHABLE_AFTER_MS - 1)
    expect(reach.resolve([away("prs")], sameMachine)[0]!.frame?.kind).toBe("reconnecting")
    stop()
  })

  test("a sign-in the machine needs is not calmed: the person has to act", () => {
    const clock = testClock({ startsAt: 0 })
    const reach = createMachineReach(clock)
    const signIn = away("prs", "auth-required")
    expect(reach.resolve([signIn], sameMachine)[0]).toBe(signIn)
  })

  test("both the calm and the sustained frame read as the machine being away", async () => {
    const clock = testClock({ startsAt: 0 })
    const reach = createMachineReach(clock)
    const stop = reach.subscribe(() => {})
    expect(isMachineAway(reach.resolve([away("prs")], sameMachine)[0]!)).toBe(true)
    await clock.advance(UNREACHABLE_AFTER_MS)
    expect(isMachineAway(reach.resolve([away("prs")], sameMachine)[0]!)).toBe(true)
    expect(isMachineAway(station("prs", null))).toBe(false)
    stop()
  })
})
