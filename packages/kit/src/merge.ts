import type { Merged } from "../../tend/src/describe";
import { mergedText, nameCounts, placedDeepIn, statementsIn } from "./language";
import {
  checkedText,
  distinctProblems,
  faultsIn,
  refusedAtWrite,
  type Found,
  type Problem,
} from "./check";
import { groupedWords } from "./said";
import { KIT_VERSION } from "./version";

export const DESCRIPTION_CHARS = 131_072;

const FEWER = "say it in fewer or shorter statements";

const NO_STATEMENT =
  "statements holds no statement: write one per line as name = Part(...), and name = null to take one out";

const pagedTwiceInRoot = (text: string, root: unknown): readonly string[] => {
  if (!text.includes("Page")) return [];
  const regions = placedDeepIn(root).flatMap((placed) =>
    placed.part === "Page" && typeof placed.props.region === "string"
      ? [placed.props.region]
      : [],
  );
  const seen = new Set<string>();
  const twice = new Set<string>();
  for (const region of regions) {
    if (seen.has(region)) twice.add(region);
    else seen.add(region);
  }
  return [...twice].map(
    (region) =>
      `the region "${region}" is drawn by Page more than once: draw each region's Page once`,
  );
};

const tooLong = (text: string): string =>
  `the description would hold ${text.length} characters, and a garden's description holds at most ${DESCRIPTION_CHARS}: ${FEWER}`;

const reasonsFor = (problems: readonly Problem[]): readonly string[] =>
  groupedWords(problems.map(refusedAtWrite));

export const refusedIn = (text: string): readonly string[] => {
  if (text.length > DESCRIPTION_CHARS) return [tooLong(text)];
  const { found, root } = checkedText(text, "garden");
  const problems = distinctProblems(found);
  return problems.length > 0
    ? reasonsFor(problems)
    : pagedTwiceInRoot(text, root);
};

// Keep each occurrence separate until after the comparison. Two equal bad nodes can
// have one diagnostic, and changing a referenced array can change a Graph in place.
const identityOf = (one: Found): string =>
  JSON.stringify([one.problem, one.props]);

const introduced = (
  kept: string,
  text: string,
  changed: ReadonlySet<string>,
  found: readonly Found[],
): readonly Found[] => {
  if (!kept || found.length === 0) return found;
  const before = new Map<string, number>();
  for (const old of faultsIn(kept, "garden")) {
    const key = identityOf(old);
    before.set(key, (before.get(key) ?? 0) + 1);
  }
  if (before.size === 0) return found;
  let oldNames: ReadonlyMap<string, number> | null = null;
  let newNames: ReadonlyMap<string, number> | null = null;
  return found.filter((one) => {
    const problem = one.problem;
    if (problem.about !== "part") return true;
    if (one.props === null) {
      if (changed.has(problem.statement)) return true;
      if (oldNames === null) oldNames = nameCounts(kept);
      if (newNames === null) newNames = nameCounts(text);
      if (
        (newNames.get(problem.statement) ?? 0) >
        (oldNames.get(problem.statement) ?? 0)
      )
        return true;
    }
    const key = identityOf(one);
    const count = before.get(key) ?? 0;
    if (count === 0) return true;
    before.set(key, count - 1);
    return false;
  });
};

export const merged = (kept: string, statements: string): Merged => {
  if (statements.length > DESCRIPTION_CHARS)
    return {
      kind: "refused",
      reasons: [
        `the statements sent hold ${statements.length} characters, and a garden's description holds at most ${DESCRIPTION_CHARS}: ${FEWER}`,
      ],
    };
  const sent = statementsIn(statements);
  if (sent.length === 0) return { kind: "refused", reasons: [NO_STATEMENT] };
  const blank = kept.trim() === "";
  const text = mergedText(blank ? statements : kept, statements);
  if (text.length > DESCRIPTION_CHARS)
    return { kind: "refused", reasons: [tooLong(text)] };
  const { found, root } = checkedText(text, "garden");
  const added =
    found.length === 0
      ? []
      : distinctProblems(
          introduced(kept, text, new Set(sent.map((one) => one.name)), found),
        );
  const reasons =
    added.length > 0 ? reasonsFor(added) : pagedTwiceInRoot(text, root);
  if (reasons.length > 0) return { kind: "refused", reasons };
  const now = statementsIn(text).map((one) => one.name);
  const nowSet = new Set(now);
  const keptNames = blank ? [] : statementsIn(kept).map((one) => one.name);
  const removed = new Set(
    sent.filter((one) => one.removes).map((one) => one.name),
  );
  const before = new Set<string>(keptNames);
  for (const one of sent) if (!one.removes) before.add(one.name);
  const remaining =
    found.length === 0
      ? {}
      : { remaining: reasonsFor(distinctProblems(found)) };
  return {
    kind: "described",
    ...remaining,
    text,
    kit: KIT_VERSION,
    statements: now,
    dropped: [...before].filter(
      (name) => !nowSet.has(name) && !removed.has(name),
    ),
  };
};
