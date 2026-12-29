import { isRecord } from "tend";

type Facts = { readonly [key: string]: unknown };

type Known = {
  readonly numbers: ReadonlySet<number>;
  readonly isAny: boolean;
  readonly isExact: boolean;
};

const HIDDEN = "a password field (value not shown)";
const VALUE_HIDDEN = "(value not shown)";
const TEXT_HIDDEN = "(text not shown)";

const numberOf = (element: unknown): number =>
  Number(/:(\d+)$/.exec(String(element))?.[1] ?? -1);

const isField = (one: Facts): boolean =>
  one.is_password === true ||
  [one.role, one.subrole].includes("AXSecureTextField");
const isFieldsRow = (row: string): boolean => row.includes("AXSecure");

const listOf = (elements: unknown): readonly Facts[] =>
  Array.isArray(elements) ? elements.filter(isRecord) : [];

const numbersWith = (
  elements: unknown,
  known: ReadonlySet<number>,
): ReadonlySet<number> => {
  const numbers = new Set(known);
  for (const one of listOf(elements))
    if (isField(one) || numbers.has(Number(one.parent_index ?? -1)))
      numbers.add(numberOf(one.element_token));
  return numbers;
};

const elementsWithout = (
  elements: unknown,
  numbers: ReadonlySet<number>,
): readonly Facts[] =>
  listOf(elements).map((one) => {
    if (!numbers.has(numberOf(one.element_token))) return one;
    const { element_token, role, subrole, frame, parent_index } = one;
    const { title, description, placeholder, in_web_content } = one;
    return {
      ...{ element_token, role, subrole, frame, parent_index, in_web_content },
      ...(isField(one) ? { title, description, placeholder } : {}),
      is_password: true,
    };
  });

const ROW = /^((\s*)- (?:\[(\d+)\] )?AX\w+)(?: "[^"]*")?/;

const treeWithout = (tree: string, numbers: ReadonlySet<number>): string => {
  let field: number | null = null;
  return tree
    .split("\n")
    .flatMap((line) => {
      const [named, role, indent = "", number] = ROW.exec(line) ?? [];
      if (field !== null && role === undefined) return [];
      if (field !== null && indent.length > field)
        return [`${role} ${VALUE_HIDDEN}`];
      const isIt =
        role !== undefined &&
        (numbers.has(Number(number ?? -1)) || isFieldsRow(line));
      field = isIt ? indent.length : null;
      return [isIt ? `${named} ${VALUE_HIDDEN}` : line];
    })
    .join("\n");
};

const CHANGE = /^([+~-]) (?:\[(\d+)\] )?(\S.*)$/;
const MOVED = /^reindexed: \[(\d+)-(\d+)\] -> \[(\d+)-/;
const MORE_MOVED = "reindexed: more";
const HOLDERS = /^AX(?:Window|Sheet)\b/;

const movedIn = (
  changes: readonly string[],
  numbers: ReadonlySet<number>,
): ReadonlySet<number> => {
  const gone = new Set<number>();
  const moves: (readonly [first: number, last: number, by: number])[] = [];
  for (const line of changes) {
    const [, sign, number] = CHANGE.exec(line) ?? [];
    if (sign === "-" && number !== undefined) gone.add(Number(number));
    const [first, last, now] = (MOVED.exec(line) ?? []).slice(1).map(Number);
    if (now !== undefined) moves.push([first!, last!, now - first!]);
  }
  return new Set(
    [...numbers]
      .filter((one) => !gone.has(one))
      .map(
        (one) =>
          one +
          (moves.find(([first, last]) => one >= first && one <= last)?.[2] ??
            0),
      ),
  );
};

const changesWithout = (
  changes: readonly string[],
  elements: unknown,
  before: Known,
  now: Known,
): readonly string[] => {
  const listed = new Set(
    listOf(elements).map((one) => numberOf(one.element_token)),
  );
  return changes.flatMap((line) => {
    const [, sign, number, row = ""] = CHANGE.exec(line) ?? [];
    if (sign === undefined) return [];
    const at = number === undefined ? "" : `[${number}] `;
    const known = sign === "-" ? before : now;
    if (
      isFieldsRow(row) ||
      (number !== undefined && known.numbers.has(Number(number)))
    )
      return [`${sign} ${at}${HIDDEN}`];
    const isTold =
      !known.isAny ||
      HOLDERS.test(row) ||
      (known.isExact &&
        number !== undefined &&
        (sign === "-" || listed.has(Number(number))));
    if (isTold) return [`${sign} ${at}${row}`];
    const role = /^AX\w+/.exec(row)?.[0];
    return [`${sign} ${at}${role ?? "a row"} ${TEXT_HIDDEN}`];
  });
};

const NONE: Known = { numbers: new Set(), isAny: false, isExact: true };
const UNKNOWN: Known = { numbers: new Set(), isAny: true, isExact: false };
const MOST_READINGS = 64;

export const passwordsOut = (): ((facts: Facts, since: unknown) => Facts) => {
  const readings = new Map<string, Known>();
  const keeps = (id: unknown, known: Known): void => {
    if (typeof id !== "string") return;
    readings.set(id, known);
    const [oldest] = readings.keys();
    if (readings.size > MOST_READINGS) readings.delete(oldest!);
  };
  return ({ observations: _, focused_element: __, ...facts }, since) => {
    const { tree_markdown: tree, tree_diff: diff, elements } = facts;
    if (typeof diff !== "string") {
      const numbers = numbersWith(elements, new Set());
      const rows = typeof tree === "string" ? tree : "";
      const isAny = numbers.size > 0 || isFieldsRow(rows);
      if (typeof tree === "string" || elements !== undefined)
        keeps(facts.snapshot_id, { ...NONE, numbers, isAny });
      return {
        ...facts,
        ...(elements === undefined
          ? {}
          : { elements: elementsWithout(elements, numbers) }),
        ...(typeof tree === "string"
          ? { tree_markdown: treeWithout(tree, numbers) }
          : {}),
      };
    }
    const changes = diff.split("\n");
    const before = readings.get(String(since)) ?? UNKNOWN;
    const numbers = numbersWith(elements, movedIn(changes, before.numbers));
    const now: Known = {
      numbers,
      isAny: before.isAny || numbers.size > 0 || changes.some(isFieldsRow),
      isExact:
        before.isExact && !changes.some((one) => one.startsWith(MORE_MOVED)),
    };
    keeps(facts.snapshot_id, now);
    return {
      ...facts,
      elements: elementsWithout(elements, numbers),
      tree_diff: changesWithout(changes, elements, before, now).join("\n"),
    };
  };
};
