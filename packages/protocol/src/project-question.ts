import type { Call } from "./ask";

/** One thing a project's own settings do, in words, and the command or address they do it with. */
export type ProjectLine = {
  readonly says: string;
  readonly code: string | null;
};

const ASKED_AS = "project-settings/";

// Neither part of a line holds a tab or a line end: both are spelled out where the project's files are read.
const BESIDE = "\t";

export const projectQuestionKey = (project: string, version: string): string =>
  `${ASKED_AS}${version}/${project}`;

/** Whether this asks about a project's own settings, so that nothing in its words acts. */
export const isProjectQuestion = ({
  askedBy,
  key,
}: Pick<Call, "askedBy" | "key">): boolean =>
  askedBy === "reminder" && key?.startsWith(ASKED_AS) === true;

/** What a card about a project shows: its own lines, and folded away what does not act by itself or is not used. */
export type ProjectCard = {
  readonly lines: readonly ProjectLine[];
  readonly folds: readonly ProjectFold[];
};

export type ProjectFold = {
  readonly says: string;
  readonly lines: readonly ProjectLine[];
};

/** Whether anything on the card acts by itself. The folder it is about always stands there too. */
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
