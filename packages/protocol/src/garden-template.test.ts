import { describe, expect, test } from "bun:test"

import { CATALOGUE, HOME_TEMPLATE } from "../test-support/garden-boards"
import { addRegion, COMPONENTS, editTemplate, moveRegion, parseTemplate, removeRegion, sourceKey, type Region, type Template } from "./garden-template"

const parsed = (input: unknown): Template => {
  const outcome = parseTemplate(input, CATALOGUE)
  if (outcome.kind === "refused") throw new Error(outcome.reasons.join("\n"))
  return outcome.template
}

const refusals = (input: unknown): readonly string[] => {
  const outcome = parseTemplate(input, CATALOGUE)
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

const lone = (region: unknown) => ({ id: "lone", regions: [region] })
const addTo = (template: Template, region: unknown) => ({ ...template, regions: [...template.regions, region] })

describe("parsing a template", () => {
  test("Home's template survives a trip through JSON unchanged", () => {
    expect(parsed(JSON.parse(JSON.stringify(HOME_TEMPLATE)))).toEqual(HOME_TEMPLATE)
  })

  test("an unknown component is refused with every component's name", () => {
    const [reason] = refusals(lone({ ...sidebar, component: "gardens-lst" }))
    expect(reason).toBe(`Region "sidebar": "gardens-lst" is not a component. The components are: ${Object.keys(COMPONENTS).sort().join(", ")}.`)
  })

  test("an unknown source is refused with the names of the sources this catalogue registers", () => {
    const [reason] = refusals(lone({ ...sidebar, source: { name: "github.pull", params: { repo: "acme/billing" } } }))
    expect(reason).toBe(`Region "sidebar": "github.pull" is not a source. The sources are: ${Object.keys(CATALOGUE).sort().join(", ")}.`)
  })

  test("the sources are whatever the caller registers: a name the catalogue lacks is refused, one it adds is taken", () => {
    const pulls = { ...sidebar, component: "bound-list", source: { name: "gitlab.merges", params: { project: "acme" } } }
    expect(parseTemplate(lone(pulls), CATALOGUE).kind).toBe("refused")
    expect(parseTemplate(lone(pulls), { ...CATALOGUE, "gitlab.merges": { shape: "list", params: ["project"] } }).kind).toBe("template")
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
      `Region "sidebar": "nowhere" is not a source. The sources are: ${Object.keys(CATALOGUE).sort().join(", ")}.`,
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

  test("rows are not capped", () => {
    expect(parsed(lone({ ...sidebar, area: { column: 1, row: 40, columns: 12, rows: 30 } })).regions[0]!.area).toEqual({ column: 1, row: 40, columns: 12, rows: 30 })
  })

  test("two regions that cover one cell are refused, naming both", () => {
    expect(refusals(addTo(HOME_TEMPLATE, sidebar))).toEqual(['Regions "tendy" and "sidebar" overlap.', 'Regions "asks" and "sidebar" overlap.', 'Regions "running" and "sidebar" overlap.'])
  })

  test("a field nobody reads is refused by name, on the template, a region, its area and its source", () => {
    expect(refusals({ ...lone(sidebar), layout: "wide" })).toEqual(['The template has "layout", which a template does not take. It takes: id, regions.'])
    expect(refusals(lone({ ...sidebar, colour: "red" }))).toEqual(['Region "sidebar" has "colour", which a region does not take. It takes: id, title, area, component, source.'])
    expect(refusals(lone({ ...sidebar, area: { ...sidebar.area, order: 2 } }))).toEqual(['Region "sidebar": the area has "order", which it does not take. It takes: column, row, columns, rows.'])
    expect(refusals(lone({ ...sidebar, source: { ...sidebar.source, cache: true } }))).toEqual(['Region "sidebar": the source has "cache", which it does not take. It takes: name, params.'])
  })

  test("a missing field is refused by name, never filled in", () => {
    const { title: _title, ...untitled } = sidebar
    expect(refusals(lone(untitled))).toEqual(['Region "sidebar": title must be words or null.'])
    expect(refusals({ regions: [] })).toEqual(["A template needs an id."])
  })

  test("two regions with one id are refused", () => {
    const [first] = HOME_TEMPLATE.regions
    expect(refusals({ id: "twice", regions: [first, { ...first, area: { column: 1, row: 9, columns: 1, rows: 1 } }] })).toEqual([`Two regions are called "${first!.id}".`])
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
  const roomy = (template: Template): Template => {
    const outcome = removeRegion(template, "asks")
    if (outcome.kind === "refused") throw new Error(outcome.reasons.join("\n"))
    return outcome.template
  }

  test("adding a region returns a new template holding it, and leaves the old one as it was", () => {
    const outcome = addRegion(HOME_TEMPLATE, { ...sidebar, area: { column: 9, row: 3, columns: 4, rows: 1 } }, CATALOGUE)
    if (outcome.kind === "refused") throw new Error(outcome.reasons.join("\n"))
    expect(outcome.template.regions.map((region) => region.id)).toEqual([...HOME_TEMPLATE.regions.map((region) => region.id), "sidebar"])
    expect(HOME_TEMPLATE.regions.some((region) => region.id === "sidebar")).toBe(false)
  })

  test("adding a region the catalogue does not know, or where another stands, is refused", () => {
    expect(addRegion(HOME_TEMPLATE, { ...sidebar, component: "sidebar" } as unknown as Region, CATALOGUE).kind).toBe("refused")
    expect(addRegion(HOME_TEMPLATE, { ...sidebar, area: { column: 1, row: 1, columns: 1, rows: 1 } }, CATALOGUE)).toEqual({ kind: "refused", reasons: ['Regions "tendy" and "sidebar" overlap.'] })
  })

  test("moving a region changes its area and nothing else", () => {
    const outcome = moveRegion(roomy(HOME_TEMPLATE), "tendy", { column: 1, row: 2, columns: 4, rows: 1 })
    if (outcome.kind === "refused") throw new Error(outcome.reasons.join("\n"))
    const before = HOME_TEMPLATE.regions.find((region) => region.id === "tendy")!
    expect(outcome.template.regions.find((region) => region.id === "tendy")).toEqual({ ...before, area: { column: 1, row: 2, columns: 4, rows: 1 } })
    expect(outcome.template.regions.filter((region) => region.id !== "tendy")).toEqual(roomy(HOME_TEMPLATE).regions.filter((region) => region.id !== "tendy"))
  })

  test("moving a region onto another, off the grid, or one that is not there, is refused", () => {
    expect(moveRegion(HOME_TEMPLATE, "tendy", { column: 1, row: 2, columns: 4, rows: 1 })).toEqual({ kind: "refused", reasons: ['Regions "tendy" and "asks" overlap.'] })
    expect(moveRegion(HOME_TEMPLATE, "tendies", { column: 5, row: 1, columns: 9, rows: 1 })).toEqual({ kind: "refused", reasons: ['Region "tendies": from column 5 it may take 1 to 8 columns, not 9.'] })
    expect(moveRegion(HOME_TEMPLATE, "tendies", { column: 5, row: 1_000_000_000, columns: 8, rows: 1 })).toEqual({ kind: "refused", reasons: ['Region "tendies": row must be a whole number from 1 to 100.'] })
    expect(moveRegion(HOME_TEMPLATE, "tendies", { column: 5, row: 99, columns: 8, rows: 5 })).toEqual({ kind: "refused", reasons: ['Region "tendies": from row 99 it may take 1 to 2 rows, not 5.'] })
    expect(moveRegion(HOME_TEMPLATE, "nowhere", { column: 1, row: 9, columns: 4, rows: 1 })).toEqual({
      kind: "refused",
      reasons: [`There is no region "nowhere". The regions are: ${HOME_TEMPLATE.regions.map((region) => region.id).join(", ")}.`],
    })
  })

  test("removing a region drops it; removing one that is not there is refused", () => {
    const outcome = removeRegion(HOME_TEMPLATE, "running")
    if (outcome.kind === "refused") throw new Error(outcome.reasons.join("\n"))
    expect(outcome.template.regions.map((region) => region.id)).not.toContain("running")
    expect(removeRegion(HOME_TEMPLATE, "running-twice").kind).toBe("refused")
  })
})

describe("one edit, as a proposal carries it", () => {
  const placed = { ...sidebar, area: { column: 9, row: 3, columns: 4, rows: 1 } }

  test("an add, a move and a remove each answer the edit as stored and the template after it", () => {
    const added = editTemplate(HOME_TEMPLATE, { kind: "add", region: placed }, CATALOGUE)
    expect(added).toEqual({ kind: "edited", edit: { kind: "add", region: placed }, template: { ...HOME_TEMPLATE, regions: [...HOME_TEMPLATE.regions, placed] } })
    const moved = editTemplate(HOME_TEMPLATE, { kind: "move", region: "running", area: { column: 1, row: 4, columns: 8, rows: 1 } }, CATALOGUE)
    expect(moved.kind === "edited" && moved.edit).toEqual({ kind: "move", region: "running", area: { column: 1, row: 4, columns: 8, rows: 1 } })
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
      reasons: [`There is no region "sidebar". The regions are: ${HOME_TEMPLATE.regions.map((region) => region.id).join(", ")}.`],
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
  const wide = (params: readonly string[]) => ({ ...CATALOGUE, "wide.list": { shape: "list" as const, params } })
  const listing = (params: Record<string, string>) => ({ ...sidebar, component: "bound-list", source: { name: "wide.list", params } })
  const filled = (names: readonly string[], value: string) => Object.fromEntries(names.map((name) => [name, value]))

  test("a template holds 48 regions, and one more is refused, whether parsed or added", () => {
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
    expect(parseTemplate(named("s".repeat(128)), { ...CATALOGUE, ["s".repeat(128)]: { shape: "list", params: [] } }).kind).toBe("template")
    expect(refusals(named("s".repeat(129)))).toEqual(['Region "sidebar": a source\'s name is at most 128 characters, not 129. Use a shorter one.'])
  })

  test("a source is given 8 parameters and no more", () => {
    expect(parseTemplate(lone(listing(filled(longParams(8), "x"))), wide(longParams(8))).kind).toBe("template")
    expect(parseTemplate(lone(listing(filled(longParams(9), "x"))), wide(longParams(9)))).toEqual({
      kind: "refused",
      reasons: ['Region "sidebar": a source takes at most 8 parameters, not 9. Remove some.'],
    })
  })

  test("a parameter's name and its value each take 256 characters and no more", () => {
    const key = (length: number) => "k".repeat(length)
    expect(parseTemplate(lone(listing({ [key(256)]: "x" })), wide([key(256)])).kind).toBe("template")
    expect(parseTemplate(lone(listing({ [key(257)]: "x" })), wide([key(257)]))).toEqual({
      kind: "refused",
      reasons: ['Region "sidebar": a parameter\'s name is at most 256 characters, not 257. Use a shorter one.'],
    })
    expect(parseTemplate(lone(listing({ repo: "v".repeat(256) })), wide(["repo"])).kind).toBe("template")
    expect(parseTemplate(lone(listing({ repo: "v".repeat(257) })), wide(["repo"]))).toEqual({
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

  test("still refuses a move onto another region and a new region bound to the gone source", () => {
    expect(editTemplate(holding, { kind: "move", region: "running", area: { column: 1, row: 6, columns: 8, rows: 1 } }, CATALOGUE)).toEqual({ kind: "refused", reasons: ['Regions "running" and "pulls" overlap.'] })
    expect(editTemplate(holding, { kind: "add", region: { ...stale, id: "again", area: { column: 1, row: 8, columns: 12, rows: 1 } } }, CATALOGUE)).toEqual({
      kind: "refused",
      reasons: [`Region "again": "gone.list" is not a source. The sources are: ${Object.keys(CATALOGUE).sort().join(", ")}.`],
    })
  })
})

describe("a source that takes no parameters", () => {
  const bare = { ...CATALOGUE, "garden.tendies": { shape: "tendies" as const, params: [] } }
  const tendies = { id: "tendies", title: null, area: { column: 1, row: 1, columns: 4, rows: 1 }, component: "tendies", source: { name: "garden.tendies", params: {} } }

  test("is bound with no parameters, and one given a parameter is told it takes none", () => {
    expect(parseTemplate(lone(tendies), bare).kind).toBe("template")
    expect(parseTemplate(lone({ ...tendies, source: { name: "garden.tendies", params: { garden: "home" } } }), bare)).toEqual({
      kind: "refused",
      reasons: ['Region "tendies": garden.tendies takes no parameters. Not taken: garden.'],
    })
  })
})
