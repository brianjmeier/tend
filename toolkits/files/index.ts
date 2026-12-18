import { defineToolkit } from "tend"

export default defineToolkit({
  id: "files",
  name: "Files",
  needs: "Needs nothing beside it.",
  settings: [],
  secrets: [],
  tools: {
    give: {
      says: "When the person asks for a file, give it here. They may be unable to open a path on your machine. Pass the absolute path, with a one-line label if it helps: Tend copies it at once and it lands in the person's Downloads/Tend/<your name>/. Give a folder as a zip. To show or explain something, draw it on your board instead, then say in chat, in one line, only what you need from the person, and nothing of what is drawn again; hand over a file only when the person asked for the file itself.",
      input: { path: "string", label: { type: "string", optional: true } },
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend, input) => tend.give(input.path, input.label ?? null),
    },
  },
  listens: [],
  words: {}, publishes: {},
  base: false,
  supervises: null,
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
})
