import {
  decodeWith,
  defineTool,
  nullable,
  refused,
  text,
  type Answer,
} from "tend";

import { agree, agreedOn, keepOurReview, prove } from "../agreeing";
import { needsCodec, proofCodec, REVIEW_KINDS, safeCodec } from "../agreement";
import { letTendLand, requestAgreement, whoLands } from "../manual-list";
import { olderOnBranch } from "../landing";
import { askYesOn, handBack, sayNotYet, sayYes, waitForChecks } from "../yes";
import { answered, PR } from "./answers";

const SAID = {
  ...PR,
  head: "string",
  covers: { type: "array", items: "string" },
} as const;

const headOrNull = nullable(text);

const NUMBERS = {
  owner: "string",
  repo: "string",
  numbers: { type: "array", items: "number" },
} as const;

const misread = (field: string, why: string): Answer =>
  refused("invalid", `${field} does not read: ${why}`);

export const agreementTools = {
  agree: defineTool({
    says: 'Say, before you build or fix, how the change on your worktree\'s branch is proven and whether it needs the person. Without an agreement it stays manual. With one, Tend waits for proof at this head, review and any required yes before marking it ready for GitHub review. Only the person hands back a change they took over. proof is what would convince a doubtful reader: { kind: "check", check } for a check GitHub runs, which Tend reads itself, or { kind: "shown", what } for what you show at the head and record with pr.proved, such as a before and after comparison, a run against a copy of real data, or a demo. Prefer what a machine can repeat. A change to permissions or to who sees customer data asks for stronger proof, not for the person: every role against every route, or a formal model. needsYou is empty unless it holds a deploy hazard (hazard: a risky migration, a deploy order, infrastructure), something that cannot be undone (undo: deleting real data, messaging people) or a choice only the person can make (choice: a new look, how the product behaves); look says what they look at to decide, and files the paths it is in: their yes covers what those files hold, so a later push that leaves them alone asks nothing again. Tend asks them itself once there is something to see, so never ask for that yes or hold a draft for it. safe says, for each new migration that only adds, by path, why it is safe: Tend reads the SQL itself, and one that only adds needs no yes once the Reviewer accepts the reason. Any other migration, and infrastructure, asks the person. Call it again to change any of it: a Reviewer then reads the change again. It ends no hold an earlier version kept: olderHolds names each that still stands on its pull request and what ends it.',
    input: {
      proof: {
        type: "schema",
        schema: { type: "array" },
        description:
          '[{ kind: "check", check }, { kind: "shown", what }], at least one',
      },
      needsYou: {
        type: "schema",
        schema: { type: "array" },
        description:
          '[{ why: "hazard", "undo" or "choice", what, look, files }], files as paths where ** is any folders and * any name, or [] when it does not need the person',
      },
      safe: {
        type: "schema",
        schema: { type: "array" },
        description: "[{ path, why }], or []",
      },
    },
    onlyReads: false,
    calledBy: "anyone",
    call: async (tend, input) => {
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
          olderOnBranch,
        ),
      );
    },
  }),
  proved: defineTool({
    says: "Record that a proof you agreed with pr.agree holds at a commit of the branch your worktree stands on: what is the proof as you named it, head the full commit id you showed it at, evidence what you ran and what it showed, with a link where there is one. Its answer says what that commit still owes. A new commit owes every proof again. A check GitHub runs is read by Tend and never recorded here.",
    input: { what: "string", head: "string", evidence: "string" },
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
      asked: { type: "array", items: "string" },
    },
    onlyReads: false,
    calledBy: "anyone",
    call: async (tend, input) => {
      const head = decodeWith(headOrNull, input.head);
      return head.kind === "refused"
        ? misread("head", head.why)
        : answered(await sayNotYet(tend, { ...input, head: head.value }));
    },
  }),
  waitForChecks: defineTool({
    says: "The person keeps waiting for red checks GitHub does not require, at this head. Whoever works on the change is told. Refused to anyone but the person.",
    input: {
      ...PR,
      head: "string",
      checks: { type: "array", items: "string" },
    },
    onlyReads: false,
    calledBy: "anyone",
    call: async (tend, input) => answered(await waitForChecks(tend, input)),
  }),
  handBack: defineTool({
    says: "Only the person hands a manual change back to Tend. It must have an agreement and must meet it at its head before Tend marks it ready and lands it.",
    input: PR,
    onlyReads: false,
    calledBy: "anyone",
    call: async (tend, input) => answered(await handBack(tend, input)),
  }),
  requestAgreement: defineTool({
    says: "The person asks the Tendies on manual pull requests to name the proof for each. A change they took over stays theirs until they hand it back.",
    input: NUMBERS,
    onlyReads: false,
    calledBy: "anyone",
    call: (tend, input) => requestAgreement(tend, input),
  }),
  whoLands: defineTool({
    says: "The person says who lands the manual pull requests their card lists. tend hands each back, and asks the Tendy on one with nothing agreed to name its proof; one they took over since stays theirs. person keeps each manual until they hand it back.",
    input: { ...NUMBERS, who: { type: "string", enum: ["tend", "person"] } },
    onlyReads: false,
    calledBy: "anyone",
    call: (tend, input) => whoLands(tend, input),
  }),
  letTendLand: defineTool({
    says: "The person lets Tend land one manual pull request with nothing agreed yet: its Tendy is asked to name the proof first.",
    input: PR,
    onlyReads: false,
    calledBy: "anyone",
    call: (tend, input) => letTendLand(tend, input),
  }),
  askYes: defineTool({
    says: "Raises the one card that asks the person about a change: their yes before it leaves draft where it needs one, or, on a manual change that is ready to land, whether to merge it or hand it back. Closes it once it is not theirs to answer.",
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
      owner: "string",
      repo: "string",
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
