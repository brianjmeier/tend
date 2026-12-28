import {
  flag,
  list,
  nullable,
  projectCard,
  projectQuestionKey,
  struct,
  TendyId,
  text,
  union,
  unseenEscaped,
  type ProjectLine,
} from "../../../../packages/protocol/src/index";
import type {
  Brings,
  ProjectShown,
  Renamed,
} from "../../../../packages/programs/src/project-settings";
import { reminderStated, type Stated } from "../asks/index";

export type Own = Extract<Brings, { readonly kind: "own" }>;

/** A version of a project's settings that waits for the person's answer. */
export type Asked = Pick<Own, "called" | "print" | "shown"> & {
  readonly notUsed: readonly ProjectLine[];
  readonly project: string;
  readonly folder: string;
  readonly prints: readonly string[];
  readonly tendies: readonly TendyId[];
  /** The person has said, so those who still stand here only have to be started. */
  readonly isAnswered: boolean;
};

const rowCodec = struct<ProjectLine>({ says: text, code: nullable(text) });

export const askedCodec = struct<Asked>({
  project: text,
  folder: text,
  called: text,
  print: text,
  prints: list(text),
  shown: union<ProjectShown>({
    rows: {
      rows: list(rowCodec),
      folded: nullable(struct({ says: text, rows: list(rowCodec) })),
    },
    unread: { why: text },
  }),
  notUsed: list(rowCodec),
  tendies: list(TendyId),
  isAnswered: flag,
});

export const USE = "Use them";
export const LEAVE = "Leave them out";

export const keyOf = ({
  project,
  print,
}: Pick<Asked, "project" | "print">): string =>
  projectQuestionKey(project, print);

export const askedAs = (
  { at: { project, folder }, called, print, items, shown }: Own,
  notUsed: readonly ProjectLine[],
): Omit<Asked, "tendies" | "isAnswered"> => ({
  project,
  folder,
  called,
  print,
  prints: items.map((one) => one.print),
  shown,
  notUsed,
});

export const notUsedLines = (
  rows: readonly ProjectLine[],
): readonly string[] =>
  rows.length === 0
    ? []
    : [
        `Tend does not use all this project brings for its agents: ${rows
          .map(({ says, code }) => (code === null ? says : `${says}: ${code}`))
          .join("; ")}.`,
      ];

const RENAMED_SHOWN = 5;

export const renamedLines = (all: readonly Renamed[]): readonly string[] => {
  const more = all.length - RENAMED_SHOWN;
  return all.length === 0
    ? []
    : [
        `Commands in a folder have a dash in their name here: ${all
          .slice(0, RENAMED_SHOWN)
          .map(({ from, to }) => unseenEscaped(`${to} for ${from}`))
          .join(", ")}${more > 0 ? `, and ${more} more` : ""}.`,
      ];
};

export const unreadLine = (why: string): string =>
  `Tend could not read this project's settings, so what the project wants denied or asked may be missing here: ${unseenEscaped(why)}. Tend looks again at the next start.`;

export const answerNeeded = (called: string): string =>
  `an answer about ${called}'s own settings`;

export const cardOf = (asked: Asked, now: number): Stated => {
  const { folder, called, shown, notUsed } = asked;
  const leave = {
    label: LEAVE,
    consequence:
      shown.kind === "unread"
        ? "Agents that wait now start without them. What the project wants denied or asked may be missing too. Tend looks again at the next start."
        : "Agents start without what this card shows. They keep the project's instructions, its rules on what is denied or asked, and every skill that runs nothing.",
    lean: false,
    whole: null,
  };
  const use = {
    label: USE,
    consequence:
      "Agents here start with what this card shows. Tend asks again when that changes, and usually when a script does that a command here names by its path, such as ./tools/check.sh. Other files, installed packages and what a script calls can change unnoticed.",
    lean: false,
    whole: null,
  };
  return reminderStated(
    keyOf(asked),
    shown.kind === "rows"
      ? projectCard({
          lines: [
            ...shown.rows,
            // Any folder can claim an origin, so the card says which one this is.
            { says: "The folder is", code: unseenEscaped(folder) },
          ],
          folds: [
            ...(shown.folded === null
              ? []
              : [{ says: shown.folded.says, lines: shown.folded.rows }]),
            ...(notUsed.length === 0
              ? []
              : [
                  {
                    says: `Tend does not use ${notUsed.length === 1 ? "one more thing" : `${notUsed.length} more things`} of this project, whatever you answer`,
                    lines: notUsed,
                  },
                ]),
          ],
        })
      : `Tend cannot show what they would do. ${unseenEscaped(shown.why)}.`,
    [
      {
        question:
          shown.kind === "rows"
            ? `Let agents use ${called}'s own settings?`
            : `Start agents in ${called} without its own settings?`,
        options: shown.kind === "rows" ? [use, leave] : [leave],
        several: false,
        settings: null,
      },
    ],
    now,
  );
};
