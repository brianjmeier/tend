import { defineTool } from "tend"

import { open } from "../open"
import { progress } from "../progress"
import { VERDICTS } from "../review"
import { reviewOnGitHub } from "../reviewing"
import { close } from "../landing"
import { attach, dismiss, edit, reply, requestReview, resolve } from "../writes"
import { answered, PR, refOf } from "./answers"

export const writeTools = {
  open: defineTool({
    says: "Open a draft pull request from a branch of the same repository, already pushed, into base; asked again for a branch that has an open pull request, it opens nothing and names that one. For a stacked one, base is its parent's branch.",
    input: { owner: "string", repo: "string", head: "string", base: "string", title: "string", body: "string" },
    onlyReads: false,
    call: async (tend, input) => answered(await open(tend, { owner: input.owner, repo: input.repo, head: input.head, base: input.base, title: input.title, body: input.body })),
  }),
  edit: defineTool({
    says: "Replace a pull request's title, its whole description, or both; the description is written whole, so pass all of it.",
    input: { ...PR, title: { type: "string", optional: true }, body: { type: "string", optional: true } },
    onlyReads: false,
    call: async (tend, input) => answered(await edit(tend, refOf(input), { title: input.title ?? null, body: input.body ?? null })),
  }),
  reply: defineTool({
    says: "Post replies on a pull request: each one answers a review thread named by its id from pr.view, and may resolve it, or without a thread is a plain comment; one result per reply, and a thread not on this pull request is refused alone.",
    input: { ...PR, replies: { type: "array", items: { type: "object", properties: { thread: { type: "string", optional: true }, body: "string", resolve: { type: "boolean", optional: true } } } } },
    onlyReads: false,
    call: async (tend, input) => answered(await reply(tend, refOf(input), input.replies.map((one) => ({ thread: one.thread ?? null, body: one.body, resolve: one.resolve ?? false })))),
  }),
  resolve: defineTool({
    says: "Resolve review threads of a pull request, named by their ids from pr.view; one result per thread, and a thread not on this pull request is refused alone.",
    input: { ...PR, threads: { type: "array", items: "string" } },
    onlyReads: false,
    call: async (tend, input) => answered(await resolve(tend, refOf(input), input.threads)),
  }),
  review: defineTool({
    says: "Write a review on GitHub for everyone: approve, comment or request changes, with a body and line comments on the new side of the diff, pinned to commit, the head you read; it deletes your progress comment there, and the next progress line opens a new one. It posts only on a pull request pr.startReviewer handed you, from the code that handed you a review, or on the person's own press or words, and is refused once the head moved past commit.",
    input: {
      ...PR,
      commit: "string",
      verdict: { type: "string", enum: VERDICTS },
      body: { type: "string", optional: true },
      comments: { type: "array", optional: true, items: { type: "object", properties: { path: "string", line: "number", body: "string" } } },
    },
    onlyReads: false,
    call: async (tend, input) => answered(await reviewOnGitHub(tend, refOf(input), input.verdict, input.body ?? null, input.comments ?? [], input.commit)),
  }),
  close: defineTool({
    says: "Close a pull request without merging it, posting a comment as it closes when one is given. Only its holder (pr.held), the person, or a call on the person's own words closes it, never while the person's Draft press holds it or a named gate stands; a close forgets its merge rules, gates and holder.",
    input: { ...PR, comment: { type: "string", optional: true } },
    onlyReads: false,
    call: async (tend, input) => answered(await close(tend, refOf(input), input.comment ?? null)),
  }),
  requestReview: defineTool({
    says: "Ask people, or org/team for a team, to review a pull request. It goes through when everyone named is on the person's list of reviewers, or on the person's own press or words naming them, and answers that source; the pull request's author is never asked. Reviewers are the person's to choose: do not ask the person who reviews.",
    input: { ...PR, reviewers: { type: "array", items: "string" } },
    onlyReads: false,
    call: async (tend, input) => answered(await requestReview(tend, refOf(input), input.reviewers)),
  }),
  dismiss: defineTool({
    says: "Dismiss an approval or a change request on a pull request, named by its review id from pr.view, saying why; a review not on this pull request is refused.",
    input: { ...PR, review: "string", message: "string" },
    onlyReads: false,
    call: async (tend, input) => answered(await dismiss(tend, refOf(input), input.review, input.message)),
  }),
  attach: defineTool({
    says: "Upload images and videos (png, jpg, gif, webp, svg, mp4, mov, webm) from your checkout for a pull request through gh attach and answer their links; it posts no comment and writes no branch. files are paths relative to your checkout, to says where you will put the links (comment or body), caption is the link text and the upload's title (default the path). Answers files (each file's url) and markdown: images show inline, a video shows as a link, not a player. With to body, put markdown in the description with pr.edit; with comment, post it as a pr.reply without a thread. A path outside your checkout is refused, and so is a failed upload, in gh attach's own words.",
    input: { ...PR, files: { type: "array", items: "string" }, to: { type: "string", enum: ["comment", "body"] }, caption: { type: "string", optional: true } },
    onlyReads: false,
    call: async (tend, input) => answered(await attach(tend, refOf(input), input.files, input.to, input.caption ?? null)),
  }),
  progress: defineTool({
    says: "Say where your work on a pull request stands, one plain line at a time: it keeps one comment of yours there, edited in place, and each line that fits in a standing becomes your standing too, as tendy.standing would set it; ended says how the work ended and finishes that comment. Say a line when each step starts.",
    input: { ...PR, line: "string", ended: { type: "string", optional: true } },
    onlyReads: false,
    call: async (tend, input) => answered(await progress(tend, refOf(input), input.line, input.ended ?? null)),
  }),
}
