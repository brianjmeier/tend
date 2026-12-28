import { hexOf, type World } from "../../../../world/src/index";
import { fieldsOf, type Fields } from "../../fields";
import { inside } from "../../launch-refusals";
import { parentsOf } from "../../mcp";
import type {
  Brings,
  ProjectRead,
  ProjectUse,
  ProjectWorld,
  ReadsProject,
} from "../../project-settings";
import { heldByGit } from "./below";
import { calledOf, shownOf } from "./card";
import { givenBy, type Given } from "./given";
import { KINDS } from "./kinds";
import type { Finding, Part } from "./part";
import { personsAt, type Persons } from "./persons";
import { settingsRead } from "./settings";
import { placeOf, type Place } from "./place";
import {
  limitFrom,
  readingIn,
  TooMuch,
  whyUnread,
  type Limit,
} from "./reading";

type Asks = Extract<Part, { readonly kind: "asks" }>;

export type Project = {
  readonly place: Place;
  readonly persons: Persons;
  readonly parts: readonly Part[];
  /** Why what the project brings could not be told whole, and null where it was. */
  readonly unread: string | null;
  readonly limit: Limit;
};

const NO_ONE: Persons = {
  folders: new Set(),
  settings: {},
  servers: {},
  off: [],
};

const partsOf = async (
  world: ProjectWorld,
  place: Place,
  persons: Persons,
  limit: Limit,
  stop: AbortSignal,
  keep: (parts: readonly Part[]) => void,
): Promise<void> => {
  const isPersons = (folder: string): boolean => persons.folders.has(folder);
  const reading = readingIn(world.files, [place.root, place.main], limit);
  const finding: Finding = {
    world,
    place,
    reading,
    settings: await settingsRead({ place, isPersons, reading }),
    git: heldByGit(world, place, stop),
    levels: parentsOf(place.cwd).filter(
      (at) => inside(at, place.root) && !isPersons(at),
    ),
    isPersons,
    persons: persons.settings,
  };
  for (const kind of KINDS) keep(await kind(finding));
};

/** Reads all of a project once. What it was still reading when the time was up is left out, and what it had by then stays. */
const readOnce = async (
  given: ProjectWorld,
  cwd: string,
  account: string | null,
): Promise<Project> => {
  const limit = limitFrom(given);
  const world = { ...given, files: limit.heard(given.files) };
  const parts: Part[] = [];
  let place: Place = { cwd, root: cwd, main: cwd, project: cwd };
  let persons = NO_ONE;
  let unread: string | null = null;
  try {
    await limit.during(async (stop) => {
      place = await placeOf(world.files, cwd);
      persons = await personsAt(world, place, account);
      await partsOf(world, place, persons, limit, stop, (found) => {
        if (!stop.aborted) parts.push(...found);
      });
    });
  } catch (error) {
    unread = error instanceof TooMuch ? error.message : whyUnread(error);
  }
  const off = new Set<unknown>([
    ...persons.off,
    ...parts.flatMap((one) =>
      one.kind === "plain" && one.hand.gives === "off" ? [one.hand.server] : [],
    ),
  ]);
  return {
    place,
    persons,
    parts: parts.filter(
      (one) =>
        one.kind !== "asks" ||
        one.hand.gives !== "server" ||
        !off.has(one.hand.name),
    ),
    unread: parts.find((one) => one.kind === "unread")?.why ?? unread,
    limit,
  };
};

const digested = async (
  { crypto }: Pick<World, "crypto">,
  whole: string,
): Promise<string> =>
  hexOf(await crypto.digest(new TextEncoder().encode(whole)));

const bringsOf = async (
  world: ProjectWorld,
  { place, parts, unread }: Project,
): Promise<Brings> => {
  const at = { project: place.project, folder: place.main };
  const asks = parts.filter((one) => one.kind === "asks");
  if (asks.length === 0 && unread === null) return { kind: "none", at };
  const items =
    unread === null
      ? await Promise.all(
          asks.map(async ({ whole, hand }) => ({
            print: await digested(world, JSON.stringify(whole)),
            server: hand.gives === "server" ? hand.name : null,
          })),
        )
      : [{ print: await digested(world, unread), server: null }];
  return {
    kind: "own",
    at,
    called: calledOf(world.env.var("HOME"), place),
    items,
    print: await digested(
      world,
      [...new Set(items.map((one) => one.print))].sort().join(),
    ),
    shown: unread === null ? shownOf(asks) : { kind: "unread", why: unread },
  };
};

// Only this module can tell what else is in a reading.
const READ = new WeakMap<ProjectRead, Project>();

export const readsClaudeProject: ReadsProject = async (
  world,
  { cwd, account },
) => {
  const project = await readOnce(world, cwd, account);
  const read: ProjectRead = {
    brings: await bringsOf(world, project),
    notUsed: project.parts.flatMap((one) =>
      one.kind === "notUsed" ? [one.row] : [],
    ),
    renamed: project.parts.flatMap((one) =>
      one.kind === "renamed" ? [one.renamed] : [],
    ),
  };
  READ.set(read, project);
  return read;
};

export const projectIn = (read: ProjectRead): Project => {
  const project = READ.get(read);
  if (project === undefined)
    throw new Error("a project is taken over only by the program that read it");
  return project;
};

const isTaken = (one: Part, use: ProjectUse): one is Asks =>
  one.kind === "asks" &&
  use.kind === "agreed" &&
  !(one.hand.gives === "server" && use.off.includes(one.hand.name));

/** What needs no word, and what does where the person gave it. */
export const taken = ({ parts, unread }: Project, use: ProjectUse): Given =>
  givenBy(
    parts.flatMap((one) =>
      one.kind === "plain" || (unread === null && isTaken(one, use))
        ? [one.hand]
        : [],
    ),
  );

/** The tool servers and plugins an agent has here, but for those the person has everywhere. */
export const serversHere = (
  read: ProjectRead,
  use: ProjectUse,
): {
  readonly root: string;
  readonly servers: Fields;
  readonly plugins: Fields;
} => {
  const project = projectIn(read);
  const { servers, settings } = taken(project, use);
  return {
    root: project.place.main,
    servers: { ...servers, ...project.persons.servers },
    plugins: fieldsOf(settings.enabledPlugins),
  };
};
