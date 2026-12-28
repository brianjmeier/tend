import {
  askedOn,
  defineTool,
  doneAll,
  refused,
  nullable,
  struct,
  text,
  type Answer,
  type Tend,
} from "tend";

import { branchKey, decodeAgreement } from "../agreement";
import { isListed, manualNow } from "../manual";
import { readStand } from "../stand";
import {
  branchHeld,
  tendedByCaller,
  tendersOf,
  leave,
  leaveFor,
  linkOf,
  offHere,
  take,
  watchedTendings,
  worktreeOn,
  type BranchHeld,
} from "../tender";
import { LEAVE_SAYS } from "../left";
import { asksNow } from "../yes";
import { answered, PR, refOf } from "./answers";

export const TAKE_SAYS =
  "Tend a pull request, so its debts are yours to hear: you may tend any number, and it is refused while another Tendy tends it, naming that Tendy. When your worktree is of its repository, taking it puts your worktree on its branch, so you commit there and push that branch with branch.push; when it is not, the answer says so in stays, and your worktree stays where it was. Your worktree stands on one branch at a time: to work on another pull request you tend, take it again. One left alone is taken up again, though never by the Tendy that tended it when it was left.";

export const LEAVE_FOR_SAYS =
  "Leaves a pull request alone on this machine for the Tendy named in by, as pr.leave does; pr.leave runs it on the machines its Tendies one level down run on.";

export const OFF_HERE_SAYS =
  "Puts a Tendy's worktree on this machine back on its own branch when it stands on the branch named; leaving says whether that branch landed. pr.leave runs it on the machine its tender runs on.";

export const TENDED_SAYS =
  "The pull requests you tend, any number of them, and in worktreeOn the one your worktree stands on: what each owes is told to you, and nobody else may take it while you live.";

export const TENDER_SAYS =
  "Who tends one pull request now: tender is the id of the Tendy that tends it, or null when none does, link is its address, and asks is true while an open card asks the person about it.";

export const TENDINGS_SAYS =
  "Every pull request a live Tendy tends and still watches, open and not left, each with its tender: [{ tendy, owner, repo, number, link, fork, title, needsReview }]; needsReview means an agreed change awaits its first review; fork is true when it comes from a fork, false when not, and null until pr has read it.";

const heldAcross = async (
  tend: Tend,
  by: string,
  repository: string,
  branch: string,
  held: BranchHeld,
  silent: "passes" | "refuses",
): Promise<Answer> => {
  if (held.kind === "taken") return refused("denied", held.why);
  // A peer reports only its own records. No recursive fan-out.
  const answers = await Promise.all(
    tend
      .linked()
      .flatMap((peer) =>
        peer.kind === "notConnected"
          ? []
          : [
              askedOn(
                tend,
                peer.machine,
                "pr.checkBranch",
                { by, repository, branch, linked: false },
                "branch ownership",
                struct<{ why: string | null }>({ why: nullable(text) }),
              ),
            ],
      ),
  );
  for (const answer of answers) {
    if (answer.kind === "unread" && silent === "passes") continue;
    if (answer.kind === "unread")
      return refused(
        "unreachable",
        `${answer.why}. Tend cannot rule out that a Tendy there works on ${branch}, so nothing was changed, and calling again changes nothing until it answers`,
      );
    if (answer.there.why) return refused("denied", answer.there.why);
  }
  return doneAll({ available: true });
};

export const tendingTools = {
  checkBranch: defineTool({
    says: "Check the live pull request assignment before a worktree moves onto a branch.",
    input: {
      by: "string",
      repository: "string",
      branch: "string",
      linked: "boolean",
    },
    calledBy: "toolkits",
    onlyReads: true,
    call: async (tend, { by, repository, branch, linked }) => {
      const held = await branchHeld(tend, by, repository, branch);
      if (!linked)
        return doneAll({ why: held.kind === "taken" ? held.why : null });
      return heldAcross(tend, by, repository, branch, held, "refuses");
    },
  }),
  checkWrite: defineTool({
    says: "Check the live pull request assignment before a worktree writes the branch it stands on. A Tendy that tends the pull request on that branch writes it while another machine does not answer, since its take already asked them, and is refused when one answers that a Tendy there tends it.",
    input: { by: "string", repository: "string", branch: "string" },
    calledBy: "toolkits",
    onlyReads: true,
    call: async (tend, { by, repository, branch }) => {
      const held = await branchHeld(tend, by, repository, branch);
      return heldAcross(
        tend,
        by,
        repository,
        branch,
        held,
        held.kind === "yours" ? "passes" : "refuses",
      );
    },
  }),
  take: defineTool({
    says: TAKE_SAYS,
    input: PR,
    onlyReads: false,
    calledBy: "anyone",
    call: async (tend, input) => answered(await take(tend, refOf(input))),
  }),
  leave: defineTool({
    says: LEAVE_SAYS,
    input: { ...PR, why: "string" },
    onlyReads: false,
    calledBy: "anyone",
    call: async (tend, input) =>
      answered(await leave(tend, refOf(input), input.why)),
  }),
  tended: defineTool({
    says: TENDED_SAYS,
    input: {},
    onlyReads: true,
    calledBy: "anyone",
    call: async (tend) =>
      doneAll({
        tended: (await tendedByCaller(tend)).map((one) => ({
          owner: one.owner,
          repo: one.repo,
          number: one.number,
          link: one.link,
        })),
        worktreeOn: await worktreeOn(tend),
      }),
  }),
  tendings: defineTool({
    says: TENDINGS_SAYS,
    input: {},
    onlyReads: true,
    calledBy: "any-toolkit",
    call: async (tend) =>
      doneAll({
        tendings: await Promise.all(
          (await watchedTendings(tend)).map(
            async ({ tendy, tended, fork, record }) => {
              const stand = await readStand(tend, tended);
              const branch = record.tending?.branch ?? stand?.branch;
              const key =
                branch === undefined || fork === true
                  ? null
                  : branchKey(tended.owner, tended.repo, branch);
              const read =
                key === null
                  ? null
                  : decodeAgreement(key, await tend.store.get(key));
              const needsReview =
                read?.kind === "kept" &&
                read.agreement.review === null &&
                (await manualNow(tend, tended, read.agreement)) === null;
              return {
                tendy,
                ...tended,
                fork,
                title: stand?.title ?? null,
                needsReview,
              };
            },
          ),
        ),
      }),
  }),
  tender: defineTool({
    says: TENDER_SAYS,
    input: PR,
    onlyReads: true,
    calledBy: "anyone",
    call: async (tend, input) =>
      doneAll({
        tender: [...(await tendersOf(tend, refOf(input)))][0] ?? null,
        link: linkOf(refOf(input)),
        asks:
          asksNow(tend, refOf(input)) || (await isListed(tend, refOf(input))),
      }),
  }),
  leaveFor: defineTool({
    says: LEAVE_FOR_SAYS,
    input: { ...PR, why: "string", by: "string" },
    onlyReads: false,
    calledBy: "toolkits",
    call: async (tend, input) =>
      answered(await leaveFor(tend, refOf(input), input.why, input.by)),
  }),
  offHere: defineTool({
    says: OFF_HERE_SAYS,
    input: { tendy: "string", branch: "string", leaving: "string" },
    onlyReads: false,
    calledBy: "toolkits",
    call: async (tend, input) =>
      offHere(tend, input.tendy, input.branch, input.leaving),
  }),
};
