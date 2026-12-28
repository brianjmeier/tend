import {
  callerOf,
  parseCommitId,
  unnamedReference,
  unnamedWords,
  type Json,
  type Tend,
  type TendyId,
} from "tend";

import { headMoved } from "../github/looks";

import { reviewedFor } from "./agreed-for";
import {
  acceptedNow,
  agreed,
  AGREED_PREFIX,
  branchKey,
  decodeAgreement,
  describesNeed,
  ourReview,
  shownAt,
  needsResult,
  shownProof,
  proofDetails,
  termsId,
  unshown,
  type Agreement,
  type KeptAgreement,
  type Need,
  type Older,
  type OurReview,
  type Proof,
  type Safe,
} from "./agreement";
import { invalid, repositoryIn, type PrRef, type Refused } from "./reads";
import { manualNow } from "./manual";
import { carriedWrite } from "./old-trains";
import { olderOf } from "./older";
import { readRecord } from "./record";
import { originOf } from "./reviewing";
import { blank, wrote, type Wrote } from "./send";

export type Naming = {
  readonly proof: readonly Proof[];
  readonly needsYou: readonly Need[];
  readonly safe: readonly Safe[];
};

const LINE_AT_MOST = 200;

const EVIDENCE_AT_MOST = 2_000;

export const NO_PROOF =
  "name at least one proof: a check GitHub runs, or something you show at the head, such as a before and after comparison";

export const NO_FILES =
  "name the files each need is in, as paths where ** is any folders and * any name: the person's yes covers what those files hold, and only a change to them asks again";

export const NOT_ON_GITHUB =
  "your worktree's repository is not on GitHub, so no pull request carries an agreement";

export const BY_ITS_TENDY =
  "only the Tendy whose worktree holds the change names how it is proven";

export const NAME_IT_FIRST =
  "say first how this change is proven, and whether it needs the person, with pr.agree; then hand it in";

const oneLine = (what: string, value: string): string | null =>
  blank(value) || /[\r\n<>]/.test(value) || [...value].length > LINE_AT_MOST
    ? `${what} is one line of at most ${LINE_AT_MOST} characters, without <, > or a line break`
    : null;

const proofName = (one: Proof): string =>
  one.kind === "check" ? one.check : one.what;

const wrongIn = (named: Naming): string | null => {
  if (named.proof.length === 0) return NO_PROOF;
  const names = named.proof.map((one) => `${one.kind} ${proofName(one)}`);
  if (new Set(names).size !== names.length) return "each proof is named once";
  const lines = [
    ...named.proof.map((one) => oneLine("a proof", proofName(one))),
    ...named.needsYou.flatMap((one) => [
      oneLine("what needs the person", one.what),
      ...(one.change === undefined
        ? []
        : [
            oneLine("before the change", one.change.before),
            oneLine("after the change", one.change.after),
          ]),
      oneLine("what the person looks at", one.look),
      one.files.length === 0 ? NO_FILES : null,
      ...one.files.map((path) => oneLine("a path", path)),
    ]),
    ...named.safe.flatMap((one) => [
      oneLine("a path", one.path),
      oneLine("why it is safe", one.why),
    ]),
  ];
  const wrong = lines.find((one) => one !== null);
  if (wrong !== undefined) return wrong;
  const unnamed = unnamedReference(
    named.needsYou.flatMap((one) => [describesNeed(one), one.look]),
  );
  return unnamed === null ? null : unnamedWords(unnamed);
};

export type OnBranch = {
  readonly owner: string;
  readonly repo: string;
  readonly branch: string;
};

/** An older hold, and the pull request it stands on. */
export type OnPull = { readonly on: PrRef; readonly older: Older };

/** Reads what an earlier version still holds the pull requests of a branch for. */
export type OlderOn = (
  tend: Tend,
  on: OnBranch,
  kept: Agreement,
) => Promise<readonly OnPull[]>;

type On = OnBranch & {
  readonly kind: "on";
  readonly by: string;
  readonly key: string;
};

const onBranch = async (tend: Tend): Promise<On | Refused> => {
  const me = callerOf(tend);
  if (me === null) return invalid(BY_ITS_TENDY);
  const here = await tend.worktree();
  if (here.kind === "none") return invalid(here.why);
  const repository =
    repositoryIn(here.remote) ?? (await originOf(tend, here.remote));
  if (repository === null) return invalid(NOT_ON_GITHUB);
  const [owner, repo] = repository.split("/") as [string, string];
  return {
    kind: "on",
    by: `tendy:${me}`,
    owner,
    repo,
    branch: here.branch,
    key: branchKey(owner, repo, here.branch),
  };
};

const unkept = (key: string): Refused => ({
  kind: "refused",
  missingPull: false,
  refusing: "unreachable",
  why: `pr could not keep ${key}, so nothing changed: call it again`,
});

const readAgreement = async (
  tend: Pick<Tend, "store">,
  key: string,
): Promise<KeptAgreement> => decodeAgreement(key, await tend.store.get(key));

type AgreementChanged = {
  readonly kind: "changed";
  readonly was: Agreement;
  readonly now: Agreement;
};

export const changeAgreement = async (
  tend: Pick<Tend, "store">,
  key: string,
  move: (kept: Agreement) => Agreement | Refused,
): Promise<AgreementChanged | Refused> => {
  const seen: { outcome: AgreementChanged | Refused } = {
    outcome: unkept(key),
  };
  const written = await carriedWrite(tend, (stored) => {
    const read = decodeAgreement(key, stored.get(key));
    if (read.kind === "refused") {
      seen.outcome = read;
      return new Map();
    }
    const now = move(read.agreement);
    if ("kind" in now) {
      seen.outcome = now;
      return new Map();
    }
    seen.outcome = { kind: "changed", was: read.agreement, now };
    return new Map([[key, now as unknown as Json]]);
  });
  return written.kind === "written" ? seen.outcome : unkept(key);
};

export const agree = async (
  tend: Tend,
  named: Naming,
  olderOn: OlderOn,
): Promise<Wrote> => {
  const on = await onBranch(tend);
  if (on.kind === "refused") return on;
  const wrong = wrongIn(named);
  if (wrong !== null) return invalid(wrong);
  const at = tend.world.clock.now();
  const changed = await changeAgreement(tend, on.key, (kept) =>
    agreed(kept, { ...named, by: on.by, at }),
  );
  if (changed.kind === "refused") return changed;
  const review = changed.was.review;
  return wrote({
    agreed: on.branch,
    reviewedAgain:
      review !== null &&
      termsId(changed.was.terms) !== termsId(changed.now.terms),
    olderHolds: (await olderOn(tend, on, changed.now)).map(
      ({ on: pull, older }) => ({
        on: `${pull.owner}/${pull.repo}#${pull.number}`,
        by: older.by,
        ends: older.ends,
      }),
    ),
  });
};

const notAgreedWords = (what: string, kept: Agreement): string => {
  const names = (kept.terms?.proof ?? []).flatMap((one) =>
    one.kind === "shown" ? [one.what] : [],
  );
  if (names.length === 0)
    return `no proof you show is agreed for this change, so "${what}" records nothing: name it with pr.agree first`;
  return `"${what}" is not a proof agreed for this change: write one of ${names.map((one) => `"${one}"`).join(", ")}, or change the agreement with pr.agree`;
};

export const prove = async (
  tend: Tend,
  one: {
    readonly what: string;
    readonly head: string;
    readonly evidence: string;
    readonly result?: string;
  },
): Promise<Wrote> => {
  const on = await onBranch(tend);
  if (on.kind === "refused") return on;
  if (typeof parseCommitId(one.head) !== "string")
    return invalid(
      `${one.head} is not a commit: give the full commit id you proved it at`,
    );
  if (blank(one.evidence) || [...one.evidence].length > EVIDENCE_AT_MOST)
    return invalid(
      `the evidence says what you ran and what it showed, with a link where there is one, in at most ${EVIDENCE_AT_MOST} characters`,
    );
  if (one.result !== undefined) {
    const wrong = oneLine("the result", one.result);
    if (wrong !== null) return invalid(wrong);
  }
  const at = tend.world.clock.now();
  const changed = await changeAgreement(tend, on.key, (kept) => {
    if (
      !kept.terms?.proof.some(
        (proof) => proof.kind === "shown" && proof.what === one.what,
      )
    )
      return invalid(notAgreedWords(one.what, kept));
    if (needsResult(kept) && one.result === undefined)
      return invalid(
        "Give result for the decision card: what happened when you tried it, in plain words. Keep commands and logs in evidence.",
      );
    return shownAt(kept, {
      ...one,
      evidence: one.evidence.trim(),
      by: on.by,
      at,
    });
  });
  if (changed.kind === "refused") return changed;
  headMoved(tend);
  return wrote({
    proved: one.what,
    head: one.head,
    owes: unshown(changed.now, one.head).map((left) => left.what),
  });
};

/** What a hand-in still owes at its head, or the refusal of one whose proof nobody named. */
export const owedAtHandIn = async (
  tend: Pick<Tend, "store">,
  owner: string,
  repo: string,
  branch: string,
  head: string,
): Promise<
  { readonly kind: "owes"; readonly owes: readonly string[] } | Refused
> => {
  const kept = await readAgreement(tend, branchKey(owner, repo, branch));
  if (kept.kind === "refused") return kept;
  return kept.agreement.terms === null
    ? invalid(NAME_IT_FIRST)
    : {
        kind: "owes",
        owes: unshown(kept.agreement, head).map((one) => one.what),
      };
};

const proofLine = (kept: Agreement, head: string, proof: Proof): string => {
  if (proof.kind === "check")
    return `- the check ${proof.check}, which Tend reads on GitHub itself`;
  const shown = shownProof(kept, head, proof.what);
  return `- ${proof.what}: ${proofDetails(shown)}`;
};

/** The agreement as its Reviewer reads it, with what was shown at the head it reads. */
const agreementWords = (kept: Agreement, head: string): string => {
  const { terms } = kept;
  if (terms === null) return "";
  return [
    "How it is proven:",
    ...terms.proof.map((one) => proofLine(kept, head, one)),
    ...(terms.needsYou.length === 0
      ? ["It says it does not need the person."]
      : [
          "It needs the person for:",
          ...terms.needsYou.map(
            (one) => `- ${describesNeed(one)} (${one.why})`,
          ),
        ]),
    ...(terms.safe.length === 0
      ? []
      : [
          "It says these migrations only add, so they need no yes:",
          ...terms.safe.map((one) => `- ${one.path}: ${one.why}`),
        ]),
  ].join("\n");
};

const olderProof = ({ by, waits }: Older): readonly string[] =>
  waits.kind === "lift" && waits.hold.who === "tender" ? [by] : [];

/** What Build and land asks of an agreement before a Reviewer reads the change, and after. */
export const agreedOn = async (
  tend: Tend,
  at: OnBranch & { readonly number: number; readonly head: string },
): Promise<Wrote> => {
  const read = await readAgreement(
    tend,
    branchKey(at.owner, at.repo, at.branch),
  );
  if (read.kind === "refused") return read;
  const kept = read.agreement;
  const record = await readRecord(tend, at);
  if (record.kind === "refused") return record;
  const older = olderOf(tend, record.record.carried, kept, at.head);
  const owes = [
    ...unshown(kept, at.head).map((one) => one.what),
    ...older.flatMap(olderProof),
  ];
  const control = await manualNow(tend, at, kept);
  return wrote({
    manual: control !== null,
    canReview: control === null,
    terms: termsId(kept.terms),
    named: kept.terms !== null,
    owes: [...new Set(owes)],
    words: agreementWords(kept, at.head),
    reviewed: kept.review !== null,
    supersededRound:
      kept.review?.kind === "changes" &&
      kept.review.head === at.head &&
      kept.review.terms !== termsId(kept.terms)
        ? kept.review.round
        : null,
    accepted: acceptedNow(kept, at.head),
  });
};

export const keepOurReview = async (
  tend: Tend,
  at: OnBranch & Pick<PrRef, "number">,
  review: Omit<OurReview, "terms" | "garden">,
  assignedTerms: string | null,
): Promise<Wrote> => {
  const garden = callerOf(tend) ?? tend.caller.garden;
  const key = branchKey(at.owner, at.repo, at.branch);
  await reviewedFor(tend, key, at.number);
  const changed = await changeAgreement(tend, key, (kept) =>
    ourReview(kept, { ...review, garden }, assignedTerms),
  );
  return changed.kind === "refused" ? changed : wrote({ kept: review.kind });
};

/** Once a garden ends, what its Reviewer had not accepted is held for a Reviewer no longer: another garden may take the change, and the rest of its agreement stands. */
export const endReviews = async (
  tend: Tend,
  garden: TendyId,
): Promise<void> => {
  const keys = (await tend.store.keys()).filter((key) =>
    key.startsWith(AGREED_PREFIX),
  );
  for (const key of keys) {
    const read = await readAgreement(tend, key);
    if (
      read.kind === "kept" &&
      read.agreement.review?.garden === garden &&
      read.agreement.review.kind !== "accepted"
    )
      await changeAgreement(tend, key, (kept) =>
        kept.review?.garden === garden && kept.review.kind !== "accepted"
          ? { ...kept, review: null }
          : kept,
      );
  }
};
