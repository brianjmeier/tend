import {
  placeWordsOf,
  THIS_MACHINE,
  type ArchivedLine,
  type Hand,
  type TendyId,
} from "../../protocol/src/index";
import { ageOf } from "./age";
import { staysWords } from "./fill";
import { roleWordsIn, type Data } from "./index";
import { compareMatches, exactIdentity, searchScorer } from "./search-match";

export const NOT_KEPT = "Archived before Tend kept what a restore needs";

export type Restore =
  | { readonly kind: "offered" }
  | { readonly kind: "notKept"; readonly words: string };

export type ArchivedRowView = {
  readonly id: TendyId;
  readonly name: string;
  readonly why: string | null;
  readonly meta: string;
  readonly restore: Restore;
  readonly stays: string;
};

export type Found =
  | { readonly kind: "nothingArchived" }
  | { readonly kind: "noMatch"; readonly words: string }
  | { readonly kind: "rows" };

export type ArchiveView = {
  readonly sub: string;
  readonly found: Found;
  readonly away: readonly string[];
  readonly rows: readonly ArchivedRowView[];
};

type Row = {
  readonly view: ArchivedRowView;
  readonly role: string;
  readonly endedAt: number;
};

const NO_LONGER_HERE = "a Tendy no longer here";

const byWhom = (
  line: ArchivedLine,
  nameOf: (tendy: TendyId) => string,
): string => {
  const by: Hand = line.endedBy;
  if (by.kind === "person") return "by you";
  if (by.kind === "tend") return "by Tend";
  return by.tendy === line.id ? "by itself" : `by ${nameOf(by.tendy)}`;
};

const searched = (rows: readonly Row[], query: string): readonly Row[] => {
  const score = searchScorer(query);
  const isNamed = exactIdentity(query);
  const matched = rows
    .flatMap((row) => {
      const match = score(row.view.name, row.view.why ?? "", [
        row.role,
        row.view.id,
      ]);
      return match === null ? [] : [{ row, match }];
    })
    .sort((a, b) => compareMatches(a.match, b.match))
    .map(({ row }) => row);
  const named = matched.filter((row) => isNamed([row.view.name, row.view.id]));
  return named.length > 0 ? named : matched;
};

type Seen = Pick<Data, "tendies" | "machines" | "machineRoles">;

const namesIn = (lines: readonly ArchivedLine[], data: Seen) => {
  const names = new Map<TendyId, string>([
    ...lines.map((line) => [line.id, line.name] as const),
    ...data.tendies.map((tendy) => [tendy.id, tendy.name] as const),
  ]);
  return (tendy: TendyId): string => names.get(tendy) ?? NO_LONGER_HERE;
};

const archivedWords = (
  line: ArchivedLine,
  nameOf: (tendy: TendyId) => string,
  now: number,
): string => `archived ${ageOf(line.endedAt, now)} ago ${byWhom(line, nameOf)}`;

const hereOf = (data: Seen): string | null =>
  data.machines.find((one) => one.kind === "here")?.machine ?? null;

export const awayWords = (machine: string): string =>
  `${machine} is not connected, so its archived Tendies may be missing or out of date.`;

export const endedWords = (
  line: ArchivedLine,
  data: Seen,
  now: number,
): string => {
  const said = `${line.name} was ${archivedWords(line, namesIn([line], data), now)}`;
  return line.why === null ? `${said}.` : `${said}: ${line.why}`;
};

export const archiveView = (
  lines: readonly ArchivedLine[],
  data: Seen,
  now: number,
  query: string,
): ArchiveView => {
  const nameOf = namesIn(lines, data);
  const here = hereOf(data);
  const roleOf = (line: ArchivedLine): string => roleWordsIn(data, line).name;
  const rows = lines.map((line): Row => {
    const role = roleOf(line);
    const machine = line.machine === here ? [] : [line.machine];
    return {
      role,
      endedAt: Date.parse(line.endedAt),
      view: {
        id: line.id,
        name: line.name,
        why: line.why,
        meta: [role, ...machine, archivedWords(line, nameOf, now)].join(" · "),
        restore: line.kept
          ? { kind: "offered" }
          : { kind: "notKept", words: NOT_KEPT },
        stays: staysWords(
          line.leaves,
          line.machine === here ? THIS_MACHINE : placeWordsOf(line.machine),
        ),
      },
    };
  });
  const newest = [...rows].sort((a, b) => b.endedAt - a.endedAt);
  const asked = query.trim();
  const away = data.machines.flatMap((one) =>
    one.kind === "notConnected" ? [awayWords(one.machine)] : [],
  );
  if (lines.length === 0)
    return {
      sub: "0 archived",
      found: { kind: "nothingArchived" },
      away,
      rows: [],
    };
  if (asked.length === 0)
    return {
      sub: `${lines.length} archived`,
      found: { kind: "rows" },
      away,
      rows: newest.map(({ view }) => view),
    };
  const shown = searched(newest, asked).map(({ view }) => view);
  const found: Found =
    shown.length === 0
      ? { kind: "noMatch", words: `No archived Tendy matches “${asked}”.` }
      : { kind: "rows" };
  return {
    sub: `${shown.length} of ${lines.length} archived`,
    found,
    away,
    rows: shown,
  };
};
