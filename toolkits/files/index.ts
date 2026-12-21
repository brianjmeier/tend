import { decodeWith, defineToolkit, nullable, refused, text } from "tend";

const labelCodec = nullable(text);

export default defineToolkit({
  id: "files",
  name: "Files",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {
    give: {
      says: "When the person asks for a file, give it here. They may be unable to open a path on your machine. Pass the absolute path, and label a one-line label, or null for none: Tend copies it at once and it lands in the person's Downloads/Tend/<your name>/. Give a folder as a zip. To show or explain something, draw it on your board instead, then say in chat, in one line, only what you need from the person, and nothing of what is drawn again; hand over a file only when the person asked for the file itself.",
      input: {
        path: "string",
        label: {
          type: "schema",
          schema: labelCodec.schema,
          description: "a one-line label, or null",
        },
      },
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend, input) => {
        const label = decodeWith(labelCodec, input.label);
        if (label.kind === "refused")
          return refused(
            "invalid",
            `label is a one-line label, or null: ${label.why}`,
          );
        return tend.give(input.path, label.value);
      },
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
