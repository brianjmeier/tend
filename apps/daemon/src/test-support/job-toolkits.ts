const toolkit = (
  id: string,
  name: string,
  jobs: string,
  job: string,
) => `import { defineToolkit, done, refusesNothing } from "tend"

export default defineToolkit({
  id: "${id}",
  name: "${name}",
  needs: "Needs nothing beside it.",
  jobs: ${jobs},
  settings: [{ shownOn: "page", job: "${job}", id: "${id}.mode", label: "${name} mode", default: "on", control: { kind: "text", trims: true }, refuses: refusesNothing, critical: null }],
  secrets: [],
  tools: { look: { says: "Looks.", input: {}, onlyReads: true, calledBy: "anyone", call: async () => done("looked", true) } },
  listens: [],
  words: {}, publishes: {},
  base: false,
  supervises: null,
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
})
`;

export const POTS = toolkit(
  "pots",
  "Pots",
  `[{ id: "pots", name: "Watering", skill: { name: "watering", description: "Keeps the watering settings.", body: "Read the watering settings and propose changes." } }]`,
  "pots",
);

export const LAMP = toolkit("lamp", "Lamp", "[]", "pots");

export const wearing = (
  role: string,
  toolkit: string,
) => `import { defineRole } from "tend"

export default defineRole({ id: "${role}", tools: ["${toolkit}.look"], listens: [], skills: [], settings: [], secrets: [], board: "board.garden", helpers: [], carries: [], worksIn: { kind: "folder" }, programTools: "all", palette: "role-1", offeredFirst: false })
`;
