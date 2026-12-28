import { FileError, shellWord, type World } from "../../../../world/src/index";
import { fieldsOf, isFields, type Fields } from "../../fields";
import {
  WITHOUT,
  type ProjectRead,
  type ProjectUse,
} from "../../project-settings";
import { PLUGIN, type Given } from "./given";
import { withVariablesAtStart } from "./hooks";
import { MODES } from "../launch";
import { HOLDS } from "../opening";
import { projectIn, taken } from "./index";
import { named, pageText } from "./page";
import { TooMuch } from "./reading";

export type Handed = {
  readonly args: readonly string[];
  readonly env: readonly (readonly [string, string])[];
  /** Asked of Claude Code one by one, once Tend's gate is in force. */
  readonly settings: Fields;
  readonly agents: Fields;
  /** The full name of each command that Claude Code itself calls by another. */
  readonly renames: ReadonlyMap<string, string>;
};

type Launch = {
  /** The folder only this run reads. */
  readonly folder: string;
  /** Names of skills that are Tend's own in this launch. */
  readonly names: readonly string[];
};

const NO_RENAMES: Handed["renames"] = new Map();

const text = (words: string): Uint8Array => new TextEncoder().encode(words);

const freeName = (
  names: Set<string>,
  first: string,
  otherwise: string,
): string => {
  let name = names.has(first.toLowerCase()) ? otherwise : first;
  for (let more = 2; names.has(name.toLowerCase()); more += 1)
    name = `${otherwise}-${more}`;
  names.add(name.toLowerCase());
  return name;
};

const SKILL_FOLDER = /\$\{CLAUDE_SKILL_DIR\}|\$CLAUDE_SKILL_DIR\b/g;

/** Only pages Tend wrote stand in the plugin. What a skill runs by itself stands beside it, so nothing of a project can take the place of a page. */
const pluginWritten = async (
  { files }: Pick<World, "files">,
  { folder, names: tends }: Launch,
  { hooks, settings, skills, styles }: Given,
): Promise<{
  readonly box: string;
  readonly renames: Handed["renames"];
}> => {
  const box = `${folder}/${PLUGIN}`;
  const renames = new Map<string, string>();
  const names = new Set(tends.map((name) => name.toLowerCase()));
  await files.writePrivate(
    `${box}/.claude-plugin/plugin.json`,
    text(JSON.stringify({ name: PLUGIN })),
  );
  if (Object.keys(hooks).length > 0) {
    const variables = `${folder}/project-variables.sh`;
    const env = Object.entries(fieldsOf(settings.env)).filter(([name]) =>
      /^\w+$/.test(name),
    );
    await files.writePrivate(
      variables,
      text(
        env
          .map(
            ([name, value]) => `export ${name}=${shellWord(String(value))}\n`,
          )
          .join(""),
      ),
    );
    await files.writePrivate(
      `${box}/hooks/hooks.json`,
      text(JSON.stringify({ hooks: withVariablesAtStart(hooks, variables) })),
    );
  }
  for (const { page } of styles)
    await files.writePrivate(`${box}/output-styles/style.md`, text(page));
  for (const skill of skills) {
    const name = freeName(names, skill.name, skill.otherwise);
    if (skill.was !== null && !renames.has(skill.was))
      renames.set(skill.was, `/${PLUGIN}:${name}`);
    const copied = `${folder}/project-files/${name}`;
    const stands = skill.copies.length > 0 ? copied : skill.folder;
    const page = pageText(named(name, skill.fields), skill.body);
    await files.writePrivate(
      `${box}/skills/${name}/SKILL.md`,
      text(
        stands === null ? page : page.replaceAll(SKILL_FOLDER, () => stands),
      ),
    );
    for (const { at, bytes, isProgram } of skill.copies)
      await (isProgram ? files.writeProgram : files.writePrivate)(
        `${copied}/${at}`,
        bytes,
      );
  }
  return { box, renames };
};

/** A server is started before the settings are asked for, so it is given the variables itself. */
const withVariables = (servers: Fields, env: Fields): Fields => {
  const spelled = (value: unknown): unknown => {
    if (typeof value === "string")
      return value.replaceAll(
        /\$\{(\w+)(?::-[^}$]*)?\}/g,
        (all, name: string) => String(env[name] ?? all),
      );
    if (Array.isArray(value)) return value.map(spelled);
    return isFields(value)
      ? Object.fromEntries(
          Object.entries(value).map(([key, one]) => [key, spelled(one)]),
        )
      : value;
  };
  return Object.fromEntries(
    Object.entries(servers).map(([name, server]) => {
      const { env: own, ...rest } = fieldsOf(spelled(server));
      const all = { ...env, ...fieldsOf(own) };
      return [
        name,
        rest.command === undefined || Object.keys(all).length === 0
          ? { ...rest, ...(own === undefined ? {} : { env: own }) }
          : { ...rest, env: all },
      ];
    }),
  );
};

const written = async (
  world: Pick<World, "files">,
  given: Given,
  servers: Fields,
  launch: Launch,
): Promise<Pick<Handed, "args" | "renames">> => {
  const { folder } = launch;
  const args: string[] = [];
  if (given.words.length > 0) {
    const words = `${folder}/project-words`;
    await world.files.writePrivate(
      `${words}/CLAUDE.md`,
      text(`${given.words.join("\n\n")}\n`),
    );
    args.push("--add-dir", words);
  }
  if (Object.keys(servers).length > 0) {
    const file = `${folder}/project-servers.json`;
    await world.files.writePrivate(
      file,
      text(JSON.stringify({ mcpServers: servers })),
    );
    args.push("--mcp-config", file);
  }
  const inPlugin =
    given.skills.length + given.styles.length + Object.keys(given.hooks).length;
  if (inPlugin === 0) return { args, renames: NO_RENAMES };
  const { box, renames } = await pluginWritten(world, launch, given);
  return { args: [...args, "--plugin-dir", box], renames };
};

/** Everything a start is given of a project, and beside it the little that a start without the project still takes: where it works and what holds it back. */
export const handedOver = async (
  world: Pick<World, "files">,
  read: ProjectRead,
  use: ProjectUse,
  missed: (why: string) => void,
  launch: Launch,
): Promise<{ readonly whole: Handed; readonly bare: Handed }> => {
  const project = projectIn(read);
  const { place, persons, limit } = project;
  const without = taken(project, WITHOUT);
  const bare: Handed = {
    args: ["--setting-sources", "user", "--add-dir", place.cwd],
    env: [["CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD", "1"]],
    settings: Object.fromEntries(
      Object.entries(without.settings).filter(([key]) =>
        (HOLDS as readonly string[]).includes(key),
      ),
    ),
    agents: {},
    renames: NO_RENAMES,
  };
  const given = taken(project, use);
  const { env, ...settings } = given.settings;
  const servers = {
    ...withVariables(given.servers, fieldsOf(env)),
    ...persons.servers,
  };
  try {
    const { args, renames } = await limit.during(() =>
      written({ files: limit.heard(world.files) }, given, servers, launch),
    );
    const isBare =
      args.length + given.folders.length + Object.keys(given.agents).length ===
        0 &&
      Object.keys(given.settings).every((key) =>
        Object.hasOwn(bare.settings, key),
      );
    if (isBare) return { whole: bare, bare };
    return {
      whole: {
        ...bare,
        args: [
          ...bare.args,
          ...given.folders.flatMap((path) => ["--add-dir", path]),
          ...args,
        ],
        settings: {
          ...settings,
          ...(env === undefined ? {} : { env: { ...fieldsOf(env), ...MODES } }),
        },
        agents: given.agents,
        renames,
      },
      bare,
    };
  } catch (error) {
    if (!(error instanceof FileError || error instanceof TooMuch)) throw error;
    missed(error.message);
    return { whole: bare, bare };
  }
};
