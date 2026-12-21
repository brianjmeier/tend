import { defineToolkit } from "tend";

const MINUTE = 60_000;

export default defineToolkit({
  id: "notes",
  name: "Notes",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {},
  listens: [],
  words: {},
  publishes: {
    kept: {
      shape: "list",
      every: MINUTE,
      params: ["kind"],
      read: async (tend, params) => ({
        from: "notes",
        groups: [{ name: "notes", waits: false }],
        items: [
          {
            id: `${tend.caller.garden}:${params.kind}`,
            title: `${params.kind} in ${tend.caller.garden}`,
            end: "",
            word: null,
            tone: "plain",
            group: "notes",
            tags: [],
            progress: null,
          },
        ],
      }),
    },
  },
  base: false,
  supervises: null,
  skills: [],
  components: {
    kind: {
      params: ["kind"],
      regions: [
        {
          id: "list",
          title: null,
          component: "bound-list",
          source: { name: "notes.kept", params: { kind: "{kind}" } },
        },
      ],
    },
    desk: [
      {
        id: "todo",
        title: "To do",
        component: "notes.kind",
        params: { kind: "todo" },
      },
      {
        id: "done",
        title: "Done",
        component: "notes.kind",
        params: { kind: "done" },
      },
    ],
  },
  results: [],
  ended: async () => {},
});
