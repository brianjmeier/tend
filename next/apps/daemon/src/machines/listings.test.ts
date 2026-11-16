import { afterEach, describe, expect, test } from "bun:test"

import { RoleId, starterBoard, TendyId, type Hand, type Json } from "../../../../packages/protocol/src/index"
import { fakePipe } from "../../../../packages/pipe/src/fake"
import type { Tendy } from "../../../../packages/view/src/index"
import { FAKE_START, fakeWorld, manualClock, seededRandom, seqIds, type ManualClock } from "../../../../packages/world/src/fake"
import type { MachineId } from "../../../../packages/world/src/index"
import { link, mintLinkCredential, serveLink, type Link } from "../link/index"
import { pulse, type Pulse } from "../serve/pulse"
import { openWriter, type Writer } from "../state/index"
import { ticksOf } from "./far"
import { FAR_LISTED, listings, READ_AGAIN_MS, type Listings } from "./listings"

const devbox = "devbox" as MachineId
const home = "local" as MachineId
const reported: string[] = []
const report = (what: string, error: unknown): void => { reported.push(`${what}: ${error instanceof Error ? error.message : String(error)}`) }

afterEach(() => {
  expect(reported).toEqual([])
  reported.length = 0
})

const settle = async (): Promise<void> => {
  for (let tick = 0; tick < 300; tick += 1) await Promise.resolve()
}

const tendy = (id: string, parent: string | null, machine: string = devbox): Tendy => ({
  id: TendyId.spelled(id),
  name: id.slice(2),
  role: RoleId.spelled("builder"),
  parent: parent === null ? null : TendyId.spelled(parent),
  machine,
  supervisors: [],
  helping: null,
  state: { kind: "idle" },
  line: "",
  startedAt: new Date(FAKE_START).toISOString(),
  activeAt: new Date(FAKE_START).toISOString(),
  board: starterBoard("garden"),
})

type Far = { listed: readonly Tendy[]; serving: boolean; readonly asked: Hand[]; readonly moved: Pulse }

type Bench = { readonly clock: ManualClock; readonly far: Far; readonly writer: Writer; readonly link: Link; readonly life: AbortController; readonly stopping: AbortController; readonly touches: () => number; listings: Listings }

const writerOn = async (world: ReturnType<typeof fakeWorld>["world"]): Promise<Writer> => {
  const opened = await openWriter(world, "/home/state", "the listings test", [])
  if (opened.kind !== "opened") throw new Error(opened.kind)
  return opened.writer
}

const bench = async (): Promise<Bench> => {
  const clock = manualClock(FAKE_START)
  const credential = mintLinkCredential({ random: seededRandom(5n) })
  const pipe = fakePipe()
  const life = new AbortController()
  const far: Far = { listed: [], serving: true, asked: [], moved: pulse() }
  void serveLink(pipe.serve(devbox), home, credential, {
    call: async (by, procedure) => {
      far.asked.push(by)
      if (procedure !== FAR_LISTED || !far.serving) return { kind: "failed", why: `${procedure} is not served now` }
      return { kind: "answered", value: far.listed as unknown as Json }
    },
    frames: ticksOf(far.moved),
  }, { clock }, report, life.signal)
  const writer = await writerOn(fakeWorld(FAKE_START).world)
  let touches = 0
  const near = link(devbox, pipe, credential, { clock, ids: seqIds() }, report, life.signal)
  const stopping = new AbortController()
  const made = listings({ writer, clock, report, touched: () => { touches += 1 }, stopping: stopping.signal })
  return { clock, far, writer, link: near, life, stopping, touches: () => touches, listings: made }
}

const ids = (listed: Listings): readonly string[] => listed.tendies().map((one) => String(one.id))

describe("Home keeps the last listing of each linked machine", () => {
  test("it reads the machine's own Tendies in its own hand once linked, and again on each tick that its roster moved", async () => {
    const b = await bench()
    b.far.listed = [tendy("t-far-home", null), tendy("t-a", "t-home")]
    b.listings.follow(devbox, b.link, b.life.signal)
    await settle()
    const first = ids(b.listings)
    b.far.listed = [...b.far.listed, tendy("t-b", "t-home")]
    b.far.moved.touch()
    await settle()
    expect([first, ids(b.listings), b.far.asked.every((by) => by.kind === "machine" && by.machine === home), b.touches()]).toEqual([["t-far-home", "t-a"], ["t-far-home", "t-a", "t-b"], true, 2])
    b.life.abort()
  })

  test("a listing that arrives once the daemon is stopping, its state document already closed, is not kept and nothing is reported", async () => {
    const b = await bench()
    b.far.listed = [tendy("t-a", "t-home")]
    b.listings.follow(devbox, b.link, b.life.signal)
    await settle()
    b.stopping.abort()
    await b.writer.close()
    b.far.listed = [tendy("t-a", "t-home"), tendy("t-b", "t-home")]
    b.far.moved.touch()
    await settle()
    expect([ids(b.listings), b.touches()]).toEqual([["t-a"], 1])
    b.life.abort()
  })

  test("a line the machine says runs elsewhere is not kept: a machine lists only what it runs", async () => {
    const b = await bench()
    b.far.listed = [tendy("t-a", "t-home"), tendy("t-c", "t-a", "other")]
    b.listings.follow(devbox, b.link, b.life.signal)
    await settle()
    expect(ids(b.listings)).toEqual(["t-a"])
    b.life.abort()
  })

  test("a read that fails is tried again every five seconds until one answers", async () => {
    const b = await bench()
    b.far.serving = false
    b.far.listed = [tendy("t-a", "t-home")]
    b.listings.follow(devbox, b.link, b.life.signal)
    await settle()
    const asked = b.far.asked.length
    b.clock.advance(READ_AGAIN_MS - 1)
    await settle()
    const early = b.far.asked.length
    b.far.serving = true
    b.clock.advance(1)
    await settle()
    expect([asked, early, b.far.asked.length, ids(b.listings)]).toEqual([1, 1, 2, ["t-a"]])
    b.life.abort()
  })

  test("a tick heard while a failed read waits is read at once, not five seconds later", async () => {
    const b = await bench()
    b.far.serving = false
    b.far.listed = [tendy("t-a", "t-home")]
    b.listings.follow(devbox, b.link, b.life.signal)
    await settle()
    b.far.serving = true
    b.far.moved.touch()
    await settle()
    expect([b.far.asked.length, ids(b.listings)]).toEqual([2, ["t-a"]])
    b.life.abort()
  })

  test("a Tendy missing from a later listing has ended there, by id and by name", async () => {
    const b = await bench()
    b.far.listed = [tendy("t-a", "t-home"), tendy("t-b", "t-home")]
    b.listings.follow(devbox, b.link, b.life.signal)
    await settle()
    b.far.listed = [tendy("t-b", "t-home")]
    b.far.moved.touch()
    await settle()
    expect([ids(b.listings), b.listings.ended(TendyId.spelled("t-a")), b.listings.endedNamed("a"), b.listings.ended(TendyId.spelled("t-b"))]).toEqual([["t-b"], { machine: devbox, name: "a" }, true, null])
    b.life.abort()
  })

  test("the last listing outlives the link and a restart of Home, and is forgotten once its machine is no longer linked", async () => {
    const b = await bench()
    b.far.listed = [tendy("t-a", "t-home")]
    b.listings.follow(devbox, b.link, b.life.signal)
    await settle()
    b.life.abort()
    const again = listings({ writer: b.writer, clock: b.clock, report, touched: () => {}, stopping: b.stopping.signal })
    const kept = ids(again)
    await again.keepOnly([devbox])
    const stillKept = ids(again)
    await again.keepOnly([])
    const afterRestart = listings({ writer: b.writer, clock: b.clock, report, touched: () => {}, stopping: b.stopping.signal })
    expect([kept, stillKept, ids(again), ids(afterRestart)]).toEqual([["t-a"], ["t-a"], [], []])
  })
})
