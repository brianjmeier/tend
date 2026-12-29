import {
  callerOf,
  parseCommitId,
  unnamedReference,
  unnamedWords,
  type Json,
  type Stored,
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
  isToEveryChange,
  ourReview,
  shownAt,
  needsResult,
  shownProof,
  proofDetails,
  reviewRevision,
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
import {
  EXPLAIN_IT,
  explanationAt,
  reviewLines,
  isAgreedProof,
  isExplained,
  writeExplanation,
  labelRefusal,
  type Explained,
} from "./explained";
import {
  fresh,
  invalid,
  repositoryIn,
  type PrRef,
  type Refused,
} from "./reads";
import { manualNow } from "./manual";
import { carriedWrite } from "./old-trains";
import { olderOf } from "./older";
import { wrongPicture } from "./picture";
import { readRecord } from "./record";
import { originOf } from "./reviewing";
import { everyChangeAsks, rulingsOf } from "./rulings";
import { blank, BREAKS, wrote, type Wrote } from "./send";
import { known } from "./tender";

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
  blank(value) ||
  /[<>]/.test(value) ||
  value.search(BREAKS) >= 0 ||
  [...value].length > LINE_AT_MOST
    ? `${what} is one line of at most ${LINE_AT_MOST} characters, without <, > or a line break`
    : null;

const proofName = (one: Proof): string =>
  one.kind === "check" ? one.check : one.what;

const wrongForPerson = (texts: readonly string[]): string | null => {
  const label = texts.flatMap((words) => labelRefusal(words) ?? [])[0];
  if (label !== undefined) return label;
  const unnamed = unnamedReference(texts);
  return unnamed === null ? null : unnamedWords(unnamed);
};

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
  return wrongForPerson(
    named.needsYou.flatMap((one) => [describesNeed(one), one.look]),
  );
};

const wrongInExplained = (one: Explained): string | null => {
  const { head, changes, risk, checked } = one;
  if (typeof parseCommitId(head) !== "string")
    return `${head} is not a commit: give the full commit id it is about`;
  const said: readonly (readonly [string, string])[] = [
    ["what it changes for people", changes],
    ["what could go wrong", risk],
    ...(checked.kind === "none"
      ? ([
          ["what nobody tried", checked.untried],
          ["what would show it", checked.would],
        ] as const)
      : checked.kind === "shown"
        ? []
        : ([["what the check showed", checked.showed]] as const)),
    ...(checked.kind === "check"
      ? ([["a check", checked.check]] as const)
      : []),
  ];
  const wrong = said.flatMap(([what, words]) => oneLine(what, words) ?? [])[0];
  if (wrong !== undefined) return wrong;
  return (
    wrongForPerson(said.map(([, words]) => words)) ?? wrongPicture(one.picture)
  );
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
  move: (
    kept: Agreement,
    store: Stored,
    writes: Map<string, Json | null>,
  ) => Agreement | Refused,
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
    const writes = new Map<string, Json | null>();
    const now = move(read.agreement, stored, writes);
    if ("kind" in now) {
      seen.outcome = now;
      return new Map();
    }
    seen.outcome = { kind: "changed", was: read.agreement, now };
    writes.set(key, now as unknown as Json);
    return writes;
  });
  return written.kind === "written" ? seen.outcome : unkept(key);
};

/** What is still to come before a proof can stand as what was checked, or null: the card tells it in the words its result was recorded in. */
const unprovedIn = (
  { checked, head }: Explained,
  kept: Agreement,
): string | null =>
  checked.kind === "shown" &&
  shownProof(kept, head, checked.what)?.result === undefined
    ? `record “${checked.what}” at ${head} with pr.proved and its result, as the person reads that as what was checked, then call pr.agree with explain alone`
    : null;

/** What its Tendy still has to tell the person of a change that needs their yes as far as anyone knows yet, or null. A migration, or an ADR, shows only on the pull request. */
const toExplain = async (
  tend: Tend,
  key: string,
  kept: Agreement,
  head: string | null,
): Promise<string | null> => {
  const ruled = rulingsOf(tend);
  const needsYes =
    (kept.terms?.needsYou.length ?? 0) > 0 ||
    (ruled.kind === "rulings" &&
      everyChangeAsks(ruled.rulings, tend.world.clock.now()) &&
      !kept.yes.some(isToEveryChange));
  return needsYes && !(await isExplained(tend, key, kept, head))
    ? EXPLAIN_IT
    : null;
};

/** What its Tendy is told where the commit it explained is not the one its pull request shows, or null. One not pushed yet is kept for then. */
const elsewhere = async (
  tend: Tend,
  { owner, repo, branch }: OnBranch,
  head: string,
): Promise<string | null> => {
  const me = callerOf(tend);
  const mine = (await known(tend)).find(
    ({ tending }) =>
      tending.tendy === me &&
      tending.branch === branch &&
      tending.pull.owner.toLowerCase() === owner.toLowerCase() &&
      tending.pull.repo.toLowerCase() === repo.toLowerCase(),
  );
  if (mine === undefined) return null;
  const found = await fresh(tend, mine.tending.pull, "review");
  return found.kind !== "found" || found.facts.head === head
    ? null
    : `kept for ${head}, but the pull request stands at ${found.facts.head}, and the person reads only what is said of that one: push the commit you explained, or explain ${found.facts.head}`;
};

/** Keeps how a change is proven, or leaves that as agreed where nothing is named, and what its Tendy tells the person of it. */
export const agree = async (
  tend: Tend,
  named: Naming | null,
  explained: Explained | null,
  olderOn: OlderOn,
): Promise<Wrote> => {
  const on = await onBranch(tend);
  if (on.kind === "refused") return on;
  const wrong =
    (named === null ? null : wrongIn(named)) ??
    (explained === null ? null : wrongInExplained(explained));
  if (wrong !== null) return invalid(wrong);
  const at = tend.world.clock.now();
  const owed: { explain: string | null } = { explain: null };
  let changedPicture = false;
  const changed = await changeAgreement(tend, on.key, (kept, store, writes) => {
    const now =
      named === null ? kept : agreed(kept, { ...named, by: on.by, at });
    if (now.terms === null) return invalid(NAME_IT_FIRST);
    if (explained === null) return now;
    const { checked } = explained;
    if (checked.kind === "shown" && !isAgreedProof(checked, now.terms))
      return invalid(notAgreedWords(checked.what, now));
    owed.explain = unprovedIn(explained, now);
    if (owed.explain !== null && named === null) return invalid(owed.explain);
    const said = owed.explain === null ? { ...explained, by: on.by } : null;
    changedPicture = writeExplanation(store, writes, on.key, kept, said);
    return now;
  });
  if (changed.kind === "refused") return changed;
  const review = changed.was.review;
  return wrote({
    agreed: on.branch,
    reviewedAgain:
      review !== null &&
      (changedPicture ||
        termsId(changed.was.terms) !== termsId(changed.now.terms)),
    olderHolds: (await olderOn(tend, on, changed.now)).map(
      ({ on: pull, older }) => ({
        on: `${pull.owner}/${pull.repo}#${pull.number}`,
        by: older.by,
        ends: older.ends,
      }),
    ),
    explain:
      explained === null
        ? await toExplain(tend, on.key, changed.now, null)
        : owed.explain === null
          ? await elsewhere(tend, on, explained.head)
          : `the proofs are agreed, but not the explanation yet: ${owed.explain}`,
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
    const wrong =
      oneLine("the result", one.result) ?? wrongForPerson([one.result]);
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
    explain: await toExplain(tend, on.key, changed.now, one.head),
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
  const key = branchKey(at.owner, at.repo, at.branch);
  const read = await readAgreement(tend, key);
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
  const explaining = await explanationAt(tend, key, kept, at.head);
  const revision = reviewRevision(kept.terms, explaining);
  return wrote({
    manual: control !== null,
    canReview: control === null,
    terms: revision,
    named: kept.terms !== null,
    owes: [...new Set(owes)],
    words: [agreementWords(kept, at.head), ...reviewLines(explaining)].join(
      "\n",
    ),
    reviewed: kept.review !== null,
    supersededRound:
      kept.review?.kind === "changes" &&
      kept.review.head === at.head &&
      kept.review.terms !== revision
        ? kept.review.round
        : null,
    accepted: acceptedNow(kept, at.head, explaining),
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
