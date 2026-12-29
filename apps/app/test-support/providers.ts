import { answered } from "../../../packages/client/src/fake";
import {
  decodeWith,
  pickable,
  EMPTY_PROVIDER_CHOICE,
  OWN_SIGN_IN,
  type ModelOptions,
  type ProviderConnection,
} from "../../../packages/protocol/src/index";

export function optionsFor(
  catalog: unknown,
  overrides: Partial<ModelOptions> = {},
): ModelOptions {
  const read = decodeWith(pickable, catalog);
  if (read.kind === "refused") throw Error(read.why);
  const connections = read.value.entries
    .filter((e) => e.on)
    .flatMap((entry) =>
      [OWN_SIGN_IN, ...entry.accounts].map(
        (credential): ProviderConnection => ({
          account: { program: entry.name, credential },
          billing: credential.kind === "tag" ? "key" : "subscription",
          instance: null,
          lockable: true,
          offers: entry.models?.listed?.models ?? [],
          defaultAllowed: true,
        }),
      ),
    );

  return {
    machine: "local",
    current: null,
    catalog: read.value,
    issue: null,
    next: null,
    custom: false,
    temporary: false,

    available: connections.map((c) => ({
      account: c.account,
      reason: null,
      until: null,
      models: c.offers.map((m) => m.id),
    })),
    providers: {
      personal: null,
      defaults: EMPTY_PROVIDER_CHOICE,
      connections,
      source: "home",
      keys: [],
      matches: [],
    },
    ...overrides,
  };
}
export const providerReply = (
  catalog: unknown,
  overrides?: Partial<ModelOptions>,
) =>
  answered({ kind: "done", done: { options: optionsFor(catalog, overrides) } });

export const connectedProgram = {
  name: "pi",
  kind: "pi",
  shown: "Pi",
  on: true,
  accounts: [],
  models: null,
};
