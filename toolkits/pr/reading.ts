import {
  callerOf,
  decodedOr,
  decodeWith,
  defineTool,
  doneAll,
  list,
  refused,
  struct,
  text,
  valueOf,
  whole,
  type Answer,
  type Json,
  type Outcome,
  type Tend,
  type TendyId,
} from "tend";

import {
  findingWords,
  foundOf,
  type PrFacts,
  type ReviewPlaces,
} from "../github/facts";
import {
  itemOutcomeOf,
  readingState,
  receivedAll,
  receiverTool,
  type ItemOutcome,
  type Received,
  type ReceivedOne,
} from "../reading/index";
import {
  tendedByCaller,
  tendedOf,
  sameRef,
  tendersOf,
  type Tended,
} from "./tender";
import { READ_WITHIN_MS, readKey } from "./owes";
import { fresh, SETTLED, type PrRef } from "./reads";
import {
  change,
  readRecord,
  type Judged,
  type PrRecord,
  type Wait,
} from "./record";
import { rulingsOf } from "./rulings";
import { named, short } from "./send";
import { echoed, keepVerdicts, type Judging } from "./verdicts";
import { answered, PR, refusing } from "./tools/answers";

const READ_ASKED_AT_MOST = 200;

const JUDGED = "pr.judged";

export const FINDING_ASKS = `A finding is what someone left on a pull request for its author: a review, a comment in its conversation, or a thread on a line of its code. Its words say who wrote it, where, and their words. In a thread, its opening words are quoted line by line by "> ", and each reply is said under them as "@who replied:" with its words quoted the same way. In a long thread, a line "(N replies not shown)" stands where replies were left out; the latest replies follow it.

Ask one question of it: does it ask the author for work: a code change, a reply or an answer? Answer { verdict, why }: a verdict, and why in one sentence on one line.
- needs-change when it asks for a change to the code, however politely or indirectly it is put.
- needs-answer when it asks a question, or asks for a reply and no change.
- nothing when it asks for no work: a bot's note that its own run failed or is under way, a summary, thanks, a status note or an approval, a review that only holds the merge until its writer decides, or something its replies show is already done.

Your sentence is read by whoever fixes the pull request: say what the finding asks, not what to do about it.`;

const notWaiting = (finding: string, link: string, head: string): string =>
  `${echoed(finding)} no longer waits to be read on ${link} at ${short(head)}, so nothing was kept: read what waits with reading.waiting`;

const wordsMoved = (finding: string): string =>
  `the words of ${echoed(finding)} changed since they were given to you, so nothing was kept: they are given again as they stand; read what waits with reading.waiting`;

const NOT_ITS_READER =
  "pr keeps a verdict only from the Reader pr.read assigned the pull request's findings to, through reading.answer";

const notGivenWords = (finding: string): string =>
  `${echoed(finding)} was not given to you by whoever reads the pull request's findings now, so nothing was kept: read what waits with reading.waiting`;

const NOT_A_TENDY = refused(
  "denied",
  "a pull request's findings are read by the Reader pr.read assigned them to",
);

const KEPT: Answer = doneAll({ kept: true });

const READING_PREFIX = "reading:";

type Given = {
  readonly id: string;
  readonly words: string;
  readonly read: string;
};

type Reading = {
  readonly holder: string;
  readonly head: string;
  readonly given: readonly Given[];
};

const reading = struct<Reading>({
  holder: text,
  head: text,
  given: list(struct<Given>({ id: text, words: text, read: text })),
});

type About = PrRef & { readonly holder: string; readonly read: string };

const aboutCodec = struct<About>({
  owner: text,
  repo: text,
  number: whole,
  holder: text,
  read: text,
});

const readingKey = (ref: PrRef): string =>
  `${READING_PREFIX}${ref.owner.toLowerCase()}/${ref.repo.toLowerCase()}#${ref.number}`;

const READING_KEY = /^reading:([^/]+)\/([^#]+)#(\d+)$/;

const tendedOfKey = (key: string): Tended | null => {
  const found = READING_KEY.exec(key);
  return found === null
    ? null
    : tendedOf({ owner: found[1]!, repo: found[2]!, number: Number(found[3]) });
};

const readingIn = (raw: Json | null): Reading | null =>
  decodedOr(reading, raw, null);

type Kept = {
  readonly key: string;
  readonly tended: Tended;
  readonly kept: Reading;
};

const readings = async (tend: Tend): Promise<readonly Kept[]> => {
  const keys = (await tend.store.keys()).filter((key) =>
    key.startsWith(READING_PREFIX),
  );
  const all = await Promise.all(
    keys.map(async (key): Promise<readonly Kept[]> => {
      const tended = tendedOfKey(key);
      const kept = readingIn(await tend.store.get(key));
      return tended === null || kept === null ? [] : [{ key, tended, kept }];
    }),
  );
  return all.flat();
};

type Waiting = { readonly id: string; readonly to: string };

const judgedNow = (
  record: PrRecord,
  facts: PrFacts,
  finding: string,
): boolean =>
  record.verdicts.some(
    (one) => one.finding === finding && one.read === readKey(facts, finding),
  );

const waitingIn = (
  record: PrRecord,
  facts: PrFacts,
  now: number,
): readonly Waiting[] =>
  record.waits.flatMap((wait) => {
    if (
      wait.head !== facts.head ||
      now >= wait.owedAt ||
      judgedNow(record, facts, wait.finding)
    )
      return [];
    const found = foundOf(facts, AT_THE_HEAD, wait.finding);
    return found === null ? [] : [{ id: wait.finding, to: found.to }];
  });

const AT_THE_HEAD: ReviewPlaces = {
  "comment-review": "the review it left at the head",
  approval: "the review that approved it",
  change: "the review that requested changes at the head",
};

const givenOf = (
  facts: PrFacts,
  link: string,
  ids: readonly string[],
): readonly Given[] =>
  ids.flatMap((id) => {
    const found = foundOf(facts, AT_THE_HEAD, id);
    const read = readKey(facts, id);
    return found === null || read === null
      ? []
      : [{ id, words: findingWords(link, found.shown, []), read }];
  });

type Asked = {
  readonly owner: string;
  readonly repo: string;
  readonly number: number;
  readonly head: string;
  readonly unread: readonly string[];
  readonly readAsNothing: readonly string[];
};

const FINDING = /^(comment-review|comment|thread|change):\S{1,200}$/;

const askedRefusal = (asked: Asked): string | null => {
  if (asked.unread.length > READ_ASKED_AT_MOST)
    return `at most ${READ_ASKED_AT_MOST} findings wait to be read at once, not ${asked.unread.length}`;
  if (asked.readAsNothing.length > READ_ASKED_AT_MOST)
    return `at most ${READ_ASKED_AT_MOST} findings are named as read as needing nothing at once, not ${asked.readAsNothing.length}`;
  const wrong =
    [...asked.unread, ...asked.readAsNothing].find((id) => !FINDING.test(id)) ??
    null;
  if (wrong !== null)
    return `a finding is named as pr.owes names it, comment-review:, comment:, thread: or change: and its id, not ${echoed(wrong)}`;
  return asked.head.trim() === ""
    ? "pr.read names the head pr.owes read"
    : null;
};

const assign = (
  tend: Tend,
  tended: Tended,
  holder: TendyId,
  given: readonly Given[],
): Promise<Answer> =>
  tend.call("reading.assign", {
    adopt: "any",
    once: tend.world.ids.mint(),
    key: readingKey(tended),
    under: "caller",
    items: given.map((one) => ({
      id: one.id,
      words: one.words,
      asks: FINDING_ASKS,
      about: {
        owner: tended.owner,
        repo: tended.repo,
        number: tended.number,
        holder,
        read: one.read,
      },
    })),
    then: JUDGED,
  });

const unassigned = async (
  tend: Tend,
  tended: Tended,
  me: TendyId,
): Promise<Answer> => {
  const key = readingKey(tended);
  const kept = readingIn(await tend.store.get(key));
  if (kept === null || kept.holder !== me) return doneAll({ waiting: 0 });
  const emptied = await assign(tend, tended, me, []);
  if (emptied.kind !== "done") return emptied;
  const removed = await tend.store.remove(key);
  return removed.kind === "written"
    ? doneAll({ waiting: 0 })
    : refused(
        "unreachable",
        `the call ended before pr could forget who reads ${key.slice(READING_PREFIX.length)}; call it again`,
      );
};

const waitsWith = (
  waits: readonly Wait[],
  head: string,
  ids: readonly string[],
  owedAt: number,
): readonly Wait[] => {
  const atHead = waits.filter((one) => one.head === head);
  return [
    ...atHead,
    ...ids
      .filter((id) => !atHead.some((one) => one.finding === id))
      .map((finding) => ({ finding, head, owedAt, why: null })),
  ].slice(-READ_ASKED_AT_MOST);
};

const stillNamed = async (
  tend: Tend,
  tended: Tended,
  named: readonly string[],
): Promise<Answer> => {
  const unnamed = (one: Judged): boolean =>
    one.verdict === "nothing" && !named.includes(one.finding);
  const now = await readRecord(tend, tended);
  if (now.kind === "refused") return refusing(now);
  if (!now.record.verdicts.some(unnamed)) return KEPT;
  const changed = await change(tend, tended, (record) => ({
    record: {
      ...record,
      verdicts: record.verdicts.filter((one) => !unnamed(one)),
    },
    value: null,
  }));
  return changed.kind === "refused" ? refusing(changed) : KEPT;
};

const keptWaits = async (
  tend: Tend,
  tended: Tended,
  move: (waits: readonly Wait[]) => readonly Wait[],
): Promise<Answer> => {
  const changed = await change(tend, tended, (record) => ({
    record: { ...record, waits: move(record.waits) },
    value: null,
  }));
  return changed.kind === "refused" ? refusing(changed) : KEPT;
};

const owedNow = (
  tend: Tend,
  tended: Tended,
  head: string,
  findings: readonly string[],
  why: string,
): Promise<Answer> => {
  const now = tend.world.clock.now();
  return keptWaits(tend, tended, (waits) =>
    waits.map((one) =>
      one.head === head && findings.includes(one.finding)
        ? { ...one, owedAt: Math.min(one.owedAt, now), why }
        : one,
    ),
  );
};

const unstarted = async (
  tend: Tend,
  tended: Tended,
  asked: Asked,
  why: string,
): Promise<Answer> => {
  const owed = await owedNow(
    tend,
    tended,
    asked.head,
    asked.unread,
    `its reader could not start (${why})`,
  );
  if (owed.kind !== "done") return owed;
  return refused(
    "unreachable",
    `no reader could start for the findings on ${tended.link} (${why}), so the ${asked.unread.length} that wait are owed to you unread from now`,
  );
};

type GivenFor =
  | { readonly kind: "given"; readonly given: readonly Given[] }
  | { readonly kind: "refused"; readonly answer: Answer };

const givenFor = async (
  tend: Tend,
  tended: Tended,
  kept: Reading | null,
  asked: Asked,
): Promise<GivenFor> => {
  const ids = [...new Set(asked.unread)];
  const cached = kept === null || kept.head !== asked.head ? [] : kept.given;
  const all = ids.flatMap((id) => cached.filter((one) => one.id === id));
  if (all.length === ids.length) return { kind: "given", given: all };
  const found = await fresh(tend, tended, "all");
  return found.kind === "found"
    ? { kind: "given", given: givenOf(found.facts, tended.link, ids) }
    : { kind: "refused", answer: refusing(found) };
};

const sameReading = (was: Reading | null, now: Reading): boolean =>
  was !== null &&
  was.holder === now.holder &&
  was.head === now.head &&
  JSON.stringify(was.given) === JSON.stringify(now.given);

const handed = async (
  tend: Tend,
  tended: Tended,
  me: TendyId,
  asked: Asked,
): Promise<Answer> => {
  const key = readingKey(tended);
  const was = readingIn(await tend.store.get(key));
  if (
    was !== null &&
    was.holder !== me &&
    (await tendersOf(tend, tended)).has(was.holder as TendyId)
  )
    return doneAll({ waiting: asked.unread.length });
  const given = await givenFor(tend, tended, was, asked);
  if (given.kind === "refused") return given.answer;
  const now: Reading = { holder: me, head: asked.head, given: given.given };
  if (
    !sameReading(was, now) &&
    (await tend.store.put(key, now as unknown as Json)).kind !== "written"
  )
    return refused(
      "unreachable",
      `the call ended before pr could keep what it gives to be read on ${tended.link}; call it again`,
    );
  const assigned = await assign(tend, tended, me, given.given);
  const state = valueOf(assigned, "state", readingState);
  if (state.kind !== "value")
    return assigned.kind === "refused" ? assigned : state;
  if (state.value.kind === "unstarted")
    return unstarted(tend, tended, asked, state.value.why);
  const waiting = valueOf(assigned, "waiting", whole);
  if (waiting.kind !== "value") return waiting;
  if (state.value.kind !== "failed") return doneAll({ waiting: waiting.value });
  const owed = await owedNow(
    tend,
    tended,
    asked.head,
    state.value.items,
    state.value.why,
  );
  return owed.kind === "done" ? doneAll({ waiting: waiting.value }) : owed;
};

const readOf = async (tend: Tend, asked: Asked): Promise<Answer> => {
  const me = callerOf(tend);
  if (me === null) return NOT_A_TENDY;
  const ruled = rulingsOf(tend);
  if (ruled.kind === "refused")
    return { kind: "refused", refusal: ruled.refusal };
  const tended =
    (await tendedByCaller(tend)).find((one) => sameRef(one, asked)) ?? null;
  if (tended === null)
    return refused(
      "denied",
      `pr.read reads only the findings of a pull request you tend, and you do not tend ${named(asked)}`,
    );
  const wrong = askedRefusal(asked);
  if (wrong !== null) return refused("invalid", wrong);
  const pruned = await stillNamed(tend, tended, asked.readAsNothing);
  if (pruned.kind !== "done") return pruned;
  if (!ruled.rulings.readFirst || asked.unread.length === 0)
    return unassigned(tend, tended, me);
  const waited = await keptWaits(tend, tended, (waits) =>
    waitsWith(
      waits,
      asked.head,
      asked.unread,
      tend.world.clock.now() + READ_WITHIN_MS,
    ),
  );
  if (waited.kind !== "done") return waited;
  return handed(tend, tended, me, asked);
};

type Verdict = { readonly verdict: string; readonly why: string };

const verdictCodec = struct<Verdict>({ verdict: text, why: text });

const SHAPE =
  "the answer is { verdict, why }: needs-change, needs-answer or nothing, and why in one sentence on one line";

const ungiven = (
  tend: Tend,
  key: string,
  findings: readonly string[],
): Promise<unknown> =>
  tend.store.update(key, (raw) => {
    const was = readingIn(raw);
    return was === null
      ? raw
      : ({
          ...was,
          given: was.given.filter((one) => !findings.includes(one.id)),
        } as unknown as Json);
  });

type GivenFinding = { readonly one: ReceivedOne; readonly about: About };

const judgedOn = async (
  tend: Tend,
  me: TendyId,
  tended: Tended,
  given: readonly GivenFinding[],
): Promise<readonly ItemOutcome[]> => {
  const record = await readRecord(tend, tended);
  if (record.kind === "refused")
    return given.map((each) => itemOutcomeOf(each.one.item, refusing(record)));
  const found = await fresh(tend, tended, "all");
  if (found.kind !== "found")
    return given.map((each) => itemOutcomeOf(each.one.item, refusing(found)));
  const facts = found.facts;
  const at = tend.world.clock.now();
  const waiting = waitingIn(record.record, facts, at);
  const outcomes: ItemOutcome[] = [];
  const moved: string[] = [];
  const judging: Judging[] = [];
  for (const { one, about } of given) {
    const now = waiting.find((each) => each.id === one.item) ?? null;
    const read = decodeWith(verdictCodec, one.answer);
    if (read.kind !== "decoded")
      outcomes.push({
        kind: "refused",
        item: one.item,
        why: `${SHAPE}: ${read.why}`,
      });
    else if (
      record.record.verdicts.some(
        (each) =>
          each.finding === one.item &&
          each.read === about.read &&
          each.verdict === read.value.verdict,
      )
    )
      outcomes.push({ kind: "kept", item: one.item });
    else if (now === null)
      outcomes.push({
        kind: "gone",
        item: one.item,
        why: notWaiting(one.item, tended.link, facts.head),
      });
    else if (about.read !== readKey(facts, one.item)) {
      moved.push(one.item);
      outcomes.push({
        kind: "gone",
        item: one.item,
        why: wordsMoved(one.item),
      });
    } else
      judging.push({
        finding: one.item,
        read: about.read,
        verdict: read.value.verdict,
        why: read.value.why,
        to: now.to,
        by: me,
        at,
      });
  }
  if (moved.length > 0) await ungiven(tend, readingKey(tended), moved);
  const wrote = await keepVerdicts(tend, tended, judging);
  return [
    ...outcomes,
    ...judging.map((one, place) =>
      itemOutcomeOf(one.finding, answered(wrote[place]!)),
    ),
  ];
};

const judgedOf = async (
  tend: Tend,
  input: Received,
  me: TendyId,
): Promise<Answer> => {
  const tended = tendedOfKey(input.key);
  const kept =
    tended === null ? null : readingIn(await tend.store.get(input.key));
  const outcomes = new Map<string, ItemOutcome>();
  const given: GivenFinding[] = [];
  for (const one of input.answers) {
    const about = decodedOr(aboutCodec, one.about, null);
    if (
      tended !== null &&
      kept !== null &&
      about !== null &&
      about.holder === kept.holder &&
      sameRef(tendedOf(about), tended)
    )
      given.push({ one, about });
    else
      outcomes.set(one.item, {
        kind: "gone",
        item: one.item,
        why: notGivenWords(one.item),
      });
  }
  if (tended !== null && given.length > 0)
    for (const outcome of await judgedOn(tend, me, tended, given))
      outcomes.set(outcome.item, outcome);
  return receivedAll(input.answers.map((one) => outcomes.get(one.item)!));
};

export const staleReadings = async (tend: Tend): Promise<readonly Tended[]> => {
  const me = callerOf(tend);
  if (me === null) return [];
  const mine = (await readings(tend)).filter((one) => one.kept.holder === me);
  if (mine.length === 0) return [];
  const ruled = rulingsOf(tend);
  if (ruled.kind === "rulings" && !ruled.rulings.readFirst)
    return mine.map((one) => one.tended);
  const tended = await tendedByCaller(tend);
  return mine
    .filter((one) => !tended.some((pull) => sameRef(pull, one.tended)))
    .map((one) => one.tended);
};

export const endStale = async (
  tend: Tend,
  stale: readonly Tended[],
): Promise<Outcome> => {
  const me = callerOf(tend);
  if (me === null) return SETTLED;
  const outcomes: Outcome[] = [];
  for (const one of stale) {
    const ended = await unassigned(tend, one, me);
    outcomes.push(
      ended.kind === "refused"
        ? { kind: "failed", refusal: ended.refusal }
        : SETTLED,
    );
  }
  return outcomes.find((outcome) => outcome.kind !== "settled") ?? SETTLED;
};

export const endReading = async (tend: Tend, tendy: TendyId): Promise<void> => {
  const keys = (await tend.store.keys()).filter((key) =>
    key.startsWith(READING_PREFIX),
  );
  await Promise.all(
    keys.map(async (key) => {
      const kept = readingIn(await tend.store.get(key));
      return kept === null || kept.holder === tendy
        ? tend.store.remove(key)
        : null;
    }),
  );
};

const READ_SAYS =
  "Has the findings pr.owes answered as unread read by a Reader inside your garden, with the head it read them at; nothing unread ends their reading. readAsNothing names those pr.owes answered as read as needing nothing; any other kept as needing nothing leaves your board.";

const JUDGED_SAYS =
  "Receives, inside reading.answer, the Reader's verdicts on findings pr.read gave it, { key, answers: [{ item, about, answer }] } with each answer { verdict, why }: needs-change, needs-answer or nothing, and why in one sentence on one line; they are kept at the pull request's head in one write, and each finding is answered on its own. A finding that no longer waits, whose words changed since they were given, or given by a Fixer that no longer reads the pull request's findings, is answered as gone; the next pr.read gives it again as it stands.";

export const readingTools = {
  read: defineTool({
    says: READ_SAYS,
    input: {
      ...PR,
      head: "string",
      unread: { type: "array", items: "string" },
      readAsNothing: { type: "array", items: "string" },
    },
    onlyReads: false,
    calledBy: "anyone",
    call: (tend, input) => readOf(tend, input),
  }),
  judged: {
    ...receiverTool(JUDGED_SAYS, NOT_ITS_READER, judgedOf),
    calledBy: "toolkit:reading" as const,
  },
};
