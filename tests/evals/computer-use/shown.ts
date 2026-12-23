import type { Call } from "../runner/trace";

const CHANGED = "What changed in the window's rows";

/** The rows an action's own answer says are new, changed or gone, or "" when it names none. */
const rowsShown = ({ reply }: Call): string => {
  const said =
    reply?.outcome.kind === "done" ? reply.outcome.done.said : undefined;
  const from = typeof said === "string" ? said.indexOf(CHANGED) : -1;
  return from === -1 ? "" : String(said).slice(from);
};

/** Whether the answers of these calls show each change the job asked for, so that no further look is needed. */
export const isShown = (
  shows: readonly string[] | undefined,
  calls: readonly Call[],
): boolean =>
  shows !== undefined &&
  shows.every((row) =>
    calls.some((one) => new RegExp(row, "m").test(rowsShown(one))),
  );

/** A line of text that is new or has changed, by a pattern of what it reads. */
export const reads = (words: string): string =>
  `^[+~] AXStaticText = "[^"]*${words}`;
