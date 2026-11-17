import { afterEach, describe, expect, test } from "bun:test"

import { RoleId, SettingId, TendyId, ToolId, type Hand, type Json } from "../../../../packages/protocol/src/index"
import { fakePipe } from "../../../../packages/pipe/src/fake"
import { FAKE_START, fakeWorld, manualClock, seededRandom, seqIds, type ManualClock } from "../../../../packages/world/src/fake"
import type { MachineId } from "../../../../packages/world/src/index"
import { farLink, link, linkServing, mintLinkCredential, serveLink, servingNothing, type Link } from "../link/index"
import { pulse, type Pulse } from "../serve/pulse"
import type { GardenValue } from "../settings/index"
import { openWriter, type Writer } from "../state/index"
import { ticksOf } from "./far"
import { partKey } from "../runtime/stores"
import { FAR_LISTED, listings, READ_AGAIN_MS, type FarArchived, type FarListing, type FarTendy, type Listings } from "./listings"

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

const tendy = (id: string, machine: string = devbox): FarTendy => ({
  id: TendyId.spelled(id),
  name: id.slice(2),
  role: RoleId.spelled("builder"),
  parent: TendyId.spelled("t-garden"),
  machine,
  helping: null,
  state: { kind: "idle" },
  result: { outcome: "landed", at: new Date(FAKE_START).toISOString() },
  proposedName: "jam shelf",
  line: "",
  startedAt: new Date(FAKE_START).toISOString(),
  activeAt: new Date(FAKE_START).toISOString(),
})

const ENDED_AT = new Date(FAKE_START + 60_000).toISOString()

const archivedOne = (id: string, endedAt: string = ENDED_AT): FarArchived => ({
  id: TendyId.spelled(id),
  name: id.slice(2),
  startedAt: new Date(FAKE_START).toISOString(),
  endedAt,
  endedBy: { kind: "person" },
  why: "the shelf is stocked",
  kept: true,
})

const liveOnly = (live: readonly FarTendy[]): FarListing => ({ live, archived: [], settings: [] })

type Far = { listed: FarListing | Json; serving: boolean; readonly asked: Hand[]; readonly moved: Pulse }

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

const archivedIds = (listed: Listings): readonly string[] => listed.archived().map((one) => `${one.machine}:${one.id}`)

describe("Home keeps the last listing of each linked machine", () => {
  test("it reads the machine's own Tendies in its own hand once linked, and again on each tick that its roster moved", async () => {
    const b = await bench()
    b.far.listed = liveOnly([tendy("t-far-home"), tendy("t-a")])
    b.listings.follow(devbox, b.link, b.life.signal)
    await settle()
    const first = ids(b.listings)
    b.far.listed = liveOnly([tendy("t-far-home"), tendy("t-a"), tendy("t-b")])
    b.far.moved.touch()
    await settle()
    expect([first, ids(b.listings), b.far.asked.every((by) => by.kind === "machine" && by.machine === home), b.touches()]).toEqual([["t-far-home", "t-a"], ["t-far-home", "t-a", "t-b"], true, 2])
    b.life.abort()
  })

  test("a listing that arrives once the daemon is stopping, its state document already closed, is not kept and nothing is reported", async () => {
    const b = await bench()
    b.far.listed = liveOnly([tendy("t-a")])
    b.listings.follow(devbox, b.link, b.life.signal)
    await settle()
    b.stopping.abort()
    await b.writer.close()
    b.far.listed = liveOnly([tendy("t-a"), tendy("t-b")])
    b.far.moved.touch()
    await settle()
    expect([ids(b.listings), b.touches()]).toEqual([["t-a"], 1])
    b.life.abort()
  })

  test("a listing holds the whole line of a Tendy, its role, parent, what it helps, its result and the name it proposed, and no board", async () => {
    const b = await bench()
    b.far.listed = liveOnly([tendy("t-a"), { ...tendy("t-b"), parent: null, helping: ToolId.spelled("safety-rules"), result: null, proposedName: null }])
    b.listings.follow(devbox, b.link, b.life.signal)
    await settle()
    const kept = b.listings.tendies()
    b.far.listed = liveOnly([{ ...tendy("t-c"), board: { regions: [] } } as unknown as FarTendy])
    b.far.moved.touch()
    await settle()
    b.life.abort()
    expect(kept).toEqual([tendy("t-a"), { ...tendy("t-b"), parent: null, helping: ToolId.spelled("safety-rules"), result: null, proposedName: null }])
    expect(ids(b.listings)).toEqual(["t-a", "t-b"])
    expect(reported.splice(0).map((one) => one.split(":")[0])).toEqual(["devbox listed its Tendies in a shape this daemon does not read"])
  })

  test("a listing whose line lacks a role, a parent, a helper's role, a result or a proposed name, or carries a board or picks, is not read, and the last one read is kept", async () => {
    const b = await bench()
    b.far.listed = liveOnly([tendy("t-a")])
    b.listings.follow(devbox, b.link, b.life.signal)
    await settle()
    const without = (field: string): Json => Object.fromEntries(Object.entries(tendy("t-b")).filter(([key]) => key !== field)) as unknown as Json
    const carried: readonly Json[] = [without("role"), without("parent"), without("helping"), without("result"), without("proposedName"), { ...tendy("t-b"), board: {} } as unknown as Json, { ...tendy("t-b"), supervisors: [] } as unknown as Json]
    for (const line of carried) {
      b.far.listed = liveOnly([line as unknown as FarTendy])
      b.far.moved.touch()
      await settle()
    }
    expect([ids(b.listings), reported.splice(0).map((line) => line.split(":")[0])]).toEqual([["t-a"], carried.map(() => "devbox listed its Tendies in a shape this daemon does not read")])
    b.life.abort()
  })

  test("a line the machine says runs elsewhere is not kept: a machine lists only what it runs", async () => {
    const b = await bench()
    b.far.listed = liveOnly([tendy("t-a"), tendy("t-c", "other")])
    b.listings.follow(devbox, b.link, b.life.signal)
    await settle()
    expect(ids(b.listings)).toEqual(["t-a"])
    b.life.abort()
  })

  test("a read that fails is tried again every five seconds until one answers", async () => {
    const b = await bench()
    b.far.serving = false
    b.far.listed = liveOnly([tendy("t-a")])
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
    b.far.listed = liveOnly([tendy("t-a")])
    b.listings.follow(devbox, b.link, b.life.signal)
    await settle()
    b.far.serving = true
    b.far.moved.touch()
    await settle()
    expect([b.far.asked.length, ids(b.listings)]).toEqual([2, ["t-a"]])
    b.life.abort()
  })

  test("a Tendy the machine lists in its archive has ended there, by id and by name, with what its archive says of it", async () => {
    const b = await bench()
    b.far.listed = { live: [tendy("t-b")], archived: [archivedOne("t-a")], settings: [] }
    b.listings.follow(devbox, b.link, b.life.signal)
    await settle()
    expect([ids(b.listings), b.listings.ended(TendyId.spelled("t-a")), b.listings.endedNamed("a"), b.listings.ended(TendyId.spelled("t-b")), b.listings.endedNamed("b"), b.listings.archived()]).toEqual([
      ["t-b"],
      { machine: devbox, name: "a" },
      true,
      null,
      false,
      [{ ...archivedOne("t-a"), machine: devbox }],
    ])
    b.life.abort()
  })

  test("a Tendy missing from a later listing, live or archived, has not ended: Home reads an end, it never guesses one", async () => {
    const b = await bench()
    b.far.listed = liveOnly([tendy("t-a"), tendy("t-b")])
    b.listings.follow(devbox, b.link, b.life.signal)
    await settle()
    b.far.listed = liveOnly([tendy("t-b")])
    b.far.moved.touch()
    await settle()
    expect([ids(b.listings), b.listings.ended(TendyId.spelled("t-a")), b.listings.endedNamed("a")]).toEqual([["t-b"], null, false])
    b.life.abort()
  })

  test("a Tendy restored there leaves the archive part and is live again, and is no longer ended", async () => {
    const b = await bench()
    b.far.listed = { live: [], archived: [archivedOne("t-a")], settings: [] }
    b.listings.follow(devbox, b.link, b.life.signal)
    await settle()
    const before = b.listings.ended(TendyId.spelled("t-a"))
    b.far.listed = liveOnly([tendy("t-a")])
    b.far.moved.touch()
    await settle()
    expect([before, b.listings.ended(TendyId.spelled("t-a")), ids(b.listings), archivedIds(b.listings)]).toEqual([{ machine: devbox, name: "a" }, null, ["t-a"], []])
    b.life.abort()
  })

  test("an archived line that carries a role or a parent is not read, and the last listing read is kept", async () => {
    const b = await bench()
    b.far.listed = { live: [], archived: [archivedOne("t-a")], settings: [] }
    b.listings.follow(devbox, b.link, b.life.signal)
    await settle()
    const carried: readonly Readonly<Record<string, Json>>[] = [{ role: "fixer" }, { parent: "t-home" }]
    for (const field of carried) {
      b.far.listed = { live: [], archived: [{ ...archivedOne("t-b"), ...field } as unknown as FarArchived], settings: [] }
      b.far.moved.touch()
      await settle()
    }
    expect([archivedIds(b.listings), reported.splice(0).map((line) => line.split(":")[0])]).toEqual([["devbox:t-a"], carried.map(() => "devbox listed its Tendies in a shape this daemon does not read")])
    b.life.abort()
  })

  test("a listing carries what each garden there reads for each setting and where it came from, and a garden none lists reads as nothing listed", async () => {
    const b = await bench()
    const values = [{ garden: TendyId.spelled("t-far-root"), values: [{ id: SettingId.spelled("gate.safety"), value: "yolo", from: { kind: "chosen", at: TendyId.spelled("t-far-root") } }] }, { garden: TendyId.spelled("t-a"), values: [{ id: SettingId.spelled("post.colour"), value: "grey", from: { kind: "default" } }] }] as const
    b.far.listed = { live: [tendy("t-a")], archived: [], settings: values }
    b.listings.follow(devbox, b.link, b.life.signal)
    await settle()
    b.life.abort()
    expect([b.listings.settings(TendyId.spelled("t-far-root")), b.listings.settings(TendyId.spelled("t-a")), b.listings.settings(TendyId.spelled("t-b"))]).toEqual([values[0].values, values[1].values, null])
  })

  test("a garden's settings are read from the listing of the machine that lists its Tendy, whatever another machine lists for it", async () => {
    const b = await bench()
    const other = "another" as MachineId
    const safety = (value: string): readonly GardenValue[] => [{ id: SettingId.spelled("gate.safety"), value, from: { kind: "chosen", at: TendyId.spelled("t-a") } }]
    await b.writer.commit(() => new Map<ReturnType<typeof partKey>, Json | null>([
      [partKey(["machines", "listed", other]), { machine: other, live: [tendy("t-b", other)], archived: [], settings: [{ garden: "t-a", values: safety("yolo") }] } as unknown as Json],
      [partKey(["machines", "listed", devbox]), { machine: devbox, live: [tendy("t-a")], archived: [], settings: [{ garden: "t-a", values: safety("reviewing") }] } as unknown as Json],
    ]))
    const again = listings({ writer: b.writer, clock: b.clock, report, touched: () => undefined, stopping: b.stopping.signal })
    b.life.abort()
    expect(again.settings(TendyId.spelled("t-a"))).toEqual(safety("reviewing"))
  })

  test("a garden two machines speak for is read from neither: two that list its Tendy, or two that list values for a garden none lists", async () => {
    const b = await bench()
    const other = "another" as MachineId
    const safety = (garden: string, value: string) => ({ garden, values: [{ id: SettingId.spelled("gate.safety"), value, from: { kind: "default" } }] })
    await b.writer.commit(() => new Map<ReturnType<typeof partKey>, Json | null>([
      [partKey(["machines", "listed", other]), { machine: other, live: [tendy("t-a", other)], archived: [], settings: [safety("t-a", "yolo"), safety("t-root", "yolo"), safety("t-other-root", "yolo")] } as unknown as Json],
      [partKey(["machines", "listed", devbox]), { machine: devbox, live: [tendy("t-a")], archived: [], settings: [safety("t-a", "reviewing"), safety("t-root", "reviewing")] } as unknown as Json],
    ]))
    const again = listings({ writer: b.writer, clock: b.clock, report, touched: () => undefined, stopping: b.stopping.signal })
    b.life.abort()
    expect([again.settings(TendyId.spelled("t-a")), again.settings(TendyId.spelled("t-root")), again.settings(TendyId.spelled("t-other-root"))]).toEqual([null, null, safety("t-other-root", "yolo").values as readonly GardenValue[]])
  })

  test("a listing whose settings lack where a value came from, or carry no settings at all, is not read, and the last one read is kept", async () => {
    const b = await bench()
    b.far.listed = liveOnly([tendy("t-a")])
    b.listings.follow(devbox, b.link, b.life.signal)
    await settle()
    const carried: readonly Json[] = [
      { live: [], archived: [], settings: [{ garden: "t-a", values: [{ id: "gate.safety", value: "yolo" }] }] },
      { live: [], archived: [], settings: [{ garden: "t-a", values: [{ id: "gate.safety", value: "yolo", from: { kind: "chosen" } }] }] },
      { live: [], archived: [] },
    ]
    for (const listed of carried) {
      b.far.listed = listed
      b.far.moved.touch()
      await settle()
    }
    b.life.abort()
    expect([ids(b.listings), reported.splice(0).map((line) => line.split(":")[0])]).toEqual([["t-a"], carried.map(() => "devbox listed its Tendies in a shape this daemon does not read")])
  })

  test("a listing in the old shape, a bare list of live Tendies, is not read", async () => {
    const b = await bench()
    b.far.listed = [tendy("t-a")] as unknown as Json
    b.listings.follow(devbox, b.link, b.life.signal)
    await settle()
    expect([ids(b.listings), reported.splice(0).map((line) => line.split(":")[0])]).toEqual([[], ["devbox listed its Tendies in a shape this daemon does not read"]])
    b.life.abort()
  })

  test("the archive part is kept across a reopened state document: an ended Tendy still reads ended", async () => {
    const b = await bench()
    b.far.listed = { live: [tendy("t-b")], archived: [archivedOne("t-a")], settings: [] }
    b.listings.follow(devbox, b.link, b.life.signal)
    await settle()
    b.life.abort()
    const again = listings({ writer: b.writer, clock: b.clock, report, touched: () => {}, stopping: b.stopping.signal })
    expect([ids(again), archivedIds(again), again.ended(TendyId.spelled("t-a"))]).toEqual([["t-b"], ["devbox:t-a"], { machine: devbox, name: "a" }])
  })

  test("a listing kept in the old shape is reported and not read after a reopen", async () => {
    const b = await bench()
    await b.writer.commit(() => new Map<ReturnType<typeof partKey>, Json | null>([[partKey(["machines", "listed", devbox]), { machine: devbox, tendies: [tendy("t-a")] } as unknown as Json]]))
    const again = listings({ writer: b.writer, clock: b.clock, report, touched: () => {}, stopping: b.stopping.signal })
    expect([ids(again), archivedIds(again), reported.splice(0).map((line) => line.split(":")[0])]).toEqual([[], [], [`the last listing kept at ${partKey(["machines", "listed", devbox])} does not read, so it is not shown`]])
    b.life.abort()
  })

  test("a listing kept while gardens picked supervisors is reported and not shown after a reopen, until the machine lists again", async () => {
    const b = await bench()
    await b.writer.commit(() => new Map<ReturnType<typeof partKey>, Json | null>([[partKey(["machines", "listed", devbox]), { machine: devbox, ...liveOnly([{ ...tendy("t-a"), supervisors: ["safety"] } as unknown as FarTendy]) } as unknown as Json]]))
    const again = listings({ writer: b.writer, clock: b.clock, report, touched: () => {}, stopping: b.stopping.signal })
    const reopened = [ids(again), reported.splice(0).map((line) => line.split(":")[0])]
    b.far.listed = liveOnly([tendy("t-a")])
    again.follow(devbox, b.link, b.life.signal)
    await settle()
    b.life.abort()
    expect([reopened, ids(again)]).toEqual([[[], [`the last listing kept at ${partKey(["machines", "listed", devbox])} does not read, so it is not shown`]], ["t-a"]])
  })

  test("archived lines are newest ended first", async () => {
    const b = await bench()
    b.far.listed = { live: [], archived: [archivedOne("t-old", new Date(FAKE_START + 1_000).toISOString()), archivedOne("t-new", new Date(FAKE_START + 9_000).toISOString())], settings: [] }
    b.listings.follow(devbox, b.link, b.life.signal)
    await settle()
    expect(archivedIds(b.listings)).toEqual(["devbox:t-new", "devbox:t-old"])
    b.life.abort()
  })

  test("the last listing outlives the link and a restart of Home, and is forgotten once its machine is no longer linked", async () => {
    const b = await bench()
    b.far.listed = { live: [tendy("t-a")], archived: [archivedOne("t-z")], settings: [] }
    b.listings.follow(devbox, b.link, b.life.signal)
    await settle()
    b.life.abort()
    const again = listings({ writer: b.writer, clock: b.clock, report, touched: () => {}, stopping: b.stopping.signal })
    const kept = ids(again)
    await again.keepOnly([devbox])
    const stillKept = ids(again)
    await again.keepOnly([])
    const afterRestart = listings({ writer: b.writer, clock: b.clock, report, touched: () => {}, stopping: b.stopping.signal })
    expect([kept, stillKept, ids(again), ids(afterRestart), archivedIds(again), again.ended(TendyId.spelled("t-z"))]).toEqual([["t-a"], ["t-a"], [], [], [], null])
  })
})

const HOME_VALUES = [{ id: SettingId.spelled("post.colour"), value: "blue", from: { kind: "chosen", at: TendyId.spelled("t-home-root") } }] as const

describe("a linked daemon keeps the last listing of Home", () => {
  const upBench = async () => {
    const clock = manualClock(FAKE_START)
    const credential = mintLinkCredential({ random: seededRandom(7n) })
    const pipe = fakePipe()
    const life = new AbortController()
    const asked: Hand[] = []
    const moved = pulse()
    const atHome: { listed: FarListing } = { listed: { ...liveOnly([tendy("t-lead", home)]), settings: [{ garden: TendyId.spelled("t-home-root"), values: HOME_VALUES }] } }
    const up = farLink(pipe.serve(devbox), home, credential, servingNothing(home), { clock, ids: seqIds() }, report, life.signal)
    linkServing(devbox, pipe, credential, {
      call: async (by, procedure) => {
        asked.push(by)
        return procedure === FAR_LISTED ? { kind: "answered", value: atHome.listed as unknown as Json } : { kind: "failed", why: `${procedure} is not served` }
      },
      frames: ticksOf(moved),
    }, { clock, ids: seqIds() }, report, life.signal)
    const writer = await writerOn(fakeWorld(FAKE_START).world)
    const stopping = new AbortController()
    const made = listings({ writer, clock, report, touched: () => {}, stopping: stopping.signal })
    return { clock, life, asked, moved, atHome, up, writer, stopping, listings: made }
  }

  test("it reads Home's own Tendies over the link Home holds to it, in its machine's hand, and again each time Home's roster moves", async () => {
    const b = await upBench()
    b.listings.follow(home, b.up.link, b.life.signal)
    await settle()
    const first = ids(b.listings)
    b.atHome.listed = liveOnly([tendy("t-lead", home), tendy("t-keeper", home), tendy("t-not-home")])
    b.moved.touch()
    await settle()
    b.life.abort()
    expect([first, ids(b.listings), b.asked.every((by) => by.kind === "machine" && by.machine === devbox)]).toEqual([["t-lead"], ["t-lead", "t-keeper"], true])
  })

  test("it shows Home's listing again after a restart with the link down", async () => {
    const b = await upBench()
    b.listings.follow(home, b.up.link, b.life.signal)
    await settle()
    b.life.abort()
    await settle()
    const again = listings({ writer: b.writer, clock: b.clock, report, touched: () => {}, stopping: b.stopping.signal })
    expect([b.up.link.state().kind === "connected", ids(again), again.settings(TendyId.spelled("t-home-root"))]).toEqual([false, ["t-lead"], HOME_VALUES])
  })
})
