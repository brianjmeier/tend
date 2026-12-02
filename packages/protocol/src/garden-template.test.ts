import { describe, expect, test } from "bun:test"

import { addedOneByOne, CATALOGUE, declaring, HOME_TEMPLATE, SOURCES, sourcesOnly, taken } from "../test-support/garden-boards"
import type { ComponentId } from "./ids"
import { addRegion, regionWords, bindsSource, componentRefusal, COMPONENTS, editTemplate, expandedBoard, expansionOf, givenTo, moveRegion, paramsRefusal, parseTemplate, sourceKey, type Catalogue, type ComponentCatalogue, type Region, type Template } from "./garden-template"

type Built = { readonly id: string; readonly regions: readonly unknown[] }

const parsed = (input: Built): Template => taken(addedOneByOne(input, CATALOGUE))

const refusals = (input: Built): readonly string[] => refusalsIn(input, CATALOGUE)

const refusalsIn = (input: Built, catalogue: Catalogue): readonly string[] => {
  const outcome = addedOneByOne(input, catalogue)
  if (outcome.kind === "template") throw new Error("the template was taken")
  return outcome.reasons
}

const sidebar: Region = {
  id: "sidebar",
  title: "Gardens",
  area: { column: 1, row: 1, columns: 3, rows: 4 },
  component: "tendies-started",
  source: { name: "garden.tendies", params: { garden: "home" } },
}

const HOME_LAYOUT = '"tendy" (column 1, row 1, columns 4, rows 1), "tendies" (column 5, row 1, columns 8, rows 2), "asks" (column 1, row 2, columns 4, rows 1), "running" (column 1, row 3, columns 8, rows 1)'

const lone = (region: unknown) => ({ id: "lone", regions: [region] })

describe("a template built one added region at a time", () => {
  test("Home's template survives a trip through JSON unchanged", () => {
    expect(parsed(JSON.parse(JSON.stringify(HOME_TEMPLATE)))).toEqual(HOME_TEMPLATE)
  })

  test("an unknown component is refused with every component's name", () => {
    const [reason] = refusals(lone({ ...sidebar, component: "gardens-lst" }))
    expect(reason).toBe(`Region "sidebar": "gardens-lst" is not a component. The components are: ${Object.keys(COMPONENTS).sort().join(", ")}.`)
  })

  test("an unknown source is refused with the names of the sources this catalogue registers", () => {
    const [reason] = refusals(lone({ ...sidebar, source: { name: "github.pull", params: { repo: "acme/billing" } } }))
    expect(reason).toBe(`Region "sidebar": "github.pull" is not a source. The sources are: ${Object.keys(SOURCES).sort().join(", ")}.`)
  })

  test("the sources are whatever the caller registers: a name the catalogue lacks is refused, one it adds is taken", () => {
    const pulls = { ...sidebar, component: "bound-list", source: { name: "gitlab.merges", params: { project: "acme" } } }
    expect(addedOneByOne(lone(pulls), CATALOGUE).kind).toBe("refused")
    expect(addedOneByOne(lone(pulls), sourcesOnly({ ...SOURCES, "gitlab.merges": { shape: "list", params: ["project"] } })).kind).toBe("template")
  })

  test("a source the component cannot show is refused with the sources it can show", () => {
    const [reason] = refusals(lone({ ...sidebar, source: { name: "github.pulls", params: { repo: "acme/billing", which: "open" } } }))
    expect(reason).toBe('Region "sidebar": tendies-started cannot show github.pulls. Sources it can show: garden.tendies.')
  })

  test("a source missing a parameter, or given one it does not take, is refused naming the parameters it takes", () => {
    expect(refusals(lone({ ...sidebar, source: { name: "garden.tendies", params: {} } }))).toEqual(['Region "sidebar": garden.tendies needs garden. Missing: garden.'])
    expect(refusals(lone({ ...sidebar, source: { name: "garden.tendies", params: { garden: "home", colour: "red" } } }))).toEqual([
      'Region "sidebar": garden.tendies needs garden. Not taken: colour.',
    ])
  })

  test("every problem is named in one pass: the area and the source are still read when the component is unknown", () => {
    expect(refusals(lone({ ...sidebar, component: "gardens-lst", area: { column: 0, row: 1, columns: 3, rows: 1 }, source: { name: "nowhere", params: {} } }))).toEqual([
      `Region "sidebar": "gardens-lst" is not a component. The components are: ${Object.keys(COMPONENTS).sort().join(", ")}.`,
      'Region "sidebar": column must be a whole number from 1 to 12.',
      `Region "sidebar": "nowhere" is not a source. The sources are: ${Object.keys(SOURCES).sort().join(", ")}.`,
    ])
  })

  test("each place on the grid out of range is refused with the range it may take", () => {
    const at = (area: object) => refusals(lone({ ...sidebar, area: { column: 1, row: 1, columns: 3, rows: 1, ...area } }))
    expect(at({ column: 13 })).toEqual(['Region "sidebar": column must be a whole number from 1 to 12.'])
    expect(at({ columns: 0 })).toEqual(['Region "sidebar": columns must be a whole number from 1 to 12.'])
    expect(at({ row: 0 })).toEqual(['Region "sidebar": row must be a whole number from 1 to 100.'])
    expect(at({ rows: 1.5 })).toEqual(['Region "sidebar": rows must be a whole number from 1 to 100.'])
    expect(at({ column: 10, columns: 4 })).toEqual(['Region "sidebar": from column 10 it may take 1 to 3 columns, not 4.'])
  })

  test("a region takes any rows below its own, up to the grid's last row", () => {
    expect(parsed(lone({ ...sidebar, area: { column: 1, row: 40, columns: 12, rows: 30 } })).regions[0]!.area).toEqual({ column: 1, row: 40, columns: 12, rows: 30 })
  })

  test("two regions that cover one cell are refused, naming both, and every region is given with its area", () => {
    expect(addRegion(HOME_TEMPLATE, sidebar, CATALOGUE)).toEqual({ kind: "refused", reasons: ['Regions "tendy" and "sidebar" overlap.', 'Regions "asks" and "sidebar" overlap.', 'Regions "running" and "sidebar" overlap.', `The regions are: ${HOME_LAYOUT}.`] })
  })

  test("a field nobody reads is refused by name, on a region, its area and its source", () => {
    expect(refusals(lone({ ...sidebar, colour: "red" }))).toEqual(['Region "sidebar" has "colour", which a region does not take. It takes: id, title, area, component, source.'])
    expect(refusals(lone({ ...sidebar, area: { ...sidebar.area, order: 2 } }))).toEqual(['Region "sidebar": the area has "order", which it does not take. It takes: column, row, columns, rows.'])
    expect(refusals(lone({ ...sidebar, source: { ...sidebar.source, cache: true } }))).toEqual(['Region "sidebar": the source has "cache", which it does not take. It takes: name, params.'])
  })

  test("a missing field is refused by name, never filled in", () => {
    const { title: _title, ...untitled } = sidebar
    expect(refusals(lone(untitled))).toEqual(['Region "sidebar": its title is written as words or null, not nothing.'])
  })

  test("two regions with one id are refused", () => {
    const [first] = HOME_TEMPLATE.regions
    expect(refusals({ id: "twice", regions: [first, { ...first, area: { column: 1, row: 9, columns: 1, rows: 1 } }] })).toEqual([`Two regions are called "${first!.id}".`])
  })
})

describe("what the person reads a region as", () => {
  test("its title, or with none the plain name of its component, or of a component a toolkit declares by the words of its name, and never its id", () => {
    const untitled = (component: string): Region => ({ id: "r-7", title: null, area: { column: 1, row: 1, columns: 1, rows: 1 }, component, source: { name: "garden.tendy", params: {} } }) as Region
    expect([regionWords({ ...untitled("conversation"), title: "Standup" }), regionWords({ ...untitled("conversation"), title: "  " }), ...["tendy-header", "needs-you", "tendies", "tendies-started", "gardens", "bound-list", "always-running", "drawn", "conversation", "canvas", "holds", "bound-graph"].map((component) => regionWords(untitled(component))), regionWords({ id: "d", title: null, area: { column: 1, row: 1, columns: 1, rows: 1 }, component: "shelf.seed-rows" as never })]).toEqual([
      "Standup", "Talk", "Header", "Needs you", "Tendies", "Tendies started here", "Gardens", "List", "Always running", "Drawing", "Talk", "Page", "Held here", "Graph", "Seed rows",
    ])
  })
})

describe("a source's key", () => {
  test("names the source and its parameters, in a fixed order", () => {
    expect(sourceKey({ name: "github.pulls", params: { which: "open", repo: "acme/billing" } })).toBe(sourceKey({ name: "github.pulls", params: { repo: "acme/billing", which: "open" } }))
  })

  test("two bindings that differ never share a key, whatever their values hold", () => {
    expect(sourceKey({ name: "github.pulls", params: { repo: "x which=y", which: "z" } })).not.toBe(sourceKey({ name: "github.pulls", params: { repo: "x", which: "y which=z" } }))
  })
})

describe("editing a template", () => {
  const roomy = (template: Template): Template => taken(editTemplate(template, { kind: "remove", region: "asks" }, CATALOGUE))

  test("adding a region returns a new template holding it, and leaves the old one as it was", () => {
    const added = taken(addRegion(HOME_TEMPLATE, { ...sidebar, area: { column: 9, row: 3, columns: 4, rows: 1 } }, CATALOGUE))
    expect(added.regions.map((region) => region.id)).toEqual([...HOME_TEMPLATE.regions.map((region) => region.id), "sidebar"])
    expect(HOME_TEMPLATE.regions.some((region) => region.id === "sidebar")).toBe(false)
  })

  test("adding a region the catalogue does not know, or where another stands, is refused", () => {
    expect(addRegion(HOME_TEMPLATE, { ...sidebar, component: "sidebar" } as unknown as Region, CATALOGUE).kind).toBe("refused")
    expect(addRegion(HOME_TEMPLATE, { ...sidebar, area: { column: 1, row: 1, columns: 1, rows: 1 } }, CATALOGUE)).toEqual({ kind: "refused", reasons: ['Regions "tendy" and "sidebar" overlap.', `The regions are: ${HOME_LAYOUT}.`] })
  })

  test("moving a region changes its area and nothing else", () => {
    const moved = taken(moveRegion(roomy(HOME_TEMPLATE), "tendy", { column: 1, row: 2, columns: 4, rows: 1 }))
    const before = HOME_TEMPLATE.regions.find((region) => region.id === "tendy")!
    expect(moved.regions.find((region) => region.id === "tendy")).toEqual({ ...before, area: { column: 1, row: 2, columns: 4, rows: 1 } })
    expect(moved.regions.filter((region) => region.id !== "tendy")).toEqual(roomy(HOME_TEMPLATE).regions.filter((region) => region.id !== "tendy"))
  })

  test("moving a region off the grid, or one that is not there, is refused, and a region not there is answered with every region and its area", () => {
    expect(moveRegion(HOME_TEMPLATE, "tendies", { column: 5, row: 1, columns: 9, rows: 1 })).toEqual({ kind: "refused", reasons: ['Region "tendies": from column 5 it may take 1 to 8 columns, not 9.'] })
    expect(moveRegion(HOME_TEMPLATE, "tendies", { column: 5, row: 1_000_000_000, columns: 8, rows: 1 })).toEqual({ kind: "refused", reasons: ['Region "tendies": row must be a whole number from 1 to 100.'] })
    expect(moveRegion(HOME_TEMPLATE, "tendies", { column: 5, row: 99, columns: 8, rows: 5 })).toEqual({ kind: "refused", reasons: ['Region "tendies": from row 99 it may take 1 to 2 rows, not 5.'] })
    expect(moveRegion(HOME_TEMPLATE, "nowhere", { column: 1, row: 9, columns: 4, rows: 1 })).toEqual({
      kind: "refused",
      reasons: [`There is no region "nowhere". The regions are: ${HOME_LAYOUT}.`],
    })
  })

  test("moving a region onto others pushes each down, in their own order from the top, below what already stands there, and leaves the rest where they are", () => {
    const moved = editTemplate(HOME_TEMPLATE, { kind: "move", region: "running", area: { column: 1, row: 1, columns: 12, rows: 1 } }, CATALOGUE)
    expect(moved.kind === "edited" && moved.edit).toEqual({
      kind: "move",
      region: "running",
      area: { column: 1, row: 1, columns: 12, rows: 1 },
      displaced: [
        { region: "tendy", area: { column: 1, row: 2, columns: 4, rows: 1 } },
        { region: "tendies", area: { column: 5, row: 2, columns: 8, rows: 2 } },
        { region: "asks", area: { column: 1, row: 3, columns: 4, rows: 1 } },
      ],
    })
    expect(taken(moveRegion(HOME_TEMPLATE, "tendy", { column: 1, row: 2, columns: 4, rows: 1 })).regions.map((region) => [region.id, region.area.row])).toEqual([["tendy", 2], ["tendies", 1], ["asks", 3], ["running", 4]])
  })

  test("a push that would take a region past the grid's last row is refused naming it", () => {
    expect(moveRegion(HOME_TEMPLATE, "running", { column: 1, row: 1, columns: 12, rows: 100 })).toEqual({ kind: "refused", reasons: ['Region "tendy": row must be a whole number from 1 to 100.', 'Region "tendies": row must be a whole number from 1 to 100.', 'Region "asks": row must be a whole number from 1 to 100.'] })
  })

  test("removing a region drops it; removing one that is not there is refused", () => {
    const removed = taken(editTemplate(HOME_TEMPLATE, { kind: "remove", region: "running" }, CATALOGUE))
    expect(removed.regions.map((region) => region.id)).not.toContain("running")
    expect(editTemplate(HOME_TEMPLATE, { kind: "remove", region: "running-twice" }, CATALOGUE).kind).toBe("refused")
  })
})

describe("one edit, as a proposal carries it", () => {
  const placed = { ...sidebar, area: { column: 9, row: 3, columns: 4, rows: 1 } }

  test("an add, a move and a remove each answer the edit as stored and the template after it", () => {
    const added = editTemplate(HOME_TEMPLATE, { kind: "add", region: placed }, CATALOGUE)
    expect(added).toEqual({ kind: "edited", edit: { kind: "add", region: placed }, template: { ...HOME_TEMPLATE, regions: [...HOME_TEMPLATE.regions, placed] } })
    const moved = editTemplate(HOME_TEMPLATE, { kind: "move", region: "running", area: { column: 1, row: 4, columns: 8, rows: 1 } }, CATALOGUE)
    expect(moved.kind === "edited" && moved.edit).toEqual({ kind: "move", region: "running", area: { column: 1, row: 4, columns: 8, rows: 1 }, displaced: [] })
    const removed = editTemplate(HOME_TEMPLATE, { kind: "remove", region: "running" }, CATALOGUE)
    expect(removed.kind === "edited" && removed.template.regions.map((region) => region.id)).toEqual(["tendy", "tendies", "asks"])
  })

  test("an edit that is none of add, move or remove, or carries a field it does not take, is refused by name", () => {
    expect(editTemplate(HOME_TEMPLATE, { kind: "paint", region: "tendy" }, CATALOGUE)).toEqual({ kind: "refused", reasons: ["An edit is one of: add, move, remove."] })
    expect(editTemplate(HOME_TEMPLATE, { kind: "remove", region: "tendy", why: "tidy" }, CATALOGUE)).toEqual({
      kind: "refused",
      reasons: ['The remove edit has "why", which it does not take. It takes: kind, region.'],
    })
    expect(editTemplate(HOME_TEMPLATE, { kind: "move", region: 3, area: placed.area }, CATALOGUE)).toEqual({ kind: "refused", reasons: ["The move edit must name a region."] })
  })

  test("an edit is refused for what the template refuses: a region that is gone, an overlap, an unknown component", () => {
    expect(editTemplate(HOME_TEMPLATE, { kind: "remove", region: "sidebar" }, CATALOGUE)).toEqual({
      kind: "refused",
      reasons: [`There is no region "sidebar". The regions are: ${HOME_LAYOUT}.`],
    })
    expect(editTemplate(HOME_TEMPLATE, { kind: "add", region: sidebar }, CATALOGUE).kind).toBe("refused")
    expect(editTemplate(HOME_TEMPLATE, { kind: "add", region: { ...placed, component: "sidebar" } }, CATALOGUE)).toEqual({
      kind: "refused",
      reasons: [`Region "sidebar": "sidebar" is not a component. The components are: ${Object.keys(COMPONENTS).sort().join(", ")}.`],
    })
  })
})

describe("how much a template takes", () => {
  const cell = (index: number) => ({
    id: `cell-${index}`,
    title: null,
    area: { column: (index % 12) + 1, row: Math.floor(index / 12) + 1, columns: 1, rows: 1 },
    component: "tendies",
    source: { name: "garden.tendies", params: { garden: "home" } },
  })
  const cells = (count: number) => ({ id: "cells", regions: Array.from({ length: count }, (_, index) => cell(index)) })
  const longParams = (count: number) => Array.from({ length: count }, (_, index) => `p${index}`)
  const wide = (params: readonly string[]) => sourcesOnly({ ...SOURCES, "wide.list": { shape: "list" as const, params } })
  const listing = (params: Record<string, string>) => ({ ...sidebar, component: "bound-list", source: { name: "wide.list", params } })
  const filled = (names: readonly string[], value: string) => Object.fromEntries(names.map((name) => [name, value]))

  test("a template holds 48 regions, and one more is refused", () => {
    expect(parsed(cells(48)).regions).toHaveLength(48)
    expect(refusals(cells(49))).toEqual(["A template holds at most 48 regions, not 49. Remove one first."])
    expect(addRegion(parsed(cells(48)), { ...sidebar, area: { column: 1, row: 9, columns: 1, rows: 1 } }, CATALOGUE)).toEqual({
      kind: "refused",
      reasons: ["A template holds at most 48 regions, not 49. Remove one first."],
    })
  })

  test("a region's id takes 64 characters and no more", () => {
    expect(parsed(lone({ ...sidebar, id: "i".repeat(64) })).regions[0]!.id).toHaveLength(64)
    expect(refusals(lone({ ...sidebar, id: "i".repeat(65) }))).toEqual(["Region 1: an id is at most 64 characters, not 65. Use a shorter one."])
  })

  test("a title takes 120 characters and no more", () => {
    expect(parsed(lone({ ...sidebar, title: "t".repeat(120) })).regions[0]!.title).toHaveLength(120)
    expect(refusals(lone({ ...sidebar, title: "t".repeat(121) }))).toEqual(['Region "sidebar": a title is at most 120 characters, not 121. Use a shorter one.'])
  })

  test("a source's name takes 128 characters and no more", () => {
    const named = (name: string) => lone({ ...sidebar, component: "bound-list", source: { name, params: {} } })
    expect(addedOneByOne(named("s".repeat(128)), sourcesOnly({ ...SOURCES, ["s".repeat(128)]: { shape: "list", params: [] } })).kind).toBe("template")
    expect(refusals(named("s".repeat(129)))).toEqual(['Region "sidebar": a source\'s name is at most 128 characters, not 129. Use a shorter one.'])
  })

  test("a source is given 8 parameters and no more", () => {
    expect(addedOneByOne(lone(listing(filled(longParams(8), "x"))), wide(longParams(8))).kind).toBe("template")
    expect(addedOneByOne(lone(listing(filled(longParams(9), "x"))), wide(longParams(9)))).toEqual({
      kind: "refused",
      reasons: ['Region "sidebar": a source takes at most 8 parameters, not 9. Remove some.'],
    })
  })

  test("a parameter's name and its value each take 256 characters and no more", () => {
    const key = (length: number) => "k".repeat(length)
    expect(addedOneByOne(lone(listing({ [key(256)]: "x" })), wide([key(256)])).kind).toBe("template")
    expect(addedOneByOne(lone(listing({ [key(257)]: "x" })), wide([key(257)]))).toEqual({
      kind: "refused",
      reasons: ['Region "sidebar": a parameter\'s name is at most 256 characters, not 257. Use a shorter one.'],
    })
    expect(addedOneByOne(lone(listing({ repo: "v".repeat(256) })), wide(["repo"])).kind).toBe("template")
    expect(addedOneByOne(lone(listing({ repo: "v".repeat(257) })), wide(["repo"]))).toEqual({
      kind: "refused",
      reasons: ['Region "sidebar": the value of "repo" is at most 256 characters, not 257. Use a shorter one.'],
    })
  })

  test("an added region is held to the same limits", () => {
    expect(editTemplate(HOME_TEMPLATE, { kind: "add", region: { ...sidebar, area: { column: 9, row: 3, columns: 4, rows: 1 }, title: "t".repeat(121) } }, CATALOGUE)).toEqual({
      kind: "refused",
      reasons: ['Region "sidebar": a title is at most 120 characters, not 121. Use a shorter one.'],
    })
  })
})

describe("an edit to a template holding a region whose source is gone", () => {
  const stale: Region = { id: "pulls", title: null, area: { column: 1, row: 6, columns: 12, rows: 1 }, component: "bound-list", source: { name: "gone.list", params: {} } }
  const holding: Template = { ...HOME_TEMPLATE, regions: [...HOME_TEMPLATE.regions, stale] }
  const placed = { ...sidebar, area: { column: 9, row: 3, columns: 4, rows: 1 } }

  test("adds and moves another region, and removes any", () => {
    expect(editTemplate(holding, { kind: "add", region: placed }, CATALOGUE)).toEqual({ kind: "edited", edit: { kind: "add", region: placed }, template: { ...holding, regions: [...holding.regions, placed] } })
    expect(editTemplate(holding, { kind: "move", region: "running", area: { column: 1, row: 4, columns: 8, rows: 1 } }, CATALOGUE).kind).toBe("edited")
    expect(editTemplate(holding, { kind: "move", region: "pulls", area: { column: 1, row: 7, columns: 12, rows: 1 } }, CATALOGUE).kind).toBe("edited")
    expect(editTemplate(holding, { kind: "remove", region: "pulls" }, CATALOGUE).kind).toBe("edited")
  })

  test("pushes it down like any region when a move lands on it, and still refuses a new region bound to the gone source", () => {
    const moved = editTemplate(holding, { kind: "move", region: "running", area: { column: 1, row: 6, columns: 8, rows: 1 } }, CATALOGUE)
    expect(moved.kind === "edited" && moved.edit).toEqual({ kind: "move", region: "running", area: { column: 1, row: 6, columns: 8, rows: 1 }, displaced: [{ region: "pulls", area: { column: 1, row: 7, columns: 12, rows: 1 } }] })
    expect(editTemplate(holding, { kind: "add", region: { ...stale, id: "again", area: { column: 1, row: 8, columns: 12, rows: 1 } } }, CATALOGUE)).toEqual({
      kind: "refused",
      reasons: [`Region "again": "gone.list" is not a source. The sources are: ${Object.keys(SOURCES).sort().join(", ")}.`],
    })
  })
})

describe("a source that takes no parameters", () => {
  const bare = sourcesOnly({ ...SOURCES, "garden.tendies": { shape: "tendies" as const, params: [] } })
  const tendies = { id: "tendies", title: null, area: { column: 1, row: 1, columns: 4, rows: 1 }, component: "tendies", source: { name: "garden.tendies", params: {} } }

  test("is bound with no parameters, and one given a parameter is told it takes none", () => {
    expect(addedOneByOne(lone(tendies), bare).kind).toBe("template")
    expect(addedOneByOne(lone({ ...tendies, source: { name: "garden.tendies", params: { garden: "home" } } }), bare)).toEqual({
      kind: "refused",
      reasons: ['Region "tendies": garden.tendies takes no parameters. Not taken: garden.'],
    })
  })
})

describe("a whole template parsed at once", () => {
  const whole = (input: Built) => parseTemplate(input as unknown as Template, CATALOGUE, "board")
  const spot = (id: string, row: number): Region => ({ ...sidebar, id, area: { column: 1, row, columns: 3, rows: 1 } })

  test("takes what adding its regions one at a time takes, and answers the same template", () => {
    expect(whole(JSON.parse(JSON.stringify(HOME_TEMPLATE)))).toEqual(addedOneByOne(HOME_TEMPLATE, CATALOGUE))
    expect(whole(HOME_TEMPLATE)).toEqual({ kind: "template", template: HOME_TEMPLATE })
  })

  test("names the problems of every region in one pass, where adding them one at a time stops at the first", () => {
    const input = { id: "two", regions: [{ ...spot("first", 1), component: "chart" }, { ...spot("second", 5), source: { name: "nowhere", params: {} } }] }
    expect(whole(input)).toEqual({
      kind: "refused",
      reasons: [
        `Region "first": "chart" is not a component. The components are: ${Object.keys(COMPONENTS).sort().join(", ")}.`,
        `Region "second": "nowhere" is not a source. The sources are: ${Object.keys(SOURCES).sort().join(", ")}.`,
      ],
    })
    expect(refusals(input)).toHaveLength(1)
  })

  test("refuses two regions with one id, two that overlap, more than 48, and a field a template does not take", () => {
    expect(whole({ id: "twice", regions: [spot("same", 1), spot("same", 5)] })).toEqual({ kind: "refused", reasons: ['Two regions are called "same".'] })
    expect(whole({ id: "over", regions: [spot("one", 1), spot("two", 1)] })).toEqual({ kind: "refused", reasons: ['Regions "one" and "two" overlap.'] })
    expect(whole({ id: "many", regions: Array.from({ length: 49 }, (_, index) => spot(`r${index}`, index + 1)) })).toEqual({
      kind: "refused",
      reasons: ["A template holds at most 48 regions, not 49. Remove one first."],
    })
    expect(whole({ ...lone(sidebar), colour: "red" } as Built)).toEqual({ kind: "refused", reasons: ['The template has "colour", which it does not take. It takes: id, regions.'] })
  })

  test("refuses a template with no id, or regions that are not a list", () => {
    expect(whole({ id: "", regions: [] })).toEqual({ kind: "refused", reasons: ["A template needs an id."] })
    expect(whole({ id: "flat", regions: "sidebar" } as unknown as Built)).toEqual({ kind: "refused", reasons: ["A template's regions must be a list."] })
  })

  test("keeps only the parameters a source takes, in the order the catalogue names them", () => {
    const shuffled = { ...sidebar, component: "bound-list", source: { name: "github.pulls", params: { which: "open", repo: "acme/billing" } } }
    const read = whole(lone(shuffled))
    const [region] = read.kind === "template" ? read.template.regions : []
    expect(region !== undefined && bindsSource(region) && Object.keys(region.source.params)).toEqual(["repo", "which"])
  })
})

describe("a region that shows a component a toolkit declared", () => {
  const small: readonly Region[] = [{ id: "pulls", title: "Pulls", area: { column: 1, row: 1, columns: 12, rows: 1 }, component: "bound-list", source: { name: "github.pulls", params: { repo: "acme/billing", which: "open" } } }]
  const shows = (id: string, component: string, column: number): Region => ({ id, title: null, area: { column, row: 1, columns: 6, rows: 1 }, component: component as ComponentId })
  const DECLARED: Catalogue = { sources: SOURCES, components: declaring({ "pr.small": small, "pr.desk": [shows("left", "pr.small", 1)], "review.wall": [shows("right", "pr.small", 7)] }) }

  test("is named <toolkit>.<name>, carries no source, and is kept as that name and nothing more", () => {
    const template = taken(addedOneByOne(lone(shows("pulls", "pr.small", 1)), DECLARED))
    expect(template.regions).toEqual([shows("pulls", "pr.small", 1)])
    expect(parseTemplate(JSON.parse(JSON.stringify(template)), DECLARED, "board")).toEqual({ kind: "template", template })
  })

  test("a name no loaded toolkit declares is refused, naming the declared ones, closest first", () => {
    expect(refusalsIn(lone(shows("pulls", "pr.smal", 1)), DECLARED)).toEqual(['Region "pulls": no loaded toolkit declares the component "pr.smal": the components declared are pr.small, pr.desk, review.wall.'])
  })

  test("a source given to it is refused, since its regions bind their own", () => {
    expect(refusalsIn(lone({ ...shows("pulls", "pr.small", 1), source: { name: "github.pulls", params: { repo: "r", which: "w" } } }), DECLARED)).toEqual([
      'Region "pulls": pr.small is a component a toolkit declares, and its regions bind their own sources: give it no source.',
    ])
  })

  test("is held to the grid like any region", () => {
    expect(refusalsIn({ id: "two", regions: [shows("a", "pr.small", 1), shows("b", "pr.desk", 4)] }, DECLARED)).toEqual(['Regions "a" and "b" overlap.', 'The regions are: "a" (column 1, row 1, columns 6, rows 1).'])
  })

  test("its title and its place on the grid are held as any region's, both named in one pass", () => {
    const off = { ...shows("pulls", "pr.small", 1), title: 5, area: { column: "1", row: 1, columns: 6, rows: 1 } }
    expect(parseTemplate(lone(off) as unknown as Template, DECLARED, "board")).toEqual({
      kind: "refused",
      reasons: ['Region "pulls": its title is written as words or null, not 5.', 'Region "pulls": its area\'s column is written as a number, not a string.'],
    })
  })

  test("a source bound inside it, or inside a component it shows, that the board's toolkits do not publish is refused in the words a region of the board gets", () => {
    const carried: Catalogue = { ...DECLARED, sources: { "garden.tendies": SOURCES["garden.tendies"]! } }
    expect(refusalsIn(lone(shows("pulls", "pr.small", 1)), carried)).toEqual(['Region "pulls": pr.small\'s region "pulls": "github.pulls" is not a source. The sources are: garden.tendies.'])
    expect(refusalsIn(lone(shows("desk", "pr.desk", 1)), carried)).toEqual(['Region "desk": pr.desk\'s region "left": pr.small\'s region "pulls": "github.pulls" is not a source. The sources are: garden.tendies.'])
  })

  test("a component Tend draws reads and is refused exactly as before", () => {
    expect(addedOneByOne(lone(sidebar), DECLARED)).toEqual(addedOneByOne(lone(sidebar), CATALOGUE))
    const [reason] = refusalsIn(lone({ ...sidebar, component: "gardens-lst" }), DECLARED)
    expect(reason).toBe(`Region "sidebar": "gardens-lst" is not a component. The components are: ${Object.keys(COMPONENTS).sort().join(", ")}.`)
  })
})

const at = (column: number) => ({ column, row: 1, columns: 1, rows: 1 })
const bound = (count: number): readonly Region[] => Array.from({ length: count }, (_, index) => ({ ...sidebar, id: `b${index}`, area: at(index + 1) }))
const showing = (...ids: string[]): readonly Region[] => ids.map((id, index) => ({ id: `r${index}`, title: null, area: at(index + 1), component: id as ComponentId }))
const named = (id: string): ComponentId => id as ComponentId

describe("how deep components show one another", () => {
  test("two components may show the same small one, and three deep is the most", () => {
    const components = declaring({ "a.one": showing("a.two"), "a.two": showing("a.three"), "a.three": [], "b.other": showing("a.three") })
    expect(["a.one", "a.two", "b.other"].map((id) => componentRefusal(components, named(id)))).toEqual([null, null, null])
  })

  test("a component that shows itself, straight or through another, is named with the chain that closes", () => {
    expect([componentRefusal(declaring({ "a.loop": showing("a.loop") }), named("a.loop")), componentRefusal(declaring({ "a.one": showing("b.two"), "b.two": showing("a.one") }), named("a.one"))]).toEqual([
      "the component a.loop shows itself: a.loop shows a.loop",
      "the component a.one shows itself: a.one shows b.two shows a.one",
    ])
  })

  test("a fourth component deep is refused, naming the chain and the most", () => {
    const deep = declaring({ "a.one": showing("a.two"), "a.two": showing("a.three"), "a.three": showing("a.four"), "a.four": [] })
    expect(componentRefusal(deep, named("a.one"))).toBe("the component a.one nests 4 components deep: a.one shows a.two shows a.three shows a.four, and a component shows others at most 3 deep, counting itself")
  })

  test("the walk reads every region a component shows, not only its first", () => {
    const components = declaring({ "a.one": [...bound(1), ...showing("a.fine", "a.loop").map((region, index) => ({ ...region, id: `s${index}`, area: at(index + 2) }))], "a.fine": [], "a.loop": showing("a.loop") })
    expect(componentRefusal(components, named("a.one"))).toBe("the component a.one shows itself: a.one shows a.loop shows a.loop")
  })
})

describe("how many regions a component and a board draw", () => {
  const seven: ComponentCatalogue = declaring({ "a.seven": bound(7) })
  const wide = (extra: number): ComponentCatalogue => ({ ...seven, ...declaring({ "a.wide": [...showing(...Array.from({ length: 6 }, () => "a.seven")), ...bound(extra).map((region, index) => ({ ...region, area: at(index + 7) }))] }) })

  test("a component counts each of its regions and every region inside the components they show, at every depth", () => {
    expect(expansionOf(wide(1), named("a.wide"))).toEqual({ kind: "expands", regions: 49, deepest: [named("a.wide"), named("a.seven")] })
  })

  test("a component that draws 48 regions loads, and one that draws 49 is refused, naming its count and the most", () => {
    expect([componentRefusal(wide(0), named("a.wide")), componentRefusal(wide(1), named("a.wide"))]).toEqual([
      null,
      "the component a.wide draws 49 regions, counting those inside the components it shows, and a component draws at most 48",
    ])
  })

  test("a board draws at most 96 regions in all: an add past that is refused with the count it would reach", () => {
    const catalogue: Catalogue = { sources: SOURCES, components: declaring({ "a.big": bound(47) }) }
    const big = (id: string, row: number): Region => ({ id, title: null, area: { column: 1, row, columns: 12, rows: 1 }, component: named("a.big") })
    const full = taken(addedOneByOne({ id: "full", regions: [big("one", 1), big("two", 2)] }, catalogue))
    expect(addRegion(full, { ...sidebar, area: { column: 1, row: 3, columns: 3, rows: 1 } }, catalogue)).toEqual({
      kind: "refused",
      reasons: ["A board draws at most 96 regions, counting those inside the components it shows, not 97. Remove one first."],
    })
  })

  test("on a board drawn in reading order, the region that passes 96 is in trouble in words, and the ones after it that still fit are drawn", () => {
    const components: ComponentCatalogue = declaring({ "a.big": bound(40), "a.loop": showing("a.loop") })
    const row = (id: string, at: number, component: string): Region => ({ id, title: null, area: { column: 1, row: at, columns: 12, rows: 1 }, component: named(component) })
    const regions = [row("three", 3, "a.big"), { ...sidebar, area: { column: 1, row: 4, columns: 3, rows: 1 } }, row("one", 1, "a.big"), row("two", 2, "a.big"), row("loop", 5, "a.loop")]
    const drawn = expandedBoard(regions, components)
    expect([drawn.count, drawn.regions.map(({ region, why }) => [region.id, why])]).toEqual([
      125,
      [
        ["one", null],
        ["two", null],
        ["three", "the board draws 123 regions by this one, counting those inside the components it shows, and a board draws at most 96."],
        ["sidebar", null],
        ["loop", "the component a.loop shows itself: a.loop shows a.loop."],
      ],
    ])
  })
})

describe("the parameters a component takes", () => {
  const listed: Region = { id: "list", title: null, area: { column: 1, row: 1, columns: 12, rows: 1 }, component: "bound-list", source: { name: "github.pulls", params: { repo: "acme/billing", which: "{which}" } } }
  const giving = (id: string, component: string, column: number, params: Record<string, string> | null): Region => {
    const placed = { id, title: null, area: { column, row: 1, columns: 6, rows: 1 }, component: component as ComponentId }
    return (params === null ? placed : { ...placed, params }) as Region
  }
  const TAKING: Catalogue = {
    sources: SOURCES,
    components: {
      "pr.pulls": { params: ["which"], regions: [listed] },
      "pr.plain": { params: [], regions: [{ ...listed, source: { name: "github.pulls", params: { repo: "acme/billing", which: "open" } } }] },
      "pr.pair": { params: ["which"], regions: [giving("left", "pr.pulls", 1, { which: "{which}" }), giving("right", "pr.pulls", 7, { which: "closed" })] },
    },
  }

  test("a region that shows one gives each parameter, kept in the order the component names them; one that takes none is written as today", () => {
    const template = taken(addedOneByOne({ id: "two", regions: [giving("open", "pr.pulls", 1, { which: "open" }), giving("plain", "pr.plain", 7, null)] }, TAKING))
    expect(template.regions).toEqual([giving("open", "pr.pulls", 1, { which: "open" }), giving("plain", "pr.plain", 7, null)])
    expect(parseTemplate(JSON.parse(JSON.stringify(template)), TAKING, "board")).toEqual({ kind: "template", template })
  })

  test("a parameter not given, or one the component does not take, is refused in the words a source's parameters get", () => {
    expect(refusalsIn(lone(giving("open", "pr.pulls", 1, null)), TAKING)).toEqual(['Region "open": pr.pulls needs which. Missing: which.'])
    expect(refusalsIn(lone(giving("open", "pr.pulls", 1, { which: "open", colour: "red" })), TAKING)).toEqual(['Region "open": pr.pulls needs which. Not taken: colour.'])
    expect(refusalsIn(lone(giving("plain", "pr.plain", 1, { which: "open" })), TAKING)).toEqual(['Region "plain": pr.plain takes no parameters. Not taken: which.'])
    expect(refusalsIn(lone({ ...giving("open", "pr.pulls", 1, null), params: "open" }), TAKING)).toEqual(['Region "open": its params is written as a record of words, as { name: "value" }, not a string.'])
  })

  test("parameters written as anything but a record of words are refused, in one set of words for a component's and a source's, and never read as none", () => {
    const odd: readonly (readonly [unknown, (params: string) => string])[] = [
      [null, (params) => `${params} is written as a record of words, as { name: "value" }, not null`],
      ["open", (params) => `${params} is written as a record of words, as { name: "value" }, not a string`],
      [["open"], (params) => `${params} is written as a record of words, as { name: "value" }, not a list`],
      [{ which: 3 }, (params) => `the value of "which" in ${params} is written as words, not 3`],
    ]
    const plainOdd = (params: unknown) => refusalsIn(lone({ ...giving("plain", "pr.plain", 1, null), params }), TAKING)
    const sourceOdd = (params: unknown) => refusalsIn(lone({ ...listed, source: { name: "github.pulls", params } }), TAKING)
    expect(odd.map(([params]) => [plainOdd(params), sourceOdd(params)])).toEqual(
      odd.map(([, words]) => [[`Region "plain": ${words("its params")}.`], [`Region "list": ${words("its source's params")}.`]]),
    )
  })

  test("on a board, a value written {name} is refused for a source it binds and a component it shows, since only a component passes a parameter on", () => {
    const onBoard = [lone({ ...listed, source: { name: "github.pulls", params: { repo: "acme/billing", which: "{which}" } } }), lone(giving("open", "pr.pulls", 1, { which: "{which}" }))]
    const words = [
      'Region "list": github.pulls is given "{which}" for which, and only a component passes a parameter on: give it the value itself.',
      'Region "open": pr.pulls is given "{which}" for which, and only a component passes a parameter on: give it the value itself.',
    ]
    expect(onBoard.map((board) => refusalsIn(board, TAKING))).toEqual(words.map((one) => [one]))
    expect(onBoard.map((board) => parseTemplate(board as unknown as Template, TAKING, "board"))).toEqual(words.map((one) => ({ kind: "refused", reasons: [one] })))
    expect(onBoard.map((board) => parseTemplate(board as unknown as Template, TAKING, "component").kind)).toEqual(["template", "template"])
  })

  test("a component is given 8 parameters and no more, each name and value 256 characters at most, from the same bounds a source's take", () => {
    const names = Array.from({ length: 9 }, (_, index) => `p${index}`)
    const wide: Catalogue = { ...TAKING, components: { "pr.wide": { params: names, regions: [] } } }
    expect(refusalsIn(lone(giving("wide", "pr.wide", 1, Object.fromEntries(names.map((name) => [name, "x"])))), wide)).toEqual(['Region "wide": a component takes at most 8 parameters, not 9. Remove some.'])
    expect(refusalsIn(lone(giving("open", "pr.pulls", 1, { which: "v".repeat(257) })), TAKING)).toEqual(['Region "open": the value of "which" is at most 256 characters, not 257. Use a shorter one.'])
  })

  test("inside a component, a value written {name} takes the component's parameter, and one naming a parameter it does not declare is refused, naming the component and the region", () => {
    expect(["pr.pulls", "pr.plain", "pr.pair"].map((id) => componentRefusal(TAKING.components, id as ComponentId))).toEqual([null, null, null])
    const strays = { ...TAKING.components, "pr.stray": { params: ["state"], regions: [listed] }, "pr.bare": { params: [], regions: [giving("inner", "pr.pulls", 1, { which: "{which}" })] } }
    expect([componentRefusal(strays, "pr.stray" as ComponentId), componentRefusal(strays, "pr.bare" as ComponentId)]).toEqual([
      'the component pr.stray\'s region "list" takes the parameter which with "{which}", and pr.stray declares only state',
      'the component pr.bare\'s region "inner" takes the parameter which with "{which}", and pr.bare declares none',
    ])
  })

  test("a component declares at most 8 parameters, each named in at most 256 characters, once each", () => {
    expect(paramsRefusal(["which", "state"])).toBeNull()
    expect(paramsRefusal(Array.from({ length: 9 }, (_, index) => `p${index}`))).toBe("takes at most 8 parameters, not 9: remove some")
    expect(paramsRefusal(["k".repeat(257)])).toBe("names a parameter in at most 256 characters, not 257: use a shorter one")
    expect(paramsRefusal(["which", "which"])).toBe('names the parameter "which" twice')
    expect(paramsRefusal(["", "{which}"])).toBe('names a parameter with "", and a parameter is a word with no braces')
  })

  test("what a region gives is what the regions inside take, a value of its own staying as it is", () => {
    expect(givenTo({ repo: "acme/billing", which: "{which}", state: "{state}" }, { which: "open" })).toEqual({ repo: "acme/billing", which: "open", state: "{state}" })
  })
})
