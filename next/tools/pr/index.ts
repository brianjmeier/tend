import { defineTool, doneAll, refused, type Answer, type Tend } from "tend"

import { client } from "../github/client"
import { gates } from "./gates"
import { owes } from "./owes"
import { claim, endClaims, release } from "./claims"
import { progress } from "./progress"
import { diff, find, fresh, logs, type Found, type PrRef, type Refused } from "./reads"
import { review, VERDICTS } from "./review"
import { rulingsOf, SETTINGS, type Rulings } from "./rulings"
import type { Wrote } from "./send"
import { attach, close, dismiss, edit, reply, requestReview, resolve } from "./writes"

const PR = { owner: "string", repo: "string", number: "number" } as const

const refusing = (answer: Refused): Answer => refused(answer.refusing, answer.why)

const answered = (wrote: Wrote): Answer => (wrote.kind === "done" ? doneAll(wrote.done) : refusing(wrote))

const refOf = (input: PrRef): PrRef => ({ owner: input.owner, repo: input.repo, number: input.number })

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
    edit: {
      says: "Replace a pull request's title, its whole description, or both; the description is written whole, so pass all of it.",
      input: { ...PR, title: { type: "string", optional: true }, body: { type: "string", optional: true } },
      onlyReads: false,
      call: async (tend, input) => answered(await edit(tend, refOf(input), { title: input.title ?? null, body: input.body ?? null })),
    },
    reply: {
      says: "Post replies on a pull request: each one answers a review thread named by its id from pr.view, and may resolve it, or without a thread is a plain comment; one result per reply, and a thread not on this pull request is refused alone.",
      input: { ...PR, replies: { type: "array", items: { type: "object", properties: { thread: { type: "string", optional: true }, body: "string", resolve: { type: "boolean", optional: true } } } } },
      onlyReads: false,
      call: async (tend, input) => answered(await reply(tend, refOf(input), input.replies.map((one) => ({ thread: one.thread ?? null, body: one.body, resolve: one.resolve ?? false })))),
    },
    resolve: {
      says: "Resolve review threads of a pull request, named by their ids from pr.view; one result per thread, and a thread not on this pull request is refused alone.",
      input: { ...PR, threads: { type: "array", items: "string" } },
      onlyReads: false,
      call: async (tend, input) => answered(await resolve(tend, refOf(input), input.threads)),
    },
    review: {
      says: "Post a review on a pull request: approve, comment or request changes, with a body and line comments on the new side of the diff; it deletes your progress comment there, and the next progress line opens a new one.",
      input: {
        ...PR,
        verdict: { type: "string", enum: VERDICTS },
        body: { type: "string", optional: true },
        comments: { type: "array", optional: true, items: { type: "object", properties: { path: "string", line: "number", body: "string" } } },
      },
      onlyReads: false,
      call: async (tend, input) => answered(await review(tend, refOf(input), input.verdict, input.body ?? null, input.comments ?? [])),
    },
    close: {
      says: "Close a pull request without merging it, posting a comment as it closes when one is given.",
      input: { ...PR, comment: { type: "string", optional: true } },
      onlyReads: false,
      call: async (tend, input) => answered(await close(tend, refOf(input), input.comment ?? null)),
    },
    requestReview: {
      says: "Ask people, or org/team for a team, to review a pull request; it goes through on the person's own press or on the person's own words naming them, and records that source.",
      input: { ...PR, reviewers: { type: "array", items: "string" } },
      onlyReads: false,
      call: async (tend, input) => answered(await requestReview(tend, refOf(input), input.reviewers)),
    },
    dismiss: {
      says: "Dismiss an approval or a change request on a pull request, named by its review id from pr.view, saying why; a review not on this pull request is refused.",
      input: { ...PR, review: "string", message: "string" },
      onlyReads: false,
      call: async (tend, input) => answered(await dismiss(tend, refOf(input), input.review, input.message)),
    },
    attach: {
      says: "How to put images on a pull request: GitHub has no upload outside its web page, so it answers the markdown that links your committed images once you push them, and attaches nothing itself.",
      input: { ...PR, files: { type: "array", items: "string" }, to: { type: "string", enum: ["comment", "body"] }, caption: { type: "string", optional: true } },
      onlyReads: true,
      call: async (tend, input) => answered(await attach(tend, refOf(input), input.files, input.to, input.caption ?? null)),
    },
    progress: {
      says: "Say where your work on a pull request stands, one plain line at a time: it keeps one comment of yours there, edited in place; ended says how the work ended and finishes that comment.",
      input: { ...PR, line: "string", ended: { type: "string", optional: true } },
      onlyReads: false,
      call: async (tend, input) => answered(await progress(tend, refOf(input), input.line, input.ended ?? null)),
    },
    claim: {
      says: "Say you are working a pull request, for so many minutes: answers that you hold it until a time, or who holds it and until when. It refuses no write to anyone.",
      input: { ...PR, minutes: "number" },
      onlyReads: false,
      call: async (tend, input) => answered(await claim(tend, refOf(input), input.minutes)),
    },
    release: {
      says: "Give up your claim on a pull request.",
      input: PR,
      onlyReads: false,
      call: async (tend, input) => answered(await release(tend, refOf(input))),
    },
  },
  listens: [],
  publishes: {},
  ended: (tend, tendy) => endClaims(tend, tendy),
})
