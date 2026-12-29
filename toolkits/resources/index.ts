import { defineToolkit, MINUTE, resourcePools, type Json } from "tend";

const HEAVY = "Commands and turns";

export default defineToolkit({
  id: "resources",
  name: "Resources",
  needs:
    "Nothing: it holds this machine's limits for what Tendies run on it, and once the person turned that on, holds back their heavy commands and whatever else would start while the machine is full. That needs Node.js, as every lease does.",
  jobs: [],
  settings: resourcePools.SETTINGS,
  secrets: [],
  tools: {},
  listens: [],
  words: {},
  publishes: {
    commands: {
      shape: "list",
      every: MINUTE,
      params: [],
      lists: "leases",
      read: async (tend): Promise<Json> => ({
        from: HEAVY,
        groups: [{ name: HEAVY, waits: false }],
        items: (await resourcePools.holdersOf(tend)).map(
          ({ owner, title, opens, row }) => ({
            id: row.turn ? `turn-${owner}` : owner,
            title,
            opens,
            end: row.turn ? "Automatic turn" : String(row.label ?? ""),
            word: row.position
              ? `waiting · ${row.position}`
              : row.state === "queued"
                ? "waiting"
                : "running",
            tone: row.state === "queued" ? "waits" : "ok",
            address: null,
            asks: null,
            press: null,
            also: null,
            group: HEAVY,
            tags: [],
            progress: null,
          }),
        ),
      }),
    },
  },
  base: true,
  supervises: null,
  skills: [],
  components: {},
  results: [],
  // The queue itself sees that a Tendy ended, and gives its slot back.
  ended: async () => {},
});
