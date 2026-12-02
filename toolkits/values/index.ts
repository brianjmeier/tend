import { actsFor, closest, decodeWith, defineToolkit, doneAll, getTendy, list, refused, sleep, struct, text, thrownWords, words, type Answer, type Json, type Roster, type RosterEntry, type Tend, type TendyId, type View } from "tend"

export const NAME_AT_MOST = 40
export const LABEL_AT_MOST = 60
export const OPTIONS_AT_LEAST = 2
export const OPTIONS_AT_MOST = 12
export const OPTION_AT_MOST = 40
export const WORDS_AT_MOST = 280
export const VALUES_AT_MOST = 32
export const FAR_READ_MS = 25_000

const CONTROLS = ["toggle", "choice", "words"] as const

type Control = (typeof CONTROLS)[number]

const SETTERS = ["person", "person and maker"] as const

type SetBy = (typeof SETTERS)[number]

const TOGGLE: readonly string[] = ["on", "off"]

const NAME = /^[a-z][a-z0-9-]*$/

const SET = "values.set"

type Kept = { readonly name: string; readonly label: string; readonly control: Control; readonly options: readonly string[]; readonly setting: string; readonly setBy: SetBy; readonly maker: string; readonly region: string }

type Made = Omit<Kept, "maker">

const keptShape = struct<Kept>({ name: text, label: text, control: words(CONTROLS), options: list(text), setting: text, setBy: words(SETTERS), maker: text, region: text })

export const MADE_BY_A_TENDY = "a value is made by a Tendy, in its own garden: the person sets one from the board, and a supervisor and a toolkit's own hand make none"

const NOTHING_MADE = "nothing was made"

const NOTHING_SET = "nothing was set"

const lengthOf = (said: string): number => [...said].length

const oneLine = (said: string): boolean => !/[\r\n]/.test(said)

const quoted = (said: string): string => JSON.stringify(said)

const either = (options: readonly string[]): string => `${options.slice(0, -1).map(quoted).join(", ")} or ${quoted(options.at(-1) ?? "")}`

const nameRefusal = (name: string): string | null =>
  NAME.test(name) && lengthOf(name) <= NAME_AT_MOST ? null : `a value's name is 1 to ${NAME_AT_MOST} lowercase letters, digits and dashes, starting with a letter, as merge-hold, and ${quoted(name)} is not one`

const LABEL_WORDS = `a value's label is what the person reads on the board, 1 to ${LABEL_AT_MOST} characters on one line`

const labelRefusal = (label: string): string | null => {
  if (label.trim() === "") return `${LABEL_WORDS}, and this one is empty`
  if (!oneLine(label)) return `${LABEL_WORDS}, and this one runs over more than one line`
  if (lengthOf(label) > LABEL_AT_MOST) return `${LABEL_WORDS}, and this one has ${lengthOf(label)}`
  return null
}

const optionsRefusal = (control: Control, options: readonly string[]): string | null => {
  if (control === "toggle") return options.length === 0 ? null : "a toggle states no options, since it is on or off: give options as []"
  if (control === "words") return options.length === 0 ? null : "words state no options, since they are typed: give options as []"
  if (options.length < OPTIONS_AT_LEAST || options.length > OPTIONS_AT_MOST) return `a choice states ${OPTIONS_AT_LEAST} to ${OPTIONS_AT_MOST} options, and this one states ${options.length}`
  const misshapen = options.find((option) => option.trim() === "" || !oneLine(option) || lengthOf(option) > OPTION_AT_MOST)
  if (misshapen !== undefined) return `each option of a choice is 1 to ${OPTION_AT_MOST} characters on one line, and ${quoted(misshapen)} is not`
  const twice = options.find((option, at) => options.indexOf(option) !== at)
  return twice === undefined ? null : `a choice states each option once, and ${quoted(twice)} is stated twice`
}

const settingRefusal = (value: Pick<Kept, "label" | "control" | "options">, to: string): string | null => {
  if (value.control === "toggle") return TOGGLE.includes(to) ? null : `${value.label} is a toggle, set to on or off, and not to ${quoted(to)}`
  if (value.control === "choice") return value.options.includes(to) ? null : `${value.label} is set to one of its options, ${either(value.options)}, and not to ${quoted(to)}`
  return lengthOf(to) <= WORDS_AT_MOST ? null : `${value.label} takes at most ${WORDS_AT_MOST} characters of words, and these have ${lengthOf(to)}`
}

const madeRefusal = (made: Made): string | null => nameRefusal(made.name) ?? labelRefusal(made.label) ?? optionsRefusal(made.control, made.options) ?? settingRefusal(made, made.setting)

type Held = { readonly values: readonly Kept[] }

const heldShape = struct<Held>({ values: list(keptShape) })

const readHeld = (garden: string, held: Json): readonly Kept[] => {
  const read = decodeWith(heldShape, held)
  if (read.kind === "refused") throw new Error(`the values kept for ${garden} do not read: ${read.why}`)
  return read.value.values
}

const heldIn = async (tend: Tend, garden: string): Promise<readonly Kept[]> => {
  const held = await tend.store.get(garden)
  return held === null ? [] : readHeld(garden, held)
}

const valueIn = async (tend: Tend, garden: string, name: string): Promise<Kept | null> => (await heldIn(tend, garden)).find((one) => one.name === name) ?? null

type Changed<T> = { readonly values: readonly Kept[]; readonly outcome: T }

const change = async <T>(tend: Tend, garden: string, step: (values: readonly Kept[]) => Changed<T>): Promise<T | null> => {
  const outcomes: T[] = []
  const written = await tend.store.update(garden, (now) => {
    const changed = step(now === null ? [] : readHeld(garden, now))
    outcomes.push(changed.outcome)
    return changed.values.length === 0 ? null : { values: changed.values }
  })
  return written.kind === "written" ? (outcomes.at(-1) ?? null) : null
}

const ENDED = "this call ended before its value was kept"

type Unread = { readonly garden: TendyId; readonly name: string; readonly machine: string; readonly why: string }

type Reach = { readonly kind: "reached"; readonly host: string; readonly gardens: readonly RosterEntry[] } | { readonly kind: "lost"; readonly why: string }

type Walked = { readonly kind: "walked"; readonly gardens: readonly RosterEntry[] } | { readonly kind: "lost"; readonly why: string }

const walkedUp = (roster: Roster, from: TendyId, below: RosterEntry | null, seen: readonly TendyId[]): Walked => {
  const entry = getTendy(roster, from)
  if (entry === null) return { kind: "lost", why: below === null ? `${from}, the garden this read is for, is not on the roster` : `the garden above ${below.name}, ${from}, is not on the roster` }
  if (entry.parent === null || seen.includes(entry.parent)) return { kind: "walked", gardens: [entry] }
  const above = walkedUp(roster, entry.parent, entry, [...seen, from])
  return above.kind === "walked" ? { kind: "walked", gardens: [entry, ...above.gardens] } : above
}

const reachOf = (tend: Tend): Reach => {
  const walked = walkedUp(tend.roster(), actsFor(tend.caller), null, [])
  return walked.kind === "lost" ? walked : { kind: "reached", host: tend.machine, gardens: walked.gardens }
}

const word = (words: string): View => ({ kind: "word", words, tone: "calm" })

const pressTo = (value: Kept, label: string, to: string, glyph: "on" | "off"): View => ({ kind: "press", label, tool: SET, input: { name: value.name, to }, open: [], glyph })

const controlOf = (value: Kept): readonly View[] => {
  if (value.control === "toggle") return value.setting === "on" ? [word("On"), pressTo(value, "Turn off", "off", "off")] : [word("Off"), pressTo(value, "Turn on", "on", "on")]
  if (value.control === "choice") return [word(value.setting), ...value.options.filter((option) => option !== value.setting).map((option) => pressTo(value, `Set to ${option}`, option, "on"))]
  return [word(value.setting === "" ? "Nothing written" : value.setting), { kind: "press", label: "Write it", tool: SET, input: { name: value.name }, open: ["to"], glyph: "play" }]
}

const alsoSets = (tend: Tend, value: Kept): readonly View[] => (value.setBy === "person and maker" ? [word(`${makerName(tend, value)} may set this too`)] : [])

const cardOf = (tend: Tend, value: Kept): View => ({ kind: "card", items: [{ kind: "heading", text: value.label, level: 3 }, ...alsoSets(tend, value), { kind: "row", items: controlOf(value) }] })

const regionView = (tend: Tend, values: readonly Kept[], region: string): View => ({
  kind: "stack",
  items: values
    .filter((one) => one.region === region)
    .sort((one, other) => one.name.localeCompare(other.name))
    .map((value) => cardOf(tend, value)),
})

const drawRegion = async (tend: Tend, garden: string, region: string): Promise<Answer> => tend.draw(region, regionView(tend, await heldIn(tend, garden), region), "own")

const whoSets = (setBy: SetBy): string => (setBy === "person" ? "set by the person alone" : "set by the person and the Tendy that made it")

const CONTROL_WORDS: Readonly<Record<Control, string>> = { toggle: "a toggle", choice: "a choice", words: "words" }

type Making = { readonly kind: "made" } | { readonly kind: "remade"; readonly was: Kept } | { readonly kind: "other"; readonly was: Kept } | { readonly kind: "full" }

const sameShape = (was: Kept, made: Made): boolean => was.control === made.control && was.setBy === made.setBy && JSON.stringify(was.options) === JSON.stringify(made.options)

const making =
  (made: Made, maker: TendyId) =>
  (values: readonly Kept[]): Changed<Making> => {
    const was = values.find((one) => one.name === made.name)
    if (was !== undefined && !sameShape(was, made)) return { values, outcome: { kind: "other", was } }
    if (was !== undefined) return { values: values.map((one) => (one.name === made.name ? { ...one, label: made.label, region: made.region } : one)), outcome: { kind: "remade", was } }
    if (values.length >= VALUES_AT_MOST) return { values, outcome: { kind: "full" } }
    return { values: [...values, { ...made, maker }], outcome: { kind: "made" } }
  }

const wouldBe = (held: readonly Kept[], made: Made, maker: TendyId): readonly Kept[] => {
  const was = held.find((one) => one.name === made.name)
  const next: Kept = was === undefined ? { ...made, maker } : { ...was, label: made.label, region: made.region }
  return [...held.filter((one) => one.name !== made.name), next]
}

const notRedrawn = async (tend: Tend, garden: TendyId, regions: readonly string[]): Promise<string | null> => {
  const drawn = await Promise.all([...new Set(regions)].map((region) => drawRegion(tend, garden, region)))
  const failed = drawn.find((one) => one.kind === "refused")
  return failed?.kind === "refused" ? failed.refusal.why : null
}

const make = async (tend: Tend, made: Made): Promise<Answer> => {
  const caller = tend.caller
  if (caller.kind !== "tendy") return refused("denied", MADE_BY_A_TENDY)
  const wrong = madeRefusal(made)
  if (wrong !== null) return refused("invalid", `${wrong}: ${NOTHING_MADE}`)
  const garden = caller.who.tendy
  const tried = await tend.draw(made.region, regionView(tend, wouldBe(await heldIn(tend, garden), made, garden), made.region), "own")
  if (tried.kind === "refused") return tried
  const outcome = await change(tend, garden, making(made, garden))
  const stale = await notRedrawn(tend, garden, outcome !== null && outcome.kind === "remade" ? [made.region, outcome.was.region] : [made.region])
  const notMade = (why: string): string => (stale === null ? why : `${why}; the board may still show a card for ${made.name}: ${stale}`)
  const board = stale === null ? "drawn" : `the board may not show ${made.name} as it is kept now: ${stale}`
  if (outcome === null) return refused("gone", notMade(`${ENDED}: ${NOTHING_MADE}`))
  if (outcome.kind === "other") return refused("invalid", notMade(`your garden already holds ${made.name}, ${CONTROL_WORDS[outcome.was.control]} ${whoSets(outcome.was.setBy)}: make it again with the same control and the same who sets it to change its label, or name another value`))
  if (outcome.kind === "full") return refused("invalid", notMade(`your garden holds ${VALUES_AT_MOST} values, as many as a garden holds: ${NOTHING_MADE}`))
  if (outcome.kind === "remade") return doneAll({ remade: made.name, setting: outcome.was.setting, board })
  return doneAll({ made: made.name, setting: made.setting, board })
}

const makerName = (tend: Tend, value: Kept): string => getTendy(tend.roster(), value.maker as TendyId)?.name ?? value.maker

const setterRefusal = (tend: Tend, value: Kept): string | null => {
  const caller = tend.caller
  if (caller.kind === "person") return null
  if (value.setBy === "person") return `${value.name} is set by the person alone, from the board: its maker said so`
  if (caller.kind === "tendy" && caller.who.tendy === value.maker) return null
  return `${value.name} is set by the person and by ${makerName(tend, value)}, the Tendy that made it, and by nobody else`
}

const setting =
  (name: string, to: string) =>
  (values: readonly Kept[]): Changed<Kept | null> => {
    const found = values.find((one) => one.name === name)
    if (found === undefined) return { values, outcome: null }
    const value: Kept = { ...found, setting: to }
    return { values: values.map((one) => (one.name === name ? value : one)), outcome: value }
  }

const redrawn = async (tend: Tend, value: Kept): Promise<string> => {
  const drawn = await drawRegion(tend, value.maker, value.region)
  return drawn.kind === "refused" ? `what is drawn for ${value.name} shows the setting before: ${drawn.refusal.why}` : "drawn again"
}

const set = async (tend: Tend, name: string, to: string): Promise<Answer> => {
  const garden = actsFor(tend.caller)
  const held = await heldIn(tend, garden)
  const found = held.find((one) => one.name === name)
  const missing = refused({ kind: "unknown", closest: closest(name, held.map((one) => one.name)) }, `no value is called ${name} in this garden, so ${NOTHING_SET}`)
  if (found === undefined) return missing
  const who = setterRefusal(tend, found)
  if (who !== null) return refused("denied", `${who}, so ${NOTHING_SET}`)
  const wrong = settingRefusal(found, to)
  if (wrong !== null) return refused("invalid", `${wrong}: ${NOTHING_SET}`)
  const value = await change(tend, garden, setting(name, to))
  if (value === null) return missing
  return doneAll({ set: name, setting: to, board: await redrawn(tend, value) })
}

const READ_HERE = "values.readHere"

const READ_HERE_BY_TEND = `${READ_HERE} is run by values.read, in Tend's hand, on the machine that hosts the gardens above: call values.read`

type HeldThere = { readonly garden: string; readonly values: readonly Kept[]; readonly names: readonly string[] }

type Unhosted = { readonly garden: string; readonly why: string }

type ReadThere = { readonly gardens: readonly HeldThere[]; readonly unhosted: readonly Unhosted[] }

const readThereShape = struct<ReadThere>({ gardens: list(struct<HeldThere>({ garden: text, values: list(keptShape), names: list(text) })), unhosted: list(struct<Unhosted>({ garden: text, why: text })) })

const keptJson = (value: Kept): Json => ({ ...value, options: [...value.options] })

const heldThere = async (tend: Tend, garden: TendyId, name: string): Promise<HeldThere> => {
  const held = await heldIn(tend, garden)
  return { garden, values: held.filter((one) => one.name === name), names: held.map((one) => one.name) }
}

const unhostedWords = (tend: Tend, garden: TendyId, machine: string): string => {
  const entry = getTendy(tend.roster(), garden)
  return entry === null ? `${machine} knows no garden ${garden}` : `${machine} does not host ${entry.name}: it runs on ${entry.machine}`
}

const readHere = async (tend: Tend, name: string, gardens: readonly TendyId[]): Promise<Answer> => {
  if (tend.caller.kind !== "toolkit") return refused("denied", READ_HERE_BY_TEND)
  const hosts = (garden: string): boolean => getTendy(tend.roster(), garden as TendyId)?.machine === tend.machine
  const read = await Promise.all(gardens.filter(hosts).map((garden) => heldThere(tend, garden, name)))
  const held = read.filter((one) => hosts(one.garden))
  return doneAll({
    gardens: held.map((one): Json => ({ garden: one.garden, values: one.values.map(keptJson), names: [...one.names] })),
    unhosted: gardens.filter((garden) => !held.some((one) => one.garden === garden)).map((garden): Json => ({ garden, why: unhostedWords(tend, garden, tend.machine) })),
  })
}

type Asked = { readonly kind: "read"; readonly there: ReadThere } | { readonly kind: "unread"; readonly why: string }

const unknownNaming = (answer: Answer): readonly string[] => (answer.kind === "refused" && answer.refusal.kind.kind === "unknown" ? answer.refusal.kind.closest : [])

const isValuesTool = (name: string): boolean => name.startsWith("values.")

const askedOf = (machine: string, answer: Answer): Asked => {
  const naming = unknownNaming(answer)
  if (naming.length > 0 && naming.every(isValuesTool)) return { kind: "unread", why: `${machine} runs an older Tend, which reads no values for another machine: update Tend there` }
  if (answer.kind === "refused" && naming.length > 0 && !naming.some(isValuesTool)) return { kind: "unread", why: `there is no link from here to ${machine}, so it is not read: ${answer.refusal.why}` }
  if (answer.kind === "refused") return { kind: "unread", why: `${machine} did not answer: ${answer.refusal.why}` }
  if (answer.kind !== "done") return { kind: "unread", why: `${machine} answered ${answer.kind}, and not the values it holds` }
  const read = decodeWith(readThereShape, answer.done)
  return read.kind === "decoded" ? { kind: "read", there: read.value } : { kind: "unread", why: `${machine} answered in a shape this Tend does not read, ${read.why}: update Tend there or here` }
}

const askedOn = async (tend: Tend, name: string, machine: string, gardens: readonly TendyId[]): Promise<Asked> => {
  const over = new AbortController()
  const late = sleep(tend.world.clock, FAR_READ_MS, AbortSignal.any([tend.signal, over.signal])).then(
    (): Asked => ({ kind: "unread", why: `${machine} did not answer within ${FAR_READ_MS / 1000} s, so it is not read` }),
    () => new Promise<Asked>(() => {}),
  )
  const asked = tend.onMachine(machine, READ_HERE, { name, gardens: [...gardens] }).then(
    (answer) => askedOf(machine, answer),
    (error: unknown): Asked => ({ kind: "unread", why: `${machine} did not answer: ${thrownWords(error)}` }),
  )
  try {
    return await Promise.race([asked, late])
  } finally {
    over.abort()
  }
}

type Reading = { readonly kind: "read"; readonly held: HeldThere } | { readonly kind: "unread"; readonly unread: Unread }

const unreadOf = (entry: RosterEntry, why: string): Reading => ({ kind: "unread", unread: { garden: entry.id, name: entry.name, machine: entry.machine, why } })

const readingThere = (entry: RosterEntry, name: string, asked: Asked): Reading => {
  if (asked.kind === "unread") return unreadOf(entry, asked.why)
  const held = asked.there.gardens.find((one) => one.garden === entry.id)
  if (held !== undefined) return { kind: "read", held: { ...held, values: held.values.filter((one) => one.name === name) } }
  const unhosted = asked.there.unhosted.find((one) => one.garden === entry.id)
  return unreadOf(entry, unhosted?.why ?? `${entry.machine} said nothing of ${entry.name}`)
}

const readingsOf = async (tend: Tend, name: string, reach: Extract<Reach, { readonly kind: "reached" }>): Promise<readonly Reading[]> => {
  const away = [...new Set(reach.gardens.map((entry) => entry.machine).filter((machine) => machine !== reach.host))]
  const asked = new Map(await Promise.all(away.map(async (machine) => [machine, await askedOn(tend, name, machine, reach.gardens.filter((entry) => entry.machine === machine).map((entry) => entry.id))] as const)))
  return Promise.all(reach.gardens.map(async (entry): Promise<Reading> => (entry.machine === reach.host ? { kind: "read", held: await heldThere(tend, entry.id, name) } : readingThere(entry, name, asked.get(entry.machine)!))))
}

const lostRefusal = (lost: Extract<Reach, { readonly kind: "lost" }>, name: string): Answer => refused("gone", `${lost.why}, so the values of ${name} in reach cannot be read`)

const chainOf = (gardens: readonly RosterEntry[]): string => JSON.stringify(gardens.map((entry) => [entry.id, entry.machine]))

const read = async (tend: Tend, name: string): Promise<Answer> => {
  const reach = reachOf(tend)
  if (reach.kind === "lost") return lostRefusal(reach, name)
  const readings = await readingsOf(tend, name, reach)
  const after = reachOf(tend)
  if (after.kind === "lost") return lostRefusal(after, name)
  if (chainOf(after.gardens) !== chainOf(reach.gardens)) return refused("gone", `the gardens above ${reach.gardens[0]!.name} changed while they were read, so the values of ${name} in reach cannot be read: read again`)
  const held = readings.flatMap((one) => (one.kind === "read" ? [one.held] : []))
  const found = held.flatMap(({ garden, values }) => values.map((value): Json => ({ garden, maker: value.maker, label: value.label, control: value.control, options: [...value.options], setting: value.setting, setBy: value.setBy })))
  const others = held.flatMap(({ names }) => names).filter((one) => one !== name)
  return doneAll({
    values: found,
    unread: readings.flatMap((one): Json[] => (one.kind === "unread" ? [{ ...one.unread }] : [])),
    closest: found.length === 0 ? closest(name, others) : [],
  })
}

export default defineToolkit({
  id: "values",
  name: "Values",
  settings: [],
  secrets: [],
  tools: {
    make: {
      says: `Makes a named value in your own garden that the person sets on your board: its name (lowercase letters, digits and dashes, at most ${NAME_AT_MOST}), the label the person reads (at most ${LABEL_AT_MOST} characters), its control (a toggle, set to on or off; a choice of ${OPTIONS_AT_LEAST} to ${OPTIONS_AT_MOST} options you state, each at most ${OPTION_AT_MOST} characters; or words, at most ${WORDS_AT_MOST} characters, with options []), its first setting, who sets it (the person alone, or the person and you) and the region of your board it is drawn in. That region is given to your garden's values: what you draw there yourself replaces them until your next make or set. Your garden reads it with values.read, and so do the gardens below it. Making the same name again with the same control and the same who sets it changes its label and leaves its setting.`,
      input: { name: "string", label: "string", control: { type: "string", enum: [...CONTROLS] }, options: { type: "array", items: "string" }, setting: "string", setBy: { type: "string", enum: [...SETTERS] }, region: "string" },
      onlyReads: false,
      call: async (tend, input) => make(tend, { name: input.name, label: input.label, control: input.control as Control, options: input.options, setting: input.setting, setBy: input.setBy as SetBy, region: input.region }),
    },
    set: {
      says: "Sets the value of a name your own garden holds, never one of a garden above it, to what its control takes: on or off for a toggle, one of its options for a choice, or words. The person sets any value from the board; a Tendy sets only one it made, and only when it made it to be set by the person and itself.",
      input: { name: "string", to: "string" },
      onlyReads: false,
      call: async (tend, input) => set(tend, input.name, input.to),
    },
    read: {
      says: "Reads every value of a name in your own garden and each garden above it, nearest first: each with the garden that holds it, its maker, label, control, options, setting and who sets it; a garden above hosted on another machine is read there, at the time of the read. Each garden above that could not be read just now, because its machine did not answer, runs an older Tend or no longer hosts it, is listed as unread, with why. No value of the name in reach is an answer too: values is empty, and closest names the values in reach nearest to it. There may be more than one: code that holds something while a value is on holds while any is on, while anything is unread, and whenever the read is refused, as it is when your garden or a garden above it is not on the roster; a refusal is never a setting.",
      input: { name: "string" },
      onlyReads: true,
      call: async (tend, input) => read(tend, input.name),
    },
    readHere: {
      says: "Answers, on the machine it runs on, the values of a name in the gardens named that this machine hosts, and why each other garden named is not answered. values.read runs it in Tend's hand on the machine that hosts a garden above; a Tendy calls values.read instead, and is refused this.",
      input: { name: "string", gardens: { type: "array", items: "string" } },
      onlyReads: true,
      call: async (tend, input) => readHere(tend, input.name, input.gardens as readonly TendyId[]),
    },
  },
  listens: [],
  publishes: {},
  base: true,
  supervises: null,
  parts: {},
  skills: [],
  components: {},
  ended: async (tend, { tendy }) => {
    await tend.store.remove(tendy)
  },
})
