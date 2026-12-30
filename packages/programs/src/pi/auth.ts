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

export const AUTH: ProgramAuth = {
  takes: { kind: "tag" },
  billing: managed,
  providers: {
    kind: "many",
    signIns: async (world) => {
      const models = await read(world, "models.json");
      const providers = isRecord(models) ? models.providers : null;
      const keyed = Object.entries(isRecord(providers) ? providers : {});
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
  keys: null,
};
