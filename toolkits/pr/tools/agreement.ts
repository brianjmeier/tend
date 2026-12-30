import {
  decodeWith,
  defineTool,
  nullable,
  refused,
  text,
  type Answer,
} from "tend";

import { agree, agreedOn, keepOurReview, prove, endReview } from "../agreeing";
import { PICTURE } from "../picture";
import { explainedCodec } from "../explained";
import { needsCodec, proofCodec, REVIEW_KINDS, safeCodec } from "../agreement";
import { olderOnBranch } from "../landing";
import { askYesOn, notYetAbout, sayNotYet, sayYes } from "../yes";
import { answered, PR } from "./answers";

const SAID = {
  ...PR,
  head: "string",
  covers: { type: "array", items: "string" },
  revision: { type: "string", optional: true },
} as const;

const TERMS_TOGETHER =
  "proof, needsYou and safe are given together: leave all three out only with explain, which leaves them as agreed";

const headOrNull = nullable(text);

const misread = (field: string, why: string): Answer =>
  refused("invalid", `${field} does not read: ${why}`);

export const agreementTools = {
  agree: defineTool({
    says: 'Say, before you build or fix, how the change on your worktree\'s branch is proven and whether it needs the person. Without an agreement, Tend asks its Tendy to name the proof. With one, Tend waits for proof at this head, review and any required yes before marking it ready for GitHub review. If the person made it a draft, Tend asks before it leaves draft. proof is what would convince a doubtful reader: { kind: "check", check } for a check GitHub runs, which Tend reads itself, or { kind: "shown", what } for what you show at the head and record with pr.proved. Name the behavior you will test in the person’s words, such as a before and after comparison, a run against a copy of real data, or a demo. Prefer what a machine can repeat. A change to permissions or to who sees customer data asks for stronger proof, not for the person: every role against every route, or a formal model. needsYou is empty unless it holds a deploy hazard (hazard: a risky migration, a deploy order, infrastructure), something that cannot be undone (undo: deleting real data, messaging people) or a choice only the person can make (choice: a new look, how the product behaves); files the paths it is in: their yes covers what those files hold, so a later push that leaves them alone asks nothing again. Tend asks them itself once there is something to see, so never ask for that yes or hold a draft for it. safe says, for each new migration that only adds, by path, why it is safe: Tend reads the SQL itself, and one that only adds needs no yes once the Reviewer accepts the reason. Any other migration, and infrastructure, asks the person. Call it again to change any of it: a Reviewer then reads the change again. It ends no hold an earlier version kept: olderHolds names each that still stands on its pull request and what ends it. explain is what the person reads before their yes. Give it once the commit you hand in is proved, and again at each new one. Given alone, it leaves the rest as agreed. Adding, changing or removing a drawing sends it back for review, but editing the words alone does not. Write for someone who uses the product and has never seen its code: whole sentences, at most 200 characters each, without file names or counts of tests. When their yes will be needed and explain is missing, the answer says so.',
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
          '{ head, changes, risks, checked, picture }. head: the full commit id. changes: what people will notice, or that they notice nothing. risks: [{ risk, prevention }], 1 to 6, the worst first, each risk you considered. risk: what they would notice if it happens. prevention: what in the change or its proof stops it, never a promise, or null when nothing does, which the card says. checked: what already ran and answers all of that; run nothing new for it. { kind: "shown", what } names a proof recorded with its result by pr.proved, { kind: "check", check, showed } a check on GitHub, { kind: "reviewer", showed } the garden\'s own Reviewer. Where any of it has no answer: { kind: "none", untried, would }, such as "Nobody has tried this with a customer\'s old data." and "A run on a copy would show it." ' +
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
    says: "The person looked at a change that needs them and does not say yes at this head: it stays open, whoever works on it is told, and they are asked again tomorrow or at its next head. Refused to anyone but the person.",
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
          "What it is about. change: what was asked of the change, in the words of its card. checks: red checks alone, each its Tendy's until it passes; another question stays open, and its card comes once the checks are in. merge: defer the merge decision without notifying anyone.",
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
  askYes: defineTool({
    says: "Ask about a change that needs the person's decision, request missing proof from its Tendy, or close the question once no longer needed.",
    input: PR,
    onlyReads: false,
    calledBy: "toolkit:build-and-land",
    call: (tend, input) => askYesOn(tend, input),
  }),
  agreed: defineTool({
    says: "What a change's agreement says at a head: whether Build and land may ask for review, the terms that review covers, whether its proof is named, which proofs that head still owes, those an earlier version waits for among them, the agreement in words, whether the garden's own Reviewer was asked, whether it accepted this head on the current terms, and supersededRound: the round that asked for changes to different terms at this head, or null.",
    input: { ...PR, branch: "string", head: "string" },
    onlyReads: true,
    calledBy: "toolkit:build-and-land",
    call: async (tend, input) => answered(await agreedOn(tend, input)),
  }),
  endReview: defineTool({
    says: "Releases an unfinished review when Build and land closes its owning garden, only if that review still matches.",
    input: {
      ...PR,
      branch: { type: "schema", schema: headOrNull.schema },
      head: { type: "schema", schema: headOrNull.schema },
      round: "number",
      assignedTerms: {
        type: "schema",
        schema: { type: ["string", "null"] },
        optional: true,
      },
      by: { type: "schema", schema: { type: ["string", "null"] } },
    },
    onlyReads: false,
    calledBy: "toolkit:build-and-land",
    call: async (tend, input) => {
      const by = decodeWith(nullable(text), input.by);
      if (by.kind === "refused") return misread("by", by.why);
      const branch = decodeWith(headOrNull, input.branch);
      if (branch.kind === "refused") return misread("branch", branch.why);
      const head = decodeWith(headOrNull, input.head);
      if (head.kind === "refused") return misread("head", head.why);
      const terms = decodeWith(nullable(text), input.assignedTerms ?? null);
      if (terms.kind === "refused") return misread("assignedTerms", terms.why);
      return answered(
        await endReview(tend, {
          ...input,
          by: by.value,
          branch: branch.value,
          head: head.value,
          assignedTerms:
            input.assignedTerms === undefined ? undefined : terms.value,
        }),
      );
    },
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
