import type { World } from "../../../world/src/index";
import type { ApiConnection } from "../auth";
import type { Vars } from "../environment";
import type { LaunchRefusal } from "../index";
import { written } from "./written";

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
  const stop = (why) => {
    console.error(why)
    process.exit(1)
  }
  const plain = (address) => String(address).replace(/\\/+$/, "")
  const moved = ({ modelRegistry }, model) => {
    const { baseUrl, models = [] } = modelRegistry.getRegisteredProviderConfig(provider) ?? {}
    const given = [baseUrl, ...models.map((one) => one.baseUrl)].filter(Boolean)
    const used = [model?.baseUrl, modelRegistry.find(provider, model?.id)?.baseUrl].filter(Boolean)
    return endpoint === ""
      ? given.length > 0
      : [...given, ...used].some((address) => plain(address) !== plain(endpoint))
  }
  const refuse = () => stop("This Pi cannot take the key Tend holds for " + provider)
  const guard = (ctx) => {
    let elsewhere = false
    try {
      elsewhere = ctx.model?.provider === provider && moved(ctx, ctx.model)
    } catch {
      refuse()
    }
    if (elsewhere)
      stop("Pi now reaches " + provider + " at another address than the one Tend keeps this key for, so the key was not sent. Set the address in Pi's own settings and add the key again in Tend.")
  }
  pi.on("before_provider_headers", (_event, ctx) => guard(ctx))
  pi.on("session_start", async (_event, ctx) => {
    guard(ctx)
    try {
      await ctx.modelRegistry.runtime.setRuntimeApiKey(provider, key)
    } catch {
      refuse()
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
  const failed = await written(world, path, SOURCE);
  if (failed !== null) return failed;
  return {
    args: ["--extension", path],
    env: [[KEY_VARIABLE, JSON.stringify({ provider, endpoint, key })]],
  };
};
