import { within, type World } from "../../../../world/src/index";
import { fieldsOf, listOf, type Fields } from "../../fields";
import { personalHome } from "../../home";
import { inside } from "../../launch-refusals";
import { configAt, parentsOf } from "../../mcp";
import type { ReadsKnownProjects } from "../../project-settings";
import { HOME } from "../launch";
import { placeOf, type Place } from "./place";
import { realOf, under } from "./reading";

export type Persons = {
  readonly folders: ReadonlySet<string>;
  readonly settings: Fields;
  readonly servers: Fields;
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

export const LOOKS_WITHIN_MS = 2_000;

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
