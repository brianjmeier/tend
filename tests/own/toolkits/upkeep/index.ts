import { defineToolkit, refused } from "tend"

import { HERE_SAYS, REPORT_SAYS, REPORTS_FROM } from "./words"

const MINUTE = 60_000

export default defineToolkit({
  id: "upkeep",
  name: "Upkeep",
  settings: [],
  secrets: [],
  tools: {
    report: {
      says: REPORT_SAYS,
      input: { title: "string", tried: "string", happened: "string", expected: "string", evidence: { type: "array", items: "string" } },
      onlyReads: false,
      call: async () => refused("invalid", "not built yet"),
    },
    here: { says: HERE_SAYS, input: { since: "number" }, onlyReads: true, call: async () => refused("invalid", "not built yet") },
  },
  listens: [],
  publishes: {
    reports: { shape: "list", every: MINUTE, read: async () => ({ from: REPORTS_FROM, groups: [], items: [] }) },
  },
  base: true,
  supervises: null,
  parts: {},
  skills: [],
  components: {
    reports: [{ id: "reports", title: REPORTS_FROM, area: { column: 1, row: 1, columns: 12, rows: 1 }, component: "bound-list", source: { name: "upkeep.reports", params: {} } }],
  },
  ended: async () => {},
})
