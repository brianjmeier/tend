import { problemsIn, shippedProblemsIn, type Problem } from "./check";
import { THIS_ONE_IS } from "./given";

export type Piece = {
  readonly kind: "words" | "statement" | "part" | "written";
  readonly text: string;
};

const piece = (kind: Piece["kind"], text: string): Piece => ({ kind, text });

export const problemPieces = (problem: Problem): readonly Piece[] => {
  if (problem.about === "text")
    return [piece("words", `The description ${problem.message}`)];
  if (problem.about === "statement")
    return [
      piece("statement", problem.statement),
      piece("words", ` ${problem.message}`),
    ];
  return [
    piece("words", "In "),
    piece("statement", problem.statement),
    piece("words", ", "),
    piece("part", problem.part),
    piece("words", ` ${problem.message}`),
  ];
};

const textOf = (pieces: readonly Piece[]): string =>
  pieces.map((one) => one.text).join("");

export const problemWords = (problem: Problem): string =>
  textOf(problemPieces(problem));

export type Grouped = {
  readonly said: readonly Piece[];
  readonly each: readonly (readonly Piece[])[];
};

type Shaped = {
  readonly statement: string;
  readonly part: string;
  readonly rule: string;
  readonly written: string;
};

const shapedOf = (problem: Problem): Shaped | null => {
  if (problem.about !== "part") return null;
  const at = problem.message.indexOf(THIS_ONE_IS);
  return at === -1
    ? null
    : {
        statement: problem.statement,
        part: problem.part,
        rule: problem.message.slice(0, at),
        written: problem.message.slice(at + THIS_ONE_IS.length),
      };
};

const sameRule = (one: Shaped, other: Shaped): boolean =>
  one.part === other.part && one.rule === other.rule;

const listed = (statements: readonly string[]): readonly Piece[] =>
  statements.flatMap((statement, at) => [
    ...(at === 0
      ? []
      : [piece("words", at === statements.length - 1 ? " and " : ", ")]),
    piece("statement", statement),
  ]);

const groupedTogether = (first: Shaped, shaped: readonly Shaped[]): Grouped => {
  const statements = [...new Set(shaped.map((one) => one.statement))];
  return {
    said: [
      piece("words", "In "),
      ...listed(statements),
      piece("words", ", "),
      piece("part", first.part),
      piece("words", ` ${first.rule}, and these ${shaped.length} are not:`),
    ],
    each: shaped.map((one) =>
      statements.length === 1
        ? [piece("written", one.written)]
        : [
            piece("statement", one.statement),
            piece("words", " "),
            piece("written", one.written),
          ],
    ),
  };
};

export const problemsGrouped = (
  problems: readonly Problem[],
): readonly Grouped[] => {
  const unique = [
    ...new Map(
      problems.map((problem) => [problemWords(problem), problem]),
    ).values(),
  ];
  const shaped = unique.map(shapedOf);
  return unique.flatMap((problem, at) => {
    const own = shaped[at] ?? null;
    const alike =
      own === null
        ? []
        : shaped.flatMap((other) =>
            other !== null && sameRule(own, other) ? [other] : [],
          );
    if (own === null || alike.length < 2)
      return [{ said: problemPieces(problem), each: [] }];
    return alike[0] === own ? [groupedTogether(own, alike)] : [];
  });
};

export const groupedWords = (problems: readonly Problem[]): readonly string[] =>
  problemsGrouped(problems).map((one) =>
    one.each.length === 0
      ? textOf(one.said)
      : `${textOf(one.said)} ${one.each.map(textOf).join("; ")}`,
  );

export const said = (text: string): readonly string[] =>
  problemsIn(text).map(problemWords);

export const saidShipped = (text: string): readonly string[] =>
  shippedProblemsIn(text).map(problemWords);
