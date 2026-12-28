import { createHash } from "node:crypto";

import {
  declaredIn,
  decodeWith,
  dict,
  list,
  struct,
  text,
  type Decoder,
  type ProgramTools,
  type RoleId,
  type Skill,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import {
  toolsHeld,
  type Described,
  type Held,
} from "../../../../packages/tend/src/holding";
import type { Files } from "../../../../packages/world/src/index";
import { launchGuidance } from "../runs/index";
import { serially } from "../scope/serial";
import { unknownCallWords } from "../settings/old-calls";

export type Word = { readonly word: string; readonly says: string };

export type Guidance = {
  readonly tools: readonly {
    readonly call: string;
    readonly tool: Pick<Described, "says">;
  }[];
  readonly words: readonly Word[];
  readonly skills: readonly Skill[];
  readonly launch: readonly string[];
};

export type Reading = {
  readonly held: Guidance;
  readonly shipped: () => Guidance | null;
};

export const guidanceHeld = (
  held: Held,
  programTools: ProgramTools,
  words: readonly Word[],
): Guidance => ({
  tools: toolsHeld(held),
  words,
  skills: programTools === "none" ? [] : held.skills,
  launch: launchGuidance({ skills: held.skills, brief: "" }, programTools)
    .items,
});

export type Fingerprint = { readonly [piece: string]: string };

export type ReleasedRole = {
  readonly holds: readonly string[];
  readonly own: Fingerprint;
};

export type Released = {
  readonly release: string;
  readonly pieces: Fingerprint;
  readonly roles: { readonly [role: string]: ReleasedRole };
};

const releasedCodec: Decoder<Released> = struct<Released>({
  release: text,
  pieces: dict(text, text),
  roles: dict(
    text,
    struct<ReleasedRole>({ holds: list(text), own: dict(text, text) }),
  ),
});

export const releasedRead = (json: unknown): Released => {
  const read = decodeWith(releasedCodec, json);
  if (read.kind === "refused")
    throw new Error(
      `the guidance of the last release does not read: ${read.why}`,
    );
  return read.value;
};

const digest = (said: string): string =>
  createHash("sha256").update(said).digest("hex").slice(0, 16);

const LAUNCH = "launch";

const toolKey = (call: string): string => `tool ${call}`;
const wordKey = (word: string): string => `word ${word}`;
const skillKey = (name: string): string => `skill ${name}`;

export const fingerprintOf = (guidance: Guidance): Fingerprint =>
  Object.fromEntries([
    ...guidance.tools.map(({ call, tool }) => [
      toolKey(call),
      digest(tool.says),
    ]),
    ...guidance.words.map(({ word, says }) => [wordKey(word), digest(says)]),
    ...guidance.skills.map(({ name, body }) => [skillKey(name), digest(body)]),
    ...(guidance.launch.length === 0
      ? []
      : [[LAUNCH, digest(guidance.launch.join("\n\n"))]]),
  ]);

const shared = (piece: string): boolean =>
  piece.startsWith("tool ") || piece.startsWith("word ");

const picked = (
  print: Fingerprint,
  keep: (piece: string) => boolean,
): Fingerprint =>
  Object.fromEntries(Object.entries(print).filter(([piece]) => keep(piece)));

const sorted = (print: Fingerprint): Fingerprint =>
  Object.fromEntries(
    Object.entries(print).sort(([one], [other]) => one.localeCompare(other)),
  );

export const releasedOf = (
  release: string,
  roles: readonly { readonly role: RoleId; readonly guidance: Guidance }[],
): Released => {
  const prints = roles.map(({ role, guidance }) => ({
    role,
    print: fingerprintOf(guidance),
  }));
  return {
    release,
    pieces: sorted(
      Object.fromEntries(
        prints.flatMap(({ print }) => Object.entries(picked(print, shared))),
      ),
    ),
    roles: Object.fromEntries(
      prints.map(({ role, print }) => [
        role,
        {
          holds: Object.keys(picked(print, shared)).sort(),
          own: sorted(picked(print, (piece) => !shared(piece))),
        },
      ]),
    ),
  };
};

export const releasedFor = (
  released: Released,
  role: RoleId,
): Fingerprint | null => {
  const kept = declaredIn(released.roles, role);
  if (kept === null) return null;
  const held = kept.holds.flatMap((piece) => {
    const hash = declaredIn(released.pieces, piece);
    return hash === null ? [] : [[piece, hash] as const];
  });
  return { ...Object.fromEntries(held), ...kept.own };
};

export type Change = {
  readonly piece: string;
  readonly kind: "changed" | "added" | "removed";
};

export const changesBetween = (
  was: Fingerprint,
  now: Fingerprint,
): readonly Change[] => [
  ...Object.keys(now).flatMap((piece): Change[] => {
    if (!Object.hasOwn(was, piece)) return [{ piece, kind: "added" }];
    return was[piece] === now[piece] ? [] : [{ piece, kind: "changed" }];
  }),
  ...Object.keys(was)
    .filter((piece) => !Object.hasOwn(now, piece))
    .map((piece): Change => ({ piece, kind: "removed" })),
];

// The release record has no personal toolkits, garden additions or local MCP
// replacements. Compare shipped versions first, then check what is held here.
const sinceRelease = (
  was: Fingerprint | null,
  reading: Reading,
  now: Fingerprint,
): readonly Change[] => {
  if (was === null) return [];
  const shipped = reading.shipped();
  if (shipped === null) return [];
  return changesBetween(was, fingerprintOf(shipped)).filter(
    ({ piece, kind }) =>
      kind === "removed"
        ? !Object.hasOwn(now, piece)
        : Object.hasOwn(now, piece) && now[piece] !== was[piece],
  );
};

export const QUOTED_CHARS = 4_000;

export type Heard =
  | { readonly kind: "launched" }
  | { readonly kind: "reloaded" }
  | { readonly kind: "fresh" };

const quoted = (said: string): string =>
  said
    .split("\n")
    .map((line) => `> ${line}`)
    .join("\n");

type Line = { readonly short: string; readonly quote: string | null };

const lineOf = (change: Change, guidance: Guidance, how: Heard): Line => {
  const [kind, ...rest] = change.piece.split(" ");
  const name = rest.join(" ");
  const relaunched = how.kind === "launched";
  if (change.piece === LAUNCH)
    return {
      short:
        "Your launch words changed: they are given to you again when you next start.",
      quote: `Your launch words now read:\n${quoted(guidance.launch.join("\n\n"))}`,
    };
  if (kind === "word")
    return {
      short:
        change.kind === "removed"
          ? `\`garden.about\` no longer has the word ${name}.`
          : `The word ${name} says something new: read it with \`garden.about\` and the word \`${name}\`.`,
      quote: null,
    };
  if (kind === "tool") {
    if (change.kind === "removed")
      return {
        short: `${unknownCallWords(name, `You no longer hold \`${name}\``)}.`,
        quote: null,
      };
    const named =
      change.kind === "added"
        ? `You now hold \`${name}\``
        : `\`${name}\` says something new`;
    if (relaunched)
      return {
        short: `${named}: read its description in your tool list.`,
        quote: null,
      };
    const says =
      guidance.tools.find((one) => one.call === name)?.tool.says ?? "";
    return {
      short: `${named}: your tool list shows its new description when you next start.`,
      quote: `${named}. Its description now reads:\n${quoted(says)}`,
    };
  }
  if (change.kind === "removed")
    return { short: `You no longer have the skill \`${name}\`.`, quote: null };
  const named =
    change.kind === "added"
      ? `You now have the skill \`${name}\``
      : `Your skill \`${name}\` changed`;
  if (relaunched) return { short: `${named}: open it.`, quote: null };
  const body = guidance.skills.find((one) => one.name === name)?.body ?? "";
  return {
    short: `${named}: open it when you next start.`,
    quote: `${named}. It now reads:\n${quoted(body)}`,
  };
};

export const noticeWords = (
  changes: readonly Change[],
  guidance: Guidance,
  how: Heard,
): string => {
  let room = QUOTED_CHARS;
  const lines = changes.map((change) => {
    const line = lineOf(change, guidance, how);
    if (line.quote === null || line.quote.length > room) return line.short;
    room -= line.quote.length;
    return line.quote;
  });
  return [
    "Tend changed some of what you read when you started. Behave by what follows from now on; everything not named here is as you read it.",
    ...lines,
  ].join("\n\n");
};

export type LaunchedWithOptions = {
  readonly files: Pick<Files, "kind" | "read" | "writeAtomic" | "remove">;
  readonly under: string;
  readonly released: Released;
  readonly tell: (tendy: TendyId, words: string) => Promise<void>;
};

export type LaunchedWith = {
  heard(
    tendy: TendyId,
    role: RoleId,
    reading: Reading,
    how: Heard,
  ): Promise<void>;
};

type Record = { readonly role: string; readonly read: Fingerprint };

const recordCodec = struct<Record>({ role: text, read: dict(text, text) });

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const parsed = (bytes: Uint8Array): unknown => {
  try {
    return JSON.parse(decoder.decode(bytes));
  } catch {
    return null;
  }
};

export const launchedWith = ({
  files,
  under,
  released,
  tell,
}: LaunchedWithOptions): LaunchedWith => {
  const inTurn = serially<TendyId>().on;
  const pathOf = (tendy: TendyId): string => `${under}/${tendy}.json`;

  const kept = async (tendy: TendyId): Promise<Record | null> => {
    const path = pathOf(tendy);
    if ((await files.kind(path)).kind === "missing") return null;
    const read = decodeWith(recordCodec, parsed(await files.read(path)));
    return read.kind === "decoded" ? read.value : null;
  };

  const keep = (tendy: TendyId, record: Record | null): Promise<void> =>
    record === null
      ? files.remove(pathOf(tendy))
      : files.writeAtomic(
          pathOf(tendy),
          encoder.encode(JSON.stringify(record)),
        );

  const heard = (
    tendy: TendyId,
    role: RoleId,
    reading: Reading,
    how: Heard,
  ): Promise<void> =>
    inTurn(tendy, async () => {
      const now = fingerprintOf(reading.held);
      const record = await kept(tendy);
      const before = record?.role === role ? record.read : null;
      const changes =
        before !== null
          ? changesBetween(before, now)
          : record === null && how.kind !== "fresh"
            ? sinceRelease(releasedFor(released, role), reading, now)
            : [];
      if (before !== null && changes.length === 0) return;
      await keep(tendy, { role, read: now });
      if (how.kind === "fresh" || changes.length === 0) return;
      try {
        await tell(tendy, noticeWords(changes, reading.held, how));
      } catch (error) {
        await keep(tendy, record);
        throw error;
      }
    });

  return { heard };
};
