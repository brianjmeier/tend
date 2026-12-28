import {
  ComponentId,
  declaredIn,
  decodeWith,
  isRecord,
  JobId,
  KNOWN_BY,
  type LiveWord,
  type WordAction,
  type Done,
  type WordDetail,
  knownByLines,
  paramsRefusal,
  writtenRegionFaults,
  RoleId,
  SHAPES,
  type Hand,
  type Json,
  type BoundRegion,
  type DeclaredComponent,
  type Params,
  type Region,
  type Shape,
  type Skill,
  type TendyId,
} from "../../protocol/src/index";
import {
  declared,
  fn,
  isUnder,
  listed,
  listensOf,
  often,
  once,
  oneLine,
  ownedBy,
  spelledAs,
  type Fault,
  type Listener,
  type Listening,
  type SecretDecl,
  type SecretDeclaration,
  type SettingDecl,
  type SettingDeclaration,
} from "./declare";
import {
  callName,
  type CallName,
  ListenerId,
  PublishedName,
  ToolkitId,
  ToolName,
} from "./ids";
import type { GatedCall, Ruling } from "./ports";
import { isOpening, skillOf, skillsOf, type SkillDeclaration } from "./role";
import type { Tend } from "./tend";
import {
  declaredTool,
  onlyToolkitsWords,
  type Tool,
  type ToolDeclaration,
  type ToolInputs,
} from "./tool";

export type Supervisor<T = unknown> = {
  readonly id: ListenerId;
  when(tend: Tend, call: GatedCall): Promise<T | null | false>;
  then(tend: Tend, call: GatedCall, seen: T): Promise<Ruling>;
};

export const COVERS = ["owner", "garden"] as const;

export type Covers = (typeof COVERS)[number];

export type Supervising = {
  readonly covers: Covers;
  readonly supervisors: readonly Supervisor[];
  readonly helpers: readonly RoleId[];
};

export type ReadsFor =
  | { readonly kind: "everyone" }
  | { readonly kind: "garden"; readonly params: readonly string[] };

type PublishedShape = Shape | typeof KNOWN_BY;

export type Published = {
  readonly name: PublishedName;
  readonly shape: PublishedShape;
  readonly every: number;
  readonly readsFor: ReadsFor;
  readonly lists: "leases" | "rows";
  read(tend: Tend, params: Params): Promise<Json>;
};

export type WordRead = (tend: Tend, said: string) => Promise<LiveWord | null>;

type Detail = (tend: Tend, said: string) => Promise<WordDetail | null>;

type Follows = (
  before: WordAction,
  after: WordAction,
  result: Done,
) => boolean | "retry";
type NextInput = (next: WordAction["call"], result: Done) => Json;

export type LiveWords = {
  readonly follows: Follows | null;
  readonly nextInput: NextInput | null;
  readonly name: PublishedName;
  readonly pattern: RegExp;
  read: WordRead;
  readonly detail: Detail | null;
};

export type WordsDeclaration = {
  readonly follows?: Follows;
  readonly nextInput?: NextInput;
  readonly pattern: string;
  readonly read: WordRead;
  readonly detail: Detail | null;
};

export type Components = { readonly [name: string]: DeclaredComponent };

export type WrittenRegion =
  | BoundRegion
  | {
      readonly id: string;
      readonly title: string | null;
      readonly component: string;
    }
  | {
      readonly id: string;
      readonly title: string | null;
      readonly component: string;
      readonly params: Params;
    };

export type ComponentDeclaration =
  | readonly WrittenRegion[]
  | {
      readonly params: readonly string[];
      readonly regions: readonly WrittenRegion[];
    }
  | {
      readonly params: readonly string[];
      readonly regions: readonly WrittenRegion[];
      readonly template: string;
    };

export type Templates = { readonly [name: string]: string };

export type ComponentsDeclaration = {
  readonly [name: string]: ComponentDeclaration;
};

export type Base = true | false | "withProgramTools";

export type Ending = { readonly tendy: TendyId; readonly by: Hand };

export type ToolkitSkillDeclaration =
  | SkillDeclaration
  | (SkillDeclaration & { readonly withTools: readonly string[] });

export type ToolkitJob = {
  readonly id: JobId;
  readonly name: string;
  readonly skill: Skill;
};

export type JobDeclaration = {
  readonly id: string;
  readonly name: string;
  readonly skill: SkillDeclaration;
};

export type ToolSkill = {
  readonly skill: Skill;
  readonly tools: readonly CallName[];
};

export type RedefinedTool =
  | { readonly kind: "hidden" }
  | { readonly kind: "changed"; readonly to: CallName };

export type Redefining = {
  readonly host: string;
  readonly tools: { readonly [real: string]: RedefinedTool };
};

export type RedefiningDeclaration = {
  readonly host: string;
  readonly tools: {
    readonly [real: string]:
      | { readonly kind: "hidden" }
      | { readonly kind: "changed"; readonly to: string };
  };
};

export type Toolkit<A extends ToolInputs = ToolInputs> = {
  readonly id: ToolkitId;
  readonly name: string;
  readonly needs: string;
  readonly jobs: readonly ToolkitJob[];
  readonly settings: readonly SettingDecl[];
  readonly secrets: readonly SecretDecl[];
  readonly tools: { readonly [Name in keyof A]: Tool<A[Name]> };
  readonly listens: readonly Listener[];
  readonly publishes: readonly Published[];
  readonly words: readonly LiveWords[];
  readonly base: Base;
  readonly supervises: Supervising | null;
  readonly skills: readonly Skill[];
  readonly toolSkills: readonly ToolSkill[];
  readonly components: Components;
  readonly templates: Templates;
  readonly redefines: Redefining | null;
  readonly results: readonly CallName[];
  ended(tend: Tend, ending: Ending): Promise<void>;
};

export type SupervisorDeclaration<T> = {
  readonly id: string;
  readonly when: (tend: Tend, call: GatedCall) => Promise<T | null | false>;
  readonly then: (tend: Tend, call: GatedCall, seen: T) => Promise<Ruling>;
};

type PublishRead = (tend: Tend, params: Params) => Promise<Json>;

export type PublishDeclaration =
  | {
      readonly shape: string;
      readonly every: number;
      readonly read: PublishRead;
    }
  | {
      readonly shape: string;
      readonly every: number;
      readonly params: readonly string[];
      readonly read: PublishRead;
    }
  | {
      readonly shape: "list";
      readonly every: number;
      readonly params: readonly [];
      readonly read: PublishRead;
      readonly lists: "leases";
    };

type Supervisors<Ss extends readonly unknown[]> = {
  readonly [K in keyof Ss]: SupervisorDeclaration<Ss[K]>;
};

export type SupervisingDeclaration<Ss extends readonly unknown[]> = {
  readonly covers: Covers;
  readonly supervisors: Supervisors<Ss>;
  readonly helpers: readonly string[];
};

type ToolkitHeld<
  A extends ToolInputs,
  Ls extends readonly unknown[],
  Ss extends readonly unknown[],
> = {
  readonly id: string;
  readonly name: string;
  readonly needs: string;
  readonly jobs: readonly JobDeclaration[];
  readonly settings: readonly SettingDeclaration[];
  readonly secrets: readonly SecretDeclaration[];
  readonly tools: { readonly [Name in keyof A]: ToolDeclaration<A[Name]> };
  readonly listens: Listening<Ls>;
  readonly publishes: { readonly [name: string]: PublishDeclaration };
  readonly words: { readonly [name: string]: WordsDeclaration };
  readonly base: Base;
  readonly supervises: SupervisingDeclaration<Ss> | null;
  readonly skills: readonly ToolkitSkillDeclaration[];
  readonly components: ComponentsDeclaration;
  readonly results: readonly string[];
  readonly ended: (tend: Tend, ending: Ending) => Promise<void>;
};

export const startersOf = (
  toolkits: Iterable<Toolkit>,
  role: RoleId,
): readonly ToolkitId[] =>
  [...toolkits]
    .filter(
      (one) => one.supervises !== null && one.supervises.helpers.includes(role),
    )
    .map((one) => one.id)
    .sort();

export type ToolkitDeclaration<
  A extends ToolInputs,
  Ls extends readonly unknown[] = readonly unknown[],
  Ss extends readonly unknown[] = readonly unknown[],
> =
  | ToolkitHeld<A, Ls, Ss>
  | (ToolkitHeld<A, Ls, Ss> & { readonly redefines: RedefiningDeclaration });

export const defineToolkit = <
  const A extends ToolInputs,
  const Ls extends readonly unknown[],
  const Ss extends readonly unknown[],
>(
  declaration: ToolkitDeclaration<A, Ls, Ss>,
): Toolkit<A> =>
  declared("toolkit", declaration.id, (fault) => {
    const id = spelledAs(ToolkitId, declaration.id, "id", fault);
    const { settings, secrets } = ownedBy(id, declaration, fault);
    if ("actions" in declaration)
      fault(
        "actions",
        "is named tools now: a toolkit holds tools, and each is what an agent calls",
      );
    const names = Object.keys(declaration.tools);
    const tools = Object.fromEntries(
      names.map((name) => [
        name,
        declaredTool(
          name,
          declaration.tools[name as keyof A] as unknown as ToolDeclaration<
            ToolInputs[string]
          >,
          fault,
        ),
      ]),
    );
    const listens = listensOf(declaration.listens, fault);
    const publishes = publishesOf(declaration.publishes, fault);
    const words = liveWordsOf(declaration.words, fault);
    const base =
      typeof declaration.base === "boolean" ||
      declaration.base === "withProgramTools"
        ? declaration.base
        : fault(
            "base",
            'must be true, for a toolkit every role holds; "withProgramTools", for one every role that holds its program\'s own tools holds; or false, for one a role picks',
          );
    const supervises = supervisingOf(declaration.supervises, fault);
    const declaredSkills = Array.isArray(declaration.skills)
      ? declaration.skills
      : fault("skills", SKILLS_WORDS);
    const skills = skillsOf(declaredSkills, fault);
    const toolSkills: readonly ToolSkill[] = declaredSkills.flatMap(
      (one, index) => {
        if (!("withTools" in one)) return [];
        const field = `skills[${index}].withTools`;
        return [
          {
            skill: skills[index]!,
            tools: listed<string>(one.withTools, field, fault).map((tool) =>
              heldCall(tool, id, tools, field, fault),
            ),
          },
        ];
      },
    );
    const components = componentsOf(declaration.components, id, fault);
    const templates = templatesOf(declaration.components, fault);
    const name = namedOf(declaration.name, fault);
    const needs = needsOf(declaration.needs, fault);
    const results = resultsOf(declaration.results, id, tools, fault);
    const jobs = jobsOf(id, declaration.jobs, skills, fault);
    const redefines =
      "redefines" in declaration && declaration.redefines !== null
        ? redefiningOf(declaration.redefines, id, tools, fault)
        : null;
    if (
      names.length === 0 &&
      listens.length === 0 &&
      publishes.length === 0 &&
      words.length === 0 &&
      supervises === null &&
      skills.length === 0 &&
      jobs.length === 0 &&
      settings.length === 0 &&
      Object.keys(components).length === 0
    )
      fault("tools", HOLDS_NOTHING);
    return {
      id,
      name,
      needs,
      jobs,
      settings,
      secrets,
      tools: tools as Toolkit<A>["tools"],
      listens,
      publishes,
      words,
      base,
      supervises,
      skills,
      toolSkills,
      components,
      templates,
      redefines,
      results,
      ended: fn(declaration.ended, "ended", fault),
    };
  });

const jobsWords = (owner: ToolkitId): string =>
  `is missing: a toolkit lists the jobs it owns, each { id, name, skill }, its id the toolkit's id or under it, like jobs: [{ id: "${owner}.watering", name: "Watering", skill: { name: "watering", description: "...", body: "..." } }], or jobs: [] when it owns none`;

const JOB_WORDS =
  "must be a job the toolkit owns, { id, name, skill }, its id the toolkit's id or under it";

const JOB_SKILL_WORDS =
  "must be the skill the Tendy keeping this job gets, { name, description, body }";

const skillClash = (
  job: JobId,
  skill: Skill,
  own: readonly Skill[],
  earlier: readonly ToolkitJob[],
): string | null => {
  const named = (one: Skill) => one.name === skill.name;
  if (isOpening(skill))
    return `the name of every role's opening, which the Tendy keeping ${job} also holds`;
  if (own.some(named))
    return `the name of a skill this toolkit gives, which the Tendy keeping ${job} may also hold`;
  const other = earlier.find((one) => named(one.skill));
  return other === undefined
    ? null
    : `the name of the skill of the job ${other.id}`;
};

const jobsOf = (
  owner: ToolkitId,
  declared: unknown,
  own: readonly Skill[],
  fault: Fault,
): readonly ToolkitJob[] => {
  if (!Array.isArray(declared)) return fault("jobs", jobsWords(owner));
  const jobs: ToolkitJob[] = [];
  declared.forEach((job: unknown, index) => {
    const field = `jobs[${index}]`;
    if (!isRecord(job)) return fault(field, JOB_WORDS);
    const id = spelledAs(JobId, job.id, `${field}.id`, fault);
    if (!isUnder(owner, id))
      fault(
        `${field}.id`,
        `${id} is not declared under ${owner}: name it ${owner} or ${owner}.<name>`,
      );
    const name = oneLine(job.name, `${field}.name`, fault);
    if (!isRecord(job.skill)) return fault(`${field}.skill`, JOB_SKILL_WORDS);
    const skill = skillOf(
      job.skill as unknown as SkillDeclaration,
      `${field}.skill`,
      fault,
    );
    if (jobs.some((one) => one.id === id)) fault("jobs", `names ${id} twice`);
    const clash = skillClash(id, skill, own, jobs);
    if (clash !== null)
      fault(
        `${field}.skill.name`,
        `is ${skill.name}, ${clash}: name the job's skill for the job`,
      );
    jobs.push({ id, name, skill });
  });
  return jobs;
};

const RESULTS_WORDS =
  'must list the tools whose call leaves the result its role\'s Tendy owes, as results: ["handIn"], or [] when no tool of it leaves one';

const heldCall = (
  tool: string,
  id: ToolkitId,
  tools: Readonly<Record<string, Tool>>,
  field: string,
  fault: Fault,
): CallName => {
  const found = declaredIn(tools, tool);
  if (found === null)
    return fault(
      field,
      `names ${tool}, which is not one of this toolkit's tools`,
    );
  if (found.calledBy !== "anyone")
    return fault(field, `names ${tool}, and ${onlyToolkitsWords(tool)}`);
  return callName(id, spelledAs(ToolName, tool, field, fault));
};

const resultsOf = (
  declared: unknown,
  id: ToolkitId,
  tools: Readonly<Record<string, Tool>>,
  fault: Fault,
): readonly CallName[] => {
  if (
    !Array.isArray(declared) ||
    !declared.every((one) => typeof one === "string")
  )
    return fault("results", RESULTS_WORDS);
  once(declared, "results", fault);
  return declared.map((tool) => heldCall(tool, id, tools, "results", fault));
};

const NAME_WORDS =
  'must be the toolkit\'s name in the words a person reads, as name: "Pull requests" for a toolkit with the id pr';

const namedOf = (declared: unknown, fault: Fault): string =>
  typeof declared === "string" && declared.trim() !== ""
    ? oneLine(declared, "name", fault)
    : fault("name", NAME_WORDS);

const REDEFINES_WORDS =
  'must be { host, tools }: the host of the MCP server this toolkit redefines and, for each of that server\'s tools it changes, { kind: "hidden" } or { kind: "changed", to }';

const REDEFINED_HOST_WORDS =
  'must be the server\'s host alone, in lower case, as "notes.example": no https:// and no path';

const REDEFINED_TOOL_WORDS =
  'must be { kind: "hidden" }, for a tool no Tendy is shown, or { kind: "changed", to }, naming the tool of this toolkit a Tendy is shown and calls in its place';

const isHost = (host: unknown): host is string =>
  typeof host === "string" &&
  URL.canParse(`https://${host}/`) &&
  new URL(`https://${host}/`).host === host;

const redefinedOf = (
  declared: unknown,
  toolkit: ToolkitId,
  tools: Readonly<Record<string, Tool>>,
  field: string,
  fault: Fault,
): RedefinedTool => {
  if (!isRecord(declared)) return fault(field, REDEFINED_TOOL_WORDS);
  if (declared.kind === "hidden") return { kind: "hidden" };
  if (declared.kind !== "changed" || typeof declared.to !== "string")
    return fault(field, REDEFINED_TOOL_WORDS);
  return {
    kind: "changed",
    to: heldCall(declared.to, toolkit, tools, `${field}.to`, fault),
  };
};

const redefiningOf = (
  declared: unknown,
  toolkit: ToolkitId,
  tools: Readonly<Record<string, Tool>>,
  fault: Fault,
): Redefining => {
  if (!isRecord(declared) || !isRecord(declared.tools))
    return fault("redefines", REDEFINES_WORDS);
  const host = isHost(declared.host)
    ? declared.host
    : fault("redefines.host", REDEFINED_HOST_WORDS);
  const changes = declared.tools;
  const real = Object.keys(changes);
  if (real.length === 0)
    fault(
      "redefines.tools",
      "is empty: a toolkit that redefines a server hides or changes at least one of its tools",
    );
  return {
    host,
    tools: Object.fromEntries(
      real.map((name) => [
        name,
        redefinedOf(
          changes[name],
          toolkit,
          tools,
          `redefines.tools.${name}`,
          fault,
        ),
      ]),
    ),
  };
};

const NEEDS_WORDS =
  'must say in a sentence what this toolkit needs beside it to work, which another Tendy reads before it sets the toolkit up, as needs: "Carried by the head of a garden with pr and github; the garden needs a repository and Automations on", or needs: "Needs nothing beside it."';

const needsOf = (declared: unknown, fault: Fault): string =>
  typeof declared === "string" && declared.trim() !== ""
    ? declared.trim()
    : fault("needs", NEEDS_WORDS);

const HOLDS_NOTHING =
  "is empty, and the toolkit holds nothing else: it must hold a tool, a listener, a published value, a word it says more about, a supervisor, a skill, a job, a setting or a component";

const SKILLS_WORDS =
  "must be a list of the skills every Tendy that carries this toolkit, or holds it as a base toolkit, holds, each { name, description, body }: [] when the toolkit gives none";

const COMPONENTS_WORDS =
  "must be a record of components, each a list of regions: {} when the toolkit declares none";

const REGIONS_WORDS =
  "must be a list of regions, each { id, title, component, source }, or { id, title, component } where component names a declared one as <toolkit>.<name>";

const PARAMS_WORDS =
  "must be a list of the parameters the component takes, each a word";

const paramsOf = (
  declared: unknown,
  field: string,
  words: string,
  fault: Fault,
): readonly string[] => {
  if (
    !Array.isArray(declared) ||
    !declared.every((param) => typeof param === "string")
  )
    return fault(field, words);
  const refusal = paramsRefusal(declared);
  return refusal === null ? declared : fault(field, refusal);
};

const regionNamed = (region: unknown, index: number): string =>
  isRecord(region) && typeof region.id === "string" && region.id !== ""
    ? `the region ${JSON.stringify(region.id)}`
    : `region ${index + 1}`;

const regionsOf = (
  declared: unknown,
  field: string,
  fault: Fault,
): readonly Region[] => {
  if (!Array.isArray(declared)) return fault(field, REGIONS_WORDS);
  const odd = declared
    .map((region, index) => ({
      region,
      index,
      faults: writtenRegionFaults(region),
    }))
    .find((one) => one.faults.length > 0);
  return odd === undefined
    ? (declared as readonly Region[])
    : fault(
        field,
        `holds ${regionNamed(odd.region, odd.index)}, where ${odd.faults.join(", and ")}`,
      );
};

const componentOf = (
  declared: unknown,
  field: string,
  fault: Fault,
): DeclaredComponent => {
  if (!isRecord(declared) || !Object.hasOwn(declared, "regions"))
    return { params: [], regions: regionsOf(declared, field, fault) };
  return {
    params: paramsOf(declared.params, `${field}.params`, PARAMS_WORDS, fault),
    regions: regionsOf(declared.regions, `${field}.regions`, fault),
  };
};

const componentsOf = (
  declared: unknown,
  toolkit: ToolkitId,
  fault: Fault,
): Components => {
  if (!isRecord(declared)) return fault("components", COMPONENTS_WORDS);
  return Object.fromEntries(
    Object.keys(declared).map((name) => {
      const field = `components.${name}`;
      if (ComponentId.parse(`${toolkit}.${name}`).kind === "refused")
        return fault(
          field,
          "names no component: a component's name is one word, with no '.'",
        );
      return [name, componentOf(declared[name], field, fault)];
    }),
  );
};

export const TEMPLATE_WORDS =
  "must be the description a garden started from this component shows until its Tendy writes one, written in OpenUI Lang and rooted in a Stack";

const templatesOf = (
  declared: ComponentsDeclaration,
  fault: Fault,
): Templates =>
  Object.fromEntries(
    Object.keys(declared).flatMap((name) => {
      const component = declared[name];
      if (!isRecord(component) || !Object.hasOwn(component, "template"))
        return [];
      const template = (component as { readonly template: unknown }).template;
      return typeof template === "string" && template.trim() !== ""
        ? [[name, template]]
        : fault(`components.${name}.template`, TEMPLATE_WORDS);
    }),
  );

const SUPERVISES_WORDS =
  "must be null, when the toolkit supervises nothing, or { covers, supervisors, helpers }";

const supervisorsOf = (
  declared: unknown,
  fault: Fault,
): readonly Supervisor[] => {
  const supervisors = listed<SupervisorDeclaration<unknown>>(
    declared,
    "supervises.supervisors",
    fault,
  ).map((supervisor, index): Supervisor => {
    const field = `supervises.supervisors[${index}]`;
    return {
      id: spelledAs(ListenerId, supervisor.id, `${field}.id`, fault),
      when: fn(supervisor.when, `${field}.when`, fault),
      then: fn(supervisor.then, `${field}.then`, fault),
    };
  });
  if (supervisors.length === 0)
    fault(
      "supervises.supervisors",
      "must hold at least one supervisor: a toolkit that supervises nothing says supervises: null",
    );
  once(
    supervisors.map((supervisor) => supervisor.id),
    "supervises.supervisors",
    fault,
  );
  return supervisors;
};

const isCovers = (covers: unknown): covers is Covers =>
  (COVERS as readonly unknown[]).includes(covers);

const supervisingOf = (declared: unknown, fault: Fault): Supervising | null => {
  if (declared === null) return null;
  if (typeof declared !== "object")
    return fault("supervises", SUPERVISES_WORDS);
  const said = declared as {
    readonly covers?: unknown;
    readonly supervisors?: unknown;
    readonly helpers?: unknown;
  };
  const covers = isCovers(said.covers)
    ? said.covers
    : fault(
        "supervises.covers",
        `${JSON.stringify(said.covers)} is none of ${COVERS.join(", ")}: owner covers the Tendy whose call it is, garden that Tendy and every Tendy in its garden`,
      );
  const supervisors = supervisorsOf(said.supervisors, fault);
  const helpers = listed<string>(said.helpers, "supervises.helpers", fault).map(
    (helper, index) =>
      spelledAs(RoleId, helper, `supervises.helpers[${index}]`, fault),
  );
  once(helpers, "supervises.helpers", fault);
  return { covers, supervisors, helpers };
};

export const isShape = (shape: string): shape is Shape =>
  (SHAPES as readonly string[]).includes(shape);

const KNOWN_BY_WORDS = `is read once for everyone: a ${KNOWN_BY} value names, for each Tendy, the words it is also found by, so it takes no params`;

const KNOWN_BY_VALUE = `a ${KNOWN_BY} value is a list of { tendy, knownBy }, each knownBy a list of words a person reads`;

const checkedKnownBy =
  (read: PublishRead): PublishRead =>
  async (tend, params) => {
    const value = await read(tend, params);
    const checked = decodeWith(knownByLines, value);
    if (checked.kind === "refused")
      throw new Error(`${KNOWN_BY_VALUE}, and this one is not: ${checked.why}`);
    return value;
  };

const shapeOf = (
  published: PublishDeclaration,
  field: string,
  fault: Fault,
): PublishedShape => {
  if (published.shape === KNOWN_BY)
    return "params" in published
      ? fault(`${field}.params`, KNOWN_BY_WORDS)
      : KNOWN_BY;
  return isShape(published.shape)
    ? published.shape
    : fault(
        `${field}.shape`,
        `${JSON.stringify(published.shape)} is none of ${[...SHAPES, KNOWN_BY].join(", ")}`,
      );
};

const SOURCE_PARAMS_WORDS =
  "must be a list of the parameters a region gives the source, each a word: leave params out for a source read once for everyone";

const readsForOf = (
  published: PublishDeclaration,
  field: string,
  fault: Fault,
): ReadsFor =>
  "params" in published
    ? {
        kind: "garden",
        params: paramsOf(
          published.params,
          `${field}.params`,
          SOURCE_PARAMS_WORDS,
          fault,
        ),
      }
    : { kind: "everyone" };

export const SOURCE_FLOOR_MS = 60_000;

const atLeastAMinute = (every: number, field: string, fault: Fault): number =>
  every >= SOURCE_FLOOR_MS
    ? every
    : fault(
        field,
        `is ${every} ms, under the floor of ${SOURCE_FLOOR_MS} ms (${SOURCE_FLOOR_MS / 1000} s) of a published value's clock: write ${SOURCE_FLOOR_MS} or more`,
      );

const LISTS_LEASES =
  'is "leases", for a list source with params: [] whose rows are the resources this toolkit leases, or left out';

const listsOf = (
  published: PublishDeclaration,
  field: string,
  fault: Fault,
): Published["lists"] => {
  if (!("lists" in published)) return "rows";
  return published.lists === "leases" &&
    published.shape === "list" &&
    Array.isArray(published.params) &&
    published.params.length === 0
    ? "leases"
    : fault(`${field}.lists`, LISTS_LEASES);
};

const publishesOf = (
  declared: { readonly [name: string]: PublishDeclaration },
  fault: Fault,
): readonly Published[] =>
  Object.keys(declared).map((name) => {
    const field = `publishes.${name}`;
    const published = declared[name]!;
    const shape = shapeOf(published, field, fault);
    const declaredRead = fn(published.read, `${field}.read`, fault);
    const read =
      shape === KNOWN_BY ? checkedKnownBy(declaredRead) : declaredRead;
    return {
      name: spelledAs(PublishedName, name, field, fault),
      shape,
      every: atLeastAMinute(
        often(published.every, `${field}.every`, fault),
        `${field}.every`,
        fault,
      ),
      readsFor: readsForOf(published, field, fault),
      lists: listsOf(published, field, fault),
      read,
    };
  });

const DETAIL_WORDS =
  "must be the function that reads a word's detail, or null when this kind of word has none";

const PATTERN_WORDS =
  "must be a regular expression, written as a string, that matches the words in a message this toolkit can say more about, and never matches nothing";

const patternOf = (pattern: unknown, field: string, fault: Fault): RegExp => {
  if (typeof pattern !== "string" || pattern === "")
    return fault(field, PATTERN_WORDS);
  try {
    const compiled = new RegExp(pattern, "gu");
    return compiled.test("") ? fault(field, PATTERN_WORDS) : compiled;
  } catch {
    return fault(field, PATTERN_WORDS);
  }
};

const liveWordsOf = (
  declared: { readonly [name: string]: WordsDeclaration },
  fault: Fault,
): readonly LiveWords[] =>
  isRecord(declared)
    ? Object.keys(declared).map((name) => {
        const field = `words.${name}`;
        const one = declared[name]!;
        const detail =
          one.detail === null
            ? null
            : one.detail === undefined
              ? fault(`${field}.detail`, DETAIL_WORDS)
              : fn(one.detail, `${field}.detail`, fault);
        return {
          name: spelledAs(PublishedName, name, field, fault),
          pattern: patternOf(one.pattern, `${field}.pattern`, fault),
          read: fn(one.read, `${field}.read`, fault),
          detail,
          nextInput:
            one.nextInput === undefined
              ? null
              : fn(one.nextInput, `${field}.nextInput`, fault),
          follows:
            one.follows === undefined
              ? null
              : fn(one.follows, `${field}.follows`, fault),
        };
      })
    : fault(
        "words",
        "must name each kind of word this toolkit can say more about, as words: {} for none",
      );

export const statements = (...said: readonly string[]): string =>
  said.join("\n");
