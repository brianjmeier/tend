import { own } from "../src/garden-starter-boards"
import { editTemplate, type Edited, type Parsed, type SourceCatalogue, type Template } from "../src/garden-template"

export const CATALOGUE: SourceCatalogue = {
  "garden.tendy": { shape: "tendy", params: ["garden"] },
  "garden.asks": { shape: "asks", params: ["garden"] },
  "garden.running": { shape: "running", params: ["garden"] },
  "garden.tendies": { shape: "tendies", params: ["garden"] },
  "tendy.drawing": { shape: "drawing", params: ["tendy", "drawing"] },
  "github.pulls": { shape: "list", params: ["repo", "which"] },
}

export const HOME_TEMPLATE: Template = {
  id: "home",
  regions: [
    { id: "tendy", title: null, area: { column: 1, row: 1, columns: 4, rows: 1 }, component: "tendy-header", source: { name: "garden.tendy", params: { garden: "home" } } },
    { id: "tendies", title: "Tendies", area: { column: 5, row: 1, columns: 8, rows: 2 }, component: "tendies", source: { name: "garden.tendies", params: { garden: "home" } } },
    { id: "asks", title: "Needs you", area: { column: 1, row: 2, columns: 4, rows: 1 }, component: "needs-you", source: { name: "garden.asks", params: { garden: "home" } } },
    { id: "running", title: "Always running", area: { column: 1, row: 3, columns: 8, rows: 1 }, component: "always-running", source: { name: "garden.running", params: { garden: "home" } } },
  ],
}

export const SAMPLE_BOARDS: { readonly home: Template; readonly garden: Template } = {
  home: {
    id: "home",
    regions: [
      { id: "tendy", title: null, area: { column: 1, row: 1, columns: 12, rows: 1 }, component: "tendy-header", source: own("garden.tendy") },
      { id: "asks", title: "Needs you", area: { column: 1, row: 2, columns: 4, rows: 1 }, component: "needs-you", source: own("garden.asks") },
      { id: "tendies", title: "Tendies", area: { column: 5, row: 2, columns: 8, rows: 1 }, component: "tendies", source: own("garden.tendies") },
      { id: "running", title: "Always running", area: { column: 1, row: 3, columns: 12, rows: 1 }, component: "always-running", source: own("garden.running") },
    ],
  },
  garden: {
    id: "garden",
    regions: [
      { id: "tendy", title: null, area: { column: 1, row: 1, columns: 12, rows: 1 }, component: "tendy-header", source: own("garden.tendy") },
      { id: "asks", title: "Needs you", area: { column: 1, row: 2, columns: 4, rows: 1 }, component: "needs-you", source: own("garden.asks") },
      { id: "tendies", title: "Tendies", area: { column: 5, row: 2, columns: 8, rows: 1 }, component: "tendies", source: own("garden.tendies") },
      { id: "conversation", title: null, area: { column: 1, row: 3, columns: 12, rows: 1 }, component: "conversation", source: own("garden.conversation") },
    ],
  },
}

export const taken = (outcome: Parsed | Edited): Template => {
  if (outcome.kind === "refused") throw new Error(outcome.reasons.join("\n"))
  return outcome.template
}

export const addedOneByOne = (template: { readonly id: string; readonly regions: readonly unknown[] }, catalogue: SourceCatalogue): Parsed =>
  template.regions.reduce<Parsed>((built, region) => {
    if (built.kind === "refused") return built
    const outcome = editTemplate(built.template, { kind: "add", region }, catalogue)
    return outcome.kind === "refused" ? outcome : { kind: "template", template: outcome.template }
  }, { kind: "template", template: { id: template.id, regions: [] } })
