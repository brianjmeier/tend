import type { World } from "../../../world/src/index";
import { FileError } from "../../../world/src/index";
import type { ApiConnection } from "../auth";
import type { Vars } from "../environment";
import type { LaunchRefusal } from "../index";
import { missing } from "../launch-refusals";

const KEY_VARIABLE = "TEND_PROVIDER_KEY";

export const KEY_ADD_ON = "key.mjs";

const SOURCE = `
const HELD = Symbol.for("tend.provider-key")

export default function (pi) {
  globalThis[HELD] ??= process.env.${KEY_VARIABLE}
  delete process.env.${KEY_VARIABLE}
  const { provider, endpoint, key } = JSON.parse(globalThis[HELD])
  const apiKey = key.replaceAll("$", "$$$$").replace(/^!/, "$$!")
  pi.registerProvider(provider, endpoint === "" ? { apiKey } : { baseUrl: endpoint, apiKey })
  pi.on("session_start", async (_event, ctx) => {
    try {
      await ctx.modelRegistry.runtime.setRuntimeApiKey(provider, key)
    } catch {
      console.error("This Pi cannot take the key Tend holds for " + provider)
      process.exit(1)
    }
  })
}
`;

export type OnKey = { readonly args: readonly string[]; readonly env: Vars };

export const NO_KEY: OnKey = { args: [], env: [] };

export const onKey = async (
  world: Pick<World, "files">,
  folder: string,
  { provider, endpoint, key }: ApiConnection,
): Promise<OnKey | LaunchRefusal> => {
  const path = `${folder}/${KEY_ADD_ON}`;
  try {
    await world.files.writeAtomic(path, new TextEncoder().encode(SOURCE));
  } catch (error) {
    if (error instanceof FileError)
      return missing(`Pi's launch could not write ${path}: ${error.message}`);
    throw error;
  }
  return {
    args: ["--extension", path],
    env: [[KEY_VARIABLE, JSON.stringify({ provider, endpoint, key })]],
  };
};
