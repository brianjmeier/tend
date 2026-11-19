import { afterEach, describe, expect, test } from "bun:test"

import type { At, Json } from "../../../../packages/protocol/src/index"
import { FAKE_START, fakeWorld } from "../../../../packages/world/src/fake"
import type { MachineId } from "../../../../packages/world/src/index"
import type { Link, LinkState } from "../link/index"
import { openWriter, type PartKey, type Writer } from "../state/index"
import { HEARD, heardKept, heardOver } from "./heard"

const devbox = "devbox" as MachineId
const laptop = "laptop" as MachineId
const STATE = "/tend/state"
const reported: string[] = []
const report = (what: string, error: unknown): void => { reported.push(`${what}: ${error instanceof Error ? error.message : String(error)}`) }
const lives: AbortController[] = []

afterEach(() => {
  lives.splice(0).forEach((life) => life.abort())
  expect(reported).toEqual([])
  reported.length = 0
})

const settle = async (): Promise<void> => {
  for (let tick = 0; tick < 30; tick += 1) await new Promise((resolve) => { setImmediate(resolve) })
}

type Flipping = Link & { flip(next: LinkState): void }

const linkIn = (first: LinkState): Flipping => {
  let now = first
  const watchers = new Set<(state: LinkState) => void>()
  return {
    state: () => now,
    watch: (heard, signal) => {
      watchers.add(heard)
      signal.addEventListener("abort", () => watchers.delete(heard), { once: true })
    },
    away: () => {},
    redial: () => {},
    request: async () => ({ kind: "answered", value: null }),
    frames: async function* () {},
    flip: (next) => {
      now = next
      watchers.forEach((heard) => heard(next))
    },
  }
}

const CONNECTED_AT: At = "2026-11-19T10:00:00.000Z"
const LOST_AT: At = "2026-11-19T10:05:00.000Z"
const BACK_AT: At = "2026-11-19T10:20:00.000Z"

const dialing = (since: At): LinkState => ({ kind: "dialing", since })
const connected = (since: At): LinkState => ({ kind: "connected", since })
const down = (since: At): LinkState => ({ kind: "down", since, why: "the pipe closed", retryAt: since })

const writerOf = async (world: ReturnType<typeof fakeWorld>["world"]): Promise<Writer> => {
  const opened = await openWriter(world, STATE, "the heard test")
  if (opened.kind !== "opened") throw new Error(opened.kind)
  return opened.writer
}

const lifeOf = (): AbortController => {
  const life = new AbortController()
  lives.push(life)
  return life
}

describe("the time a link was last heard is kept across a restart", () => {
  test("each flip of a link writes when it was last heard, and a daemon opened again on that state reads it back and shows it the same while the link is not back", async () => {
    const w = fakeWorld(FAKE_START)
    const writer = await writerOf(w.world)
    const before = lifeOf()
    const up = linkIn(connected(CONNECTED_AT))
    const heard = heardOver(devbox, up, () => {}, before.signal, heardKept(writer, report), report)
    up.flip(down(LOST_AT))
    await settle()
    expect(writer.doc().part(HEARD)).toEqual([{ machine: "devbox", seen: LOST_AT }])
    const shownBefore = heard.entry()
    before.abort()
    await writer.close()
    const reopened = await writerOf(w.world)
    const after = heardOver(devbox, linkIn(dialing(BACK_AT)), () => {}, lifeOf().signal, heardKept(reopened, report), report)
    expect([after.seen(), after.entry()]).toEqual([LOST_AT, shownBefore])
    expect(shownBefore).toEqual({ kind: "notConnected", machine: devbox, lastConnected: LOST_AT })
    await reopened.close()
  })

  test("two links heard in the same moment are both kept", async () => {
    const w = fakeWorld(FAKE_START)
    const writer = await writerOf(w.world)
    const kept = heardKept(writer, report)
    await Promise.all([kept.keep(devbox, LOST_AT), kept.keep(laptop, BACK_AT)])
    expect([writer.doc().part(HEARD), kept.seen(devbox), kept.seen(laptop)]).toEqual([[{ machine: "devbox", seen: LOST_AT }, { machine: "laptop", seen: BACK_AT }], LOST_AT, BACK_AT])
    await writer.close()
  })

  test("a link that connects again writes the new time, a machine never heard reads as not heard from yet, and one written for another machine is not read for it", async () => {
    const w = fakeWorld(FAKE_START)
    const writer = await writerOf(w.world)
    const kept = heardKept(writer, report)
    const link = linkIn(down(LOST_AT))
    const heard = heardOver(devbox, link, () => {}, lifeOf().signal, kept, report)
    expect(heard.seen()).toBeNull()
    link.flip(connected(BACK_AT))
    await settle()
    const other = heardOver(laptop, linkIn(dialing(BACK_AT)), () => {}, lifeOf().signal, kept, report)
    expect([heard.seen(), kept.seen(devbox), other.entry()]).toEqual([BACK_AT, BACK_AT, { kind: "notConnected", machine: laptop, lastConnected: null }])
    await writer.close()
  })

  test("a machine no longer linked has its time dropped with it, and the part goes once it holds none", async () => {
    const w = fakeWorld(FAKE_START)
    const writer = await writerOf(w.world)
    const kept = heardKept(writer, report)
    await kept.keep(devbox, LOST_AT)
    await kept.keep(laptop, BACK_AT)
    await kept.keepOnly([laptop])
    expect([kept.seen(devbox), writer.doc().part(HEARD)]).toEqual([null, [{ machine: "laptop", seen: BACK_AT }]])
    await kept.keepOnly([])
    expect(writer.doc().keys()).not.toContain(HEARD)
    await writer.close()
  })

  test("a part that does not read is reported once and the daemon starts with no time kept for any machine", async () => {
    const w = fakeWorld(FAKE_START)
    const writer = await writerOf(w.world)
    await writer.commit(() => new Map<PartKey, Json | null>([[HEARD, [{ machine: "devbox", seen: "yesterday" }]]]))
    const kept = heardKept(writer, report)
    expect(kept.seen(devbox)).toBeNull()
    expect(reported.splice(0)).toEqual([`the times the links were last heard, kept at machines/heard, do not read, so this daemon starts with none: value[0].seen must be an RFC 3339 time`])
    await writer.close()
  })

  test("a flip whose time cannot be written is reported, and the link is still shown as last heard then", async () => {
    const w = fakeWorld(FAKE_START)
    const writer = await writerOf(w.world)
    const kept = heardKept(writer, report)
    const link = linkIn(connected(CONNECTED_AT))
    const heard = heardOver(devbox, link, () => {}, lifeOf().signal, kept, report)
    await writer.close()
    link.flip(down(LOST_AT))
    await settle()
    expect(heard.seen()).toBe(LOST_AT)
    expect(reported.splice(0).map((line) => line.split(":")[0])).toEqual(["the time devbox was last heard was not kept, so a restart shows it as not heard from yet"])
  })
})
