import {
  sameJson,
  type Answer,
  type Json,
  type StartWorks,
  type TendyId,
  type PersonStart,
} from "../../protocol/src/index";
import { done, doneAll, refused } from "./answers";
import type { ReadingAt } from "../../world/src/index";

export type Once = {
  readonly role: string;
  readonly parent: string;
  readonly name: string | null;
  readonly brief: string;
  readonly machine: string;
  readonly route: Json;
  readonly reads: ReadingAt;
  readonly works: StartWorks;
};

export type Before = {
  readonly role: string;
  readonly name: string | null;
  readonly brief: string;
};

export type StartedOnce =
  | { readonly kind: "asked"; readonly tendy: TendyId; readonly asked: Once }
  | {
      readonly kind: "before";
      readonly tendy: TendyId;
      readonly before: Before;
    };

export const onceOf = (start: PersonStart, here: string): Once => ({
  role: start.role,
  parent: start.parent,
  name: start.name,
  brief: start.brief,
  machine: start.machine ?? here,
  route: start.choice ?? start.route,
  reads: start.reads,
  works: start.works,
});

const sameAsk = (first: StartedOnce, asked: Once): boolean => {
  if (first.kind === "asked")
    return sameJson(first.asked as unknown as Json, asked as unknown as Json);
  return (
    first.before.role === asked.role &&
    (first.before.name === null || first.before.name === asked.name) &&
    first.before.brief === asked.brief
  );
};

const takenWords = (key: string): string =>
  `the key ${key} already stands for another start: give this start a key of its own, or ask again with the same role, parent, name, brief, machine, route, reading and folder`;

const answeredAgain = (
  key: string,
  first: StartedOnce,
  alive: boolean,
): Answer =>
  alive
    ? done("started", first.tendy)
    : doneAll({ started: first.tendy, ended: endedKeyWords(key) });

export const startedAgain = (
  key: string,
  first: StartedOnce,
  asked: Once,
  alive: boolean,
): Answer =>
  sameAsk(first, asked)
    ? answeredAgain(key, first, alive)
    : refused("invalid", takenWords(key));

export const endedKeyWords = (key: string): string =>
  `the Tendy the key ${key} started has ended, so this key starts nothing more: start it again under a new key`;
