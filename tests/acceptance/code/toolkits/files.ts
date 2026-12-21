import { defineToolkit } from "tend";

export default defineToolkit({
  id: "files",
  name: "Files",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {
    give: {
      says: "Gives the person a file on your machine, by its absolute path, with a one-line label if it helps: Tend copies it at once and it lands in the person's Downloads/Tend/<your name>/. Give a folder as a zip.",
      input: { path: "string", label: { type: "string", optional: true } },
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend, input) => tend.give(input.path, input.label ?? null),
    },
  },
  listens: [],
  words: {},
  publishes: {},
  base: false,
  supervises: null,
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
});
