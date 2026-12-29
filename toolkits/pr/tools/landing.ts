import {
  decodeWith,
  defineTool,
  list,
  nullable,
  refused,
  text,
  words,
  type Tend,
} from "tend";

import { BLOCK_FORMS } from "../blocks";
import {
  waitFor,
  BOT_NUDGE,
  draft,
  keepBlocks,
  merge,
  ready,
  unblock,
} from "../landing";
import { MERGE_WAYS, type MergeWay } from "../merge-method";
import { askBot, resolveBot } from "../nudge";
import { WAIT_LASTS_WORDS } from "../owes";
import { answered, PR, refOf } from "./answers";

const nudgeOf = (tend: Tend): string | null => {
  const read = tend.setting(BOT_NUDGE, text);
  return read.kind === "value" ? read.value : null;
};

const BY = {
  type: "string",
  description: `What blocks it: ${BLOCK_FORMS}.`,
} as const;

const way = nullable(words<MergeWay>(MERGE_WAYS));

const HEAD = {
  type: "string",
  description:
    "The head commit this comment is for, as pr.view shows it. If GitHub shows another head, nothing is posted.",
} as const;

export const landingTools = {
  waitFor: defineTool({
    says: `For a pull request you tend or one in the garden you head, name the events that release it: on is a list of all the waits you set now. It replaces yours together, leaving everyone else’s waits in place. Use [] to end yours. A single string adds one as before. Use a ticket key for closure, #41 for a merge, review: <login> for a requested reviewer to approve or ask for changes, approvals: <n> for that count at this head, or check: <check> for a passing check. Never estimate when work will finish. Use until <time in UTC> only when the time itself matters, with schedule set to person for a time they chose or window for a fixed opening such as an overnight deployment. A reviewer’s comment ends nothing: you are told of it once, and lift the wait with pr.unblock only if a comment was all you were told to wait for. An agreed change can merge once nothing holds it, a review still asked for or not: told to wait for someone's review, or for another change to go first, call this, as saying so holds nothing. While it waits it is out of the merge queue, open for a review and a draft for anything else, and you are mailed when the wait ends. At a scheduled time the current Tendy tending the change gets the notice too. A time releases a hold. It never sends a review request. The Tendy tending the change checks what remains and follows through. A time also excuses what it owes you until it comes, and a ticket or pull request for ${WAIT_LASTS_WORDS}; then that comes back, and saying the wait again renews it. A review, approvals or a check excuses your rest for ${WAIT_LASTS_WORDS} but not what it owes you, and saying it again renews it too. The ticket its own branch names is refused, as it closes only when this pull request merges. What proves the change, and what needs the person's yes, is said with pr.agree, never held here. Stop waiting with pr.unblock. With a single string, insteadOf replaces one of your waits.`,
    input: {
      ...PR,
      on: {
        type: "schema",
        schema: {
          oneOf: [
            { type: "array", items: { type: "string" } },
            { type: "string" },
          ],
        },
        description: `Your complete list, or one more wait: ${BLOCK_FORMS}.`,
      },
      insteadOf: {
        type: "string",
        optional: true,
        description:
          "The wait this one takes the place of, written as pr.view lists it. Left out: it is added to those that stand.",
      },
      schedule: {
        type: "string",
        enum: ["person", "window"],
        optional: true,
        description:
          "Only for until. A time the person gave or a fixed window independent of when work finishes.",
      },
    },
    onlyReads: false,
    calledBy: "anyone",
    call: async (tend, input) => {
      const on =
        typeof input.on === "string"
          ? input.on
          : decodeWith(list(text), input.on);
      if (typeof on !== "string" && on.kind === "refused")
        return refused(
          "invalid",
          "on must be a wait or a list of waits written as strings",
        );
      return answered(
        await waitFor(
          tend,
          refOf(input),
          typeof on === "string" ? on : on.value,
          input.insteadOf ?? null,
          input.schedule,
        ),
      );
    },
  }),
  unblock: defineTool({
    says: "Stop a pull request you tend, or one kept in the garden you head, from waiting for one thing, written as pr.view lists it, whoever set it. To set another wait in its place, call pr.waitFor with insteadOf, not this. If that leaves nothing to hold it, Tend marks it ready at its next look, not in this call. What the person set, only the person lifts. A hold an earlier version kept is lifted by whoever was to clear it, a proof one by whoever set it. The person lifts any of them. The person's yes is not a wait: they give it on their card or on the pull request.",
    input: { ...PR, by: BY },
    onlyReads: false,
    calledBy: "anyone",
    call: async (tend, input) =>
      answered(await unblock(tend, refOf(input), input.by)),
  }),
  keepBlocks: defineTool({
    says: "Judge what blocks a pull request at its head now, as GitHub shows it, and write what that asks: out of the merge queue, draft or ready, auto-merge off or on, one comment saying why; a check that passed or a ticket that closed stops holding it and its setter is told.",
    input: {
      ...PR,
      from: {
        type: "schema",
        schema: { type: "object" },
        optional: true,
        description:
          "Left out: GitHub is always read. Still taken from an older caller, and ignored.",
      },
    },
    onlyReads: false,
    calledBy: "anyone",
    call: async (tend, input) => answered(await keepBlocks(tend, refOf(input))),
  }),
  merge: defineTool({
    says: "The person merges at a head or joins the queue. Only Tend's own looks can do so automatically, after the agreed verification, review, any required yes, waits and GitHub gates pass at that head. For everyone, a change request GitHub still shows holds it, the person's press included; a review still asked of someone holds nothing.",
    input: {
      ...PR,
      how: {
        type: "schema",
        schema: { type: ["string", "null"], enum: [...MERGE_WAYS, null] },
        description:
          "null to merge the way the pull request and its repository do, or the way the person picked.",
      },
      head: "string",
      revision: {
        type: "string",
        optional: true,
        description:
          "The revision supplied by a merge card. Omitted for a direct merge.",
      },
    },
    onlyReads: false,
    calledBy: "anyone",
    call: async (tend, input) => {
      const how = decodeWith(way, input.how);
      return how.kind === "refused"
        ? refused("invalid", how.why)
        : answered(
            await merge(
              tend,
              refOf(input),
              how.value,
              input.head,
              input.revision,
            ),
          );
    },
  }),
  ready: defineTool({
    says: "The person can explicitly mark a change ready for review. Only Tend's own look can ready one automatically, after its verification, review and any required yes, never over a wait that keeps it a draft.",
    input: PR,
    onlyReads: false,
    calledBy: "anyone",
    call: async (tend, input) => answered(await ready(tend, refOf(input))),
  }),
  draft: defineTool({
    says: "Put a pull request back to draft, out of the merge queue first.",
    input: PR,
    onlyReads: false,
    calledBy: "anyone",
    call: async (tend, input) => answered(await draft(tend, refOf(input))),
  }),
  askBot: defineTool({
    says: "Ask the review bot for a review: posts exactly the comment the person's pr.botAsk setting names, which names the bot with @. Up to three confirmed asks per head, at least 15 minutes apart. Up to three asks the bot answers with its review limit reached spend none of the three, and the next waits until the time the bot names if that is later. Tend posts only while the pull request is open, not a draft, has no conflicts, every check but the bot's own and those that wait for approvals is green, the bot's own check is not running, the head is as old as pr.botNudgeAfter and the bot has left no review on that commit. Called by hand or by Tend's clock, the rule decides: where no ask is due it posts nothing and says why. A lost response spends no ask and starts no wait until GitHub shows the comment. Tend checks before retrying. After three confirmed asks with no review on the commit, Tend's clock asks the bot to resolve its threads.",
    input: { ...PR, head: HEAD },
    onlyReads: false,
    calledBy: "anyone",
    call: async (tend, input) =>
      answered(await askBot(tend, refOf(input), input.head)),
  }),
  resolveBot: defineTool({
    says: "Ask the review bot to resolve its threads: posts exactly the comment the person's pr.botNudge setting names, once per head; asked again at the same head it posts nothing and says so.",
    input: { ...PR, head: HEAD },
    onlyReads: false,
    calledBy: "anyone",
    call: async (tend, input) => {
      const nudge = nudgeOf(tend);
      return nudge === null
        ? refused(
            "invalid",
            `the value chosen for ${BOT_NUDGE} does not read as text; choose it again in settings`,
          )
        : answered(await resolveBot(tend, refOf(input), input.head, nudge));
    },
  }),
};
