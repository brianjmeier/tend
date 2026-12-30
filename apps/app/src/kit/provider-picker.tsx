import { Fragment, useMemo, useState } from "react";
import {
  groupModels,
  groupOf,
  namesProgramDefault,
  connectionOffer,
  providerSelection,
  awaitsAChoice,
  withoutStandIn,
  EMPTY_PROVIDER_CHOICE as EMPTY,
  accountNamed,
  heldBy,
  providerId,
  listingId,
  sameModelAccount,
  sameJson,
  servedBy,
  type ProviderChoice,
  type ModelOptions,
  type MapCard,
  type ModelGroup,
  type ModelId,
  type ProviderLock,
  type ModelAccount,
} from "../../../../packages/protocol/src/index";
import { FIELD } from "./field";
import { Icon, cx } from "./icons";
import { labelledPress, FOCUS_RING } from "./primitives";
import type { Notice } from "./refusal";

const ROW = cx(
  "flex w-full min-w-0 items-center gap-2 rounded-row px-3 py-2 text-left text-ui touch:min-h-11 enabled:hover:bg-hover disabled:opacity-55",
  FOCUS_RING,
);
const SUB = "m-0 break-words text-meta text-muted";

export function providerWords(options: ModelOptions, a: MapCard) {
  const { credential } = a;
  const entry = options.catalog.entries.find((e) => e.name === a.program);
  const key = options.providers.keys.find(
    (k) =>
      k.program === a.program &&
      credential.kind !== "own" &&
      k.tag === credential.name,
  );
  const program =
    entry?.shown ??
    (a.program === "choose-provider" ? "Choose a new provider" : a.program);
  const name =
    key?.label ??
    [program, accountNamed(credential)].filter(Boolean).join(" · ");
  const connection = options.providers.connections.find((item) =>
    sameModelAccount(item.account, a),
  );
  const metered = connection?.billing === "key";
  return {
    name,
    endpoint: key?.endpoint,
    kind: metered
      ? "API key · Metered"
      : connection?.billing === "subscription"
        ? "Subscription"
        : "Program sign-in",
    lockable: connection?.lockable ?? false,
    instance: connection?.instance ?? null,
    metered,
  };
}

const listingsOf = (options: ModelOptions) =>
  options.providers.connections.map((c) => ({
    program: c.account.program,
    provider: listingId(options.machine, c),
    models: c.offers,
  }));
export const catalogRows = (options: ModelOptions) =>
  groupModels(listingsOf(options), options.providers.matches);
export const isDefaultModel = (options: ModelOptions, model: ModelId) =>
  namesProgramDefault(listingsOf(options), model);
export const rowFor = (options: ModelOptions, model: ModelId) =>
  groupOf(catalogRows(options), model, options.providers.matches);
const MAKERS: readonly (readonly [RegExp, string])[] = [
  [/claude|opus|sonnet|haiku|fable|anthropic/i, "Anthropic"],
  [/gpt|openai|(?:^|\/)o[1-9]/i, "OpenAI"],
  [/gemini|gemma|google/i, "Google"],
  [/deepseek/i, "DeepSeek"],
  [/kimi|moonshot/i, "Moonshot AI"],
  [/glm|z-ai|zhipu/i, "Z.ai"],
  [/qwen/i, "Qwen"],
  [/grok|xai/i, "xAI"],
  [/llama/i, "Meta"],
  [/mistral|codestral/i, "Mistral"],
];

const OTHER_MAKER = "Other models";

const makerFor = (row: ModelGroup): string => {
  const words = [row.id, row.offers[0]?.offer.id, row.name].join(" ");
  return MAKERS.find(([says]) => says.test(words))?.[1] ?? OTHER_MAKER;
};

export const nameFor = (row: ModelGroup): string => {
  const via = row.offers[0]?.offer.id.split("/")[0] ?? "";
  const name = row.name.endsWith(` (${via})`)
    ? row.name.slice(0, -` (${via})`.length)
    : row.name;
  return name.slice(name.lastIndexOf("/") + 1);
};

export const servedFor = (row: ModelGroup): string | null =>
  [
    ...new Set(row.offers.flatMap(({ offer }) => servedBy(offer.id) ?? [])),
  ].join(", ") || null;

const byMaker = (
  rows: readonly ModelGroup[],
): readonly (readonly [string, readonly ModelGroup[]])[] => {
  const makers = new Map<string, ModelGroup[]>();
  for (const row of rows) {
    const maker = makerFor(row);
    makers.set(maker, [...(makers.get(maker) ?? []), row]);
  }
  return [...makers].sort(
    ([a], [b]) => Number(a === OTHER_MAKER) - Number(b === OTHER_MAKER),
  );
};

export const modelName = (
  options: ModelOptions,
  model: ModelId | null,
): string | null => {
  if (model === null || isDefaultModel(options, model)) return null;
  const row = rowFor(options, model);
  return row ? nameFor(row) : model;
};

export const standsAside = (choice: ProviderChoice): ProviderChoice =>
  awaitsAChoice(choice) ? EMPTY : withoutStandIn(choice);

export const selectionUnder = (
  own: ProviderChoice | null,
  base: ProviderChoice,
): ProviderChoice =>
  providerSelection(own, own && !awaitsAChoice(own) ? standsAside(base) : base);

export type ApplyChoice = (
  value: ProviderChoice | null,
) => Promise<Notice | null>;

export function ProviderPicker({
  options,
  value,
  cleared,
  save,
  close,
  scope,
  roleName,
  initialEffort = false,
}: {
  readonly options: ModelOptions;
  readonly value: ProviderChoice | null;
  readonly cleared: ProviderChoice | null;
  readonly save: ApplyChoice;
  readonly close?: () => void;
  readonly scope?: string;
  readonly roleName?: string;
  readonly initialEffort?: boolean;
}) {
  const info = options.providers;
  const defaults = standsAside(info.defaults);
  const [draft, setDraft] = useState<{
    before: ProviderChoice | null;
    next: ProviderChoice;
  } | null>(null);
  const [query, search] = useState("");
  const [limit, show] = useState(40);
  const [providers, open] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, say] = useState<Notice | null>(null);
  const pick = draft?.next ?? value ?? EMPTY;
  const { model, effort, lock } = providerSelection(
    standsAside(pick),
    defaults,
  );
  const rows = useMemo(() => catalogRows(options), [options]);
  const selected = groupOf(rows, model, info.matches);
  const filtered = rows.filter((row) =>
    [row.name, row.id, makerFor(row), ...row.offers.map((o) => o.offer.id)]
      .join(" ")
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  const visible =
    !query && selected && rows.indexOf(selected) >= limit
      ? [selected, ...filtered.filter((r) => r !== selected)]
      : filtered;
  const connectionFor = (a: MapCard) =>
    info.connections.find((c) => sameModelAccount(a, c.account));
  const meets = (a: MapCard, l: ProviderLock) =>
    l.machine === options.machine &&
    sameModelAccount(a, l.account) &&
    connectionFor(a)?.instance === l.instance;
  const can = (live: ModelAccount, wanted: ModelId, level = effort) => {
    const connection = connectionFor(live.account);
    const offered =
      connection &&
      connectionOffer(
        connection,
        options.machine,
        { model: wanted, effort: level, lock: null },
        info.matches,
      );
    return !!offered?.model && live.models.includes(offered.model);
  };
  const nextOffer = (account: MapCard): string | null => {
    const connection = connectionFor(account);
    const offered =
      connection &&
      connectionOffer(
        connection,
        options.machine,
        { model, effort, lock },
        info.matches,
      );
    return offered?.model ? servedBy(offered.model) : null;
  };
  const kept = !draft ? value : pick.model || pick.lock ? pick : cleared;
  const waits = awaitsAChoice(
    scope
      ? selectionUnder(kept, info.defaults)
      : providerSelection(kept && standsAside(kept), info.defaults),
  );
  const next = waits
    ? null
    : !draft && !scope
      ? options.next
      : info.connections.find(
          (c) =>
            connectionOffer(
              c,
              options.machine,
              { model, effort, lock },
              info.matches,
            ) &&
            options.available.some(
              (a) => sameModelAccount(c.account, a.account) && !a.reason,
            ),
        )?.account;
  const via = next ? providerWords(options, next) : null;
  const served = next ? nextOffer(next) : null;
  const locked = lock ? providerWords(options, lock.account) : null;
  const loose = options.available.flatMap(({ account }) => {
    const held = heldBy(account.credential);
    return held.kind === "name" && !providerWords(options, account).lockable
      ? [held.name]
      : [];
  });
  const update = (part: Partial<ProviderChoice>) => {
    say(null);
    const next = { ...standsAside(pick), ...part };
    setDraft(
      !scope && value === null && sameJson(next, EMPTY)
        ? null
        : { before: draft ? draft.before : value, next },
    );
  };
  async function submit() {
    if (!draft || busy) return;
    if (!sameJson(value, draft.before)) {
      say({
        tone: "error",
        words:
          "This choice changed elsewhere. Cancel and reopen to see the latest setting.",
      });
      return;
    }
    setBusy(true);
    try {
      const result = await save(kept);
      if (result) {
        say(result);
        return;
      }
      setDraft(null);
      close?.();
    } finally {
      setBusy(false);
    }
  }
  const source =
    scope ??
    (pick.model
      ? "Only this Tendy"
      : info.source === "role"
        ? "From " + (roleName ?? "role")
        : info.source === "home"
          ? "Home default"
          : "From garden");
  const standard = modelName(options, defaults.model);
  const effortRow = selected?.efforts.length ? (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className="text-ui font-medium">Effort</span>
      <div
        role="group"
        aria-label="Effort"
        className="flex min-w-0 flex-wrap gap-1 rounded-tab bg-turn p-1"
      >
        {[null, ...selected.efforts].map((level) => (
          <button
            type="button"
            key={level ?? ""}
            disabled={busy}
            aria-pressed={effort === level}
            className={cx(
              FOCUS_RING,
              "rounded-press px-2 py-1 text-meta capitalize text-muted hover:bg-hover aria-pressed:bg-card aria-pressed:text-ink touch:min-h-11",
            )}
            onClick={() => update({ model, effort: level })}
          >
            {level ?? "Default"}
          </button>
        ))}
      </div>
    </div>
  ) : null;
  return (
    <div
      className="flex min-w-0 flex-col gap-3 text-ink"
      data-provider-picker=""
    >
      {providers ? (
        <>
          <button type="button" className={ROW} onClick={() => open(false)}>
            ‹ Back to models
          </button>
          <button
            type="button"
            className={ROW}
            aria-pressed={!pick.lock}
            onClick={() => {
              update({ lock: null });
              open(false);
            }}
          >
            <span className="flex-1">
              {defaults.lock ? "Use default provider" : "Subscriptions first"}
              <span className={cx("block", SUB)}>
                {defaults.lock
                  ? providerWords(options, defaults.lock.account).name
                  : "Use an API key if no subscription is available."}
              </span>
            </span>
            {!pick.lock && <Icon name="check" size={16} />}
          </button>
          <div className={SUB}>
            Lock to one provider. If it becomes unavailable, the Tendy waits.
          </div>
          {options.available
            .filter((live) => providerWords(options, live.account).lockable)
            .map((live) => {
              const item = providerWords(options, live.account);
              const current = !!pick.lock && meets(live.account, pick.lock);
              const missing = !!model && !can(live, model);
              return (
                <button
                  key={providerId(options.machine, {
                    account: live.account,
                    instance: item.instance,
                  })}
                  type="button"
                  className={cx(ROW, current && "bg-selected")}
                  aria-pressed={current}
                  disabled={missing || busy}
                  onClick={() => {
                    update({
                      lock: {
                        machine: options.machine,
                        account: live.account,
                        instance: item.instance,
                      },
                    });
                    open(false);
                  }}
                >
                  <Icon name={item.metered ? "key" : "shield"} size={16} />
                  <span className="min-w-0 flex-1 break-words">
                    {item.name}
                    <span className={cx("block", SUB)}>
                      {[
                        item.kind,
                        item.endpoint,
                        live.reason ??
                          (missing ? "Model or effort unavailable" : null),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </span>
                  {current && <Icon name="check" size={16} />}
                </button>
              );
            })}
          {loose.length > 0 && (
            <p className={SUB}>
              {loose.join(", ")} cannot be locked to: Tend knows{" "}
              {loose.length === 1
                ? "its name, not its key"
                : "their names, not their keys"}
              .
            </p>
          )}
        </>
      ) : (
        <>
          {initialEffort && effortRow}
          {rows.length > 7 && (
            <input
              className={FIELD}
              type="search"
              aria-label="Search models"
              placeholder="Search models"
              value={query}
              onChange={(e) => {
                search(e.target.value);
                show(40);
              }}
            />
          )}
          <div
            role="group"
            aria-label="Model"
            className={cx(
              "min-w-0",
              scope && "max-h-80 overflow-y-auto [scrollbar-width:thin]",
            )}
          >
            {byMaker(visible.slice(0, limit)).map(([maker, rows]) => (
              <Fragment key={maker}>
                <div className="px-3 pb-1 pt-2 text-group text-muted">
                  {maker}
                </div>
                {rows.map((row) => {
                  const active = row === selected;
                  const distinct = row.id.startsWith("separate.")
                    ? info.connections.find((c) =>
                        c.offers.some((one) => one === row.offers[0]?.offer),
                      )
                    : null;
                  const usable = options.available.some(
                    (a) =>
                      (!lock || meets(a.account, lock)) && can(a, row.id, null),
                  );
                  return (
                    <button
                      type="button"
                      key={row.id}
                      className={cx(ROW, active && "bg-selected font-medium")}
                      data-order-panel="model"
                      disabled={busy || !usable}
                      aria-pressed={active}
                      onClick={() => {
                        update({
                          model: row.id,
                          effort:
                            effort && row.efforts.includes(effort)
                              ? effort
                              : null,
                        });
                        search("");
                      }}
                    >
                      <span className="min-w-0 flex-1 break-words">
                        {nameFor(row)}
                      </span>
                      <span className={SUB}>
                        {usable
                          ? (servedFor(row) ??
                            (distinct
                              ? providerWords(options, distinct.account).name
                              : null))
                          : "Unavailable here"}
                      </span>
                      {active && <Icon name="check" size={16} />}
                    </button>
                  );
                })}
              </Fragment>
            ))}
            {!visible.length && (
              <p className={SUB}>
                {query
                  ? "No matching models."
                  : "Connect a provider in Settings to see its models."}
              </p>
            )}
            {visible.length > limit && (
              <button
                type="button"
                className={labelledPress("ghost")}
                onClick={() => show(limit + 40)}
              >
                Show more models
              </button>
            )}
          </div>
          {(!scope || pick.model) && (
            <div className="flex flex-wrap items-center justify-between gap-1 border-t border-line pt-2">
              <span className={SUB}>
                {source}
                {!selected && model ? " · " + model : ""}
              </span>
              {pick.model && (
                <button
                  type="button"
                  className={labelledPress("ghost")}
                  disabled={busy}
                  onClick={() => update({ model: null, effort: null })}
                >
                  Use default{standard ? " · " + standard : ""}
                </button>
              )}
            </div>
          )}
          {!initialEffort && effortRow}
          <button
            type="button"
            className={ROW}
            disabled={busy}
            onClick={() => open(true)}
          >
            <span className="flex-1">Provider</span>
            {locked && <Icon name="shield" size={15} />}
            <span className="break-words">
              {locked?.name ?? "Subscriptions first"}
            </span>
            <Icon name="chevron_r" size={15} />
          </button>
          <div
            role="status"
            className="rounded-row bg-turn px-3 py-2 text-meta"
          >
            {via ? (
              <span>
                Next turn via {via.name}
                {served ? " · " + served : ""}
                {via.metered ? " · Metered" : ""}
              </span>
            ) : locked ? (
              "Waiting for " + locked.name
            ) : waits ? (
              "Work waits until you choose a model"
            ) : (
              "No provider available for this choice."
            )}
            {locked && (
              <p className={SUB}>
                {locked.endpoint ?? lock?.machine} · No fallback
              </p>
            )}
          </div>
          {notice && (
            <p role="alert" className="m-0 text-meta text-red">
              {notice.words}
            </p>
          )}
          {(draft || scope) && (
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                disabled={busy}
                className={labelledPress("ghost")}
                onClick={() => {
                  setDraft(null);
                  say(null);
                  close?.();
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!draft || busy}
                className={labelledPress("primary")}
                onClick={() => void submit()}
              >
                {busy ? "Saving…" : "Save"}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
