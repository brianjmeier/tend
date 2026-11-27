import { render } from "@testing-library/react"
import type { ReactNode } from "react"

import { bindsSource, own, RoleId, TendyId, type Region, type Template } from "../../../packages/protocol/src/index"
import type { Board, BoardRegion, Choice, FaceState, FloatingTendy, Palette, SourceView, TendyRowView } from "../../../packages/view/src/index"
import { FAKE_START, manualClock } from "../../../packages/world/src/fake"
import { Arranging, FootRoom, Surfacing } from "../src/descriptions/room"
import { Naming } from "../src/descriptions/name-in-place"
import { TimersContext } from "../src/kit/timers"
import { OnTheMac } from "./reach"

export const drawnWith = (ui: ReactNode) => {
  const clock = manualClock(FAKE_START)
  const wrapper = ({ children }: { readonly children: ReactNode }) => (
    <OnTheMac>
      <TimersContext.Provider value={clock}>
        <Surfacing.Provider value={{ conversation: () => null }}>
          <Arranging.Provider value="grid">
            <FootRoom.Provider value={0}>
              <Naming.Provider value={{ renaming: null }}>{children}</Naming.Provider>
            </FootRoom.Provider>
          </Arranging.Provider>
        </Surfacing.Provider>
      </TimersContext.Provider>
    </OnTheMac>
  )
  return { clock, view: render(ui, { wrapper }) }
}

export const HOME = TendyId.spelled("juniper")
export const BILLING = TendyId.spelled("billing")
export const TIDAL_WREN = TendyId.spelled("tidal-wren")
export const QUIET_HERON = TendyId.spelled("quiet-heron")
export const CALM_MOTH = TendyId.spelled("calm-moth")
export const DUSK_OTTER = TendyId.spelled("dusk-otter")
export const PAIRING = TendyId.spelled("pairing")

type Role = { readonly id: RoleId; readonly name: string; readonly palette: Palette }

const LEADS: Role = { id: RoleId.spelled("leads"), name: "Leads", palette: "role-1" }
const WORKERS: Role = { id: RoleId.spelled("workers"), name: "Workers", palette: "role-2" }
const PLANNERS: Role = { id: RoleId.spelled("planners"), name: "Planners", palette: "role-3" }

const ROLES: readonly Choice<RoleId>[] = [LEADS, WORKERS, PLANNERS].map((role) => ({ value: role.id, label: role.name }))

const PARENTS: readonly Choice<TendyId>[] = [
  { value: HOME, label: "Home" },
  { value: BILLING, label: "Billing rewrite" },
  { value: PAIRING, label: "Phone pairing" },
]

type Seed = { readonly id: TendyId; readonly name: string; readonly role: Role; readonly parent: TendyId; readonly place: string; readonly line: string; readonly age: string; readonly state: FaceState }

const SEEDS: readonly Seed[] = [
  { id: BILLING, name: "Billing rewrite", role: LEADS, parent: HOME, place: "Home", line: "2 of 6 shipped", age: "20m", state: "idle" },
  { id: TIDAL_WREN, name: "Linden", role: WORKERS, parent: BILLING, place: "Billing rewrite", line: "Cap per endpoint, or per plan?", age: "41m", state: "needs" },
  { id: QUIET_HERON, name: "Rowan", role: WORKERS, parent: BILLING, place: "Billing rewrite", line: "Waiting on one Tendy it started.", age: "2h", state: "idle" },
  { id: CALM_MOTH, name: "Maple", role: PLANNERS, parent: QUIET_HERON, place: "Rowan", line: "Listing the rounding cases.", age: "14m", state: "working" },
  { id: DUSK_OTTER, name: "Willow", role: WORKERS, parent: BILLING, place: "Billing rewrite", line: "Done for today.", age: "5h", state: "idle" },
  { id: PAIRING, name: "Phone pairing", role: LEADS, parent: HOME, place: "Home", line: "1 of 4 shipped", age: "50m", state: "idle" },
]

export type Scene = { readonly gone: readonly TendyId[] }

export const SAMPLE_SCENE: Scene = { gone: [] }

const rowsUnder = (scene: Scene, parent: TendyId): readonly TendyRowView[] =>
  SEEDS.filter((seed) => seed.parent === parent && !scene.gone.includes(seed.id)).map((seed) => ({
    id: seed.id,
    name: seed.name,
    role: seed.role.name,
    palette: seed.role.palette,
    place: seed.place,
    line: seed.line,
    age: seed.age,
    state: seed.state,
    machine: null,
    heard: null,
    waiting: [],
    moves: { role: seed.role.id, roles: ROLES, parent: seed.parent, parents: PARENTS },
    started: rowsUnder(scene, seed.id),
    helpers: [],
  }))

export const rowsOf = (scene: Scene, parent: TendyId): readonly TendyRowView[] => rowsUnder(scene, parent)

const SAFETY_REVIEWER: Role = { id: RoleId.spelled("safety-reviewer"), name: "Safety reviewer", palette: "role-4" }

const HELPER_NAMES: Readonly<Record<string, string>> = { "still-sedge": "Alder", "pale-rush": "Tansy" }

const helperName = (id: TendyId): string => {
  const name = HELPER_NAMES[id]
  if (name === undefined) throw new Error(`The helper ${id} has no name.`)
  return name
}

export const helperRow = (id: TendyId, under: TendyRowView, state: FaceState): TendyRowView => ({
  id,
  name: helperName(id),
  role: SAFETY_REVIEWER.name,
  palette: SAFETY_REVIEWER.palette,
  place: under.name,
  line: "",
  age: "3m",
  state,
  machine: null,
  heard: null,
  waiting: [],
  moves: { role: SAFETY_REVIEWER.id, roles: [], parent: under.id, parents: [] },
  started: [],
  helpers: [],
})

export const withHelper = (rows: readonly TendyRowView[], under: TendyId, helper: TendyId, state: FaceState): readonly TendyRowView[] =>
  rows.map((row) => {
    const started = withHelper(row.started, under, helper, state)
    return row.id === under ? { ...row, started, helpers: [...row.helpers, helperRow(helper, row, state)] } : { ...row, started }
  })

export const SAMPLE_HOME: Template = {
  id: "home",
  regions: [
    { id: "tendy", title: null, area: { column: 1, row: 1, columns: 12, rows: 1 }, component: "tendy-header", source: own("garden.tendy") },
    { id: "asks", title: "Needs you", area: { column: 1, row: 2, columns: 4, rows: 1 }, component: "needs-you", source: own("garden.asks") },
    { id: "tendies", title: "Tendies", area: { column: 5, row: 2, columns: 8, rows: 1 }, component: "tendies", source: own("garden.tendies") },
    { id: "running", title: "Always running", area: { column: 1, row: 3, columns: 12, rows: 1 }, component: "always-running", source: own("garden.running") },
  ],
}

export const SAMPLE_GARDEN: Template = {
  id: "garden",
  regions: [
    { id: "tendy", title: null, area: { column: 1, row: 1, columns: 12, rows: 1 }, component: "tendy-header", source: own("garden.tendy") },
    { id: "asks", title: "Needs you", area: { column: 1, row: 2, columns: 4, rows: 1 }, component: "needs-you", source: own("garden.asks") },
    { id: "tendies", title: "Tendies", area: { column: 5, row: 2, columns: 8, rows: 1 }, component: "tendies", source: own("garden.tendies") },
    { id: "conversation", title: null, area: { column: 1, row: 3, columns: 12, rows: 1 }, component: "conversation", source: own("garden.conversation") },
  ],
}

const TROUBLES = [{ role: "Pantry", words: "disk 94%" }]

const viewOf = (scene: Scene, of: TendyId, region: Region, header: SourceView): SourceView | null => {
  const rows = rowsOf(scene, of)
  if (!bindsSource(region)) return null
  if (region.source.name === "garden.tendy") return header
  if (region.source.name === "garden.tendies") return { shape: "tendies", view: { tendies: rows } }
  if (region.source.name === "garden.asks") return { shape: "asks", view: { asks: [], troubles: of === HOME ? TROUBLES : [], names: [], deletions: [], waiting: [] } }
  if (region.source.name === "garden.running") return { shape: "running", view: { items: [{ name: "Leads", line: "2 Tendies", tone: "plain" }, { name: "Pantry", line: "disk 94%", tone: "warn" }] } }
  if (region.source.name === "garden.conversation") return { shape: "conversation", view: { tendy: of, started: rows } }
  if (region.source.name === "garden.canvas") return { shape: "canvas", view: { tendy: of, drawn: null } }
  return null
}

const ordered = (regions: readonly Region[]): readonly Region[] => [...regions].sort((left, right) => left.area.row - right.area.row || left.area.column - right.area.column)

const regionsOf = (scene: Scene, of: TendyId, template: Template, header: SourceView): readonly BoardRegion[] =>
  ordered(template.regions).map((region) => ({ region, view: viewOf(scene, of, region, header), trouble: null, proposals: [] }))

const holds = (regions: readonly BoardRegion[]): boolean => regions.some(({ view }) => view?.shape === "conversation")

const talkOn = (regions: readonly BoardRegion[], of: TendyId): FloatingTendy["talk"] => (holds(regions) ? null : { kind: "tendy", tendy: of })

export const homeBoard = (scene: Scene, template: Template): Board => {
  const regions = regionsOf(scene, HOME, template, { shape: "tendy", view: { tendy: HOME, name: "Home", palette: "home", role: null, facts: ["6 Tendies"], heard: null, said: "" } })
  return {
    of: HOME,
    id: template.id,
    regions,
    layout: { kind: "locked" },
    holdsConversation: holds(regions),
    tendy: { name: "Juniper", palette: "home", role: null, facts: ["6 Tendies"], heard: null, bubble: "1 ask waits on you.", talk: talkOn(regions, HOME), canSpawn: true, automations: "on" },
    repository: null,
  }
}

export const gardenBoard = (scene: Scene, of: TendyId, template: Template): Board => {
  const seed = SEEDS.find((each) => each.id === of)!
  const facts = ["idle", `in ${seed.place}`, ...(of === BILLING ? ["4 Tendies"] : [])]
  const regions = regionsOf(scene, of, template, { shape: "tendy", view: { tendy: of, name: seed.name, palette: seed.role.palette, role: seed.role.name, facts, heard: null, said: seed.line } })
  return {
    of,
    id: template.id,
    regions,
    layout: { kind: "locked" },
    holdsConversation: holds(regions),
    tendy: { name: seed.name, palette: seed.role.palette, role: seed.role.name, facts, heard: null, bubble: null, talk: talkOn(regions, of), canSpawn: true, automations: "on" },
    repository: null,
  }
}

export const nameIn = (scene: Scene) => (tendy: TendyId): string | null => SEEDS.find((seed) => seed.id === tendy && !scene.gone.includes(seed.id))?.name ?? null
