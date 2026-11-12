import { describe, expect, test } from "bun:test"

import type { TendBoardFrame, TendBoardStation } from "../../../protocol/src/client"
import { UNREACHABLE_AFTER_MS } from "../../../protocol/src/connection-state"
import { testClock } from "../../../protocol/src/test-clock"
import { createMachineReach, isMachineAway, machineAwayOf, reconnectingSentence } from "./machine-reach"
import { boardStation } from "../../../protocol/test-support/board-snapshots"

const AWAY = 'The machine "brian@dev-brian" is unreachable. Reconnecting (the connection went silent past its deadline).'

const station = (id: string, frame: TendBoardFrame | null): TendBoardStation =>
  boardStation(id, { updatedRevision: 1, frame })

const away = (id: string, reason: TendBoardFrame["reason"] = "deadline") =>
  station(id, { kind: "reconnecting", detail: AWAY, ...(reason === undefined ? {} : { reason }) })

const SIGN_IN = 'The machine "brian@dev-brian" needs you to sign in again.'

const signIn = (id: string) => station(id, { kind: "reconnecting", detail: SIGN_IN, reason: "auth-required" })

const sameMachine = (): string | null => "dev-brian"

describe("one reach per machine, resolved from the clock", () => {
  test("a machine reconnecting inside the window reads calm: reconnecting, never unreachable", async () => {
    const clock = testClock({ startsAt: 0 })
    const reach = createMachineReach(clock)
    const stop = reach.subscribe(() => {})
    const [prs] = reach.resolve([away("prs")], sameMachine)
    expect(prs!.frame).toEqual({ kind: "reconnecting", reason: "deadline", detail: reconnectingSentence("dev-brian") })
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
      { kind: "machine-unreachable", detail: AWAY },
      { kind: "machine-unreachable", detail: AWAY },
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

  test("a sign-in the machine needs reads as signed out at once and stays so past the window, until the machine answers", async () => {
    const clock = testClock({ startsAt: 0 })
    const reach = createMachineReach(clock)
    const stop = reach.subscribe(() => {})
    const signedOut = { kind: "machine-sign-in" as const, detail: SIGN_IN }
    expect(reach.resolve([signIn("prs")], sameMachine)[0]!.frame).toEqual(signedOut)
    await clock.advance(UNREACHABLE_AFTER_MS)
    expect(reach.resolve([signIn("prs"), signIn("backlog")], sameMachine).map(each => each.frame)).toEqual([signedOut, signedOut])
    expect(machineAwayOf(reach.resolve([signIn("prs")], sameMachine)[0]!)).toBe("sign-in")
    expect(reach.resolve([station("prs", null)], sameMachine)[0]!.frame).toBeNull()
    stop()
  })

  test("each way a machine is away names what the person can do about it", async () => {
    const clock = testClock({ startsAt: 0 })
    const reach = createMachineReach(clock)
    const stop = reach.subscribe(() => {})
    expect(machineAwayOf(reach.resolve([away("prs")], sameMachine)[0]!)).toBe("reconnecting")
    await clock.advance(UNREACHABLE_AFTER_MS)
    expect(machineAwayOf(reach.resolve([away("prs")], sameMachine)[0]!)).toBe("unreachable")
    expect(machineAwayOf(station("prs", null))).toBeNull()
    expect(machineAwayOf(signIn("prs"))).toBe("sign-in")
    stop()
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

  test("the calm sentence is short and names the machine", () => {
    expect(reconnectingSentence("dev-brian")).toBe("Reconnecting to dev-brian.")
    expect(reconnectingSentence(null)).toBe("Reconnecting.")
  })

  test("a station without a machine pin shares the window of the machine already away", async () => {
    const clock = testClock({ startsAt: 0 })
    const reach = createMachineReach(clock)
    const stop = reach.subscribe(() => {})
    const machineOf = (stationId: string): string | null => stationId === "orphan" ? null : "dev-brian"
    reach.resolve([away("prs")], machineOf)
    await clock.advance(90_000)
    reach.resolve([away("prs"), away("orphan")], machineOf)
    await clock.advance(UNREACHABLE_AFTER_MS - 90_000)
    const frames = reach.resolve([away("prs"), away("orphan")], machineOf).map(each => each.frame?.kind)
    expect(frames).toEqual(["machine-unreachable", "machine-unreachable"])
    stop()
  })

  test("stations with no pin and no machine away share one window of their own", async () => {
    const clock = testClock({ startsAt: 0 })
    const reach = createMachineReach(clock)
    const stop = reach.subscribe(() => {})
    const unpinned = (): string | null => null
    reach.resolve([away("first")], unpinned)
    await clock.advance(90_000)
    reach.resolve([away("first"), away("second")], unpinned)
    await clock.advance(UNREACHABLE_AFTER_MS - 90_000)
    expect(reach.resolve([away("first"), away("second")], unpinned).map(each => each.frame?.kind)).toEqual(["machine-unreachable", "machine-unreachable"])
    stop()
  })
})
