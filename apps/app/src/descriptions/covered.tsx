import { createContext, useContext, type ReactNode } from "react";

import { partsIn } from "../../../../packages/kit/src/presses";

export type Covered = {
  readonly drawn: ReadonlySet<string>;
  readonly named: ReadonlySet<string>;
  readonly kinds: ReadonlySet<string>;
};

const DRAWN_BY_THE_FRAME = ["needs-you", "conversation"];

const KINDS_DRAWN_BY: Readonly<Record<string, readonly string[]>> = {
  Plots: ["gardens", "tendies-started"],
  Tendies: ["gardens", "tendies-started"],
  Head: ["tendy-header"],
  Running: ["always-running"],
};

const regionOf = (
  props: Readonly<Record<string, unknown>>,
): readonly string[] =>
  typeof props.region === "string" ? [props.region] : [];

type Analyzed = {
  readonly covered: Covered;
  readonly namesHead: boolean;
  readonly afterWithAsks: string | null;
  readonly afterWithoutAsks: string | null;
};

const ANALYZED_CACHE_LIMIT = 32;
const ANALYZED_CACHE = new Map<string, Analyzed>();

const standardAfterFrom = (
  named: ReadonlySet<string>,
  holdsAsks: boolean,
): string | null => {
  const missing = STANDARD.filter(
    (one) => !named.has(one.part) && (one.part !== "Proposals" || holdsAsks),
  );
  return missing.length === 0
    ? null
    : `root = Stack("stack", [${missing.map((one) => one.statement).join(", ")}])`;
};

const analyzedOf = (text: string): Analyzed => {
  const cached = ANALYZED_CACHE.get(text);
  if (cached !== undefined) return cached;
  const placed = partsIn(text);
  const namedParts = new Set(placed.map((one) => one.part));
  const entry: Analyzed = {
    covered: {
      drawn: new Set(
        placed.flatMap((one) =>
          one.part === "Region" ? regionOf(one.props) : [],
        ),
      ),
      named: new Set(placed.flatMap((one) => regionOf(one.props))),
      kinds: new Set([
        ...DRAWN_BY_THE_FRAME,
        ...placed.flatMap((one) => KINDS_DRAWN_BY[one.part] ?? []),
      ]),
    },
    namesHead: namedParts.has("Head"),
    afterWithAsks: standardAfterFrom(namedParts, true),
    afterWithoutAsks: standardAfterFrom(namedParts, false),
  };
  if (ANALYZED_CACHE.size >= ANALYZED_CACHE_LIMIT) {
    const oldest = ANALYZED_CACHE.keys().next().value;
    if (oldest !== undefined) ANALYZED_CACHE.delete(oldest);
  }
  ANALYZED_CACHE.set(text, entry);
  return entry;
};

export const coveredBy = (text: string): Covered => analyzedOf(text).covered;

const STANDARD: readonly {
  readonly part: string;
  readonly statement: string;
}[] = [
  { part: "Asks", statement: 'Asks("own")' },
  { part: "Proposals", statement: 'Proposals("asks")' },
  { part: "Regions", statement: "Regions()" },
];

export const standardAfter = (
  text: string,
  holdsAsks: boolean,
): string | null =>
  holdsAsks
    ? analyzedOf(text).afterWithAsks
    : analyzedOf(text).afterWithoutAsks;

export const namesHead = (text: string): boolean => analyzedOf(text).namesHead;

export const NOTHING_COVERED: Covered = {
  drawn: new Set(),
  named: new Set(),
  kinds: new Set(DRAWN_BY_THE_FRAME),
};

const Covering = createContext<Covered | null>(null);

export function CoveredIn({
  covered,
  children,
}: {
  readonly covered: Covered;
  readonly children: ReactNode;
}) {
  return <Covering.Provider value={covered}>{children}</Covering.Provider>;
}

export const useCovered = (): Covered => {
  const covered = useContext(Covering);
  if (covered === null)
    throw new Error(
      "What a description's own parts already draw is handed in where it is drawn.",
    );
  return covered;
};
