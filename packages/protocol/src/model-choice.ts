import {
  at,
  filledSince,
  flag,
  json,
  list,
  nullable,
  said,
  sameJson,
  text,
  words,
  type Json,
  type Schemed,
} from "./decode";
import { message, variants, type MessageOf } from "./message";
import { Effort, ModelId, ProgramName, TendyId } from "./ids";
import {
  type MapCard,
  type ModelOrder,
  type ModelPreference,
  type PickEntry,
  sameCredential,
  mapCard,
  modelOrder,
  orderFields,
  pickable,
  picked,
  picksOf,
} from "./picks";
import { matchModelOffer } from "./model-match";
import { runsOn } from "./transcript";

const duration = {
  ...words(["turn", "tendy", "inherit"] as const),
  schema: { type: "string", enum: ["turn", "tendy", "inherit"] },
};
const selectFields = {
  program: nullable(ProgramName),
  account: said(
    nullable(text),
    "The name of a sign-in or key tag, or 'own' for the program's own sign-in. Leave null to keep the account order.",
  ),
  model: nullable(ModelId),
  effort: nullable(Effort),
  duration,
};
const select = message({ tendy: TendyId, ...selectFields });
export const pickForTool: Schemed<MessageOf<typeof select>> = {
  ...filledSince(
    {
      model: null,
      program: null,
      account: null,
      effort: null,
      duration: "turn",
    },
    select,
  ),
  schema: { ...(select.schema as object), required: ["tendy"] },
};
export const optionsForTool = message({ tendy: TendyId });
export const optionsAsked = message({ of: picksOf });
const change = variants({
  select: selectFields,
  order: orderFields,
  inherit: {},
  defaults: { value: json, was: json },
});
export type PickChange = MessageOf<typeof change>;
export const pickAsked = message({
  tendy: TendyId,
  change: {
    ...change,
    schema: {
      type: "object",
      description: "A model choice or a change to the order.",
    } as Json,
  },
});
export type PickAsked = MessageOf<typeof pickAsked>;
export const modelAccount = message({
  account: mapCard,
  reason: nullable(text),
  until: nullable(at),
  models: list(ModelId),
});
export type ModelAccount = MessageOf<typeof modelAccount>;
export const modelOptions = filledSince(
  { approved: null },
  message({
    approved: nullable(modelOrder),
    machine: text,
    catalog: pickable,
    current: nullable(runsOn),
    inherited: modelOrder,
    order: modelOrder,
    custom: flag,
    temporary: flag,
    available: list(modelAccount),
    next: nullable(picked),
    issue: nullable(text),
  }),
);
export type ModelOptions = MessageOf<typeof modelOptions>;

export const sameModelAccount = (a: MapCard, b: MapCard) =>
  a.program === b.program && sameCredential(a.credential, b.credential);

export function offersChoice(
  entry: PickEntry | undefined,
  live: ModelAccount | undefined,
  step: ModelPreference,
): boolean {
  if (!entry?.on || live?.reason) return false;
  const listed = entry.models?.listed?.models ?? [];
  if (!listed.length) return true;
  const enabled =
    live && live.models.length !== listed.length ? new Set(live.models) : null;
  const allowed = enabled ? listed.filter((o) => enabled.has(o.id)) : listed;
  if (step.model === null) {
    const preferred = listed.find((o) => o.preferred);
    return preferred ? allowed.includes(preferred) : allowed.length > 0;
  }
  return (
    matchModelOffer(
      { kind: "model", model: step.model },
      step.effort,
      allowed,
    ) !== null
  );
}

// An edit to one list must keep following changes to the other list.
export function orderChange(order: ModelOrder | null, inherited: ModelOrder) {
  const accounts =
    order?.accounts?.length && !sameJson(order.accounts, inherited.accounts)
      ? order.accounts
      : null;
  const models =
    order?.models?.length && !sameJson(order.models, inherited.models)
      ? order.models
      : null;
  return accounts === null && models === null
    ? { kind: "inherit" as const }
    : { kind: "order" as const, accounts, models };
}
