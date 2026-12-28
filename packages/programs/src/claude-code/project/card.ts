import type { ProjectShown } from "../../project-settings";
import type { Part } from "./part";
import type { Place } from "./place";
import { byRank, written, type Row } from "./rows";

/** Only against what a card cannot carry. */
const LETTERS_AT_MOST = 200_000;

const shownIn = (rows: readonly Row[]) =>
  [...rows].sort(byRank).map(({ says, code }) => ({ says, code }));

/** What acts by itself, and then what an agent may make use of: all of it, in full. */
export const shownOf = (parts: readonly Part[]): ProjectShown => {
  const asks = parts.filter((one) => one.kind === "asks");
  const [rows, used] = (["itself", "used"] as const).map((acts) =>
    shownIn(asks.filter((one) => one.acts === acts).flatMap((one) => one.rows)),
  ) as [ReturnType<typeof shownIn>, ReturnType<typeof shownIn>];
  const letters = [...rows, ...used].reduce(
    (all, { says, code }) => all + says.length + (code?.length ?? 0),
    0,
  );
  if (letters > LETTERS_AT_MOST)
    return { kind: "unread", why: "It brings more than a card can hold" };
  return {
    kind: "rows",
    rows,
    folded:
      used.length === 0
        ? null
        : {
            says: `${used.length} more ${used.length === 1 ? "runs" : "run"} when an agent uses a skill, a command or an agent file`,
            rows: used,
          },
  };
};

/** Its origin, with the host unless that is GitHub, or else its folder. */
export const calledOf = (home: string | null, { project }: Place): string =>
  written(
    home !== null && project.startsWith(`${home}/`)
      ? `~${project.slice(home.length)}`
      : project.replace(/^github\.com\//, ""),
  );
