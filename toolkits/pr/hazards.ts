import {
  decodeWith,
  flag,
  list,
  struct,
  text,
  type Json,
  type Tend,
} from "tend";

import { client } from "../github/client";
import type { PrFacts } from "../github/facts";
import { agreementKey, type Asking, type Change, type Safe } from "./agreement";
import { faultRefusal, listFiles, type PrRef } from "./reads";
import type { Rulings } from "./rulings";

/** The files of a change that may be a deploy hazard, by the id of their content, as GitHub listed them at one head. */
export type Spotted = {
  readonly head: string;
  readonly paths: string;
  readonly files: readonly { readonly path: string; readonly id: string }[];
  readonly whole: boolean;
};

const spottedCodec = struct<Spotted>({
  head: text,
  paths: text,
  files: list(struct<Spotted["files"][number]>({ path: text, id: text })),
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

const isHazard = (rulings: Rulings, path: string): boolean =>
  rulings.hazardPaths.some((glob) => matches(glob, path));

const pathsOf = (rulings: Rulings): string => rulings.hazardPaths.join(", ");

export type Hazards =
  | { readonly kind: "asks"; readonly asks: readonly Asking[] }
  | { readonly kind: "unread"; readonly why: string };

const NONE: Hazards = { kind: "asks", asks: [] };

const UNREAD: Hazards = {
  kind: "unread",
  why: "its changed files are read at the next look",
};

const PAST_THE_LIST: Asking = {
  covers: "files-past-the-list",
  what: "it changes more files than GitHub lists, so Tend cannot rule out a migration or infrastructure",
  look: "the files it changes",
};

const askOf = ({ path, id }: Spotted["files"][number]): Asking => ({
  covers: `file:${id}`,
  what: `it changes ${path}`,
  look: `what ${path} does when it is deployed`,
});

const mayHold = (facts: PrFacts, rulings: Rulings): boolean =>
  facts.changed === null ||
  !facts.changed.whole ||
  facts.changed.paths.some((path) => isHazard(rulings, path));

export const hazardsOf = (
  kept: Json | null,
  facts: PrFacts,
  rulings: Rulings,
  safe: readonly Safe[],
): Hazards => {
  if (facts.changed !== null && !mayHold(facts, rulings)) return NONE;
  const read = decodeWith(spottedCodec, kept);
  if (
    read.kind === "refused" ||
    read.value.head !== facts.head ||
    read.value.paths !== pathsOf(rulings)
  )
    return UNREAD;
  const cleared = rulings.reviewerClearsHazards
    ? safe.map((one) => one.path)
    : [];
  return {
    kind: "asks",
    asks: [
      ...read.value.files
        .filter((one) => !cleared.includes(one.path))
        .map(askOf),
      ...(read.value.whole ? [] : [PAST_THE_LIST]),
    ],
  };
};

/** Reads the content ids of a change's hazards once for each head, only where one of its paths may be one. */
export const spot = async (
  tend: Tend,
  ref: PrRef,
  change: Change,
  facts: PrFacts,
  rulings: Rulings,
): Promise<string | null> => {
  if (facts.state !== "open" || !mayHold(facts, rulings)) return null;
  const key = spottedKey(change);
  const had = decodeWith(spottedCodec, await tend.store.get(key));
  if (
    had.kind === "decoded" &&
    had.value.head === facts.head &&
    had.value.paths === pathsOf(rulings)
  )
    return null;
  const listed = facts.changed?.whole
    ? new Set(facts.changed.paths.filter((path) => isHazard(rulings, path)))
    : "all";
  const read = await listFiles(client(tend), ref, listed);
  if (read.kind === "fault") return faultRefusal(read.fault).why;
  await tend.store.put(key, {
    head: facts.head,
    paths: pathsOf(rulings),
    files: read.value.files
      .filter((one) => isHazard(rulings, one.path))
      .map((one) => ({ path: one.path, id: one.id })),
    whole: !read.value.cut,
  });
  return null;
};
