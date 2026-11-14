import { defineTool, findTendy, refused } from "tend"

export default defineTool({
  id: "crew",
  settings: [],
  secrets: [],
  actions: {
    start: {
      says: "Starts a Tendy wearing a role in the caller's garden, with a brief.",
      input: { role: "string", brief: "string" },
      onlyReads: false,
      call: async (tend, input) => tend.start(input.role, input.brief),
    },
    mail: {
      says: "Mails a Tendy in the caller's garden, named by its id or name.",
      input: { to: "string", body: "string" },
      onlyReads: false,
      call: async (tend, input) => {
        const roster = tend.roster()
        const to = findTendy(roster, input.to)
        if (to === null) return refused({ kind: "unknown", closest: roster.entries.map((entry) => entry.name) }, `no Tendy goes by ${input.to}`)
        return tend.mail(to.id, input.body)
      },
    },
  },
  listens: [],
  publishes: {},
  ended: async () => {},
})
