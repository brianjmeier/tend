import type { Json, Tend } from "tend";

import { allTended } from "./tender";
import { short } from "./send";
import { leftLine, PULL_REQUESTS, WAITS_ON_YOU } from "./left";
import type { PrRef } from "./reads";
import { decodeRecord, keyOf, RECORD_PREFIX } from "./record";
import { rulingsOf } from "./rulings";
import { readStand, STAGES, type Stage } from "./stand";

export const PIPELINE = "pipeline";

export const READ_AS_NOTHING = "Read as needing nothing";

export const STAGE_NAMES: { readonly [S in Stage]: string } = {
  draft: "Draft",
  checks: "Checks",
  reviews: "Reviews",
  queue: "Queue",
};

const leftOf = async (tend: Tend, key: string): Promise<readonly Json[]> => {
  const read = decodeRecord(key, await tend.store.get(key));
  if (read.kind === "refused") return [];
  const tending = read.record.tending;
  return tending !== null && tending.left !== null
    ? [leftLine(tending.pull, tending.left.why, tending.left.owes)]
    : [];
};

const standingOf = async (
  tend: Tend,
  ref: PrRef,
  tender: string,
): Promise<readonly Json[]> => {
  const stand = await readStand(tend, ref);
  if (stand === null || stand.by !== tender) return [];
  return [
    {
      id: keyOf(ref).slice(RECORD_PREFIX.length),
      title: stand.title,
      end: short(stand.head),
      word: stand.short,
      tone: stand.tone,
      group: stand.yours ? WAITS_ON_YOU : STAGE_NAMES[stand.stage],
      tags: [],
      progress: null,
    },
  ];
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
  ...STAGES.map((stage) => ({ name: STAGE_NAMES[stage], waits: false })),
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
  const left = (await Promise.all(keys.map((key) => leftOf(tend, key)))).flat();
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
  return pipelineOf([...left, ...standing], nothing);
};
