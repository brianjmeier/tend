import type { Json, Tend } from "tend";

import { allTended, known, tenderOf, type Known } from "./tender";
import { unmetAt } from "./blocks";
import { short } from "./send";
import { LEFT_TITLE, leftLine, PULL_REQUESTS, WAITS_ON_YOU } from "./left";
import type { PrRef } from "./reads";
import { decodeRecord, keyOf, RECORD_PREFIX } from "./record";
import { rulingsOf } from "./rulings";
import { WHO_HAS } from "./agreement";
import { openPulls, type OpenPull } from "./open-pulls";
import { hasNow, readStand, type Stand } from "./stand";
import { READY } from "./waits";
import { WATCH_LOOK_MS } from "./watch";

export const PIPELINE = "pipeline";

export const PIPELINE_EVERY_MS = 60_000;

export const READ_AS_NOTHING = "Read as needing nothing";

export const PEOPLE_CAN_LOOK = "People can look";

export const BETWEEN_TENDIES = "Between Tendies";

export const NOBODY_HAS_IT = "nobody has it";

export const NOT_READ_YET = "not read yet";

type Line = { readonly id: string; readonly row: Json };

const idOf = (ref: PrRef): string => keyOf(ref).slice(RECORD_PREFIX.length);

const leftOf = async (
  tend: Tend,
  key: string,
  titles: ReadonlyMap<string, string>,
): Promise<readonly Line[]> => {
  const read = decodeRecord(key, await tend.store.get(key));
  if (read.kind === "refused") return [];
  const tending = read.record.tending;
  return tending !== null && tending.left !== null
    ? [
        {
          id: idOf(tending.pull),
          row: leftLine(
            tending.pull,
            tending.left.why,
            tending.left.owes,
            titles.get(idOf(tending.pull)) ?? LEFT_TITLE,
          ),
        },
      ]
    : [];
};

const tagged = (who: string): Json => ({ word: who, tone: "plain" });

const standingRow = (ref: PrRef, stand: Stand, group: string): Json => ({
  id: idOf(ref),
  title: stand.title,
  end: short(stand.head),
  word: stand.short,
  tone: stand.tone,
  group,
  tags: [tagged(hasNow(stand))],
  progress: null,
});

const groupOf = (draft: boolean): string =>
  draft ? BETWEEN_TENDIES : PEOPLE_CAN_LOOK;

const standingOf = async (
  tend: Tend,
  ref: PrRef,
  tender: string,
): Promise<readonly Line[]> => {
  const stand = await readStand(tend, ref);
  if (stand === null || stand.by !== tender) return [];
  return [
    {
      id: idOf(ref),
      row: standingRow(
        ref,
        stand,
        stand.yours ? WAITS_ON_YOU : groupOf(stand.stage === "draft"),
      ),
    },
  ];
};

const openRow = (id: string, one: OpenPull, tended: boolean): Json => ({
  id,
  title: one.title,
  end: short(one.head),
  word: tended ? NOT_READ_YET : NOBODY_HAS_IT,
  tone: tended ? "plain" : "warn",
  group: groupOf(one.draft),
  tags: tended ? [tagged(WHO_HAS.tender)] : [],
  progress: null,
});

const moreRow = (repository: string, more: number): Json => ({
  id: repository,
  title: `${more} more open pull requests`,
  end: "",
  word: "read on GitHub",
  tone: "plain",
  group: PEOPLE_CAN_LOOK,
  tags: [],
  progress: null,
});

const READY_GROUP = "Ready at last check";

const markedReady = (stand: Stand): boolean => {
  const [wait] = stand.waits;
  return (
    stand.stage === "queue" &&
    !stand.yours &&
    stand.short === READY.short &&
    stand.tone === READY.tone &&
    stand.waits.length === 1 &&
    wait?.who === READY.who &&
    wait.tone === READY.tone &&
    wait.short === READY.short &&
    wait.line === READY.line &&
    wait.then === READY.then
  );
};

const readyRow = async (
  tend: Tend,
  { key, tending, record }: Known,
): Promise<readonly Json[]> => {
  const ref = tending.pull;
  const tender = tenderOf(tend, tending);
  if (
    tender === null ||
    key !== keyOf(ref) ||
    !tending.watching ||
    tending.left !== null
  )
    return [];
  const stand = await readStand(tend, ref);
  if (stand === null || stand.by !== tender) return [];
  const age = tend.world.clock.now() - stand.at;
  if (
    age < 0 ||
    age >= WATCH_LOOK_MS + PIPELINE_EVERY_MS ||
    !/^[a-f0-9]{40}$/.test(stand.head) ||
    !stand.branch ||
    (tending.branch !== null && stand.branch !== tending.branch) ||
    !markedReady(stand)
  )
    return [];
  const book = record.blocked;
  if (
    book !== null &&
    (book.drafted ||
      book.requeue ||
      (book.judgedAt !== null && book.judgedAt !== stand.head) ||
      unmetAt(book, stand.head).length > 0)
  )
    return [];
  return [standingRow(ref, stand, READY_GROUP)];
};

export const landable = async (tend: Tend): Promise<Json> => {
  const rows = await Promise.all(
    (await known(tend)).map((one) => readyRow(tend, one)),
  );
  return {
    from: PULL_REQUESTS,
    groups: [{ name: READY_GROUP, waits: false }],
    items: rows.flat(),
  };
};

const nothingOf = async (
  tend: Tend,
  key: string,
  tended: ReadonlySet<string>,
): Promise<readonly Json[]> => {
  if (!tended.has(key)) return [];
  const read = decodeRecord(key, await tend.store.get(key));
  if (read.kind === "refused") return [];
  const pull = key.slice(RECORD_PREFIX.length);
  return read.record.verdicts
    .filter((one) => one.verdict === "nothing")
    .map((one) => ({
      id: `${pull} ${one.finding}`,
      title: `${one.to} on ${pull}`,
      end: "",
      word: one.why,
      tone: "plain",
      group: READ_AS_NOTHING,
      tags: [],
      progress: null,
    }));
};

export const PIPELINE_GROUPS: readonly Json[] = [
  { name: WAITS_ON_YOU, waits: true },
  { name: PEOPLE_CAN_LOOK, waits: false },
  { name: BETWEEN_TENDIES, waits: false },
];

export const pipelineOf = (
  lines: readonly Json[],
  nothing: readonly Json[],
): Json => ({
  from: PULL_REQUESTS,
  groups:
    nothing.length === 0
      ? PIPELINE_GROUPS
      : [...PIPELINE_GROUPS, { name: READ_AS_NOTHING, waits: false }],
  items: [...lines, ...nothing],
});

export const pipeline = async (tend: Tend): Promise<Json> => {
  const tends = [...(await allTended(tend))].sort((one, other) =>
    keyOf(one.tended).localeCompare(keyOf(other.tended)),
  );
  const tended = new Set(tends.map((one) => keyOf(one.tended)));
  const keys = (await tend.store.keys())
    .filter((key) => key.startsWith(RECORD_PREFIX))
    .sort();
  const listings = await openPulls(tend);
  const open = listings.flatMap(({ owner, repo, pulls }) =>
    pulls.map((one) => ({
      id: idOf({ owner, repo, number: one.number }),
      one,
    })),
  );
  const titles = new Map(open.map(({ id, one }) => [id, one.title]));
  const left = (
    await Promise.all(keys.map((key) => leftOf(tend, key, titles)))
  ).flat();
  const standing = (
    await Promise.all(
      tends.map((one) => standingOf(tend, one.tended, one.tendy)),
    )
  ).flat();
  const ruled = rulingsOf(tend);
  const reading = ruled.kind === "rulings" && ruled.rulings.readFirst;
  const nothing = reading
    ? (
        await Promise.all(keys.map((key) => nothingOf(tend, key, tended)))
      ).flat()
    : [];
  const read = [...left, ...standing];
  const listed = new Set(read.map((line) => line.id));
  const rest = open
    .filter(({ id }) => !listed.has(id))
    .map(({ id, one }) =>
      openRow(id, one, tended.has(`${RECORD_PREFIX}${id}`)),
    );
  const more = listings
    .filter((one) => one.more > 0)
    .map(({ owner, repo, more }) => moreRow(`${owner}/${repo}`, more));
  return pipelineOf(
    [...read.map((line) => line.row), ...rest, ...more],
    nothing,
  );
};
