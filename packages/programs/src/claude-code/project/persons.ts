import { within, type World } from "../../../../world/src/index";
import { fieldsOf, listOf, type Fields } from "../../fields";
import { personalHome } from "../../home";
import { inside } from "../../launch-refusals";
import { configAt, parentsOf } from "../../mcp";
import type { ReadsKnownProjects } from "../../project-settings";
import { HOME } from "../launch";
import { placeOf, type Place } from "./place";
import { realOf, under } from "./reading";

/** What is the person's own where an agent works, and never the project's. */
export type Persons = {
  /** The folders whose settings are the person's, though an agent may work in or below them. */
  readonly folders: ReadonlySet<string>;
  /** Their settings for everything. */
  readonly settings: Fields;
  /** The tool servers they set up for this place, which Claude Code no longer finds by itself. */
  readonly servers: Fields;
  /** The tool servers they turned off by name. */
  readonly off: readonly unknown[];
};

export const personsAt = async (
  world: Pick<World, "env" | "files">,
  { cwd, main }: Place,
  account: string | null,
): Promise<Persons> => {
  const { env, files } = world;
  const home = env.var("HOME");
  const person = personalHome(HOME, env);
  const at = async (folder: string | null, name: string): Promise<Fields> =>
    folder === null ? {} : configAt(world, under(folder, name));
  const own = await Promise.all(
    [person?.primary ?? null, home === null ? null : under(home, HOME.under)]
      .filter((path) => path !== null)
      .map((path) => realOf(files, path)),
  );
  const folders = new Set<string>();
  for (const folder of [...parentsOf(cwd), main])
    if (own.includes(await realOf(files, under(folder, ".claude"))))
      folders.add(folder);
  const settings = await at(person?.primary ?? null, "settings.json");
  const said = await Promise.all(
    [account, person?.top ?? null].map(async (top) =>
      fieldsOf(fieldsOf((await at(top, ".claude.json")).projects)[main]),
    ),
  );
  const inHome =
    home !== null && inside(cwd, await realOf(files, home))
      ? await at(home, ".mcp.json")
      : {};
  return {
    folders,
    settings,
    servers: Object.assign(
      {},
      ...[inHome, ...said].map((one) => fieldsOf(one.mcpServers)),
    ),
    off: [settings, ...said].flatMap((one) =>
      listOf(one.disabledMcpjsonServers),
    ),
  };
};

/** How long all of the person's projects together may take to be found. One that takes longer is asked about when it is used. */
export const LOOKS_WITHIN_MS = 2_000;

/** The projects the person trusts in Claude Code, or approved tool servers of, as it says now. */
export const claudeKnownProjects: ReadsKnownProjects = async (world) => {
  const person = personalHome(HOME, world.env);
  if (person === null) return [];
  const { projects } = await configAt(world, under(person.top, ".claude.json"));
  const everywhere = await configAt(
    world,
    under(person.primary, "settings.json"),
  );
  const known = Object.entries(fieldsOf(projects))
    .map(([folder, one]) => {
      const said = [everywhere, fieldsOf(one)];
      const servers = said.some((it) => it.enableAllProjectMcpServers === true)
        ? null
        : said
            .flatMap((it) => listOf(it.enabledMcpjsonServers))
            .filter((name) => typeof name === "string");
      return {
        folder,
        isTrusted: said[1]!.hasTrustDialogAccepted === true,
        servers,
      };
    })
    .filter(
      ({ isTrusted, servers }) =>
        isTrusted || servers === null || servers.length > 0,
    );
  const found = await Promise.all(
    known.map((one) =>
      within(
        world.clock,
        LOOKS_WITHIN_MS,
        placeOf(world.files, one.folder).then(
          ({ project }) => [{ ...one, project }],
          () => [],
        ),
        () => [],
      ),
    ),
  );
  return found.flat();
};
