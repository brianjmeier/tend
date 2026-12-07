import { describe, expect, test } from "bun:test"

import { done, refusesNothing, type ListenerDeclaration, type RoleDeclaration, type SupervisorDeclaration, type ToolkitDeclaration } from "tend"
import { defineRole } from "./role"
import { type ToolInputs } from "./tool"
import { defineToolkit, fill, TEMPLATE_WORDS } from "./toolkit"

const thrownBy = (declare: () => unknown): string | null => {
  try {
    declare()
    return null
  } catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
}

const toolkit = (change: Partial<ToolkitDeclaration<ToolInputs>>): ToolkitDeclaration<ToolInputs> => ({
  id: "hours",
  name: "Working hours",
  settings: [{ id: "hours.week", label: "Working hours", critical: null, default: { zone: "UTC", days: [1, 2, 3, 4, 5], start: 9, end: 18 }, control: { kind: "json" }, refuses: refusesNothing }],
  secrets: [],
  tools: { now: { says: "The time on the person's clock.", input: {}, onlyReads: true, call: async () => done("working", true) } },
  listens: [],
  publishes: {},
  base: false,
  supervises: null,
  parts: {},
  skills: [],
  components: {},
  ended: async () => {},
  ...change,
})

const greet: ListenerDeclaration<unknown> = { id: "greet", every: 60_000, when: async () => true, then: async () => ({ kind: "settled" }) }

const role = (change: Partial<RoleDeclaration>): RoleDeclaration => ({
  id: "builder",
  tools: ["hours.now"],
  listens: [greet],
  skills: [],
  settings: [],
  secrets: [],
  board: "board.garden",
  helpers: ["builder"],
  carries: [],
  worksIn: { kind: "folder" },
  programTools: "all",
  palette: "role-1",
  offeredFirst: false,
  ...change,
})

const judge: SupervisorDeclaration<unknown> = { id: "judge", when: async () => true, then: async () => ({ kind: "allow", reason: "fine", words: null }) }

describe("defineToolkit checks the declaration when the file loads", () => {
  test("a good declaration loads", () => {
    expect(defineToolkit(toolkit({})).id).toBe("hours" as never)
  })

  test("a toolkit says its name in the words a person reads; one with none, or with an empty or a two-line one, is told what to write", () => {
    expect(defineToolkit(toolkit({ name: " Working hours " })).name).toBe("Working hours")
    const { name: _name, ...unnamed } = toolkit({})
    // @ts-expect-error
    expect(() => defineToolkit(unnamed)).toThrow('toolkit "hours": name must be the toolkit\'s name in the words a person reads, as name: "Pull requests" for a toolkit with the id pr')
    expect(() => defineToolkit(toolkit({ name: "  " }))).toThrow('toolkit "hours": name must be the toolkit\'s name in the words a person reads, as name: "Pull requests" for a toolkit with the id pr')
    expect(() => defineToolkit(toolkit({ name: "Working\nhours" }))).toThrow('toolkit "hours": name must be one line')
  })

  test("a tool says what it supervises: nothing, or what it covers, its supervisors and the helpers they start", () => {
    expect(defineToolkit(toolkit({})).supervises).toBeNull()
    const owner = defineToolkit(toolkit({ supervises: { covers: "owner", supervisors: [judge], helpers: ["safety-reviewer"] } })).supervises
    const wide = defineToolkit(toolkit({ supervises: { covers: "garden", supervisors: [judge], helpers: [] } })).supervises
    expect([owner?.covers, owner?.supervisors.map((one) => one.id), owner?.helpers, wide?.covers, wide?.helpers]).toEqual(["owner", ["judge"], ["safety-reviewer"], "garden", []] as never)
  })

  test("a tool says whether it is a base toolkit, one every role holds without picking it, or one every role that holds its program's own tools holds, and one that does not say does not load or compile", () => {
    expect([defineToolkit(toolkit({})).base, defineToolkit(toolkit({ base: true })).base, defineToolkit(toolkit({ base: "withProgramTools" })).base]).toEqual([false, true, "withProgramTools"])
    const { base: _base, ...silent } = toolkit({})
    // @ts-expect-error
    expect(() => defineToolkit(silent)).toThrow(`toolkit "hours": base must be true, for a toolkit every role holds; "withProgramTools", for one every role that holds its program's own tools holds; or false, for one a role picks`)
  })

  test("a tool that does not say what it supervises does not load, and does not compile", () => {
    const { supervises: _supervises, ...silent } = toolkit({})
    // @ts-expect-error
    expect(() => defineToolkit(silent)).toThrow('toolkit "hours": supervises must be null, when the toolkit supervises nothing, or { covers, supervisors, helpers }')
  })

  test("what a tool covers is its owner or its garden; its supervisors are named once and each then is a function; a helper is a role id named once", () => {
    const supervising = (supervises: unknown) => () => defineToolkit(toolkit({ supervises: supervises as never }))
    expect(supervising({ covers: "everyone", supervisors: [judge], helpers: [] })).toThrow('toolkit "hours": supervises.covers "everyone" is none of owner, garden')
    expect(supervising({ covers: "owner", supervisors: [], helpers: [] })).toThrow('toolkit "hours": supervises.supervisors must hold at least one supervisor: a toolkit that supervises nothing says supervises: null')
    expect(supervising({ covers: "owner", supervisors: [judge, judge], helpers: [] })).toThrow('toolkit "hours": supervises.supervisors names judge twice')
    expect(supervising({ covers: "owner", supervisors: [{ ...judge, then: "allow" }], helpers: [] })).toThrow('toolkit "hours": supervises.supervisors[0].then must be a function')
    expect(supervising({ covers: "owner", supervisors: [judge], helpers: ["Safety Reviewer"] })).toThrow('toolkit "hours": supervises.helpers[0] not a RoleId')
    expect(supervising({ covers: "owner", supervisors: [judge], helpers: ["aide", "aide"] })).toThrow('toolkit "hours": supervises.helpers names aide twice')
  })

  test("a supervisor's then allows or refuses: a ruling that asks the person does not compile", () => {
    const asking: SupervisorDeclaration<unknown> = {
      id: "asking",
      when: async () => true,
      // @ts-expect-error
      then: async () => ({ kind: "ask", context: "A Tendy wants to write.", question: "Let it?", options: [] }),
    }
    expect(() => defineToolkit(toolkit({ supervises: { covers: "owner", supervisors: [asking], helpers: [] } }))).not.toThrow()
  })

  test("a bad id is named with the field at fault", () => {
    expect(() => defineToolkit(toolkit({ id: "hours now" }))).toThrow('toolkit "hours now": id not a ToolkitId')
    expect(() => defineToolkit(toolkit({ id: "hours.now" }))).toThrow('toolkit "hours.now": id not a ToolkitId')
  })

  test("a setting or secret not declared under the toolkit's own id is refused", () => {
    const stray = { id: "other.week", label: "Working hours", critical: null, default: 1, control: { kind: "json" }, refuses: refusesNothing } as const
    expect(() => defineToolkit(toolkit({ settings: [stray] }))).toThrow('toolkit "hours": settings[0].id other.week is not declared under hours')
    expect(() => defineToolkit(toolkit({ secrets: [{ id: "hoursly", label: "Token" }] }))).toThrow('toolkit "hours": secrets[0].id hoursly is not declared under hours')
  })

  test("a setting says what it accepts with a function, and the SDK's refusesNothing accepts every value", () => {
    const zone = { id: "hours.zone", label: "Zone", critical: null, default: "UTC", control: { kind: "text", trims: false }, refuses: (value: unknown) => (value === "Mars" ? "no clock runs on Mars" : null) } as const
    const [declared] = defineToolkit(toolkit({ settings: [zone] })).settings
    expect([declared!.refuses("Mars"), declared!.refuses("UTC")]).toEqual(["no clock runs on Mars", null])
    expect([refusesNothing(null), refusesNothing({ any: ["thing"] })]).toEqual([null, null])
    expect(() => defineToolkit(toolkit({ settings: [{ ...zone, refuses: undefined as never }] }))).toThrow('toolkit "hours": settings[0].refuses must be a function')
    expect(() => defineRole(role({ settings: [{ id: "builder.zone", label: "Zone", default: "UTC", control: { kind: "text", trims: false } } as never] }))).toThrow('role "builder": settings[0].refuses must be a function')
  })

  test("a setting says whether a press on it on a board asks the person first and a move that changes it is told to them, and one that leaves it out is refused in words that say what to write", () => {
    const zone = { id: "hours.zone", label: "Zone", critical: { why: "it moves every clock of the garden" }, default: "UTC", control: { kind: "text", trims: false }, refuses: refusesNothing } as const
    const [declared] = defineToolkit(toolkit({ settings: [zone] })).settings
    const { critical: _left, ...unsaid } = zone
    expect(declared!.critical).toEqual({ why: "it moves every clock of the garden" })
    expect(() => defineToolkit(toolkit({ settings: [unsaid as never] }))).toThrow(`toolkit "hours": settings[0].critical is missing: a setting says why a press on it on a board asks the person before it is written and a move of a garden that changes it is told to them, like critical: { why: "it posts reviews in your name" }, or null when neither is`)
    expect(() => defineToolkit(toolkit({ settings: [{ ...zone, critical: { why: "" } }] }))).toThrow('toolkit "hours": settings[0].critical.why must say something')
    expect(() => defineToolkit(toolkit({ settings: [{ ...zone, critical: "yes" as never }] }))).toThrow(`toolkit "hours": settings[0].critical must be null when a press on it on a board is written at once and a move that changes it is told to no one, or why that press asks the person first and such a move is told to them, like critical: { why: "it posts reviews in your name" }`)
  })

  test("a list setting may say how a value kept in an older shape reads as its items, and only a list may", () => {
    const shifts = { id: "hours.shifts", label: "Shifts", critical: null, default: [], control: { kind: "list", titledBy: "name", shows: [], starts: { name: "" }, fields: [{ path: ["name"], label: "Name", control: { kind: "text", trims: false }, when: null }] }, refuses: refusesNothing, older: (kept: unknown) => [{ name: String(kept) }] } as const
    const [declared] = defineToolkit(toolkit({ settings: [shifts] })).settings
    expect(declared !== undefined && "older" in declared ? declared.older("night") : null).toEqual([{ name: "night" }])
    expect(() => defineToolkit(toolkit({ settings: [{ ...shifts, older: "night" as never }] }))).toThrow('toolkit "hours": settings[0].older must be a function')
    expect(() => defineToolkit(toolkit({ settings: [{ id: "hours.zone", label: "Zone", critical: null, default: "UTC", control: { kind: "text", trims: false }, refuses: refusesNothing, older: shifts.older } as never] }))).toThrow('toolkit "hours": settings[0].older reads an older shape as items, so only a list setting has one')
  })

  test("a setting whose default it refuses itself is refused when declared, in its own words", () => {
    const zone = { id: "hours.zone", label: "Zone", critical: null, default: "Mars", control: { kind: "text", trims: false }, refuses: (value: unknown) => (value === "Mars" ? "no clock runs on Mars" : null) } as const
    expect(() => defineToolkit(toolkit({ settings: [zone] }))).toThrow('toolkit "hours": settings[0].default is refused by its own refuses: no clock runs on Mars')
  })

  test("a setting whose default its own field cannot write is refused", () => {
    const week = { id: "hours.zone", label: "Zone", critical: null, default: 3, control: { kind: "text", trims: false }, refuses: refusesNothing } as const
    expect(() => defineToolkit(toolkit({ settings: [week] }))).toThrow('toolkit "hours": settings[0].default cannot be written by its own text field')
  })

  test("a setting whose field is not one the page can draw is refused when declared, naming what it lacks", () => {
    const count = { id: "hours.most", label: "Most", critical: null, default: 1, control: { kind: "count", least: 1 }, refuses: refusesNothing } as const
    const dial = { id: "hours.dial", label: "Dial", critical: null, default: "", control: { kind: "dial" }, refuses: refusesNothing } as const
    expect(() => defineToolkit(toolkit({ settings: [count as never] }))).toThrow('toolkit "hours": settings[0].control value is missing "most"')
    expect(() => defineToolkit(toolkit({ settings: [dial as never] }))).toThrow('toolkit "hours": settings[0].control value.kind is unknown')
  })

  test("a setting or a list's field of the toolkit kind is refused when declared, since the page draws that kind only in what a role carries", () => {
    const UNDRAWN = "is the toolkit kind, which the settings page draws only in what a role carries, for now: name a toolkit as text, like control: { kind: \"text\", trims: true }"
    const kit = { id: "hours.kit", label: "Kit", critical: null, default: "", control: { kind: "toolkit" }, refuses: refusesNothing } as const
    const fields = [{ path: ["kit"], label: "Kit", control: { kind: "toolkit" }, when: null }] as const
    const kits = { id: "hours.kits", label: "Kits", critical: null, default: [], control: { kind: "list", titledBy: "kit", shows: [], starts: { kit: "" }, fields }, refuses: refusesNothing } as const
    expect(() => defineToolkit(toolkit({ settings: [kit] }))).toThrow(`toolkit "hours": settings[0].control ${UNDRAWN}`)
    expect(() => defineToolkit(toolkit({ settings: [kits] }))).toThrow(`toolkit "hours": settings[0].control.fields[0].control ${UNDRAWN}`)
  })

  test("a setting or a list's field of the component kind is refused when declared, since the page draws that kind only in the board each role starts from", () => {
    const UNDRAWN = "is the component kind, which the settings page draws only in the board each role starts from, for now: name a component as text, like control: { kind: \"text\", trims: true }"
    const start = { id: "hours.start", label: "Start", critical: null, default: "", control: { kind: "component" }, refuses: refusesNothing } as const
    const fields = [{ path: ["start"], label: "Start", control: { kind: "component" }, when: null }] as const
    const starts = { id: "hours.starts", label: "Starts", critical: null, default: [], control: { kind: "list", titledBy: "start", shows: [], starts: { start: "" }, fields }, refuses: refusesNothing } as const
    expect(() => defineToolkit(toolkit({ settings: [start] }))).toThrow(`toolkit "hours": settings[0].control ${UNDRAWN}`)
    expect(() => defineToolkit(toolkit({ settings: [starts] }))).toThrow(`toolkit "hours": settings[0].control.fields[0].control ${UNDRAWN}`)
  })

  test("a setting of one of Tend's own kinds is refused when a toolkit declares it, since only Tend draws the programs, the code carried, the start boards, Fallbacks and Safety's gate", () => {
    const list = { kind: "list", titledBy: "says", shows: [], starts: { says: "" }, fields: [{ path: ["says"], label: "Says", control: { kind: "text", trims: false }, when: null }] } as const
    const owned = [{ kind: "programs", list }, { kind: "carried", list }, { kind: "starts", list }, { kind: "fallbacks", list }, { kind: "gate", options: [{ value: "on", words: "On" }] }] as const
    const declared = owned.map((control) => ({ id: "hours.own", label: "Own", critical: null, default: control.kind === "gate" ? "on" : [], control, refuses: refusesNothing }))
    expect(declared.map((one) => thrownBy(() => defineToolkit(toolkit({ settings: [one] }))))).toEqual(owned.map((one) => `toolkit "hours": settings[0].control is the ${one.kind} kind, which is Tend's own: declare a list or a select`))
  })

  test("a list written before its fields were declared is refused when declared, in words that say what to write", () => {
    const notes = { id: "hours.notes", label: "Notes", critical: null, default: [], control: { kind: "list", titledBy: "says", shows: [], starts: { says: "" } }, refuses: refusesNothing } as const
    expect(() => defineToolkit(toolkit({ settings: [notes as never] }))).toThrow(
      'toolkit "hours": settings[0].control.fields is missing: a list says the fields of its item, like fields: [{ path: ["says"], label: "Says", control: { kind: "text", trims: false }, when: null }]',
    )
  })

  test("a select whose options do not say their words is refused when declared, in words that say what to write, inside a list too", () => {
    const UNWORDED = 'has no words: a select says what a person calls each option, like options: [{ value: "readOnlyGit", words: "Read-only git" }]'
    const zone = { id: "hours.zone", label: "Zone", critical: null, default: "utc", control: { kind: "select", options: ["utc", "local"] }, refuses: refusesNothing } as const
    const blank = { ...zone, control: { kind: "select", options: [{ value: "utc", words: "UTC" }, { value: "local", words: " " }] } } as const
    const fields = [{ path: ["says"], label: "Says", control: { kind: "text", trims: false }, when: null }, { path: ["on"], label: "On", control: { kind: "select", options: [{ value: "command" }] }, when: null }] as const
    const notes = { id: "hours.notes", label: "Notes", critical: null, default: [], control: { kind: "list", titledBy: "says", shows: [], starts: { says: "", on: "command" }, fields }, refuses: refusesNothing } as const
    const worded = { ...zone, control: { kind: "select", options: [{ value: "utc", words: "UTC" }, { value: "local", words: "This machine's clock" }] } } as const
    expect(() => defineToolkit(toolkit({ settings: [zone as never] }))).toThrow(`toolkit "hours": settings[0].control.options[0] ${UNWORDED}`)
    expect(() => defineToolkit(toolkit({ settings: [blank] }))).toThrow(`toolkit "hours": settings[0].control.options[1] ${UNWORDED}`)
    expect(() => defineToolkit(toolkit({ settings: [notes as never] }))).toThrow(`toolkit "hours": settings[0].control.fields[1].control.options[0] ${UNWORDED}`)
    expect(defineToolkit(toolkit({ settings: [worded] })).settings.map((one) => one.control)).toEqual([worded.control])
  })

  test("a list's field written before fields said when they apply is refused when declared, in words that say what to write", () => {
    const fields = [{ path: ["says"], label: "Says", control: { kind: "text", trims: false } }] as const
    const notes = { id: "hours.notes", label: "Notes", critical: null, default: [], control: { kind: "list", titledBy: "says", shows: [], starts: { says: "" }, fields }, refuses: refusesNothing } as const
    expect(() => defineToolkit(toolkit({ settings: [notes as never] }))).toThrow(
      'toolkit "hours": settings[0].control.fields[0].when is missing: a field says when it applies, null for always, or the field and values it applies at, like when: { path: ["grants", "kind"], is: ["allow", "refuse"] }',
    )
  })

  test("a text field that does not say whether it is trimmed is refused when declared, in words that say what to write, inside a list too", () => {
    const UNTRIMMED = 'is missing: a text field says whether what is typed is trimmed, true for a name, an address or a path and false for a person\'s own words, like control: { kind: "text", trims: true }'
    const zone = { id: "hours.zone", label: "Zone", critical: null, default: "", control: { kind: "text" }, refuses: refusesNothing } as const
    const fields = [{ path: ["says"], label: "Says", control: { kind: "text" }, when: null }] as const
    const notes = { id: "hours.notes", label: "Notes", critical: null, default: [], control: { kind: "list", titledBy: "says", shows: [], starts: { says: "" }, fields }, refuses: refusesNothing } as const
    expect(() => defineToolkit(toolkit({ settings: [zone as never] }))).toThrow(`toolkit "hours": settings[0].control.trims ${UNTRIMMED}`)
    expect(() => defineToolkit(toolkit({ settings: [notes as never] }))).toThrow(`toolkit "hours": settings[0].control.fields[0].control.trims ${UNTRIMMED}`)
  })

  test("a list whose fields the page cannot draw is refused when declared, naming the field", () => {
    const fields = [{ path: ["says"], label: "Says", control: { kind: "text", trims: false }, when: null }] as const
    const notes = { id: "hours.notes", label: "Notes", critical: null, default: [], control: { kind: "list", titledBy: "says", shows: [], starts: { says: 7 }, fields }, refuses: refusesNothing } as const
    const drawn = { ...notes, control: { ...notes.control, starts: { says: "" } } } as const
    expect(() => defineToolkit(toolkit({ settings: [notes] }))).toThrow('toolkit "hours": settings[0].control fields[0] at says starts as 7, which its text field cannot write')
    expect(defineToolkit(toolkit({ settings: [drawn] })).settings.map((one) => String(one.id))).toEqual(["hours.notes"])
  })

  test("a declaration that still names its tools actions is refused, naming the field and its new name", () => {
    const { tools, ...rest } = toolkit({})
    expect(() => defineToolkit({ ...rest, actions: tools } as never)).toThrow('toolkit "hours": actions is named tools now: a toolkit holds tools, and each is what an agent calls')
  })

  test("two settings with one id, a tool input outside the schema grammar, and a toolkit with no tools are refused", () => {
    const week = { id: "hours.week", label: "Week", critical: null, default: 1, control: { kind: "json" }, refuses: refusesNothing } as const
    expect(() => defineToolkit(toolkit({ settings: [week, week] }))).toThrow('toolkit "hours": settings and secrets names hours.week twice')
    const dated = { now: { says: "Now.", input: { when: { type: "date" } } as never, onlyReads: true, call: async () => done("working", true) } }
    expect(() => defineToolkit(toolkit({ tools: dated }))).toThrow('toolkit "hours": tools.now.input')
    expect(() => defineToolkit(toolkit({ tools: {} }))).toThrow('toolkit "hours": tools is empty, and the toolkit holds nothing else: it must hold a tool, a listener, a published value, a supervisor, a part, a skill or a component')
  })

  test("a toolkit that holds a listener, a published value or a supervisor and no tool loads, for a role to carry", () => {
    expect(Object.keys(defineToolkit(toolkit({ tools: {}, listens: [greet] })).tools)).toEqual([])
    expect(defineToolkit(toolkit({ tools: {}, publishes: { hours: { shape: "list", every: 60_000, read: async () => [] } } })).publishes).toHaveLength(1)
    expect(defineToolkit(toolkit({ tools: {}, supervises: { covers: "owner", supervisors: [judge], helpers: [] } })).supervises?.covers).toBe("owner")
  })

  test("a toolkit declares components, each a list of regions; a toolkit of one component alone loads; a name that is no word, a component that is no list, or a toolkit written before components is told what to write", () => {
    const canvas = { id: "canvas", title: null, component: "canvas", source: { name: "garden.canvas", params: {} } }
    const loaded = defineToolkit(toolkit({ tools: {}, settings: [], components: { desk: [canvas], empty: [] } }))
    expect([Object.keys(loaded.components), loaded.components.desk, loaded.components.empty]).toEqual([["desk", "empty"], { params: [], regions: [canvas] }, { params: [], regions: [] }] as never)
    expect(() => defineToolkit(toolkit({ components: { "two.words": [canvas] } }))).toThrow("toolkit \"hours\": components.two.words names no component: a component's name is one word, with no '.'")
    expect(() => defineToolkit(toolkit({ components: { desk: canvas as never } }))).toThrow('toolkit "hours": components.desk must be a list of regions, each { id, title, component, source }, or { id, title, component } where component names a declared one as <toolkit>.<name>')
    const { components: _components, ...before } = toolkit({})
    // @ts-expect-error
    expect(() => defineToolkit(before)).toThrow('toolkit "hours": components must be a record of components, each a list of regions: {} when the toolkit declares none')
  })

  test("a component that takes parameters names them beside its regions, and one that takes none is still a list of regions; parameters past the bounds, twice or with braces are refused", () => {
    const listed = { id: "list", title: null, component: "bound-list", source: { name: "hours.kept", params: { kind: "{kind}" } } }
    const loaded = defineToolkit(toolkit({ components: { kind: { params: ["kind"], regions: [listed] } } }))
    expect(loaded.components.kind).toEqual({ params: ["kind"], regions: [listed] } as never)
    expect(() => defineToolkit(toolkit({ components: { kind: { params: Array.from({ length: 9 }, (_, index) => `p${index}`), regions: [listed] } } }))).toThrow('toolkit "hours": components.kind.params takes at most 8 parameters, not 9: remove some')
    expect(() => defineToolkit(toolkit({ components: { kind: { params: ["kind", "kind"], regions: [listed] } } }))).toThrow('toolkit "hours": components.kind.params names the parameter "kind" twice')
    expect(() => defineToolkit(toolkit({ components: { kind: { params: "kind" as never, regions: [listed] } } }))).toThrow('toolkit "hours": components.kind.params must be a list of the parameters the component takes, each a word')
  })

  test("a component may ship a template beside its regions, the description a garden started from it shows until its Tendy writes one; a component without one ships none, and a template that is no words is refused", () => {
    const canvas = { id: "canvas", title: null, component: "canvas", source: { name: "garden.canvas", params: {} } }
    const template = 'root = Stack("stack", [Head([])])'
    const loaded = defineToolkit(toolkit({ components: { desk: { params: [], regions: [canvas], template }, plain: [canvas] } }))
    expect([loaded.components.desk, loaded.components.plain, loaded.templates]).toEqual([{ params: [], regions: [canvas] }, { params: [], regions: [canvas] }, { desk: template }] as never)
    expect(() => defineToolkit(toolkit({ components: { desk: { params: [], regions: [canvas], template: "  " } } }))).toThrow(`toolkit "hours": components.desk.template ${TEMPLATE_WORDS}`)
  })

  test("a region whose parameters are written as anything but a record of words is refused where the component is written, naming the component and the region, for a component it shows and a source it binds", () => {
    const odd: readonly (readonly [unknown, (params: string) => string])[] = [
      [null, (params) => `${params} is written as a record of words, as { name: "value" }, not null`],
      ["kind", (params) => `${params} is written as a record of words, as { name: "value" }, not a string`],
      [["kind"], (params) => `${params} is written as a record of words, as { name: "value" }, not a list`],
      [{ kind: 3 }, (params) => `the value of "kind" in ${params} is written as words, not 3`],
    ]
    const thrown = (components: object): string => {
      try {
        defineToolkit(toolkit({ components: components as never }))
        return "defined"
      } catch (error) {
        return error instanceof TypeError ? `a TypeError: ${error.message}` : (error as Error).message
      }
    }
    const shows = (params: unknown) => thrown({ desk: [{ id: "todo", title: null, component: "hours.kind", params }] })
    const binds = (params: unknown) => thrown({ kind: [{ id: "list", title: null, component: "bound-list", source: { name: "hours.kept", params } }] })
    expect(odd.map(([params]) => [shows(params), binds(params)])).toEqual(
      odd.map(([, words]) => [
        `toolkit "hours": components.desk holds the region "todo", where ${words("its params")}`,
        `toolkit "hours": components.kind holds the region "list", where ${words("its source's params")}`,
      ]),
    )
  })

  test("a region is checked whole where the component is written, every field the board reads named at once, the region named by its id or else its place", () => {
    const listed = { id: "list", title: null, component: "bound-list", source: { name: "hours.kept", params: {} } }
    const defined = (regions: readonly unknown[]): string => {
      try {
        defineToolkit(toolkit({ components: { desk: regions as never } }))
        return "defined"
      } catch (error) {
        return error instanceof TypeError ? `a TypeError: ${error.message}` : (error as Error).message
      }
    }
    expect([
      defined([listed, null]),
      defined([{ ...listed, source: null }]),
      defined([{ id: 3, title: 5, component: "", source: {} }]),
      defined([{ ...listed, component: "hours.kind", params: {} }]),
      defined([{ ...listed, title: "Hours" }]),
    ]).toEqual([
      'toolkit "hours": components.desk holds region 2, where it is written as a record of id, title, component, and a source or params, not null',
      'toolkit "hours": components.desk holds the region "list", where its source is written as a record of name and params, as { name: "toolkit.source", params: {} }, not null',
      'toolkit "hours": components.desk holds region 1, where its id is written as words, not 3, and its title is written as words or null, not 5, and its component is written as the name of a component, not empty words, and its source\'s name is written as the name of a source, not nothing',
      'toolkit "hours": components.desk holds the region "list", where hours.kind is a component a toolkit declares, and its regions bind their own sources: give it no source',
      "defined",
    ])
  })

  test("a toolkit declares parts, each with tools, listeners and skills for one Tendy to hold, and a toolkit of one part alone loads", () => {
    const author = {
      tools: { handIn: { says: "Hands your work in.", input: {}, onlyReads: false, call: async () => done("in", true) } },
      listens: [{ id: "nudge", every: 60_000, when: async () => true, then: async () => ({ kind: "settled" }) as const }],
      fills: {},
      skills: [{ name: "handing-in", description: "How to hand work in.", body: "Call handIn." }],
      owes: null,
    }
    const loaded = defineToolkit(toolkit({ tools: {}, settings: [], parts: { author } }))
    expect([Object.keys(loaded.parts), Object.keys(loaded.parts.author!.tools), loaded.parts.author!.listens.map((one) => one.id), loaded.parts.author!.skills.map((one) => one.name)]).toEqual([["author"], ["handIn"], ["nudge"], ["handing-in"]] as never)
    expect(() => defineToolkit(toolkit({ parts: { author: { ...author, tools: { now: author.tools.handIn } } } }))).toThrow('toolkit "hours": tools and parts names now twice')
    expect(() => defineToolkit(toolkit({ listens: [greet], parts: { author: { ...author, listens: [{ ...author.listens[0]!, id: "greet" }] } } }))).toThrow('toolkit "hours": listens and parts names greet twice')
    expect(() => defineToolkit(toolkit({ parts: { author: { tools: {}, fills: {}, listens: [], skills: [], owes: null } } }))).toThrow('toolkit "hours": parts.author.tools is empty, and the part holds nothing else: it must hold a tool, a fill, a listener or a skill')
    expect(() => defineToolkit(toolkit({ parts: { "two words": author } }))).toThrow('toolkit "hours": parts.two words not a PartName')
    const { parts: _parts, ...silent } = toolkit({})
    // @ts-expect-error
    expect(() => defineToolkit(silent)).toThrow('toolkit "hours": parts must be a record of parts, each { tools, fills, listens, skills, owes }: {} when the toolkit hands none')
  })

  test("a toolkit declares skills of its own, for every Tendy that carries it, and one written before skills is told to write them", () => {
    const loaded = defineToolkit(toolkit({ skills: [{ name: "keeping-hours", description: "When the hours are kept.", body: "Read hours.now first." }] }))
    expect(loaded.skills.map((one) => [one.name, one.body.includes("Read hours.now first.")])).toEqual([["keeping-hours", true]] as never)
    expect(() => defineToolkit(toolkit({ skills: [{ name: "two words", description: "When.", body: "How." }] }))).toThrow('toolkit "hours": skills[0].name')
    const { skills: _skills, ...silent } = toolkit({})
    // @ts-expect-error
    expect(() => defineToolkit(silent)).toThrow('toolkit "hours": skills must be a list of the skills every Tendy that carries this toolkit, or holds it as a base toolkit, holds, each { name, description, body }: [] when the toolkit gives none')
  })

  test("a part names the one call its Tendy owes before its work is done, or null; a name that is no call is refused, and a part written before owes is told to write it", () => {
    const author = { tools: { handIn: { says: "Hands your work in.", input: {}, onlyReads: false, call: async () => done("in", true) } }, fills: {}, listens: [], skills: [] }
    const owing = defineToolkit(toolkit({ parts: { author: { ...author, owes: "hours.handIn" }, idle: { ...author, tools: { rest: author.tools.handIn }, owes: null } } }))
    expect([owing.parts.author!.owes, owing.parts.idle!.owes]).toEqual(["hours.handIn", null] as never)
    expect(() => defineToolkit(toolkit({ parts: { author: { ...author, owes: "handIn" } } }))).toThrow('toolkit "hours": parts.author.owes names no call: name the call the part owes as toolkit.tool, as hours.handIn')
    // @ts-expect-error
    expect(() => defineToolkit(toolkit({ parts: { author } }))).toThrow('toolkit "hours": parts.author.owes must name the call the part owes, as toolkit.tool, or be null when it owes none')
  })

  test("a fill whose code takes another input than its open tool's does not compile", () => {
    const review = { says: "Reviews the change.", input: { change: "string" }, onlyReads: true, call: null } as const
    // @ts-expect-error
    const other = fill(review, async (_tend, input: { readonly other: string }) => done("reviewed", input.other))
    const same = fill(review, async (_tend, input) => done("reviewed", input.change))
    expect([other.open.input, same.open.input]).toEqual([{ change: "string" }, { change: "string" }])
  })

  test("an open tool has words, an input and onlyReads and no code; a part fills one by its call name with code taking its input, its own toolkit's or another's; a fill named by no call or naming no open tool of its own toolkit is refused", () => {
    const review = { says: "Reviews the change.", input: { change: "string" }, onlyReads: true, call: null } as const
    const loaded = defineToolkit({ ...toolkit({}), tools: { now: toolkit({}).tools.now!, review }, parts: { author: { tools: {}, fills: { "hours.review": fill(review, async (_tend, input) => done("reviewed", input.change)) }, listens: [], skills: [], owes: null } } })
    expect([Object.keys(loaded.tools), Object.keys(loaded.opens), loaded.opens.review!.says, Object.keys(loaded.parts.author!.fills), loaded.parts.author!.fills["hours.review"]!.input]).toEqual([["now"], ["review"], "Reviews the change.", ["hours.review"], { change: "string" }] as never)
    const desk = defineToolkit({ ...toolkit({}), id: "desk", settings: [], parts: { author: { tools: {}, fills: { "hours.review": fill(review, async (_tend, input) => done("reviewed", input.change)) }, listens: [], skills: [], owes: null } } })
    expect(Object.keys(desk.parts.author!.fills)).toEqual(["hours.review"])
    expect(() => defineToolkit(toolkit({ parts: { author: { tools: {}, fills: { review: fill(review, async () => done("now", 1)) }, listens: [], skills: [], owes: null } } }))).toThrow('toolkit "hours": parts.author.fills.review names no call: a part fills an open tool by its call name, as hours.review')
    expect(() => defineToolkit(toolkit({ parts: { author: { tools: {}, fills: { "hours.now": fill(review, async () => done("now", 1)) }, listens: [], skills: [], owes: null } } }))).toThrow('toolkit "hours": parts.author.fills.hours.now names no open tool of hours: a part fills only an open tool, and hours has none')
    expect(() => defineToolkit(toolkit({ parts: { author: { tools: {}, fills: { "hours.constructor": fill(review, async () => done("now", 1)) }, listens: [], skills: [], owes: null } } }))).toThrow('toolkit "hours": parts.author.fills.hours.constructor names no open tool of hours: a part fills only an open tool, and hours has none')
    expect(() => defineToolkit({ ...toolkit({}), tools: { review: { ...review, input: { other: "string" } } }, parts: { author: { tools: {}, fills: { "hours.review": fill(review, async () => done("now", 1)) }, listens: [], skills: [], owes: null } } })).toThrow('toolkit "hours": parts.author.fills.hours.review takes another input than the open tool hours.review')
    expect(() => defineToolkit({ ...toolkit({}), tools: { review: { ...review, call: undefined } as never } })).toThrow('toolkit "hours": tools.review.call must be a function, or null for an open tool a part fills')
    // @ts-expect-error
    fill(review, async (_tend, input: { readonly other: string }) => done("reviewed", input.other))
  })

  test("a tool's input type is its schema's, so the schema and the type cannot drift", () => {
    defineToolkit({
      id: "typed",
      name: "Typed",
      settings: [],
      secrets: [],
      tools: {
        add: {
          says: "Adds.",
          input: { name: "string", by: { type: "number", optional: true }, mode: { type: "string", enum: ["one", "all"] } },
          onlyReads: false,
          call: async (_cx, input) => {
            const name: string = input.name
            const by: number | undefined = input.by
            const mode: "one" | "all" = input.mode
            // @ts-expect-error
            const missing = input.missing
            return done("added", [name, by ?? 1, mode, String(missing)])
          },
        },
      },
      listens: [],
      publishes: {},
      base: false,
      supervises: null,
      parts: {},
      skills: [],
      components: {},
      ended: async () => {},
    })
  })

  test("a listener is named once, looks every whole number of milliseconds above 0, and its then is handed what its when answered", () => {
    expect(() => defineToolkit(toolkit({ listens: [greet, greet] }))).toThrow('toolkit "hours": listens names greet twice')
    expect(() => defineToolkit(toolkit({ listens: [{ ...greet, every: 0 }] }))).toThrow('toolkit "hours": listens[0].every must be a whole number of milliseconds above 0')
    expect(() => defineToolkit(toolkit({ listens: [{ ...greet, every: 1.5 }] }))).toThrow("listens[0].every")
    const lateLeases = async (): Promise<readonly string[] | null> => ["db-1"]
    defineToolkit({
      id: "typed",
      name: "Typed",
      settings: [],
      secrets: [],
      tools: { now: { says: "Now.", input: {}, onlyReads: true, call: async () => done("now", 1) } },
      listens: [
        {
          id: "late",
          every: 60_000,
          when: lateLeases,
          then: async (_tend, late) => {
            const first: string | undefined = late[0]
            return first === undefined ? { kind: "crashed", words: "no lease" } : { kind: "settled" }
          },
        },
      ],
      publishes: {},
      base: false,
      supervises: null,
      parts: {},
      skills: [],
      components: {},
      ended: async () => {},
    })
  })

  test("a published value names one of the board shapes and is read at most once a minute, every whole number of milliseconds from 60 s", () => {
    const read = async () => []
    expect(defineToolkit(toolkit({ publishes: { leases: { shape: "list", every: 60_000, read } } })).publishes.map((one) => [one.name, one.shape])).toEqual([["leases", "list"]] as never)
    expect(() => defineToolkit(toolkit({ publishes: { leases: { shape: "chart", every: 60_000, read } } }))).toThrow('toolkit "hours": publishes.leases.shape "chart" is none of tendy, asks')
    expect(() => defineToolkit(toolkit({ publishes: { "lea.ses": { shape: "list", every: 60_000, read } } }))).toThrow('toolkit "hours": publishes.lea.ses not a PublishedName')
    expect(() => defineToolkit(toolkit({ publishes: { leases: { shape: "list", every: -1, read } } }))).toThrow("publishes.leases.every")
    expect(() => defineToolkit(toolkit({ publishes: { leases: { shape: "list", every: 59_999, read } } }))).toThrow('toolkit "hours": publishes.leases.every is 59999 ms, under the floor of 60000 ms (60 s) a published value is read at most once in')
    expect(defineToolkit(toolkit({ publishes: { leases: { shape: "list", every: 60_000, params: ["kind"], read } } })).publishes.map((one) => one.every)).toEqual([60_000])
  })

  test("a published value that names parameters is read for each garden whose board shows it, with what the region gave; one that names none is read once for everyone, as before", async () => {
    const kept = defineToolkit(toolkit({ publishes: { leases: { shape: "list", every: 60_000, read: async () => ["once"] }, kept: { shape: "list", every: 60_000, params: ["kind"], read: async (_tend, params) => [params.kind ?? "none"] } } }))
    const [leases, byKind] = kept.publishes
    expect([leases?.readsFor, byKind?.readsFor, await byKind?.read({} as never, { kind: "todo" })]).toEqual([{ kind: "everyone" }, { kind: "garden", params: ["kind"] }, ["todo"]])
    expect(() => defineToolkit(toolkit({ publishes: { kept: { shape: "list", every: 60_000, params: ["kind", "kind"], read: async () => [] } } }))).toThrow('toolkit "hours": publishes.kept.params names the parameter "kind" twice')
  })

  test("the declaration comes back deeply frozen", () => {
    const loaded = defineToolkit(toolkit({}))
    expect(Object.isFrozen(loaded)).toBe(true)
    expect(Object.isFrozen(loaded.settings[0]?.default)).toBe(true)
    expect(Object.isFrozen(loaded.tools.now)).toBe(true)
  })
})
