import { byCloseness, closest } from "./answer";
import { kindsWords } from "./call-regions";
import { declaredIn, isRecord } from "./decode";
import { ComponentId } from "./ids";

export const GRID_COLUMNS = 12;
export const GRID_ROWS = 100;
export const PROPOSALS_PER_BOARD = 24;
const REGIONS_PER_TEMPLATE = 48;
const REGION_ID_LENGTH = 64;
const TITLE_LENGTH = 120;
const SOURCE_NAME_LENGTH = 128;
const PARAMS_PER_SOURCE = 8;
const PARAM_LENGTH = 256;

export const SHAPES = [
  "tendy",
  "asks",
  "tendies",
  "list",
  "running",
  "drawing",
  "conversation",
  "canvas",
  "holds",
  "graph",
  "resources",
] as const;

export type Shape = (typeof SHAPES)[number];

type SourceEntry = {
  readonly shape: Shape;
  readonly params: readonly string[];
};

export type SourceCatalogue = Readonly<Record<string, SourceEntry>>;

export const COMPONENTS = {
  "tendy-header": "tendy",
  "needs-you": "asks",
  tendies: "tendies",
  "tendies-started": "tendies",
  gardens: "tendies",
  "bound-list": "list",
  "bound-columns": "list",
  "bound-gardens": "list",
  "always-running": "running",
  drawn: "drawing",
  conversation: "conversation",
  canvas: "canvas",
  holds: "holds",
  "bound-graph": "graph",
  resources: "resources",
} as const satisfies Record<string, Shape>;

export type ComponentName = keyof typeof COMPONENTS;

export const isComponent = (name: string): name is ComponentName =>
  Object.hasOwn(COMPONENTS, name);

const PLAIN_NAMES: Readonly<Record<ComponentName, string>> = {
  "tendy-header": "Header",
  "needs-you": "Needs you",
  tendies: "Tendies",
  "tendies-started": "Tendies started here",
  gardens: "Gardens",
  "bound-list": "List",
  "bound-columns": "Columns",
  "bound-gardens": "GardenColumns",
  "always-running": "Always running",
  drawn: "Drawing",
  conversation: "Talk",
  canvas: "Page",
  holds: "Held here",
  "bound-graph": "Graph",
  resources: "Resources",
};

const declaredWords = (component: string): string => {
  const name = component.slice(component.indexOf(".") + 1).replaceAll("-", " ");
  return `${name.slice(0, 1).toUpperCase()}${name.slice(1)}`;
};

export const regionWords = (region: Region): string => {
  const title = region.title?.trim() ?? "";
  if (title !== "") return title;
  return isComponent(region.component)
    ? PLAIN_NAMES[region.component]
    : declaredWords(region.component);
};

export const shapeOfComponent = (name: string): Shape | null =>
  isComponent(name) ? COMPONENTS[name] : null;

export type Params = Readonly<Record<string, string>>;

export type SourceBinding = { readonly name: string; readonly params: Params };

export type BoundRegion = {
  readonly id: string;
  readonly title: string | null;
  readonly component: string;
  readonly source: SourceBinding;
};

type ShowsDeclared = {
  readonly id: string;
  readonly title: string | null;
  readonly component: ComponentId;
};

export type DeclaredRegion =
  ShowsDeclared | (ShowsDeclared & { readonly params: Params });

export const givenIn = (region: DeclaredRegion): Params =>
  "params" in region ? region.params : {};

export type Region = BoundRegion | DeclaredRegion;

export const bindsSource = (region: Region): region is BoundRegion =>
  Object.hasOwn(region, "source");

export type DeclaredComponent = {
  readonly params: readonly string[];
  readonly regions: readonly Region[];
};

export type ComponentCatalogue = Readonly<Record<string, DeclaredComponent>>;

export type Catalogue = {
  readonly sources: SourceCatalogue;
  readonly components: ComponentCatalogue;
};

export const COMPONENT_DEPTH = 3;

export const declaredComponentOf = (
  catalogue: Catalogue,
  id: ComponentId,
): DeclaredComponent | null => declaredIn(catalogue.components, id);

const TAKES = /^\{([^{}]+)\}$/;

const takenParam = (value: string): string | null =>
  TAKES.exec(value)?.[1] ?? null;

export const givenTo = (written: Params, given: Params): Params =>
  Object.fromEntries(
    Object.keys(written).map((param) => {
      const taken = takenParam(written[param]!);
      return [
        param,
        taken !== null && Object.hasOwn(given, taken)
          ? given[taken]!
          : written[param]!,
      ];
    }),
  );

const writtenIn = (region: Region): Params =>
  bindsSource(region) ? region.source.params : givenIn(region);

const takenOutside = (
  region: Region,
  takes: readonly string[],
): string | null =>
  Object.values(writtenIn(region))
    .map(takenParam)
    .find((taken) => taken !== null && !takes.includes(taken)) ?? null;

const strayParamWords = (
  id: ComponentId,
  component: DeclaredComponent,
): string | null => {
  const stray = component.regions
    .map((region) => ({
      region,
      taken: takenOutside(region, component.params),
    }))
    .find((one) => one.taken !== null);
  if (stray === undefined) return null;
  const declares =
    component.params.length === 0
      ? "none"
      : `only ${component.params.join(", ")}`;
  return `the component ${id}'s region "${stray.region.id}" takes the parameter ${stray.taken} with "{${stray.taken}}", and ${id} declares ${declares}`;
};

export const paramsRefusal = (params: readonly string[]): string | null => {
  if (params.length > PARAMS_PER_SOURCE)
    return `takes at most ${PARAMS_PER_SOURCE} parameters, not ${params.length}: remove some`;
  const long = params.find((param) => param.length > PARAM_LENGTH);
  if (long !== undefined)
    return `names a parameter in at most ${PARAM_LENGTH} characters, not ${long.length}: use a shorter one`;
  const unworded = params.find((param) => param === "" || /[{}]/.test(param));
  if (unworded !== undefined)
    return `names a parameter with ${JSON.stringify(unworded)}, and a parameter is a word with no braces`;
  const twice = params.find((param, index) => params.indexOf(param) !== index);
  return twice === undefined
    ? null
    : `names the parameter ${JSON.stringify(twice)} twice`;
};

const SORTS: Readonly<Record<string, string>> = {
  string: "a string",
  bigint: "a number",
  boolean: "true or false",
  undefined: "nothing",
  function: "a function",
  symbol: "a symbol",
};

const sortOf = (value: unknown): string => {
  if (value === null) return "null";
  if (value === "") return "empty words";
  if (typeof value === "number") return String(value);
  if (Array.isArray(value)) return "a list";
  return isRecord(value) ? "a record" : (SORTS[typeof value] ?? typeof value);
};

const writtenAs = (field: string, shape: string, value: unknown): string =>
  `${field} is written as ${shape}, not ${sortOf(value)}`;

const isWords = (value: unknown): value is string =>
  typeof value === "string" && value !== "";

const PARAMS_SHAPE = 'a record of words, as { name: "value" }';

const writtenParams = (field: string, params: unknown): string | null => {
  if (!isRecord(params)) return writtenAs(field, PARAMS_SHAPE, params);
  const odd = Object.keys(params).find(
    (key) => typeof params[key] !== "string",
  );
  return odd === undefined
    ? null
    : writtenAs(`the value of "${odd}" in ${field}`, "words", params[odd]);
};

const writtenSource = (source: unknown): string | null => {
  if (!isRecord(source))
    return writtenAs(
      "its source",
      'a record of name and params, as { name: "toolkit.source", params: {} }',
      source,
    );
  if (!isWords(source.name))
    return writtenAs("its source's name", "the name of a source", source.name);
  return writtenParams("its source's params", source.params);
};

const writtenBinding = (region: Record<string, unknown>): string | null => {
  const declared = declaredIdOf(region.component);
  if (declared === null) return writtenSource(region.source);
  if (Object.hasOwn(region, "source"))
    return `${declared} is a component a toolkit declares, and its regions bind their own sources: give it no source`;
  return Object.hasOwn(region, "params")
    ? writtenParams("its params", region.params)
    : null;
};

export const writtenRegionFaults = (region: unknown): readonly string[] => {
  if (!isRecord(region))
    return [
      writtenAs(
        "it",
        "a record of id, title, component, and a source or params",
        region,
      ),
    ];
  return kept([
    isWords(region.id) ? null : writtenAs("its id", "words", region.id),
    typeof region.title === "string" || region.title === null
      ? null
      : writtenAs("its title", "words or null", region.title),
    isWords(region.component)
      ? null
      : writtenAs("its component", "the name of a component", region.component),
    writtenBinding(region),
  ]);
};

export const paramWords = (
  named: string,
  takes: readonly string[],
  given: Readonly<Record<string, unknown>>,
): readonly string[] => {
  const missing = takes.filter(
    (param) => typeof given[param] !== "string" || given[param] === "",
  );
  const unknown = Object.keys(given).filter((param) => !takes.includes(param));
  const needs =
    takes.length === 0
      ? `${named} takes no parameters.`
      : `${named} needs ${takes.join(", ")}.`;
  return kept([
    missing.length === 0 ? null : `${needs} Missing: ${missing.join(", ")}.`,
    unknown.length === 0 ? null : `${needs} Not taken: ${unknown.join(", ")}.`,
  ]);
};

export const undeclaredWords = (
  id: string,
  declared: Iterable<string>,
): string =>
  `no loaded toolkit declares the component ${JSON.stringify(id)}: the closest are ${closest(id, declared).join(", ")}`;

const NAMED_AT_MOST = 12;

const declaredList = (named: readonly string[]): string => {
  const listed = named.slice(0, NAMED_AT_MOST).join(", ");
  return named.length > NAMED_AT_MOST
    ? `${listed}, and ${named.length - NAMED_AT_MOST} more`
    : listed;
};

const unknownComponentWords = (
  id: string,
  declared: readonly string[],
): string => {
  if (declared.length === 0)
    return `no loaded toolkit declares the component ${JSON.stringify(id)}, nor any other`;
  return `no loaded toolkit declares the component ${JSON.stringify(id)}: the components declared are ${declaredList(byCloseness(id, declared))}`;
};

export const goneWords = (id: ComponentId): string =>
  `${id} is declared by no toolkit loaded now: its toolkit is gone, or the folder that holds it was refused`;

export const REGIONS_PER_COMPONENT = 48;

export const REGIONS_PER_BOARD = 96;

export type Expansion =
  | {
      readonly kind: "expands";
      readonly regions: number;
      readonly deepest: readonly ComponentId[];
    }
  | { readonly kind: "shows itself"; readonly chain: readonly ComponentId[] };

type Expanded = Extract<Expansion, { readonly kind: "expands" }>;

type Walked = Map<ComponentId, Expanded>;

const joined = (
  sum: Expanded,
  id: ComponentId,
  inner: Expansion,
): Expansion => {
  if (inner.kind === "shows itself") return inner;
  const deepest =
    inner.deepest.length + 1 > sum.deepest.length
      ? [id, ...inner.deepest]
      : sum.deepest;
  return { kind: "expands", regions: sum.regions + 1 + inner.regions, deepest };
};

const expansionFrom = (
  components: ComponentCatalogue,
  path: readonly ComponentId[],
  walked: Walked,
): Expansion => {
  const id = path.at(-1)!;
  const known = walked.get(id);
  if (known !== undefined) return known;
  const found = (declaredIn(components, id)?.regions ?? []).reduce<Expansion>(
    (sum, region) => {
      if (sum.kind === "shows itself") return sum;
      if (bindsSource(region)) return { ...sum, regions: sum.regions + 1 };
      if (path.includes(region.component))
        return { kind: "shows itself", chain: [...path, region.component] };
      return joined(
        sum,
        id,
        expansionFrom(components, [...path, region.component], walked),
      );
    },
    { kind: "expands", regions: 0, deepest: [id] },
  );
  if (found.kind === "expands") walked.set(id, found);
  return found;
};

export const expansionOf = (
  components: ComponentCatalogue,
  id: ComponentId,
): Expansion => expansionFrom(components, [id], new Map());

const nestingWords = (expansion: Expansion): string | null => {
  if (expansion.kind === "shows itself")
    return `the component ${expansion.chain[0]} shows itself: ${expansion.chain.join(" shows ")}`;
  if (expansion.deepest.length <= COMPONENT_DEPTH) return null;
  return `the component ${expansion.deepest[0]} nests ${expansion.deepest.length} components deep: ${expansion.deepest.join(" shows ")}, and a component shows others at most ${COMPONENT_DEPTH} deep, counting itself`;
};

export const componentRefusal = (
  components: ComponentCatalogue,
  id: ComponentId,
): string | null => {
  const expansion = expansionOf(components, id);
  const nesting = nestingWords(expansion);
  if (nesting !== null || expansion.kind !== "expands") return nesting;
  const component = declaredIn(components, id);
  const stray = component === null ? null : strayParamWords(id, component);
  if (stray !== null || expansion.regions <= REGIONS_PER_COMPONENT)
    return stray;
  return `the component ${id} draws ${expansion.regions} regions, counting those inside the components it shows, and a component draws at most ${REGIONS_PER_COMPONENT}`;
};

export type PlacedRegion = {
  readonly region: Region;
  readonly why: string | null;
};

export type ExpandedBoard = {
  readonly count: number;
  readonly regions: readonly PlacedRegion[];
};

const costOf = (expansion: Expansion): number =>
  expansion.kind === "expands" ? 1 + expansion.regions : 1;

const expansionIn = (
  region: Region,
  components: ComponentCatalogue,
  walked: Walked,
): Expansion =>
  bindsSource(region)
    ? { kind: "expands", regions: 0, deepest: [] }
    : expansionFrom(components, [region.component], walked);

type Budget = {
  readonly count: number;
  readonly drawn: number;
  readonly regions: readonly PlacedRegion[];
};

const placedIn = (
  budget: Budget,
  region: Region,
  expansion: Expansion,
): Budget => {
  const cost = costOf(expansion);
  const count = budget.count + cost;
  const nesting = nestingWords(expansion);
  if (nesting !== null)
    return {
      count,
      drawn: budget.drawn,
      regions: [...budget.regions, { region, why: `${nesting}.` }],
    };
  const reached = budget.drawn + cost;
  if (reached > REGIONS_PER_BOARD) {
    const why = `the board draws ${reached} regions by this one, counting those inside the components it shows, and a board draws at most ${REGIONS_PER_BOARD}.`;
    return {
      count,
      drawn: budget.drawn,
      regions: [...budget.regions, { region, why }],
    };
  }
  return {
    count,
    drawn: reached,
    regions: [...budget.regions, { region, why: null }],
  };
};

export const expandedBoard = (
  regions: readonly Region[],
  components: ComponentCatalogue,
): ExpandedBoard => {
  const walked: Walked = new Map();
  const budget = regions.reduce<Budget>(
    (sum, region) =>
      placedIn(sum, region, expansionIn(region, components, walked)),
    { count: 0, drawn: 0, regions: [] },
  );
  return { count: budget.count, regions: budget.regions };
};

export type Template = {
  readonly id: string;
  readonly regions: readonly Region[];
};

export type Refused = {
  readonly kind: "refused";
  readonly reasons: readonly string[];
};
export type Parsed =
  { readonly kind: "template"; readonly template: Template } | Refused;

export const TEMPLATE_KEYS = ["id", "regions"];
export const REGION_KEYS = ["id", "title", "component", "source"];
export const DECLARED_REGION_KEYS = ["id", "title", "component", "params"];
export const SOURCE_KEYS = ["name", "params"];

const names = (record: object): string => Object.keys(record).sort().join(", ");
const kept = (reasons: readonly (string | null)[]): string[] =>
  reasons.filter((reason): reason is string => reason !== null);
const strangers = (
  record: Record<string, unknown>,
  allowed: readonly string[],
  say: (key: string) => string,
): string[] =>
  Object.keys(record)
    .filter((key) => !allowed.includes(key))
    .map(say);

export const sourceKey = (source: SourceBinding): string =>
  JSON.stringify([
    source.name,
    Object.keys(source.params)
      .sort()
      .map((param) => [param, source.params[param]]),
  ]);

const fitReasons = (
  where: string,
  component: string,
  name: string,
  catalogue: SourceCatalogue,
): string[] => {
  if (!isComponent(component)) return [];
  const fits = Object.keys(catalogue).filter(
    (source) => catalogue[source]!.shape === COMPONENTS[component],
  );
  return fits.includes(name)
    ? []
    : [
        `${where}: ${component} cannot show ${name}. Sources it can show: ${fits.join(", ")}.`,
      ];
};

const notSourceReason = (
  where: string,
  name: string,
  catalogue: SourceCatalogue,
): string =>
  `${where}: "${name}" is not a source. The sources are: ${names(catalogue)}.`;

const innerSourceReasons = (
  where: string,
  id: ComponentId,
  catalogue: Catalogue,
  path: readonly ComponentId[],
): string[] =>
  (declaredComponentOf(catalogue, id)?.regions ?? []).flatMap((region) => {
    const inner = `${where}: ${id}'s region "${region.id}"`;
    if (!bindsSource(region))
      return path.includes(region.component)
        ? []
        : innerSourceReasons(inner, region.component, catalogue, [
            ...path,
            region.component,
          ]);
    return Object.hasOwn(catalogue.sources, region.source.name)
      ? []
      : [notSourceReason(inner, region.source.name, catalogue.sources)];
  });

export type TemplateOf = "board" | "component";

const passedOnReasons = (
  where: string,
  named: string,
  params: Params,
  of: TemplateOf,
): string[] => {
  if (of === "component") return [];
  const passed = Object.keys(params).filter(
    (param) => takenParam(params[param]!) !== null,
  );
  return passed.map(
    (param) =>
      `${where}: ${named} is given ${JSON.stringify(params[param])} for ${param}, and only a component passes a parameter on: give it the value itself.`,
  );
};

const sourceReasons = (
  where: string,
  component: string,
  source: SourceBinding,
  catalogue: SourceCatalogue,
  of: TemplateOf,
): string[] => {
  const extra = strangers(
    source,
    SOURCE_KEYS,
    (key) =>
      `${where}: the source has "${key}", which it does not take. It takes: ${SOURCE_KEYS.join(", ")}.`,
  );
  const entry = catalogue[source.name];
  if (entry === undefined || !Object.hasOwn(catalogue, source.name))
    return [...extra, notSourceReason(where, source.name, catalogue)];
  const fit = fitReasons(where, component, source.name, catalogue);
  return [
    ...extra,
    ...fit,
    ...[
      ...paramWords(source.name, entry.params, source.params),
      ...kindsWords(source),
    ].map((words) => `${where}: ${words}`),
    ...passedOnReasons(where, source.name, source.params, of),
  ];
};

const tooLong = (what: string, value: unknown, most: number): string | null =>
  typeof value === "string" && value.length > most
    ? `${what} is at most ${most} characters, not ${value.length}. Use a shorter one.`
    : null;

const paramSizeReasons = (
  where: string,
  taker: string,
  params: Record<string, unknown>,
): string[] => {
  const keys = Object.keys(params);
  if (keys.length > PARAMS_PER_SOURCE)
    return [
      `${where}: ${taker} takes at most ${PARAMS_PER_SOURCE} parameters, not ${keys.length}. Remove some.`,
    ];
  return kept(
    keys.flatMap((key) => {
      const name = tooLong(`${where}: a parameter's name`, key, PARAM_LENGTH);
      return name === null
        ? [
            tooLong(
              `${where}: the value of "${key}"`,
              params[key],
              PARAM_LENGTH,
            ),
          ]
        : [name];
    }),
  );
};

const sizeReasons = (
  where: string,
  input: Record<string, unknown>,
): string[] => {
  const source = isRecord(input.source) ? input.source : {};
  return kept([
    tooLong(`${where}: a title`, input.title, TITLE_LENGTH),
    tooLong(`${where}: a source's name`, source.name, SOURCE_NAME_LENGTH),
    ...(isRecord(source.params)
      ? paramSizeReasons(where, "a source", source.params)
      : []),
    ...(isRecord(input.params)
      ? paramSizeReasons(where, "a component", input.params)
      : []),
  ]);
};

const regionsReason = (count: number): string | null =>
  count > REGIONS_PER_TEMPLATE
    ? `A template holds at most ${REGIONS_PER_TEMPLATE} regions, not ${count}. Remove one first.`
    : null;

const givenReasons = (
  where: string,
  input: Record<string, unknown>,
  id: ComponentId,
  component: DeclaredComponent | null,
  of: TemplateOf,
): readonly string[] => {
  if (component === null) return [];
  const given = (isRecord(input.params) ? input.params : {}) as Params;
  return [
    ...paramWords(id, component.params, given).map(
      (words) => `${where}: ${words}`,
    ),
    ...passedOnReasons(where, id, given, of),
  ];
};

const declaredReasons = (
  where: string,
  input: Record<string, unknown>,
  id: ComponentId,
  catalogue: Catalogue,
  of: TemplateOf,
): string[] =>
  kept([
    ...strangers(
      input,
      DECLARED_REGION_KEYS,
      (key) =>
        `${where} has "${key}", which a region showing a declared component does not take. It takes: ${DECLARED_REGION_KEYS.join(", ")}.`,
    ),
    declaredComponentOf(catalogue, id) === null
      ? `${where}: ${unknownComponentWords(id, Object.keys(catalogue.components))}.`
      : null,
    ...givenReasons(where, input, id, declaredComponentOf(catalogue, id), of),
    ...innerSourceReasons(where, id, catalogue, [id]),
  ]);

const declaredIdOf = (component: unknown): ComponentId | null => {
  if (typeof component !== "string") return null;
  const parsed = ComponentId.parse(component);
  return parsed.kind === "id" ? parsed.id : null;
};

const regionWhere = (input: unknown, index: number): string =>
  isRecord(input) && isWords(input.id)
    ? `Region "${input.id}"`
    : `Region ${index + 1}`;

const regionReasons = (
  written: unknown,
  index: number,
  catalogue: Catalogue,
  of: TemplateOf,
): string[] => {
  const faults = writtenRegionFaults(written);
  if (faults.length > 0)
    return faults.map((fault) => `${regionWhere(written, index)}: ${fault}.`);
  const input = written as Record<string, unknown> & { readonly id: string };
  const longId = tooLong(
    `Region ${index + 1}: an id`,
    input.id,
    REGION_ID_LENGTH,
  );
  if (longId !== null) return [longId];
  const where = `Region "${input.id}"`;
  const sizes = sizeReasons(where, input);
  if (sizes.length > 0) return sizes;
  const declared = declaredIdOf(input.component);
  if (declared !== null)
    return declaredReasons(where, input, declared, catalogue, of);
  const component = input.component as string;
  return kept([
    ...strangers(
      input,
      REGION_KEYS,
      (key) =>
        `${where} has "${key}", which a region does not take. It takes: ${REGION_KEYS.join(", ")}.`,
    ),
    isComponent(component)
      ? null
      : `${where}: "${component}" is not a component. The components are: ${names(COMPONENTS)}.`,
    ...sourceReasons(
      where,
      component,
      input.source as SourceBinding,
      catalogue.sources,
      of,
    ),
  ]);
};

const shown = (
  placed: Omit<ShowsDeclared, "component">,
  component: ComponentId,
  takes: readonly string[],
  given: Record<string, unknown>,
): DeclaredRegion =>
  takes.length === 0
    ? { ...placed, component }
    : {
        ...placed,
        component,
        params: Object.fromEntries(
          takes.map((param) => [param, given[param] as string]),
        ),
      };

const regionOf = (
  input: Record<string, unknown>,
  catalogue: Catalogue,
): Region => {
  const placed = {
    id: input.id as string,
    title: input.title as string | null,
  };
  const declared = declaredIdOf(input.component);
  if (declared !== null)
    return shown(
      placed,
      declared,
      declaredComponentOf(catalogue, declared)!.params,
      isRecord(input.params) ? input.params : {},
    );
  const source = input.source as SourceBinding;
  return {
    ...placed,
    component: input.component as string,
    source: {
      name: source.name,
      params: Object.fromEntries(
        catalogue.sources[source.name]!.params.map((param) => [
          param,
          source.params[param]!,
        ]),
      ),
    },
  };
};

const layoutWords = (regions: readonly Region[]): string =>
  `The regions are: ${regions.map((region) => `"${region.id}"`).join(", ")}.`;

const missingRegion = (template: Template, id: string): Refused => ({
  kind: "refused",
  reasons: [`There is no region "${id}". ${layoutWords(template.regions)}`],
});

const twiceIn = (template: Template, id: unknown): string[] =>
  template.regions.some((each) => each.id === id)
    ? [`Two regions are called "${id}".`]
    : [];

export const addRegion = (
  template: Template,
  region: unknown,
  catalogue: Catalogue,
): Parsed => {
  const index = template.regions.length;
  const crowded = regionsReason(index + 1);
  if (crowded !== null) return { kind: "refused", reasons: [crowded] };
  const faults = regionReasons(region, index, catalogue, "board");
  if (!isRecord(region)) return { kind: "refused", reasons: faults };
  const reasons = [...faults, ...twiceIn(template, region.id)];
  if (reasons.length > 0) return { kind: "refused", reasons };
  const added = regionOf(region, catalogue);
  const regions = [...template.regions, added];
  const count = expandedBoard(regions, catalogue.components).count;
  if (count > REGIONS_PER_BOARD)
    return {
      kind: "refused",
      reasons: [
        `A board draws at most ${REGIONS_PER_BOARD} regions, counting those inside the components it shows, not ${count}. Remove one first.`,
      ],
    };
  return { kind: "template", template: { ...template, regions } };
};

const twiceNamed = (regions: readonly Region[]): string[] => {
  const ids = regions.map((region) => region.id);
  return [...new Set(ids.filter((id, index) => ids.indexOf(id) !== index))].map(
    (id) => `Two regions are called "${id}".`,
  );
};

export const parseTemplate = (
  input: unknown,
  catalogue: Catalogue,
  of: TemplateOf,
): Parsed => {
  if (!isRecord(input))
    return { kind: "refused", reasons: ["A template must be a record."] };
  const regions: readonly unknown[] = Array.isArray(input.regions)
    ? input.regions
    : [];
  const reasons = kept([
    ...strangers(
      input,
      TEMPLATE_KEYS,
      (key) =>
        `The template has "${key}", which it does not take. It takes: ${TEMPLATE_KEYS.join(", ")}.`,
    ),
    typeof input.id === "string" && input.id !== ""
      ? null
      : "A template needs an id.",
    Array.isArray(input.regions)
      ? null
      : "A template's regions must be a list.",
    regionsReason(regions.length),
    ...regions.flatMap((region, index) =>
      regionReasons(region, index, catalogue, of),
    ),
  ]);
  if (reasons.length > 0 || typeof input.id !== "string")
    return { kind: "refused", reasons };
  const read = regions.map((region) =>
    regionOf(region as Record<string, unknown>, catalogue),
  );
  const twice = twiceNamed(read);
  if (twice.length > 0) return { kind: "refused", reasons: twice };
  return { kind: "template", template: { id: input.id, regions: read } };
};

const removeRegion = (template: Template, id: string): Parsed => {
  if (!template.regions.some((region) => region.id === id))
    return missingRegion(template, id);
  return {
    kind: "template",
    template: {
      ...template,
      regions: template.regions.filter((region) => region.id !== id),
    },
  };
};

export type BoardEdit =
  | { readonly kind: "add"; readonly region: Region }
  | { readonly kind: "remove"; readonly region: string };

export type Edited =
  | {
      readonly kind: "edited";
      readonly edit: BoardEdit;
      readonly template: Template;
    }
  | Refused;

export const EDIT_KEYS = {
  add: ["kind", "region"],
  remove: ["kind", "region"],
} as const;

type EditKind = keyof typeof EDIT_KEYS;

const refusedFor = (reasons: readonly string[]): Refused => ({
  kind: "refused",
  reasons,
});

const editedAs = (
  outcome: Parsed,
  edit: (template: Template) => BoardEdit,
): Edited =>
  outcome.kind === "refused"
    ? outcome
    : {
        kind: "edited",
        edit: edit(outcome.template),
        template: outcome.template,
      };

const editOf = (
  template: Template,
  kind: EditKind,
  input: Record<string, unknown>,
  catalogue: Catalogue,
): Edited => {
  if (kind === "add") {
    const outcome = addRegion(template, input.region, catalogue);
    return editedAs(outcome, (after) => ({
      kind,
      region: after.regions.at(-1)!,
    }));
  }
  if (typeof input.region !== "string" || input.region === "")
    return refusedFor([`The ${kind} edit must name a region.`]);
  const id = input.region;
  return editedAs(removeRegion(template, id), () => ({ kind, region: id }));
};

export const editTemplate = (
  template: Template,
  input: unknown,
  catalogue: Catalogue,
): Edited => {
  if (
    !isRecord(input) ||
    typeof input.kind !== "string" ||
    !Object.hasOwn(EDIT_KEYS, input.kind)
  ) {
    return refusedFor([
      `An edit is one of: ${Object.keys(EDIT_KEYS).join(", ")}.`,
    ]);
  }
  const kind = input.kind as EditKind;
  const taken: readonly string[] = EDIT_KEYS[kind];
  const extra = strangers(
    input,
    taken,
    (key) =>
      `The ${kind} edit has "${key}", which it does not take. It takes: ${taken.join(", ")}.`,
  );
  if (extra.length > 0) return refusedFor(extra);
  return editOf(template, kind, input, catalogue);
};
