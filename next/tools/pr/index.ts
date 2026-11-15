import { defineTool, doneAll, refused, type Answer, type Tend } from "tend"

import { client } from "../github/client"
import { gates } from "./gates"
import { owes } from "./owes"
import { diff, find, fresh, logs, type Found, type Refused } from "./reads"
import { rulingsOf, SETTINGS, type Rulings } from "./rulings"

const PR = { owner: "string", repo: "string", number: "number" } as const

const refusing = (answer: Refused): Answer => refused(answer.refusing, answer.why)

const judged = async (tend: Tend, ref: { readonly owner: string; readonly repo: string; readonly number: number }, judge: (found: Extract<Found, { readonly kind: "found" }>, rulings: Rulings) => Answer): Promise<Answer> => {
  const read = rulingsOf(tend)
  if (read.kind === "refused") return { kind: "refused", refusal: read.refusal }
  const found = await fresh(client(tend), ref)
  return found.kind === "found" ? judge(found, read.rulings) : refusing(found)
}

export default defineTool({
  id: "pr",
  settings: SETTINGS,
  secrets: [],
  actions: {
    find: {
      says: "The open pull requests of a GitHub repository, narrowed by author, head branch, base branch or label, at most 100; the answer says how many more match.",
      input: { owner: "string", repo: "string", author: { type: "string", optional: true }, head: { type: "string", optional: true }, base: { type: "string", optional: true }, label: { type: "string", optional: true } },
      onlyReads: true,
      call: async (tend, input) => {
        const found = await find(tend, input, { author: input.author ?? null, head: input.head ?? null, base: input.base ?? null, label: input.label ?? null })
        return found.kind === "found" ? doneAll({ prs: found.rows, shown: found.shown, total: found.total, cut: found.cut }) : refusing(found)
      },
    },
    view: {
      says: "One pull request's facts, read from GitHub now: head, base, draft, mergeable, CI, reviews, dismissals, comments and threads.",
      input: PR,
      onlyReads: true,
      call: async (tend, input) => {
        const found = await fresh(client(tend), input)
        return found.kind === "found" ? doneAll({ facts: found.facts }) : refusing(found)
      },
    },
    diff: {
      says: "A pull request's diff, one patch per file, in pages of about 40 kB counted from 1; next is the input for the page after, and remaining names the files still to come.",
      input: { ...PR, page: "number" },
      onlyReads: true,
      call: async (tend, input) => {
        const read = await diff(tend, input, input.page)
        return read.kind === "found" ? doneAll({ page: read.page, pages: read.pages, files: read.files, remaining: read.remaining, next: read.next, cut: read.cut }) : refusing(read)
      },
    },
    logs: {
      says: "The logs of the checks failing at a pull request's head, read now: each check's last 200 lines up to its last error, saying which lines it left out and where the whole log is.",
      input: PR,
      onlyReads: true,
      call: async (tend, input) => {
        const read = await logs(tend, input)
        return read.kind === "found" ? doneAll({ head: read.head, checks: read.checks, cut: read.cut }) : refusing(read)
      },
    },
    owes: {
      says: "What a pull request owes now, read fresh from GitHub: each debt is a fix, an answer or a rebase, to whom, and why; comments and threads an approval moved aside come back as follow-ups.",
      input: PR,
      onlyReads: true,
      call: (tend, input) => judged(tend, input, (found, rulings) => doneAll({ number: found.facts.number, head: found.facts.head, owed: owes(found.facts, rulings) })),
    },
    gates: {
      says: "Whether a pull request may land, judged at the head GitHub shows now: each gate, whether it holds, and one sentence why.",
      input: PR,
      onlyReads: true,
      call: (tend, input) =>
        judged(tend, input, (found, rulings) => {
          const report = gates(found.facts, rulings)
          return doneAll({ number: found.facts.number, head: found.facts.head, lands: report.lands, gates: report.gates })
        }),
    },
  },
  listens: [],
  publishes: {},
  ended: async () => {},
})
