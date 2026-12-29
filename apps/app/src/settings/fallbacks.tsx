import { useState, type ReactNode } from "react";

import {
  accountCardWords,
  modelOfTarget,
  type ModelOrder,
  decodeWith,
  duplicatePool,
  duplicatePoolWords,
  fallbackPoolCodec,
  keptPoolsOf,
  LadderName,
  mapNameKey,
  pickedCredential,
  poolAppliesClash,
  poolRepeatsNearer,
  roleNameOf,
  sameCredential,
  sameJson,
  SettingId,
  targetOf,
  type AppliesNamer,
  type FallbackPool,
  type Json,
  type MapApplies,
  type PickedCredential,
  type PickEntry,
  type ProgramName,
  type RoleId,
  type RoleInfo,
  type RouteOf,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import { FIELD } from "../kit/field";
import { ModelOrderEditor } from "../kit/model-order";
import type { Measure } from "../kit/measure";

import { Press } from "../kit/primitives";
import { useRemoves } from "../kit/removes";
import { listedShown, READING_NAME } from "../kit/program-mark";
import type { Notice } from "../kit/refusal";
import { entriesOf, type PickerHost } from "../kit/route-picker";
import { Segmented } from "../kit/segmented";
import { SourceChip, type Mark } from "../kit/source-mark";
import { allPicks, type MachinePicks } from "./machine-picks";
import { Note } from "./note";
import { without } from "./edits";

export const MODELS_LADDERS = SettingId.spelled("models.ladders");

type Write = (own: readonly Json[]) => Promise<Notice | null>;

type Choice<T> = { readonly value: T; readonly label: string };

type Machines = readonly Choice<string>[];

export type KeptMap = { readonly value: Json; readonly keptAbove: Mark | null };

export type MapOffers = {
  readonly picks: MachinePicks;
  readonly machines: Machines;
  readonly roles: readonly Choice<RoleId>[];
  readonly gardens: readonly Choice<TendyId>[];
  readonly known: readonly Choice<TendyId>[];
};

export type FallbackMapsProps = {
  readonly earlierOnly?: boolean;
  readonly maps: readonly KeptMap[];
  readonly was: readonly KeptMap[] | null;
  readonly offers: MapOffers;
  readonly picker: PickerHost;
  readonly measure: Measure;
  readonly write: Write;
};

export const mapRolesOf = (
  roles: readonly RoleInfo[],
): readonly Choice<RoleId>[] =>
  roles.map((role) => ({ value: role.id, label: role.name }));

type Pool = FallbackPool<PickedCredential>;

const sameRoute = (
  a: RouteOf<PickedCredential>,
  b: RouteOf<PickedCredential>,
): boolean =>
  a.program === b.program &&
  sameCredential(a.credential, b.credential) &&
  a.model === b.model &&
  a.effort === b.effort;

const GONE_GARDEN = "a garden no longer here";

const namerOf = (offers: MapOffers): AppliesNamer => ({
  role: (role) =>
    offers.roles.find((one) => one.value === role)?.label ?? roleNameOf(role),
  garden: (garden) =>
    offers.known.find((one) => one.value === garden)?.label ?? GONE_GARDEN,
});

const appliesLabel = (applies: MapApplies, offers: MapOffers): string => {
  const namer = namerOf(offers);
  if (applies.kind === "everything") return "Everything";
  if (applies.kind === "roles")
    return applies.roles.length === 0
      ? "No roles"
      : `Roles: ${applies.roles.map(namer.role).join(", ")}`;
  return applies.gardens.length === 0
    ? "No gardens"
    : `Gardens: ${applies.gardens.map(namer.garden).join(", ")}`;
};

const capital = (words: string) =>
  words.charAt(0).toUpperCase() + words.slice(1);
type PoolRowData = {
  readonly pool: Pool;
  readonly keptAbove: Mark | null;
  readonly ownIndex: number | null;
};

const readPoolsFrom = (
  maps: readonly KeptMap[],
  named: (program: ProgramName) => string,
): {
  readonly rows: readonly PoolRowData[];
  readonly own: readonly Pool[];
  readonly unread: readonly {
    readonly why: string;
    readonly ownIndex: number | null;
  }[];
} => {
  const ownItems = maps.filter((one) => one.keptAbove === null);
  const aboveItems = maps.filter((one) => one.keptAbove !== null);
  const decode = keptPoolsOf(pickedCredential, sameRoute, named);

  const ownDecoded = decode(ownItems.map((one) => one.value));
  const own: Pool[] =
    ownDecoded.kind === "decoded" ? [...ownDecoded.value] : [];
  const unread: { readonly why: string; readonly ownIndex: number | null }[] =
    ownDecoded.kind === "refused" ? [{ why: ownDecoded.why, ownIndex: 0 }] : [];

  const rows: PoolRowData[] = own.map((pool, index) => ({
    pool,
    keptAbove: null,
    ownIndex: index,
  }));

  for (const above of aboveItems) {
    const decoded = decode([above.value]);
    if (decoded.kind !== "decoded") continue;
    for (const pool of decoded.value) {
      if (!poolRepeatsNearer(pool, own))
        rows.push({ pool, keptAbove: above.keptAbove, ownIndex: null });
    }
  }
  return { rows, own, unread };
};

const offeredWith = <T,>(
  offers: readonly Choice<T>[],
  held: readonly T[],
  named: (value: T) => string,
): readonly Choice<T>[] => [
  ...offers,
  ...held
    .filter((one) => !offers.some((offer) => offer.value === one))
    .map((value) => ({ value, label: named(value) })),
];

function ScopeFields({
  offers,
  scope,
  roles,
  gardens,
  onScope,
  onRoles,
  onGardens,
}: {
  readonly offers: MapOffers;
  readonly scope: "everything" | "roles" | "gardens";
  readonly roles: readonly RoleId[];
  readonly gardens: readonly TendyId[];
  readonly onScope: (scope: "everything" | "roles" | "gardens") => void;
  readonly onRoles: (roles: readonly RoleId[]) => void;
  readonly onGardens: (gardens: readonly TendyId[]) => void;
}) {
  const namer = namerOf(offers);
  // What the pool held when Edit opened, so one no longer here stays a press after it is taken out.
  const [seen] = useState({ roles, gardens });
  return (
    <div className="flex flex-col gap-2">
      <Segmented
        label="Applies to"
        value={scope}
        options={[
          { value: "everything", label: "Everything" },
          { value: "roles", label: "Roles" },
          { value: "gardens", label: "Gardens" },
        ]}
        onChange={onScope}
      />
      {scope === "roles" ? (
        <div className="flex flex-wrap gap-1.5">
          {offeredWith(offers.roles, seen.roles, namer.role).map((role) => {
            const on = roles.includes(role.value);
            return (
              <button
                key={role.value}
                type="button"
                aria-pressed={on}
                className={`rounded-chip border px-2.5 py-1 text-meta touch:min-h-11 ${on ? "border-ink bg-ink text-surface" : "border-line bg-surface text-ink"}`}
                onClick={() =>
                  onRoles(
                    on
                      ? roles.filter((r) => r !== role.value)
                      : [...roles, role.value],
                  )
                }
              >
                {role.label}
              </button>
            );
          })}
        </div>
      ) : null}
      {scope === "gardens" ? (
        <div className="flex flex-wrap gap-1.5">
          {offeredWith(offers.gardens, seen.gardens, namer.garden).map(
            (garden) => {
              const on = gardens.includes(garden.value);
              return (
                <button
                  key={garden.value}
                  type="button"
                  aria-pressed={on}
                  className={`rounded-chip border px-2.5 py-1 text-meta touch:min-h-11 ${on ? "border-ink bg-ink text-surface" : "border-line bg-surface text-ink"}`}
                  onClick={() =>
                    onGardens(
                      on
                        ? gardens.filter((g) => g !== garden.value)
                        : [...gardens, garden.value],
                    )
                  }
                >
                  {garden.label}
                </button>
              );
            },
          )}
        </div>
      ) : null}
    </div>
  );
}

const availableAccounts = (offers: MapOffers) =>
  [...offers.picks.values()].flatMap((v) =>
    v.kind === "read" ? (v.options?.available ?? []) : [],
  );
const settingsOrder = (order: ModelOrder) => ({
  accounts: order.accounts ?? [],
  models: (order.models ?? []).map((step) => ({
    target: targetOf(step.model),
    effort: step.effort,
  })),
});
function PoolCard({
  row,
  offers,
  entries,
  readOnly,
  onSave,
  onRemove,
}: {
  readonly row: PoolRowData;
  readonly offers: MapOffers;
  readonly entries: readonly PickEntry[];
  readonly readOnly: boolean;
  readonly onSave: (next: Pool) => Promise<Notice | null>;
  readonly onRemove: (() => void) | null;
}) {
  const { pool } = row;
  const removes = useRemoves();
  const [editingMeta, setEditingMeta] = useState<Pool | null>(null);
  const [draftName, setDraftName] = useState(String(pool.name));
  const [draftScope, setDraftScope] = useState<
    "everything" | "roles" | "gardens"
  >(pool.applies.kind);
  const [draftRoles, setDraftRoles] = useState<readonly RoleId[]>(
    pool.applies.kind === "roles" ? pool.applies.roles : [],
  );
  const [draftGardens, setDraftGardens] = useState<readonly TendyId[]>(
    pool.applies.kind === "gardens" ? pool.applies.gardens : [],
  );

  const openMetaEdit = (): void => {
    setDraftName(String(pool.name));
    setDraftScope(pool.applies.kind);
    setDraftRoles(pool.applies.kind === "roles" ? pool.applies.roles : []);
    setDraftGardens(
      pool.applies.kind === "gardens" ? pool.applies.gardens : [],
    );
    setEditingMeta(pool);
  };

  const order: ModelOrder = {
    accounts: pool.accounts,
    models: pool.models.map((step) => ({
      model: modelOfTarget(step.target),
      effort: step.effort,
    })),
  };
  const save = async (edited: ModelOrder): Promise<Notice | null> => {
    const next =
      edited === order ? pool : { ...pool, ...settingsOrder(edited) };
    if (!editingMeta) return onSave(next);
    if (!sameJson(editingMeta, pool))
      return {
        tone: "error",
        words:
          "These defaults changed elsewhere. Cancel to see the latest choices.",
      };
    const parsed = LadderName.parse(draftName.trim());
    if (parsed.kind === "refused") {
      return { tone: "error", words: "Defaults name is invalid." };
    }
    const applies: MapApplies =
      draftScope === "everything"
        ? { kind: "everything" }
        : draftScope === "roles"
          ? { kind: "roles", roles: draftRoles }
          : { kind: "gardens", gardens: draftGardens };
    return onSave({ ...next, name: parsed.id, applies });
  };

  const head = editingMeta ? (
    <div className="flex flex-col gap-2.5 rounded-tab border border-line bg-turn p-3">
      <input
        type="text"
        aria-label="Edit defaults name"
        className={FIELD}
        value={draftName}
        onChange={(event) => setDraftName(event.target.value)}
      />
      <ScopeFields
        offers={offers}
        scope={draftScope}
        roles={draftRoles}
        gardens={draftGardens}
        onScope={setDraftScope}
        onRoles={setDraftRoles}
        onGardens={setDraftGardens}
      />
    </div>
  ) : (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <h4 className="m-0 text-ui font-semibold text-ink">{pool.name}</h4>
        <span className="rounded-chip bg-turn px-2 py-0.5 text-meta text-muted">
          {appliesLabel(pool.applies, offers)}
        </span>
        {row.keptAbove === null ? null : <SourceChip mark={row.keptAbove} />}
      </div>
      {readOnly ? null : (
        <div className="flex items-center gap-1.5">
          <Press kind="quiet" icon="settings" onClick={openMetaEdit}>
            Edit
          </Press>
          {onRemove === null ? null : (
            <Press kind="quiet" icon="trash" onClick={removes(onRemove)}>
              Remove
            </Press>
          )}
        </div>
      )}
    </div>
  );

  return (
    <li
      data-fallback-map={pool.name}
      data-kind="fallbacks"
      aria-label={pool.name}
      className="flex min-w-0 flex-col gap-3 border-b border-line py-4 row-inset"
    >
      <ModelOrderEditor
        order={order}
        entries={entries}
        available={availableAccounts(offers)}
        heading={head}
        finishEdit={editingMeta ? () => setEditingMeta(null) : undefined}
        save={readOnly ? null : save}
      />
    </li>
  );
}

function AddPool({
  offers,
  everythingTaken,
  names,
  onAdd,
}: {
  readonly offers: MapOffers;
  readonly everythingTaken: boolean;
  readonly names: readonly LadderName[];
  readonly onAdd: (pool: Pool) => Promise<Notice | null>;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [scope, setScope] = useState<"everything" | "roles" | "gardens">(
    everythingTaken ? "roles" : "everything",
  );
  const [selectedRoles, setSelectedRoles] = useState<readonly RoleId[]>([]);
  const [selectedGardens, setSelectedGardens] = useState<readonly TendyId[]>(
    [],
  );

  if (!open) {
    return (
      <div
        data-map-adds=""
        className="flex flex-wrap items-center gap-2 py-4 row-inset"
      >
        <Press
          kind="quiet"
          icon="plus"
          onClick={() => {
            setScope(everythingTaken ? "roles" : "everything");
            setOpen(true);
          }}
        >
          Add model defaults
        </Press>
      </div>
    );
  }

  const namer = namerOf(offers);
  const scopeName =
    scope === "roles" && selectedRoles.length === 1
      ? namer.role(selectedRoles[0]!)
      : scope === "gardens" && selectedGardens.length === 1
        ? namer.garden(selectedGardens[0]!)
        : "Default";
  const base =
    LadderName.parse(scopeName).kind === "id" ? scopeName : "Default";
  let suggestion = base;
  for (
    let n = 2;
    names.some((prior) => mapNameKey(prior) === mapNameKey(suggestion));
    n += 1
  )
    suggestion = base.slice(0, 116).trimEnd() + " " + n;
  const reset = () => {
    setOpen(false);
    setSelectedRoles([]);
    setSelectedGardens([]);
    setName("");
  };
  const submit = async (order: ModelOrder): Promise<Notice | null> => {
    if (scope === "roles" && selectedRoles.length === 0)
      return { tone: "error", words: "Choose a role for these defaults." };
    if (scope === "gardens" && selectedGardens.length === 0)
      return { tone: "error", words: "Choose a garden for these defaults." };
    const parsed = LadderName.parse(name.trim() || suggestion);
    if (parsed.kind === "refused") {
      return { tone: "error", words: "Defaults name is invalid." };
    }
    const applies: MapApplies =
      scope === "everything"
        ? { kind: "everything" }
        : scope === "roles"
          ? { kind: "roles", roles: selectedRoles }
          : { kind: "gardens", gardens: selectedGardens };
    const pool: Pool = {
      kind: "fallbacks",
      name: parsed.id,
      applies,
      ...settingsOrder(order),
    };
    const err = await onAdd(pool);
    if (err === null) reset();
    return err;
  };

  return (
    <div
      data-map-adds=""
      className="flex flex-col gap-3 border-t border-line py-4 row-inset"
    >
      <input
        type="text"
        aria-label="Defaults name"
        placeholder={suggestion + " (optional name)"}
        className={FIELD}
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      <ScopeFields
        offers={offers}
        scope={scope}
        roles={selectedRoles}
        gardens={selectedGardens}
        onScope={setScope}
        onRoles={setSelectedRoles}
        onGardens={setSelectedGardens}
      />
      <ModelOrderEditor
        order={{ accounts: [], models: [] }}
        entries={entriesOf(allPicks(offers.picks))}
        available={availableAccounts(offers)}
        save={submit}
        cancelCreate={reset}
      />
    </div>
  );
}

export function FallbackMaps({
  maps,
  was,
  offers,
  write,
  earlierOnly = false,
}: FallbackMapsProps): ReactNode {
  const offered = allPicks(offers.picks);
  const entries = entriesOf(offered);
  const named = (program: string): string =>
    listedShown(offered, program) ??
    (offered.kind === "read" ? program : READING_NAME);
  const appliesNamer = namerOf(offers);
  const { rows, own, unread } = readPoolsFrom(maps, named);

  // Said by the list: a removed pool's card is gone while it saves.
  const [refusal, setRefusal] = useState<Notice | null>(null);
  // The optimistic listing already shows the new name while the old card
  // still owns the draft. Keep that card mounted until the save is confirmed.
  const [renaming, setRenaming] = useState<ReadonlyMap<LadderName, Pool>>(
    () => new Map(),
  );
  const validateAndWrite = async (
    next: readonly Pool[],
    editedAt?: number,
  ): Promise<Notice | null> => {
    setRefusal(null);
    const codec = fallbackPoolCodec(pickedCredential, sameRoute, (step) =>
      accountCardWords(step, named(step.program)),
    );
    for (const pool of next) {
      const read = decodeWith(codec, pool);
      if (read.kind === "refused")
        return { tone: "error", words: capital(read.why) };
    }
    const dup = duplicatePool([], next);
    if (dup !== null)
      return { tone: "error", words: capital(duplicatePoolWords(dup, "two")) };
    // A failed rename can still restore its old name.
    for (const [name, prior] of renaming) {
      const others = next.filter((pool) => pool.name !== name);
      if (duplicatePool([prior], others) !== null)
        return {
          tone: "error",
          words: `${prior.name} is being renamed. Wait for it to finish and try again.`,
        };
    }
    const clash = poolAppliesClash(next, appliesNamer);
    if (clash !== null) return { tone: "error", words: capital(clash) };
    const values = next as unknown as readonly Json[];
    if (editedAt === undefined) return write(values);
    const previous = own[editedAt]!;
    const name = next[editedAt]!.name;
    if (previous.name === name) return write(values);
    setRenaming((pending) => new Map(pending).set(name, previous));
    try {
      return await write(values);
    } finally {
      setRenaming((pending) => without(pending, name));
    }
  };

  const saveAt = (at: number, next: Pool): Promise<Notice | null> =>
    validateAndWrite(
      own.map((one, i) => (i === at ? next : one)),
      at,
    );
  const removeAt = (at: number): Promise<Notice | null> =>
    validateAndWrite(own.filter((_, i) => i !== at));
  const removePool = async (at: number): Promise<void> => {
    const told = await removeAt(at);
    if (told?.tone === "error") setRefusal(told);
  };
  const addPool = (pool: Pool): Promise<Notice | null> =>
    validateAndWrite([...own, pool]);
  const everythingTaken = rows.some(
    (row) => row.pool.applies.kind === "everything",
  );

  const before = was === null ? [] : readPoolsFrom(was, named).own;
  const visible =
    renaming.size === 0
      ? rows
      : rows.map((row) => {
          const prior =
            row.ownIndex === null ? undefined : renaming.get(row.pool.name);
          return prior ? { ...row, pool: prior } : row;
        });
  const shown = visible.filter(
    (row) =>
      !before.some((prev) =>
        sameJson(prev as unknown as Json, row.pool as unknown as Json),
      ),
  );
  const removed =
    unread.length > 0
      ? []
      : before.filter((prev) => !own.some((pool) => pool.name === prev.name));

  return (
    <div className="contents">
      {unread.length === 0 ? null : (
        <ul
          aria-label="Unreadable model defaults"
          className="m-0 list-none p-0"
        >
          {unread.map((one, index) => (
            <li key={index} className="border-b border-line py-3 row-inset">
              <Note notice={{ tone: "error", words: capital(one.why) }} />
            </li>
          ))}
        </ul>
      )}
      <ul
        aria-label="Model defaults"
        className="m-0 flex list-none flex-col p-0"
      >
        {shown.map((row, index) => (
          <PoolCard
            key={
              row.ownIndex === null ? `above-${index}` : `here-${row.pool.name}`
            }
            row={row}
            offers={offers}
            entries={entries}
            readOnly={was !== null || row.ownIndex === null}
            onSave={(next) =>
              row.ownIndex === null
                ? Promise.resolve(null)
                : saveAt(row.ownIndex, next)
            }
            onRemove={
              row.ownIndex === null
                ? null
                : () => void removePool(row.ownIndex!)
            }
          />
        ))}
      </ul>
      <Note notice={refusal} />
      {removed.length === 0 ? null : (
        <p
          data-pools-removed=""
          className="row-inset m-0 py-2 text-ui text-ink [overflow-wrap:anywhere]"
        >
          {`Removed: ${removed.map((pool) => pool.name).join(", ")}`}
        </p>
      )}
      {was === null && !earlierOnly ? (
        <AddPool
          offers={offers}
          everythingTaken={everythingTaken}
          names={rows.map((r) => r.pool.name)}
          onAdd={addPool}
        />
      ) : null}
    </div>
  );
}
