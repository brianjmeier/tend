import { defineTool, findSession, refused } from "tend"

export default defineTool({
  id: "crew",
  settings: [],
  secrets: [],
  actions: {
    start: {
      says: "Starts a Tendy wearing a role in the caller's garden, with a brief.",
      input: { role: "string", brief: "string" },
      onlyReads: false,
      call: async (cx, input) => cx.start(input.role, input.brief),
    },
    mail: {
      says: "Mails a Tendy in the caller's garden, named by its id or callsign.",
      input: { to: "string", body: "string" },
      onlyReads: false,
      call: async (cx, input) => {
        const roster = cx.roster()
        const to = findSession(roster, input.to)
        if (to === null) return refused({ kind: "unknown", closest: roster.entries.map((entry) => entry.callsign) }, `no Tendy goes by ${input.to}`)
        return cx.mail(to.id, input.body)
      },
    },
  },
  ended: async () => {},
})
