import type {
  Json,
  RoleId,
  TendyId,
} from "../../../../packages/protocol/src/index";
import { parseRemote, type Remote } from "../../../../packages/repo/src/index";
import { repositoryName } from "../../../../packages/view/src/repository";
import { partKey } from "../runtime/stores";
import type { Doc, PartKey } from "../state/index";

export const PREPARING_AFTER_MS = 10_000;

export const PREPARED_AGAIN_MS = 60_000;

export const preparingKey = (tendy: TendyId): PartKey =>
  partKey(["preparing", tendy]);

export const preparingIn = (doc: Doc, tendy: TendyId): Remote | null => {
  const part = doc.part(preparingKey(tendy));
  const remote = typeof part === "string" ? parseRemote(part) : null;
  return typeof remote === "string" ? remote : null;
};

export const preparingPart = (
  tendy: TendyId,
  remote: Remote,
): readonly [PartKey, Json] => [preparingKey(tendy), remote];

export const repositoryReady = (remote: Remote): string =>
  `Tend to prepare the repository ${repositoryName(remote)}`;

export const preparingWords = (name: string, remote: Remote): string =>
  `${name} is started and waits for ${repositoryReady(remote)}. It takes up its brief by itself once that is done, so do not start it again.`;

export const notReadyWords = (name: string, remote: Remote): string =>
  `${name} waits for ${repositoryReady(remote)}: speak to it once that is done`;

export const couldNotBeginWords = (role: RoleId, why: string): string =>
  `The ${role} you started could not begin. ${why}. Tend ended it, so it holds nothing: start it again from the brief, under a new key if you gave it one.`;

export const personsCouldNotBeginWords = (role: RoleId, why: string): string =>
  `The ${role} the person started in your garden could not begin. ${why}. Tend ended it: tell the person, and start it again only if they ask.`;
