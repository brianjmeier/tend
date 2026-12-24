import {
  decodeWith,
  flag,
  list,
  nullable,
  struct,
  text,
  type Json,
  type Tend,
} from "tend";

import { client } from "../github/client";
import type { PrFacts } from "../github/facts";
import {
  agreementKey,
  decodeAgreement,
  type Agreement,
  type Asking,
  type Change,
  type Need,
  type Safe,
} from "./agreement";
import { onlyAdds } from "./only-adds";
import { faultRefusal, listFiles, type File, type PrRef } from "./reads";
import type { Rulings } from "./rulings";
import { clipped } from "./send";

/** The files of a change a yes may be about, by the id of their content, as GitHub listed them at one head. */
export type Spotted = {
  readonly head: string;
  readonly globs: readonly string[];
  readonly files: readonly SpottedFile[];
  readonly whole: boolean;
};

export type SpottedFile = {
  readonly path: string;
  readonly id: string;
  /** What it does past adding, or null for a migration that only adds. */
  readonly beyond: string | null;
};

const spottedCodec = struct<Spotted>({
  head: text,
  globs: list(text),
  files: list(
    struct<SpottedFile>({ path: text, id: text, beyond: nullable(text) }),
  ),
  whole: flag,
});

export const spottedKey = (change: Change): string =>
  `spotted:${agreementKey(change)}`;

const PIECE = /\*\*\/|\*\*|\*|[^*]+/g;

const pieceOf = (piece: string): string => {
  if (piece === "**/") return "(?:.*/)?";
  if (piece === "**") return ".*";
  return piece === "*" ? "[^/]*" : piece.replace(/[.+?^${}()|[\]\\]/g, "\\$&");
};

export const matches = (glob: string, path: string): boolean =>
  new RegExp(`^${(glob.match(PIECE) ?? []).map(pieceOf).join("")}$`).test(path);

const isIn = (globs: readonly string[], path: string): boolean =>
  globs.some((glob) => matches(glob, path));

const globsOf = (
  rulings: Rulings,
  terms: Agreement["terms"],
): readonly string[] => [
  ...new Set([
    ...rulings.hazardPaths,
    ...(terms?.needsYou ?? []).flatMap((one) => one.files),
  ]),
];

const BEYOND_AT_MOST = 80;

export const NOT_NEW = "it is not a new SQL file Tend can read whole";

const NEW_FILE = /^@@ -0,0 \+1(?:,\d+)? @@.*$/;

// GitHub sends a new file's patch as one hunk of added lines; anything short of all of them is not the whole file.
const wholeOf = (one: File): string | null => {
  if (one.status !== "added" || one.patch === null || one.deletions !== 0)
    return null;
  const [opening, ...lines] = one.patch.split("\n");
  const kept = lines.filter((line) => !line.startsWith("\\ "));
  return NEW_FILE.test(opening ?? "") &&
    kept.length === one.additions &&
    kept.every((line) => line.startsWith("+"))
    ? kept.map((line) => line.slice(1)).join("\n")
    : null;
};

const beyondOf = (one: File): string | null => {
  const sql = one.path.toLowerCase().endsWith(".sql") ? wholeOf(one) : null;
  if (sql === null) return NOT_NEW;
  const read = onlyAdds(sql);
  return read.kind === "adds" ? null : clipped(read.statement, BEYOND_AT_MOST);
};

export type Asks =
  | {
      readonly kind: "asks";
      readonly asks: readonly Asking[];
      readonly cleared: readonly Safe[];
    }
  | { readonly kind: "unread"; readonly why: string };

const UNREAD: Asks = {
  kind: "unread",
  why: "its changed files are read at the next look",
};

export const LISTED_SHORT =
  "GitHub did not list every file it says the change has";

const PAST_THE_LIST: Asking = {
  covers: "files-past-the-list",
  what: "it changes more files than GitHub lists, so Tend cannot rule out a migration or infrastructure",
  look: "the files it changes",
};

const lookAt = ({ path, beyond }: SpottedFile): string => {
  if (beyond === null)
    return `${path}, which only adds, though the change does not say why it is safe`;
  return beyond === NOT_NEW
    ? `what ${path} does when it is deployed`
    : `what ${path} does when it is deployed, first of all: ${beyond}`;
};

const hazardAsk = (one: SpottedFile): Asking => ({
  covers: `file:${one.id}`,
  what: `it changes ${one.path}`,
  look: lookAt(one),
});

// A yes to a choice is to the files the choice is in as they were seen. Where none of those is in the change, or not all are listed, it is to that head alone.
const needAsk = (
  { why, what, look, files }: Need,
  seen: Pick<Spotted, "head" | "files" | "whole">,
): Asking => {
  const ids = seen.files
    .filter((one) => isIn(files, one.path))
    .map((one) => one.id)
    .sort();
  const of =
    ids.length === 0 || !seen.whole ? `at ${seen.head}` : ids.join(" ");
  return { covers: `${why}:${what}:${of}`, what, look };
};

const mayHold = (facts: PrFacts, globs: readonly string[]): boolean =>
  facts.changed === null ||
  !facts.changed.whole ||
  facts.changed.paths.some((path) => isIn(globs, path));

const seenAt = (
  kept: Json | null,
  facts: PrFacts,
  globs: readonly string[],
): Pick<Spotted, "head" | "files" | "whole"> | null => {
  if (!mayHold(facts, globs))
    return { head: facts.head, files: [], whole: true };
  const read = decodeWith(spottedCodec, kept);
  return read.kind === "decoded" &&
    read.value.head === facts.head &&
    JSON.stringify(read.value.globs) === JSON.stringify(globs)
    ? read.value
    : null;
};

/** What a change asks the person because of its files: what its terms name, and each hazard our Reviewer may not clear. */
export const asksOf = (
  kept: Json | null,
  facts: PrFacts,
  rulings: Rulings,
  agreement: Agreement,
): Asks => {
  const { terms, review } = agreement;
  const seen = seenAt(kept, facts, globsOf(rulings, terms));
  if (seen === null) return UNREAD;
  const hazards = seen.files.filter((one) =>
    isIn(rulings.hazardPaths, one.path),
  );
  // With no Reviewer of ours on the change, nobody has judged the reason.
  const cleared =
    rulings.reviewerClearsAddOnly && review !== null
      ? (terms?.safe ?? []).filter((one) =>
          hazards.some(
            (file) => file.path === one.path && file.beyond === null,
          ),
        )
      : [];
  return {
    kind: "asks",
    asks: [
      ...(terms?.needsYou ?? []).map((one) => needAsk(one, seen)),
      ...hazards
        .filter((file) => !cleared.some((one) => one.path === file.path))
        .map(hazardAsk),
      ...(seen.whole ? [] : [PAST_THE_LIST]),
    ],
    cleared,
  };
};

/** Reads the content of the files a yes may be about once for each head, only where one of its paths may be one. */
export const spot = async (
  tend: Tend,
  ref: PrRef,
  change: Change,
  facts: PrFacts,
  rulings: Rulings,
): Promise<string | null> => {
  const agreed = agreementKey(change);
  const read = decodeAgreement(agreed, await tend.store.get(agreed));
  if (read.kind === "refused") return read.why;
  const globs = globsOf(rulings, read.agreement.terms);
  if (facts.state !== "open" || !mayHold(facts, globs)) return null;
  const key = spottedKey(change);
  if (seenAt(await tend.store.get(key), facts, globs) !== null) return null;
  const listed = facts.changed?.whole
    ? new Set(facts.changed.paths.filter((path) => isIn(globs, path)))
    : "all";
  const files = await listFiles(client(tend), ref, listed);
  if (files.kind === "fault") return faultRefusal(files.fault).why;
  const found = new Set(files.value.files.map((one) => one.path));
  if (listed !== "all" && [...listed].some((path) => !found.has(path)))
    return LISTED_SHORT;
  await tend.store.put(key, {
    head: facts.head,
    globs,
    files: files.value.files
      .filter((one) => isIn(globs, one.path))
      .map((one) => ({ path: one.path, id: one.id, beyond: beyondOf(one) })),
    whole: !files.value.cut,
  });
  return null;
};
