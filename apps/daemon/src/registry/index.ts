import {
  closest,
  componentId,
  CORE_SOURCES,
  GARDENER,
  isRecord,
  componentRefusal,
  offeredFirstIn,
  parseTemplate,
  roleNameOf,
  pluginsLockOf,
  PLUGINS_LOCK,
  TEND_JOB_IDS,
  undeclaredTopicName,
  tendJobListed,
  writtenForWords,
  type Catalogue,
  type FolderNames,
  type JobId,
  type ListedJob,
  type Region,
  type RoleId,
  type RoleInfo,
  type Skill,
  type SourceCatalogue,
} from "../../../../packages/protocol/src/index";
import {
  expandToJsonSchema,
  type ToolJsonSchema,
} from "../../../../packages/tend/src/tool-schema";
import {
  shownWorksIn,
  skillOf,
  type Role,
} from "../../../../packages/tend/src/role";
import type { Tool } from "../../../../packages/tend/src/tool";
import {
  isUnder,
  type SettingDecl,
} from "../../../../packages/tend/src/declare";
import {
  startersOf,
  type Toolkit,
} from "../../../../packages/tend/src/toolkit";
import {
  derivedClash,
  isDerived,
  withDerived,
} from "../../../../packages/tend/src/derived";
import {
  baseCarryWords,
  basePickRefusal,
  holdingBase,
} from "../../../../packages/tend/src/helpers";
import {
  baseFor,
  neededAtStart,
  roleHeld,
  toolOfCall,
  toolsHeld,
  type Held as Holds,
  type Holding,
} from "../../../../packages/tend/src/holding";
import {
  boardRefusal,
  componentCatalogue,
  toolkitSources,
} from "../../../../packages/tend/src/starts";
import {
  toolkitOf,
  type CallName,
  type ToolkitId,
} from "../../../../packages/tend/src/ids";
import { onlyToolkitsWords } from "../../../../packages/tend/src/tool";
import type { RosterEntry } from "../../../../packages/tend/src/ports";
import {
  FileError,
  thrownWords,
  type Files,
} from "../../../../packages/world/src/index";
import { goneToolWords, unknownCallWords } from "../settings/old-calls";
import { SDK_INTERFACE } from "../../../../packages/tend/src/version";
import { JOB_SKILLS } from "../settings/job-skills";
import { SETTINGS_ROLE, TEND_PLANTS } from "../tendies/kept";

export type Load = (path: string) => Promise<unknown>;

export type Listed = {
  readonly call: CallName;
  readonly target: string | null;
  readonly mcp: string;
  readonly says: string;
  readonly input: ToolJsonSchema;
  readonly upfront: boolean;
};

export type Registry = {
  role(id: RoleId): Role | null;
  roles(): readonly RoleInfo[];
  toolkit(id: ToolkitId): Toolkit | null;
  toolkits(): readonly Toolkit[];
  tool(call: CallName): Tool | null;
  listing(role: RoleId): readonly Listed[];
  supervising(): readonly Toolkit[];
};

const heldToolkits = (code: Registry, role: RoleId): readonly ToolkitId[] => {
  const worn = code.role(role);
  return worn === null ? [] : [...worn.tools.map(toolkitOf), ...worn.carries];
};

const isEmpty = (tools: object): boolean => Object.keys(tools).length === 0;

/** Base toolkits that have no tool a role could pick. Every Tendy holds them all the same. */
export const heldByAll = (
  code: Pick<Registry, "toolkits">,
): readonly ToolkitId[] =>
  code
    .toolkits()
    .filter(({ base, tools }) => base === true && isEmpty(tools))
    .map((toolkit) => toolkit.id);

const pickedCache = new WeakMap<Registry, readonly ToolkitId[]>();

export const toolkitsPicked = (code: Registry): readonly ToolkitId[] => {
  const cached = pickedCache.get(code);
  if (cached !== undefined) return cached;
  const picked = [
    ...new Set([
      ...heldByAll(code),
      ...code.roles().flatMap((info) => heldToolkits(code, info.id)),
      ...code.supervising().map((toolkit) => toolkit.id),
    ]),
  ];
  pickedCache.set(code, picked);
  return picked;
};

export const toolkitsInUse = (
  code: Registry,
  holding: Holding,
  entries: readonly RosterEntry[],
): readonly ToolkitId[] => [
  ...new Set([
    ...toolkitsPicked(code),
    ...entries.flatMap((entry) => holding.holds(entry).toolkits),
  ]),
];

export const listedOf = (held: Holds): readonly Listed[] => {
  const needed = neededAtStart(held);
  return toolsHeld(held).map(({ call, tool }) => ({
    call,
    target: null,
    mcp: mcpName(call),
    says: tool.says,
    input: expandToJsonSchema(tool.input),
    upfront: needed.has(call),
  }));
};

export type FolderCame = {
  readonly names: FolderNames;
  readonly toolkits: readonly ToolkitId[];
  readonly notes: readonly string[];
};

export type CameFrom = (folder: string) => FolderCame;

export type EntryRefused = {
  readonly entry: string;
  readonly name: string;
  readonly why: string;
  readonly needs: string | null;
};

export type Loaded =
  | {
      readonly kind: "loaded";
      readonly registry: Registry;
      readonly from: CameFrom;
      readonly refused: readonly EntryRefused[];
    }
  | { readonly kind: "refused"; readonly why: string };

export const mcpName = (name: string): string => name.replaceAll(".", "_");

const CODE = /\.ts$/;
const TEST = /\.test\.ts$/;

type Shape<T> = {
  readonly what: "toolkit" | "role";
  readonly maker: string;
  readonly is: (value: unknown) => value is T;
  readonly refusal: (value: T) => string | null;
};

const refusesNone = (): null => null;

const TOOLKIT: Shape<Toolkit> = {
  what: "toolkit",
  maker: "defineToolkit",
  is: (value): value is Toolkit =>
    isRecord(value) &&
    typeof value.id === "string" &&
    isRecord(value.tools) &&
    Array.isArray(value.listens) &&
    "supervises" in value,
  refusal: (toolkit) =>
    typeof toolkit.name === "string" && toolkit.name.trim() !== ""
      ? null
      : `default-exports the toolkit ${toolkit.id} with no name: give defineToolkit the toolkit's name in the words a person reads, as name: "Pull requests"`,
};

const ROLE: Shape<Role> = {
  what: "role",
  maker: "defineRole",
  is: (value): value is Role =>
    isRecord(value) &&
    typeof value.id === "string" &&
    Array.isArray(value.tools) &&
    Array.isArray(value.listens),
  refusal: refusesNone,
};

class Refused extends Error {}

class Thrown extends Error {}

const listed = async (
  files: Files,
  folder: string,
): Promise<readonly string[]> => {
  try {
    return await files.list(folder);
  } catch (error) {
    if (error instanceof FileError && error.kind === "missing")
      throw new Refused(
        `${folder} does not exist: the code folder holds toolkits/ and roles/`,
      );
    throw error;
  }
};

const entryAt = async (files: Files, path: string): Promise<string | null> => {
  if (TEST.test(path)) return null;
  if (CODE.test(path)) return path;
  const index = `${path}/index.ts`;
  const holds =
    (await files.kind(path)).kind === "folder" &&
    (await files.kind(index)).kind === "file";
  return holds ? index : null;
};

const sources = async (
  files: Files,
  folder: string,
): Promise<readonly string[]> => {
  const found = await Promise.all(
    (await listed(files, folder)).map((path) => entryAt(files, path)),
  );
  return found.filter((path) => path !== null);
};

export type Folder = {
  readonly kind: "shipped" | "yours";
  readonly path: string;
};

export const foldersOf = (paths: readonly string[]): readonly Folder[] =>
  paths.map((path, at) => ({ kind: at === 0 ? "shipped" : "yours", path }));

type Layout = {
  readonly code: string;
  readonly toolkits: string | null;
  readonly roles: string | null;
};

const toolkitsOf = async (files: Files, code: string): Promise<string> => {
  const folder = `${code}/toolkits`;
  const before = `${code}/tools`;
  if (
    (await files.kind(folder)).kind === "missing" &&
    (await files.kind(before)).kind === "folder"
  )
    throw new Refused(
      `${before} is named toolkits now: rename the folder to ${folder}`,
    );
  return folder;
};

const there = async (files: Files, folder: string): Promise<string | null> =>
  (await files.kind(folder)).kind === "folder" ? folder : null;

const layoutOf = async (files: Files, folder: Folder): Promise<Layout> => {
  const toolkits = await toolkitsOf(files, folder.path);
  if (folder.kind === "shipped")
    return { code: folder.path, toolkits, roles: `${folder.path}/roles` };
  if ((await files.kind(folder.path)).kind === "missing")
    throw new Refused(
      `${folder.path} does not exist: your folder holds toolkits/, roles/ or both`,
    );
  const layout = {
    code: folder.path,
    toolkits: await there(files, toolkits),
    roles: await there(files, `${folder.path}/roles`),
  };
  if (layout.toolkits === null && layout.roles === null)
    throw new Refused(
      `${folder.path} holds neither toolkits/ nor roles/ yet, so Tend loads nothing from it: install a plugin into it, or make toolkits/ or roles/ in it`,
    );
  return layout;
};

export const holdsCode = async (files: Files, path: string): Promise<boolean> =>
  (await there(files, `${path}/toolkits`)) !== null ||
  (await there(files, `${path}/roles`)) !== null;

const sourcesIn = async (
  files: Files,
  folder: string | null,
): Promise<readonly string[]> =>
  folder === null ? [] : sources(files, folder);

export const entries = async (
  files: Files,
  folder: Folder,
): Promise<readonly string[]> => {
  const layout = await layoutOf(files, folder);
  return [
    ...(await sourcesIn(files, layout.toolkits)),
    ...(await sourcesIn(files, layout.roles)),
  ];
};

type Entry = {
  readonly code: string;
  readonly path: string;
  readonly yours: boolean;
};

type Found<T> = Entry & { readonly value: T };

type Held = {
  readonly code: string;
  readonly at: string | null;
  readonly yours: boolean;
};

export const entryName = (code: string, path: string): string =>
  path.slice(code.length + 1).replace(/\/index\.ts$/, "");

type Refusal = {
  readonly entry: Entry;
  readonly why: string;
  readonly id: string | null;
  readonly needs: string | null;
};

type Tried<T> =
  | { readonly kind: "found"; readonly found: Found<T> }
  | { readonly kind: "refused"; readonly refusal: Refusal };

const refusedAs = <T>(
  entry: Entry,
  why: string,
  id: string | null,
): Tried<T> => {
  if (!entry.yours) throw new Refused(`${entry.path} ${why}`);
  return { kind: "refused", refusal: { entry, why, id, needs: null } };
};

const tried = async <T extends { readonly id: string }>(
  load: Load,
  entry: Entry,
  shape: Shape<T>,
  newer: Newer,
): Promise<Tried<T>> => {
  const written = newer.get(entry.path);
  if (written !== undefined) return refusedAs(entry, written, null);
  const module = entry.yours
    ? await load(entry.path).catch(
        (error: unknown) => new Thrown(thrownWords(error)),
      )
    : await load(entry.path);
  if (module instanceof Thrown) return refusedAs(entry, module.message, null);
  const value = isRecord(module) ? module.default : null;
  if (!shape.is(value))
    return refusedAs(
      entry,
      `does not default-export a ${shape.what} made by ${shape.maker}`,
      null,
    );
  const refused = shape.refusal(value);
  if (refused !== null) return refusedAs(entry, refused, value.id);
  return { kind: "found", found: { ...entry, value } };
};

const named = (entries: readonly Entry[]): string => {
  const names = entries.map((entry) => entryName(entry.code, entry.path));
  return names.length === 1
    ? names[0]!
    : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
};

type Placed<T> = {
  readonly found: Map<string, Found<T>>;
  readonly refused: readonly Refusal[];
};

const placed = <T extends { readonly id: string }>(
  all: readonly Found<T>[],
  what: string,
  provided: ReadonlySet<string>,
): Placed<T> => {
  const groups = new Map<string, Found<T>[]>();
  for (const one of all)
    groups.set(one.value.id, [...(groups.get(one.value.id) ?? []), one]);
  const found = new Map<string, Found<T>>();
  const refused: Refusal[] = [];
  for (const [id, group] of groups) {
    const shipped = group.filter((one) => !one.yours);
    const yours = group.filter((one) => one.yours);
    if (shipped.length > 1)
      throw new Refused(
        `${shipped[0]!.path} and ${shipped[1]!.path} are both the ${what} ${id}`,
      );
    const why = clashWords(
      id,
      what,
      shipped.length === 1,
      provided.has(id),
      yours,
    );
    if (shipped.length === 1) found.set(id, shipped[0]!);
    if (shipped.length === 0 && why === null) found.set(id, yours[0]!);
    if (why !== null)
      refused.push(...yours.map((entry) => ({ entry, why, id, needs: null })));
  }
  return { found, refused };
};

const clashWords = (
  id: string,
  what: string,
  shipped: boolean,
  provided: boolean,
  yours: readonly Entry[],
): string | null => {
  if (yours.length === 0) return null;
  if (shipped)
    return `has the id ${id}, as a ${what} of Tend's own does: give it an id of its own`;
  if (provided)
    return `has the id ${id}, as a ${what} the daemon provides does: give it an id of its own`;
  if (yours.length === 1) return null;
  return `${named(yours)} ${yours.length === 2 ? "both" : "all"} have the id ${id}: give each an id of its own`;
};

type Newer = ReadonlyMap<string, string>;

type Locked = { readonly newer: Newer; readonly refused: readonly Refusal[] };

const lockedIn = async (
  files: Files,
  layout: Layout & { readonly yours: boolean },
): Promise<Locked> => {
  const path = `${layout.code}/${PLUGINS_LOCK}`;
  if (!layout.yours || (await files.kind(path)).kind !== "file")
    return { newer: new Map(), refused: [] };
  const read = pluginsLockOf(new TextDecoder().decode(await files.read(path)));
  if (read.kind === "refused")
    return {
      newer: new Map(),
      refused: [
        {
          entry: { code: layout.code, path, yours: true },
          why: read.why.slice(PLUGINS_LOCK.length).replace(/^[ .]/, ""),
          id: null,
          needs: null,
        },
      ],
    };
  const newer = read.value.plugins.flatMap((line) => {
    const why = writtenForWords(line.writtenFor, SDK_INTERFACE);
    return why === null
      ? []
      : line.files.map((file) => [`${layout.code}/${file}`, why] as const);
  });
  return { newer: new Map(newer), refused: [] };
};

const loadedAll = async <T extends { readonly id: string }>(
  files: Files,
  load: Load,
  folders: readonly Held[],
  shape: Shape<T>,
  newer: Newer,
): Promise<{
  readonly found: readonly Found<T>[];
  readonly refused: readonly Refusal[];
}> => {
  const found: Found<T>[] = [];
  const refused: Refusal[] = [];
  for (const { code, at, yours } of folders) {
    for (const path of await sourcesIn(files, at)) {
      const one = await tried(load, { code, path, yours }, shape, newer);
      if (one.kind === "found") found.push(one.found);
      if (one.kind === "refused") refused.push(one.refusal);
    }
  }
  return { found, refused };
};

const filesUnder = async (
  files: Files,
  path: string,
): Promise<readonly string[]> => {
  const kind = (await files.kind(path)).kind;
  if (kind === "file") return [path];
  if (kind !== "folder") return [];
  return (
    await Promise.all(
      (await files.list(path)).map((one) => filesUnder(files, one)),
    )
  ).flat();
};

const textOf = async (files: Files, path: string): Promise<string> =>
  new TextDecoder().decode(await files.read(path));

const shippedTexts = async (
  files: Files,
  layouts: readonly (Layout & { readonly yours: boolean })[],
): Promise<ReadonlyMap<string, string>> => {
  if (!layouts.some((layout) => layout.yours)) return new Map();
  const shipped = layouts.filter((layout) => !layout.yours);
  const paths = (
    await Promise.all(
      shipped.flatMap((layout) =>
        [layout.toolkits, layout.roles].flatMap((folder) =>
          folder === null
            ? []
            : [
                filesUnder(files, folder).then((found) =>
                  found.map((path) => ({ code: layout.code, path })),
                ),
              ],
        ),
      ),
    )
  ).flat();
  const texts = await Promise.all(
    paths.map(
      async (one) =>
        [
          await textOf(files, one.path),
          one.path.slice(one.code.length + 1),
        ] as const,
    ),
  );
  return new Map(texts.filter(([text]) => text.trim() !== ""));
};

const copiedIn = async <T>(
  files: Files,
  found: readonly Found<T>[],
  shipped: ReadonlyMap<string, string>,
): Promise<readonly Refusal[]> => {
  const refused = await Promise.all(
    found
      .filter((one) => one.yours)
      .map(async (one): Promise<readonly Refusal[]> => {
        const held = await filesUnder(
          files,
          one.path.endsWith("/index.ts")
            ? one.path.slice(0, -"/index.ts".length)
            : one.path,
        );
        for (const path of [...held].sort()) {
          const copied = shipped.get(await textOf(files, path));
          if (copied !== undefined)
            return [
              {
                entry: one,
                why: `holds ${path.slice(one.code.length + 1)}, a copy of Tend's ${copied}: Tend ships it, so load Tend's by name and keep only your settings and skills here`,
                id: null,
                needs: null,
              },
            ];
        }
        return [];
      }),
  );
  return refused.flat();
};

const withoutCopies = <T>(
  found: readonly Found<T>[],
  copies: readonly Refusal[],
): readonly Found<T>[] =>
  found.filter((one) => !copies.some((copy) => copy.entry.path === one.path));

const noGardener = (layouts: readonly Layout[]): string => {
  const folders = layouts.flatMap((layout) =>
    layout.roles === null ? [] : [layout.roles],
  );
  return `${folders.join(" and ")} ${folders.length === 1 ? "holds" : "hold"} no ${GARDENER}: Home's Tendy wears it`;
};

const idsFrom = <T extends { readonly id: string }>(
  found: ReadonlyMap<string, Found<T>>,
  code: string,
): readonly T["id"][] =>
  [...found.values()]
    .filter((one) => one.code === code)
    .map((one) => one.value.id)
    .sort();

const namesFrom = (
  found: ReadonlyMap<string, Found<Toolkit>>,
  code: string,
): readonly string[] =>
  [...found.values()]
    .filter((one) => one.code === code)
    .map((one) => one.value.name)
    .sort();

const valuesOf = <T>(found: ReadonlyMap<string, Found<T>>): Map<string, T> =>
  new Map([...found].map(([id, one]) => [id, one.value]));

const byId = (a: Role, b: Role): number => a.id.localeCompare(b.id);

const roleInfos = (
  roles: ReadonlyMap<string, Role>,
  toolkits: ReadonlyMap<string, Toolkit>,
  yours: ReadonlySet<string>,
): readonly RoleInfo[] => {
  const all = [...roles.values()];
  const ordered = [
    ...all.filter((role) => !yours.has(role.id)).sort(byId),
    ...all.filter((role) => yours.has(role.id)).sort(byId),
  ];
  const wearable = (role: RoleId): boolean =>
    startersOf(toolkits.values(), role).length === 0 &&
    !TEND_PLANTS.includes(role);
  return ordered.map((role): RoleInfo => ({
    id: role.id,
    name: roleNameOf(role.id),
    palette: role.palette,
    offeredFirst: role.offeredFirst,
    pickable: wearable(role.id),
    worksIn: shownWorksIn(role.worksIn),
  }));
};

const offeredFirstNotes = (
  infos: readonly RoleInfo[],
  found: ReadonlyMap<string, Found<Role>>,
  code: string,
): readonly string[] => {
  const saying = offeredFirstIn(infos);
  const heldHere = (role: RoleInfo): boolean => {
    const one = found.get(role.id);
    return one !== undefined && one.yours && one.code === code;
  };
  if (saying.length < 2 || !saying.some(heldHere)) return [];
  return [
    `${new Intl.ListFormat("en-GB", { type: "conjunction" }).format(saying.map((role) => role.name))} ${saying.length === 2 ? "both" : "all"} say New Tendy offers them first, and only one role can be offered first: New Tendy asks you to choose a role until one of them stops saying so`,
  ];
};

export type JobsHeld = {
  readonly jobs: ReadonlyMap<JobId, ListedJob>;
  readonly skills: ReadonlyMap<JobId, Skill>;
  readonly taken: readonly {
    readonly toolkit: ToolkitId;
    readonly words: string;
  }[];
};

type JobHeld = {
  readonly job: ListedJob;
  readonly skill: Skill;
  readonly by: string;
};

const TEND_HELD: readonly JobHeld[] = TEND_JOB_IDS.map((job) => ({
  job: tendJobListed(job),
  skill: skillOf(JOB_SKILLS[job], `${SETTINGS_ROLE} ${job}`, (field, why) => {
    throw new Error(`${field} ${why}`);
  }),
  by: "Tend",
}));

const jobsHeldCache = new WeakMap<readonly Toolkit[], JobsHeld>();

export const jobsHeld = (toolkits: readonly Toolkit[]): JobsHeld => {
  const known = jobsHeldCache.get(toolkits);
  if (known !== undefined) return known;
  const held = new Map<JobId, JobHeld>(
    TEND_HELD.map((one) => [one.job.id, one]),
  );
  const declared = toolkits
    .flatMap((toolkit) => toolkit.jobs.map((job) => ({ toolkit, job })))
    .sort(
      (a, b) =>
        Number(!isUnder(a.toolkit.id, a.job.id)) -
          Number(!isUnder(b.toolkit.id, b.job.id)) ||
        a.toolkit.id.localeCompare(b.toolkit.id),
    );
  const taken: { readonly toolkit: ToolkitId; readonly words: string }[] = [];
  for (const { toolkit, job } of declared) {
    const by = `${toolkit.name} (${toolkit.id})`;
    const holder = held.get(job.id);
    if (holder === undefined)
      held.set(job.id, {
        job: { id: job.id, name: job.name },
        skill: job.skill,
        by,
      });
    else
      taken.push({
        toolkit: toolkit.id,
        words: `${by} declares the job ${job.id}, which ${holder.by} already declares: a job has one owner, so this declaration of it is not taken`,
      });
  }
  const result: JobsHeld = {
    jobs: new Map([...held].map(([id, one]) => [id, one.job])),
    skills: new Map([...held].map(([id, one]) => [id, one.skill])),
    taken,
  };
  jobsHeldCache.set(toolkits, result);
  return result;
};

const unheldWords = (
  jobs: ReadonlyMap<JobId, ListedJob>,
  owner: string,
  settings: readonly SettingDecl[],
): readonly string[] =>
  settings
    .filter((setting) => !jobs.has(setting.job))
    .map(
      (setting) =>
        `${setting.id} of ${owner} names the job ${setting.job}, which no loaded toolkit declares: it is listed under ${undeclaredTopicName(setting)} until a toolkit that declares ${setting.job} loads`,
    );

const keeperClashWords = (
  toolkit: Toolkit,
  held: JobsHeld,
  keeperHolds: (skill: string) => string | null,
): readonly string[] =>
  toolkit.jobs.flatMap((job) => {
    const holder = keeperHolds(job.skill.name);
    return held.skills.get(job.id) !== job.skill || holder === null
      ? []
      : [
          `${job.name} (${job.id}), a job of ${toolkit.name} (${toolkit.id}), gives its Tendy the skill ${job.skill.name}, which the gardens Tend keeps for Settings already hold from ${holder}: they keep that one, so give the job's skill another name for its Tendy to get it`,
        ];
  });

const keeperHoldsIn =
  (code: Registry) =>
  (skill: string): string | null => {
    const role = code.role(SETTINGS_ROLE);
    if (role === null) return null;
    if (role.skills.some((one) => one.name === skill)) return "their role";
    const toolkit = roleHeld(code, SETTINGS_ROLE)
      .toolkits.map((id) => code.toolkit(id))
      .find(
        (one) =>
          one !== null &&
          [...one.skills, ...one.toolSkills.map((ts) => ts.skill)].some(
            (one) => one.name === skill,
          ),
      );
    return toolkit === undefined || toolkit === null
      ? null
      : `${toolkit.name} (${toolkit.id})`;
  };

const jobNotes = (
  held: JobsHeld,
  toolkits: ReadonlyMap<string, Found<Toolkit>>,
  roles: ReadonlyMap<string, Found<Role>>,
  infos: readonly RoleInfo[],
  code: string,
  keeperHolds: (skill: string) => string | null,
): readonly string[] => {
  const here = <T>(found: ReadonlyMap<string, Found<T>>, id: string) =>
    found.get(id)?.code === code;
  const ours = [...toolkits.values()]
    .filter((one) => one.code === code)
    .sort((a, b) => a.value.id.localeCompare(b.value.id));
  return [
    ...held.taken
      .filter((one) => here(toolkits, one.toolkit))
      .map((one) => one.words),
    ...ours.flatMap((one) => keeperClashWords(one.value, held, keeperHolds)),
    ...ours.flatMap((one) =>
      unheldWords(held.jobs, one.value.name, one.value.settings),
    ),
    ...infos
      .filter((info) => here(roles, info.id))
      .sort((a, b) => a.id.localeCompare(b.id))
      .flatMap((info) =>
        unheldWords(held.jobs, info.name, roles.get(info.id)!.value.settings),
      ),
  ];
};

const withProvided = (
  found: ReadonlyMap<string, Found<Toolkit>>,
  provided: readonly Toolkit[],
): Map<string, Toolkit> => {
  const toolkits = valuesOf(found);
  for (const toolkit of provided) {
    const clash = found.get(toolkit.id);
    if (clash !== undefined && (clash.yours || !isDerived(toolkit)))
      throw new Refused(
        `${clash.path} is the toolkit ${toolkit.id}, and the daemon provides a toolkit ${toolkit.id} of its own: rename the one in ${clash.path}`,
      );
    const held = toolkits.get(toolkit.id);
    const derived = held === undefined ? null : derivedClash(held, toolkit);
    if (derived !== null) throw new Refused(derived);
    toolkits.set(
      toolkit.id,
      held === undefined ? toolkit : withDerived(held, toolkit),
    );
  }
  return toolkits;
};

type GonePick = { readonly code: string; readonly words: string };

/** The roles of the person's folders without the tools a release took away, and what is said of each, so the rest of such a role still works. A shipped role that names one is a mistake of ours, and is refused. */
const withoutGoneTools = (
  roles: ReadonlyMap<string, Found<Role>>,
): {
  readonly roles: ReadonlyMap<string, Found<Role>>;
  readonly gone: readonly GonePick[];
} => {
  const gone: GonePick[] = [];
  const kept = [...roles].map(([id, one]): readonly [string, Found<Role>] => {
    if (!one.yours) return [id, one];
    const tools = one.value.tools.filter((call) => {
      const instead = goneToolWords(call);
      if (instead !== null)
        gone.push({
          code: one.code,
          words: `${one.value.id} picks ${call}, which Tend no longer has, so it works without it: ${instead}`,
        });
      return instead === null;
    });
    return [id, { ...one, value: { ...one.value, tools } }];
  });
  return { roles: new Map(kept), gone };
};

type Missing = (id: string) => string | null;

type Said = { readonly why: string; readonly needs: string | null };

const own = (why: string): Said => ({ why, needs: null });

const saidOf = (
  missing: Missing,
  id: string,
  says: string,
  otherwise: string,
): Said => {
  const holder = missing(id);
  return holder === null
    ? own(`${says}${otherwise}`)
    : {
        why: `${says}, and ${holder}, which holds it, is refused`,
        needs: holder,
      };
};

const carryRefusal = (
  toolkits: ReadonlyMap<string, Toolkit>,
  missing: Missing,
  role: Role,
  id: ToolkitId,
): readonly Said[] => {
  const carried = toolkits.get(id);
  if (carried === undefined)
    return [
      saidOf(
        missing,
        id,
        `${role.id} carries ${id}`,
        `, which no toolkit is: the closest is ${closest(id, toolkits.keys()).join(", ")}`,
      ),
    ];
  return baseFor(role, carried) === false
    ? []
    : [own(baseCarryWords(role.id, carried))];
};

const toolkitsIn = (toolkits: ReadonlyMap<string, Toolkit>) => ({
  toolkit: (id: ToolkitId): Toolkit | null => toolkits.get(id) ?? null,
});

const PICKS_REFUSED = [
  "of a base toolkit",
  "in no toolkit",
  "called only by toolkits",
] as const;

type PickRefusal = Said & {
  readonly because: (typeof PICKS_REFUSED)[number];
};

const pickRefusal = (
  toolkits: ReadonlyMap<string, Toolkit>,
  missing: Missing,
  role: Role,
  call: CallName,
): PickRefusal | null => {
  const id = toolkitOf(call);
  const ofBase =
    goneToolWords(call) !== null
      ? null
      : basePickRefusal(role, call, toolkits.get(id));
  if (ofBase !== null) return { because: "of a base toolkit", ...own(ofBase) };
  const tool = toolOfCall(toolkitsIn(toolkits), call);
  if (tool === null)
    return {
      because: "in no toolkit",
      ...saidOf(
        missing,
        id,
        `${role.id} picks ${call}`,
        unknownCallWords(call, ", which no toolkit has"),
      ),
    };
  return tool.calledBy === "anyone"
    ? null
    : {
        because: "called only by toolkits",
        ...own(`${role.id} picks ${call}, and ${onlyToolkitsWords(call)}`),
      };
};

const catalogues = new WeakMap<readonly Toolkit[], Catalogue>();

export const loadedCatalogue = (toolkits: Iterable<Toolkit>): Catalogue => {
  if (Array.isArray(toolkits)) {
    const kept = catalogues.get(toolkits);
    if (kept !== undefined) return kept;
    const built = {
      sources: loadedSources(toolkits),
      components: componentCatalogue(toolkits),
    };
    catalogues.set(toolkits, built);
    return built;
  }
  const all = [...toolkits];
  return { sources: loadedSources(all), components: componentCatalogue(all) };
};

const loadedSources = (toolkits: Iterable<Toolkit>): SourceCatalogue => ({
  ...toolkitSources(toolkits),
  ...CORE_SOURCES,
});

const boundName = (region: Region): string | null => {
  const written = region as unknown as Record<string, unknown>;
  return isRecord(written.source) && typeof written.source.name === "string"
    ? written.source.name
    : null;
};

const componentRefusals = (
  toolkit: Toolkit,
  catalogue: Catalogue,
): readonly string[] =>
  Object.keys(toolkit.components).flatMap((name) => {
    const id = componentId(toolkit.id, name);
    const regions = toolkit.components[name]!.regions;
    const unbound = regions.flatMap((region) => {
      const bound = boundName(region);
      return bound === null || Object.hasOwn(catalogue.sources, bound)
        ? []
        : [
            `the component ${id} binds ${bound} in its region "${region.id}", which no loaded toolkit publishes: the closest are ${closest(bound, Object.keys(catalogue.sources)).join(", ")}`,
          ];
    });
    if (unbound.length > 0) return unbound;
    const parsed = parseTemplate({ id, regions }, catalogue, "component");
    if (parsed.kind === "refused")
      return [`the component ${id} is no board: ${parsed.reasons.join(" ")}`];
    const refusal = componentRefusal(catalogue.components, id);
    return refusal === null ? [] : [refusal];
  });

const redefinedBefore = (
  toolkit: Toolkit,
  toolkits: readonly Toolkit[],
): readonly string[] => {
  const { redefines } = toolkit;
  if (redefines === null) return [];
  const first = toolkits.find(
    (one) => one.redefines !== null && one.redefines.host === redefines.host,
  );
  return first === undefined || first.id === toolkit.id
    ? []
    : [
        `${toolkit.id} redefines the MCP server at ${redefines.host}, which ${first.id} already redefines: one toolkit redefines a server`,
      ];
};

type Problem = {
  readonly entry: Entry;
  readonly why: string;
  readonly needs: string | null;
};

type Checked = {
  readonly toolkits: ReadonlyMap<string, Found<Toolkit>>;
  readonly roles: ReadonlyMap<string, Found<Role>>;
};

const problemsOf = (
  checked: Checked,
  provided: readonly Toolkit[],
  refused: Missing,
): readonly Problem[] => {
  const toolkits = withProvided(checked.toolkits, provided);
  const missing: Missing = (id) => (toolkits.has(id) ? null : refused(id));
  const roles = [...checked.roles.values()];
  const at = (entry: Entry, said: readonly Said[]): readonly Problem[] =>
    said.map((one) => ({ entry, ...one }));
  const catalogue = loadedCatalogue(toolkits.values());
  const provider = (id: string): Entry =>
    checked.toolkits.get(id) ?? {
      code: "",
      path: `the toolkit ${id} the daemon provides`,
      yours: false,
    };
  const picks = roles.flatMap((one) =>
    one.value.tools.flatMap((call) => {
      const refusal = pickRefusal(toolkits, missing, one.value, call);
      return refusal === null ? [] : [{ entry: one, ...refusal }];
    }),
  );
  const declared = componentCatalogue(toolkits.values());
  const stages: readonly (() => readonly Problem[])[] = [
    () =>
      [...toolkits.values()].flatMap((toolkit) =>
        at(
          provider(toolkit.id),
          componentRefusals(toolkit, catalogue).map(own),
        ),
      ),
    () =>
      [...toolkits.values()].flatMap((toolkit) =>
        at(
          provider(toolkit.id),
          redefinedBefore(toolkit, [...toolkits.values()]).map(own),
        ),
      ),
    ...PICKS_REFUSED.map(
      (because) => () => picks.filter((one) => one.because === because),
    ),
    () =>
      roles.flatMap((one) =>
        at(
          one,
          one.value.carries.flatMap((id) =>
            carryRefusal(toolkits, missing, one.value, id),
          ),
        ),
      ),
    () =>
      roles.flatMap((one) =>
        at(
          one,
          [boardRefusal(one.value, declared)]
            .filter((why) => why !== null)
            .map(own),
        ),
      ),
  ];
  return (
    stages.map((stage) => stage()).find((problems) => problems.length > 0) ?? []
  );
};

const shippedProblem = (problems: readonly Problem[]): Refused | null => {
  const shipped = problems.filter((one) => !one.entry.yours);
  return shipped.length === 0
    ? null
    : new Refused(
        shipped.map((one) => `${one.entry.path}: ${one.why}`).join("; "),
      );
};

const without = <T>(
  found: ReadonlyMap<string, Found<T>>,
  refused: ReadonlySet<string>,
): Map<string, Found<T>> =>
  new Map([...found].filter(([, one]) => !refused.has(one.path)));

const baseName = (entry: Entry): string =>
  entryName(entry.code, entry.path).split("/").at(-1)!.replace(CODE, "");

const missingIn =
  (refused: readonly Refusal[]): Missing =>
  (id) => {
    const holder = refused.find(
      (one) =>
        one.entry.path.startsWith(`${one.entry.code}/toolkits/`) &&
        (one.id ?? baseName(one.entry)) === id,
    );
    return holder === undefined
      ? null
      : entryName(holder.entry.code, holder.entry.path);
  };

const checkedOf = (
  start: Checked,
  earlier: readonly Refusal[],
  provided: readonly Toolkit[],
): { readonly checked: Checked; readonly refused: readonly Refusal[] } => {
  let checked = start;
  let refused = earlier;
  let problems = problemsOf(checked, provided, missingIn(refused));
  while (problems.length > 0) {
    const shipped = shippedProblem(problems);
    if (shipped !== null) throw shipped;
    const paths = new Set(problems.map((one) => one.entry.path));
    const ids = new Map(
      [...checked.toolkits.values(), ...checked.roles.values()].map(
        (one) => [one.path, one.value.id] as const,
      ),
    );
    refused = [
      ...refused,
      ...problems.map((one) => ({
        entry: one.entry,
        why: one.why,
        id: ids.get(one.entry.path) ?? null,
        needs: one.needs,
      })),
    ];
    checked = {
      toolkits: without(checked.toolkits, paths),
      roles: without(checked.roles, paths),
    };
    problems = problemsOf(checked, provided, missingIn(refused));
  }
  return { checked, refused };
};

const refusedOf = (refusals: readonly Refusal[]): readonly EntryRefused[] =>
  refusals
    .map((one) => ({
      entry: one.entry.path,
      name: entryName(one.entry.code, one.entry.path),
      why: one.why,
      needs: one.needs,
    }))
    .sort((a, b) => a.entry.localeCompare(b.entry));

export const loadRegistry = async (
  files: Files,
  load: Load,
  folders: readonly string[],
  provided: readonly Toolkit[],
): Promise<Loaded> => {
  try {
    const layouts: (Layout & { readonly yours: boolean })[] = [];
    for (const folder of foldersOf(folders))
      layouts.push({
        ...(await layoutOf(files, folder)),
        yours: folder.kind === "yours",
      });
    const locked = await Promise.all(
      layouts.map((layout) => lockedIn(files, layout)),
    );
    const newer = new Map(locked.flatMap((one) => [...one.newer]));
    const toolkitsRead = await loadedAll(
      files,
      load,
      layouts.map((layout) => ({
        code: layout.code,
        at: layout.toolkits,
        yours: layout.yours,
      })),
      TOOLKIT,
      newer,
    );
    const rolesRead = await loadedAll(
      files,
      load,
      layouts.map((layout) => ({
        code: layout.code,
        at: layout.roles,
        yours: layout.yours,
      })),
      ROLE,
      newer,
    );
    const shipped = await shippedTexts(files, layouts);
    const toolkitCopies = await copiedIn(files, toolkitsRead.found, shipped);
    const roleCopies = await copiedIn(files, rolesRead.found, shipped);
    const toolkitsPlaced = placed(
      withoutCopies(toolkitsRead.found, toolkitCopies),
      "toolkit",
      new Set(provided.map((toolkit) => toolkit.id)),
    );
    const rolesPlaced = placed(
      withoutCopies(rolesRead.found, roleCopies),
      "role",
      new Set(),
    );
    const { roles: rolesNow, gone } = withoutGoneTools(rolesPlaced.found);
    const { checked, refused } = checkedOf(
      { toolkits: toolkitsPlaced.found, roles: rolesNow },
      [
        ...locked.flatMap((one) => one.refused),
        ...toolkitsRead.refused,
        ...toolkitCopies,
        ...toolkitsPlaced.refused,
        ...rolesRead.refused,
        ...roleCopies,
        ...rolesPlaced.refused,
      ],
      provided,
    );
    const foundToolkits = checked.toolkits;
    const found = checked.roles;
    const toolkits = withProvided(foundToolkits, provided);
    const roles = new Map(
      [...found].map(([id, one]) => [
        id,
        holdingBase(one.value, toolkits.values()),
      ]),
    );
    if (!roles.has(GARDENER)) throw new Refused(noGardener(layouts));
    const tool = (call: CallName): Tool | null =>
      toolOfCall(toolkitsIn(toolkits), call);
    const infos = roleInfos(
      roles,
      toolkits,
      new Set([...found].filter(([, one]) => one.yours).map(([id]) => id)),
    );
    const sortedToolkits = [...toolkits.values()].sort((a, b) =>
      a.id.localeCompare(b.id),
    );
    const held = jobsHeld(sortedToolkits);
    const supervising = sortedToolkits.filter(
      (toolkit) => toolkit.supervises !== null,
    );
    const registry: Registry = {
      role: (id) => roles.get(id) ?? null,
      roles: () => infos,
      toolkit: (id) => toolkits.get(id) ?? null,
      toolkits: () => sortedToolkits,
      tool,
      listing: (id) => listedOf(roleHeld(registry, id)),
      supervising: () => supervising,
    };
    return {
      kind: "loaded",
      registry,
      refused: refusedOf(refused),
      from: (code) => ({
        names: {
          roles: idsFrom(found, code),
          toolkits: namesFrom(foundToolkits, code),
        },
        toolkits: idsFrom(foundToolkits, code),
        notes: [
          ...gone.filter((one) => one.code === code).map((one) => one.words),
          ...offeredFirstNotes(infos, found, code),
          ...jobNotes(
            held,
            foundToolkits,
            found,
            infos,
            code,
            keeperHoldsIn(registry),
          ),
        ],
      }),
    };
  } catch (error) {
    if (error instanceof Refused)
      return { kind: "refused", why: error.message };
    throw error;
  }
};
