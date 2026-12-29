import {
  actsFor,
  atRest,
  callerOf,
  decodedOr,
  decodeWith,
  defineToolkit,
  done,
  filledSince,
  getTendy,
  isRecord,
  json,
  list,
  nullable,
  parseCommitId,
  parseRefName,
  real,
  quoted,
  refused,
  resultRefusal,
  shownKey,
  struct,
  text,
  TOOL_DEADLINE_MS,
  union,
  valueOf,
  whole,
  words,
  type Answer,
  type CommitId,
  type Json,
  type ReadingAt,
  type ReadingHere,
  type RefName,
  type RosterEntry,
  type Tend,
  type TendyId,
  type WorkState,
} from "tend";

import { inTurn, type Turns } from "./in-turn";

export type Finding = {
  readonly path: string;
  readonly line: number;
  readonly body: string;
};

export type Verdict = "approve" | "changes";

export type Review = {
  readonly verdict: Verdict;
  readonly summary: string;
  readonly findings: readonly Finding[];
};

export type From =
  | { readonly kind: "remote"; readonly refs: readonly string[] }
  | { readonly kind: "clone" };

export type Change = {
  readonly repository: string;
  readonly base: string;
  readonly head: string;
  readonly from: From;
};

export type Receiver =
  { readonly kind: "keep" } | { readonly kind: "tool"; readonly tool: string };

export const KEEP: Receiver = { kind: "keep" };

export const receiverCodec = union<Receiver>({
  keep: {},
  tool: { tool: text },
});

export const RECEIVER_SHAPE =
  '{ kind: "keep" } to only keep each review, or { kind: "tool", tool } for the tool that receives it as { key, change, round, review }';

type Round = {
  readonly revision: string | null;
  readonly head: string;
  readonly round: number;
  readonly review: Review | null;
  readonly answered: Json;
};

type Starting = { readonly by: string; readonly at: number };

type Receiving = {
  readonly head: string;
  readonly round: number;
  readonly at: number;
};

/** The newest round's letter. given is null once it went out. Until then it is how often its Reviewer had been given work as the round was kept: Tend counts one more as the letter arrives, which tells of one whose call was cut. */
type Letter = {
  readonly reviewer: string;
  readonly head: string;
  readonly round: number;
  readonly given: number | null;
};

type Kept = {
  readonly key: string;
  readonly role: string;
  readonly change: Change;
  readonly against: string;
  readonly then: Receiver;
  readonly reviewer: string | null;
  readonly starts: number;
  readonly starting: Starting | null;
  readonly receiving: Receiving | null;
  readonly letter: Letter | null;
  readonly rounds: readonly Round[];
};

export const VERDICTS: readonly Verdict[] = ["approve", "changes"];

export const findingCodec = struct<Finding>({
  path: text,
  line: real,
  body: text,
});

export const reviewCodec = struct<Review>({
  verdict: words<Verdict>(VERDICTS),
  summary: text,
  findings: list(findingCodec),
});

const fromCodec = union<From>({ remote: { refs: list(text) }, clone: {} });

const changeCodec = struct<Change>({
  repository: text,
  base: text,
  head: text,
  from: fromCodec,
});

const roundFields = {
  head: text,
  round: whole,
  review: nullable(reviewCodec),
};

type StoredRound = Omit<Round, "revision">;

type Assignment = Omit<Kept, "rounds" | "letter"> & {
  readonly rounds: readonly StoredRound[];
};

const roundCodec = struct<StoredRound>({ ...roundFields, answered: json });

export type Reviewed = {
  readonly reviewer: string | null;
  readonly change: Change;
  readonly rounds: readonly Omit<Round, "answered">[];
};

export const reviewedCodec = nullable(
  struct<Reviewed>({
    reviewer: nullable(text),
    change: changeCodec,
    rounds: list(
      filledSince(
        { revision: null },
        struct<Reviewed["rounds"][number]>({
          ...roundFields,
          revision: nullable(text),
        }),
      ),
    ),
  }),
);

const keptCodec = struct<Assignment>({
  key: text,
  role: text,
  change: changeCodec,
  against: text,
  then: receiverCodec,
  reviewer: nullable(text),
  starts: whole,
  starting: nullable(struct<Starting>({ by: text, at: whole })),
  receiving: nullable(
    struct<Receiving>({ head: text, round: whole, at: whole }),
  ),
  rounds: list(roundCodec),
});

const ASSIGNED = "assigned/";

const REVIEWER = "reviewer/";

const assignedKey = (key: string): string => `${ASSIGNED}${key}`;

const reviewerKey = (tendy: TendyId): string => `${REVIEWER}${tendy}`;

export const thenSince = (raw: Json | null, onNull: Json): unknown => {
  if (!isRecord(raw) || (raw.then !== null && typeof raw.then !== "string"))
    return raw;
  return {
    ...raw,
    then: raw.then === null ? onNull : { kind: "tool", tool: raw.then },
  };
};

const revisionsKey = (key: string): string => `revisions/${key}`;

const revisionsCodec = struct({ stamp: text, values: list(nullable(text)) });

const letterKey = (key: string): string => `letter/${key}`;

const letterCodec = struct<Letter>({
  reviewer: text,
  head: text,
  round: whole,
  given: nullable(whole),
});

const stampOf = (raw: Json, values: readonly (string | null)[]) =>
  shownKey(JSON.stringify([raw, values]));

const keptIn = (
  raw: Json | null,
  side: Json | null,
  letter: Json | null,
): Kept | null => {
  const read = decodeWith(keptCodec, thenSince(raw, KEEP));
  if (read.kind !== "decoded") return null;
  const record = read.value;
  const versions = decodeWith(revisionsCodec, side);
  const values =
    versions.kind === "decoded" &&
    versions.value.values.length === record.rounds.length &&
    versions.value.stamp === stampOf(raw, versions.value.values)
      ? versions.value.values
      : [];
  return {
    ...record,
    letter: decodedOr<Letter | null>(letterCodec, letter, null),
    rounds: record.rounds.map((one, i) => ({
      ...one,
      revision: values[i] ?? null,
    })),
  };
};

const keptAt = async (tend: Tend, key: string): Promise<Kept | null> => {
  const [raw, side, letter] = await Promise.all([
    tend.store.get(assignedKey(key)),
    tend.store.get(revisionsKey(key)),
    tend.store.get(letterKey(key)),
  ]);
  return keptIn(raw, side, letter);
};

const editAssignment = async (
  tend: Tend,
  key: string,
  change: (now: Kept | null) => Kept | null,
): Promise<boolean> => {
  const at = assignedKey(key);
  const versions = revisionsKey(key);
  const letters = letterKey(key);
  const written = await tend.store.transact((store) => {
    const raw = store.get(at);
    const now =
      raw === null
        ? null
        : keptIn(raw, store.get(versions), store.get(letters));
    if (raw !== null && now === null) return new Map();
    const next = change(now);
    if (next === null || next === now) return new Map();
    const { letter, ...record } = next;
    const rounds = next.rounds.map(
      ({ revision: _revision, ...round }) => round,
    );
    const assignment: Assignment = { ...record, rounds };
    const values = next.rounds.map((one) => one.revision);
    const side = values.some((one) => one !== null)
      ? { stamp: stampOf(assignment, values), values }
      : null;
    return new Map<string, Json | null>([
      [at, assignment],
      [versions, side],
      [letters, letter],
    ]);
  });
  return written.kind === "written";
};

const keyOf = async (tend: Tend, tendy: TendyId): Promise<string | null> => {
  const read = decodeWith(text, await tend.store.get(reviewerKey(tendy)));
  return read.kind === "decoded" ? read.value : null;
};

export const POST = "review.post";

export const KEPT_NOTHING =
  "review could not keep the review, so nothing changed: post it again";

export const NO_ASSIGNMENT =
  "you were assigned no change to review, so there is no review to post: only a Reviewer started by review.assign posts with review.post";

export const directReviewRefusal = (tend: Tend): string | null =>
  tend.madeBy.kind === "caller"
    ? null
    : "Ask the assigned Reviewer to submit its own review.";

export const EMPTY_SUMMARY =
  "the summary cannot be empty: say what you checked and what you found";

export const CHANGES_NEED_FINDINGS =
  'a "changes" review needs at least one finding that says what to change';

export const FIX_THE_KIND =
  "A finding is one example of a kind of mistake: fix the kind, not only the line named, wherever else the change holds it, and say where you looked when you answer it.";

export const FINDING_WORDS =
  "each finding names a file's path, a line from 1 on the new side of the change, and a body that says what goes wrong and when";

export const verdictWords = (why: string): string =>
  `verdict is "approve" or "changes", and findings are [{ path, line, body }]: ${why}`;

export const roleWords = (role: string): string =>
  `${role} is no role that leaves its review with ${POST}: name a role that picks it and works in a reading`;

export const noRepositoryWords =
  "this garden works in no repository yet, so there is no change to read: choose one on its board first";

export const otherRepositoryWords = (asked: string, mine: string): string =>
  `${asked} is not this garden's repository, ${mine}: a Reviewer reads only the change of its own garden's repository`;

export const startingWords = (key: string): string =>
  `a Reviewer of ${key} is being started by another call still running: assign it again once that answers`;

export const notACommitWords = (field: string, value: string): string =>
  `the change's ${field}, ${value}, is not a commit: name its full commit id`;

export const notARefWords = (ref: string): string =>
  `${ref} is not a ref to fetch the head from: name refs such as refs/pull/7/head`;

export const notTheNewestWords = (asked: string, newest: string): string =>
  `nothing was kept: ${asked} is not the newest head you were assigned, and your checkout now stands at ${newest}: read the change there, check each of your earlier findings again, and post naming ${newest}`;

export const behindWords = (newest: string, base: string): string =>
  `nothing was kept: your checkout did not stand at ${newest} beside its base ${base} yet, and now does: read the change there, check each of your earlier findings again, and post naming ${newest} again`;

export const unmovedWords = (newest: string, why: string): string =>
  `nothing was kept: your checkout could not be put at ${newest}, the newest head you were assigned: ${why}`;

export const notAssignedWords = (reviewer: string): string =>
  `${reviewer} was assigned no change by review.assign, so there is no round to give it`;

export const GIVING_CUT = "Tend cut the call that gives this round";

export const receivingWords = (head: string, round: number): string =>
  `round ${round} at ${head} is being received in a call still running: post again once it answers`;

export const otherReviewWords = (head: string, round: number): string =>
  `round ${round} at ${head} is already reviewed, and differently: a new review waits for a new head or round`;

export const findingLines = (findings: readonly Finding[]): readonly string[] =>
  findings.map((one) => `- ${one.path}:${one.line}: ${one.body}`);

const earlierOf = (kept: Kept): readonly Finding[] =>
  [...kept.rounds].reverse().find((one) => one.review !== null)?.review
    ?.findings ?? [];

const earlierWords = (findings: readonly Finding[]): readonly string[] =>
  findings.length === 0
    ? []
    : [
        "Your earlier findings on it. Check each at this head first, then look for the same kind of mistake beside its fix and anywhere else in the change:",
        ...findingLines(findings).map(quoted),
      ];

const postWords = (kept: Kept): string => {
  const newest = kept.rounds.at(-1)!;
  const round = newest.revision === null ? "" : ` and round ${newest.round}`;
  return `Leave your review with ${POST}, naming the head ${kept.change.head}${round}.`;
};

const briefOf = (kept: Kept, earlier: readonly Finding[]): string =>
  [
    `Review ${kept.key}. Your checkout stands at its head, ${kept.change.head}, and holds its base, ${kept.change.base}. Read the change with \`git diff ${kept.change.base}...HEAD\` and \`git log ${kept.change.base}..HEAD\`, read the code around it, and run its tests.`,
    `It is for: ${kept.against}`,
    ...earlierWords(earlier),
    postWords(kept),
  ].join("\n\n");

const checkoutWords = (moves: boolean, head: string): string =>
  moves
    ? "Your checkout stands there for your next turn."
    : `Your checkout was not moved: name ${head} in ${POST} and it is put there for you to read first.`;

const againWords = (
  kept: Kept,
  round: number,
  earlier: readonly Finding[],
  moves: boolean,
): string =>
  [
    `Round ${round}: review ${kept.key} at its head ${kept.change.head}, against its base ${kept.change.base}. ${checkoutWords(moves, kept.change.head)}`,
    `It is for: ${kept.against}`,
    ...earlierWords(earlier),
    postWords(kept),
  ].join("\n\n");

const posts = (tend: Tend, role: string): boolean =>
  (tend.startable().find((one) => one.role === role)?.picks ?? [])
    .map(String)
    .includes(POST);

const refsOf = (refs: readonly string[]): readonly RefName[] =>
  refs.flatMap((one) => {
    const ref = parseRefName(one);
    return typeof ref === "string" ? [ref] : [];
  });

const readingOf = (change: Change): ReadingAt => ({
  kind: "commit",
  commit: change.head as CommitId,
  base: change.base as CommitId,
  from:
    change.from.kind === "clone"
      ? change.from
      : { kind: "remote", refs: refsOf(change.from.refs) },
});

const standsOn = (at: ReadingHere, change: Change): boolean =>
  at.kind === "commit" && at.commit === change.head && at.base === change.base;

const sameRound = (
  one: { readonly head: string; readonly round: number },
  head: string,
  round: number,
): boolean => one.head === head && one.round === round;

const sameLetter = (one: Letter, other: Letter): boolean =>
  one.reviewer === other.reviewer && sameRound(one, other.head, other.round);

const LOST_MS = 5 * TOOL_DEADLINE_MS;

type Claimed =
  | { readonly kind: "same"; readonly reviewer: TendyId }
  | {
      readonly kind: "again";
      readonly reviewer: TendyId;
      readonly kept: Kept;
      readonly was: Kept | null;
      readonly earlier: readonly Finding[];
    }
  | {
      readonly kind: "start";
      readonly kept: Kept;
      readonly earlier: readonly Finding[];
    }
  | { readonly kind: "starting" };

type Asked = {
  readonly revision: string | null;
  readonly key: string;
  readonly role: string;
  readonly change: Change;
  readonly round: number;
  readonly against: string;
  readonly then: Receiver;
};

const fresh = (asked: Asked): Kept => ({
  key: asked.key,
  role: asked.role,
  change: asked.change,
  against: asked.against,
  then: asked.then,
  reviewer: null,
  starts: 0,
  starting: null,
  receiving: null,
  letter: null,
  rounds: [],
});

const opened = (asked: Asked): Round => ({
  revision: asked.revision,
  head: asked.change.head,
  round: asked.round,
  review: null,
  answered: null,
});

// In memory alone, for the daemon that runs now.
type Sending = {
  /** The call that gives a change's rounds, by the change's key, until it settles or Tend cuts it. */
  readonly turns: Turns;
  /** A close seen during a turn must also clear any wait that turn installs later. */
  readonly ended: Set<string>;
  /** The last letter of a change that is on its way or went out. What a cut call began goes on, and it can no longer keep that. */
  readonly out: Map<string, Letter>;
};

const sendings = new WeakMap<Tend["world"], Sending>();

const sendingOf = ({ world }: Pick<Tend, "world">): Sending => {
  const sending = sendings.get(world) ?? {
    turns: new Map(),
    out: new Map(),
    ended: new Set(),
  };
  sendings.set(world, sending);
  return sending;
};

const addressed = (to: TendyId, given: number | null, kept: Kept): Kept => {
  const { head, round } = kept.rounds.at(-1)!;
  return { ...kept, letter: { reviewer: to, head, round, given } };
};

const arrived = (tend: Tend, to: RosterEntry, kept: Kept): boolean => {
  const { head, round } = kept.rounds.at(-1)!;
  const ofRound = (one: Letter | null | undefined): one is Letter =>
    one?.reviewer === to.id && sameRound(one, head, round);
  if (ofRound(sendingOf(tend).out.get(kept.key))) return true;
  if (ofRound(kept.letter))
    return kept.letter.given === null || to.generation > kept.letter.given;
  // An earlier version kept this round and nothing of its letter. The Reviewer was told where it still owes a review, never left a result, or left that this round waits.
  if (to.owing !== "nothing" || to.result === null) return true;
  return (
    to.result.outcome === WAITING &&
    standsOn(tend.readingOf(to.id), kept.change)
  );
};

/** The change with a letter to send for its newest round, or null where none is owed: it is reviewed, its Reviewer ended, or the letter arrived. */
const unsent = (tend: Tend, now: Kept): Kept | null => {
  const to = getTendy(tend.roster(), now.reviewer as TendyId);
  return to === null ||
    now.rounds.at(-1)?.review !== null ||
    arrived(tend, to, now)
    ? null
    : addressed(to.id, to.generation, now);
};

const claimedOf = (
  tend: Tend,
  now: Kept,
  asked: Asked,
  by: string,
  at: number,
): Claimed => {
  const last = now.rounds.at(-1);
  const earlier = earlierOf(now);
  const updated: Kept = {
    ...now,
    change: { ...asked.change, repository: now.change.repository },
    against: asked.against,
    then: asked.then,
  };
  const matched = now.rounds.some((one) =>
    sameRound(one, asked.change.head, asked.round),
  );
  const reopens =
    last !== undefined &&
    sameRound(last, asked.change.head, asked.round) &&
    last.review === null;
  const living = getTendy(tend.roster(), now.reviewer as TendyId);
  if (living !== null) {
    const reviewer = living.id;
    const owed = reopens ? unsent(tend, now) : null;
    if (owed !== null)
      return { kind: "again", reviewer, kept: owed, was: null, earlier };
    if (matched) return { kind: "same", reviewer };
    const rounds = [...now.rounds, opened(asked)];
    return {
      kind: "again",
      reviewer,
      kept: addressed(reviewer, living.generation, { ...updated, rounds }),
      was: now,
      earlier,
    };
  }
  if (matched && !reopens && now.reviewer !== null)
    return { kind: "same", reviewer: now.reviewer as TendyId };
  const held =
    now.starting !== null && at - now.starting.at < LOST_MS
      ? now.starting
      : null;
  if (held !== null && held.by !== by) return { kind: "starting" };
  const resuming = reopens && last.revision !== null;
  return {
    kind: "start",
    kept: {
      ...(resuming ? now : updated),
      role: asked.role,
      starts: held === null ? now.starts + 1 : now.starts,
      starting: { by, at: held?.at ?? at },
      rounds: resuming
        ? now.rounds
        : [...(reopens ? now.rounds.slice(0, -1) : now.rounds), opened(asked)],
    },
    earlier,
  };
};

const claim = async (tend: Tend, asked: Asked): Promise<Claimed | null> => {
  const by = actsFor(tend.caller);
  const at = tend.world.clock.now();
  const seen: { claimed: Claimed | null } = { claimed: null };
  const written = await editAssignment(tend, asked.key, (now) => {
    const claimed = claimedOf(tend, now ?? fresh(asked), asked, by, at);
    seen.claimed = claimed;
    return claimed.kind === "again" || claimed.kind === "start"
      ? claimed.kept
      : null;
  });
  return written ? seen.claimed : null;
};

const settled = (
  tend: Tend,
  key: string,
  change: (now: Kept) => Kept,
): Promise<boolean> =>
  editAssignment(tend, key, (now) => (now === null ? null : change(now)));

const UNKEPT_START =
  "review could not keep the change's key, so nothing started: assign it again";

const start = async (
  tend: Tend,
  kept: Kept,
  earlier: readonly Finding[],
): Promise<Answer> => {
  const n = kept.starts;
  const started = await tend.start({
    role: kept.role,
    parent: actsFor(tend.caller),
    name: null,
    brief: briefOf(kept, earlier),
    machine: null,
    route: null,
    works: { kind: "garden" },
    once: `${kept.key}#${n}`,
    reads: readingOf(kept.change),
    tells: "nobody",
    reach: "all",
  });
  const reviewer = valueOf(started, "started", text);
  if (reviewer.kind !== "value") {
    await settled(tend, kept.key, (now) =>
      now.starts === n ? { ...now, starting: null } : now,
    );
    return started;
  }
  const id = reviewer.value as TendyId;
  const indexed = await tend.store.put(reviewerKey(id), kept.key);
  const written = await settled(tend, kept.key, (now) =>
    now.starts === n
      ? addressed(id, null, { ...now, reviewer: id, starting: null })
      : now,
  );
  return indexed.kind === "written" && written
    ? done("reviewer", id)
    : refused("unreachable", UNKEPT_START);
};

const again = async (
  tend: Tend,
  reviewer: TendyId,
  kept: Kept,
  was: Kept | null,
  earlier: readonly Finding[],
): Promise<Answer> => {
  const { out } = sendingOf(tend);
  const letter = kept.letter!;
  out.set(kept.key, letter);
  const seen = { went: false };
  try {
    const answer = await sent(tend, reviewer, kept, was, earlier);
    seen.went = answer.kind !== "refused";
    if (seen.went)
      await settled(tend, kept.key, (now) =>
        now.letter !== null && sameLetter(now.letter, letter)
          ? { ...now, letter: { ...letter, given: null } }
          : now,
      );
    return answer;
  } finally {
    if (!seen.went && out.get(kept.key) === letter) out.delete(kept.key);
  }
};

const sent = async (
  tend: Tend,
  reviewer: TendyId,
  kept: Kept,
  was: Kept | null,
  earlier: readonly Finding[],
): Promise<Answer> => {
  const round = kept.rounds.at(-1)!;
  const entry = getTendy(tend.roster(), reviewer);
  const idle =
    entry !== null && (atRest(entry.state) || standsByOnly(entry.state));
  const asking =
    tend.caller.kind === "tendy" && tend.caller.who.tendy === reviewer;
  const before = tend.readingOf(reviewer);
  const move = (idle || asking) && before.kind !== "refused";
  const moved =
    move && !standsOn(before, kept.change)
      ? await tend.moveReading(reviewer, readingOf(kept.change))
      : null;
  // It stands by until its checkout is there, the one step that can take long, so a call cut in it leaves no Reviewer that looks finished.
  const freed =
    moved?.kind === "refused"
      ? moved
      : await tend.unpromise(reviewer, STANDS_BY, null);
  const assigned =
    freed.kind === "refused"
      ? freed
      : await tend.assign(
          reviewer,
          againWords(kept, round.round, earlier, move),
          null,
        );
  // A letter that waits for its Reviewer is kept by Tend and comes by itself.
  if (assigned.kind === "refused") {
    if (moved?.kind === "done" && before.kind !== "refused")
      await tend.moveReading(reviewer, before);
    // One already kept is given again at the next look.
    if (was === null) return assigned;
    await settled(tend, kept.key, (now) => {
      const last = now.rounds.at(-1);
      return last !== undefined &&
        last.review === null &&
        sameRound(last, round.head, round.round)
        ? {
            ...now,
            change: was.change,
            against: was.against,
            then: was.then,
            letter: was.letter,
            rounds: now.rounds.slice(0, -1),
          }
        : now;
    });
    return assigned;
  }
  return done("reviewer", reviewer);
};

const changeRefusal = (change: Change): string | null => {
  if (typeof parseCommitId(change.base) !== "string")
    return notACommitWords("base", change.base);
  if (typeof parseCommitId(change.head) !== "string")
    return notACommitWords("head", change.head);
  const ref =
    change.from.kind === "remote"
      ? change.from.refs.find((one) => typeof parseRefName(one) !== "string")
      : undefined;
  return ref === undefined ? null : notARefWords(ref);
};

const repositoryRefusal = async (
  tend: Tend,
  asked: string,
): Promise<Answer | null> => {
  const works = valueOf(await tend.repositories(), "works", nullable(text));
  if (works.kind !== "value") return works;
  const mine = works.value?.trim() ?? "";
  if (mine === "") return refused("invalid", noRepositoryWords);
  return asked.trim() === mine
    ? null
    : refused("denied", otherRepositoryWords(asked, mine));
};

const untilCut = (tend: Tend, work: Promise<Answer>): Promise<Answer> =>
  Promise.race([
    work,
    new Promise<Answer>((go) => {
      tend.signal.addEventListener(
        "abort",
        () => go(refused("gone", GIVING_CUT)),
        { once: true },
      );
    }),
  ]);

/** One call at a time gives a change's rounds, so a second one sees whether the letter of the first went out, or was refused and its round taken back. A cut call takes nothing back, so nobody waits for it. */
const giving = (
  tend: Tend,
  key: string,
  work: () => Promise<Answer>,
): Promise<Answer> =>
  inTurn(sendingOf(tend).turns, key, async () => {
    try {
      return await untilCut(tend, work());
    } finally {
      if (sendingOf(tend).ended.delete(key))
        await awaits(
          tend,
          await keptAt(tend, key),
          false,
          done("followed", key),
        );
    }
  });

const assign = async (
  tend: Tend,
  input: {
    readonly key: string;
    readonly role: string;
    readonly revision?: string;
    readonly change: Json;
    readonly round: number;
    readonly against: string;
    readonly then: Json;
  },
): Promise<Answer> => {
  if (input.key.trim() === "")
    return refused("invalid", "the key cannot be empty: it names the change");
  const change = decodeWith(changeCodec, input.change);
  if (change.kind === "refused")
    return refused(
      "invalid",
      `change is { repository, base, head, from: { kind: "clone" } or { kind: "remote", refs } }: ${change.why}`,
    );
  const then = decodeWith(receiverCodec, input.then);
  if (then.kind === "refused")
    return refused("invalid", `then is ${RECEIVER_SHAPE}: ${then.why}`);
  if (!Number.isInteger(input.round) || input.round < 1)
    return refused(
      "invalid",
      `round counts from 1, and ${input.round} is not a whole number from 1`,
    );
  const wrong = changeRefusal(change.value);
  if (wrong !== null) return refused("invalid", wrong);
  const elsewhere = await repositoryRefusal(tend, change.value.repository);
  if (elsewhere !== null) return elsewhere;
  if (!posts(tend, input.role))
    return refused("invalid", roleWords(input.role));
  return giving(tend, input.key, () =>
    assigning(tend, {
      revision: input.revision ?? null,
      key: input.key,
      role: input.role,
      change: change.value,
      round: input.round,
      against: input.against,
      then: then.value,
    }),
  );
};

const assigning = async (tend: Tend, asked: Asked): Promise<Answer> => {
  const claimed = await claim(tend, asked);
  if (claimed === null) return refused("unreachable", UNKEPT_START);
  if (claimed.kind === "same") return done("reviewer", claimed.reviewer);
  if (claimed.kind === "starting")
    return refused("invalid", startingWords(asked.key));
  if (claimed.kind === "again")
    return again(
      tend,
      claimed.reviewer,
      claimed.kept,
      claimed.was,
      claimed.earlier,
    );
  return start(tend, claimed.kept, claimed.earlier);
};

const deliver = async (
  tend: Tend,
  input: {
    readonly reviewer: string;
    readonly head: string;
    readonly round: number;
  },
): Promise<Answer> => {
  const reviewer = input.reviewer as TendyId;
  const key = await keyOf(tend, reviewer);
  if (key === null) return refused("invalid", notAssignedWords(reviewer));
  // Whoever has the turn gives a round now, and the next look sees how that went.
  if (sendingOf(tend).turns.has(key)) return done("reviewer", reviewer);
  return giving(tend, key, async () => {
    const seen: { now: Kept | null; owed: Kept | null } = {
      now: null,
      owed: null,
    };
    const written = await editAssignment(tend, key, (now) => {
      seen.now = now;
      const newest = now?.rounds.at(-1);
      seen.owed =
        now?.reviewer === reviewer &&
        newest !== undefined &&
        sameRound(newest, input.head, input.round)
          ? unsent(tend, now)
          : null;
      return seen.owed;
    });
    if (!written) return refused("unreachable", UNKEPT_START);
    return seen.owed === null
      ? awaits(tend, seen.now, true, done("reviewer", reviewer))
      : again(tend, reviewer, seen.owed, null, earlierOf(seen.owed));
  });
};

const shapeRefusal = (review: Review): string | null => {
  if (review.summary.trim() === "") return EMPTY_SUMMARY;
  if (
    review.findings.some(
      (one) =>
        one.path.trim() === "" ||
        one.body.trim() === "" ||
        !Number.isInteger(one.line) ||
        one.line < 1,
    )
  )
    return FINDING_WORDS;
  if (review.verdict === "changes" && review.findings.length === 0)
    return CHANGES_NEED_FINDINGS;
  return resultRefusal(review.verdict, review.summary);
};

const sameReview = (one: Review, other: Review): boolean =>
  JSON.stringify(one) === JSON.stringify(other);

const toNewest = async (
  tend: Tend,
  me: TendyId,
  kept: Kept,
  asked: string,
): Promise<Answer> => {
  const newest = kept.change.head;
  const moved = standsOn(tend.readingOf(me), kept.change)
    ? null
    : await tend.moveReading(me, readingOf(kept.change));
  if (moved !== null && moved.kind === "refused")
    return refused("invalid", unmovedWords(newest, moved.refusal.why));
  return refused(
    "invalid",
    asked === newest
      ? behindWords(newest, kept.change.base)
      : notTheNewestWords(asked, newest),
  );
};

type Receipt =
  | { readonly kind: "claimed"; readonly receiving: Receiving }
  | { readonly kind: "kept"; readonly answer: Answer }
  | { readonly kind: "answer"; readonly answer: Answer };

const receiptOf = (
  now: Kept,
  head: string,
  round: number,
  review: Review,
  at: number,
): Receipt => {
  const kept = now.rounds.find((one) => sameRound(one, head, round));
  if (kept === undefined)
    return { kind: "answer", answer: refused("unreachable", KEPT_NOTHING) };
  if (kept.review !== null)
    return sameReview(kept.review, review)
      ? {
          kind: "kept",
          answer: {
            kind: "done",
            done: kept.answered as Extract<
              Answer,
              { readonly kind: "done" }
            >["done"],
          },
        }
      : {
          kind: "answer",
          answer: refused("invalid", otherReviewWords(head, round)),
        };
  if (
    now.receiving !== null &&
    sameRound(now.receiving, head, round) &&
    at - now.receiving.at < TOOL_DEADLINE_MS
  )
    return {
      kind: "answer",
      answer: refused("invalid", receivingWords(head, round)),
    };
  return { kind: "claimed", receiving: { head, round, at } };
};

const claimReceipt = async (
  tend: Tend,
  key: string,
  head: string,
  round: number,
  review: Review,
  at: number,
): Promise<Receipt> => {
  const seen: { receipt: Receipt } = {
    receipt: { kind: "answer", answer: refused("unreachable", KEPT_NOTHING) },
  };
  const written = await settled(tend, key, (now) => {
    seen.receipt = receiptOf(now, head, round, review, at);
    return seen.receipt.kind === "claimed"
      ? { ...now, receiving: seen.receipt.receiving }
      : now;
  });
  return written
    ? seen.receipt
    : { kind: "answer", answer: refused("unreachable", KEPT_NOTHING) };
};

const mine = (now: Kept, receiving: Receiving): boolean =>
  now.receiving !== null &&
  now.receiving.at === receiving.at &&
  sameRound(now.receiving, receiving.head, receiving.round);

const leave = async (
  tend: Tend,
  me: TendyId,
  key: string,
  round: Round,
  review: Pick<Review, "summary"> & {
    readonly verdict: Verdict | typeof WAITING;
  },
  answer: Answer,
): Promise<Answer> => {
  const current = await keptAt(tend, key);
  const latest = current?.rounds.at(-1);
  if (
    current?.reviewer !== me ||
    latest === undefined ||
    !sameRound(latest, round.head, round.round)
  )
    return answer;
  const left = await tend.leaveResult(review.verdict, review.summary);
  return left.kind === "refused" ? left : answer;
};

const WAITING = "waiting";

const STANDS_BY = "next-head";

const STANDS_BY_WITHIN = 24 * 24 * 60 * 60_000;

export const STANDS_BY_APPROVED = "the next commit, as it approved this one";

export const STANDS_BY_CHANGES =
  "the next commit, as it asked for changes to this one";

// The last two are a wait an earlier version promised.
const STANDS_BY_WORDS: readonly string[] = [
  STANDS_BY_APPROVED,
  STANDS_BY_CHANGES,
  "approved, waits for the next head",
  "asked for changes, waits for the next head",
];

/** What a receiver's answer holds once the change it received a review of has ended. */
export const CHANGE_ENDED = "changeEnded";

const standsByOnly = (state: WorkState): boolean =>
  state.kind === "waits" && STANDS_BY_WORDS.includes(state.forStep);

const standsBy = async (
  tend: Tend,
  reviewer: TendyId,
  verdict: Verdict,
  answer: Answer,
): Promise<Answer> => {
  if (answer.kind !== "done" || answer.done[CHANGE_ENDED] === true)
    return answer;
  const made = await tend.promise(
    reviewer,
    STANDS_BY,
    verdict === "approve" ? STANDS_BY_APPROVED : STANDS_BY_CHANGES,
    STANDS_BY_WITHIN,
  );
  return made.kind === "refused" ? made : answer;
};

/** Has the Reviewer of a change wait for its next head while the change is open and its newest round is reviewed, and for nothing once the change ended. */
const awaits = async (
  tend: Tend,
  kept: Kept | null,
  open: boolean,
  answer: Answer,
): Promise<Answer> => {
  const reviewer = getTendy(tend.roster(), kept?.reviewer as TendyId);
  if (reviewer === null) return answer;
  if (!open) return tend.unpromise(reviewer.id, STANDS_BY, null);
  const review = kept?.rounds.at(-1)?.review ?? null;
  return review === null || reviewer.state.kind !== "idle"
    ? answer
    : standsBy(tend, reviewer.id, review.verdict, answer);
};

const post = async (
  tend: Tend,
  input: {
    readonly head: string;
    readonly round?: number;
    readonly verdict: string;
    readonly summary: string;
    readonly findings: Json;
  },
): Promise<Answer> => {
  const started = tend.world.clock.now();
  const me = callerOf(tend);
  const key = me === null ? null : await keyOf(tend, me);
  const kept = key === null ? null : await keptAt(tend, key);
  if (me === null || kept === null || kept.reviewer !== me)
    return refused("denied", NO_ASSIGNMENT);
  const refusal = directReviewRefusal(tend);
  if (refusal !== null) return refused("denied", refusal);
  const read = decodeWith(reviewCodec, {
    verdict: input.verdict,
    summary: input.summary,
    findings: input.findings,
  });
  if (read.kind === "refused")
    return refused("invalid", verdictWords(read.why));
  const review = read.value;
  const unfit = shapeRefusal(review);
  if (unfit !== null) return refused("invalid", unfit);
  const newest = kept.rounds.at(-1);
  if (
    newest === undefined ||
    input.head !== newest.head ||
    !standsOn(tend.readingOf(me), kept.change)
  )
    return toNewest(tend, me, kept, input.head);
  const repeated =
    newest.revision !== null &&
    kept.rounds.some(
      (one) => one.head === newest.head && one.round !== newest.round,
    );
  if ((repeated || input.round !== undefined) && input.round !== newest.round)
    return refused(
      "invalid",
      `Nothing was kept: read the assignment for round ${newest.round} at ${newest.head} and post naming that round.`,
    );
  const claimed = await claimReceipt(
    tend,
    kept.key,
    newest.head,
    newest.round,
    review,
    started,
  );
  if (claimed.kind === "answer") return claimed.answer;
  if (claimed.kind === "kept")
    return standsBy(
      tend,
      me,
      review.verdict,
      getTendy(tend.roster(), me)?.owing === "nothing"
        ? claimed.answer
        : await leave(tend, me, kept.key, newest, review, claimed.answer),
    );
  const { receiving } = claimed;
  const answer =
    kept.then.kind === "keep"
      ? done("reviewed", review as unknown as Json)
      : await tend.call(kept.then.tool, {
          key: kept.key,
          change: kept.change as unknown as Json,
          round: newest.round,
          review: review as unknown as Json,
        });
  const wait = answer.kind === "done" ? answer.done["reviewWait"] : null;
  if (answer.kind !== "done" || typeof wait === "string") {
    await settled(tend, kept.key, (now) =>
      mine(now, receiving) ? { ...now, receiving: null } : now,
    );
    return typeof wait === "string"
      ? leave(
          tend,
          me,
          kept.key,
          newest,
          { verdict: WAITING, summary: wait },
          refused("invalid", wait),
        )
      : answer;
  }
  const save = () =>
    settled(tend, kept.key, (now) => ({
      ...now,
      receiving: mine(now, receiving) ? null : now.receiving,
      rounds: now.rounds.map((one) =>
        sameRound(one, newest.head, newest.round) && one.review === null
          ? { ...one, review, answered: answer.done as unknown as Json }
          : one,
      ),
    }));
  if (!(await save()) && !(await save()))
    return refused("unreachable", KEPT_NOTHING);
  return standsBy(
    tend,
    me,
    review.verdict,
    await leave(tend, me, kept.key, newest, review, answer),
  );
};

const pause = async (tend: Tend, why: string): Promise<Answer> => {
  const me = callerOf(tend);
  const key = me === null ? null : await keyOf(tend, me);
  const newest =
    key === null ? undefined : (await keptAt(tend, key))?.rounds.at(-1);
  if (me === null || key === null || newest === undefined)
    return refused("denied", NO_ASSIGNMENT);
  const paused = done("paused", why);
  return getTendy(tend.roster(), me)?.owing === "nothing"
    ? paused
    : leave(tend, me, key, newest, { verdict: WAITING, summary: why }, paused);
};

const follow = async (
  tend: Tend,
  key: string,
  open: boolean,
): Promise<Answer> => {
  // A follow can come back through the operation holding this turn. Clear a
  // close now and again when that turn ends, without waiting on ourselves.
  if (sendingOf(tend).turns.has(key)) {
    if (open) return done("followed", key);
    sendingOf(tend).ended.add(key);
    return awaits(tend, await keptAt(tend, key), false, done("followed", key));
  }
  return giving(tend, key, async () =>
    awaits(tend, await keptAt(tend, key), open, done("followed", key)),
  );
};

const reviewed = async (tend: Tend, key: string): Promise<Answer> => {
  const kept = await keptAt(tend, key);
  const read =
    kept === null
      ? null
      : {
          reviewer: kept.reviewer,
          change: kept.change,
          rounds: kept.rounds.map((one) => ({
            ...(one.revision === null ? {} : { revision: one.revision }),
            head: one.head,
            round: one.round,
            review: one.review,
          })),
        };
  return done("reviewed", read as unknown as Json);
};

export default defineToolkit({
  id: "review",
  name: "Review",
  jobs: [],
  needs:
    "Carried by the Tendy that assigns Reviewers, beside pr, which posts each review on its pull request; a Reviewer starts in a role that reads the change at its head.",
  settings: [],
  secrets: [],
  tools: {
    assign: {
      says: 'Gives a change to a Reviewer under a key. The first assign starts one Reviewer in the role named, under you, telling nobody, its checkout at the change\'s head with its base beside it. The same key, head and round again answer the same Reviewer, and give it the round where its letter never arrived; a new head or a higher round goes to that Reviewer, with its earlier findings, and its checkout moves to the head when it is idle, or when it next posts naming that head. change is { repository, base, head, from }: the garden\'s own repository, two commits, and from { kind: "clone" } or { kind: "remote", refs }. against says what the change is for. revision identifies the exact requirements for this round, when versioned. A retry keeps the original revision. then is { kind: "keep" } to only keep each review, or { kind: "tool", tool } for the tool that receives each review as { key, change, round, review }. Its answer names the Reviewer.',
      input: {
        key: "string",
        role: "string",
        change: {
          type: "schema",
          schema: { type: "object" },
          description:
            '{ repository, base, head, from: { kind: "clone" } or { kind: "remote", refs } }',
        },
        round: "number",
        revision: { type: "string", optional: true },
        against: "string",
        then: {
          type: "schema",
          schema: { type: "object" },
          description: RECEIVER_SHAPE,
        },
      },
      onlyReads: false,
      calledBy: "anyone",
      call: assign,
    },
    deliver: {
      says: "Gives a Reviewer the round of an open change it was assigned at that head where its letter never arrived. Where it arrived, was reviewed or gave way to a newer round, nothing is sent, and a Reviewer at rest that reviewed its newest round waits for the next head.",
      input: { reviewer: "string", head: "string", round: "number" },
      onlyReads: false,
      calledBy: "any-toolkit",
      call: deliver,
    },
    follow: {
      says: "Says whether the change under a key is still open: its Reviewer waits for the next head while it is, once its newest round is reviewed, and for nothing after.",
      input: { key: "string", open: "boolean" },
      onlyReads: false,
      calledBy: "any-toolkit",
      call: (tend, input) => follow(tend, input.key, input.open),
    },
    post: {
      says: 'Leaves your review of the change you were assigned: head is the commit your checkout stands at, round is the number your assignment names when given, verdict "approve" or "changes", summary what you checked and found, findings [{ path, line, body }], each a file, a line on the new side and what goes wrong. A finding is one example of a kind of mistake: ask what made it possible, and name in its body that kind and every place in the change where it holds. "changes" needs a finding. This is your result: nothing else leaves it. Its answer says what received it.',
      input: {
        head: "string",
        round: { type: "number", optional: true },
        verdict: { type: "string", enum: VERDICTS },
        summary: "string",
        findings: {
          type: "schema",
          schema: { type: "array" },
          description: "[{ path, line, body }]",
        },
      },
      onlyReads: false,
      calledBy: "anyone",
      call: post,
    },
    pause: {
      says: "Leaves waiting, and why, as the result of the Reviewer that calls it, so it owes no review until it is assigned again.",
      input: { why: "string" },
      onlyReads: false,
      calledBy: "toolkit:reviewers",
      call: (tend, input) => pause(tend, input.why),
    },
    reviewed: {
      says: "The reviews kept under a key, in order: { reviewer, change, rounds: [{ head, round, review }] }, each round also gives its revision when assigned one, review null while it waits, or null for a key never assigned. They are kept after the Reviewer ends.",
      input: { key: "string" },
      onlyReads: true,
      calledBy: "anyone",
      call: (tend, input) => reviewed(tend, input.key),
    },
  },
  listens: [],
  base: false,
  supervises: null,
  words: {},
  publishes: {},
  skills: [],
  components: {},
  results: ["post"],
  ended: async () => {},
});
