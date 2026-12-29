import {
  isListed,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import { ageOf } from "../../../../packages/view/src/age";
import type {
  AskView,
  AskWho,
  Data,
  Tendy,
} from "../../../../packages/view/src/index";
import { plainWordsOf } from "../../../../packages/view/src/plain";
import { isBackyard, snoozeOf } from "../../../../packages/view/src/snooze";

const MOST_FACES = 5;

export const conversationsIn = (data: Data): readonly TendyId[] =>
  data.tendies
    .filter(
      (one) =>
        isListed(one) &&
        !isBackyard(data, one.id) &&
        snoozeOf(data, one.id) === null,
    )
    .sort(
      (a, b) =>
        Date.parse(b.activeAt) - Date.parse(a.activeAt) ||
        a.name.localeCompare(b.name),
    )
    .map((one) => one.id);

export const facesWith = (
  standing: readonly TendyId[],
  listed: readonly TendyId[],
  opened: TendyId,
): readonly TendyId[] => {
  const here = standing.filter((one) => listed.includes(one));
  const faces = here.length === 0 ? listed.slice(0, MOST_FACES) : here;
  if (faces.includes(opened)) return faces;
  return [...faces.slice(0, MOST_FACES - 1), opened];
};

export type Last =
  | { readonly kind: "draft"; readonly words: string }
  | { readonly kind: "said"; readonly words: string };

export const lastOf = (tendy: Tendy, draft: string, state: string): Last => {
  const typed = draft.trim();
  if (typed !== "") return { kind: "draft", words: typed };
  const standing = tendy.standing.kind === "set" ? tendy.standing.line : "";
  return {
    kind: "said",
    words: plainWordsOf(tendy.line) || standing || state,
  };
};

export type Asker = {
  readonly who: AskWho;
  readonly asks: readonly [AskView, ...AskView[]];
};

export const askersOf = (asks: readonly AskView[]): readonly Asker[] => {
  const by = new Map<string, [AskView, ...AskView[]]>();
  for (const ask of asks) {
    const held = by.get(ask.who.id);
    if (held === undefined) by.set(ask.who.id, [ask]);
    else held.push(ask);
  }
  return [...by.values()].map((held) => ({ who: held[0].who, asks: held }));
};

const NAMED_AT_MOST = 2;

export const othersAsk = (names: readonly string[]): string => {
  if (names.length === 1) return `${names[0]} asks too`;
  if (names.length === NAMED_AT_MOST) return `${names.join(" and ")} ask too`;
  const more = names.length - NAMED_AT_MOST;
  return `${names.slice(0, NAMED_AT_MOST).join(", ")} and ${more} more ask too`;
};

export const lastMoved = (tendy: Tendy, now: number): string =>
  ageOf(tendy.activeAt, now);

export type Looked = Readonly<Record<string, string>>;

export const saidNew = (looked: Looked, tendy: Tendy): boolean => {
  const was = looked[tendy.id];
  return was !== undefined && tendy.line !== "" && was !== markOf(tendy.line);
};

export const lookedAt = (looked: Looked, tendy: Tendy): Looked => {
  const mark = markOf(tendy.line);
  return looked[tendy.id] === mark ? looked : { ...looked, [tendy.id]: mark };
};

export const metIn = (looked: Looked, data: Data): Looked => {
  let met: Record<string, string> | null = null;
  for (const one of data.tendies) {
    const { id } = one;
    if ((met ?? looked)[id] !== undefined) continue;
    met ??= { ...looked };
    met[id] = markOf(one.line);
  }
  return met ?? looked;
};

const markOf = (words: string): string => {
  let mark = 5381;
  for (let at = 0; at < words.length; at += 1)
    mark = (mark * 33) ^ words.charCodeAt(at);
  return (mark >>> 0).toString(36);
};

export const keptLooked = (value: unknown): Looked =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? Object.fromEntries(
        Object.entries(value).filter(
          (one): one is [string, string] => typeof one[1] === "string",
        ),
      )
    : {};
