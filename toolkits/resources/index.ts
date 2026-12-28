import { defineToolkit, resourcePools } from "tend";

export default defineToolkit({
  id: "resources",
  name: "Resources",
  needs:
    "Nothing: it holds this machine's limits for what Tendies run on it, such as databases, browsers and servers.",
  jobs: [],
  settings: resourcePools.LIMITS,
  secrets: [],
  tools: {},
  listens: [],
  words: {},
  publishes: {},
  base: true,
  supervises: null,
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
});
