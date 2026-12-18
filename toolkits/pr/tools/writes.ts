import { defineTool } from "tend"

import { handedIn } from "../handed-in"
import { open } from "../open"
import { progress } from "../progress"
import { VERDICTS } from "../review"
import { reviewOnGitHub } from "../reviewing"
import { close } from "../landing"
import { attach, dismiss, edit, reply, REPLY_OUTCOMES, requestReview, resolve } from "../writes"
import { answered, PR, refOf } from "./answers"

export const writeTools = {
  open: defineTool({
    says: "Open a draft pull request from a branch of the same repository, already pushed, into base; asked again for a branch that has an open pull request, it opens nothing and names that one. For a stacked one, base is its parent's branch.",
    input: { owner: "string", repo: "string", head: "string", base: "string", title: "string", body: "string" },
    onlyReads: false,
    calledBy: "anyone",
    call: async (tend, input) => answered(await open(tend, { owner: input.owner, repo: input.repo, head: input.head, base: input.base, title: input.title, body: input.body })),
  }),
  handedIn: defineTool({
    says: "Receives a Builder's hand-in, inside its call to build.handIn: checks head is the branch's tip on GitHub, and answers the open pull request from the branch, or opens a draft into the default branch, titled by the summary's first line, which the Builder holds. A worktree whose remote is not on GitHub opens none, and its number and url are null.",
    input: { branch: "string", head: "string", summary: "string" },
    onlyReads: false,
    calledBy: "anyone",
    call: async (tend, input) => answered(await handedIn(tend, { branch: input.branch, head: input.head, summary: input.summary })),
  }),
  edit: defineTool({
    says: "Replace a pull request's title, its whole description, or both; the description is written whole, so pass all of it: pr.view answers the one it replaces as facts.body.",
    input: { ...PR, title: { type: "string", optional: true }, body: { type: "string", optional: true } },
    onlyReads: false,
    calledBy: "anyone",
    call: async (tend, input) => answered(await edit(tend, refOf(input), { title: input.title ?? null, body: input.body ?? null })),
  }),
  reply: defineTool({
    says: "Post replies on a pull request as Tendy, each with its outcome: fixed (commit names the commit that fixed it), left as it is (body says why) or asked (the person decides; body says what you asked) answers a review thread named by its id from pr.view, and may resolve it; comment is a comment of your own on no thread. Tend writes the opening that names Tendy and says the outcome, so body is only what follows it, in plain words. One result per reply, and a thread not on this pull request is refused alone. Replies GitHub is slow to take stop being sent after a while, each answered not sent: send only those again.",
    input: {
      ...PR,
      replies: {
        type: "array",
        items: {
          type: "object",
          properties: {
            outcome: { type: "string", enum: REPLY_OUTCOMES, description: "Each reply says how it ends: fixed, with the commit that fixed it; left as it is, with why; asked, when it is the person's call; or comment, for a comment of your own on no thread. Tend writes the opening that names Tendy, and body is what follows it." },
            thread: { type: "string", optional: true },
            commit: { type: "string", optional: true },
            body: "string",
            resolve: { type: "boolean", optional: true },
          },
        },
      },
    },
    onlyReads: false,
    calledBy: "anyone",
    call: async (tend, input) => answered(await reply(tend, refOf(input), input.replies.map((one) => ({ outcome: one.outcome, thread: one.thread ?? null, commit: one.commit ?? null, body: one.body, resolve: one.resolve ?? false })))),
  }),
  resolve: defineTool({
    says: "Resolve review threads of a pull request, named by their ids from pr.view; one result per thread, and a thread not on this pull request is refused alone.",
    input: { ...PR, threads: { type: "array", items: "string" } },
    onlyReads: false,
    calledBy: "anyone",
    call: async (tend, input) => answered(await resolve(tend, refOf(input), input.threads)),
  }),
  review: defineTool({
    says: "Write a review on GitHub for everyone: approve, comment or request changes, with a body and line comments on the new side of the diff, pinned to commit, the commit your checkout stands at; it deletes your progress comment there, and the next progress line opens a new one. Once the head moved past commit, nothing is posted.",
    input: {
      ...PR,
      commit: "string",
      verdict: { type: "string", enum: VERDICTS },
      body: "string",
      comments: { type: "array", items: { type: "object", properties: { path: "string", line: "number", body: "string" } } },
    },
    onlyReads: false,
    calledBy: "anyone",
    call: async (tend, input) => answered(await reviewOnGitHub(tend, refOf(input), input.verdict, input.body, input.comments, input.commit)),
  }),
  close: defineTool({
    says: "Close a pull request without merging it, posting a comment as it closes when one is given; Tend opens that comment as Tendy. Only its tender (pr.tended) or the person's own press closes it, never while anything blocks it, the person included; a close forgets what blocked it, and its tender when the tender closes it.",
    input: { ...PR, comment: { type: "string", optional: true } },
    onlyReads: false,
    calledBy: "anyone",
    call: async (tend, input) => answered(await close(tend, refOf(input), input.comment ?? null)),
  }),
  requestReview: defineTool({
    says: "Ask people, or org/team for a team of the pull request's own organisation, to review a pull request. Safety decides who may be asked. The pull request's author is never asked.",
    input: { ...PR, reviewers: { type: "array", items: "string" } },
    onlyReads: false,
    calledBy: "anyone",
    call: async (tend, input) => answered(await requestReview(tend, refOf(input), input.reviewers)),
  }),
  dismiss: defineTool({
    says: "Dismiss an approval or a change request on a pull request at head, named by its review id from pr.view, saying why, after the opening Tend writes as Tendy. Only the person's own press dismisses; pr's watch may dismiss by itself a change request on an older head that two later approvals of the head outvote, on a pull request it tends while nothing else holds it, never one by a reviewer pr.protectedReviewers names, as pr.view says. Refused when GitHub shows another head now, or the review is not on this pull request.",
    input: { ...PR, review: "string", head: "string", message: "string" },
    onlyReads: false,
    calledBy: "anyone",
    call: async (tend, input) => answered(await dismiss(tend, refOf(input), input.review, input.head, input.message)),
  }),
  attach: defineTool({
    says: "Upload images and videos (png, jpg, gif, webp, svg, mp4, mov, webm; up to 50) from your checkout onto a pull request through gh's own --attach, so both show inline on GitHub and a video plays in place; it writes no branch. files are paths relative to your checkout. With to body, pass the whole description in body with ![](path) alone on its own paragraph where each file goes, or leave body out to add the files to the end of the description as it stands. With to comment, it posts a comment as Tendy saying body (or caption) with the files. caption is the alt text of a single image; a video takes none. A file name with # is refused, and so is a path outside your checkout and a failed upload, in gh's own words.",
    input: { ...PR, files: { type: "array", items: "string" }, to: { type: "string", enum: ["comment", "body"] }, caption: { type: "string", optional: true }, body: { type: "string", optional: true } },
    onlyReads: false,
    calledBy: "anyone",
    call: async (tend, input) => answered(await attach(tend, refOf(input), input.files, input.to, input.caption ?? null, input.body ?? null)),
  }),
  progress: defineTool({
    says: "Say where your work on a pull request stands, one plain line at a time: it keeps one comment of yours there, edited in place, and each line that fits in a standing becomes your standing too, as tendy.standing would set it; ended says how the work ended and finishes that comment. Say a line when each step starts.",
    input: { ...PR, line: "string", ended: { type: "string", optional: true } },
    onlyReads: false,
    calledBy: "anyone",
    call: async (tend, input) => answered(await progress(tend, refOf(input), input.line, input.ended ?? null)),
  }),
}
