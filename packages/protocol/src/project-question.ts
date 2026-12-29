import type { Call } from "./ask";

export type ProjectLine = {
  readonly says: string;
  readonly code: string | null;
};

const ASKED_AS = "project-settings/";

const BESIDE = "\t";

export const projectQuestionKey = (project: string, version: string): string =>
  `${ASKED_AS}${version}/${project}`;

export const isProjectQuestion = ({
  askedBy,
  key,
}: Pick<Call, "askedBy" | "key">): boolean =>
  askedBy === "reminder" && key?.startsWith(ASKED_AS) === true;

export type ProjectCard = {
  readonly lines: readonly ProjectLine[];
  readonly folds: readonly ProjectFold[];
};

export type ProjectFold = {
  readonly says: string;
  readonly lines: readonly ProjectLine[];
};

export const hasActing = ({ lines }: ProjectCard): boolean => lines.length > 1;

const FOLDED = "\n\n";

const written = (lines: readonly ProjectLine[]): string =>
  lines
    .map(({ says, code }) => (code === null ? says : says + BESIDE + code))
    .join("\n");

const linesIn = (text: string): readonly ProjectLine[] =>
  text.split("\n").map((line) => {
    const at = line.indexOf(BESIDE);
    return at === -1
      ? { says: line, code: null }
      : { says: line.slice(0, at), code: line.slice(at + BESIDE.length) };
  });

export const projectCard = ({ lines, folds }: ProjectCard): string =>
  [
    lines,
    ...folds.map((fold) => [{ says: fold.says, code: null }, ...fold.lines]),
  ]
    .map(written)
    .join(FOLDED);

export const projectCardIn = (text: string): ProjectCard => {
  const [lines, ...folds] = text.split(FOLDED).map(linesIn);
  return {
    lines: lines!,
    folds: folds.map(([summary, ...rest]) => ({
      says: summary!.says,
      lines: rest,
    })),
  };
};
