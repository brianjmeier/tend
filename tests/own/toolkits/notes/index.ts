import { defineToolkit } from "tend"

const MINUTE = 60_000

const at = (row: number) => ({ column: 1, row, columns: 12, rows: 1 })

export default defineToolkit({
  id: "notes",
  name: "Notes",
  settings: [],
  secrets: [],
  tools: {},
  listens: [],
  publishes: {
    kept: {
      shape: "list",
      every: MINUTE,
      params: ["kind"],
      read: async (tend, params) => ({ from: "notes", groups: [{ name: "notes", waits: false }], items: [{ id: `${tend.caller.garden}:${params.kind}`, title: `${params.kind} in ${tend.caller.garden}`, end: "", word: null, tone: "plain", group: "notes", tags: [], progress: null }] }),
    },
  },
  base: false,
  supervises: null,
  parts: {},
  skills: [],
  components: {
    kind: { params: ["kind"], regions: [{ id: "list", title: null, area: at(1), component: "bound-list", source: { name: "notes.kept", params: { kind: "{kind}" } } }] },
    desk: [
      { id: "todo", title: "To do", area: at(1), component: "notes.kind", params: { kind: "todo" } },
      { id: "done", title: "Done", area: at(2), component: "notes.kind", params: { kind: "done" } },
    ],
  },
  ended: async () => {},
})
