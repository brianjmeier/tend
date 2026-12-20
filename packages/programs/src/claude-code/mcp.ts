import { fieldsOf, listOf, type Fields } from "../fields";
import { personalHome } from "../home";
import {
  configAt,
  parentsOf,
  remoteMcps,
  type McpWorld,
  type NativeMcps,
} from "../mcp";
import { HOME } from "./launch";
import { gitRoot, unapprovedServers } from "./project-servers";

const pluginMcps = async (
  world: McpWorld,
  home: string,
  enabled: Fields,
  root: string | null,
) => {
  if (!Object.values(enabled).includes(true)) return [];
  const installed = await configAt(
    world,
    `${home}/plugins/installed_plugins.json`,
  );
  const plugins = Object.entries(fieldsOf(installed.plugins)).filter(
    ([key]) => enabled[key] === true,
  );
  const found = await Promise.all(
    plugins.map(async ([key, entries]) => {
      const entry = listOf(entries)
        .map(fieldsOf)
        .find(
          (one) =>
            one.scope === "user" || (root !== null && one.projectPath === root),
        );
      if (
        typeof entry?.installPath !== "string" ||
        !entry.installPath.startsWith("/")
      )
        return [];
      const file = await configAt(world, `${entry.installPath}/.mcp.json`);
      const manifest = await configAt(
        world,
        `${entry.installPath}/.claude-plugin/plugin.json`,
      );
      const servers = {
        ...fieldsOf(file.mcpServers ?? file),
        ...fieldsOf(manifest.mcpServers),
      };
      return remoteMcps(servers).map((server) => ({
        ...server,
        name: `plugin:${key.split("@")[0]}:${server.name}`,
      }));
    }),
  );
  return found.flat();
};

export const claudeMcps: NativeMcps = async (world, place) => {
  const cwd = place?.cwd ?? null;
  const home = personalHome(HOME, world.env);
  if (home === null) return [];
  const primary = await configAt(world, `${home.top}/.claude.json`);
  const account = place?.account
    ? await configAt(world, `${place.account}/.claude.json`)
    : {};
  const global = {
    ...fieldsOf(account.mcpServers),
    ...fieldsOf(primary.mcpServers),
  };
  const settings = await configAt(world, `${home.primary}/settings.json`);
  const project = {
    ...fieldsOf(account.projects),
    ...fieldsOf(primary.projects),
  };
  const parents = parentsOf(cwd);
  const root =
    cwd === null
      ? null
      : await gitRoot(
          world.files,
          await world.files.canonicalize(cwd).catch(() => cwd),
        );
  const current = root === null ? {} : fieldsOf(project[root]);
  const disabled = new Set(listOf(current.disabledMcpServers));
  const layers = await Promise.all(
    parents.flatMap((path) =>
      ["settings.json", "settings.local.json"].map((file) =>
        configAt(world, `${path}/.claude/${file}`),
      ),
    ),
  );
  const enabled = Object.fromEntries(
    [settings, ...layers].flatMap((layer) =>
      Object.entries(fieldsOf(layer.enabledPlugins)),
    ),
  );
  const plugins = await pluginMcps(world, home.primary, enabled, root);
  const unapproved =
    cwd === null
      ? ({ kind: "read", names: [] } as const)
      : await unapprovedServers(world.files, cwd, home);
  const blocked = new Set([
    ...listOf(settings.disabledMcpjsonServers),
    ...(unapproved.kind === "read" ? unapproved.names : []),
  ]);
  const files = await Promise.all(
    parents.map((path) => configAt(world, `${path}/.mcp.json`)),
  );
  const approved = files
    .flatMap((file) => Object.entries(fieldsOf(file.mcpServers)))
    .filter(([name]) => !blocked.has(name));
  const configured = {
    ...global,
    ...Object.fromEntries(approved),
    ...fieldsOf(current.mcpServers),
  };
  const available = plugins.filter(
    ({ name }) => !Object.hasOwn(configured, name),
  );
  return [...available, ...remoteMcps(configured)].filter(
    (one) => !disabled.has(one.name),
  );
};
