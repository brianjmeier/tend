import { defineToolkit, doneAll, refused, refusesNothing, text, type Answer, type SettingDeclaration, type Tend } from "tend"

import { client } from "../github/client"
import { gates } from "./gates"
import { autoMerge, BOT_NUDGE, draft, keep, liftGate, merge, MERGE_HOWS, mergeRules, ready, resolveBot, ruleMet, setGate, standing } from "./landing"
import { readRecord, type PrRecord } from "./record"
import { RULE_KINDS } from "./rules"
import { owes } from "./owes"
import { claim, endClaims, release } from "./claims"
import { progress } from "./progress"
import { diff, find, fresh, logs, notOpen, type Found, type PrRef, type Refused } from "./reads"
import { open } from "./open"
import { review, VERDICTS } from "./review"
import { rulingsOf, SETTINGS, type Rulings } from "./rulings"
import type { Wrote } from "./send"
import { attach, close, dismiss, edit, reply, requestReview, resolve } from "./writes"

const PR = { owner: "string", repo: "string", number: "number" } as const

const refusing = (answer: Refused): Answer => refused(answer.refusing, answer.why)

const answered = (wrote: Wrote): Answer => (wrote.kind === "done" ? doneAll(wrote.done) : refusing(wrote))

const refOf = (input: PrRef): PrRef => ({ owner: input.owner, repo: input.repo, number: input.number })

const judged = async (tend: Tend, ref: { readonly owner: string; readonly repo: string; readonly number: number }, judge: (found: Extract<Found, { readonly kind: "found" }>, rulings: Rulings, record: PrRecord) => Answer): Promise<Answer> => {
  const read = rulingsOf(tend)
  if (read.kind === "refused") return { kind: "refused", refusal: read.refusal }
  const kept = await readRecord(tend, ref)
  if (kept.kind === "refused") return refusing(kept)
  const found = await fresh(client(tend), ref)
  return found.kind === "found" ? judge(found, read.rulings, kept.record) : refusing(found)
}

const BOT_NUDGE_SETTING: SettingDeclaration = { id: BOT_NUDGE, label: "The comment that asks the review bot to resolve its threads", default: "", control: { kind: "text" }, refuses: refusesNothing }

const nudgeOf = (tend: Tend): string | null => {
  const read = tend.setting(BOT_NUDGE, text)
  return read.kind === "value" ? read.value : null
}

export default defineToolkit({
  id: "pr",
  settings: [...SETTINGS, BOT_NUDGE_SETTING],
  secrets: [],
  tools: {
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
      says: "One pull request's facts, read from GitHub now: head, base, whether it is open, closed or merged, draft, mergeable, CI, reviews, dismissals, comments and threads; and what Tend holds it by: its merge rules, its gates and the person's hold, each with who set it and what releases it.",
      input: PR,
      onlyReads: true,
      call: (tend, input) => judged(tend, input, (found, _rulings, record) => doneAll({ facts: found.facts, held: standing(tend, record, found.facts.head) })),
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
      says: "Whether a pull request may land, judged at the head GitHub shows now: each gate, whether it holds, and one sentence why; and what Tend holds it by: its merge rules, its gates and the person's hold, each with who set it and what releases it.",
      input: PR,
      onlyReads: true,
      call: (tend, input) =>
        judged(tend, input, (found, rulings, record) => {
          const closed = notOpen(refOf(input), found.facts.state, "no gate is judged on it")
          if (closed !== null) return refusing(closed)
          const report = gates(found.facts, rulings)
          return doneAll({ number: found.facts.number, head: found.facts.head, lands: report.lands, gates: report.gates, held: standing(tend, record, found.facts.head) })
        }),
    },
    open: {
      says: "Open a draft pull request from a branch of the same repository, already pushed, into base; asked again for a branch that has an open pull request, it opens nothing and names that one.",
      input: { owner: "string", repo: "string", head: "string", base: "string", title: "string", body: "string" },
      onlyReads: false,
      call: async (tend, input) => answered(await open(tend, { owner: input.owner, repo: input.repo, head: input.head, base: input.base, title: input.title, body: input.body })),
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
      says: "Upload images and videos (png, jpg, gif, webp, svg, mp4, mov, webm) from your checkout for a pull request through gh attach and answer their links; it posts no comment and writes no branch. files are paths relative to your checkout, to says where you will put the links (comment or body), caption is the link text and the upload's title (default the path). Answers files (each file's url) and markdown: images show inline, a video shows as a link, not a player. With to body, put markdown in the description with pr.edit; with comment, post it as a pr.reply without a thread. A path outside your checkout is refused, and so is a failed upload, in gh attach's own words.",
      input: { ...PR, files: { type: "array", items: "string" }, to: { type: "string", enum: ["comment", "body"] }, caption: { type: "string", optional: true } },
      onlyReads: false,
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
    mergeRules: {
      says: `Set every rule a pull request must meet before it merges, beyond its gates, replacing the ones it has (an empty list clears them): any of ${RULE_KINDS}. preview, testRecord and approvals count only at the current head, and approvals never count Tend's own. While one is unmet Tend keeps it a draft with auto-merge off and refuses to merge it or mark it ready; once every rule holds it marks it ready and turns auto-merge on again. Only the person or whoever set a rule removes it; only the person clears a note.`,
      input: { ...PR, rules: { type: "array", items: "string" } },
      onlyReads: false,
      call: async (tend, input) => answered(await mergeRules(tend, refOf(input), input.rules)),
    },
    ruleMet: {
      says: "Record that a pull request's preview or testRecord rule is met at its head as GitHub shows it now, with the link to the comment on that pull request that shows it; a new head unmeets it.",
      input: { ...PR, rule: { type: "string", enum: ["preview", "testRecord"] }, link: "string" },
      onlyReads: false,
      call: async (tend, input) => answered(await ruleMet(tend, refOf(input), input.rule, input.link)),
    },
    keepRules: {
      says: "Judge a pull request's merge rules and gates at its head now and write what they ask: draft or ready, auto-merge off or on, one comment saying why; a gate whose check passed lifts and its setter is told. facts (github.pulls' facts as JSON) and open (its repository's open pull request numbers) are read again by no one only when Tend's own code passes them; from a Tendy they are ignored and GitHub is read.",
      input: { ...PR, facts: { type: "string", optional: true }, open: { type: "array", items: "number", optional: true } },
      onlyReads: false,
      call: async (tend, input) => answered(await keep(tend, refOf(input), { facts: input.facts ?? null, open: input.open ?? [] })),
    },
    setGate: {
      says: "Gate a pull request by name until a check named in until.check passes at its head: until then Tend keeps it a draft with auto-merge off, no one marks it ready, and only the person merges it. Tend tells you when it lifts. You replace only a gate you set.",
      input: { ...PR, name: "string", until: { type: "object", properties: { check: "string" } } },
      onlyReads: false,
      call: async (tend, input) => answered(await setGate(tend, refOf(input), input.name, input.until)),
    },
    liftGate: {
      says: "Lift a pull request's gate by name: the person's call, or one allowed on the person's own words.",
      input: { ...PR, name: "string" },
      onlyReads: false,
      call: async (tend, input) => answered(await liftGate(tend, refOf(input), input.name)),
    },
    merge: {
      says: "Merge a pull request at the head GitHub shows now, by squash, merge or rebase. Refused while a gate GitHub judges is unmet, a merge rule is unmet at that head, the person's Draft press holds it, or a named gate holds it (only the person merges past one).",
      input: { ...PR, how: { type: "string", enum: MERGE_HOWS } },
      onlyReads: false,
      call: async (tend, input) => answered(await merge(tend, refOf(input), input.how)),
    },
    ready: {
      says: "Mark a draft pull request ready for review. Refused while CI is not green, it is stacked, it is an ADR (only the person readies one), a gate holds it, a merge rule is unmet at its head, or the person's Draft press holds it.",
      input: PR,
      onlyReads: false,
      call: async (tend, input) => answered(await ready(tend, refOf(input))),
    },
    draft: {
      says: "Put a pull request back to draft. The person's own press also holds it: no one else merges it or marks it ready, and no keep readies it, until their own pr.merge.",
      input: PR,
      onlyReads: false,
      call: async (tend, input) => answered(await draft(tend, refOf(input))),
    },
    autoMerge: {
      says: "The person's Auto merge press: GitHub merges the pull request once it may, or no longer does. Refused to anyone but the person, and turning on is refused to a draft, a gated pull request or one with unmet merge rules.",
      input: { ...PR, on: "boolean" },
      onlyReads: false,
      call: async (tend, input) => answered(await autoMerge(tend, refOf(input), input.on)),
    },
    resolveBot: {
      says: "Ask the review bot to resolve its threads: posts exactly the comment the person's pr.botNudge setting names, once per head; asked again at the same head it posts nothing and says so.",
      input: PR,
      onlyReads: false,
      call: async (tend, input) => {
        const nudge = nudgeOf(tend)
        return nudge === null ? refused("invalid", `the value chosen for ${BOT_NUDGE} does not read as text; choose it again in settings`) : answered(await resolveBot(tend, refOf(input), nudge))
      },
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
  base: false,
  supervises: null,
  ended: (tend, tendy) => endClaims(tend, tendy),
})
