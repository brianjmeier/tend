import {
  createContext,
  useCallback,
  useContext,
  useId,
  useLayoutEffect,
  useMemo,
  useState,
} from "react";

import type { ListedSetting } from "../../../../packages/protocol/src/index";
import {
  findableSetting,
  findScorer,
} from "../../../../packages/view/src/settings-find";

export type Found = number | "reading";

type Report = (key: string, found: Found | null) => void;

type Finding = { readonly find: string; readonly report: Report };

const NOT_FINDING: Finding = { find: "", report: () => {} };

export const FindingContext = createContext<Finding>(NOT_FINDING);

export const useFinding = (): string => useContext(FindingContext).find;

export const foundIn = (
  find: string,
  listed: readonly ListedSetting[],
): readonly ListedSetting[] => {
  const scored = findScorer(find);
  return listed.filter((one) => scored(findableSetting(one, "owner")) !== null);
};

export const useFoundHere = (found: Found): void => {
  const { find, report } = useContext(FindingContext);
  const key = useId();
  useLayoutEffect(() => {
    if (find === "") return;
    report(key, found);
    return () => report(key, null);
  }, [find, report, key, found]);
};

export const useNamedHere = (words: readonly string[]): boolean => {
  const { find } = useContext(FindingContext);
  const scored = findScorer(find);
  const named =
    find !== "" &&
    words.some(
      (one) => scored({ id: one, label: one, section: "", words: [] }) !== null,
    );
  useFoundHere(named ? 1 : 0);
  return named;
};

const tallied = (
  was: ReadonlyMap<string, Found>,
  key: string,
  found: Found | null,
): ReadonlyMap<string, Found> => {
  if (found === null) {
    if (!was.has(key)) return was;
    const next = new Map(was);
    next.delete(key);
    return next;
  }
  return was.get(key) === found ? was : new Map(was).set(key, found);
};

const totalOf = (counts: ReadonlyMap<string, Found>): Found => {
  const all = [...counts.values()];
  const found = all.reduce<number>(
    (sum, one) => (one === "reading" ? sum : sum + one),
    0,
  );
  return found === 0 && all.includes("reading") ? "reading" : found;
};

export const useFindingTally = (
  find: string,
): { readonly found: Found; readonly within: Finding } => {
  const [counts, setCounts] = useState<ReadonlyMap<string, Found>>(
    () => new Map(),
  );
  const report = useCallback<Report>(
    (key, found) => setCounts((was) => tallied(was, key, found)),
    [],
  );
  const within = useMemo(() => ({ find, report }), [find, report]);
  return { found: totalOf(counts), within };
};

export const useFindingScope = (): {
  readonly hidden: boolean;
  readonly within: Finding;
} => {
  const { find } = useContext(FindingContext);
  const { found, within } = useFindingTally(find);
  useFoundHere(found);
  return {
    hidden: find !== "" && (found === 0 || found === "reading"),
    within,
  };
};
