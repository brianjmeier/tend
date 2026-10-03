/**
 * The hand on the board, from the outside: it announces itself once a
 * board is on the screen, keeps beating, says goodbye when it leaves —
 * and what it prints is everyone else, never itself.
 */

import "../../test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, render } from "../../test-support/render"
import { createElement } from "react"

import { createFakeTendClient, type TendBoardPresencePort } from "../../../protocol/src/client"
import {
  BOARD_PRESENCE_HEARTBEAT_MS,
  useBoardPresence,
  type PresenceTimers,
} from "./presence"
import { othersOf, viewerWord } from "./hand"

afterEach(cleanup)

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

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

const handTimers = () => {
  const beats: Array<() => void> = []
  let cleared = 0
  const timers: PresenceTimers = {
    setInterval: (callback, ms) => {
      expect(ms).toBe(BOARD_PRESENCE_HEARTBEAT_MS)
      beats.push(callback)
      return beats.length
    },
    clearInterval: () => {
      cleared += 1
    },
  }
  return { timers, beats, cleared: () => cleared }
}

function Host(props: Parameters<typeof useBoardPresence>[0]) {
  useBoardPresence(props)
  return createElement("div")
}

const me = { kind: "tablet" as const, name: "iPad", id: "hand-test" }

describe("the heartbeat", () => {
  test("announces on mount, beats on the interval, says goodbye on unmount", async () => {
    const { presence, calls } = port()
    const { timers, beats, cleared } = handTimers()
    const view = render(
      createElement(Host, { presence, session: "sess-1", board: "plan", viewer: me, timers }),
    )
    await settle()
    expect(calls).toEqual([
      { verb: "present", input: { session: "sess-1", board: "plan", viewer: { kind: me.kind, id: me.id } } },
    ])
    beats[0]!()
    await settle()
    expect(calls).toHaveLength(2)
    expect(calls[1]!.verb).toBe("present")
    view.unmount()
    await settle()
    expect(calls.at(-1)).toEqual({
      verb: "absent",
      input: { session: "sess-1", board: "plan", viewer: { kind: me.kind, id: me.id } },
    })
    expect(cleared()).toBe(1)
  })

  test("no board on the screen, no heartbeat; a refusal is swallowed", async () => {
    const { presence, calls } = port()
    const { timers } = handTimers()
    render(createElement(Host, { presence, session: "sess-1", board: undefined, viewer: me, timers }))
    await settle()
    expect(calls).toEqual([])
    const refusing: TendBoardPresencePort = {
      present: () => Promise.reject(new Error("no")),
      absent: () => Promise.reject(new Error("no")),
    }
    const view = render(
      createElement(Host, { presence: refusing, session: "sess-1", board: "plan", viewer: me, timers }),
    )
    await settle()
    view.unmount()
    await settle()
  })

  test("a hidden page pauses the heart and says goodbye; visible starts it again", async () => {
    const { presence, calls } = port()
    const { timers, beats } = handTimers()
    let state: DocumentVisibilityState = "visible"
    const listeners = new Set<() => void>()
    const visibility = {
      get visibilityState() {
        return state
      },
      addEventListener: (_: string, listener: () => void) => listeners.add(listener),
      removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
    } as unknown as Document
    render(
      createElement(Host, { presence, session: "sess-1", board: "plan", viewer: me, timers, visibility }),
    )
    await settle()
    expect(calls.map((call) => call.verb)).toEqual(["present"])
    state = "hidden"
    for (const listener of listeners) listener()
    await settle()
    expect(calls.map((call) => call.verb)).toEqual(["present", "absent"])
    state = "visible"
    for (const listener of listeners) listener()
    await settle()
    expect(calls.map((call) => call.verb)).toEqual(["present", "absent", "present"])
    expect(beats).toHaveLength(2)
  })

  test("the fake client's presence is silence, never a refusal", async () => {
    const client = createFakeTendClient({ status: "connecting" } as never)
    await expect(client.presence.present({ session: "s", board: "b", viewer: me })).resolves.toEqual({
      kind: me.kind,
      name: me.name,
    })
  })
})

describe("who else", () => {
  test("everyone but this hand, in arrival order; the desktop prints as mac", () => {
    const viewers = [
      { kind: "desktop" as const, name: "Brian's MacBook", since: "2026-08-29T00:00:00.000Z" },
      { kind: "tablet" as const, name: "iPad", since: "2026-08-29T00:00:01.000Z" },
      { kind: "phone" as const, name: "Android phone", since: "2026-08-29T00:00:02.000Z" },
    ]
    expect(othersOf(viewers, me).map(viewerWord)).toEqual(["mac", "phone"])
    expect(othersOf(undefined, me)).toEqual([])
  })
  test("a hand that does not know its name yet hides every hand of its kind", () => {
    const viewers = [
      { kind: "phone" as const, name: "Brian's phone", since: "2026-08-30T00:00:00.000Z" },
      { kind: "desktop" as const, name: "Brian's MacBook", since: "2026-08-30T00:00:01.000Z" },
    ]
    /* Before the daemon answers a face, kind is all this hand knows of
       itself — better a hidden twin than one's own hand drawn as another. */
    expect(othersOf(viewers, { kind: "phone" }).map(viewerWord)).toEqual(["mac"])
  })
  test("a named hand keeps a same-kind hand wearing another name", () => {
    const viewers = [
      { kind: "phone" as const, name: "Brian's phone", since: "2026-08-30T00:00:00.000Z" },
      { kind: "phone" as const, name: "spare phone", since: "2026-08-30T00:00:01.000Z" },
    ]
    expect(
      othersOf(viewers, { kind: "phone", name: "Brian's phone" }).map((hand) => hand.name),
    ).toEqual(["spare phone"])
  })
})
