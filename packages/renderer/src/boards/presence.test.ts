
import "../../test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, render } from "../../test-support/render"
import { createElement } from "react"

import { createFakeTendClient, type TendBoardPresencePort } from "../../../protocol/src/client"
import {
  BOARD_PRESENCE_HEARTBEAT_MS,
  useBoardPresence,
} from "./presence"
import { othersOf, viewerWord } from "./hand"
import { SECOND, testClock } from "../../../protocol/src/test-clock"

afterEach(cleanup)

const settle = () => new Promise<void>(resolve => setImmediate(resolve))

const port = () => {
  const calls: Array<{ verb: "present" | "absent"; input: unknown }> = []
  const presence: TendBoardPresencePort = {
    present: (input) => {
      calls.push({ verb: "present", input })
      return Promise.resolve({ kind: input.viewer.kind, name: "Brian's phone" })
    },
    absent: (input) => {
      calls.push({ verb: "absent", input })
      return Promise.resolve()
    },
  }
  return { presence, calls }
}


function Host(props: Parameters<typeof useBoardPresence>[0]) {
  useBoardPresence(props)
  return createElement("div")
}

const me = { kind: "tablet" as const, name: "iPad", id: "hand-test" }

describe("the heartbeat", () => {
  test("announces on mount, beats on the interval, says goodbye on unmount", async () => {
    const { presence, calls } = port()
    const clock = testClock({ startsAt: 0 })
    const timers = clock.timers
    const view = render(
      createElement(Host, { presence, session: "sess-1", board: "plan", viewer: me, timers, visibility: document }),
    )
    await settle()
    expect(calls).toEqual([
      { verb: "present", input: { session: "sess-1", board: "plan", viewer: { kind: me.kind, id: me.id } } },
    ])
    await act(async () => clock.advance(BOARD_PRESENCE_HEARTBEAT_MS))
    await settle()
    expect(calls).toHaveLength(2)
    expect(calls[1]!.verb).toBe("present")
    view.unmount()
    await settle()
    expect(calls.at(-1)).toEqual({
      verb: "absent",
      input: { session: "sess-1", board: "plan", viewer: { kind: me.kind, id: me.id } },
    })
    await act(async () => clock.advance(BOARD_PRESENCE_HEARTBEAT_MS))
    expect(calls).toHaveLength(3)
    expect(clock.armed()).toBe(0)
  })

  test("no board on the screen, no heartbeat; a refusal is swallowed", async () => {
    const { presence, calls } = port()
    const clock = testClock({ startsAt: 0 })
    const timers = clock.timers
    render(createElement(Host, { presence, session: "sess-1", board: undefined, viewer: me, timers, visibility: document }))
    await settle()
    expect(calls).toEqual([])
    const refusing: TendBoardPresencePort = {
      present: () => Promise.reject(new Error("no")),
      absent: () => Promise.reject(new Error("no")),
    }
    const view = render(
      createElement(Host, { presence: refusing, session: "sess-1", board: "plan", viewer: me, timers, visibility: document }),
    )
    await settle()
    view.unmount()
    await settle()
  })

  test("a hidden page pauses the heart and says goodbye; visible starts it again", async () => {
    const { presence, calls } = port()
    const clock = testClock({ startsAt: 0 })
    const timers = clock.timers
    const visibility = Object.assign(new EventTarget(), { visibilityState: "visible" as DocumentVisibilityState })
    render(
      createElement(Host, { presence, session: "sess-1", board: "plan", viewer: me, timers, visibility }),
    )
    await settle()
    expect(calls.map((call) => call.verb)).toEqual(["present"])
    visibility.visibilityState = "hidden"
    visibility.dispatchEvent(new Event("visibilitychange"))
    await settle()
    expect(calls.map((call) => call.verb)).toEqual(["present", "absent"])
    visibility.visibilityState = "visible"
    visibility.dispatchEvent(new Event("visibilitychange"))
    await settle()
    expect(calls.map((call) => call.verb)).toEqual(["present", "absent", "present"])
    await act(async () => clock.advance(BOARD_PRESENCE_HEARTBEAT_MS))
    expect(calls.map(call => call.verb)).toEqual(["present", "absent", "present", "present"])
  })

  test("the fake client's presence is silence, never a refusal", async () => {
    const client = createFakeTendClient({ status: "connecting" })
    await expect(client.presence.present({ session: "s", board: "b", viewer: me })).resolves.toEqual({
      kind: me.kind,
      name: me.name,
    })
  })
})

describe("who else", () => {
  test("everyone but this hand, in arrival order; the desktop prints as mac", () => {
    const clock = testClock({ startsAt: Date.parse("2026-08-29T00:00:00.000Z") })
    const viewers = [
      { kind: "desktop" as const, name: "Brian's MacBook", since: new Date(clock.at(0)).toISOString() },
      { kind: "tablet" as const, name: "iPad", since: new Date(clock.at(SECOND)).toISOString() },
      { kind: "phone" as const, name: "Android phone", since: new Date(clock.at(2 * SECOND)).toISOString() },
    ]
    expect(othersOf(viewers, me).map(viewerWord)).toEqual(["mac", "phone"])
    expect(othersOf(undefined, me)).toEqual([])
  })
  test("a hand that does not know its name yet hides every hand of its kind", () => {
    const clock = testClock({ startsAt: Date.parse("2026-08-30T00:00:00.000Z") })
    const viewers = [
      { kind: "phone" as const, name: "Brian's phone", since: new Date(clock.at(0)).toISOString() },
      { kind: "desktop" as const, name: "Brian's MacBook", since: new Date(clock.at(SECOND)).toISOString() },
    ]
    expect(othersOf(viewers, { kind: "phone" }).map(viewerWord)).toEqual(["mac"])
  })
  test("a named hand keeps a same-kind hand wearing another name", () => {
    const clock = testClock({ startsAt: Date.parse("2026-08-30T00:00:00.000Z") })
    const viewers = [
      { kind: "phone" as const, name: "Brian's phone", since: new Date(clock.at(0)).toISOString() },
      { kind: "phone" as const, name: "spare phone", since: new Date(clock.at(SECOND)).toISOString() },
    ]
    expect(
      othersOf(viewers, { kind: "phone", name: "Brian's phone" }).map((hand) => hand.name),
    ).toEqual(["spare phone"])
  })
})
