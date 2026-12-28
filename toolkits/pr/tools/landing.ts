import {
  decodeWith,
  defineTool,
  nullable,
  refused,
  text,
  words,
  type Tend,
} from "tend";

import { BLOCK_FORMS } from "../blocks";
import {
  autoMerge,
  waitFor,
  BOT_NUDGE,
  draft,
  GIVEN_SCHEMA,
  givenCodec,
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
    says: `Say what a pull request you tend, or one kept in the garden you head, waits for: on is a ticket key, until it closes, a pull request like #41, until it merges, review: <login>, until that person, already asked for a review, approves it or asks for changes, approvals: <n>, until it has that many at its head, check: <check>, until it passes there, or until <time in UTC>, such as its turn at a review bot that reads only so often. A comment of theirs ends nothing: you are told of it once, and lift the wait with pr.unblock only if a comment was all you were told to wait for. An agreed change can merge once nothing holds it, a review still asked for or not: told to wait for someone's review, or for another change to go first, call this, as saying so holds nothing. While it waits it is out of the merge queue, open for a review and a draft for anything else, and you are mailed when the wait ends. A time also excuses what it owes you until it comes, and a ticket or pull request for ${WAIT_LASTS_WORDS}; then that comes back, and saying the wait again renews it. A review, approvals or a check excuses your rest for ${WAIT_LASTS_WORDS} but not what it owes you, and saying it again renews it too. The ticket its own branch names is refused, as it closes only when this pull request merges. What proves the change, and what needs the person's yes, is said with pr.agree, never held here. Stop waiting with pr.unblock.`,
    input: {
      ...PR,
      on: {
        type: "string",
        description: `What it waits for: ${BLOCK_FORMS}.`,
      },
    },
    onlyReads: false,
    calledBy: "anyone",
    call: async (tend, input) =>
      answered(await waitFor(tend, refOf(input), input.on)),
  }),
  unblock: defineTool({
    says: "Stop a pull request you tend, or one kept in the garden you head, from waiting for one thing, written as pr.view lists it, whoever set it. What the person set, only the person lifts; an arrow of the merge train comes off with pr.trainUnedge. A hold an earlier version kept is lifted by whoever was to clear it, a proof one by whoever set it. The person lifts any of them, the arrow with it. The person's yes is not a wait: they give it on their card or on the pull request.",
    input: { ...PR, by: BY },
    onlyReads: false,
    calledBy: "anyone",
    call: async (tend, input) =>
      answered(await unblock(tend, refOf(input), input.by)),
  }),
  keepBlocks: defineTool({
    says: 'Judge what blocks a pull request at its head now and write what that asks: out of the merge queue, draft or ready, auto-merge off or on, one comment saying why; a check that passed or a ticket that closed stops holding it and its setter is told. from is { kind: "github" } to read GitHub now, or { kind: "given", facts, open } with facts (github.pulls\' facts as JSON) and open (its repository\'s open pull request numbers), which are read again by no one only when Tend\'s own code passes them; from a Tendy they are ignored and GitHub is read.',
    input: {
      ...PR,
      from: {
        type: "schema",
        schema: GIVEN_SCHEMA,
        description: '{ kind: "github" } or { kind: "given", facts, open }',
      },
    },
    onlyReads: false,
    calledBy: "anyone",
    call: async (tend, input) => {
      const from = decodeWith(givenCodec, input.from);
      if (from.kind === "refused")
        return refused(
          "invalid",
          `from is { kind: "github" } or { kind: "given", facts, open }: ${from.why}`,
        );
      return answered(await keepBlocks(tend, refOf(input), from.value));
    },
  }),
  merge: defineTool({
    says: "The person merges at a head or joins the queue. Only Tend's own looks can do so automatically, after the agreed verification, review, any required yes, waits and GitHub gates pass at that head. A manual change is the person's alone: a change request GitHub still shows holds it, the person's press included; a review still asked of someone holds nothing.",
    input: {
      ...PR,
      how: {
        type: "schema",
        schema: { type: ["string", "null"], enum: [...MERGE_WAYS, null] },
        description:
          "null to merge the way the pull request and its repository do, or the way the person picked.",
      },
      head: "string",
    },
    onlyReads: false,
    calledBy: "anyone",
    call: async (tend, input) => {
      const how = decodeWith(way, input.how);
      return how.kind === "refused"
        ? refused("invalid", how.why)
        : answered(await merge(tend, refOf(input), how.value, input.head));
    },
  }),
  ready: defineTool({
    says: "The person marks a manual change ready for review or takes over an agreed change. Only Tend's own look can ready one automatically, after its verification, review and any required yes, never over a wait that keeps it a draft.",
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
  autoMerge: defineTool({
    says: "The person's Auto merge press: GitHub merges the pull request once it may, or no longer does. Either press takes the change over. Refused to anyone but the person, and turning on is refused to a draft or one anything blocks.",
    input: { ...PR, on: "boolean" },
    onlyReads: false,
    calledBy: "anyone",
    call: async (tend, input) =>
      answered(await autoMerge(tend, refOf(input), input.on)),
  }),
  askBot: defineTool({
    says: "Ask the review bot for a review: posts exactly the comment the person's pr.botAsk setting names, which names the bot with @. Up to three confirmed asks per head, at least 15 minutes apart. Up to three asks the bot answers with its review limit reached spend none of the three, and the next waits until the time the bot names if that is later. Tend posts only while the pull request is open, not a draft, has no conflicts, every check but the bot's own is green, the bot's own check is not running, the head is as old as pr.botNudgeAfter and the bot has left no review on that commit. Called by hand or by Tend's clock, the rule decides: where no ask is due it posts nothing and says why. A lost response spends no ask and starts no wait until GitHub shows the comment. Tend checks before retrying. After three confirmed asks with no review on the commit, Tend's clock asks the bot to resolve its threads.",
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
