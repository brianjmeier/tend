export const VERDICTS = ["approve", "changes"] as const;

export type Verdict = (typeof VERDICTS)[number];

export type Patch = { readonly path: string; readonly patch: string };

export type Typed = {
  readonly path: string;
  readonly line: number;
  readonly body: string;
};

export type Finding = {
  readonly words: string;
  readonly path: string;
  readonly line: number;
  readonly lines: string;
};

export type Wrong =
  | { readonly kind: "unchanged path"; readonly path: string }
  | {
      readonly kind: "unchanged line";
      readonly path: string;
      readonly line: number;
    };

export type Split =
  | { readonly kind: "split"; readonly findings: readonly Finding[] }
  | { readonly kind: "wrong"; readonly words: string; readonly wrong: Wrong };

type Row = {
  readonly mark: "+" | "-" | " ";
  readonly line: number | null;
  readonly text: string;
};

type Hunk = {
  readonly first: number;
  readonly last: number;
  readonly rows: readonly Row[];
};

type Cited = { readonly path: string; readonly line: number };

const HEADER = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/;

// Six rows each side of the cited one show what it says and what changed around it, without the rest of a long hunk.
const AROUND = 6;

const markOf = (raw: string): Row["mark"] | null => {
  const first = raw.charAt(0);
  if (first === "+" || first === "-" || first === " ") return first;
  return null;
};

const hunkFrom = (header: RegExpExecArray, body: readonly string[]): Hunk => {
  const first = Number(header[1]);
  const count = header[2] === undefined ? 1 : Number(header[2]);
  const next = { line: first };
  const rows = body.flatMap((raw): Row[] => {
    const mark = markOf(raw);
    if (mark === null) return [];
    if (mark === "-") return [{ mark, line: null, text: raw.slice(1) }];
    const row = { mark, line: next.line, text: raw.slice(1) };
    next.line += 1;
    return [row];
  });
  return { first, last: first + Math.max(count, 1) - 1, rows };
};

export const hunksOf = (patch: string): readonly Hunk[] => {
  const lines = patch.split("\n");
  const starts = lines.flatMap((line, at) => (HEADER.test(line) ? [at] : []));
  return starts.map((start, at) =>
    hunkFrom(
      HEADER.exec(lines[start]!)!,
      lines.slice(start + 1, starts[at + 1] ?? lines.length),
    ),
  );
};

const isInside = (hunk: Hunk, line: number): boolean =>
  line >= hunk.first && line <= hunk.last;

const numbered = (row: Row, width: number, cited: number): string =>
  `${row.line === cited && row.mark !== "-" ? ">" : " "} ${(row.line === null ? "" : String(row.line)).padStart(width)} ${row.mark} ${row.text}`;

const cutFrom = (hunk: Hunk, cited: Cited): string => {
  const at = Math.max(
    hunk.rows.findIndex((row) => row.line === cited.line && row.mark !== "-"),
    0,
  );
  const rows = hunk.rows.slice(Math.max(at - AROUND, 0), at + AROUND + 1);
  const width = String(hunk.last).length;
  return [
    `${cited.path}, line ${cited.line}:`,
    ...rows.map((row) => numbered(row, width, cited.line)),
  ].join("\n");
};

export const pathOf = (finding: Typed): string =>
  finding.path.replace(/^\.\//, "");

const findingOf = (
  typed: Typed,
  patches: ReadonlyMap<string, readonly Hunk[]>,
): Finding | Wrong => {
  const path = pathOf(typed);
  const hunks = patches.get(path);
  if (hunks === undefined) return { kind: "unchanged path", path };
  const hunk = hunks.find((one) => isInside(one, typed.line)) ?? null;
  if (hunk === null) return { kind: "unchanged line", path, line: typed.line };
  return {
    words: typed.body,
    path,
    line: typed.line,
    lines: cutFrom(hunk, { path, line: typed.line }),
  };
};

const isFinding = (one: Finding | Wrong): one is Finding => "words" in one;

const patchesOf = (
  patches: readonly Patch[],
): ReadonlyMap<string, readonly Hunk[]> => {
  const joined = new Map<string, string>();
  for (const one of patches)
    joined.set(one.path, `${joined.get(one.path) ?? ""}${one.patch}`);
  return new Map([...joined].map(([path, patch]) => [path, hunksOf(patch)]));
};

export const linesOf = (words: string): readonly string[] =>
  words.split("\n").filter((line) => line.trim() !== "");

// A finding cites a line of the change, so one off the diff is refused by code and never reaches a reader.
export const splitReview = (
  typed: readonly Typed[],
  patches: readonly Patch[],
): Split => {
  const hunks = patchesOf(patches);
  const findings: Finding[] = [];
  for (const one of typed) {
    const found = findingOf(one, hunks);
    if (!isFinding(found))
      return { kind: "wrong", words: one.body, wrong: found };
    findings.push(found);
  }
  return { kind: "split", findings };
};

export const commentsOf = (
  findings: readonly {
    readonly path: string;
    readonly line: number;
    readonly words: string;
  }[],
): readonly Typed[] =>
  findings.map((one) => ({ path: one.path, line: one.line, body: one.words }));

export const wordsWith = (
  summary: string,
  comments: readonly Typed[],
): string =>
  [
    summary,
    ...comments.map((one) => `${one.path}:${one.line} ${one.body}`),
  ].join("\n");
