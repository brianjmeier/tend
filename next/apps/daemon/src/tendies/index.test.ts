import { describe, expect, test } from "bun:test"
import { resolve } from "node:path"

import { AskId, GARDENER, ProgramName, RoleId, SettingId, SkillName, starterBoard, startedBy, TendyId, type Answer, type Hand, type Json } from "../../../../packages/protocol/src/index"
import { fakeProgram, type FakeProgram } from "../../../../packages/programs/src/fake"
import { NONE, type Capabilities, type Program, type ProgramEvent, type ResumeToken } from "../../../../packages/programs/src/index"
import { fakeRepo, type FakeRepo } from "../../../../packages/repo/src/fake"
import { parseRemote, type Remote } from "../../../../packages/repo/src/index"
import { fakeWorld, FAKE_START, type FakeWorld } from "../../../../packages/world/src/fake"
import { parseBranch, parseRefName, type Branch, type MachineId, type RefName, type World } from "../../../../packages/world/src/index"
import { realWorld } from "../../../../packages/world/src/real"
import { ANYTHING, LadderName, models, type Fence, type Models } from "../models/index"
import { loadRegistry, type Registry } from "../registry/index"
import { runs, type Runs } from "../runs/index"
import { partKey } from "../runtime/stores"
import { createDaemonRuntime } from "../scope/daemon-runtime"
import { openWriter, type Writer } from "../state/index"
import { conversations, type Conversations } from "../turns/index"
import { worktrees, type Worktrees } from "../worktrees/index"
import type { Role } from "../../../../packages/tend/src/declare"
import { tendiesNamed, type RosterEntry } from "../../../../packages/tend/src/ports"
import { openTendies, type OpenedTendies, type Tendies } from "./index"

const ACCEPTANCE = resolve(import.meta.dir, "../../../../tests/acceptance/code")
const BUILDER = RoleId.spelled("builder")
const SAFETY = RoleId.spelled("safety")
const STAND_IN = ProgramName.spelled("stand-in")
const STEERS: Capabilities = { ...NONE, steer: true }
const PERSON: Hand = { kind: "person" }
const ENDS = { kind: "ends", output: { exit: { kind: "code", code: 0 }, stdout: new Uint8Array(), stderr: new Uint8Array() } } as const

const loaded = await loadRegistry(realWorld().files, (path) => import(path), ACCEPTANCE)
if (loaded.kind === "refused") throw new Error(loaded.why)
const REGISTRY: Registry = loaded.registry

const changed = (registry: Registry, id: RoleId, change: (role: Role) => Role | null): Registry => ({
  ...registry,
  role: (asked) => (asked === id ? change(registry.role(id)!) : registry.role(asked)),
})

const stateWriter = async (world: World): Promise<Writer> => {
  const opened = await openWriter(world, "/under/state", "the tendies test", [])
  if (opened.kind !== "opened") throw new Error(`the state document did not open: ${opened.kind}`)
  return opened.writer
}

type Bench = {
  readonly roster: Tendies
  readonly program: FakeProgram
  readonly fake: FakeWorld
  readonly writer: Writer
  readonly ran: Runs
  readonly choices: Models
  readonly talks: Conversations
  readonly forgotten: readonly TendyId[]
  readonly trees: Worktrees
  readonly asked: readonly (readonly [TendyId, SettingId])[]
  readonly waits: Map<TendyId, { readonly ask: AskId; readonly since: string }>
  touches(): number
  rows(tendy: TendyId): Promise<readonly Json[]>
  stop(): Promise<void>
}

type Setup = {
  readonly machine: MachineId
  readonly can: Capabilities
  readonly fence: Fence
  readonly name: ProgramName
  readonly names: boolean
  readonly launches: boolean
  readonly registry: Registry
  readonly elsewhere: readonly RosterEntry[]
  readonly repo: FakeRepo
  readonly chosen: Map<string, Json>
}

const OPEN: Setup = { machine: "local" as MachineId, can: STEERS, fence: ANYTHING, name: STAND_IN, names: true, launches: true, registry: REGISTRY, elsewhere: [], repo: fakeRepo(), chosen: new Map() }

const REPOSITORY = SettingId.spelled("builder.repository")
const REMOTE = parseRemote("ssh://git.example/shelf.git") as Remote
const TREES = "/under/worktrees"

const inWorktrees = (registry: Registry): Registry =>
  changed(registry, BUILDER, (role) => ({ ...role, settings: [{ id: REPOSITORY, label: "Repository", default: "", control: { kind: "text" } }], worksIn: { kind: "worktree", repository: REPOSITORY } }))

const worktreeSetup = (): Setup => {
  const repo = fakeRepo()
  repo.serve(REMOTE)
  return { ...OPEN, registry: inWorktrees(REGISTRY), repo, chosen: new Map() }
}

const choose = (setup: Setup, garden: TendyId, value: Json): void => {
  setup.chosen.set(`${garden} ${REPOSITORY}`, value)
}

const refusing = (program: FakeProgram): FakeProgram => ({ ...program, launch: async () => ({ kind: "invalid", why: "the program is not installed" }) })

const unnamed = (program: FakeProgram): FakeProgram => ({
  ...program,
  launch: async (plan, signal) => {
    const launched = await program.launch(plan, signal)
    if (launched.kind !== "running") return launched
    const inner = launched.running
    return {
      kind: "running",
      running: {
        ...inner,
        events: async function* (): AsyncIterable<ProgramEvent> {
          for await (const event of inner.events()) if (event.kind !== "resumable") yield event
        },
      },
    }
  },
})

const opening = async (fake: FakeWorld, setup: Setup): Promise<{ readonly opened: OpenedTendies; readonly bench: Omit<Bench, "roster"> }> => {
  const played = fakeProgram(setup.name, setup.can, fake.world)
  const named = setup.names ? played : unnamed(played)
  const program: Program = setup.launches ? named : refusing(named)
  const runtime = createDaemonRuntime()
  const writer = await stateWriter(fake.world)
  let touches = 0
  const touched = () => {
    touches += 1
  }
  const life = new AbortController()
  runtime.scope("runs").own(() => life.abort())
  const kept = conversations(fake.world, "/under/conversations", (tool) => tool, life.signal, touched, async () => "no move in this test")
  const ran = runs({ world: fake.world, program, scope: runtime.scope("runs"), report: () => {}, under: "/under", socket: "/under/tend.sock", helper: { command: "/bun", args: [] }, opened: (tendy, _run, running, able) => { kept.open(tendy, running, able) } })
  const choices = models({ world: fake.world, writer, ladders: () => [{ name: LadderName.spelled("solo"), rungs: [], returnOnReset: true, onRefusal: null, serves: [] }], fenceOf: () => setup.fence, credentials: () => [] })
  const forgotten: TendyId[] = []
  const trees = worktrees(setup.repo, TREES)
  if ("kind" in trees) throw new Error(trees.why)
  const asked: (readonly [TendyId, SettingId])[] = []
  const waits = new Map<TendyId, { readonly ask: AskId; readonly since: string }>()
  const opened = await openTendies({
    world: fake.world,
    machine: setup.machine,
    writer,
    registry: () => setup.registry,
    program: program.name,
    models: choices,
    runs: ran,
    conversations: kept,
    forget: async (tendy) => {
      forgotten.push(tendy)
      await choices.forget(tendy)
    },
    elsewhere: () => setup.elsewhere,
    worktrees: trees,
    setting: (garden, id) => {
      asked.push([garden, id])
      return { chosen: setup.chosen.get(`${garden} ${id}`) ?? null, default: "" }
    },
    touched,
    waiting: (tendy) => waits.get(tendy) ?? null,
    report: (what, error) => {
      throw new Error(`${what}: ${String(error)}`)
    },
  })
  const following = new AbortController()
  const followed = opened.kind === "opened" ? opened.tendies.follow(following.signal) : Promise.resolve()
  const rows = async (tendy: TendyId) => (await kept.pages(tendy).page(null)).rows.map((row) => row.row as unknown as Json)
  const stop = async () => {
    following.abort()
    await followed
    await runtime.dispose()
    await writer.close()
  }
  return { opened, bench: { program: played, fake, writer, ran, choices, talks: kept, forgotten, trees, asked, waits, touches: () => touches, rows, stop } }
}

const bench = async (fake: FakeWorld, setup: Setup = OPEN): Promise<Bench> => {
  const { opened, bench: made } = await opening(fake, setup)
  if (opened.kind === "refused") throw new Error(opened.why)
  return { ...made, roster: opened.tendies }
}

const settle = (): Promise<void> => new Promise((resolve) => { setTimeout(resolve, 1) })

const named = async (b: Bench, tendy: TendyId): Promise<ResumeToken> => {
  for (let tries = 0; tries < 200 && b.ran.live(tendy)?.token === null; tries += 1) await settle()
  await settle()
  const token = b.ran.live(tendy)?.token ?? null
  if (token === null) throw new Error(`${tendy}'s program named no conversation`)
  return token
}

const working = async (roster: Tendies, tendy: TendyId): Promise<void> => {
  while (roster.lines().find((one) => one.id === tendy)!.state.kind !== "working") await settle()
}

const startedTendy = (answer: Answer): TendyId => {
  const started = startedBy(answer)
  if (started === null) throw new Error(JSON.stringify(answer))
  return started
}

const builderUnder = async (b: Bench, parent: TendyId, by: Hand = PERSON): Promise<TendyId> => startedTendy(await b.roster.start({ role: BUILDER, parent, brief: "build the shelf", machine: "local" }, by, null))

const kindOf = (answer: Answer): string => (answer.kind === "refused" ? answer.refusal.kind.kind : answer.kind)

const lineView = (b: Bench): readonly (readonly (string | null)[])[] => b.roster.lines().map((one) => [one.id, one.name, one.role, one.parent, one.state.kind])

describe("the roster", () => {
  test("holds the Gardener in Home from the start, with Home's board, and no one else", async () => {
    const b = await bench(fakeWorld(FAKE_START))
    const data = b.roster.data()
    expect(data.tendies.map((tendy) => [tendy.id, tendy.role, tendy.parent])).toEqual([[b.roster.home, GARDENER, null]])
    expect([data.tendies[0]!.board, data.roles[0]!.id, data.asks, data.drawn, data.pages, data.threads, data.published]).toEqual([starterBoard("home"), GARDENER, [], [], [], [], []])
    await b.stop()
  })

  test("a Tendy started under Home stands under it wearing its role, with its role's board, and its program is launched once", async () => {
    const b = await bench(fakeWorld(FAKE_START))
    const tendy = await builderUnder(b, b.roster.home)
    const started = b.roster.data().tendies.find((one) => one.id === tendy)!
    expect([started.parent, started.role, started.board, started.state, b.program.launches().length, b.touches() > 0]).toEqual([b.roster.home, BUILDER, starterBoard("garden"), { kind: "idle" }, 1, true])
    await b.stop()
  })

  test("a start runs on the route models resolves for its role, and one models refuses is refused in models' words, launching nothing and writing nothing", async () => {
    const open = await bench(fakeWorld(FAKE_START))
    await builderUnder(open, open.roster.home)
    const route = open.program.launches()[0]!.route
    await open.stop()
    const fenced = await bench(fakeWorld(FAKE_START), { ...OPEN, fence: { ...ANYTHING, programs: [] } })
    const revision = fenced.writer.doc().revision
    const refused = await fenced.roster.start({ role: BUILDER, parent: fenced.roster.home, brief: "", machine: "local" }, PERSON, null)
    expect(route).toEqual({ program: STAND_IN, credential: { kind: "own" }, model: null, effort: null })
    expect([refused, fenced.program.launches().length, fenced.roster.lines().length, fenced.writer.doc().revision]).toEqual([
      { kind: "refused", refusal: { kind: { kind: "denied" }, why: "The role builder may not start on this: the program stand-in is outside its fence." } },
      0,
      1,
      revision,
    ])
    await fenced.stop()
  })

  test("refuses a second Gardener, a role no one wrote, a parent not on the roster and another machine", async () => {
    const b = await bench(fakeWorld(FAKE_START))
    const refusals = await Promise.all([
      b.roster.start({ role: GARDENER, parent: b.roster.home, brief: "", machine: "local" }, PERSON, null),
      b.roster.start({ role: RoleId.spelled("buildr"), parent: b.roster.home, brief: "", machine: "local" }, PERSON, null),
      b.roster.start({ role: BUILDER, parent: TendyId.spelled("t-nobody"), brief: "", machine: "local" }, PERSON, null),
      b.roster.start({ role: BUILDER, parent: b.roster.home, brief: "", machine: "devbox" }, PERSON, null),
    ])
    expect(refusals.map(kindOf)).toEqual(["denied", "unknown", "unknown", "unreachable"])
    expect([b.roster.lines().length, b.program.launches().length]).toEqual([1, 0])
    await b.stop()
  })

  test("a daemon on another machine keeps its Tendies there: Home's Tendy and those started stand on that machine, and a start naming Home's machine is refused as another", async () => {
    const devbox = "devbox" as MachineId
    const b = await bench(fakeWorld(FAKE_START), { ...OPEN, machine: devbox })
    const started = startedTendy(await b.roster.start({ role: BUILDER, parent: b.roster.home, brief: "", machine: devbox }, PERSON, null))
    const elsewhere = await b.roster.start({ role: BUILDER, parent: b.roster.home, brief: "", machine: "local" }, PERSON, null)
    expect(b.roster.lines().map((one) => [one.id, one.machine])).toEqual([[b.roster.home, devbox], [started, devbox]])
    expect(kindOf(elsewhere)).toBe("unreachable")
    await b.stop()
  })

  test("a roster entry names the machine its record was started on, not the machine of the daemon that reads it", async () => {
    const fake = fakeWorld(FAKE_START)
    const devbox = "devbox" as MachineId
    const first = await bench(fake, { ...OPEN, machine: devbox })
    const started = startedTendy(await first.roster.start({ role: BUILDER, parent: first.roster.home, brief: "", machine: devbox }, PERSON, null))
    await first.stop()
    const again = await bench(fake)
    expect(again.roster.roster().entries.map((entry) => [entry.id, entry.machine])).toEqual([[again.roster.home, devbox], [started, devbox]])
    await again.stop()
  })

  test("a start Home forwards here is not checked against a parent this roster does not hold: it is kept as given, with the supervisors Home sent as its own", async () => {
    const devbox = "devbox" as MachineId
    const b = await bench(fakeWorld(FAKE_START), { ...OPEN, machine: devbox })
    const away = TendyId.spelled("t-on-home")
    const started = startedTendy(await b.roster.startFromHome({ role: BUILDER, parent: away, brief: "", machine: devbox }, PERSON, [SAFETY, SAFETY]))
    const checked = await b.roster.start({ role: BUILDER, parent: away, brief: "", machine: devbox }, PERSON, null)
    const line = b.roster.lines().find((one) => one.id === started)!
    expect([line.parent, line.machine, line.supervisors, [...b.roster.picks()].find(([id]) => id === started)?.[1], kindOf(checked)]).toEqual([away, devbox, [SAFETY], [SAFETY], "unknown"])
    expect(b.roster.hosting(started)).toMatchObject({ kind: "hosting", hosting: { supervised: true } })
    await b.stop()
  })

  test("words said to a Tendy reach its program through its conversation, its transcript holds them once and its line is the agent's last words", async () => {
    const b = await bench(fakeWorld(FAKE_START))
    const tendy = await builderUnder(b, b.roster.home)
    b.program.play([{ kind: "say", text: "jam is on the shelf" }])
    const said = await b.roster.say({ tendy, words: "put jam on the shelf" })
    await settle()
    expect(said).toEqual({ kind: "done", done: { said: tendy } as never })
    expect([b.program.deliveries().map((one) => one.text), await b.rows(tendy)]).toEqual([["put jam on the shelf"], [{ kind: "person", words: "put jam on the shelf" }, { kind: "agent", words: "jam is on the shelf" }]])
    expect([b.roster.data().tendies.find((one) => one.id === tendy)!.line, b.roster.state(tendy)]).toEqual(["jam is on the shelf", { kind: "idle" }])
    await b.stop()
  })

  test("a Tendy that is idle and holds an open ask that blocks reads waitingOnYou with that ask and when it was raised; while it works it reads working", async () => {
    const b = await bench(fakeWorld(FAKE_START))
    b.fake.processes.script("/bun", { kind: "runs" })
    const tendy = await builderUnder(b, b.roster.home)
    const waiting = { ask: AskId.spelled("ask-1"), since: new Date(FAKE_START).toISOString() }
    const before = b.roster.state(tendy)
    b.waits.set(tendy, waiting)
    const idle = [b.roster.state(tendy), b.roster.lines().find((one) => one.id === tendy)!.state, b.roster.data().tendies.find((one) => one.id === tendy)!.state]
    b.program.play([{ kind: "call", tool: "shelf_peek" }])
    await b.roster.say({ tendy, words: "peek at the shelf" })
    await working(b.roster, tendy)
    const busy = b.roster.state(tendy).kind
    b.fake.processes.scriptArgs("/bun", [], ENDS)
    while (b.roster.state(tendy).kind === "working") await settle()
    const after = b.roster.state(tendy)
    await b.stop()
    expect([before, ...idle, busy, after]).toEqual([{ kind: "idle" }, { kind: "waitingOnYou", ...waiting }, { kind: "waitingOnYou", ...waiting }, { kind: "waitingOnYou", ...waiting }, "working", { kind: "waitingOnYou", ...waiting }])
  })

  const during = async (can: Capabilities) => {
    const b = await bench(fakeWorld(FAKE_START), { ...OPEN, can })
    b.fake.processes.script("/bun", { kind: "runs" })
    const tendy = await builderUnder(b, b.roster.home)
    b.program.play([{ kind: "call", tool: "shelf_peek" }])
    await b.roster.say({ tendy, words: "first" })
    await working(b.roster, tendy)
    const second = await b.roster.say({ tendy, words: "and this" })
    b.fake.processes.scriptArgs("/bun", [], ENDS)
    while (b.roster.state(tendy).kind !== "idle") await settle()
    const persons = (await b.rows(tendy)).filter((row) => (row as { kind: string }).kind === "person")
    const modes = b.program.deliveries().map((one) => one.mode)
    await b.stop()
    return { second, modes, persons }
  }

  test("words said while a turn runs are steered in by a program that steers, and show once (R-664)", async () => {
    const { second, modes, persons } = await during(STEERS)
    expect([second.kind, modes]).toEqual(["done", ["prompt", "steer"]])
    expect(persons).toEqual([{ kind: "person", words: "first" }, { kind: "person", words: "and this" }])
  })

  test("words said while a turn runs in a program that cannot take them are answered queued, wait for the turn, and show once", async () => {
    const { second, modes, persons } = await during(NONE)
    expect(second).toEqual({ kind: "queued", condition: { waitsFor: expect.stringContaining("turn running now to end"), on: { kind: "delivery" } } })
    expect(modes).toEqual(["prompt", "prompt"])
    expect(persons).toEqual([{ kind: "person", words: "first" }, { kind: "person", words: "and this" }])
  })
})

describe("the roster is kept on the state document", () => {
  test("a restart lists the same Tendies under the same ids, names, roles and parents, each idle, with Home's id kept, and a name is never minted twice", async () => {
    const fake = fakeWorld(FAKE_START)
    const first = await bench(fake)
    const builder = await builderUnder(first, first.roster.home)
    const child = await builderUnder(first, builder)
    await named(first, child)
    const before = lineView(first)
    const home = first.roster.home
    await first.stop()
    const again = await bench(fake)
    const after = lineView(again)
    const third = await builderUnder(again, again.roster.home)
    expect([again.roster.home, after.length]).toEqual([home, 3])
    expect(after).toEqual(before.map((one) => [...one.slice(0, 4), "idle"]))
    expect(after.map((one) => one[1])).toEqual(["home", "builder 1", "builder 2"])
    expect(again.roster.lines().find((one) => one.id === third)!.name).toBe("builder 3")
    await again.stop()
  })

  test("each Tendy is kept in its own part beside an index of ids in arrival order", async () => {
    const fake = fakeWorld(FAKE_START)
    const b = await bench(fake)
    const one = await builderUnder(b, b.roster.home)
    const two = await builderUnder(b, b.roster.home)
    const doc = b.writer.doc()
    const parts = doc.keys().filter((key) => key.startsWith("roster/"))
    expect(parts).toEqual([partKey(["roster", "index"]), ...[b.roster.home, one, two].map((id) => partKey(["roster", "tendies", id])).sort()].sort())
    expect(doc.part(partKey(["roster", "index"]))).toEqual({ named: 2, ids: [b.roster.home, one, two] })
    await b.stop()
  })

  test("a document whose index names a Tendy with no record, or holds a record the index does not name, is refused naming the id", async () => {
    const missing = fakeWorld(FAKE_START)
    const writer = await stateWriter(missing.world)
    await writer.commit(() => new Map<never, Json>([[partKey(["roster", "index"]) as never, { named: 0, ids: ["t-lost"] }]]))
    await writer.close()
    const lost = await opening(missing, OPEN)
    await lost.bench.stop()

    const stray = fakeWorld(FAKE_START)
    const first = await bench(stray)
    const home = first.roster.home
    await first.writer.commit(() => new Map<never, Json>([[partKey(["roster", "tendies", "t-stray"]) as never, { kind: "ended", id: "t-stray", name: "builder 9", role: "builder", parent: home, startedAt: "2026-11-14T09:00:00.000Z", endedAt: "2026-11-14T09:00:00.000Z", endedBy: { kind: "person" } }]]))
    await first.stop()
    const strayed = await opening(stray, OPEN)
    await strayed.bench.stop()

    expect([lost.opened.kind, strayed.opened.kind]).toEqual(["refused", "refused"])
    expect(lost.opened.kind === "refused" && lost.opened.why).toContain("t-lost")
    expect(strayed.opened.kind === "refused" && strayed.opened.why).toContain("t-stray")
  })
})

describe("words relaunch a Tendy with no live run", () => {
  test("a Tendy whose run ended is launched again resuming the conversation its program named, on its route, carrying its brief and skills, then hears the words", async () => {
    const b = await bench(fakeWorld(FAKE_START))
    const tendy = await builderUnder(b, b.roster.home)
    const token = await named(b, tendy)
    b.program.play([{ kind: "exit", code: 0 }])
    await b.roster.say({ tendy, words: "go" })
    while (b.ran.live(tendy) !== null) await settle()
    b.program.play([{ kind: "say", text: "back again" }])
    const said = await b.roster.say({ tendy, words: "still there?" })
    await settle()
    const [firstPlan, again] = b.program.launches()
    expect([said.kind, b.program.launches().length, again!.resume, again!.route, again!.skills, again!.guidance.items.at(-1)]).toEqual(["done", 2, { kind: "continue", token }, firstPlan!.route, firstPlan!.skills, "Your brief: build the shelf"])
    expect((await b.rows(tendy)).at(-1)).toEqual({ kind: "agent", words: "back again" })
    await b.stop()
  })

  test("after a restart, many sayings at once launch the Tendy once, resuming the kept conversation", async () => {
    const fake = fakeWorld(FAKE_START)
    const first = await bench(fake)
    const tendy = await builderUnder(first, first.roster.home)
    const token = await named(first, tendy)
    await first.stop()
    const again = await bench(fake)
    const said = await Promise.all([again.roster.say({ tendy, words: "one" }), again.roster.say({ tendy, words: "two" }), again.roster.say({ tendy, words: "three" })])
    expect([said.every((one) => one.kind !== "refused"), again.program.launches().map((plan) => plan.resume)]).toEqual([true, [{ kind: "continue", token }]])
    await again.stop()
  })

  test("a relaunch that is refused answers the saying refused with why, and leaves the record as it was", async () => {
    const fake = fakeWorld(FAKE_START)
    const first = await bench(fake)
    const tendy = await builderUnder(first, first.roster.home)
    await named(first, tendy)
    await first.stop()
    const other = await bench(fake, { ...OPEN, name: ProgramName.spelled("pi") })
    const before = other.writer.doc().revision
    const said = await other.roster.say({ tendy, words: "go" })
    const revision = other.writer.doc().revision
    await other.stop()
    const again = await bench(fake)
    expect([said, revision]).toEqual([{ kind: "refused", refusal: { kind: { kind: "unreachable" }, why: "builder 1 could not be launched again: this daemon runs only pi, not stand-in" } }, before])
    expect(lineView(again).at(-1)).toEqual([tendy, "builder 1", BUILDER, again.roster.home, "idle"])
    await again.stop()
  })

  test("a Tendy whose program never named a conversation is launched fresh with its brief", async () => {
    const fake = fakeWorld(FAKE_START)
    const first = await bench(fake, { ...OPEN, names: false })
    const tendy = await builderUnder(first, first.roster.home)
    await settle()
    await first.stop()
    const again = await bench(fake)
    await again.roster.say({ tendy, words: "go" })
    const plan = again.program.launches()[0]!
    expect([plan.resume, plan.guidance.items.at(-1)]).toEqual([null, "Your brief: build the shelf"])
    await again.stop()
  })
})

describe("waking a Tendy with no run", () => {
  test("after a restart, many wakes at once launch it once, resuming its kept conversation, and a Tendy with a run is awake already", async () => {
    const fake = fakeWorld(FAKE_START)
    const first = await bench(fake)
    const tendy = await builderUnder(first, first.roster.home)
    const token = await named(first, tendy)
    await first.stop()
    const again = await bench(fake)
    const woken = await Promise.all([again.roster.wake(tendy), again.roster.wake(tendy), again.roster.wake(tendy)])
    const later = await again.roster.wake(tendy)
    expect([woken, later, again.program.launches().map((plan) => plan.resume), again.program.deliveries()]).toEqual([[{ kind: "awake" }, { kind: "awake" }, { kind: "awake" }], { kind: "awake" }, [{ kind: "continue", token }], []])
    await again.stop()
  })

  test("an ended Tendy, one not on the roster and one whose launch is refused stay asleep, saying why", async () => {
    const fake = fakeWorld(FAKE_START)
    const first = await bench(fake)
    const ended = await builderUnder(first, first.roster.home)
    const kept = await builderUnder(first, first.roster.home)
    await named(first, kept)
    await first.roster.end(ended, PERSON)
    await first.stop()
    const other = await bench(fake, { ...OPEN, name: ProgramName.spelled("pi") })
    const answers = await Promise.all([ended, TendyId.spelled("t-nobody"), kept].map((one) => other.roster.wake(one)))
    expect(answers).toEqual([
      { kind: "asleep", why: "builder 1 has ended" },
      { kind: "asleep", why: "no Tendy t-nobody is on the roster" },
      { kind: "asleep", why: "builder 2 could not be launched again: this daemon runs only pi, not stand-in" },
    ])
    await other.stop()
  })
})

describe("ended Tendies are known", () => {
  test("by id and by name, after a restart too; a live Tendy and one never started are not", async () => {
    const fake = fakeWorld(FAKE_START)
    const b = await bench(fake)
    const ended = await builderUnder(b, b.roster.home)
    const live = await builderUnder(b, b.roster.home)
    await b.roster.end(ended, PERSON)
    const seen = (roster: Tendies) => [roster.ended(ended), roster.ended("builder 1"), roster.ended("Builder-1"), roster.ended(live), roster.ended("builder 2"), roster.ended("t-nobody")]
    const before = seen(b.roster)
    await b.stop()
    const again = await bench(fake)
    expect([before, seen(again.roster)]).toEqual([
      [true, true, true, false, false, false],
      [true, true, true, false, false, false],
    ])
    await again.stop()
  })
})

describe("ending a Tendy", () => {
  test("the person ends a Tendy: its run stops, models and the routing timer forget it, and its record is one slim ended row; a second end answers gone, as do its words", async () => {
    const fake = fakeWorld(FAKE_START)
    const b = await bench(fake)
    const tendy = await builderUnder(b, b.roster.home)
    await b.roster.pin({ tendy, ladder: "solo" }, PERSON)
    const pinned = b.choices.pinned(tendy)
    const ended = await b.roster.end(tendy, PERSON)
    const record = b.writer.doc().part(partKey(["roster", "tendies", tendy])) as { readonly [field: string]: Json }
    expect([ended, b.ran.live(tendy), b.ran.all()[0]!.ended?.why, b.forgotten, pinned !== null, b.choices.pinned(tendy)]).toEqual([
      { kind: "done", done: { ended: tendy } as never },
      null,
      { kind: "stopped", by: PERSON },
      [tendy],
      true,
      null,
    ])
    expect(Object.keys(record).sort()).toEqual(["endedAt", "endedBy", "id", "kind", "name", "parent", "role", "startedAt", "worktree"])
    expect([record.kind, record.name, record.endedBy]).toEqual(["ended", "builder 1", PERSON])
    expect([kindOf(await b.roster.end(tendy, PERSON)), kindOf(await b.roster.say({ tendy, words: "hi" })), b.roster.lines().map((one) => one.id)]).toEqual(["gone", "gone", [b.roster.home]])
    await b.stop()
    const again = await bench(fake)
    expect([lineView(again).length, kindOf(await again.roster.say({ tendy, words: "hi" }))]).toEqual([1, "gone"])
    await again.stop()
  })

  test("a Tendy ends a Tendy it started and no other, Home's Tendy is never ended, and one with Tendies under it is refused naming them", async () => {
    const b = await bench(fakeWorld(FAKE_START))
    const lead = await builderUnder(b, b.roster.home)
    const other = await builderUnder(b, b.roster.home)
    const helper = await builderUnder(b, lead, { kind: "tendy", tendy: lead })
    const byOther = await b.roster.end(helper, { kind: "tendy", tendy: other })
    const home = await b.roster.end(b.roster.home, PERSON)
    const withChild = await b.roster.end(lead, PERSON)
    const byLead = await b.roster.end(helper, { kind: "tendy", tendy: lead })
    const afterChild = await b.roster.end(lead, PERSON)
    expect([kindOf(byOther), kindOf(home), kindOf(byLead), kindOf(afterChild)]).toEqual(["denied", "denied", "done", "done"])
    expect(withChild).toEqual({ kind: "refused", refusal: { kind: { kind: "invalid" }, why: "builder 1 has Tendies under it that have not ended: builder 3" } })
    await b.stop()
  })

  test("a Tendy with Tendies under it on another machine is refused naming them, as for its own", async () => {
    const fake = fakeWorld(FAKE_START)
    const first = await bench(fake)
    const lead = await builderUnder(first, first.roster.home)
    await first.stop()
    const far: RosterEntry = { id: TendyId.spelled("t-far"), name: "builder 9", role: BUILDER, parent: lead, machine: "devbox" as MachineId, worktree: null, state: { kind: "idle" }, helping: null }
    const b = await bench(fake, { ...OPEN, elsewhere: [far] })
    expect(await b.roster.end(lead, PERSON)).toEqual({ kind: "refused", refusal: { kind: { kind: "invalid" }, why: "builder 1 has Tendies under it that have not ended: builder 9" } })
    await b.stop()
  })
})

describe("a record the state document does not take", () => {
  test("a start whose record cannot be kept ends its run and answers unreachable, with no Tendy left on the roster; an end that cannot be kept answers unreachable too", async () => {
    const b = await bench(fakeWorld(FAKE_START))
    const kept = await builderUnder(b, b.roster.home)
    await named(b, kept)
    await b.writer.close()
    const started = await b.roster.start({ role: BUILDER, parent: b.roster.home, brief: "build the shelf", machine: "local" }, PERSON, null)
    expect([kindOf(started), b.roster.lines().map((one) => one.id), b.ran.all().filter((run) => run.ended === null).map((run) => run.tendy)]).toEqual(["unreachable", [b.roster.home, kept], [kept]])
    expect(started.kind === "refused" ? started.refusal.why : "").toContain("builder 2 was not started")
    const ended = await b.roster.end(kept, PERSON)
    expect([kindOf(ended), b.roster.lines().map((one) => one.id)]).toEqual(["unreachable", [b.roster.home, kept]])
    await b.stop()
  })
})

describe("ending a Tendy that is on its way up", () => {
  test("a Tendy still starting is not ended: the end is refused, and the Tendy starts", async () => {
    const b = await bench(fakeWorld(FAKE_START))
    const starting = b.roster.start({ role: BUILDER, parent: b.roster.home, brief: "build the shelf", machine: "local" }, PERSON, null)
    const tendy = b.roster.lines().find((one) => one.id !== b.roster.home)!.id
    const ended = await b.roster.end(tendy, PERSON)
    expect([kindOf(ended), startedTendy(await starting), b.ran.live(tendy) !== null, lineView(b).map((line) => line[0])]).toEqual(["invalid", tendy, true, [b.roster.home, tendy]])
    await b.stop()
  })

  test("a Tendy being launched again is ended once that launch is in: no run is left behind an ended Tendy", async () => {
    const fake = fakeWorld(FAKE_START)
    const first = await bench(fake)
    const tendy = await builderUnder(first, first.roster.home)
    await named(first, tendy)
    await first.stop()
    const again = await bench(fake)
    const saying = again.roster.say({ tendy, words: "are you there" })
    const ended = await again.roster.end(tendy, PERSON)
    await saying
    await settle()
    expect([kindOf(ended), again.ran.live(tendy), again.ran.all().map((run) => run.ended?.why.kind), lineView(again).length]).toEqual(["done", null, ["stopped"], 1])
    await again.stop()
  })
})

describe("supervisors and pins are on the record", () => {
  test("a garden's picks are kept on its record and read back after a restart; an unknown Tendy, an unknown role and a role that supervises nothing are refused", async () => {
    const fake = fakeWorld(FAKE_START)
    const b = await bench(fake)
    const home = b.roster.home
    const answers = await Promise.all([
      b.roster.supervise({ tendy: TendyId.spelled("t-nobody"), supervisors: [RoleId.spelled("safety")] }),
      b.roster.supervise({ tendy: home, supervisors: [RoleId.spelled("nobody")] }),
      b.roster.supervise({ tendy: home, supervisors: [BUILDER] }),
    ])
    const picked = await b.roster.supervise({ tendy: home, supervisors: [RoleId.spelled("safety"), RoleId.spelled("safety")] })
    await b.stop()
    const again = await bench(fake)
    expect(answers.map((one) => (one.kind === "refused" ? [one.refusal.kind.kind, one.refusal.why] : one.kind))).toEqual([
      ["unknown", "no Tendy t-nobody is on the roster"],
      ["unknown", "no role is called nobody"],
      ["invalid", "builder supervises nothing"],
    ])
    expect([picked, [...again.roster.picks()], again.roster.lines()[0]!.supervisors]).toEqual([{ kind: "done", done: { supervised: home } as never }, [[home, [RoleId.spelled("safety")]]], [RoleId.spelled("safety")]])
    await again.stop()
  })

  test("pin and unpin answer what models answers, for the role the Tendy wears; an unknown Tendy is refused", async () => {
    const b = await bench(fakeWorld(FAKE_START))
    const tendy = await builderUnder(b, b.roster.home)
    const pinned = await b.roster.pin({ tendy, ladder: "solo" }, PERSON)
    const missing = await b.roster.pin({ tendy, ladder: "nowhere" }, PERSON)
    const unpinned = await b.roster.unpin(tendy, PERSON)
    const twice = await b.roster.unpin(tendy, PERSON)
    const nobody = await b.roster.pin({ tendy: TendyId.spelled("t-nobody"), ladder: "solo" }, PERSON)
    expect([pinned.kind === "done" && pinned.done.pinned, kindOf(missing), unpinned, kindOf(twice), kindOf(nobody)]).toEqual(["solo", "unknown", { kind: "done", done: { unpinned: "solo", by: PERSON } as never }, "invalid", "unknown"])
    await b.stop()
  })
})

describe("what hosts a Tendy is read whole", () => {
  test("a Builder names its role, its live run, the route's model, its pin, the ladders its role may take and the supervisor it is under; Home never launched has no run and no model", async () => {
    const b = await bench(fakeWorld(FAKE_START))
    const home = b.roster.home
    const tendy = await builderUnder(b, home)
    const before = b.roster.hosting(tendy)
    await b.roster.pin({ tendy, ladder: "solo" }, PERSON)
    await b.roster.supervise({ tendy: home, supervisors: [SAFETY] })
    const after = b.roster.hosting(tendy)
    const resting = b.roster.hosting(home)
    await b.stop()
    expect(before).toEqual({
      kind: "hosting",
      hosting: { displayName: "builder 1", alive: true, role: BUILDER, pinned: null, ladders: ["solo"], worktree: false, supervised: false, model: null, effort: null },
    })
    expect(after.kind === "hosting" && [after.hosting.pinned, after.hosting.supervised]).toEqual(["solo", true])
    expect(resting.kind === "hosting" && [resting.hosting.displayName, resting.hosting.role, resting.hosting.alive, resting.hosting.model, resting.hosting.supervised]).toEqual(["home", GARDENER, false, null, true])
  })

  test("an unknown Tendy is refused naming the closest, and an ended one is gone", async () => {
    const b = await bench(fakeWorld(FAKE_START))
    const tendy = await builderUnder(b, b.roster.home)
    await b.roster.end(tendy, PERSON)
    const answers = [b.roster.hosting(TendyId.spelled("t-nobody")), b.roster.hosting(tendy)]
    await b.stop()
    expect(answers.map((one) => (one.kind === "refused" ? one.refusal.kind.kind : one.kind))).toEqual(["unknown", "gone"])
  })
})

describe("the person stops a Tendy's turn and lets it go on", () => {
  const running = async () => {
    const b = await bench(fakeWorld(FAKE_START), { ...OPEN, can: NONE })
    b.fake.processes.script("/bun", { kind: "runs" })
    const tendy = await builderUnder(b, b.roster.home)
    b.program.play([{ kind: "say", text: "on it" }, { kind: "call", tool: "shelf_peek" }])
    await b.roster.say({ tendy, words: "first" })
    while (!(await b.rows(tendy)).some((row) => (row as { kind: string }).kind === "agent")) await settle()
    return { b, tendy }
  }

  test("a running turn is stopping, the words waiting for it are taken back, and the turn rests with the Stopped note", async () => {
    const { b, tendy } = await running()
    await b.roster.say({ tendy, words: "and this" })
    const stopped = await b.roster.stop(tendy, PERSON)
    b.fake.processes.scriptArgs("/bun", [], ENDS)
    while (b.roster.state(tendy).kind !== "idle") await settle()
    const rows = await b.rows(tendy)
    const delivered = b.program.deliveries().map((one) => one.text)
    await b.stop()
    expect(stopped).toEqual({ kind: "stopped", stopping: true, withdrawn: ["and this"] })
    expect([rows.at(-1), delivered]).toEqual([{ kind: "note", words: "Stopped.", detail: null }, ["first"]])
  })

  test("an idle Tendy and one with no conversation have nothing stopping and nothing taken back; an ended or unknown one is refused", async () => {
    const b = await bench(fakeWorld(FAKE_START))
    const tendy = await builderUnder(b, b.roster.home)
    const gone = await builderUnder(b, b.roster.home)
    await b.roster.end(gone, PERSON)
    const answers = [await b.roster.stop(tendy, PERSON), await b.roster.stop(b.roster.home, PERSON), await b.roster.stop(gone, PERSON), await b.roster.stop(TendyId.spelled("t-nobody"), PERSON)]
    await b.stop()
    expect(answers.map((one) => (one.kind === "refused" ? one.refusal.kind.kind : one))).toEqual([
      { kind: "stopped", stopping: false, withdrawn: [] },
      { kind: "stopped", stopping: false, withdrawn: [] },
      "gone",
      "unknown",
    ])
  })

  test("mail held while a Tendy is stopped is delivered once it goes on; going on when not stopped, or with no conversation, is done and delivers nothing", async () => {
    const b = await bench(fakeWorld(FAKE_START), { ...OPEN, can: NONE })
    const tendy = await builderUnder(b, b.roster.home)
    const unstopped = await b.roster.resume(tendy, PERSON)
    const resting = await b.roster.resume(b.roster.home, PERSON)
    await b.roster.stop(tendy, PERSON)
    b.program.play([{ kind: "say", text: "read it" }])
    const held = await b.talks.of(tendy)!.deliver({ by: { kind: "tendy", tendy: b.roster.home }, words: "the shelf is ready", kind: "mail" })
    const beforeResume = b.program.deliveries().length
    const resumed = await b.roster.resume(tendy, PERSON)
    while (b.program.deliveries().length === 0 || b.roster.state(tendy).kind !== "idle") await settle()
    const nobody = await b.roster.resume(TendyId.spelled("t-nobody"), PERSON)
    const delivered = b.program.deliveries().map((one) => one.text)
    await b.stop()
    expect([unstopped, resting, held, beforeResume, resumed]).toEqual([
      { kind: "done", done: { resumed: tendy } as never },
      { kind: "done", done: { resumed: b.roster.home } as never },
      { kind: "held", why: "stopped" },
      0,
      { kind: "done", done: { resumed: tendy } as never },
    ])
    expect([delivered, kindOf(nobody)]).toEqual([["the shelf is ready"], "unknown"])
  })
})

describe("a role says who supervises its Tendies from the start", () => {
  const safeGardener = changed(REGISTRY, GARDENER, (role) => ({ ...role, supervisedBy: [SAFETY], worksIn: { kind: "folder" } }))

  test("a fresh Home picks the supervisors the Gardener names, and keeps them after a restart", async () => {
    const fake = fakeWorld(FAKE_START)
    const b = await bench(fake, { ...OPEN, registry: safeGardener })
    const picked = [...b.roster.picks()]
    await b.stop()
    const again = await bench(fake)
    expect([picked, again.roster.lines()[0]!.supervisors]).toEqual([[[b.roster.home, [SAFETY]]], [SAFETY]])
    await again.stop()
  })

  test("a started Tendy picks the supervisors its role names, and tendies.supervise replaces them", async () => {
    const b = await bench(fakeWorld(FAKE_START), { ...OPEN, registry: changed(REGISTRY, BUILDER, (role) => ({ ...role, supervisedBy: [SAFETY], worksIn: { kind: "folder" } })) })
    const tendy = await builderUnder(b, b.roster.home)
    const first = b.roster.lines().find((one) => one.id === tendy)!.supervisors
    await b.roster.supervise({ tendy, supervisors: [] })
    expect([first, b.roster.lines().find((one) => one.id === tendy)!.supervisors]).toEqual([[SAFETY], []])
    await b.stop()
  })

  test("a role that supervises is picked, never worn: its start is refused and nothing is launched", async () => {
    const b = await bench(fakeWorld(FAKE_START))
    const started = await b.roster.start({ role: SAFETY, parent: b.roster.home, brief: "", machine: "local" }, PERSON, null)
    expect([started, b.program.launches().length, b.roster.lines().length]).toEqual([
      { kind: "refused", refusal: { kind: { kind: "denied" }, why: "safety supervises, so it is picked with tendies.supervise and never worn by a Tendy" } },
      0,
      1,
    ])
    await b.stop()
  })
})

describe("Home's Tendy runs", () => {
  const skillsOf = (registry: Registry, role: RoleId) => registry.role(role)!.skills

  test("it rests from first boot, and the first words launch its program once, on the Gardener's route, wearing the Gardener's skills", async () => {
    const b = await bench(fakeWorld(FAKE_START))
    const rested = b.program.launches().length
    b.program.play([{ kind: "say", text: "hello from home" }])
    const said = await Promise.all([b.roster.say({ tendy: b.roster.home, words: "hello" }), b.roster.say({ tendy: b.roster.home, words: "and you" }), b.roster.wake(b.roster.home)])
    await settle()
    const plans = b.program.launches()
    expect([rested, plans.length, plans[0]!.skills, plans[0]!.resume, plans[0]!.route]).toEqual([0, 1, skillsOf(REGISTRY, GARDENER), null, { program: STAND_IN, credential: { kind: "own" }, model: null, effort: null }])
    expect([said[0].kind, said[2], b.program.deliveries()[0]!.text]).toEqual(["done", { kind: "awake" }, "hello"])
    await b.stop()
  })

  test("after a restart its launch wears the Gardener's skills as they are loaded then, resuming its conversation", async () => {
    const fake = fakeWorld(FAKE_START)
    const first = await bench(fake)
    await first.roster.say({ tendy: first.roster.home, words: "hello" })
    const token = await named(first, first.roster.home)
    await first.stop()
    const grown: Role["skills"] = [{ name: SkillName.spelled("gardening"), body: "Tend the garden as it is now." }]
    const again = await bench(fake, { ...OPEN, registry: changed(REGISTRY, GARDENER, (role) => ({ ...role, skills: grown })) })
    await again.roster.say({ tendy: again.roster.home, words: "still there?" })
    const plan = again.program.launches()[0]!
    expect([again.program.launches().length, plan.skills, plan.resume]).toEqual([1, grown, { kind: "continue", token }])
    await again.stop()
  })

  test("a spawn models refuses leaves it asleep in the refusal's words, launching nothing and writing nothing", async () => {
    const b = await bench(fakeWorld(FAKE_START), { ...OPEN, fence: { ...ANYTHING, programs: [] } })
    const revision = b.writer.doc().revision
    const woken = await b.roster.wake(b.roster.home)
    const said = await b.roster.say({ tendy: b.roster.home, words: "hello" })
    expect([woken, kindOf(said), b.program.launches().length, b.writer.doc().revision]).toEqual([
      { kind: "asleep", why: "The role gardener may not start on this: the program stand-in is outside its fence." },
      "unreachable",
      0,
      revision,
    ])
    await b.stop()
  })
})

describe("a Tendy whose role is gone from the code folder", () => {
  test("stays asleep, naming the role, and launches nothing", async () => {
    const fake = fakeWorld(FAKE_START)
    const first = await bench(fake)
    const tendy = await builderUnder(first, first.roster.home)
    await named(first, tendy)
    await first.stop()
    const again = await bench(fake, { ...OPEN, registry: changed(REGISTRY, BUILDER, () => null) })
    expect([await again.roster.wake(tendy), again.program.launches().length]).toEqual([{ kind: "asleep", why: "builder 1 wears the role builder, which is no longer in the code folder" }, 0])
    await again.stop()
  })
})

const heldOwners = async (b: Bench): Promise<readonly TendyId[]> => {
  const held = await b.trees.held()
  if (held.kind !== "held") throw new Error(JSON.stringify(held))
  return held.held.map((one) => one.owner)
}

const recordOf = (b: Bench, tendy: TendyId): { readonly [field: string]: Json } => b.writer.doc().part(partKey(["roster", "tendies", tendy])) as { readonly [field: string]: Json }

const branchOf = (tendy: TendyId): Branch => parseBranch(tendy) as Branch

describe("a role whose Tendies work in a worktree", () => {
  test("a start checks out a worktree of the repository chosen in the starter's garden, on a branch named for the Tendy, and launches it there; its record, roster entry and hosting say so", async () => {
    const setup = worktreeSetup()
    const fake = fakeWorld(FAKE_START)
    const b = await bench(fake, setup)
    choose(setup, b.roster.home, REMOTE)
    const tendy = await builderUnder(b, b.roster.home)
    const at = `${TREES}/${tendy}`
    const hosted = b.roster.hosting(tendy)
    expect([b.program.launches()[0]!.cwd, b.roster.roster().entries.find((one) => one.id === tendy)!.worktree, hosted.kind === "hosting" && hosted.hosting.worktree, recordOf(b, tendy).worktree]).toEqual([at, at, true, at])
    expect(await setup.repo.checkout(at)).toMatchObject({ kind: "checkout", checkout: { remote: REMOTE, branch: branchOf(tendy) } })
    expect(b.asked).toEqual([[b.roster.home, REPOSITORY]])
    await b.stop()
  })

  test("a Tendy of a role that works in a folder has none: its entry and hosting say so, and it is launched in its own folder under Tend's data", async () => {
    const b = await bench(fakeWorld(FAKE_START))
    const tendy = await builderUnder(b, b.roster.home)
    const hosted = b.roster.hosting(tendy)
    expect([b.program.launches()[0]!.cwd, b.roster.roster().entries.find((one) => one.id === tendy)!.worktree, hosted.kind === "hosting" && hosted.hosting.worktree, b.asked]).toEqual([`/under/work/${tendy}`, null, false, []])
    await b.stop()
  })

  test("a Builder started by a Builder reads the repository in its starter's garden and gets a worktree of its own, on its own branch from the remote's default branch", async () => {
    const setup = worktreeSetup()
    const b = await bench(fakeWorld(FAKE_START), setup)
    choose(setup, b.roster.home, REMOTE)
    const lead = await builderUnder(b, b.roster.home)
    const other = parseRemote("ssh://git.example/other.git") as Remote
    setup.repo.serve(other)
    choose(setup, lead, other)
    const helper = await builderUnder(b, lead, { kind: "tendy", tendy: lead })
    const read = await setup.repo.checkout(`${TREES}/${helper}`)
    expect(b.asked.at(-1)).toEqual([lead, REPOSITORY])
    expect(read).toMatchObject({ kind: "checkout", checkout: { remote: other, branch: branchOf(helper), ahead: 0 } })
    expect(await heldOwners(b)).toEqual([lead, helper])
    await b.stop()
  })

  test("with no repository chosen the start is refused naming the setting and where to choose it, and nothing is checked out, launched or kept", async () => {
    const setup = worktreeSetup()
    const b = await bench(fakeWorld(FAKE_START), setup)
    const revision = b.writer.doc().revision
    const atHome = await b.roster.start({ role: BUILDER, parent: b.roster.home, brief: "", machine: "local" }, PERSON, null)
    choose(setup, b.roster.home, REMOTE)
    const lead = await builderUnder(b, b.roster.home)
    choose(setup, lead, "")
    const before = b.writer.doc().revision
    const under = await b.roster.start({ role: BUILDER, parent: lead, brief: "", machine: "local" }, PERSON, null)
    expect([atHome, under]).toEqual([
      { kind: "refused", refusal: { kind: { kind: "invalid" }, why: "builder.repository is not chosen, and a builder works in a worktree of the repository it names: choose it in Settings, under Home" } },
      { kind: "refused", refusal: { kind: { kind: "invalid" }, why: "builder.repository is not chosen, and a builder works in a worktree of the repository it names: choose it in Settings, under builder 1 or a garden above it" } },
    ])
    expect([revision < before, b.writer.doc().revision, b.program.launches().length, await heldOwners(b), b.roster.lines().length]).toEqual([true, before, 1, [lead], 2])
    await b.stop()
  })

  test("a repository that is not a remote is refused the same way, before anything is checked out", async () => {
    const setup = worktreeSetup()
    const b = await bench(fakeWorld(FAKE_START), setup)
    choose(setup, b.roster.home, "the shelf repo")
    const refused = await b.roster.start({ role: BUILDER, parent: b.roster.home, brief: "", machine: "local" }, PERSON, null)
    expect(refused).toEqual({ kind: "refused", refusal: { kind: { kind: "invalid" }, why: 'builder.repository is "the shelf repo", which is not a repository git can fetch: choose another in Settings, under Home' } })
    expect([b.program.launches().length, await heldOwners(b), b.roster.lines().length]).toEqual([0, [], 1])
    await b.stop()
  })

  test("a checkout that fails refuses the start in the repository's words, launching nothing and keeping nothing", async () => {
    const setup = worktreeSetup()
    const b = await bench(fakeWorld(FAKE_START), setup)
    choose(setup, b.roster.home, "ssh://git.example/nowhere.git")
    const revision = b.writer.doc().revision
    const refused = await b.roster.start({ role: BUILDER, parent: b.roster.home, brief: "", machine: "local" }, PERSON, null)
    expect(refused).toMatchObject({ kind: "refused", refusal: { kind: { kind: "unreachable" }, why: expect.stringContaining("builder 1 was not started: its worktree of ssh://git.example/nowhere.git could not be checked out (") } })
    expect([b.program.launches().length, b.writer.doc().revision, b.roster.lines().length]).toEqual([0, revision, 1])
    await b.stop()
  })

  test("a launch that is refused gives the worktree back and keeps nothing", async () => {
    const setup = { ...worktreeSetup(), launches: false }
    const b = await bench(fakeWorld(FAKE_START), setup)
    choose(setup, b.roster.home, REMOTE)
    const revision = b.writer.doc().revision
    const refused = await b.roster.start({ role: BUILDER, parent: b.roster.home, brief: "", machine: "local" }, PERSON, null)
    expect([kindOf(refused), await heldOwners(b), b.writer.doc().revision, b.roster.lines().length]).toEqual(["unreachable", [], revision, 1])
    await b.stop()
  })

  test("a start whose record cannot be kept stops its run and gives the worktree back", async () => {
    const setup = worktreeSetup()
    const b = await bench(fakeWorld(FAKE_START), setup)
    choose(setup, b.roster.home, REMOTE)
    await b.writer.close()
    const refused = await b.roster.start({ role: BUILDER, parent: b.roster.home, brief: "", machine: "local" }, PERSON, null)
    expect([kindOf(refused), await heldOwners(b), b.ran.all().filter((run) => run.ended === null).length, b.roster.lines().length]).toEqual(["unreachable", [], 0, 1])
    await b.stop()
  })

  test("after a restart, and on words to a Tendy with no run, it is launched again in the same worktree", async () => {
    const setup = worktreeSetup()
    const fake = fakeWorld(FAKE_START)
    const first = await bench(fake, setup)
    choose(setup, first.roster.home, REMOTE)
    const tendy = await builderUnder(first, first.roster.home)
    await named(first, tendy)
    await first.stop()
    const again = await bench(fake, setup)
    await again.roster.say({ tendy, words: "still there?" })
    expect([again.program.launches().map((plan) => plan.cwd), again.roster.roster().entries.find((one) => one.id === tendy)!.worktree]).toEqual([[`${TREES}/${tendy}`], `${TREES}/${tendy}`])
    await again.stop()
  })

  test("ending it removes a worktree with nothing unpushed, and the ended record says it was removed", async () => {
    const setup = worktreeSetup()
    const b = await bench(fakeWorld(FAKE_START), setup)
    choose(setup, b.roster.home, REMOTE)
    const tendy = await builderUnder(b, b.roster.home)
    expect([kindOf(await b.roster.end(tendy, PERSON)), recordOf(b, tendy).worktree, await heldOwners(b)]).toEqual(["done", { kind: "removed" }, []])
    await b.stop()
  })

  test("ending it archives unpushed commits, then removes the worktree, and the ended record names the ref", async () => {
    const setup = worktreeSetup()
    const b = await bench(fakeWorld(FAKE_START), setup)
    choose(setup, b.roster.home, REMOTE)
    const tendy = await builderUnder(b, b.roster.home)
    const made = setup.repo.commit(`${TREES}/${tendy}`)
    if (made.kind !== "committed") throw new Error("no commit")
    const ref = parseRefName(`refs/tend/archive/${tendy}/${tendy}`) as RefName
    expect([kindOf(await b.roster.end(tendy, PERSON)), recordOf(b, tendy).worktree, setup.repo.tip(REMOTE, ref), await heldOwners(b)]).toEqual(["done", { kind: "archived", ref }, made.commit, []])
    await b.stop()
  })

  test("a worktree that cannot be given up is kept where it is: the Tendy ends anyway and its record names the path and why", async () => {
    const setup = worktreeSetup()
    const b = await bench(fakeWorld(FAKE_START), setup)
    choose(setup, b.roster.home, REMOTE)
    const tendy = await builderUnder(b, b.roster.home)
    const at = `${TREES}/${tendy}`
    setup.repo.touch(at)
    expect([kindOf(await b.roster.end(tendy, PERSON)), recordOf(b, tendy).worktree, await heldOwners(b), b.roster.lines().length]).toEqual(["done", { kind: "kept", at, why: `${at} has changes that are not committed` }, [tendy], 1])
    await b.stop()
  })

  test("a record kept before Tendies held worktrees reads as holding none", async () => {
    const fake = fakeWorld(FAKE_START)
    const first = await bench(fake)
    const tendy = await builderUnder(first, first.roster.home)
    const gone = await builderUnder(first, first.roster.home)
    await first.roster.end(gone, PERSON)
    const { worktree: _live, ...oldLive } = recordOf(first, tendy)
    const { worktree: _ended, ...oldEnded } = recordOf(first, gone)
    await first.writer.commit(() => new Map<never, Json>([[partKey(["roster", "tendies", tendy]) as never, oldLive], [partKey(["roster", "tendies", gone]) as never, oldEnded]]))
    await first.stop()
    const again = await bench(fake)
    expect([again.roster.roster().entries.find((one) => one.id === tendy)?.worktree, again.roster.ended(gone)]).toEqual([null, true])
    await again.stop()
  })
})

describe("a supervisor's helpers", () => {
  const REVIEWER = RoleId.spelled("reviewer")
  const TEND: Hand = { kind: "tend" }
  const helped = (): Setup => ({ ...OPEN, registry: changed(REGISTRY, SAFETY, (role) => ({ ...role, helpers: [REVIEWER] })), chosen: new Map() })
  const helperUnder = async (b: Bench, parent: TendyId): Promise<TendyId> => startedTendy(await b.roster.start({ role: REVIEWER, parent, brief: "review the builder", machine: "local" }, TEND, SAFETY))

  test("a helper started for a supervisor is kept helping it, and its roster entry says so after a restart too", async () => {
    const fake = fakeWorld(FAKE_START)
    const first = await bench(fake, helped())
    const helper = await helperUnder(first, first.roster.home)
    const builder = await builderUnder(first, first.roster.home)
    const helpingOf = (b: Bench): readonly (RoleId | null | undefined)[] => [helper, builder].map((id) => b.roster.roster().entries.find((one) => one.id === id)?.helping)
    expect(helpingOf(first)).toEqual([SAFETY, null])
    await first.stop()
    const again = await bench(fake, helped())
    expect(helpingOf(again)).toEqual([SAFETY, null])
    await again.stop()
  })

  test("a Tendy and the person are refused a role a supervising role lists as a helper, naming the supervisor; a non-supervising role's helper is started as before", async () => {
    const b = await bench(fakeWorld(FAKE_START), helped())
    const lead = await builderUnder(b, b.roster.home)
    const words = "reviewer is a helper safety starts for the Tendies it supervises, so a Tendy or the person never starts it"
    const refusedTo = await Promise.all([PERSON, { kind: "tendy", tendy: lead } as Hand].map((by) => b.roster.start({ role: REVIEWER, parent: lead, brief: "", machine: "local" }, by, null)))
    expect(refusedTo.map((answer) => [kindOf(answer), answer.kind === "refused" ? answer.refusal.why : ""])).toEqual([["denied", words], ["denied", words]])
    await b.stop()
    const plain = await bench(fakeWorld(FAKE_START))
    expect(kindOf(await plain.roster.start({ role: REVIEWER, parent: plain.roster.home, brief: "", machine: "local" }, PERSON, null))).toBe("done")
    await plain.stop()
  })

  test("no Tendy is started under a helper: it keeps no garden of its own", async () => {
    const b = await bench(fakeWorld(FAKE_START), helped())
    const helper = await helperUnder(b, b.roster.home)
    const name = b.roster.roster().entries.find((one) => one.id === helper)!.name
    const answer = await b.roster.start({ role: BUILDER, parent: helper, brief: "build", machine: "local" }, PERSON, null)
    expect([kindOf(answer), answer.kind === "refused" ? answer.refusal.why : ""]).toEqual(["denied", `${name} is a helper of safety, and a helper has no Tendies under it: start it in another garden`])
    await b.stop()
  })

  test("Tend's hand ends a helper and no other Tendy", async () => {
    const b = await bench(fakeWorld(FAKE_START), helped())
    const helper = await helperUnder(b, b.roster.home)
    const builder = await builderUnder(b, b.roster.home)
    expect([kindOf(await b.roster.end(builder, TEND)), kindOf(await b.roster.end(helper, TEND))]).toEqual(["denied", "done"])
    await b.stop()
  })

  test("ending a Tendy first ends the helpers standing under it, while a Tendy under it that helps nobody still refuses the end", async () => {
    const b = await bench(fakeWorld(FAKE_START), helped())
    const lead = await builderUnder(b, b.roster.home)
    const helper = await helperUnder(b, lead)
    expect(await b.roster.end(lead, PERSON)).toEqual({ kind: "done", done: { ended: lead } as never })
    expect(b.roster.ended(helper)).toBe(true)
    const other = await builderUnder(b, b.roster.home)
    await helperUnder(b, other)
    const child = await builderUnder(b, other)
    expect(kindOf(await b.roster.end(other, PERSON))).toBe("invalid")
    expect(b.roster.roster().entries.some((one) => one.id === child)).toBe(true)
    await b.stop()
  })

  test("a record kept before Tendies helped anyone reads as helping nobody", async () => {
    const fake = fakeWorld(FAKE_START)
    const first = await bench(fake)
    const tendy = await builderUnder(first, first.roster.home)
    const { helping: _helping, ...old } = recordOf(first, tendy)
    await first.writer.commit(() => new Map<never, Json>([[partKey(["roster", "tendies", tendy]) as never, old]]))
    await first.stop()
    const again = await bench(fake)
    expect(again.roster.roster().entries.find((one) => one.id === tendy)?.helping).toBeNull()
    await again.stop()
  })
})

describe("what a Tendy was told", () => {
  test("its brief from its record, then each line the person typed to it with the words it answered; mail is left out", async () => {
    const b = await bench(fakeWorld(FAKE_START))
    const tendy = await builderUnder(b, b.roster.home)
    b.program.play([{ kind: "say", text: "Which shelf?" }])
    await b.roster.say({ tendy, words: "put jam on the shelf" })
    await settle()
    const told = await b.roster.told(tendy)
    expect(told.kind === "told" ? [told.told.brief, told.told.said.map((one) => one.line)] : told).toEqual(["build the shelf", ["put jam on the shelf"]])
    await b.stop()
  })

  test("Home's empty brief reads as none, an ended Tendy reads gone and an unknown one is refused", async () => {
    const b = await bench(fakeWorld(FAKE_START))
    const tendy = await builderUnder(b, b.roster.home)
    await b.roster.end(tendy, PERSON)
    const home = await b.roster.told(b.roster.home)
    const ended = await b.roster.told(tendy)
    const unknown = await b.roster.told(TendyId.spelled("t-nobody"))
    expect([home.kind === "told" && home.told.brief, ended.kind === "refused" && ended.refusal.kind.kind, unknown.kind === "refused" && unknown.refusal.kind.kind]).toEqual([null, "gone", "unknown"])
    await b.stop()
  })
})

describe("the person renames a Tendy", () => {
  const refusalOf = (answer: Answer): readonly string[] => (answer.kind === "refused" ? [answer.refusal.kind.kind, answer.refusal.why] : [answer.kind])

  test("a rename tidies the white space, writes the one name before it answers, and the roster, lookups, hosting and the data all read it; the old name finds nobody", async () => {
    const b = await bench(fakeWorld(FAKE_START))
    const tendy = await builderUnder(b, b.roster.home)
    const touched = b.touches()
    const renamed = await b.roster.rename({ tendy, name: "  shelf \t  keeper \n" }, PERSON)
    const hosting = b.roster.hosting(tendy)
    expect([renamed, recordOf(b, tendy).name, b.touches() > touched]).toEqual([{ kind: "done", done: { name: "shelf keeper" } as never }, "shelf keeper", true])
    expect([lineView(b).at(-1)![1], b.roster.data().tendies.at(-1)!.name, hosting.kind === "hosting" && hosting.hosting.displayName]).toEqual(["shelf keeper", "shelf keeper", "shelf keeper"])
    expect([b.roster.roster().entries.at(-1)!.name, tendiesNamed("Shelf-Keeper", b.roster.roster().entries), tendiesNamed("builder 1", b.roster.roster().entries)]).toEqual(["shelf keeper", [tendy], []])
    await b.stop()
  })

  test("the same name is no change: it answers done and writes nothing; its own name in another case, or with a hyphen for a space, is kept as typed", async () => {
    const b = await bench(fakeWorld(FAKE_START))
    const tendy = await builderUnder(b, b.roster.home)
    const revision = b.writer.doc().revision
    const same = await b.roster.rename({ tendy, name: " builder  1 " }, PERSON)
    const unwritten = b.writer.doc().revision
    const cased = await b.roster.rename({ tendy, name: "Builder-1" }, PERSON)
    expect([same, unwritten, revision]).toEqual([{ kind: "done", done: { name: "builder 1" } as never }, revision, revision])
    expect([cased, recordOf(b, tendy).name]).toEqual([{ kind: "done", done: { name: "Builder-1" } as never }, "Builder-1"])
    await b.stop()
  })

  test("an empty name, one over 64 characters and one that finds another Tendy, live or ended, by name or by id, are refused invalid saying what to type instead, and nothing is written", async () => {
    const b = await bench(fakeWorld(FAKE_START))
    const tendy = await builderUnder(b, b.roster.home)
    const other = await builderUnder(b, b.roster.home)
    const gone = await builderUnder(b, b.roster.home)
    await b.roster.end(gone, PERSON)
    const revision = b.writer.doc().revision
    const answers = [
      await b.roster.rename({ tendy, name: " \t " }, PERSON),
      await b.roster.rename({ tendy, name: "x".repeat(65) }, PERSON),
      await b.roster.rename({ tendy, name: "BUILDER-2" }, PERSON),
      await b.roster.rename({ tendy, name: "builder 3" }, PERSON),
      await b.roster.rename({ tendy, name: other }, PERSON),
      await b.roster.rename({ tendy, name: "home" }, PERSON),
    ]
    const fits = await b.roster.rename({ tendy, name: "é".repeat(64) }, PERSON)
    expect(answers.map(refusalOf)).toEqual([
      ["invalid", "A name cannot be empty: type the name builder 1 should go by."],
      ["invalid", "A name is at most 64 characters, and this one has 65: type a shorter one."],
      ["invalid", `BUILDER-2 is taken by builder 2: type a name no other Tendy here goes by.`],
      ["invalid", `builder 3 is taken by builder 3, which has ended: type a name no other Tendy here goes by.`],
      ["invalid", `${other} is taken by builder 2: type a name no other Tendy here goes by.`],
      ["invalid", `home is taken by home: type a name no other Tendy here goes by.`],
    ])
    expect([b.writer.doc().revision > revision, fits.kind, answers.length]).toEqual([true, "done", 6])
    await b.stop()
  })

  test("only the person renames: a Tendy, a supervisor's hand and Tend's own are refused denied; Home keeps its name", async () => {
    const b = await bench(fakeWorld(FAKE_START))
    const tendy = await builderUnder(b, b.roster.home)
    const answers = [
      await b.roster.rename({ tendy, name: "keeper" }, { kind: "tendy", tendy: b.roster.home }),
      await b.roster.rename({ tendy, name: "keeper" }, { kind: "tendy", tendy }),
      await b.roster.rename({ tendy, name: "keeper" }, { kind: "tend" }),
      await b.roster.rename({ tendy: b.roster.home, name: "garden" }, PERSON),
    ]
    expect(answers.map(refusalOf)).toEqual([
      ["denied", "builder 1 is renamed by the person alone"],
      ["denied", "builder 1 is renamed by the person alone"],
      ["denied", "builder 1 is renamed by the person alone"],
      ["denied", "Home keeps its name"],
    ])
    expect(lineView(b).map((one) => one[1])).toEqual(["home", "builder 1"])
    await b.stop()
  })

  test("an ended Tendy is gone and one never seen is unknown", async () => {
    const b = await bench(fakeWorld(FAKE_START))
    const tendy = await builderUnder(b, b.roster.home)
    await b.roster.end(tendy, PERSON)
    const answers = [await b.roster.rename({ tendy, name: "keeper" }, PERSON), await b.roster.rename({ tendy: TendyId.spelled("t-nobody"), name: "keeper" }, PERSON)]
    expect(answers.map(kindOf)).toEqual(["gone", "unknown"])
    await b.stop()
  })

  test("a rename is not told to the program and launches nothing", async () => {
    const b = await bench(fakeWorld(FAKE_START))
    const tendy = await builderUnder(b, b.roster.home)
    await b.roster.rename({ tendy, name: "keeper" }, PERSON)
    await settle()
    expect([b.program.launches().length, b.program.deliveries().length, await b.rows(tendy)]).toEqual([1, 0, []])
    await b.stop()
  })

  test("the name stands after a restart, and a minted name skips any name a record holds, live or ended", async () => {
    const fake = fakeWorld(FAKE_START)
    const first = await bench(fake)
    const one = await builderUnder(first, first.roster.home)
    const two = await builderUnder(first, first.roster.home)
    await first.roster.rename({ tendy: one, name: "Builder 3" }, PERSON)
    await first.roster.rename({ tendy: two, name: "builder-4" }, PERSON)
    await first.roster.end(two, PERSON)
    await first.stop()
    const again = await bench(fake)
    const minted = await builderUnder(again, again.roster.home)
    expect(again.roster.lines().map((line) => line.name)).toEqual(["home", "Builder 3", "builder 5"])
    expect(again.roster.lines().at(-1)!.id).toBe(minted)
    await again.stop()
  })
})

describe("the person starts a Tendy over", () => {
  test("a resting Tendy forgets its conversation in one write before the answer, keeps its id, name, role, parent, brief, routes and supervisors, and its transcript ends with the note", async () => {
    const b = await bench(fakeWorld(FAKE_START))
    const tendy = await builderUnder(b, b.roster.home)
    b.program.play([{ kind: "say", text: "on it" }])
    await b.roster.say({ tendy, words: "build it" })
    await named(b, tendy)
    while (b.roster.state(tendy).kind !== "idle" || !(await b.rows(tendy)).some((row) => (row as { kind: string }).kind === "agent")) await settle()
    while (recordOf(b, tendy).conversation === null) await settle()
    const before = recordOf(b, tendy)
    const revision = b.writer.doc().revision
    const over = await b.roster.startOver(tendy, PERSON)
    const after = recordOf(b, tendy)
    const rows = await b.rows(tendy)
    expect([over, after.conversation, b.writer.doc().revision, b.ran.live(tendy), b.program.launches().length]).toEqual([{ kind: "done", done: { startedOver: tendy } as never }, null, revision + 1, null, 1])
    expect({ ...after, conversation: before.conversation } as Json).toEqual(before)
    expect(rows).toEqual([{ kind: "person", words: "build it" }, { kind: "agent", words: "on it" }, { kind: "note", words: "Started over.", detail: null }])
    await b.stop()
  })

  test("its next words launch a fresh program given its brief, rows number on after the note, and the launch after that continues the new conversation", async () => {
    const b = await bench(fakeWorld(FAKE_START))
    const tendy = await builderUnder(b, b.roster.home)
    const old = await named(b, tendy)
    await b.roster.startOver(tendy, PERSON)
    b.program.play([{ kind: "say", text: "fresh" }])
    await b.roster.say({ tendy, words: "hello again" })
    const fresh = await named(b, tendy)
    while ((await b.rows(tendy)).length < 3) await settle()
    const page = (await b.talks.pages(tendy).page(null)).rows
    b.program.play([{ kind: "exit", code: 0 }])
    await b.roster.say({ tendy, words: "bye" })
    while (b.ran.live(tendy) !== null) await settle()
    while (recordOf(b, tendy).conversation !== fresh) await settle()
    await b.roster.say({ tendy, words: "back" })
    const plans = b.program.launches()
    expect([plans.length, plans[1]!.resume, plans[1]!.guidance.items.at(-1), plans[1]!.cwd, plans[2]!.resume, fresh === old]).toEqual([3, null, "Your brief: build the shelf", plans[0]!.cwd, { kind: "continue", token: fresh }, false])
    expect(page.map((row) => [row.n, row.row.kind])).toEqual([[0, "note"], [1, "person"], [2, "agent"]])
    await b.stop()
  })

  test("a running turn is stopped first, with the Stopped note, then the Started over note", async () => {
    const b = await bench(fakeWorld(FAKE_START), { ...OPEN, can: NONE })
    b.fake.processes.script("/bun", { kind: "runs" })
    const tendy = await builderUnder(b, b.roster.home)
    b.program.play([{ kind: "say", text: "on it" }, { kind: "call", tool: "shelf_peek" }])
    await b.roster.say({ tendy, words: "first" })
    await working(b.roster, tendy)
    const over = await b.roster.startOver(tendy, PERSON)
    b.fake.processes.scriptArgs("/bun", [], ENDS)
    const rows = await b.rows(tendy)
    expect([over.kind, b.roster.state(tendy).kind, b.ran.live(tendy), rows.slice(-2)]).toEqual(["done", "idle", null, [{ kind: "note", words: "Stopped.", detail: null }, { kind: "note", words: "Started over.", detail: null }]])
    await b.stop()
  })

  test("words said while a start over is underway wait for it and launch fresh, and a second start over asked meanwhile is the same one, with one note", async () => {
    const b = await bench(fakeWorld(FAKE_START))
    const tendy = await builderUnder(b, b.roster.home)
    await named(b, tendy)
    const over = b.roster.startOver(tendy, PERSON)
    const twice = b.roster.startOver(tendy, PERSON)
    b.program.play([{ kind: "say", text: "fresh" }])
    const said = await b.roster.say({ tendy, words: "hello again" })
    expect([(await over).kind, (await twice).kind, said.kind]).toEqual(["done", "done", "done"])
    while (!(await b.rows(tendy)).some((row) => (row as { kind: string }).kind === "agent")) await settle()
    expect([b.program.launches().map((plan) => plan.resume), (await b.rows(tendy)).filter((row) => (row as { kind: string }).kind === "note").length]).toEqual([[null, null], 1])
    await b.stop()
  })

  test("a Tendy started over the moment it launched does not get its old conversation back", async () => {
    const b = await bench(fakeWorld(FAKE_START))
    const tendy = await builderUnder(b, b.roster.home)
    const over = await b.roster.startOver(tendy, PERSON)
    for (const _ of Array.from({ length: 50 })) await settle()
    b.program.play([{ kind: "say", text: "fresh" }])
    await b.roster.say({ tendy, words: "hello again" })
    expect([over.kind, b.program.launches().map((plan) => plan.resume)]).toEqual(["done", [null, null]])
    await b.stop()
  })

  test("mail after a start over launches a fresh program too", async () => {
    const b = await bench(fakeWorld(FAKE_START))
    const tendy = await builderUnder(b, b.roster.home)
    await named(b, tendy)
    await b.roster.startOver(tendy, PERSON)
    expect(await b.roster.wake(tendy)).toEqual({ kind: "awake" })
    expect(b.program.launches().map((plan) => plan.resume)).toEqual([null, null])
    await b.stop()
  })

  test("only the person starts a Tendy over; an ended one is gone, one never seen unknown, one still starting refused in words; Home's Tendy and a helper start over like any other", async () => {
    const b = await bench(fakeWorld(FAKE_START))
    const tendy = await builderUnder(b, b.roster.home)
    const gone = await builderUnder(b, b.roster.home)
    await b.roster.end(gone, PERSON)
    const helper = startedTendy(await b.roster.start({ role: RoleId.spelled("reviewer"), parent: b.roster.home, brief: "", machine: "local" }, { kind: "tend" }, SAFETY))
    const starting = b.roster.start({ role: BUILDER, parent: b.roster.home, brief: "", machine: "local" }, PERSON, null)
    const fresh = b.roster.lines().at(-1)!.id
    const stillStarting = await b.roster.startOver(fresh, PERSON)
    await starting
    const answers = [
      await b.roster.startOver(tendy, { kind: "tendy", tendy }),
      await b.roster.startOver(tendy, { kind: "tend" }),
      await b.roster.startOver(gone, PERSON),
      await b.roster.startOver(TendyId.spelled("t-nobody"), PERSON),
    ]
    expect([...answers.map(kindOf), stillStarting]).toEqual(["denied", "denied", "gone", "unknown", { kind: "refused", refusal: { kind: { kind: "invalid" }, why: "builder 4 is still starting: start it over once it has started" } }])
    expect(answers[0]!.kind === "refused" && answers[0]!.refusal.why).toBe("builder 1 is started over by the person alone")
    expect([kindOf(await b.roster.startOver(b.roster.home, PERSON)), kindOf(await b.roster.startOver(helper, PERSON))]).toEqual(["done", "done"])
    await b.stop()
  })
})
