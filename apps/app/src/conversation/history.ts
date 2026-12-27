import type { Cursor, Row } from "../../../../packages/protocol/src/index";

export const HISTORY_BYTES = 8 * 1024 * 1024;

const MEASURED_AS = 6;

export const FULL_WORDS =
  "The rows on screen fill the memory this conversation may hold. Show fewer before reading more.";

export type Reading = "newest" | "asked";

export type Merged =
  { readonly kind: "held" } | { readonly kind: "full"; readonly why: string };

export type Navigation = {
  readonly earlier: Cursor | null;
  readonly gaps: readonly number[];
};

export type History = {
  merge(rows: readonly Row[], reading: Reading): Merged;
  rows(): readonly Row[];
  pin(seen: readonly number[]): void;
  navigation(): Navigation;
  bytes(): number;
  clear(): void;
};

type Held = {
  readonly row: Row;
  readonly bytes: number;
  readonly segment: number;
};

const encoder = new TextEncoder();

const measured = (row: Row): number =>
  encoder.encode(JSON.stringify(row)).length * MEASURED_AS;

const totalOf = (held: ReadonlyMap<number, Held>): number =>
  [...held.values()].reduce((sum, one) => sum + one.bytes, 0);

export const history = (bound: number): History => {
  let held = new Map<number, Held>();
  const touched = new Map<number, number>();
  let newest: number | null = null;
  let pinned = new Set<number>();
  let clock = 0;
  let segments = 0;

  let sorted: {
    readonly of: ReadonlyMap<number, Held>;
    readonly rows: readonly Row[];
    readonly navigation: Navigation;
  } | null = null;

  const navigationOf = (rows: readonly Held[]): Navigation => {
    const cuts = rows.flatMap((one) =>
      one.row.row.kind === "wentBack"
        ? [{ from: one.row.row.before, to: one.row.n }]
        : [],
    );
    const cut = (from: number, to: number): boolean =>
      cuts.some((span) => span.from <= from && to <= span.to);
    const first = rows[0];
    const gaps = rows.flatMap((one, at) => {
      const after = rows[at + 1];
      return after !== undefined &&
        after.row.n > one.row.n + 1 &&
        !cut(one.row.n + 1, after.row.n)
        ? [one.row.n]
        : [];
    });
    return {
      earlier:
        first === undefined || first.row.n === 0 || cut(0, first.row.n)
          ? null
          : { kind: "before", row: first.row.n },
      gaps,
    };
  };

  const ordered = (): {
    readonly rows: readonly Row[];
    readonly navigation: Navigation;
  } => {
    if (sorted !== null && sorted.of === held) return sorted;
    const rows = [...held.values()].sort(
      (one, other) => one.row.n - other.row.n,
    );
    sorted = {
      of: held,
      rows: rows.map((one) => one.row),
      navigation: navigationOf(rows),
    };
    return sorted;
  };

  const touch = (segment: number): void => {
    clock += 1;
    touched.set(segment, clock);
  };

  const victimsIn = (
    from: ReadonlyMap<number, Held>,
    incoming: number,
    keepNewest: number | null,
  ): readonly [segment: number, rows: number[]][] => {
    const kept = new Set([incoming, keepNewest]);
    const groups = new Map<number, number[]>();
    for (const [n, one] of from) {
      if (pinned.has(one.row.n)) kept.add(one.segment);
      const group = groups.get(one.segment);
      if (group === undefined) groups.set(one.segment, [n]);
      else group.push(n);
    }
    return [...groups]
      .filter(([segment]) => !kept.has(segment))
      .sort(
        ([one], [other]) => (touched.get(one) ?? 0) - (touched.get(other) ?? 0),
      );
  };

  return {
    merge: (rows, reading) => {
      if (rows.length === 0) return { kind: "held" };
      segments += 1;
      const segment = segments;
      const next = new Map(held);
      for (const row of rows)
        next.set(row.n, { row, bytes: measured(row), segment });
      const keepNewest = reading === "newest" ? segment : newest;
      let total = totalOf(next);
      if (total > bound) {
        for (const [victim, group] of victimsIn(next, segment, keepNewest)) {
          for (const n of group) {
            total -= next.get(n)!.bytes;
            next.delete(n);
          }
          touched.delete(victim);
          if (total <= bound) break;
        }
        if (total > bound) return { kind: "full", why: FULL_WORDS };
      }
      held = next;
      newest = keepNewest;
      touch(segment);
      return { kind: "held" };
    },
    rows: () => ordered().rows,
    pin: (seen) => {
      pinned = new Set(seen);
      for (const segment of new Set(
        seen.flatMap((n) => {
          const one = held.get(n);
          return one === undefined ? [] : [one.segment];
        }),
      ))
        touch(segment);
    },
    navigation: () => ordered().navigation,
    bytes: () => totalOf(held),
    clear: () => {
      held = new Map();
      touched.clear();
      newest = null;
    },
  };
};
