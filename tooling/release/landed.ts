import { $, needed, Refused, runCheck } from "./gate";

/** What landed between two commits, as lines a release page can show. */

const MOST = 200;

const shownAsWritten = (title: string): string =>
  title.replace(/[\\[\]!<`]/g, "\\$&").replaceAll("@", "@\u200b");

export const landedLines = (titles: readonly string[]): readonly string[] =>
  titles.length === 0
    ? ["Nothing."]
    : [
        ...titles.slice(0, MOST).map((title) => `- ${shownAsWritten(title)}`),
        ...(titles.length > MOST ? [`- and ${titles.length - MOST} more`] : []),
      ];

export const landedBetween = async (
  from: string,
  to: string,
): Promise<readonly string[]> => {
  const log =
    await $`git log --no-merges --format=%s ${`${from}..${to}`}`.text();
  return log.split("\n").filter((line) => line !== "");
};

if (import.meta.main)
  await runCheck("landed", async () => {
    const from = needed("BASELINE");
    const to = needed("SOURCE");
    if (![from, to].every((one) => /^[a-f0-9]{40}$/.test(one)))
      throw new Refused("BASELINE and SOURCE must be commits");
    console.log(landedLines(await landedBetween(from, to)).join("\n"));
  });
