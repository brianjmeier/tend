import {
  isRecord,
  nameOfComponent,
  roleNameIn,
  type BoardKit,
  type CarryRole,
  type ComponentId,
  type Json,
  type KeptBoard,
  type RoleBoard,
  type RoleId,
  type RolesStarted,
  type TendyId,
} from "../../protocol/src/index";

export type StartsReading =
  | { readonly kind: "reading" }
  | { readonly kind: "read"; readonly started: RolesStarted }
  | { readonly kind: "refused"; readonly why: string };

export type OwnPair = {
  readonly role: RoleId;
  readonly component: ComponentId;
  readonly nth: number;
};

export type StartNote = {
  readonly tone: "fault" | "quiet";
  readonly words: string;
};

export type StartLine = {
  readonly component: ComponentId;
  readonly at: TendyId;
  readonly label: string;
  readonly words: string;
  readonly note: StartNote | null;
  readonly removes: OwnPair | null;
};

export type StartPick = {
  readonly component: ComponentId;
  readonly label: string;
  readonly chosen: boolean;
};

export type StartRow = {
  readonly role: RoleId;
  readonly name: string;
  readonly gone: string | null;
  readonly said: string | null;
  readonly head: StartLine | null;
  readonly lines: readonly StartLine[];
  readonly word: string;
  readonly picks: readonly (readonly StartPick[])[];
  readonly replaces: OwnPair | null;
};

export type StartRoleOffer = { readonly role: RoleId; readonly label: string };

export type StartsView =
  | { readonly kind: "reading"; readonly words: string }
  | { readonly kind: "refused"; readonly words: string }
  | {
      readonly kind: "read";
      readonly none: string | null;
      readonly rows: readonly StartRow[];
      readonly roles: readonly StartRoleOffer[];
    };

const READING = "Reading the board each role starts from here.";

const NONE_CHOSEN = "Every role starts from its own board here.";

const CHOOSE_A_BOARD = "Choose a board";

type Seen = {
  readonly roles: readonly CarryRole[];
  readonly kits: readonly BoardKit[];
  readonly here: TendyId;
  readonly nameOf: (at: TendyId) => string;
};

const roleName = (seen: Seen, role: RoleId): string =>
  roleNameIn(seen.roles, role);

const kitLabel = (seen: Seen, kit: BoardKit): string => {
  const twinned = seen.kits.some(
    (other) => other.id !== kit.id && other.name === kit.name,
  );
  const named = twinned ? `${kit.name} (${kit.id})` : kit.name;
  return kit.from === "yours" ? `${named}, from your folder` : named;
};

const kitOf = (seen: Seen, component: ComponentId): BoardKit | null =>
  seen.kits.find((kit) => kit.components.includes(component)) ?? null;

const componentLabel = (seen: Seen, component: ComponentId): string => {
  const kit = kitOf(seen, component);
  return kit === null
    ? component
    : `${kitLabel(seen, kit)} · ${nameOfComponent(component)}`;
};

const sentence = (words: string): string =>
  `${words.charAt(0).toUpperCase()}${words.slice(1)}.`;

const noteOf = (
  seen: Seen,
  started: RoleBoard,
  pair: KeptBoard,
  used: KeptBoard | null,
): StartNote | null => {
  const passed = started.skipped.find(
    (one) => one.component === pair.component && one.at === pair.at,
  );
  if (passed !== undefined)
    return { tone: "fault", words: `Passed over: ${passed.why}.` };
  if (kitOf(seen, pair.component) === null)
    return {
      tone: "fault",
      words: sentence(`no loaded toolkit declares ${pair.component} now`),
    };
  return pair === used
    ? null
    : { tone: "quiet", words: "Not used: the pair above it comes first." };
};

const usedIn = (started: RoleBoard): KeptBoard | null => {
  const from = started.from;
  if (from.kind === "role") return null;
  return (
    started.kept.find(
      (pair) => pair.component === started.component && pair.at === from.at,
    ) ?? null
  );
};

const nthsHere = (
  seen: Seen,
  kept: readonly KeptBoard[],
): readonly (number | null)[] =>
  kept.map((pair, at) =>
    pair.at === seen.here
      ? kept.slice(0, at).filter((before) => before.at === seen.here).length
      : null,
  );

const lineOf = (
  seen: Seen,
  started: RoleBoard,
  pair: KeptBoard,
  used: KeptBoard | null,
  nth: number | null,
): StartLine => ({
  component: pair.component,
  at: pair.at,
  label: componentLabel(seen, pair.component),
  words:
    nth === null
      ? `Chosen in ${seen.nameOf(pair.at)}: change it there`
      : "Chosen here",
  note: noteOf(seen, started, pair, used),
  removes:
    nth === null
      ? null
      : { role: started.role, component: pair.component, nth },
});

const saidOf = (seen: Seen, started: RoleBoard): string | null => {
  if (
    started.from.kind !== "role" ||
    started.component === null ||
    started.kept.length === 0
  )
    return null;
  return `Starts from its own board, ${componentLabel(seen, started.component)}.`;
};

const picksOf = (
  seen: Seen,
  chosen: ComponentId | null,
): readonly (readonly StartPick[])[] =>
  [...seen.kits]
    .sort(
      (one, other) =>
        one.name.localeCompare(other.name) || one.id.localeCompare(other.id),
    )
    .map((kit) =>
      kit.components.map((component) => ({
        component,
        label: componentLabel(seen, component),
        chosen: component === chosen,
      })),
    );

const NOTHING_KEPT = (role: RoleId): RoleBoard => ({
  role,
  component: null,
  from: { kind: "role" },
  skipped: [],
  kept: [],
});

const replacedBy = (
  lines: readonly StartLine[],
  kept: readonly KeptBoard[],
  used: KeptBoard | null,
): OwnPair | null => {
  const inUse =
    used === null ? null : (lines[kept.indexOf(used)]?.removes ?? null);
  return inUse ?? lines.find((line) => line.removes !== null)?.removes ?? null;
};

const rowOf = (seen: Seen, started: RoleBoard): StartRow => {
  const loaded = seen.roles.some((one) => one.id === started.role);
  const used = usedIn(started);
  const nths = nthsHere(seen, started.kept);
  const all = started.kept.map((pair, at) =>
    lineOf(seen, started, pair, used, nths[at] ?? null),
  );
  const replaces = replacedBy(all, started.kept, used);
  const head = all.length === 1 ? all[0]! : null;
  const shown =
    head ??
    all.find((line) => replaces !== null && line.removes === replaces) ??
    null;
  return {
    role: started.role,
    name: roleName(seen, started.role),
    gone: loaded
      ? null
      : `No role called ${roleName(seen, started.role)} is loaded now.`,
    said: loaded ? saidOf(seen, started) : null,
    head,
    lines: all.length > 1 ? all : [],
    word: shown === null ? CHOOSE_A_BOARD : shown.label,
    picks: loaded ? picksOf(seen, replaces?.component ?? null) : [],
    replaces,
  };
};

export const startsOf = (
  reading: StartsReading,
  here: TendyId,
  nameOf: (at: TendyId) => string,
  adding: RoleId | null,
): StartsView => {
  if (reading.kind === "reading") return { kind: "reading", words: READING };
  if (reading.kind === "refused")
    return { kind: "refused", words: reading.why };
  const { roles, kits, started } = reading.started;
  const seen: Seen = { roles, kits, here, nameOf };
  const added =
    adding === null || started.some((one) => one.role === adding)
      ? []
      : [NOTHING_KEPT(adding)];
  const rows = [...started, ...added].map((one) => rowOf(seen, one));
  const others = roles
    .filter((one) => !rows.some((row) => row.role === one.id))
    .map((one) => ({ role: one.id, label: one.name }));
  return {
    kind: "read",
    none: rows.length === 0 ? NONE_CHOSEN : null,
    rows,
    roles: kits.length === 0 ? [] : others,
  };
};

const sameRole = (item: Json, role: RoleId): boolean =>
  isRecord(item) && item.role === role;

const placeOf = (kept: readonly Json[], pair: OwnPair): number => {
  const at = kept
    .map((item, index) => (sameRole(item, pair.role) ? index : -1))
    .filter((index) => index !== -1)[pair.nth];
  const item = at === undefined ? null : kept[at];
  return at !== undefined && isRecord(item) && item.component === pair.component
    ? at
    : -1;
};

export const startPicked = (
  kept: readonly Json[],
  role: RoleId,
  component: ComponentId,
  replaces: OwnPair | null,
): readonly Json[] => {
  const written = { role, component };
  const at = replaces === null ? -1 : placeOf(kept, replaces);
  return at === -1
    ? [...kept, written]
    : kept.map((item, index) => (index === at ? written : item));
};

export const startRemoved = (
  kept: readonly Json[],
  pair: OwnPair,
): readonly Json[] => {
  const at = placeOf(kept, pair);
  return kept.filter((_, index) => index !== at);
};
