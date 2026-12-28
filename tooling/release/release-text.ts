import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

/** The text of a release's page, written and read here alone. The App Store job installs no package, so this imports none. */

const SOURCE = /^Source commit ([a-f0-9]{40})[ \t]*$/gm;
const NOT_NOTARIZED = "Mac build is ad hoc and not notarized by Apple.";
const UNSIGNED_CANDIDATE = `${NOT_NOTARIZED} No TestFlight build in this candidate.`;
const UNSIGNED_RELEASE = `${NOT_NOTARIZED} No TestFlight build in this release.`;

/** Every commit the text names on a line of its own. */
export const sourceCommits = (text: string): readonly string[] => [
  ...new Set([...text.matchAll(SOURCE)].map((found) => found[1]!)),
];

export const isUnsigned = (candidate: string): boolean =>
  candidate.split(/\r?\n/).includes(UNSIGNED_CANDIDATE);

export const notesOf = (
  commit: string,
  candidate: string,
  words: string | null,
): string => {
  const source = `Source commit ${commit}${isUnsigned(candidate) ? `. ${UNSIGNED_RELEASE}` : ""}`;
  return words === null ? source : `${words}\n\n${source}`;
};

/** The commit a release's iPhone build came from, or why the App Store cannot take it. */
export const deliveredFrom = (
  text: string,
): { readonly commit: string } | { readonly why: string } => {
  if (text.includes(UNSIGNED_RELEASE))
    return { why: "it is unsigned, so it has no TestFlight build" };
  const [commit, other] = sourceCommits(text);
  if (commit === undefined)
    return { why: "its page has no whole “Source commit” line" };
  if (other !== undefined)
    return { why: "its page names more than one source commit" };
  return { commit };
};

const WORDS = resolve(import.meta.dir, "release-words.json");

export const writtenWords = (): Record<string, string> =>
  existsSync(WORDS) ? JSON.parse(readFileSync(WORDS, "utf8")) : {};

export const releaseWords = (
  version: string,
  written: Record<string, string> = writtenWords(),
): string | null => {
  const words = written[version];
  if (words === undefined) return null;
  if (
    !words.trim() ||
    sourceCommits(words).length > 0 ||
    words.includes(UNSIGNED_RELEASE)
  )
    throw new Error(
      `The words for ${version} are blank or hold a line Tend writes itself`,
    );
  return words;
};
