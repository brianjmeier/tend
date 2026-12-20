import { mcpProxyHost } from "../../../protocol/src/index";
import { fieldsOf } from "../fields";
import {
  configAt,
  type McpWorld,
  type NativeMcp,
  type NativeMcps,
} from "../mcp";

export const userGeminiHome = (world: Pick<McpWorld, "env">): string | null => {
  const explicit = world.env.var("GEMINI_HOME");
  if (explicit !== null && explicit.startsWith("/"))
    return explicit.replace(/\/+$/, "");
  const home = world.env.var("HOME");
  return home !== null && home.startsWith("/")
    ? `${home.replace(/\/+$/, "")}/.gemini`
    : null;
};

const remoteUrlOf = (fields: Record<string, unknown>): string | null => {
  if (typeof fields.serverUrl === "string") return fields.serverUrl;
  return typeof fields.url === "string" ? fields.url : null;
};

export const antigravityRemoteMcps = (entries: unknown): NativeMcp[] =>
  Object.entries(fieldsOf(entries)).flatMap(([name, entry]) => {
    const fields = fieldsOf(entry);
    if (fields.disabled === true || fields.enabled === false) return [];
    const address = remoteUrlOf(fields);
    if (address === null || !/^https?:\/\//i.test(address)) return [];
    const host = mcpProxyHost(address);
    return host === null ? [] : [{ name, host }];
  });

export const antigravityMcps: NativeMcps = async (world, place) => {
  const gemini = userGeminiHome(world);
  const paths = [
    ...(gemini === null ? [] : [`${gemini}/config/mcp_config.json`]),
    ...(place === null ? [] : [`${place.cwd}/.agents/mcp_config.json`]),
  ];
  const layers = await Promise.all(paths.map((path) => configAt(world, path)));
  const entries = Object.fromEntries(
    layers.flatMap((layer) => Object.entries(fieldsOf(layer.mcpServers))),
  );
  return antigravityRemoteMcps(entries);
};
