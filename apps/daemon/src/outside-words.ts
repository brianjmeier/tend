const SAID_AT_MOST = 1000;

const TERMINAL_CONTROL =
  /\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b\[[0-?]*[ -/]*[@-~]/g;
const SPACES = /[\t\v\f\u0085\u2028\u2029]/g;
const UNSEEN = /[\p{Cc}\p{Cf}]/gu;

/** A line as a terminal leaves it: what a carriage return went back over is gone, and nothing unseen is left. */
export const lineOf = (raw: string): string =>
  raw
    .replace(TERMINAL_CONTROL, "")
    .replace(/\r+$/, "")
    .replace(/^.*\r/s, "")
    .replace(SPACES, " ")
    .replace(UNSEEN, "")
    .trim();

/** What somebody outside Tend said, as one line of code in a sentence of Tend's: no link, markup or line of its own, wherever the sentence is read. */
export const saidOutside = (words: string): string => {
  const line = words
    .split("\n")
    .map(lineOf)
    .filter((one) => one !== "")
    .join(" ")
    .replaceAll("`", "'");
  if (line === "") return "nothing";
  return line.length <= SAID_AT_MOST
    ? `\`${line}\``
    : `\`${line.slice(0, SAID_AT_MOST)}…\``;
};
