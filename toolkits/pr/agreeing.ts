import {
  callerOf,
  isRecord,
  parseCommitId,
  unnamedReference,
  unnamedWords,
  type Json,
  type Stored,
  type Tend,
} from "tend";

import { headMoved } from "../github/looks";

import { decodeRecord, keyOf, storedRecord } from "./record";

import { reviewedFor, reviewedPull } from "./agreed-for";
import {
  acceptedNow,
  agreed,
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
  RISKS_AT_MOST,
  isAgreedProof,
  isExplained,
  writeExplanation,
  labelRefusal,
  type Explained,
  type Risk,
} from "./explained";
import {
  fresh,
  invalid,
  repositoryIn,
  type PrRef,
  type Refused,
} from "./reads";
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

export const wrongRisks = (risks: readonly Risk[]): string | null => {
  if (risks.length === 0 || risks.length > RISKS_AT_MOST)
    return `risks holds 1 to ${RISKS_AT_MOST}, the worst first`;
  const wrong = risks.flatMap(
    ({ risk, prevention }) =>
      oneLine("a risk", risk) ??
      (prevention === null ? null : oneLine("a prevention", prevention)) ??
      [],
  )[0];
  return (
    wrong ??
    wrongForPerson(
      risks.flatMap(({ risk, prevention }) =>
        prevention === null ? [risk] : [risk, prevention],
      ),
    )
  );
};

const wrongInExplained = (one: Explained): string | null => {
  const { head, changes, risks, checked } = one;
  if (typeof parseCommitId(head) !== "string")
    return `${head} is not a commit: give the full commit id it is about`;
  const wrongRisk = wrongRisks(risks);
  if (wrongRisk !== null) return wrongRisk;
  const said: readonly (readonly [string, string])[] = [
    ["what it changes for people", changes],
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

export type OnPull = { readonly on: PrRef; readonly older: Older };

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
): Promise<KeptAgreement> => {
  const raw = await tend.store.get(key);
  const read = decodeAgreement(key, raw);
  if (
    read.kind === "refused" ||
    !isRecord(raw) ||
    !isRecord(raw.review) ||
    !Object.hasOwn(raw.review, "garden")
  )
    return read;
  const changed = await changeAgreement(tend, key, (kept) => kept);
  return changed.kind === "refused"
    ? changed
    : { kind: "kept", agreement: changed.now };
};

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

const unprovedIn = (
  { checked, head }: Explained,
  kept: Agreement,
): string | null =>
  checked.kind === "shown" &&
  shownProof(kept, head, checked.what)?.result === undefined
    ? `record “${checked.what}” at ${head} with pr.proved and its result, as the person reads that as what was checked, then call pr.agree with explain alone`
    : null;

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
  const explaining = await explanationAt(tend, key, kept, at.head);
  const revision = reviewRevision(kept.terms, explaining);
  return wrote({
    canReview: kept.terms !== null,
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
  review: Omit<OurReview, "terms">,
  assignedTerms: string | null,
): Promise<Wrote> => {
  const key = branchKey(at.owner, at.repo, at.branch);
  await reviewedFor(tend, key, at.number);
  const changed = await changeAgreement(tend, key, (kept) =>
    ourReview(kept, review, assignedTerms),
  );
  return changed.kind === "refused" ? changed : wrote({ kept: review.kind });
};

export const endReview = async (
  tend: Tend,
  at: PrRef &
    Pick<OurReview, "round" | "by"> & {
      readonly branch: string | null;
      readonly head: string | null;
      readonly assignedTerms?: string | null;
    },
): Promise<Wrote> => {
  const key =
    at.branch === null ? null : branchKey(at.owner, at.repo, at.branch);
  const read = key === null ? null : await readAgreement(tend, key);
  if (read?.kind === "refused") return read;
  const seen = read?.agreement.review ?? null;
  let answer: Wrote = unkept(keyOf(at));
  const saved = await carriedWrite(tend, (stored) => {
    const record = decodeRecord(keyOf(at), stored.get(keyOf(at)));
    if (record.kind === "refused") {
      answer = record;
      return new Map();
    }
    const writes = new Map<string, Json | null>();
    if (record.record.tending !== null && record.record.tending.garden !== null)
      writes.set(
        keyOf(at),
        storedRecord({
          ...record.record,
          tending: { ...record.record.tending, garden: null },
        }),
      );
    answer = wrote({ ended: false });
    if (
      key === null ||
      seen === null ||
      seen.kind === "accepted" ||
      seen.head !== at.head ||
      seen.round !== at.round ||
      seen.by !== at.by ||
      (at.assignedTerms !== undefined && seen.terms !== at.assignedTerms) ||
      reviewedPull(stored, key)?.number !== at.number
    )
      return writes;
    const now = decodeAgreement(key, stored.get(key));
    if (now.kind === "refused") {
      answer = now;
      return new Map();
    }
    if (JSON.stringify(now.agreement.review) === JSON.stringify(seen)) {
      writes.set(key, { ...now.agreement, review: null } as unknown as Json);
      answer = wrote({ ended: true });
    }
    return writes;
  });
  return saved.kind === "written" ? answer : unkept(keyOf(at));
};
