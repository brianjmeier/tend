import { expect, test } from "bun:test"

import { actsHome, holdsHome, RESTING, stepHome, type Asking, type HomeEvent, type HomeHere, type Message, type Reply, type Stepped } from "./home-rule"

const MACHINES = ["mac", "box"] as const

type Machine = (typeof MACHINES)[number]

type Item =
  | { readonly kind: "request"; readonly from: Machine; readonly to: Machine; readonly asking: Asking; readonly message: Message; readonly content: readonly string[]; readonly epoch: number }
  | { readonly kind: "reply"; readonly to: Machine; readonly from: Machine; readonly asking: Asking; readonly message: Message; readonly reply: Reply; readonly epoch: number }
  | { readonly kind: "silent"; readonly at: Machine; readonly about: Machine; readonly asking: Asking; readonly message: Message; readonly epoch: number }

type World = {
  readonly here: Readonly<Record<Machine, HomeHere>>
  readonly epoch: Readonly<Record<Machine, number>>
  readonly content: Readonly<Record<Machine, readonly string[] | null>>
  readonly link: boolean
  readonly queue: readonly Item[]
  readonly accepted: readonly string[]
  readonly writes: number
  readonly presses: number
}

export type Move =
  | { readonly kind: "press"; readonly at: Machine }
  | { readonly kind: "deliver"; readonly index: number }
  | { readonly kind: "lose"; readonly index: number }
  | { readonly kind: "down" }
  | { readonly kind: "up" }
  | { readonly kind: "timer"; readonly at: Machine }
  | { readonly kind: "stop"; readonly at: Machine }
  | { readonly kind: "keep"; readonly at: Machine }
  | { readonly kind: "leave"; readonly at: Machine }
  | { readonly kind: "restart"; readonly at: Machine }
  | { readonly kind: "write"; readonly at: Machine; readonly what: "settings" | "board" }

const other = (machine: Machine): Machine => (machine === "mac" ? "box" : "mac")

const START: World = {
  here: { mac: { kind: "holds", generation: 0, seen: 0, mark: RESTING }, box: { kind: "none", seen: 0 } },
  epoch: { mac: 0, box: 0 },
  content: { mac: [], box: null },
  link: true,
  queue: [],
  accepted: [],
  writes: 0,
  presses: 0,
}

const failed = (item: Item): Item | null => {
  if (item.kind === "silent") return item
  if (item.kind === "request") return { kind: "silent", at: item.from, about: item.to, asking: item.asking, message: item.message, epoch: item.epoch }
  return { kind: "silent", at: item.to, about: item.from, asking: item.asking, message: item.message, epoch: item.epoch }
}

const applied = (world: World, at: Machine, stepped: Stepped, carried: readonly string[]): { readonly world: World; readonly sent: readonly Item[] } => {
  const content = stepped.effect === "took" ? carried : stepped.effect === "dropped" ? null : world.content[at]
  const sent = stepped.sends.map((send): Item => {
    const to = send.to as Machine
    if (world.link) return { kind: "request", from: at, to, asking: send.asking, message: send.message, content: content ?? [], epoch: world.epoch[at] }
    return { kind: "silent", at, about: to, asking: send.asking, message: send.message, epoch: world.epoch[at] }
  })
  return { world: { ...world, here: { ...world.here, [at]: stepped.here }, content: { ...world.content, [at]: content } }, sent }
}

const stepAt = (world: World, at: Machine, event: HomeEvent, carried: readonly string[]): World => {
  const result = applied(world, at, stepHome(world.here[at], event), carried)
  return { ...result.world, queue: [...result.world.queue, ...result.sent] }
}

const followBoth = (world: World): World => MACHINES.reduce((was, machine) => stepAt(was, machine, { kind: "follow", linked: [other(machine)] }, []), world)

const delivered = (world: World, index: number): World => {
  const item = world.queue[index]!
  const queue = world.queue.filter((_, at) => at !== index)
  const rest = { ...world, queue }
  if (item.kind === "silent") return item.epoch === world.epoch[item.at] ? stepAt(rest, item.at, { kind: "silent", to: item.about, asking: item.asking, message: item.message }, []) : rest
  if (item.kind === "reply") return item.epoch === world.epoch[item.to] ? stepAt(rest, item.to, { kind: "answered", to: item.from, asking: item.asking, message: item.message, reply: item.reply }, []) : rest
  const stepped = stepHome(world.here[item.to], { kind: "received", from: item.from, message: item.message })
  const result = applied(rest, item.to, stepped, item.content)
  const reply: readonly Item[] = stepped.reply === null ? [] : [{ kind: "reply", to: item.from, from: item.to, asking: item.asking, message: item.message, reply: stepped.reply, epoch: item.epoch }]
  return { ...result.world, queue: [...result.world.queue, ...result.sent, ...reply] }
}

const written = (world: World, at: Machine, what: string): World => {
  const content = world.content[at]
  if (!actsHome(world.here[at]) || content === null) return { ...world, writes: world.writes + 1 }
  const write = `${what}${world.writes}`
  return { ...world, writes: world.writes + 1, accepted: [...world.accepted, write], content: { ...world.content, [at]: [...content, write] } }
}

export const moved = (world: World, move: Move): World => {
  if (move.kind === "press") return { ...stepAt(world, move.at, { kind: "press", to: other(move.at) }, []), presses: world.presses + 1 }
  if (move.kind === "deliver") return delivered(world, move.index)
  if (move.kind === "lose") return { ...world, queue: world.queue.flatMap((item, at) => (at === move.index ? [failed(item)!] : [item])) }
  if (move.kind === "down") return { ...world, link: false, queue: world.queue.map((item) => failed(item)!) }
  if (move.kind === "up") return followBoth({ ...world, link: true })
  if (move.kind === "timer") return stepAt(world, move.at, { kind: "follow", linked: [other(move.at)] }, [])
  if (move.kind === "stop" || move.kind === "keep" || move.kind === "leave") return stepAt(world, move.at, { kind: move.kind }, [])
  if (move.kind === "restart") return stepAt({ ...world, epoch: { ...world.epoch, [move.at]: world.epoch[move.at] + 1 } }, move.at, { kind: "follow", linked: [other(move.at)] }, [])
  return written(world, move.at, move.what)
}

type Bounds = { readonly depth: number; readonly writes: number; readonly presses: number; readonly first: readonly Move[] }

const movesOf = (world: World, bounds: Bounds): readonly Move[] => {
  const each = (make: (at: Machine) => Move): readonly Move[] => MACHINES.map(make)
  const items = world.queue.map((_, index) => index)
  return [
    ...(world.presses < bounds.presses ? each((at) => ({ kind: "press", at })) : []),
    ...items.map((index): Move => ({ kind: "deliver", index })),
    ...(world.link ? items.filter((index) => world.queue[index]!.kind !== "silent").map((index): Move => ({ kind: "lose", index })) : []),
    ...(world.link ? [{ kind: "down" } as const] : [{ kind: "up" } as const]),
    ...each((at) => ({ kind: "timer", at })),
    ...each((at) => ({ kind: "stop", at })),
    ...each((at) => ({ kind: "keep", at })),
    ...each((at) => ({ kind: "leave", at })),
    ...each((at) => ({ kind: "restart", at })),
    ...(world.writes < bounds.writes ? [...each((at): Move => ({ kind: "write", at, what: "settings" })), ...each((at): Move => ({ kind: "write", at, what: "board" }))] : []),
  ]
}

const settledOf = (start: World): World => {
  let world = followBoth(start)
  for (let round = 0; round < 64 && world.queue.length > 0; round += 1) world = delivered(world, 0)
  return world
}

const holders = (world: World): readonly Machine[] => MACHINES.filter((machine) => holdsHome(world.here[machine]))

const everyWrite = (world: World, machine: Machine): boolean => world.accepted.every((write) => world.content[machine]?.includes(write) === true)

export const brokenIn = (world: World): string | null => {
  if (holders(world).length === 0) return "no machine holds Home"
  if (MACHINES.filter((machine) => actsHome(world.here[machine])).length > 1) return "two copies of Home take turns"
  if (!holders(world).some((machine) => everyWrite(world, machine))) return "a write answered as done is in no Home"
  if (!world.link || world.queue.length > 0) return null
  const rest = settledOf(world)
  const resting = holders(rest)
  if (resting.length !== 1) return `at rest ${resting.length} machines hold Home`
  if (!actsHome(rest.here[resting[0]!])) return "at rest the one Home does not take turns"
  if (!everyWrite(rest, resting[0]!)) return "at rest a write answered as done is lost"
  const holder = rest.here[resting[0]!]
  if (holder.kind === "holds" && rest.here[other(resting[0]!)].seen < holder.generation) return "at rest the machines disagree on which Home stands"
  return null
}

const shown = (move: Move): string => [move.kind, "at" in move ? move.at : "", "index" in move ? String(move.index) : "", "what" in move ? move.what : ""].filter((one) => one !== "").join(" ")

type Walked = { readonly states: number; readonly orders: number; readonly broken: readonly { readonly why: string; readonly order: readonly string[] }[] }

export const walk = (bounds: Bounds): Walked => {
  const start = bounds.first.reduce(moved, START)
  const seen = new Map<string, number>([[JSON.stringify(start), 1]])
  let layer: { readonly world: World; readonly order: readonly Move[]; readonly paths: number }[] = [{ world: start, order: bounds.first, paths: 1 }]
  const broken = new Map<string, readonly string[]>()
  let orders = 1
  for (let depth = 0; depth < bounds.depth && layer.length > 0; depth += 1) {
    const next = new Map<string, { world: World; order: readonly Move[]; paths: number }>()
    for (const { world, order, paths } of layer) {
      for (const move of movesOf(world, bounds)) {
        const after = moved(world, move)
        const key = JSON.stringify(after)
        orders += paths
        const why = brokenIn(after)
        if (why !== null && !broken.has(why)) broken.set(why, [...order, move].map(shown))
        const known = next.get(key)
        if (known !== undefined) known.paths += paths
        if (known === undefined && !seen.has(key) && why === null) next.set(key, { world: after, order: [...order, move], paths })
        seen.set(key, 1)
      }
    }
    layer = [...next.values()]
  }
  return { states: seen.size, orders, broken: [...broken.entries()].map(([why, order]) => ({ why, order })) }
}

const replayed = (order: readonly Move[]): readonly (string | null)[] => {
  let world = START
  return order.map((move) => {
    world = moved(world, move)
    return brokenIn(world)
  })
}

const FINDING_ONE: readonly Move[] = [
  { kind: "press", at: "mac" },
  { kind: "deliver", index: 0 },
  { kind: "down" },
  { kind: "deliver", index: 0 },
  { kind: "keep", at: "mac" },
  { kind: "up" },
  { kind: "deliver", index: 0 },
  { kind: "deliver", index: 0 },
  { kind: "deliver", index: 0 },
  { kind: "timer", at: "mac" },
  { kind: "deliver", index: 0 },
]

const FINDING_TWO: readonly Move[] = [
  { kind: "press", at: "mac" },
  { kind: "deliver", index: 0 },
  { kind: "down" },
  { kind: "deliver", index: 0 },
  { kind: "keep", at: "mac" },
  { kind: "deliver", index: 0 },
  { kind: "write", at: "mac", what: "settings" },
  { kind: "up" },
  { kind: "press", at: "mac" },
  { kind: "deliver", index: 1 },
  { kind: "deliver", index: 1 },
]

test("the order of the second review's finding 1, keep Home where it runs while a send waits for the link, keeps one Home at every step", () => {
  expect(replayed(FINDING_ONE).filter((why) => why !== null)).toEqual([])
})

test("the order of the second review's finding 2, a new move while the far machine keeps a copy of a stopped one, keeps one Home and every write at every step", () => {
  expect(replayed(FINDING_TWO).filter((why) => why !== null)).toEqual([])
})

const searched = (name: string, bounds: Bounds): void => {
  test(`every order of events ${name} keeps one Home, one actor and every write answered as done`, () => {
    const started = performance.now()
    const walked = walk(bounds)
    console.log(`${name}: ${walked.orders} orders over ${walked.states} states to depth ${bounds.depth} in ${Math.round(performance.now() - started)} ms`)
    for (const one of walked.broken) console.log(`${one.why}: ${one.order.join(", ")}`)
    expect(walked.broken).toEqual([])
  })
}

searched("from the start", { depth: 6, writes: 1, presses: 2, first: [] })

searched("after the first five events of finding 1", { depth: 6, writes: 1, presses: 2, first: FINDING_ONE.slice(0, 5) })

searched("after the first seven events of finding 2", { depth: 5, writes: 2, presses: 2, first: FINDING_TWO.slice(0, 7) })
