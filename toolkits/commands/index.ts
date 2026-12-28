import { defineToolkit, refusesNothing, resourcePools, type Json } from "tend";

const NAME = "Heavy commands";

const MINUTE = 60_000;

export const HOLDS = "commands.held";

export const MOST_AT_ONCE = "commands.maxRunning";

export default defineToolkit({
  id: "commands",
  name: NAME,
  needs:
    "Nothing: it holds back the heavy commands of every Tendy on this machine, and needs Node.js, as every lease does.",
  jobs: [],
  settings: [
    {
      shownOn: "page",
      job: "machines",
      id: HOLDS,
      label:
        "Heavy commands of Tendies, such as builds and test runs, wait in line when a machine is busy",
      default: true,
      control: { kind: "toggle" },
      refuses: refusesNothing,
      critical: null,
    },
    {
      shownOn: "page",
      job: "machines",
      id: MOST_AT_ONCE,
      label:
        "The most heavy commands, such as builds and test runs, that Tendies run at once on this machine",
      default: 3,
      control: { kind: "count", least: 1, most: 64 },
      refuses: refusesNothing,
      critical: null,
    },
  ],
  secrets: [],
  tools: {},
  listens: [],
  words: {},
  publishes: {
    leases: {
      shape: "list",
      every: MINUTE,
      params: [],
      lists: "leases",
      read: async (tend): Promise<Json> => ({
        from: NAME,
        groups: [{ name: NAME, waits: false }],
        items: (await resourcePools.holdersOf(tend)).map(
          ({ owner, title, opens, row }) => ({
            id: owner,
            title,
            opens,
            end: String(row.label ?? ""),
            word: row.position ? `waiting · ${row.position}` : "running",
            tone: row.position ? "waits" : "ok",
            address: null,
            asks: null,
            press: null,
            also: null,
            group: NAME,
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
