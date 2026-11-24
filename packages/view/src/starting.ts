import { isRecord, nameOfComponent, type BoardKit, type CarryRole, type ComponentId, type Json, type KeptBoard, type RoleBoard, type RoleId, type RolesStarted, type TendyId } from "../../protocol/src/index"

export type StartsReading = { readonly kind: "reading" } | { readonly kind: "read"; readonly started: RolesStarted } | { readonly kind: "refused"; readonly why: string }

export type StartPair = { readonly role: RoleId; readonly component: ComponentId }

export type StartNote = { readonly tone: "fault" | "quiet"; readonly words: string }

export type StartLine = { readonly component: ComponentId; readonly label: string; readonly words: string; readonly note: StartNote | null; readonly removes: StartPair | null }

export type StartPick = { readonly component: ComponentId; readonly label: string; readonly chosen: boolean }

export type StartRow = { readonly role: RoleId; readonly name: string; readonly gone: string | null; readonly said: string | null; readonly lines: readonly StartLine[]; readonly word: string; readonly picks: readonly (readonly StartPick[])[] }

export type StartRoleOffer = { readonly role: RoleId; readonly label: string }

export type StartsView = { readonly kind: "reading"; readonly words: string } | { readonly kind: "refused"; readonly words: string } | { readonly kind: "read"; readonly none: string | null; readonly rows: readonly StartRow[]; readonly roles: readonly StartRoleOffer[] }

const READING = "Reading the board each role starts from here."

const NONE_CHOSEN = "Every role starts from its own board here."

const CHOOSE_A_BOARD = "Choose a board"

type Seen = { readonly roles: readonly CarryRole[]; readonly kits: readonly BoardKit[]; readonly here: TendyId; readonly nameOf: (at: TendyId) => string }

const roleName = (seen: Seen, role: RoleId): string => seen.roles.find((one) => one.id === role)?.name ?? role

const kitLabel = (seen: Seen, kit: BoardKit): string => {
  const twinned = seen.kits.some((other) => other.id !== kit.id && other.name === kit.name)
  const named = twinned ? `${kit.name} (${kit.id})` : kit.name
  return kit.from === "yours" ? `${named}, from your folder` : named
}

const kitOf = (seen: Seen, component: ComponentId): BoardKit | null => seen.kits.find((kit) => kit.components.includes(component)) ?? null

const componentLabel = (seen: Seen, component: ComponentId): string => {
  const kit = kitOf(seen, component)
  return kit === null ? component : `${kitLabel(seen, kit)} · ${nameOfComponent(component)}`
}

const sentence = (words: string): string => `${words.charAt(0).toUpperCase()}${words.slice(1)}.`

const noteOf = (seen: Seen, started: RoleBoard, pair: KeptBoard, used: KeptBoard | null): StartNote | null => {
  const passed = started.skipped.find((one) => one.component === pair.component && one.at === pair.at)
  if (passed !== undefined) return { tone: "fault", words: `Passed over: ${passed.why}.` }
  if (kitOf(seen, pair.component) === null) return { tone: "fault", words: sentence(`no loaded toolkit declares ${pair.component} now`) }
  return pair === used ? null : { tone: "quiet", words: "Not used: the pair above it comes first." }
}

const usedIn = (started: RoleBoard): KeptBoard | null => {
  const from = started.from
  if (from.kind === "role") return null
  return started.kept.find((pair) => pair.component === started.component && pair.at === from.at) ?? null
}

const lineOf = (seen: Seen, started: RoleBoard, pair: KeptBoard, used: KeptBoard | null): StartLine => {
  const here = pair.at === seen.here
  return {
    component: pair.component,
    label: componentLabel(seen, pair.component),
    words: here ? "Chosen here" : `Chosen in ${seen.nameOf(pair.at)}: change it there`,
    note: noteOf(seen, started, pair, used),
    removes: here ? { role: started.role, component: pair.component } : null,
  }
}

const saidOf = (seen: Seen, started: RoleBoard): string | null => {
  if (started.from.kind !== "role" || started.component === null || started.kept.length === 0) return null
  return `Starts from its own board, ${componentLabel(seen, started.component)}.`
}

const picksOf = (seen: Seen, chosen: ComponentId | null): readonly (readonly StartPick[])[] =>
  [...seen.kits]
    .sort((one, other) => one.name.localeCompare(other.name) || one.id.localeCompare(other.id))
    .map((kit) => kit.components.map((component) => ({ component, label: componentLabel(seen, component), chosen: component === chosen })))

const NOTHING_KEPT = (role: RoleId): RoleBoard => ({ role, component: null, from: { kind: "role" }, skipped: [], kept: [] })

const rowOf = (seen: Seen, started: RoleBoard): StartRow => {
  const loaded = seen.roles.some((one) => one.id === started.role)
  const own = started.kept.find((pair) => pair.at === seen.here) ?? null
  const used = usedIn(started)
  return {
    role: started.role,
    name: roleName(seen, started.role),
    gone: loaded ? null : `No role called ${started.role} is loaded now.`,
    said: loaded ? saidOf(seen, started) : null,
    lines: started.kept.map((pair) => lineOf(seen, started, pair, used)),
    word: own === null ? CHOOSE_A_BOARD : componentLabel(seen, own.component),
    picks: loaded ? picksOf(seen, own?.component ?? null) : [],
  }
}

export const startsOf = (reading: StartsReading, here: TendyId, nameOf: (at: TendyId) => string, adding: RoleId | null): StartsView => {
  if (reading.kind === "reading") return { kind: "reading", words: READING }
  if (reading.kind === "refused") return { kind: "refused", words: reading.why }
  const { roles, kits, started } = reading.started
  const seen: Seen = { roles, kits, here, nameOf }
  const added = adding === null || started.some((one) => one.role === adding) ? [] : [NOTHING_KEPT(adding)]
  const rows = [...started, ...added].map((one) => rowOf(seen, one))
  const others = roles.filter((one) => !rows.some((row) => row.role === one.id)).map((one) => ({ role: one.id, label: one.name }))
  return { kind: "read", none: rows.length === 0 ? NONE_CHOSEN : null, rows, roles: kits.length === 0 ? [] : others }
}

const sameRole = (item: Json, role: RoleId): boolean => isRecord(item) && item.role === role

export const startPicked = (kept: readonly Json[], pair: StartPair): readonly Json[] => {
  const at = kept.findIndex((item) => sameRole(item, pair.role))
  const written = { role: pair.role, component: pair.component }
  if (at === -1) return [...kept, written]
  return kept.flatMap((item, index) => {
    if (index === at) return [written]
    return sameRole(item, pair.role) ? [] : [item]
  })
}

export const startRemoved = (kept: readonly Json[], pair: StartPair): readonly Json[] => kept.filter((item) => !(sameRole(item, pair.role) && isRecord(item) && item.component === pair.component))
