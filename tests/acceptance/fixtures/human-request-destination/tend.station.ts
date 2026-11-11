import { defineStation, local } from "tend"

export default defineStation({ starterBoard: "blank", childRoles: [],
  id: "human-request-destination", title: "Moved requester destination",
  sessionCapabilities: { forSession: () => [{
    resources: ["@action"],
    operations: ["actions.human-request-settlement.result"],
  }] },
  machine: local({ terminal: {
    id: "fixture",
    spawn: () => ({ result: Promise.resolve(crypto.randomUUID()), retire: async () => {} }),
    alive: async () => true,
    kill: async () => {},
    attach: () => ({ argv: ["fixture"] }),
  } }),
})
