import type { Call } from "../runner/trace";

const CHANGED = "What changed in the window's rows";

const rowsShown = ({ reply }: Call): string => {
  const said =
    reply?.outcome.kind === "done" ? reply.outcome.done.said : undefined;
  const from = typeof said === "string" ? said.indexOf(CHANGED) : -1;
  return from === -1 ? "" : String(said).slice(from);
};

export const isShown = (
  shows: readonly string[] | undefined,
  calls: readonly Call[],
): boolean =>
  shows !== undefined &&
  shows.every((row) =>
    calls.some((one) => new RegExp(row, "m").test(rowsShown(one))),
  );

export const reads = (words: string): string =>
  `^[+~] AXStaticText = "[^"]*${words}`;
