import { configAt, parentsOf, remoteMcps, type NativeMcps } from "../mcp";
import { CONFIG, mcpSection, personsLayer } from "./launch";

export const openCodeMcps: NativeMcps = async (world, place) => {
  const cwd = place?.cwd ?? null;
  const { env } = world;
  const home = env.var("HOME");
  const base =
    env.var("XDG_CONFIG_HOME") ?? (home === null ? null : `${home}/.config`);
  const global =
    base === null
      ? []
      : [
          `${base}/opencode/config.json`,
          `${base}/opencode/opencode.json`,
          `${base}/opencode/opencode.jsonc`,
        ];
  const explicit = env.var("OPENCODE_CONFIG");
  const configDir = env.var("OPENCODE_CONFIG_DIR");
  const folder = (dir: string) => [
    `${dir}/opencode.json`,
    `${dir}/opencode.jsonc`,
  ];
  const project = parentsOf(
    env.var("OPENCODE_DISABLE_PROJECT_CONFIG") === "1" ? null : cwd,
  ).flatMap((dir) => [...folder(dir), ...folder(`${dir}/.opencode`)]);
  const paths = [
    ...global,
    ...(explicit === null ? [] : [explicit]),
    ...project,
    ...(configDir === null ? [] : folder(configDir)),
  ];
  const layers = await Promise.all(paths.map((path) => configAt(world, path)));
  const inline = personsLayer(env.var(CONFIG));
  if (inline.kind === "layer") layers.push(inline.layer);
  const entries = Object.fromEntries(
    layers.flatMap((layer) => Object.entries(mcpSection(layer).servers)),
  );
  return remoteMcps(entries);
};
