/** How often pr looks at what a pull request waits for, and lifts what has ended. */
export const AFTERS_LOOK_MS = 5 * 60_000;

const UNTIL = /^until (\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?Z)$/;

/** The time in `until <time in UTC>`, or null where the words say none. */
export const untilOf = (said: string): number | null => {
  const at = Date.parse(UNTIL.exec(said.trim())?.[1] ?? "");
  return Number.isNaN(at) ? null : at;
};

export const untilWords = (at: number): string =>
  `until ${new Date(at).toISOString().slice(0, 19)}Z`;

/** A time as a person reads it on a line. */
export const clockWords = (at: number): string =>
  `${new Date(at).toISOString().slice(0, 16).replace("T", " ")} UTC`;
