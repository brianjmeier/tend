import { defineToolkit, done, own, type View } from "tend"

const MINUTE = 60_000

export const MADE_UP = "made up for the example"

const LISTS = ["review", "fix"] as const

type Which = (typeof LISTS)[number]

const PULLS: readonly { readonly number: number; readonly title: string; readonly waits: Which }[] = [
  { number: 12, title: "Rename the settings page", waits: "review" },
  { number: 9, title: "Show the time in the corner", waits: "fix" },
  { number: 14, title: "Keep a draft when the window closes", waits: "review" },
]

const waitingOn = (which: string) => {
  if (!LISTS.some((list) => list === which)) throw new Error(`which is "review" or "fix", not ${JSON.stringify(which)}`)
  return PULLS.filter((pull) => pull.waits === which)
}

const listed = (which: string): View => ({
  kind: "grid",
  columns: [{ label: "Pull request", beside: [] }],
  rows: waitingOn(which).map((pull) => ({
    header: `#${pull.number}`,
    beside: [],
    cells: [{ kind: "prose", markdown: pull.title }],
    press: { label: `Open #${pull.number}`, tool: "pulls.open", input: { pr: pull.number }, open: [], glyph: "play" },
    menu: [],
  })),
})

const startingWith = (which: Which, title: string) => [
  { id: "waiting", title, area: { column: 1, row: 1, columns: 4, rows: 2 }, component: "pulls.list", params: { which } },
  { id: "canvas", title: null, area: { column: 5, row: 1, columns: 8, rows: 1 }, component: "canvas", source: own("garden.canvas") },
  { id: "conversation", title: null, area: { column: 5, row: 2, columns: 8, rows: 1 }, component: "conversation", source: own("garden.conversation") },
]

export default defineToolkit({
  id: "pulls",
  name: "Pull request lists",
  settings: [],
  secrets: [],
  tools: {
    show: {
      says: "Draws the pull requests of one list into a region of your board, a press on each row that opens it for the person.",
      input: { region: "string", which: { type: "string", enum: ["review", "fix"], description: "The list: those waiting on a review, or those that owe a fix." } },
      onlyReads: false,
      call: async (tend, input) => tend.draw(input.region, listed(input.which)),
    },
    open: {
      says: `Opens a pull request for the person, ${MADE_UP}.`,
      input: { pr: "number" },
      onlyReads: false,
      call: async (_tend, input) => done("opened", input.pr),
    },
  },
  listens: [],
  publishes: {
    waiting: { shape: "list", every: MINUTE, params: ["which"], read: async (_tend, params) => ({ from: MADE_UP, items: waitingOn(params.which ?? "").map((pull) => ({ id: `#${pull.number}`, title: pull.title, end: "", word: null, tone: "plain" })) }) },
  },
  base: false,
  supervises: null,
  parts: {},
  components: {
    list: { params: ["which"], regions: [{ id: "list", title: null, area: { column: 1, row: 1, columns: 12, rows: 1 }, component: "bound-list", source: { name: "pulls.waiting", params: { which: "{which}" } } }] },
    reviews: startingWith("review", "Waiting on a review"),
    fixes: startingWith("fix", "Owe a fix"),
  },
  ended: async () => {},
})
