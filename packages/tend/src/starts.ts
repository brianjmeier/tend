import {
  componentId,
  declaredIn,
  HOME_BOARD,
  KNOWN_BY,
  WORKER_BOARD,
  goneWords,
  lockedBoard,
  nameOfComponent,
  toolkitOfComponent,
  undeclaredWords,
  closest,
  type ComponentCatalogue,
  type ComponentId,
  type GardenBoard,
  type Region,
  type RoleId,
  type Shape,
  type SourceCatalogue,
  type Template,
  type TendyId,
} from "../../protocol/src/index";
import type { Code } from "./holding";
import { sourceName, type ToolkitId } from "./ids";
import type { Role, UnplacedBoard } from "./role";
import type { PublishedSource } from "./tend";
import { isShape, type Published, type Toolkit } from "./toolkit";

export type Starts = { readonly role: RoleId; readonly component: ComponentId };

export type KeptStart = Starts & { readonly at: TendyId };

export type StartSkipped = {
  readonly component: ComponentId;
  readonly at: TendyId;
  readonly why: string;
};

export type Started = {
  readonly component: ComponentId | null;
  readonly from:
    | { readonly kind: "garden"; readonly at: TendyId }
    | { readonly kind: "role" };
  readonly skipped: readonly StartSkipped[];
};

const NO_ROLE = "none";

export const componentCatalogue = (
  toolkits: Iterable<Toolkit>,
): ComponentCatalogue =>
  Object.fromEntries(
    [...toolkits].flatMap((toolkit) =>
      Object.keys(toolkit.components).map(
        (name) =>
          [componentId(toolkit.id, name), toolkit.components[name]!] as const,
      ),
    ),
  );

type OnBoards = Published & { readonly shape: Shape };

const onBoards = (toolkit: Toolkit): readonly OnBoards[] =>
  toolkit.publishes.filter((one): one is OnBoards => isShape(one.shape));

export const toolkitSources = (toolkits: Iterable<Toolkit>): SourceCatalogue =>
  Object.fromEntries(
    [...toolkits].flatMap((toolkit) =>
      onBoards(toolkit).map(
        (one) =>
          [
            sourceName(toolkit.id, one.name),
            {
              shape: one.shape,
              params: one.readsFor.kind === "garden" ? one.readsFor.params : [],
            },
          ] as const,
      ),
    ),
  );

export const publishedSources = (
  toolkits: Iterable<Toolkit>,
): readonly PublishedSource[] =>
  [...toolkits].flatMap((toolkit) =>
    onBoards(toolkit).map((one) => ({
      source: sourceName(toolkit.id, one.name),
      toolkit: toolkit.name,
      shape: one.shape,
      params: one.readsFor.kind === "garden" ? one.readsFor.params : [],
    })),
  );

export const knownBySources = (
  toolkits: Iterable<Toolkit>,
): ReadonlySet<string> =>
  new Set(
    [...toolkits].flatMap((toolkit) =>
      toolkit.publishes
        .filter((one) => one.shape === KNOWN_BY)
        .map((one) => sourceName(toolkit.id, one.name)),
    ),
  );

export const declaredComponents = (
  toolkits: Iterable<Toolkit>,
): readonly ComponentId[] =>
  Object.keys(componentCatalogue(toolkits)) as ComponentId[];

export const componentOf = (
  code: Pick<Code, "toolkit">,
  id: ComponentId,
): readonly Region[] | null => {
  const toolkit = code.toolkit(toolkitOfComponent(id));
  return toolkit === null
    ? null
    : (declaredIn(componentCatalogue([toolkit]), id)?.regions ?? null);
};

const takesWords = (params: readonly string[]): string =>
  params.length === 1
    ? `the parameter ${params[0]}`
    : `the parameters ${params.join(", ")}`;

const takingWords = (
  id: ComponentId,
  catalogue: ComponentCatalogue,
): string | null => {
  const params = declaredIn(catalogue, id)?.params ?? [];
  return params.length === 0
    ? null
    : `${id}, which takes ${takesWords(params)}, and a role's board is given none: start it from a component that takes none`;
};

export const ROLES_BOARD_TITLE = "The board each role starts from here";

export const startRefusal = (
  roles: readonly RoleId[],
  toolkits: readonly Toolkit[],
  pair: Starts,
): string | null => {
  if (!roles.includes(pair.role))
    return `no role is called ${JSON.stringify(pair.role)} to start its board from ${pair.component}: the closest are ${closest(pair.role, roles).join(", ")}`;
  const declared = declaredComponents(toolkits);
  if (!declared.includes(pair.component))
    return undeclaredWords(pair.component, declared);
  const taking = takingWords(pair.component, componentCatalogue(toolkits));
  return taking === null
    ? null
    : `${pair.role} cannot start its board from ${taking}`;
};

export const boardOfRole = (role: Pick<Role, "board">): ComponentId | null =>
  typeof role.board === "string" ? role.board : null;

const RENAMED =
  "template is named board now, and names the component the board starts from with its toolkit";

const unplacedWords = (board: UnplacedBoard): string =>
  board.field === "template"
    ? RENAMED
    : `board ${JSON.stringify(board.written)} names a component without its toolkit`;

const toWrite = (
  board: UnplacedBoard,
  named: readonly ComponentId[],
): string => {
  const wrote =
    board.field === "template"
      ? ` where you wrote template: ${JSON.stringify(board.written)}`
      : "";
  if (named.length > 0)
    return `: write ${named.map((id) => `board: ${JSON.stringify(id)}`).join(" or ")}${wrote}`;
  return `, and no loaded toolkit declares one called ${board.written}: write board: "<toolkit>.${board.written}"${wrote}, naming the toolkit that declares it`;
};

export const boardRefusal = (
  role: Role,
  catalogue: ComponentCatalogue,
): string | null => {
  const board = role.board;
  const declared = Object.keys(catalogue) as ComponentId[];
  if (typeof board === "string" && !declared.includes(board))
    return `${role.id} starts its board from ${board}, which no toolkit declares: the closest are ${closest(board, declared).join(", ")}`;
  if (typeof board === "string") {
    const taking = takingWords(board, catalogue);
    return taking === null
      ? null
      : `${role.id} starts its board from ${taking}`;
  }
  const named = declared.filter(
    (id) => id === board.written || nameOfComponent(id) === board.written,
  );
  return `role "${role.id}": ${unplacedWords(board)}${toWrite(board, named)}`;
};

export const startOf = (
  code: Code,
  role: RoleId,
  kept: readonly KeptStart[],
): Started => {
  const mine = kept.filter((pair) => pair.role === role);
  const picked = mine.findIndex(
    (pair) => componentOf(code, pair.component) !== null,
  );
  const passed = picked === -1 ? mine : mine.slice(0, picked);
  const skipped = passed.map((pair) => ({
    component: pair.component,
    at: pair.at,
    why: goneWords(pair.component),
  }));
  if (picked !== -1)
    return {
      component: mine[picked]!.component,
      from: { kind: "garden", at: mine[picked]!.at },
      skipped,
    };
  const own = code.role(role);
  return {
    component: own === null ? null : boardOfRole(own),
    from: { kind: "role" },
    skipped,
  };
};

export const startsOf = (
  tendy: {
    readonly id: TendyId;
    readonly parent: TendyId | null;
    readonly role: RoleId;
  },
  kept: readonly KeptStart[],
): readonly KeptStart[] =>
  tendy.parent === null
    ? [...kept, { role: tendy.role, component: HOME_BOARD, at: tendy.id }]
    : kept;

const declaredTemplate = (
  code: Pick<Code, "toolkit">,
  id: ComponentId,
): string | null => {
  const toolkit = code.toolkit(toolkitOfComponent(id));
  return toolkit === null
    ? null
    : declaredIn(toolkit.templates, nameOfComponent(id));
};

const PAGED = /^\s*(\w+)\s*=\s*(?:Page|Listed)\("([^"]*)"\)\s*$/;

const LIST = /\[([^[\]]*)\]/g;

const withoutName = (text: string, name: string): string =>
  text.replace(LIST, (list: string, held: string) => {
    const names = held.split(",").map((one) => one.trim());
    return names.includes(name)
      ? `[${names.filter((one) => one !== name).join(", ")}]`
      : list;
  });

const pagedOver = (template: string, regions: readonly Region[]): string => {
  const missing = template.split("\n").flatMap((line) => {
    const paged = PAGED.exec(line);
    return paged === null || regions.some((region) => region.id === paged[2])
      ? []
      : [{ line, name: paged[1]! }];
  });
  const kept = template
    .split("\n")
    .filter((line) => !missing.some((one) => one.line === line));
  return missing.reduce(
    (text, one) => withoutName(text, one.name),
    kept.join("\n"),
  );
};

export const templateOf = (
  code: Pick<Code, "toolkit">,
  id: ComponentId | null,
): string | null => {
  if (id === null) return null;
  const own = declaredTemplate(code, id);
  if (own !== null) return own;
  const worker = declaredTemplate(code, WORKER_BOARD);
  return worker === null
    ? null
    : pagedOver(worker, componentOf(code, id) ?? []);
};

export const startedFrom = (
  code: Code,
  role: RoleId,
  kept: readonly KeptStart[],
): ComponentId | null => startOf(code, role, kept).component;

const layoutOf = (
  code: Pick<Code, "toolkit">,
  from: ComponentId | null,
): Template => {
  const regions = from === null ? null : componentOf(code, from);
  return { id: from ?? NO_ROLE, regions: [...(regions ?? [])] };
};

const sharedBoardsCache = new WeakMap<Code, Map<string, GardenBoard>>();

const keptKeyOf = (role: RoleId, kept: readonly KeptStart[]): string => {
  if (kept.length === 0) return role;
  let key: string = role;
  for (let i = 0; i < kept.length; i += 1) {
    const one = kept[i]!;
    key += `\0${one.role}:${one.component}:${one.at}`;
  }
  return key;
};

/** Cached immutable starter board for read-only daemon rendering (avoids repeated structuredClone). */
export const startedBoardShared = (
  code: Code,
  role: RoleId,
  kept: readonly KeptStart[],
): GardenBoard => {
  let byKey = sharedBoardsCache.get(code);
  const key = keptKeyOf(role, kept);
  const known = byKey?.get(key);
  if (known !== undefined) return known;
  const board = lockedBoard(
    structuredClone(layoutOf(code, startedFrom(code, role, kept))),
  );
  if (byKey === undefined) {
    byKey = new Map();
    sharedBoardsCache.set(code, byKey);
  }
  if (byKey.size > 1024) byKey.clear();
  byKey.set(key, board);
  return board;
};

export const startedBoard = (
  code: Code,
  role: RoleId,
  kept: readonly KeptStart[],
): GardenBoard =>
  lockedBoard(structuredClone(layoutOf(code, startedFrom(code, role, kept))));

export type StartingBoard = {
  readonly layout: Template;
  readonly program: string | null;
};

/** The board each component of the loaded toolkits gives, as their code has it and before anyone wrote on it. */
export const startingBoards = (
  toolkits: readonly Toolkit[],
): readonly StartingBoard[] => {
  const byId = new Map(toolkits.map((one) => [one.id, one]));
  const code = { toolkit: (id: ToolkitId) => byId.get(id) ?? null };
  return declaredComponents(toolkits).map((id) => ({
    layout: layoutOf(code, id),
    program: templateOf(code, id),
  }));
};
