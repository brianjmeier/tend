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
  describesNeed,
  type Agreement,
  type Asking,
  type Change,
  type Need,
  type Safe,
} from "./agreement";
import { onlyAdds } from "./only-adds";
import {
  faultRefusal,
  listFiles,
  type File,
  type PrRef,
  type Refused,
} from "./reads";
import type { Rulings } from "./rulings";
import { clipped } from "./send";
import { statementsIn } from "./statements";

export type Spotted = {
  readonly head: string;
  readonly globs: readonly string[];
  readonly files: readonly SpottedFile[];
  readonly whole: boolean;
};

export type SpottedFile = {
  readonly path: string;
  readonly was: string | null;
  readonly id: string;
  readonly beyond: string | null;
  readonly statements: readonly string[] | null;
};

const spottedCodec = struct<Spotted>({
  head: text,
  globs: list(text),
  files: list(
    struct<SpottedFile>({
      path: text,
      was: nullable(text),
      id: text,
      beyond: nullable(text),
      statements: nullable(list(text)),
    }),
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
  new RegExp(`^${(glob.match(PIECE) ?? []).map(pieceOf).join("")}$`, "i").test(
    path,
  );

const isIn = (globs: readonly string[], path: string): boolean =>
  globs.some((glob) => matches(glob, path));

const touches = (
  globs: readonly string[],
  { path, was }: Pick<SpottedFile, "path" | "was">,
): boolean => isIn(globs, path) || (was !== null && isIn(globs, was));

const seenAs = ({ path, was, id }: SpottedFile): string =>
  `${was === null ? path : `${was} > ${path}`} ${id}`;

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

export const isSql = (path: string): boolean =>
  path.toLowerCase().endsWith(".sql");

const STATEMENTS_AT_MOST = 200_000;

const drawable = (sql: string | null): readonly string[] | null => {
  const statements = sql === null ? null : statementsIn(sql);
  return statements !== null && statements.join("").length <= STATEMENTS_AT_MOST
    ? statements
    : null;
};

const beyondOf = (sql: string | null): string | null => {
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

export const PAST_THE_LIST =
  "it changes more files than GitHub lists, so Tend cannot rule out a migration or infrastructure";

const pastTheList = (head: string): Asking => ({
  detail: { kind: "unlisted" },
  covers: `files-past-the-list:${head}`,
  what: PAST_THE_LIST,
  look: "the files it changes",
});

const lookAt = ({ path, beyond }: SpottedFile): string => {
  if (beyond === null)
    return `${path}, which only adds, though the change does not say why it is safe`;
  return beyond === NOT_NEW
    ? `what ${path} does when it is deployed`
    : `what ${path} does when it is deployed, first of all: ${beyond}`;
};

const hazardAsk = (one: SpottedFile): Asking => ({
  detail: isSql(one.path)
    ? {
        kind: "schema",
        path: one.path,
        statements: one.statements,
        onlyAdds: one.beyond === null,
      }
    : { kind: "file", path: one.path },
  covers: `file:${seenAs(one)}`,
  what:
    one.was === null
      ? `it changes ${one.path}`
      : `it moves ${one.was} to ${one.path}`,
  look: lookAt(one),
});

const needAsk = (
  need: Need,
  seen: Pick<Spotted, "head" | "files" | "whole">,
): Asking => {
  const { why, look, files } = need;
  const what = describesNeed(need);
  const ids = seen.files
    .filter((one) => touches(files, one))
    .map(seenAs)
    .sort();
  const of =
    ids.length === 0 || !seen.whole ? `at ${seen.head}` : ids.join(" ");
  return {
    covers: `${why}:${what}:${of}`,
    what,
    look,
    detail: { kind: "need", need },
  };
};

const mayHold = (facts: PrFacts, globs: readonly string[]): boolean =>
  facts.changed === null ||
  !facts.changed.whole ||
  facts.changed.moved ||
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

export const asksOf = (
  kept: Json | null,
  facts: PrFacts,
  rulings: Rulings,
  agreement: Agreement,
): Asks => {
  const { terms, review } = agreement;
  const seen = seenAt(kept, facts, globsOf(rulings, terms));
  if (seen === null) return UNREAD;
  const hazards = seen.files.filter((one) => touches(rulings.hazardPaths, one));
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
      ...(seen.whole ? [] : [pastTheList(seen.head)]),
    ],
    cleared,
  };
};

const spottedIn = (
  files: readonly File[],
  globs: readonly string[],
): readonly SpottedFile[] =>
  files
    .filter((one) => touches(globs, one))
    .map((one) => {
      const sql = isSql(one.path) ? wholeOf(one) : null;
      return {
        path: one.path,
        was: one.was,
        id: one.id,
        beyond: beyondOf(sql),
        statements: drawable(sql),
      };
    });

export type Hazard = {
  readonly path: string;
  readonly statements: readonly string[] | null;
  readonly onlyAdds: boolean;
  readonly needsYes: boolean;
};

export type Hazards = {
  readonly whole: boolean;
  readonly files: readonly Hazard[];
};

export const hazardsCodec = struct<Hazards>({
  whole: flag,
  files: list(
    struct<Hazard>({
      path: text,
      statements: nullable(list(text)),
      onlyAdds: flag,
      needsYes: flag,
    }),
  ),
});

export type HazardsRead = {
  readonly paths: readonly string[];
  readonly hazards: Hazards;
};

export const hazardsRead = struct<HazardsRead>({
  paths: list(text),
  hazards: hazardsCodec,
});

export const hazardsOf = async (
  tend: Tend,
  ref: PrRef,
  { hazardPaths, reviewerClearsAddOnly }: Rulings,
): Promise<HazardsRead | Refused> => {
  const files = await listFiles(client(tend), ref, "all");
  if (files.kind === "fault") return faultRefusal(files.fault);
  return {
    paths: files.value.files.map((one) => one.path),
    hazards: {
      whole: !files.value.cut,
      files: spottedIn(files.value.files, hazardPaths).map((one) => ({
        path: one.path,
        statements: one.statements,
        onlyAdds: one.beyond === null,
        needsYes: one.beyond !== null || !reviewerClearsAddOnly,
      })),
    },
  };
};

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
  const named = facts.changed?.whole === true ? facts.changed : null;
  const wanted =
    named === null
      ? []
      : named.paths.filter((path) => named.moved || isIn(globs, path));
  const files = await listFiles(
    client(tend),
    ref,
    named === null || named.moved ? "all" : new Set(wanted),
  );
  if (files.kind === "fault") return faultRefusal(files.fault).why;
  const found = new Set(files.value.files.map((one) => one.path));
  if (wanted.some((path) => !found.has(path))) return LISTED_SHORT;
  await tend.store.put(key, {
    head: facts.head,
    globs,
    files: spottedIn(files.value.files, globs),
    whole: !files.value.cut,
  });
  return null;
};
