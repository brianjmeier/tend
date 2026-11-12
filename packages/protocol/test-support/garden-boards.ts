import type { SourceCatalogue, Template } from "../src/garden-template"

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
