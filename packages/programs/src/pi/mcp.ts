import { fieldsOf } from "../fields";
import { personalHome } from "../home";
import {
  configAt,
  parentsOf,
  remoteMcps,
  type McpWorld,
  type NativeMcps,
} from "../mcp";
import { HOME } from "./launch";

const isTrusted = async (world: McpWorld, primary: string, cwd: string) => {
  const trust = await configAt(world, `${primary}/trust.json`);
  const folder = await world.files.canonicalize(cwd).catch(() => cwd);
  const decision = parentsOf(folder)
    .reverse()
    .map((path) => trust[path])
    .find((value) => typeof value === "boolean");
  if (decision !== undefined) return decision;
  return (
    (await configAt(world, `${primary}/settings.json`)).defaultProjectTrust ===
    "always"
  );
};

export const piMcps: NativeMcps = async (world, place) => {
  const home = personalHome(HOME, world.env);
  if (home === null) return [];
  const user = await configAt(world, `${home.primary}/mcp.json`);
  const local =
    place === null ? {} : await configAt(world, `${place.cwd}/.pi/mcp.json`);
  const trusted =
    place !== null &&
    !!local.mcpServers &&
    (await isTrusted(world, home.primary, place.cwd));
  const project = trusted ? fieldsOf(local.mcpServers) : {};
  return remoteMcps({ ...fieldsOf(user.mcpServers), ...project });
};
