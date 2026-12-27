import {
  choiceKey,
  choiceRevision,
  canKeepChoices,
  validChoices,
  questionsOf,
  sharedQuestions,
  isRecord,
  sameJson,
  type Call,
  type Json,
} from "../../../../packages/protocol/src/index";
import type { Doc } from "../state/index";
import { partOf } from "./parts";

// Draft picks travel through the app-only store, separate from anything the
// asker can read. Never attach a late write to a revised or closed question.
const matches = (key: string, value: Json, open: readonly Call[]): boolean => {
  const call = open.find((one) => choiceKey(one.id) === key);
  if (!call || !isRecord(value) || Object.keys(value).length !== 2)
    return false;
  const group = call.map ? sharedQuestions(call.map, open) : null;
  if (call.map && group?.together[0]?.ask !== call.id) return false;
  const questions = group?.questions ?? questionsOf(call);
  return (
    value.revision === choiceRevision(call.version, group?.together) &&
    canKeepChoices(call, group?.questions) &&
    validChoices(questions, value.picks)
  );
};

// A map's first ask owns the picks, but changing any member invalidates
// them. Drop them in the same commit that changes the open questions.
export const expiredChoices = (
  doc: Doc,
  before: readonly Call[],
  after: readonly Call[],
) =>
  before.flatMap(({ id }) => {
    const key = choiceKey(id);
    const value = doc.part(partOf(key));
    return value === null || matches(key, value, after)
      ? []
      : [[partOf(key), null] as const];
  });

// Compare with the choices this screen saw inside the same writer batch.
// Keep only the new picks. The comparison never becomes part of a saved fact.
export const choicesToStore = (
  key: string,
  request: Json,
  current: Json | null,
  machines: readonly (readonly Call[])[],
): Json | null => {
  if (!isRecord(request)) return null;
  const { previous, ...value } = request;
  if (!machines.some((open) => matches(key, value, open))) return null;
  if (current === null) return previous === undefined ? value : null;
  if (
    !isRecord(current) ||
    current.revision !== value.revision ||
    current.picks === undefined ||
    previous === undefined ||
    !sameJson(previous, current.picks)
  )
    return null;
  return value;
};
