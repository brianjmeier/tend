import { defineStation, local } from "tend"
import { tmux } from "tend/terminals"

export default defineStation({
  id: "verify-requester",
  title: "Verification requester",
  machine: local({ terminal: tmux() }),
  actions: {
    ask: {
      description: "Open an isolated verification request.",
      access: "user",
      delegable: true,
      input: { id: "string", goal: "string" },
      async run(tend, input) {
        return tend.requests.open({
          id: input.id,
          to: "verify-receiver",
          kind: "verification",
          input: { goal: input.goal },
        })
      },
    },
  },
})
