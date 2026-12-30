import { isRecord, type SignedInHow } from "../../../protocol/src/index";
import type { World } from "../../../world/src/index";
import { managed, readJson, signInsIn, type ProgramAuth } from "../auth";
import { HOME } from "./launch";

const read = async (
  world: Pick<World, "files" | "env">,
  file: string,
): Promise<unknown> => {
  const home = world.env.var("HOME");
  const folder =
    world.env.var(HOME.variable) ??
    (home === null ? null : `${home}/${HOME.under}`);
  return folder === null ? null : readJson(world, `${folder}/${file}`);
};

const configured = async (
  world: Pick<World, "files" | "env">,
): Promise<Record<string, unknown>> => {
  const models = await read(world, "models.json");
  const providers = isRecord(models) ? models.providers : null;
  return isRecord(providers) ? providers : {};
};

const LOOPBACK = ["localhost", "127.0.0.1", "[::1]"];

const keepsKeysPrivate = (address: string): boolean => {
  if (!URL.canParse(address)) return false;
  const { protocol, username, password, hostname } = new URL(address);
  return (
    !username &&
    !password &&
    (protocol === "https:" ||
      (protocol === "http:" && LOOPBACK.includes(hostname)))
  );
};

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
    address: "known",
    endpoint: async (world, provider) => {
      const own = (await configured(world))[provider];
      const addresses = [...new Set(addressesIn(own))];
      const [address = ""] = addresses;
      if (addresses.length === 0) return { kind: "endpoint", endpoint: "" };
      if (!addresses.every(keepsKeysPrivate))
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
