/** Inert destination with the same local terminal identity as the request fixture. */
import { defineContext, local } from "tend"

export default defineContext({
  id: "human-request-destination", title: "Moved requester destination",
  machine: local({ terminal: {
    id: "fixture",
    spawn: () => ({ result: Promise.resolve(crypto.randomUUID()), retire: async () => {} }),
    alive: async () => true,
    kill: async () => {},
    attach: () => ({ argv: ["fixture"] }),
  } }),
})
