import {
  decodeWith,
  defineTool,
  nullable,
  refused,
  text,
  type Answer,
} from "tend";

import { agree, agreedOn, keepOurReview, prove } from "../agreeing";
import { PICTURE } from "../picture";
import { explainedCodec } from "../explained";
import { needsCodec, proofCodec, REVIEW_KINDS, safeCodec } from "../agreement";
import { whoLands } from "../manual-list";
import { olderOnBranch } from "../landing";
import { askYesOn, notYetAbout, sayNotYet, sayYes } from "../yes";
import { answered, PR } from "./answers";

const SAID = {
  ...PR,
  head: "string",
  covers: { type: "array", items: "string" },
} as const;

const TERMS_TOGETHER =
  "proof, needsYou and safe are given together: leave all three out only with explain, which leaves them as agreed";

const headOrNull = nullable(text);

const misread = (field: string, why: string): Answer =>
  refused("invalid", `${field} does not read: ${why}`);

export const agreementTools = {
  agree: defineTool({
    says: 'Say, before you build or fix, how the change on your worktree\'s branch is proven and whether it needs the person. Without an agreement it stays manual. With one, Tend waits for proof at this head, review and any required yes before marking it ready for GitHub review. Only the person hands back a change they took over. proof is what would convince a doubtful reader: { kind: "check", check } for a check GitHub runs, which Tend reads itself, or { kind: "shown", what } for what you show at the head and record with pr.proved. Name the behavior you will test in the person’s words, such as a before and after comparison, a run against a copy of real data, or a demo. Prefer what a machine can repeat. A change to permissions or to who sees customer data asks for stronger proof, not for the person: every role against every route, or a formal model. needsYou is empty unless it holds a deploy hazard (hazard: a risky migration, a deploy order, infrastructure), something that cannot be undone (undo: deleting real data, messaging people) or a choice only the person can make (choice: a new look, how the product behaves); files the paths it is in: their yes covers what those files hold, so a later push that leaves them alone asks nothing again. Tend asks them itself once there is something to see, so never ask for that yes or hold a draft for it. safe says, for each new migration that only adds, by path, why it is safe: Tend reads the SQL itself, and one that only adds needs no yes once the Reviewer accepts the reason. Any other migration, and infrastructure, asks the person. Call it again to change any of it: a Reviewer then reads the change again. It ends no hold an earlier version kept: olderHolds names each that still stands on its pull request and what ends it. explain is what the person reads before their yes. Give it once the commit you hand in is proved, and again at each new one. Given alone, it leaves the rest as agreed. Adding, changing or removing a drawing sends it back for review, but editing the words alone does not. Write for someone who uses the product and has never seen its code: whole sentences, at most 200 characters each, without file names or counts of tests. When their yes will be needed and explain is missing, the answer says so.',
    input: {
      proof: {
        type: "schema",
        optional: true,
        schema: { type: "array" },
        description:
          '[{ kind: "check", check }, { kind: "shown", what }], at least one',
      },
      needsYou: {
        type: "schema",
        optional: true,
        schema: { type: "array" },
        description:
          '[{ why: "hazard", "undo" or "choice", what, look, files, change: { before, after } }]. what: what could go wrong or what to decide, as the person would notice it in the product. look: what they open or try, such as a demo, never a file. change: the effect before and after in a few words each, in Full details if there is a picture, otherwise beneath explain.changes; omit it only when there is no comparison. files: paths where ** is any folders and * any name. [] when it does not need the person',
      },
      safe: {
        type: "schema",
        optional: true,
        schema: { type: "array" },
        description: "[{ path, why }], or []",
      },
      explain: {
        type: "schema",
        optional: true,
        schema: { type: "object" },
        description:
          '{ head, changes, risk, checked, picture }. head: the full commit id. changes: what people will notice, or that they notice nothing. risk: what they would notice if it is wrong, the worst first, and every other way it could go wrong. checked: what already ran and answers all of that; run nothing new for it. { kind: "shown", what } names a proof recorded with its result by pr.proved, { kind: "check", check, showed } a check on GitHub, { kind: "reviewer", showed } the garden\'s own Reviewer. Where any of it has no answer: { kind: "none", untried, would }, such as "Nobody has tried this with a customer\'s old data." and "A run on a copy would show it." ' +
          PICTURE,
      },
    },
    onlyReads: false,
    calledBy: "anyone",
    call: async (tend, input) => {
      const explain =
        input.explain === undefined
          ? null
          : decodeWith(explainedCodec, input.explain);
      if (explain?.kind === "refused") return misread("explain", explain.why);
      const explained = explain?.value ?? null;
      const terms = [input.proof, input.needsYou, input.safe];
      if (explained !== null && terms.every((one) => one === undefined))
        return answered(await agree(tend, null, explained, olderOnBranch));
      if (terms.includes(undefined)) return refused("invalid", TERMS_TOGETHER);
      const proof = decodeWith(proofCodec, input.proof);
      if (proof.kind === "refused") return misread("proof", proof.why);
      const needsYou = decodeWith(needsCodec, input.needsYou);
      if (needsYou.kind === "refused") return misread("needsYou", needsYou.why);
      const safe = decodeWith(safeCodec, input.safe);
      if (safe.kind === "refused") return misread("safe", safe.why);
      return answered(
        await agree(
          tend,
          {
            proof: proof.value,
            needsYou: needsYou.value,
            safe: safe.value,
          },
          explained,
          olderOnBranch,
        ),
      );
    },
  }),
  proved: defineTool({
    says: "Record that a proof you agreed with pr.agree holds at a commit of the branch your worktree stands on: what is the proof as you named it, head the full commit id you showed it at, result what actually happened for the person, which their card tells as it is, evidence what you ran and what it showed, with a link where there is one. Its answer says what that commit still owes. A new commit owes every proof again. A check GitHub runs is read by Tend and never recorded here.",
    input: {
      what: "string",
      head: "string",
      evidence: "string",
      result: {
        type: "string",
        optional: true,
        description:
          "Give the observed outcome for the board in one plain line (200 characters), required for before-and-after changes. Keep hashes, commands and logs in evidence.",
      },
    },
    onlyReads: false,
    calledBy: "anyone",
    call: async (tend, input) => answered(await prove(tend, input)),
  }),
  sayYes: defineTool({
    says: "The person's yes to a change that needs them: it lands once everything else allows. covers is what the yes is about, as their card names it. Refused to anyone but the person.",
    input: SAID,
    onlyReads: false,
    calledBy: "anyone",
    call: async (tend, input) => answered(await sayYes(tend, input)),
  }),
  sayNotYet: defineTool({
    says: "The person looked at a change that needs them and does not say yes at this head: it stays open, whoever works on it is told, and they are asked again at its next head. Refused to anyone but the person.",
    input: {
      ...PR,
      head: {
        type: "schema",
        schema: headOrNull.schema,
        description:
          "The commit the card is about, or null where it is about none: then the one GitHub shows now.",
      },
      about: {
        type: "schema",
        schema: notYetAbout.schema,
        description:
          "What it is about. change: what was asked of the change, in the words of its card. checks: red checks alone, each its Tendy's until it passes; another question stays open, and its card comes once the checks are in. merge: the merge of a manual change, of which nobody is told.",
      },
    },
    onlyReads: false,
    calledBy: "anyone",
    call: async (tend, input) => {
      const head = decodeWith(headOrNull, input.head);
      if (head.kind === "refused") return misread("head", head.why);
      const about = decodeWith(notYetAbout, input.about);
      return about.kind === "refused"
        ? misread("about", about.why)
        : answered(
            await sayNotYet(tend, {
              ...input,
              head: head.value,
              about: about.value,
            }),
          );
    },
  }),
  whoLands: defineTool({
    says: "The person says who lands manual pull requests. tend gives each to Tend, which lands it once its agreed proof, review and any yes are in, and first asks the Tendy on one with nothing agreed to name its proof. takenToo is true for a press on that very change, which gives back also one the person took over; left out, one they took over since stays theirs. person keeps each manual until they give it back.",
    input: {
      owner: "string",
      repo: "string",
      numbers: { type: "array", items: "number" },
      who: { type: "string", enum: ["tend", "person"] },
      takenToo: { type: "boolean", optional: true },
    },
    onlyReads: false,
    calledBy: "anyone",
    call: (tend, input) =>
      whoLands(tend, { ...input, takenToo: input.takenToo === true }),
  }),
  askYes: defineTool({
    says: "Raises the one card that asks the person about a change: their yes before it leaves draft where it needs one, on a manual change that is ready to land, whether to merge it or hand it back, or, where Tend cannot tell whether the person took it over, who lands it. Closes it once it is not theirs to answer.",
    input: PR,
    onlyReads: false,
    calledBy: "toolkit:build-and-land",
    call: (tend, input) => askYesOn(tend, input),
  }),
  agreed: defineTool({
    says: "What a change's agreement says at a head: whether it is manual, whether Build and land may ask for review, the terms that review covers, whether its proof is named, which proofs that head still owes, those an earlier version waits for among them, the agreement in words, whether the garden's own Reviewer was asked, whether it accepted this head on the current terms, and supersededRound: the round that asked for changes to different terms at this head, or null.",
    input: { ...PR, branch: "string", head: "string" },
    onlyReads: true,
    calledBy: "toolkit:build-and-land",
    call: async (tend, input) => answered(await agreedOn(tend, input)),
  }),
  ourReview: defineTool({
    says: "Keeps where a garden's own Reviewer stands on a change: asked, accepted or changes, for a round at a head. What it accepted is the agreement as it stood when it was asked.",
    input: {
      ...PR,
      branch: "string",
      kind: { type: "string", enum: REVIEW_KINDS },
      head: "string",
      round: "number",
      assignedTerms: {
        type: "schema",
        schema: { type: ["string", "null"] },
        description:
          "The verification terms recorded on this review round, or null if unknown. Unknown terms authorize nothing.",
      },
      by: {
        type: "schema",
        schema: { type: ["string", "null"] },
        description: "The Reviewer's id, or null when it has ended.",
      },
    },
    onlyReads: false,
    calledBy: "toolkit:build-and-land",
    call: async (tend, input) =>
      answered(
        await keepOurReview(
          tend,
          input,
          {
            kind: input.kind,
            head: input.head,
            round: input.round,
            by: typeof input.by === "string" ? input.by : null,
          },
          typeof input.assignedTerms === "string" ? input.assignedTerms : null,
        ),
      ),
  }),
};
