import { BOARD_CALL_REGIONS, defineToolkit, done, own } from "tend";

import { greetingFor } from "./words";

export default defineToolkit({
  id: "greeting",
  name: "Greeting",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {
    greet: {
      says: "Greets someone by name.",
      input: { name: "string" },
      onlyReads: true,
      calledBy: "anyone",
      call: async (_tend, input) => done("greeting", greetingFor(input.name)),
    },
  },
  listens: [],
  words: {},
  publishes: {},
  base: false,
  supervises: null,
  skills: [],
  components: {
    desk: [
      ...BOARD_CALL_REGIONS,
      {
        id: "conversation",
        title: null,
        component: "conversation",
        source: own("garden.conversation"),
      },
      {
        id: "holds",
        title: "Held here",
        component: "holds",
        source: own("garden.holds"),
      },
    ],
    note: [...BOARD_CALL_REGIONS],
    wide: [
      { id: "note", title: null, component: "greeting.note" },
      {
        id: "conversation",
        title: null,
        component: "conversation",
        source: own("garden.conversation"),
      },
    ],
    tall: [
      {
        id: "conversation",
        title: null,
        component: "conversation",
        source: own("garden.conversation"),
      },
      { id: "note", title: "Asked of you", component: "greeting.note" },
    ],
  },
  results: [],
  ended: async () => {},
});
