import {
  isRecord,
  keepsSecretsPrivate,
  type SignedInHow,
} from "../../../protocol/src/index";
import type { World } from "../../../world/src/index";
import { managed, signInsIn, type ProgramAuth } from "../auth";
import { fieldsOf, type Fields } from "../fields";
import { personalHome } from "../home";
import { configAt } from "../mcp";
import { HOME } from "./launch";

type Reads = Pick<World, "files" | "env">;

const read = async (world: Reads, file: string): Promise<Fields> => {
  const home = personalHome(HOME, world.env);
  return home === null ? {} : configAt(world, `${home.primary}/${file}`);
};

const configured = async (world: Reads): Promise<Fields> =>
  fieldsOf((await read(world, "models.json")).providers);

const addressesIn = (value: unknown): readonly string[] =>
  Array.isArray(value)
    ? value.flatMap(addressesIn)
    : isRecord(value)
      ? Object.entries(value).flatMap(([name, one]) =>
          name === "baseUrl" ? [String(one)] : addressesIn(one),
        )
      : [];

export const AUTH: ProgramAuth = {
  takes: { kind: "none" },
  billing: managed,
  providers: {
    kind: "many",
    signIns: async (world) => {
      const keyed = Object.entries(await configured(world));
      return new Map([
        ...keyed.flatMap(([provider, one]): [string, SignedInHow][] =>
          isRecord(one) && typeof one.apiKey === "string"
            ? [[provider, "key"]]
            : [],
        ),
        ...signInsIn(await read(world, "auth.json"), {
          oauth: "signIn",
          api_key: "key",
        }),
      ]);
    },
  },
  keys: {
    taken: { kind: "known" },
    endpoint: async (world, { provider }) => {
      if (provider === null)
        return { kind: "none", why: "Choose the provider this key is for." };
      const own = (await configured(world))[provider];
      const addresses = [...new Set(addressesIn(own))];
      const [address = ""] = addresses;
      if (addresses.length === 0) return { kind: "endpoint", endpoint: "" };
      if (!addresses.every(keepsSecretsPrivate))
        return {
          kind: "none",
          why: "Pi reaches this provider at an address that is not https.",
        };
      return addresses.length === 1 && isRecord(own) && own.baseUrl === address
        ? { kind: "endpoint", endpoint: address }
        : {
            kind: "none",
            why: "Pi reaches some models of this provider at an address of their own, so one key cannot be held for it.",
          };
    },
  },
};
