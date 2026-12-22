import { createContext, useId, useState, type ReactNode } from "react";

import {
  accountCardWords,
  credentialWords,
  decodeWith,
  duplicatePool,
  duplicatePoolWords,
  fallbackPoolCodec,
  keptPoolsOf,
  LadderName,
  modelStepWords,
  OWN_SIGN_IN,
  pickedCredential,
  poolAppliesClash,
  poolRepeatsNearer,
  roleNameOf,
  sameCredential,
  sameJson,
  sameModelStep,
  SettingId,
  targetOf,
  type AppliesNamer,
  type FallbackPool,
  type Json,
  type MapApplies,
  type ModelStep,
  type Picked,
  type PickedCredential,
  type PickEntry,
  type PoolAccount,
  type ProgramName,
  type RoleId,
  type RoleInfo,
  type RouteOf,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import { FIELD } from "../kit/field";
import { fromPress } from "../kit/dropdown";
import type { Measure } from "../kit/measure";
import { GlyphPress } from "../kit/glyph-press";
import { Press } from "../kit/primitives";
import { useRemoves } from "../kit/removes";
import {
  kindIn,
  listedShown,
  ProgramMark,
  READING_NAME,
} from "../kit/program-mark";
import type { Notice } from "../kit/refusal";
import {
  entriesOf,
  NO_LADDER,
  NOT_STARTED,
  OPENS_ON_ROUTE,
  PickerPress,
  RoutePicker,
  type PickerHost,
  type Picks,
} from "../kit/route-picker";
import { Segmented } from "../kit/segmented";
import { SourceChip, type Mark } from "../kit/source-mark";
import { allPicks, type MachinePicks } from "./machine-picks";
import { Note } from "./note";

export const FallbackView = createContext<"auto" | "order">("auto");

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
};

export type FallbackMapsProps = {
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
    offers.gardens.find((one) => one.value === garden)?.label ?? GONE_GARDEN,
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

const modelLabel = (step: ModelStep, entries: readonly PickEntry[]): string => {
  if (step.target.kind === "default")
    return step.effort === null
      ? "Program's default"
      : `Program's default · ${step.effort}`;
  const targetModel = step.target.model;
  const name =
    entries
      .flatMap((entry) => entry.models?.listed?.models ?? [])
      .find((offer) => offer.id === targetModel)?.name ?? targetModel;
  return step.effort === null ? name : `${name} · ${step.effort}`;
};

const capital = (words: string): string =>
  words.length === 0
    ? words
    : `${words.charAt(0).toUpperCase()}${words.slice(1)}`;

const moved = <T,>(
  items: readonly T[],
  from: number,
  to: number,
): readonly T[] => {
  if (to < 0 || to >= items.length || from === to) return items;
  const copy = [...items];
  const [item] = copy.splice(from, 1);
  copy.splice(to, 0, item!);
  return copy;
};

const availableAccounts = (
  entries: readonly PickEntry[],
): readonly (PoolAccount<PickedCredential> & {
  readonly kind: string;
  readonly shown: string;
})[] =>
  entries
    .filter((entry) => entry.on)
    .flatMap((entry) => {
      const creds: readonly PickedCredential[] = [
        OWN_SIGN_IN,
        ...entry.accounts,
      ];
      return creds.map((credential) => ({
        program: entry.name,
        credential,
        kind: entry.kind,
        shown: entry.shown,
      }));
    });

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

function PoolCard({
  row,
  offers,
  picker,
  entries,
  picks,
  named,
  readOnly,
  onSave,
  onRemove,
}: {
  readonly row: PoolRowData;
  readonly offers: MapOffers;
  readonly picker: PickerHost;
  readonly entries: readonly PickEntry[];
  readonly picks: Picks;
  readonly named: (program: string) => string;
  readonly readOnly: boolean;
  readonly onSave: (next: Pool) => Promise<Notice | null>;
  readonly onRemove: (() => void) | null;
}) {
  const { pool } = row;
  const removes = useRemoves();
  const heading = useId();
  const [editingMeta, setEditingMeta] = useState(false);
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
  const [addingAccount, setAddingAccount] = useState(false);
  const [pickingModel, setPickingModel] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);

  const apply = async (next: Pool): Promise<boolean> => {
    setNotice(null);
    const err = await onSave(next);
    if (err !== null) {
      setNotice(err);
      return false;
    }
    return true;
  };

  const openMetaEdit = (): void => {
    setDraftName(String(pool.name));
    setDraftScope(pool.applies.kind);
    setDraftRoles(pool.applies.kind === "roles" ? pool.applies.roles : []);
    setDraftGardens(
      pool.applies.kind === "gardens" ? pool.applies.gardens : [],
    );
    setNotice(null);
    setEditingMeta(true);
  };

  const saveMeta = async (): Promise<void> => {
    const parsed = LadderName.parse(draftName.trim());
    if (parsed.kind === "refused") {
      setNotice({ tone: "error", words: "Pool name is invalid." });
      return;
    }
    const applies: MapApplies =
      draftScope === "everything"
        ? { kind: "everything" }
        : draftScope === "roles"
          ? { kind: "roles", roles: draftRoles }
          : { kind: "gardens", gardens: draftGardens };
    const ok = await apply({ ...pool, name: parsed.id, applies });
    if (ok) setEditingMeta(false);
  };

  const addAccount = (step: PoolAccount<PickedCredential>): void => {
    setAddingAccount(false);
    if (
      pool.accounts.some(
        (one) =>
          one.program === step.program &&
          sameCredential(one.credential, step.credential),
      )
    ) {
      setNotice({
        tone: "error",
        words: `${accountCardWords(step, named(step.program))} is already in ${pool.name}.`,
      });
      return;
    }
    void apply({ ...pool, accounts: [...pool.accounts, step] });
  };

  const addModel = (picked: Picked): void => {
    setPickingModel(false);
    const step: ModelStep = {
      target: targetOf(picked.model),
      effort: picked.effort,
    };
    if (pool.models.some((one) => sameModelStep(one, step))) {
      setNotice({
        tone: "error",
        words: `${modelStepWords(step)} is already in ${pool.name}.`,
      });
      return;
    }
    void apply({ ...pool, models: [...pool.models, step] });
  };

  const unaddedAccounts = availableAccounts(entries).filter(
    (candidate) =>
      !pool.accounts.some(
        (one) =>
          one.program === candidate.program &&
          sameCredential(one.credential, candidate.credential),
      ),
  );

  return (
    <li
      data-fallback-map={pool.name}
      data-kind="fallbacks"
      aria-labelledby={heading}
      className="flex min-w-0 flex-col gap-3 border-b border-line py-4 row-inset"
    >
      {editingMeta ? (
        <div className="flex flex-col gap-2.5 rounded-tab border border-line bg-turn p-3">
          <input
            type="text"
            aria-label="Edit pool name"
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
          <div className="flex items-center gap-2">
            <Press kind="primary" icon="check" onClick={() => void saveMeta()}>
              Save
            </Press>
            <Press
              kind="quiet"
              icon="x"
              onClick={() => {
                setEditingMeta(false);
                setNotice(null);
              }}
            >
              Cancel
            </Press>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <h4 id={heading} className="m-0 text-ui font-semibold text-ink">
              {pool.name}
            </h4>
            <span className="rounded-chip bg-turn px-2 py-0.5 text-meta text-muted">
              {appliesLabel(pool.applies, offers)}
            </span>
            {row.keptAbove === null ? null : (
              <SourceChip mark={row.keptAbove} />
            )}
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
      )}

      <Note notice={notice} />

      <div className="flex flex-col gap-1.5">
        <div className="text-eyebrow uppercase text-faint">
          Accounts (priority order)
        </div>
        {pool.accounts.length === 0 ? (
          <p className="m-0 text-meta text-muted">
            No accounts yet. Add accounts in the order Tend should try them.
          </p>
        ) : (
          <ol className="m-0 flex list-none flex-col gap-1 p-0">
            {pool.accounts.map((step, index) => (
              <li
                key={`${step.program}-${credentialWords(step.credential)}`}
                className="flex items-center gap-2 rounded-tab border border-line bg-surface px-2.5 py-1.5 touch:flex-wrap"
              >
                <span className="w-5 text-meta font-medium text-faint">
                  {index + 1}.
                </span>
                <ProgramMark kind={kindIn(entries, step.program)} size={14} />
                <span className="min-w-0 flex-1 text-ui text-ink touch:min-w-40">
                  {named(step.program)}{" "}
                  <span className="text-muted">
                    · {credentialWords(step.credential)}
                  </span>
                </span>
                {readOnly ? null : (
                  <div className="ml-auto flex items-center gap-1">
                    <button
                      type="button"
                      aria-label={`Move ${named(step.program)} up`}
                      disabled={index === 0}
                      className="rounded px-1.5 py-0.5 text-meta text-muted hover:bg-hover disabled:opacity-30 touch:min-h-11 touch:min-w-11"
                      onClick={() =>
                        void apply({
                          ...pool,
                          accounts: moved(pool.accounts, index, index - 1),
                        })
                      }
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      aria-label={`Move ${named(step.program)} down`}
                      disabled={index === pool.accounts.length - 1}
                      className="rounded px-1.5 py-0.5 text-meta text-muted hover:bg-hover disabled:opacity-30 touch:min-h-11 touch:min-w-11"
                      onClick={() =>
                        void apply({
                          ...pool,
                          accounts: moved(pool.accounts, index, index + 1),
                        })
                      }
                    >
                      ↓
                    </button>
                    <GlyphPress
                      glyph="trash"
                      words={`Remove ${named(step.program)}`}
                      keys={null}
                      look="row"
                      current={false}
                      disabled={false}
                      onPress={() =>
                        void apply({
                          ...pool,
                          accounts: pool.accounts.filter((_, i) => i !== index),
                        })
                      }
                    />
                  </div>
                )}
              </li>
            ))}
          </ol>
        )}
        {readOnly ? null : addingAccount ? (
          <div
            role="group"
            aria-label={`Add account to ${pool.name}`}
            className="mt-1 flex flex-col gap-1.5 rounded-tab border border-line bg-turn p-2.5"
          >
            {unaddedAccounts.length === 0 ? (
              <p className="m-0 text-meta text-muted">
                Every enabled account is already in {pool.name}.
              </p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {unaddedAccounts.map((candidate) => (
                  <button
                    key={`${candidate.program}-${credentialWords(candidate.credential)}`}
                    type="button"
                    className="inline-flex items-center gap-1.5 rounded-chip border border-line bg-surface px-2.5 py-1 text-meta text-ink touch:min-h-11 hover:bg-hover"
                    onClick={() =>
                      addAccount({
                        program: candidate.program,
                        credential: candidate.credential,
                      })
                    }
                  >
                    <ProgramMark kind={candidate.kind} size={13} />
                    <span>
                      {candidate.shown} ·{" "}
                      {credentialWords(candidate.credential)}
                    </span>
                  </button>
                ))}
              </div>
            )}
            <div>
              <Press
                kind="quiet"
                icon="x"
                onClick={() => setAddingAccount(false)}
              >
                Done
              </Press>
            </div>
          </div>
        ) : (
          <div className="pt-1">
            <Press
              kind="quiet"
              icon="plus"
              onClick={() => setAddingAccount(true)}
            >
              Add account
            </Press>
          </div>
        )}
      </div>

      <div className="flex flex-col gap-1.5">
        <div className="text-eyebrow uppercase text-faint">
          Default & blocker models
        </div>
        {pool.models.length === 0 ? (
          <p className="m-0 text-meta text-muted">
            Uses each program&apos;s default model unless a Tendy picks one. Any
            model picked on a Tendy routes across all accounts above.
          </p>
        ) : (
          <ol className="m-0 flex list-none flex-col gap-1 p-0">
            {pool.models.map((step, index) => (
              <li
                key={`${step.target.kind === "default" ? "default" : step.target.model}-${step.effort ?? ""}`}
                className="flex items-center gap-2 rounded-tab border border-line bg-surface px-2.5 py-1.5 touch:flex-wrap"
              >
                <span className="w-5 text-meta font-medium text-faint">
                  {index + 1}.
                </span>
                <span className="min-w-0 flex-1 text-ui text-ink touch:min-w-40">
                  {modelLabel(step, entries)}
                </span>
                {readOnly ? null : (
                  <div className="ml-auto flex items-center gap-1">
                    <button
                      type="button"
                      aria-label={`Move model ${index + 1} up`}
                      disabled={index === 0}
                      className="rounded px-1.5 py-0.5 text-meta text-muted hover:bg-hover disabled:opacity-30 touch:min-h-11 touch:min-w-11"
                      onClick={() =>
                        void apply({
                          ...pool,
                          models: moved(pool.models, index, index - 1),
                        })
                      }
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      aria-label={`Move model ${index + 1} down`}
                      disabled={index === pool.models.length - 1}
                      className="rounded px-1.5 py-0.5 text-meta text-muted hover:bg-hover disabled:opacity-30 touch:min-h-11 touch:min-w-11"
                      onClick={() =>
                        void apply({
                          ...pool,
                          models: moved(pool.models, index, index + 1),
                        })
                      }
                    >
                      ↓
                    </button>
                    <GlyphPress
                      glyph="trash"
                      words={`Remove model ${index + 1}`}
                      keys={null}
                      look="row"
                      current={false}
                      disabled={false}
                      onPress={() =>
                        void apply({
                          ...pool,
                          models: pool.models.filter((_, i) => i !== index),
                        })
                      }
                    />
                  </div>
                )}
              </li>
            ))}
          </ol>
        )}
        {readOnly ? null : (
          <div className="pt-1">
            <RoutePicker
              title={`Add model to ${pool.name}`}
              titleRow="drawn"
              from={fromPress(
                <PickerPress kind="quiet" icon="plus">
                  Add model
                </PickerPress>,
              )}
              open={pickingModel}
              picks={picks}
              chosen={null}
              now={NOT_STARTED}
              ladder={NO_LADDER}
              ladders="none"
              opens={OPENS_ON_ROUTE}
              host={picker}
              onModel={null}
              onChoose={(choice) => {
                if (choice.kind === "picked") addModel(choice.picked);
              }}
              onSettings={null}
              onOpenChange={setPickingModel}
            />
          </div>
        )}
      </div>
    </li>
  );
}

function AddPool({
  offers,
  everythingTaken,
  onAdd,
}: {
  readonly offers: MapOffers;
  readonly everythingTaken: boolean;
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
  const [notice, setNotice] = useState<Notice | null>(null);

  if (!open) {
    return (
      <div
        data-map-adds=""
        className="flex flex-wrap items-center gap-2 py-4 row-inset"
      >
        <Press kind="quiet" icon="plus" onClick={() => setOpen(true)}>
          Add fallback pool
        </Press>
      </div>
    );
  }

  const submit = async (): Promise<void> => {
    const parsed = LadderName.parse(name.trim());
    if (parsed.kind === "refused") {
      setNotice({ tone: "error", words: "Pool name is invalid." });
      return;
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
      accounts: [],
      models: [],
    };
    const err = await onAdd(pool);
    if (err !== null) setNotice(err);
    else {
      setOpen(false);
      setName("");
      setNotice(null);
    }
  };

  return (
    <div
      data-map-adds=""
      className="flex flex-col gap-3 border-t border-line py-4 row-inset"
    >
      <input
        type="text"
        aria-label="Pool name"
        placeholder="Pool name (e.g. Default, API)"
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
      <Note notice={notice} />
      <div className="flex items-center gap-2">
        <Press kind="primary" icon="check" onClick={() => void submit()}>
          Create pool
        </Press>
        <Press
          kind="quiet"
          icon="x"
          onClick={() => {
            setOpen(false);
            setNotice(null);
          }}
        >
          Cancel
        </Press>
      </div>
    </div>
  );
}

export function FallbackMaps({
  maps,
  was,
  offers,
  picker,
  write,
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
  const validateAndWrite = async (
    next: readonly Pool[],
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
    const clash = poolAppliesClash(next, appliesNamer);
    if (clash !== null) return { tone: "error", words: capital(clash) };
    return write(next as unknown as readonly Json[]);
  };

  const saveAt = (at: number, next: Pool): Promise<Notice | null> =>
    validateAndWrite(own.map((one, i) => (i === at ? next : one)));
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
  const shown = rows.filter(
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
          aria-label="Fallback pools that do not read"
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
        aria-label="Fallback pools"
        className="m-0 flex list-none flex-col p-0"
      >
        {shown.map((row) => (
          <PoolCard
            key={`${row.pool.name}-${row.ownIndex ?? "above"}`}
            row={row}
            offers={offers}
            picker={picker}
            entries={entries}
            picks={offered}
            named={named}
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
      {was === null ? (
        <AddPool
          offers={offers}
          everythingTaken={everythingTaken}
          onAdd={addPool}
        />
      ) : null}
    </div>
  );
}
