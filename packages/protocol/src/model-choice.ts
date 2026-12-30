import {
  at,
  filledSince,
  flag,
  list,
  nullable,
  said,
  text,
  words,
  type Json,
  type Schemed,
} from "./decode";
import { message, variants, type MessageOf } from "./message";
import { Effort, ModelId, ProgramName, TendyId } from "./ids";
import {
  type MapCard,
  mapCard,
  modelOffer,
  providerChoice,
  providerChoiceFields,
  pickable,
  picked,
  picksOf,
} from "./picks";

import { sameCredential } from "./sign-ins";
import { runsOn } from "./transcript";
import { modelMatch } from "./provider-models";
import { keyInfo } from "./accounts";

const duration = {
  ...words(["turn", "tendy", "inherit"] as const),
  schema: { type: "string", enum: ["turn", "tendy", "inherit"] },
};
const selectFields = {
  program: nullable(ProgramName),
  account: said(
    nullable(text),
    "The name of a sign-in or key, or 'own' for the program's own sign-in. Leave null for automatic provider selection.",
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
  choice: providerChoiceFields,
  select: selectFields,
  inherit: {},
});
export type PickChange = MessageOf<typeof change>;
export const pickAsked = message({
  tendy: TendyId,
  change: {
    ...change,
    schema: {
      type: "object",
      description: "A model choice, an optional provider lock or a reset.",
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
export const providerConnection = message({
  instance: nullable(text),
  account: mapCard,
  billing: words(["subscription", "key", "managed"] as const),
  lockable: flag,
  defaultAllowed: flag,
  offers: list(modelOffer),
});
export type ProviderConnection = MessageOf<typeof providerConnection>;
export const providerView = message({
  connections: list(providerConnection),
  keys: list(keyInfo),
  personal: nullable(providerChoice),
  defaults: providerChoice,
  source: words(["role", "garden", "home"] as const),
  matches: list(modelMatch),
});
export type ProviderView = MessageOf<typeof providerView>;
export const modelOptions = message({
  providers: providerView,

  machine: text,
  catalog: pickable,
  current: nullable(runsOn),

  custom: flag,
  temporary: flag,
  available: list(modelAccount),
  next: nullable(picked),
  issue: nullable(text),
});
export type ModelOptions = MessageOf<typeof modelOptions>;

export const sameModelAccount = (a: MapCard, b: MapCard) =>
  a.program === b.program && sameCredential(a.credential, b.credential);
