import {
  at as atCodec,
  decodedOr,
  struct,
  TendyId as TendyIdCodec,
  whole,
  type At,
  type RoleId,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import { partKey } from "../runtime/stores";
import {
  directKeysUnderIfIndexed,
  type Doc,
  type PartKey,
} from "../state/index";

type Fork = { readonly of: TendyId };

const forkCodec = struct<Fork>({ of: TendyIdCodec });

const FORKED_PREFIX = "forked/";
const forkKeys = new Map<TendyId, PartKey>();

export const forkKey = (tendy: TendyId): PartKey => {
  let key = forkKeys.get(tendy);
  if (key === undefined) {
    key = partKey(["forked", tendy]);
    if (forkKeys.size > 4096) forkKeys.clear();
    forkKeys.set(tendy, key);
  }
  return key;
};

export const forkIn = (doc: Doc, tendy: TendyId): TendyId | null => {
  const existing = directKeysUnderIfIndexed(doc, FORKED_PREFIX);
  if (existing !== null && existing.length === 0) return null;
  const part = doc.part(forkKey(tendy));
  if (part === null) return null;
  const fork = decodedOr(forkCodec, part, null);
  return fork === null ? null : fork.of;
};

export type ForkedFrom = {
  readonly of: TendyId;
  readonly before: number;
  readonly at: At;
};

const forkedFromCodec = struct<ForkedFrom>({
  of: TendyIdCodec,
  before: whole,
  at: atCodec,
});

export const forkedFromKey = (tendy: TendyId): PartKey =>
  partKey(["forkedFrom", tendy]);

export const forkedFromIn = (doc: Doc, tendy: TendyId): ForkedFrom | null =>
  decodedOr(forkedFromCodec, doc.part(forkedFromKey(tendy)), null);

export const unreadableWords = (starter: string, fork: string): string =>
  `${starter}'s conversation could not be read, so what ${fork} was forked from is not shown.`;

export const deletedWords = (fork: string): string =>
  `The Tendy ${fork} was forked from was deleted, so its conversation is gone.`;

export type Becoming = {
  readonly name: string;
  readonly role: RoleId;
  readonly opens: boolean;
  readonly folder: string;
  readonly starter: string;
  readonly brief: string;
};

export const openAgainWords = (role: RoleId): string =>
  `Open your skill \`role\` again: it is now the ${role}'s.`;

const openAgain = (to: Becoming): string =>
  to.opens ? ` ${openAgainWords(to.role)}` : "";

export const forkedWords = (to: Becoming): string =>
  `You are ${to.name} now, wearing the role ${to.role}, and you work in ${to.folder}. Everything above this message was ${to.starter}'s conversation: ${to.starter} started you as a fork of itself and goes on with its own work, so what was asked of ${to.starter} there is not yours to do.${openAgain(to)} Your brief: ${to.brief}`;

export const freshWords = (to: Becoming, why: string): string =>
  `You work in ${to.folder}. ${to.starter} started you as a fork of its conversation, but ${why}, so you start fresh and carry none of it. Your brief: ${to.brief}`;

export const STARTER_ENDED = "it ended before its turn did";

export const STARTER_UNNAMED = "its program never named that conversation";

export const movedWords = (held: string, role: RoleId, runs: string): string =>
  `that conversation is ${held}'s and the role ${role} now runs on ${runs}`;

export const freshFailedWords = (
  name: string,
  starter: string,
  why: string,
  failed: string,
): string =>
  `Tend could not start ${name} as a fork of ${starter} (${why}), and starting it fresh failed too: ${failed}`;

export const unbegunWords = (
  name: string,
  role: RoleId,
  failed: string,
): string =>
  `${name}, the ${role} you started from your conversation, could not begin: ${failed}. Tend ended it, so it holds nothing: start it again from the brief, under a new key if you gave it one.`;

export const turnToEnd = (starter: string): string =>
  `${starter}'s turn to end`;

export const otherProgramWords = (
  starter: string,
  held: string,
  role: RoleId,
  runs: string,
): string =>
  `a fork carries ${starter}'s conversation, which is ${held}'s, and the role ${role} runs on ${runs}: a conversation is one program's, so start this Tendy fresh with garden.start, or fork it into a role that runs on ${held}`;

export const cannotCarryWords = (program: string): string =>
  `${program} cannot carry a conversation over into another Tendy`;

export const cannotForkWords = (
  program: string,
  role: RoleId,
  starter: string,
): string =>
  `${cannotCarryWords(program)}, so the role ${role} cannot start as a fork of ${starter}: start this Tendy with garden.start, and put what it needs from this conversation in its brief`;
