import { decodeWith, defineTool, refused, text, type Tend } from "tend";

import { BLOCK_FORMS } from "../blocks";
import {
  autoMerge,
  blockBy,
  waitFor,
  BOT_NUDGE,
  draft,
  GIVEN_SCHEMA,
  givenCodec,
  keepBlocks,
  merge,
  MERGE_WAYS,
  proved,
  ready,
  unblock,
} from "../landing";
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

const HEAD = {
  type: "string",
  description:
    "The head commit this comment is for, as pr.view shows it. If GitHub shows another head, nothing is posted.",
} as const;

export const landingTools = {
  block: defineTool({
    says: `Block a pull request by one thing, written in by as ${BLOCK_FORMS}. While anything blocks it Tend takes it out of the merge queue, turns auto-merge off and keeps it a draft, and no one merges, closes or readies it, the person included; one that waits only for a review stays open for it; once nothing blocks it Tend marks the draft it made ready and turns auto-merge on again. A pull request blocks until it merges, a ticket until it closes, a check until it passes at the head, a review until the person named, who is asked for one, approves it or asks for changes, an action until its doer or the person marks it done with pr.unblock. An action for the person also puts one card in their garden whose Done lifts it, so never ask them to go and mark it done. A ticket already closed or unknown is refused. A pull request nothing blocks merges by itself once its gates pass, a review still asked for or not: when it must wait, block it, as saying so holds nothing.`,
    input: { ...PR, by: BY },
    onlyReads: false,
    calledBy: "anyone",
    call: async (tend, input) =>
      answered(await blockBy(tend, refOf(input), input.by)),
  }),
  waitFor: defineTool({
    says: `Say what a pull request you tend waits for: on is a ticket like GAR-12, until it closes, a pull request like #41, until it merges, or review: <login>, until that person, already asked for a review, approves it or asks for changes. A comment of theirs ends nothing: you are told of it once, and lift the wait with pr.unblock only if a comment was all you were told to wait for. A pull request nothing blocks merges by itself once its gates pass, a review still asked for or not: told to wait for someone's review, call this, as saying so holds nothing. While it waits it is out of the merge queue, open for a review and a draft for anything else, and you are mailed when the wait ends. A ticket or pull request also excuses what it owes you for ${WAIT_LASTS_WORDS}; then that comes back, and saying the wait again renews it. The ticket its own branch names is refused, as it closes only when this pull request merges. Anything else you need from the person is an ask, not a wait. Stop waiting with pr.unblock.`,
    input: {
      ...PR,
      on: {
        type: "string",
        description:
          "The ticket like GAR-12, the pull request like #41 or the review like review: kim it waits for.",
      },
    },
    onlyReads: false,
    calledBy: "anyone",
    call: async (tend, input) =>
      answered(await waitFor(tend, refOf(input), input.on)),
  }),
  unblock: defineTool({
    says: "Remove one thing a pull request waits for, written as pr.view lists it. An action is removed by its doer or the person, and one for the person also by whoever set it or the Tendy that started its setter, once the person says it is done; a check by the person, or by itself when it passes; anything else by the person, whoever set it or the Tendy that started its setter. One wait can stand for several hands at once: yours lifts only your reason, and while another stands the wait stays and stillWaits says whose. A reason the merge train draws comes off only with its arrow, by pr.trainUnedge. The person's removal lifts every reason and takes the arrow off too.",
    input: { ...PR, by: BY },
    onlyReads: false,
    calledBy: "anyone",
    call: async (tend, input) =>
      answered(await unblock(tend, refOf(input), input.by)),
  }),
  proved: defineTool({
    says: "Record that a pull request's preview or testRecord block ended at its head as GitHub shows it now, with the link to the comment on that pull request that shows it; a new head blocks it again.",
    input: {
      ...PR,
      block: { type: "string", enum: ["preview", "testRecord"] },
      link: "string",
    },
    onlyReads: false,
    calledBy: "anyone",
    call: async (tend, input) =>
      answered(await proved(tend, refOf(input), input.block, input.link)),
  }),
  keepBlocks: defineTool({
    says: 'Judge what blocks a pull request at its head now and write what that asks: out of the merge queue, draft or ready, auto-merge off or on, one comment saying why; a check that passed or a ticket that closed stops blocking it and its setter is told. from is { kind: "github" } to read GitHub now, or { kind: "given", facts, open } with facts (github.pulls\' facts as JSON) and open (its repository\'s open pull request numbers), which are read again by no one only when Tend\'s own code passes them; from a Tendy they are ignored and GitHub is read.',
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
    says: "Merge a pull request at head, by squash, merge or rebase, or queue where its base branch takes a merge queue; refused when GitHub shows another head now. Only its tender (pr.tended), a listener of the Tendy that started its tender, or the person's own press merges it. Refused while a gate GitHub judges is unmet or anything blocks it at that head: a change request GitHub still shows holds it, the person's press included; a review still asked of someone holds nothing. While it rides a merge train, only the person merges it. An ADR lands only with the person's consent, by their own press or by adr true once the person picks Merge it on build-and-land's ask. That consent waives nothing else. Nobody else can set adr true, and nobody's word that the person agreed counts; every other merge passes adr false and expectedTender null. Where its base branch takes a merge queue, it joins the queue at that head instead and answers queued with its position: the queue lands it with its own method, so that is done. When GitHub answers no, the refusal is denied in GitHub's words.",
    input: {
      ...PR,
      how: { type: "string", enum: MERGE_WAYS },
      head: "string",
      adr: "boolean",
      expectedTender: {
        type: "schema",
        schema: { type: ["string", "null"] },
        description:
          "The tender build-and-land checked for ADR consent, or null if nobody tends it.",
      },
    },
    onlyReads: false,
    calledBy: "anyone",
    call: async (tend, input) =>
      answered(
        await merge(
          tend,
          refOf(input),
          input.how,
          input.head,
          input.adr,
          input.expectedTender,
        ),
      ),
  }),
  ready: defineTool({
    says: "Mark a draft pull request ready for review. Refused while CI is not green, it is stacked, or anything but a review blocks it at its head, the person included. While its auto-merge is on or it is still in the merge queue it is also refused to one that waits for a review and, unless the person marks it ready, to an ADR or one whose change request stands.",
    input: PR,
    onlyReads: false,
    calledBy: "anyone",
    call: async (tend, input) => answered(await ready(tend, refOf(input))),
  }),
  draft: defineTool({
    says: `Put a pull request back to draft, out of the merge queue first. With blockedBy blank that is all. Otherwise it waits for what blockedBy says, written as ${BLOCK_FORMS}; any other words become an action for you, and it waits until you mark it done with pr.unblock.`,
    input: { ...PR, blockedBy: "string" },
    onlyReads: false,
    calledBy: "anyone",
    call: async (tend, input) =>
      answered(await draft(tend, refOf(input), input.blockedBy)),
  }),
  autoMerge: defineTool({
    says: "The person's Auto merge press: GitHub merges the pull request once it may, or no longer does. Refused to anyone but the person, and turning on is refused to a draft or one anything blocks.",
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
