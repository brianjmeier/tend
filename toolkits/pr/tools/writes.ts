import {
  decodeWith,
  defineTool,
  nullable,
  refused,
  text,
  union,
  type Json,
} from "tend";

import { handedIn } from "../handed-in";
import { open } from "../open";
import type { ProgressState } from "../../garden/voice";
import { progress } from "../progress";
import { VERDICTS } from "../review";
import { FIX_THE_KIND } from "../../review/index";
import { reviewOnGitHub } from "../reviewing";
import { close } from "../landing";
import {
  attach,
  attachmentCodec,
  changeCodec,
  decodeReply,
  dismiss,
  confirmDismissal,
  requestDismissal,
  edit,
  reply,
  REPLY_SCHEMA,
  requestReview,
  resolve,
  type ReplyItem,
} from "../writes";
import { answered, PR, refOf } from "./answers";

const stateCodec = union<ProgressState>({
  working: {},
  finished: { summary: text },
});

const OR_NULL = { type: "schema", schema: nullable(text).schema } as const;

const either = (
  value: Json,
  what: string,
):
  | { readonly kind: "text"; readonly value: string | null }
  | { readonly kind: "refused"; readonly why: string } => {
  const read = decodeWith(nullable(text), value);
  return read.kind === "decoded"
    ? { kind: "text", value: read.value }
    : { kind: "refused", why: `${what} is text or null: ${read.why}` };
};

const repliesOf = (
  values: readonly Json[],
):
  | { readonly kind: "replies"; readonly replies: readonly ReplyItem[] }
  | { readonly kind: "refused"; readonly why: string } => {
  const replies: ReplyItem[] = [];
  for (const [at, value] of values.entries()) {
    const read = decodeReply(value);
    if (read.kind === "refused")
      return {
        kind: "refused",
        why: `replies[${at}]: ${read.why}; nothing was sent`,
      };
    replies.push(read.value);
  }
  return { kind: "replies", replies };
};

export const writeTools = {
  open: defineTool({
    says: "Open a draft pull request from a branch of the same repository, already pushed, into base; asked again for a branch that has an open pull request, it opens nothing and names that one. For a stacked one, base is its parent's branch. body opens with why the change is made: what was wrong or missing before, and for whom; then what it does. With pr.mostFiles set, a branch that changes more files than that against base, as GitHub counts them, is refused until it is split.",
    input: {
      owner: "string",
      repo: "string",
      head: "string",
      base: "string",
      title: "string",
      body: "string",
    },
    onlyReads: false,
    calledBy: "anyone",
    call: async (tend, input) =>
      answered(
        await open(tend, {
          owner: input.owner,
          repo: input.repo,
          head: input.head,
          base: input.base,
          title: input.title,
          body: input.body,
        }),
      ),
  }),
  handedIn: defineTool({
    says: "Receives a Builder's hand-in, inside its call to build.handIn: checks head is the branch's tip on GitHub, and answers the open pull request from the branch, or opens a draft into the default branch, titled by the summary's first line, its description the why and then the summary, which the Builder holds. It opens as pr.open does, so pr.mostFiles holds it too. A worktree whose remote is not on GitHub opens none, and its number and url are null.",
    input: {
      branch: "string",
      head: "string",
      why: "string",
      summary: "string",
    },
    onlyReads: false,
    calledBy: "toolkit:build",
    call: async (tend, input) =>
      answered(
        await handedIn(tend, {
          branch: input.branch,
          head: input.head,
          why: input.why,
          summary: input.summary,
        }),
      ),
  }),
  edit: defineTool({
    says: 'Replace a pull request\'s title, its whole description, or both, as change says: { kind: "title", title }, { kind: "body", body } or { kind: "both", title, body }. The description is written whole, so pass all of it: pr.view answers the one it replaces as facts.body. Keep the why it opens with: what was wrong or missing before, and for whom.',
    input: {
      ...PR,
      change: {
        type: "schema",
        schema: changeCodec.schema,
        description:
          '{ kind: "title", title }, { kind: "body", body } or { kind: "both", title, body }',
      },
    },
    onlyReads: false,
    calledBy: "anyone",
    call: async (tend, input) => {
      const change = decodeWith(changeCodec, input.change);
      if (change.kind === "refused")
        return refused(
          "invalid",
          `change is { kind: "title", title }, { kind: "body", body } or { kind: "both", title, body }: ${change.why}`,
        );
      return answered(await edit(tend, refOf(input), change.value));
    },
  }),
  reply: defineTool({
    says: `Post replies on a pull request as Tendy, each with its outcome: fixed (commit names the commit that fixed it), left as it is (for this pull request; body says why) or asked (the person decides; body says what you asked) answers a review thread named by its id from pr.view, and resolve says whether to resolve it, or, with finding in place of thread and no resolve, answers in the conversation a finding with no thread, named as pr.owes names it, which it then owes no more; comment is a comment of your own on no thread, with only its body. Tend writes the opening that names Tendy and says the outcome, so body is only what follows it, in plain words. A reply shaped wrong for its outcome refuses the whole call, before anything is sent. One result per reply, and a thread not on this pull request is refused alone. Replies GitHub is slow to take stop being sent after a while, each answered not sent: send only those again. ${FIX_THE_KIND}`,
    input: {
      ...PR,
      replies: {
        type: "array",
        items: {
          type: "schema",
          schema: REPLY_SCHEMA,
          description:
            '{ outcome: "fixed", thread, commit, body, resolve }, { outcome: "left as it is" | "asked", thread, body, resolve }, the same with finding in place of thread and no resolve, or { outcome: "comment", body }',
        },
      },
    },
    onlyReads: false,
    calledBy: "anyone",
    call: async (tend, input) => {
      const read = repliesOf(input.replies);
      if (read.kind === "refused") return refused("invalid", read.why);
      return answered(await reply(tend, refOf(input), read.replies));
    },
  }),
  resolve: defineTool({
    says: "Resolve review threads of a pull request, named by their ids from pr.view; one result per thread, and a thread not on this pull request is refused alone.",
    input: { ...PR, threads: { type: "array", items: "string" } },
    onlyReads: false,
    calledBy: "anyone",
    call: async (tend, input) =>
      answered(await resolve(tend, refOf(input), input.threads)),
  }),
  review: defineTool({
    says: "Write a review on GitHub for everyone: approve, comment or request changes, with a body and line comments on the new side of the diff, pinned to commit, the commit your checkout stands at; it deletes your progress comment there, and the next progress line opens a new one. Once the head moved past commit, nothing is posted. An approval or a request for changes is given by the Reviewer pr.assignReview gave the pull request, or by the person on Tend's own card.",
    input: {
      ...PR,
      commit: "string",
      verdict: { type: "string", enum: VERDICTS },
      requireVerdict: {
        type: "boolean",
        optional: true,
        description:
          "Refuse if the signed-in account would post a comment instead of the requested approval or change request.",
      },
      body: "string",
      comments: {
        type: "array",
        items: {
          type: "object",
          properties: { path: "string", line: "number", body: "string" },
        },
      },
    },
    onlyReads: false,
    calledBy: "anyone",
    call: async (tend, input) =>
      answered(
        await reviewOnGitHub(
          tend,
          refOf(input),
          input.verdict,
          input.body,
          input.comments,
          input.commit,
          input.requireVerdict,
        ),
      ),
  }),
  close: defineTool({
    says: "Close a pull request without merging it, posting comment as it closes, or no comment when it is null; Tend opens that comment as Tendy. Only its tender (pr.tended) or the person's own press closes it, never while anything blocks it, the person included; a close forgets what blocked it, and its tender when the tender closes it.",
    input: {
      ...PR,
      comment: {
        ...OR_NULL,
        description: "The words to post as it closes, or null for none.",
      },
    },
    onlyReads: false,
    calledBy: "anyone",
    call: async (tend, input) => {
      const comment = either(input.comment, "comment");
      return comment.kind === "refused"
        ? refused("invalid", comment.why)
        : answered(await close(tend, refOf(input), comment.value));
    },
  }),
  requestReview: defineTool({
    says: "Ask people, or org/team for a team of the pull request's own organisation, to review a pull request. Safety decides who may be asked. The pull request's author is never asked. Where people are asked after the review bot, a request may be held: the answer says what it waits for, and Tend sends it by itself. A review asked for holds no merge: when the pull request must wait for it, say so with pr.waitFor.",
    input: { ...PR, reviewers: { type: "array", items: "string" } },
    onlyReads: false,
    calledBy: "anyone",
    call: async (tend, input) =>
      answered(await requestReview(tend, refOf(input), input.reviewers)),
  }),
  requestDismissal: defineTool({
    says: "Ask the person about one change request on a pull request you tend. Use its review ID and the current head from pr.view. Give the reason to post on GitHub. Only the person's choice can dismiss it or confirm a dismissal already made under the shared login.",
    input: { ...PR, review: "string", head: "string", message: "string" },
    onlyReads: false,
    calledBy: "anyone",
    call: (tend, input) =>
      requestDismissal(
        tend,
        refOf(input),
        input.review,
        input.head,
        input.message,
      ),
  }),
  confirmDismissal: defineTool({
    says: "The person's confirmation of an existing GitHub dismissal under the shared login. No GitHub write.",
    input: { ...PR, review: "string", head: "string" },
    onlyReads: false,
    calledBy: "anyone",
    call: async (tend, input) =>
      answered(
        await confirmDismissal(tend, refOf(input), input.review, input.head),
      ),
  }),
  dismiss: defineTool({
    says: "Dismiss an approval or a change request on a pull request at head, named by its review id from pr.view, saying why, after the opening Tend writes as Tendy. Only the person's own press dismisses; pr's watch may dismiss by itself a change request on an older head that two later approvals of the head outvote, on a pull request it tends while nothing else holds it, never one by a reviewer pr.protectedReviewers names, as pr.view says. Refused when GitHub shows another head now, or the review is not on this pull request.",
    input: { ...PR, review: "string", head: "string", message: "string" },
    onlyReads: false,
    calledBy: "anyone",
    call: async (tend, input) =>
      answered(
        await dismiss(
          tend,
          refOf(input),
          input.review,
          input.head,
          input.message,
        ),
      ),
  }),
  attach: defineTool({
    says: 'Upload images and videos (png, jpg, gif, webp, svg, mp4, mov, webm; up to 50) from your checkout onto a pull request through gh\'s own --attach, so both show inline on GitHub and a video plays in place; it writes no branch, and after a video goes into the description it reads the description back and says whether GitHub shows each video as a player. files are paths relative to your checkout. Use to { kind: "append" } to add the files to the existing description, { kind: "replace", body } for a whole new description with ![](path) where each file goes, each video in a plain paragraph moved onto a paragraph of its own, or { kind: "comment", body } to post those words as Tendy with the files. caption is the alt text of a single image, or null; a video takes none. A file name with # is refused, and so is a path outside your checkout and a failed upload, in gh\'s own words.',
    input: {
      ...PR,
      files: { type: "array", items: "string" },
      to: { type: "schema", schema: attachmentCodec.schema },
      caption: {
        ...OR_NULL,
        description: "A single image's alt text, or null.",
      },
    },
    onlyReads: false,
    calledBy: "anyone",
    call: async (tend, input) => {
      const caption = either(input.caption, "caption");
      if (caption.kind === "refused") return refused("invalid", caption.why);
      const to = decodeWith(attachmentCodec, input.to);
      return to.kind === "refused"
        ? refused("invalid", `Choose append, replace or comment: ${to.why}`)
        : answered(
            await attach(
              tend,
              refOf(input),
              input.files,
              to.value,
              caption.value,
            ),
          );
    },
  }),
  progress: defineTool({
    says: 'Say where your work on a pull request stands, one plain line at a time: it keeps one comment of yours there, edited in place, and each line that fits in a standing becomes your standing too, as tendy.standing would set it; Use state { kind: "working" } while it goes on, or { kind: "finished", summary } to finish the comment. Say a line when each step starts.',
    input: {
      ...PR,
      line: "string",
      state: { type: "schema", schema: stateCodec.schema },
    },
    onlyReads: false,
    calledBy: "anyone",
    call: async (tend, input) => {
      const state = decodeWith(stateCodec, input.state);
      return state.kind === "refused"
        ? refused("invalid", `state: ${state.why}`)
        : answered(await progress(tend, refOf(input), input.line, state.value));
    },
  }),
};
