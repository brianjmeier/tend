import {
  at,
  filledSince,
  flag,
  list,
  nullable,
  text,
  words,
  type Json,
  type Schemed,
} from "./decode";
import { message, variants, type MessageOf } from "./message";
import { Effort, ModelId, ProgramName, TendyId } from "./ids";
import {
  type MapCard,
  mapCardFields,
  accountNamed,
  modelOffer,
  providerChoice,
  providerChoiceFields,
  routeFields,
  routeSchema,
  choiceShape,
  pickable,
  picked,
  picksOf,
} from "./picks";

import { sameCredential } from "./sign-ins";
import { runsOn } from "./transcript";
import { modelMatch, modelFamily } from "./provider-models";
import { keyInfo } from "./accounts";

const duration = {
  ...words(["turn", "tendy", "inherit"] as const),
  schema: { type: "string", enum: ["turn", "tendy", "inherit"] },
};
const selectFields = {
  program: nullable(ProgramName),
  account: nullable(text),
  model: nullable(ModelId),
  effort: nullable(Effort),
  duration,
};
const reset = message({
  tendy: TendyId,
  duration: words(["inherit"] as const),
});
const select = choiceShape(
  reset,
  filledSince(
    { duration: "turn" },
    message({ tendy: TendyId, ...routeFields, duration }),
  ),
);
export const pickForTool: Schemed<MessageOf<typeof select>> = {
  ...select,
  schema: {
    type: "object",
    properties: {
      tendy: TendyId.schema,
      duration: duration.schema,
      routes: routeSchema,
    },
    required: ["tendy"],
    additionalProperties: false,
  },
};
export const optionsForTool = message({ tendy: TendyId });
export const optionsAsked = message({ of: picksOf });
const change = choiceShape(
  variants({ choice: providerChoiceFields, select: selectFields, inherit: {} }),
  variants({ choice: routeFields, select: { ...routeFields, duration } }),
);
export type PickChange = MessageOf<typeof change>;
export const pickAsked = message({
  tendy: TendyId,
  change: {
    ...change,
    schema: {
      type: "object",
      description: "Ordered routes, a model choice or a reset.",
    } as Json,
  },
});
export type PickAsked = MessageOf<typeof pickAsked>;
export const modelProvider = message({
  id: text,
  reason: nullable(text),
  until: nullable(at),
  instance: nullable(text),
  ...mapCardFields,
  billing: words(["subscription", "key", "managed"] as const),
  lockable: flag,
  defaultAllowed: flag,
  offers: list(modelOffer),
});
export type ModelProvider = MessageOf<typeof modelProvider>;
export const providerView = filledSince(
  { families: [] },
  message({
    families: list(modelFamily),
    catalog: list(modelProvider),
    keys: list(keyInfo),
    personal: nullable(providerChoice),
    defaults: providerChoice,
    source: words(["role", "garden", "home"] as const),
    matches: list(modelMatch),
  }),
);
export type ProviderView = MessageOf<typeof providerView>;
export const modelOptions = message({
  providers: providerView,

  machine: text,
  catalog: pickable,
  current: nullable(runsOn),

  custom: flag,
  temporary: flag,
  next: nullable(picked),
  issue: nullable(text),
});
export type ModelOptions = MessageOf<typeof modelOptions>;

export const sameModelAccount = (a: MapCard, b: MapCard) =>
  a.program === b.program && sameCredential(a.credential, b.credential);

export function providerLabel(options: ModelOptions, a: MapCard) {
  const { credential } = a;
  const entry = options.catalog.entries.find((e) => e.name === a.program);
  const key = options.providers.keys.find(
    (k) =>
      k.program === a.program &&
      credential.kind !== "own" &&
      k.tag === credential.name,
  );
  const program =
    entry?.shown ??
    (a.program === "choose-provider" ? "Choose a new provider" : a.program);
  const name =
    key?.label ??
    [program, accountNamed(credential)].filter(Boolean).join(" · ");
  return {
    name,
    via: key ? `${program} · ${name}` : name,
    endpoint: key?.endpoint,
  };
}
