import { describe, expect, test } from "bun:test"

import { addRegion, COMPONENTS, moveRegion, parseTemplate, removeRegion, SOURCES, sourceKey, type Region, type Template } from "./template"
import { HOME_TEMPLATE } from "./templates"

const parsed = (input: unknown): Template => {
  const outcome = parseTemplate(input)
  if (outcome.kind === "refused") throw new Error(outcome.reasons.join("\n"))
  return outcome.template
}

const refusals = (input: unknown): readonly string[] => {
  const outcome = parseTemplate(input)
  if (outcome.kind === "template") throw new Error("the template was taken")
  return outcome.reasons
}

const sidebar: Region = {
  id: "sidebar",
  title: "Gardens",
  area: { columns: 3, rows: 3, order: -1 },
  component: "gardens",
  source: { name: "garden.gardens", params: { garden: "home" } },
}

const withRegion = (region: unknown) => ({ ...HOME_TEMPLATE, regions: [...HOME_TEMPLATE.regions, region] })

describe("parsing a template", () => {
  test("Home's template survives a trip through JSON unchanged", () => {
    expect(parsed(JSON.parse(JSON.stringify(HOME_TEMPLATE)))).toEqual(HOME_TEMPLATE)
  })

  test("an unknown component is refused with every component's name", () => {
    const [reason] = refusals(withRegion({ ...sidebar, component: "gardens-lst" }))
    expect(reason).toContain('"gardens-lst" is not a component')
    for (const name of Object.keys(COMPONENTS)) expect(reason).toContain(name)
  })

  test("an unknown source is refused with every source's name", () => {
    const [reason] = refusals(withRegion({ ...sidebar, source: { name: "github.pull", params: { repo: "acme/billing" } } }))
    expect(reason).toContain('"github.pull" is not a source')
    for (const name of Object.keys(SOURCES)) expect(reason).toContain(name)
  })

  test("a source the component cannot show is refused with the sources it can show", () => {
    const [reason] = refusals(withRegion({ ...sidebar, source: { name: "github.pulls", params: { repo: "acme/billing", which: "open" } } }))
    expect(reason).toBe('Region "sidebar": gardens cannot show github.pulls. Sources it can show: garden.gardens.')
  })

  test("a source missing a parameter, or given one it does not take, is refused naming the parameters it takes", () => {
    const [missing] = refusals(withRegion({ ...sidebar, source: { name: "garden.gardens", params: {} } }))
    expect(missing).toBe('Region "sidebar": garden.gardens needs garden. Missing: garden.')
    const [extra] = refusals(withRegion({ ...sidebar, source: { name: "garden.gardens", params: { garden: "home", colour: "red" } } }))
    expect(extra).toBe('Region "sidebar": garden.gardens needs garden. Not taken: colour.')
  })

  test("an area outside the 12-column grid is refused", () => {
    const [wide] = refusals(withRegion({ ...sidebar, area: { columns: 13, rows: 1, order: 0 } }))
    expect(wide).toBe('Region "sidebar": columns must be a whole number from 1 to 12.')
    const [flat] = refusals(withRegion({ ...sidebar, area: { columns: 3, rows: 0, order: 0 } }))
    expect(flat).toBe('Region "sidebar": rows must be a whole number from 1 to 12.')
  })

  test("a missing field is refused by name, never filled in", () => {
    const { title: _title, ...untitled } = sidebar
    expect(refusals(withRegion(untitled))).toEqual(['Region "sidebar": title must be words or null.'])
    expect(refusals({ regions: [] })).toEqual(["A template needs an id."])
  })

  test("two regions with one id are refused", () => {
    const [first] = HOME_TEMPLATE.regions
    expect(refusals(withRegion(first))).toEqual([`Two regions are called "${first!.id}".`])
  })

  test("a source's key names it and its parameters in a fixed order", () => {
    expect(sourceKey({ name: "github.pulls", params: { which: "open", repo: "acme/billing" } })).toBe("github.pulls repo=acme/billing which=open")
  })
})

describe("editing a template", () => {
  test("adding a region returns a new template holding it, and leaves the old one as it was", () => {
    const outcome = addRegion(HOME_TEMPLATE, sidebar)
    if (outcome.kind === "refused") throw new Error(outcome.reasons.join("\n"))
    expect(outcome.template.regions.map((region) => region.id)).toEqual([...HOME_TEMPLATE.regions.map((region) => region.id), "sidebar"])
    expect(HOME_TEMPLATE.regions.some((region) => region.id === "sidebar")).toBe(false)
  })

  test("adding a region the catalogue does not know is refused", () => {
    const outcome = addRegion(HOME_TEMPLATE, { ...sidebar, component: "sidebar" } as unknown as Region)
    expect(outcome.kind).toBe("refused")
  })

  test("adding a region under an id already used is refused", () => {
    const outcome = addRegion(HOME_TEMPLATE, { ...sidebar, id: HOME_TEMPLATE.regions[0]!.id })
    expect(outcome).toEqual({ kind: "refused", reasons: [`Two regions are called "${HOME_TEMPLATE.regions[0]!.id}".`] })
  })

  test("moving a region changes its area and nothing else", () => {
    const outcome = moveRegion(HOME_TEMPLATE, "gardens", { columns: 6, rows: 3, order: 4 })
    if (outcome.kind === "refused") throw new Error(outcome.reasons.join("\n"))
    const moved = outcome.template.regions.find((region) => region.id === "gardens")!
    const before = HOME_TEMPLATE.regions.find((region) => region.id === "gardens")!
    expect(moved).toEqual({ ...before, area: { columns: 6, rows: 3, order: 4 } })
    expect(outcome.template.regions.filter((region) => region.id !== "gardens")).toEqual(HOME_TEMPLATE.regions.filter((region) => region.id !== "gardens"))
  })

  test("moving a region off the grid, or one that is not there, is refused", () => {
    expect(moveRegion(HOME_TEMPLATE, "gardens", { columns: 0, rows: 1, order: 0 })).toEqual({ kind: "refused", reasons: ['Region "gardens": columns must be a whole number from 1 to 12.'] })
    expect(moveRegion(HOME_TEMPLATE, "nowhere", { columns: 4, rows: 1, order: 0 })).toEqual({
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
