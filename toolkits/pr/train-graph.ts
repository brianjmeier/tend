import {
  ComponentId,
  type Json,
  type ListenerDeclaration,
  type Tend,
} from "tend";

import { client } from "../github/client";
import type { PrFacts } from "../github/facts";
import { blockedShort, byWords, openAt, type Names } from "./blocks";
import { namesOf } from "./landing";
import { fresh, SETTLED, type PrRef } from "./reads";
import { EMPTY, keyOf, type PrRecord, type SetBlock } from "./record";
import { rulingsOf, type Rulings } from "./rulings";
import { named } from "./send";
import { BADGE_TONES, type BadgeTone } from "./wait-tones";
import { READY, waitsNow, type Wait } from "./waits";
import { callerOf, nameOf, tenderOf } from "./tender";
import {
  drawnTrain,
  readTrain,
  sameRepository,
  trainGarden,
  type Edge,
  type Train,
} from "./train";

export const TRAIN = "train";

export const TRAIN_SOURCE = `pr.${TRAIN}`;

export const TRAIN_EVERY_MS = 5 * 60_000;

export const TRAIN_NAME = "The merge train";

export const TRAIN_NONE = "No pull request is on this garden's train yet.";

const TRAIN_COMPONENT = ComponentId.spelled(TRAIN_SOURCE);

const TRAIN_PROPOSED = `${TRAIN_NAME}: each pull request, what it waits on and where it stands`;

const PLACED_PREFIX = "train-placed:";

const MOST_WORDS = 8;

const WORD_CHARS = 40;

export type Seen = {
  readonly pull: PrRef;
  readonly facts: PrFacts | null;
  readonly record: PrRecord;
  readonly reads: boolean;
  readonly tender: string | null;
  readonly waits: readonly Wait[];
};

type Tone = BadgeTone;

type Stands = readonly [string, Tone];

const wordsOf = (said: string): readonly string[] =>
  said.split(/\s+/).filter((word) => word !== "");

const shortWord = (word: string): string =>
  word.length > WORD_CHARS ? `${word.slice(0, WORD_CHARS - 1)}…` : word;

export const clipped = (said: string, most: number): string => {
  const all = wordsOf(said);
  const kept =
    all.length <= most ? all : [...all.slice(0, most - 1), `${all[most - 1]}…`];
  return kept.map(shortWord).join(" ");
};

const idOf = (train: Train, pull: PrRef): string =>
  `pr-${train.members.findIndex((one) => keyOf(one.pull) === keyOf(pull)) + 1}`;

const mergedIn = (seen: readonly Seen[], one: Seen): readonly number[] => [
  ...(one.record.blocked?.merged ?? []),
  ...seen.flatMap((other) =>
    other.facts?.state === "merged" && sameRepository(other.pull, one.pull)
      ? [other.pull.number]
      : [],
  ),
];

const headOf = (one: Seen): string =>
  one.facts === null ? "" : one.facts.head;

const blockedBy = (seen: readonly Seen[], one: Seen): readonly SetBlock[] => {
  const merged = mergedIn(seen, one);
  return openAt(one.record.blocked, headOf(one)).filter(
    (set) => !(set.block.kind === "pr" && merged.includes(set.block.pr)),
  );
};

const forPerson = (set: SetBlock): boolean =>
  set.block.kind === "action" && set.block.doer === "person";

const blockedStatus = (
  first: SetBlock,
  blocks: readonly SetBlock[],
): Stands => {
  const person = blocks.find(forPerson);
  return [
    blockedShort((person ?? first).block),
    person === undefined ? "plain" : "waits",
  ];
};

const notBlockWaits = (one: Seen): readonly Wait[] =>
  one.waits.slice(openAt(one.record.blocked, headOf(one)).length);

const stackedOn = (
  seen: readonly Seen[],
  one: Seen,
  facts: PrFacts,
): Stands => {
  const base = seen.find(
    (other) =>
      other.facts !== null &&
      sameRepository(other.pull, one.pull) &&
      other.facts.headRef === facts.baseRef,
  );
  return base === undefined
    ? ["stacked", "plain"]
    : [`stacked on #${base.pull.number}`, "plain"];
};

const openStands = (
  seen: readonly Seen[],
  one: Seen,
  facts: PrFacts,
): Stands => {
  const blocks = blockedBy(seen, one);
  const first = blocks[0];
  if (first !== undefined) return blockedStatus(first, blocks);
  if (facts.defaultBranch !== null && facts.baseRef !== facts.defaultBranch)
    return stackedOn(seen, one, facts);
  const said = notBlockWaits(one)[0] ?? READY;
  return [said.short, BADGE_TONES[said.tone]];
};

const standsOf = (seen: readonly Seen[], one: Seen): Stands => {
  if (!one.reads) return ["record does not read", "warn"];
  if (one.facts === null) return ["cannot be read", "warn"];
  if (one.facts.state === "merged") return ["merged", "good"];
  if (one.facts.state === "closed") return ["closed unmerged", "warn"];
  return openStands(seen, one, one.facts);
};

const titleOf = (one: Seen): string =>
  one.facts === null
    ? named(one.pull)
    : clipped(`#${one.pull.number} ${one.facts.title}`, MOST_WORDS);

const lineOf = (seen: readonly Seen[], one: Seen, names: Names): string => {
  const tends = `${clipped(one.tender ?? "nobody", MOST_WORDS - 1)} tends`;
  const blocks = blockedBy(seen, one).map((set) => byWords(set.block, names));
  const room = MOST_WORDS - wordsOf(tends).length - 1;
  const lead = blocks.length === 1 ? "waits for" : `${blocks.length} waits:`;
  return blocks.length === 0 || room < 3
    ? tends
    : `${tends} · ${clipped(`${lead} ${blocks.join(", ")}`, room)}`;
};

export const drawTrain = (
  train: Train,
  arrows: readonly Edge[],
  seen: readonly Seen[],
  names: Names,
): Json => ({
  name: TRAIN_NAME,
  none: TRAIN_NONE,
  nodes: seen.map((one) => [
    idOf(train, one.pull),
    titleOf(one),
    lineOf(seen, one, names),
    [...standsOf(seen, one)],
    "",
    one.facts === null ? "" : one.facts.url,
  ]),
  edges: arrows.map((one) => [
    idOf(train, one.from),
    idOf(train, one.to),
    one.kind === "stacked" ? "stacked" : "",
  ]),
});

const seenOf = async (
  tend: Tend,
  pull: PrRef,
  record: PrRecord,
  reads: boolean,
  rulings: Rulings,
): Promise<Seen> => {
  const found = await fresh(client(tend), pull, "all");
  const tender = tenderOf(tend, record.tending);
  const facts = found.kind === "found" ? found.facts : null;
  return {
    pull,
    facts,
    record,
    reads,
    tender: tender === null ? null : nameOf(tend, tender),
    waits:
      facts === null ? [] : await waitsNow(tend, pull, facts, record, rulings),
  };
};

export const trainGraph = async (tend: Tend): Promise<Json> => {
  const read = await drawnTrain(tend);
  const ruled = rulingsOf(tend);
  if (read.kind === "refused") throw new Error(read.why);
  if (ruled.kind === "refused")
    throw new Error(`the pr rulings could not be read: ${ruled.refusal.why}`);
  const seen: Seen[] = [];
  for (const one of read.train.members)
    seen.push(
      await seenOf(
        tend,
        one.pull,
        read.recordAt(one.pull) ?? EMPTY,
        !read.unread.some((pull) => keyOf(pull) === keyOf(one.pull)),
        ruled.rulings,
      ),
    );
  return drawTrain(read.train, read.arrows, seen, namesOf(tend));
};

const placedKey = (tend: Tend): string =>
  `${PLACED_PREFIX}${trainGarden(tend)}`;

const headsAlone = (tend: Tend): boolean => {
  const me = callerOf(tend);
  return me !== null && me === trainGarden(tend);
};

export const placeTrain = async (tend: Tend): Promise<void> => {
  const me = callerOf(tend);
  const key = placedKey(tend);
  if (me === null || !headsAlone(tend) || (await tend.store.get(key)) !== null)
    return;
  const board = tend.board(me);
  if (board.kind === "refused") return;
  const proposed = await tend.propose({
    kind: "add",
    region: { id: TRAIN, title: TRAIN_PROPOSED, component: TRAIN_COMPONENT },
  });
  if (proposed.kind === "done") await tend.store.update(key, () => true);
};

const unplaced = async (tend: Tend): Promise<true | null> => {
  if (!headsAlone(tend) || (await tend.store.get(placedKey(tend))) !== null)
    return null;
  const read = await readTrain(tend);
  return read.kind === "train" && read.train.members.length > 0 ? true : null;
};

export const placing: ListenerDeclaration<true> = {
  id: "place-train",
  every: TRAIN_EVERY_MS,
  when: unplaced,
  then: async (tend) => {
    await placeTrain(tend);
    return SETTLED;
  },
};
