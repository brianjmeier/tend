import { defineTool, refused, type Answer, type PageBody, type ThreadId } from "tend"

const bodyOf = (html: string | undefined, markdown: string | undefined): PageBody | null => {
  if (html !== undefined && markdown === undefined) return { kind: "html", html }
  if (markdown !== undefined && html === undefined) return { kind: "markdown", markdown }
  return null
}

const oneBody = (): Answer => refused("invalid", "a page is written as html or as markdown: give exactly one of them")

export default defineTool({
  id: "board",
  settings: [],
  secrets: [],
  actions: {
    page: {
      says: "Fills a region of your board with a page you wrote, as html or as markdown; the person comments on its elements.",
      input: { region: "string", page: "string", html: { type: "string", optional: true }, markdown: { type: "string", optional: true } },
      onlyReads: false,
      call: async (tend, input) => {
        const body = bodyOf(input.html, input.markdown)
        return body === null ? oneBody() : tend.page(input.region, input.page, body)
      },
    },
    reply: {
      says: "Replies on a comment thread of your board, by the thread id the comment's message names.",
      input: { thread: "string", body: "string" },
      onlyReads: false,
      call: async (tend, input) => tend.reply(input.thread as ThreadId, input.body),
    },
    resolve: {
      says: "Resolves a comment thread of your board, by the thread id the comment's message names.",
      input: { thread: "string" },
      onlyReads: false,
      call: async (tend, input) => tend.resolve(input.thread as ThreadId),
    },
  },
  listens: [],
  publishes: {},
  ended: async () => {},
})
