import type { Template } from "./template"

export const HOME_GARDEN = "home"

export const HOME_TEMPLATE: Template = {
  id: "home",
  regions: [
    {
      id: "tendy",
      title: null,
      area: { columns: 4, rows: 1, order: 0 },
      component: "tendy-header",
      source: { name: "garden.tendy", params: { garden: HOME_GARDEN } },
    },
    {
      id: "gardens",
      title: "Gardens",
      area: { columns: 8, rows: 2, order: 1 },
      component: "gardens",
      source: { name: "garden.gardens", params: { garden: HOME_GARDEN } },
    },
    {
      id: "asks",
      title: "Needs you",
      area: { columns: 4, rows: 1, order: 2 },
      component: "needs-you",
      source: { name: "garden.asks", params: { garden: HOME_GARDEN } },
    },
    {
      id: "running",
      title: "Always running",
      area: { columns: 8, rows: 1, order: 3 },
      component: "always-running",
      source: { name: "garden.running", params: { garden: HOME_GARDEN } },
    },
  ],
}
