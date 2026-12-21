import { defineToolkit, done, own, refused } from "tend";

const MINUTE = 60_000;

export const MADE_UP = "made up for the example";

export const OPENED_BY_THE_PERSON =
  "only the person opens a pull request, with the press on its row";

const LISTS = ["review", "fix"] as const;

type Which = (typeof LISTS)[number];

const PULLS: readonly {
  readonly number: number;
  readonly title: string;
  readonly waits: Which;
}[] = [
  { number: 12, title: "Rename the settings page", waits: "review" },
  { number: 9, title: "Show the time in the corner", waits: "fix" },
  { number: 14, title: "Keep a draft when the window closes", waits: "review" },
];

const waitingOn = (which: string) => {
  if (!LISTS.some((list) => list === which))
    throw new Error(`which is "review" or "fix", not ${JSON.stringify(which)}`);
  return PULLS.filter((pull) => pull.waits === which);
};

const rowOf = (pull: (typeof PULLS)[number]) => ({
  id: `#${pull.number}`,
  title: pull.title,
  end: "",
  word: null,
  tone: "plain",
  press: {
    label: `Open #${pull.number}`,
    tool: "pulls.open",
    input: { pr: pull.number },
    open: [],
    glyph: "play",
  },
  group: MADE_UP,
  tags: [],
  progress: null,
});

const startingWith = (which: Which, title: string) => [
  { id: "waiting", title, component: "pulls.list", params: { which } },
  {
    id: "conversation",
    title: null,
    component: "conversation",
    source: own("garden.conversation"),
  },
];

export default defineToolkit({
  id: "pulls",
  name: "Pull request lists",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {
    open: {
      says: `Opens a pull request for the person, ${MADE_UP}.`,
      input: { pr: "number" },
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend, input) =>
        tend.caller.kind === "person"
          ? done("opened", input.pr)
          : refused("denied", OPENED_BY_THE_PERSON),
    },
  },
  listens: [],
  words: {},
  publishes: {
    waiting: {
      shape: "list",
      every: MINUTE,
      params: ["which"],
      read: async (_tend, params) => ({
        from: MADE_UP,
        groups: [{ name: MADE_UP, waits: false }],
        items: waitingOn(params.which ?? "").map(rowOf),
      }),
    },
  },
  base: false,
  supervises: null,
  skills: [],
  components: {
    list: {
      params: ["which"],
      regions: [
        {
          id: "list",
          title: null,
          component: "bound-list",
          source: { name: "pulls.waiting", params: { which: "{which}" } },
        },
      ],
    },
    reviews: startingWith("review", "Waiting on a review"),
    fixes: startingWith("fix", "Owe a fix"),
  },
  results: [],
  ended: async () => {},
});
