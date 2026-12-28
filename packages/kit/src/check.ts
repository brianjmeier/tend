import type { z } from "zod/v4";

import {
  GONE_PARTS,
  KIT_ROOT,
  LANGUAGE_OF,
  partNamed,
  TENDS_OWN,
  type Writer,
} from "./kit";
import {
  depthOf,
  doesIn,
  Do,
  placedIn,
  saidIn,
  type Parsed,
  type Said,
} from "./language";
import { actionsOf, wordOf, type Holds, type Part } from "./part";

export const DEEPEST = 64;

export const MOST_STATEMENTS = 500;

export const MOST_PARTS = 2000;

export const DEEPEST_PARTS = 32;

export type Problem =
  | {
      readonly about: "part";
      readonly statement: string;
      readonly part: string;
      readonly message: string;
    }
  | {
      readonly about: "statement";
      readonly statement: string;
      readonly message: string;
    }
  | { readonly about: "text"; readonly message: string };

const LITERAL = "a description is literal";

const START = "a description starts with root = Stack(...)";

const TENDS_UNNAMED =
  "belongs to Tend's own screens, so a garden's description cannot name it";

const TENDS = `${TENDS_UNNAMED} and it is left out`;

const TENDS_OWN_NAMES: ReadonlySet<string> = new Set(
  TENDS_OWN.map((part) => part.name),
);

const NO_LONGER = "is a part Tend no longer has";

const LEFT_OUT = `${NO_LONGER}, so it is left out`;

const GONE_NAMES: ReadonlySet<string> = new Set(GONE_PARTS);

const notHeld = (problem: Problem): Problem => {
  if (problem.about !== "part") return problem;
  if (TENDS_OWN_NAMES.has(problem.part)) return { ...problem, message: TENDS };
  return GONE_NAMES.has(problem.part)
    ? { ...problem, message: LEFT_OUT }
    : problem;
};

const AT_WRITE: ReadonlyMap<string, string> = new Map([
  [TENDS, TENDS_UNNAMED],
  [LEFT_OUT, NO_LONGER],
]);

export const refusedAtWrite = (problem: Problem): Problem => ({
  ...problem,
  message: AT_WRITE.get(problem.message) ?? problem.message,
});

const isObject = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null;

const isWord = (value: unknown): boolean =>
  typeof value === "string" ||
  typeof value === "number" ||
  typeof value === "boolean";

const shapeOf = (part: Part): Readonly<Record<string, z.ZodType>> =>
  part.props.shape as Readonly<Record<string, z.ZodType>>;

const whatSaid = (said: Said): string =>
  said.kind === "call" ? `calls @${said.name}` : said.says;

export const heldBy = (holds: Holds, child: unknown): boolean => {
  const placed = placedIn(child);
  return (
    holds === "any" ||
    (holds !== "none" && placed !== null && holds.includes(placed.part))
  );
};

const isPlain = (value: unknown): boolean =>
  isWord(value) || (Array.isArray(value) && value.every(isPlain));

const partsDeepIn = (
  value: unknown,
  path: readonly string[],
): readonly (readonly [string, string])[] => {
  if (Array.isArray(value))
    return value.flatMap((each, at) =>
      partsDeepIn(each, [...path, String(at)]),
    );
  const placed = placedIn(value);
  return placed !== null && path.length > 2
    ? [[path.join("/"), placed.part]]
    : [];
};

const valueAt = (value: unknown, path: readonly PropertyKey[]): unknown =>
  path.reduce<unknown>(
    (at, key) =>
      isObject(at)
        ? (at as Readonly<Record<PropertyKey, unknown>>)[key]
        : undefined,
    value,
  );

const saidByTheParser = (value: unknown, issue: z.core.$ZodIssue): boolean =>
  issue.code === "invalid_type" &&
  issue.path.length === 1 &&
  valueAt(value, issue.path) !== undefined;

type PartMeta = {
  readonly plainKeys: readonly (readonly [string, z.ZodType])[];
  readonly actions: readonly string[];
  readonly actionSet: ReadonlySet<string>;
  readonly hasObjectChecks: boolean;
};

const PART_META = new WeakMap<Part, PartMeta>();

const metaOf = (part: Part): PartMeta => {
  const cached = PART_META.get(part);
  if (cached !== undefined) return cached;
  const actions = actionsOf(part);
  const actionSet = new Set(actions);
  const plainKeys = Object.entries(shapeOf(part)).filter(
    ([key]) => key !== "children" && !actionSet.has(key),
  );
  const def = (
    part.props as unknown as {
      readonly def?: {
        readonly checks?: readonly unknown[];
        readonly catchall?: unknown;
      };
    }
  ).def;
  const hasObjectChecks =
    (def?.checks?.length ?? 0) > 0 || def?.catchall !== undefined;
  const meta: PartMeta = { plainKeys, actions, actionSet, hasObjectChecks };
  PART_META.set(part, meta);
  return meta;
};

const keysWrong = (
  part: Part,
  props: Readonly<Record<string, unknown>>,
): readonly string[] => {
  const { plainKeys } = metaOf(part);
  let errors: string[] | null = null;
  for (let i = 0; i < plainKeys.length; i += 1) {
    const [key, schema] = plainKeys[i]!;
    const value = props[key];
    if (!isPlain(value)) {
      const deep = partsDeepIn(value, [key]);
      if (deep.length > 0) {
        if (errors === null) errors = [];
        for (const [at, put] of deep)
          errors.push(
            `"${at}" holds words, so the ${put} put in it leaves this ${part.name} out`,
          );
      }
    } else {
      const checked = schema.safeParse(value);
      if (!checked.success) {
        const issues = Array.isArray(value)
          ? checked.error.issues.filter(
              (issue) => !saidByTheParser(value, issue),
            )
          : checked.error.issues;
        if (issues.length > 0) {
          if (errors === null) errors = [];
          for (const issue of issues)
            errors.push(
              `"${[key, ...issue.path.map(String)].join("/")}": ${issue.message}`,
            );
        }
      }
    }
  }
  return errors ?? [];
};

const disagreeing = (
  part: Part,
  props: Readonly<Record<string, unknown>>,
): readonly string[] => {
  if (!metaOf(part).hasObjectChecks) return [];
  const checked = part.props.safeParse(props);
  return checked.success
    ? []
    : checked.error.issues
        .filter((issue) => issue.path.length === 0)
        .map((issue) => issue.message);
};

export const wordsWrong = (
  part: Part,
  props: Readonly<Record<string, unknown>>,
): readonly string[] => {
  const own = keysWrong(part, props);
  return own.length > 0 ? own : disagreeing(part, props);
};

const actionWrong = (
  part: Part,
  key: string,
  value: unknown,
): readonly string[] => {
  const said = saidIn(value);
  if (said === null) return [];
  if (said.kind === "call" && said.name === Do.name)
    return said.does === null
      ? [
          `"${key}": @${Do.name} holds the whole sentence its Tendy is told when it is pressed, and this one says nothing, so this ${part.name} is left out`,
        ]
      : [];
  const named = said.kind === "call" ? `@${said.name}` : said.says;
  return [
    `"${key}": only @${Do.name}("sentence") is the kit's own, so ${named} does nothing here and this ${part.name} is left out`,
  ];
};

const wordless = (
  part: Part,
  props: Readonly<Record<string, unknown>>,
  key: string,
): readonly string[] =>
  wordOf(part, props, key) === null
    ? [
        `"${key}": this ${part.name} gives the person no word to press, so it is left out`,
      ]
    : [];

const valueWrong = (key: string, value: unknown): readonly string[] => {
  const values = Array.isArray(value) ? value : [value];
  return values
    .flatMap((each) => [saidIn(each)].filter((said) => said !== null))
    .map((said) => `"${key}" ${whatSaid(said)}; ${LITERAL}`);
};

const childrenWrong = (
  part: Part,
  props: Readonly<Record<string, unknown>>,
): readonly string[] => {
  const children = Array.isArray(props.children) ? props.children : [];
  return children
    .filter(
      (child) =>
        saidIn(child) === null &&
        (placedIn(child) === null || !heldBy(part.holds, child)),
    )
    .map((child) => placedIn(child))
    .map((placed) =>
      placed === null
        ? "holds only parts, so the value put in it is left out"
        : `holds only ${[part.holds].flat().join(", ")}, so the ${placed.part} put in it is left out`,
    );
};

export type Found = {
  readonly problem: Problem;
  readonly spoils: boolean;
  readonly props: Readonly<Record<string, unknown>> | null;
};

const leaves = (problem: Problem): Found => ({
  problem,
  spoils: false,
  props: null,
});

const spoils = (problem: Problem): Found => ({
  problem,
  spoils: true,
  props: null,
});

const foundIn = (
  part: Part,
  props: Readonly<Record<string, unknown>>,
  at: (message: string) => Problem,
  out: Found[],
): void => {
  const words = wordsWrong(part, props);
  for (const message of words) out.push({ ...leaves(at(message)), props });
  const { actionSet } = metaOf(part);
  for (const key in props) {
    const value = props[key];
    if (actionSet.has(key)) {
      for (const message of actionWrong(part, key, value))
        out.push({ ...spoils(at(message)), props });
      if (words.length === 0) {
        for (const message of wordless(part, props, key))
          out.push({ ...spoils(at(message)), props });
      }
    } else {
      for (const message of valueWrong(key, value))
        out.push({ ...spoils(at(message)), props });
    }
  }
  for (const message of childrenWrong(part, props))
    out.push({ ...leaves(at(message)), props });
};

const walkInto = (value: unknown, statement: string, out: Found[]): void => {
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1)
      walkInto(value[i], statement, out);
    return;
  }
  const placed = placedIn(value);
  if (placed === null) return;
  const here = placed.statement ?? statement;
  const part = partNamed(placed.part);
  if (part !== undefined)
    foundIn(
      part,
      placed.props,
      (message) => ({
        about: "part",
        statement: here,
        part: placed.part,
        message,
      }),
      out,
    );
  for (const key in placed.props) walkInto(placed.props[key], here, out);
};

const sizeOf = (
  root: unknown,
): { readonly parts: number; readonly deepest: number } => {
  let parts = 0;
  let deepest = 0;
  const visit = (value: unknown, depth: number): void => {
    if (parts > MOST_PARTS || deepest > DEEPEST_PARTS) return;
    if (Array.isArray(value)) {
      value.forEach((each) => visit(each, depth));
      return;
    }
    const placed = placedIn(value);
    if (placed === null) return;
    parts += 1;
    deepest = Math.max(deepest, depth);
    Object.values(placed.props).forEach((each) => visit(each, depth + 1));
  };
  visit(root, 0);
  return { parts, deepest };
};

const whole = (message: string): Problem => ({ about: "text", message });

const about = (statement: string, message: string): Problem => ({
  about: "statement",
  statement,
  message,
});

const statementsOf = (parsed: Parsed): readonly Found[] => [
  ...parsed.variables.map((name) =>
    spoils(
      about(
        name,
        `is a $variable; ${LITERAL}, so write its value where it is used`,
      ),
    ),
  ),
  ...parsed.queries.map((name) =>
    spoils(about(name, `is a Query; ${LITERAL} and reaches no data`)),
  ),
  ...parsed.mutations.map((name) =>
    spoils(about(name, `is a Mutation; ${LITERAL} and reaches no data`)),
  ),
  ...parsed.unresolved.map((name) =>
    leaves(about(name, "is used but never written")),
  ),
  ...parsed.orphaned.map((name) =>
    leaves(about(name, "is not reached from root, so it is not drawn")),
  ),
];

const rootOf = (parsed: Parsed): readonly Found[] => {
  const root = placedIn(parsed.root);
  if (root === null && parsed.rootFaulted) return [];
  if (root === null)
    return [
      spoils(
        whole(
          parsed.statements === 0
            ? `has no statements; ${START}`
            : `has no root; ${START}`,
        ),
      ),
    ];
  if (root.part === KIT_ROOT) return [];
  return [
    spoils(
      about(
        root.statement ?? "root",
        `is a ${root.part}, and a description's root is always a ${KIT_ROOT}`,
      ),
    ),
  ];
};

export type Reading = {
  readonly problems: readonly Problem[];
  readonly drawn: boolean;
};

const refused = (problem: Problem): readonly Found[] => [spoils(problem)];

type Checked = { readonly found: readonly Found[]; readonly root: unknown };

const CHECK_CACHE_LIMIT = 32;

const CHECK_CACHE: Readonly<Record<Writer, Map<string, Checked>>> = {
  garden: new Map(),
  tend: new Map(),
};

const computeCheckedText = (text: string, by: Writer): Checked => {
  const depth = depthOf(text);
  if (depth > DEEPEST)
    return {
      found: refused(
        whole(
          `nests brackets ${depth} deep; a description nests them at most ${DEEPEST} deep`,
        ),
      ),
      root: null,
    };
  const parsed = LANGUAGE_OF[by].parse(text);
  if (parsed.statements > MOST_STATEMENTS)
    return {
      found: refused(
        whole(
          `has ${parsed.statements} statements; a description holds at most ${MOST_STATEMENTS}`,
        ),
      ),
      root: parsed.root,
    };
  const size = sizeOf(parsed.root);
  if (size.parts > MOST_PARTS)
    return {
      found: refused(
        whole(
          `draws more than ${MOST_PARTS} parts; a description draws at most ${MOST_PARTS}`,
        ),
      ),
      root: parsed.root,
    };
  if (size.deepest > DEEPEST_PARTS)
    return {
      found: refused(
        whole(
          `nests parts more than ${DEEPEST_PARTS} deep; a description nests them at most ${DEEPEST_PARTS} deep`,
        ),
      ),
      root: parsed.root,
    };
  const found: Found[] = [
    ...rootOf(parsed),
    ...parsed.problems.map(notHeld).map(leaves),
    ...statementsOf(parsed),
  ];
  walkInto(parsed.root, "root", found);
  return { found, root: parsed.root };
};

export const checkedText = (text: string, by: Writer): Checked => {
  const cache = CHECK_CACHE[by];
  const cached = cache.get(text);
  if (cached !== undefined) return cached;
  const result = computeCheckedText(text, by);
  if (cache.size >= CHECK_CACHE_LIMIT) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(text, result);
  return result;
};

export const faultsIn = (text: string, by: Writer): readonly Found[] =>
  checkedText(text, by).found;

export const distinctProblems = (
  found: readonly Found[],
): readonly Problem[] => [
  ...new Map(
    found.map((one) => [JSON.stringify(one.problem), one.problem]),
  ).values(),
];

export const readDescription = (text: string, by: Writer): Reading => {
  const found = faultsIn(text, by);
  return {
    problems: distinctProblems(found),
    drawn: !found.some((one) => one.spoils),
  };
};

export const problemsIn = (text: string): readonly Problem[] =>
  readDescription(text, "garden").problems;

export const shippedProblemsIn = (text: string): readonly Problem[] =>
  readDescription(text, "tend").problems;

export type Told = { readonly word: string; readonly sentence: string };

type Verdict = Readonly<Record<string, Told>> | null;

const VERDICTS = new WeakMap<object, Map<string, Verdict>>();

export const toldIn = (
  part: Part,
  props: Readonly<Record<string, unknown>>,
): Verdict => {
  let kept = VERDICTS.get(props);
  if (kept !== undefined && kept.has(part.name)) return kept.get(part.name)!;
  const verdict = checkedIn(part, props);
  if (kept === undefined) {
    kept = new Map();
    VERDICTS.set(props, kept);
  }
  kept.set(part.name, verdict);
  return verdict;
};

const checkedIn = (
  part: Part,
  props: Readonly<Record<string, unknown>>,
): Verdict => {
  if (wordsWrong(part, props).length > 0) return null;
  const { actions } = metaOf(part);
  if (actions.length === 0) return EMPTY_TOLD;
  const told = actions.flatMap((key) => {
    const word = wordOf(part, props, key);
    const sentence = doesIn(props[key]);
    return word === null || sentence === null
      ? []
      : [[key, { word, sentence }] as const];
  });
  return told.length === actions.length ? Object.fromEntries(told) : null;
};

const EMPTY_TOLD: Readonly<Record<string, Told>> = {};

export const drawable = (
  part: Part,
  props: Readonly<Record<string, unknown>>,
): boolean => toldIn(part, props) !== null;

export const drawsAs = (child: unknown): boolean => {
  const placed = placedIn(child);
  const part = placed === null ? undefined : partNamed(placed.part);
  return placed !== null && part !== undefined && drawable(part, placed.props);
};
