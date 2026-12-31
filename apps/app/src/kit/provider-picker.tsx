import { Fragment, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  groupModels,
  providerListings,
  groupOf,
  familyRows,
  familyName,
  firstModel,
  hasModelChoice,
  legacyLock,
  chosenProvider,
  routeCandidates,
  providerRoutes,
  type ModelRoute,
  type ModelProvider,
  namesProgramDefault,
  providerSelection,
  awaitsAChoice,
  withoutStandIn,
  EMPTY_PROVIDER_CHOICE as EMPTY,
  providerLabel,
  sameModelAccount,
  samePicked,
  type Picked,
  sameJson,
  servedBy,
  type ProviderChoice,
  type ModelOptions,
  type MapCard,
  type ModelGroup,
  type ModelId,
} from "../../../../packages/protocol/src/index";
import { FIELD } from "./field";
import { GlyphPress } from "./glyph-press";
import { Switch } from "./switch";
import { Icon, cx } from "./icons";
import { labelledPress, FOCUS_RING } from "./primitives";
import type { Notice } from "./refusal";

const ROW = cx(
  "flex w-full min-w-0 items-center gap-2 rounded-row px-3 py-2 text-left text-ui touch:min-h-11 enabled:hover:bg-hover disabled:opacity-55",
  FOCUS_RING,
);
const SUB = "m-0 break-words text-meta text-muted";

export function providerWords(options: ModelOptions, a: MapCard) {
  const provider = options.providers.catalog.find((item) =>
    sameModelAccount(item, a),
  );
  const metered = provider?.billing === "key";
  return {
    ...providerLabel(options, a),
    kind: metered
      ? "API key · Metered"
      : provider?.billing === "subscription"
        ? "Subscription"
        : "Program sign-in",
    metered,
  };
}

export function routeProvider(catalogs: readonly ModelOptions[], id: string) {
  for (const options of catalogs) {
    const provider = options.providers.catalog.find(
      (p) => p.id === id && p.lockable,
    );
    if (provider)
      return `${options.machine} · ${providerLabel(options, provider).via}`;
  }
  return "Provider unavailable";
}

export const routeSummary = (
  catalogs: readonly ModelOptions[],
  routes: readonly ModelRoute[],
  exact: (id: ModelId) => string | null,
) =>
  routes
    .map((r) =>
      [
        routeProvider(catalogs, r.provider),
        r.model === null
          ? "Program default"
          : r.family
            ? familyName(catalogs[0]?.providers.families ?? [], r.model)
            : exact(r.model),
        r.effort,
        r.nearest ? "Nearest supported effort" : null,
      ]
        .filter(Boolean)
        .join(" · "),
    )
    .join(" → ");

const groups = new WeakMap<ModelOptions["providers"], readonly ModelGroup[]>();
export const catalogRows = ({ providers }: ModelOptions) => {
  const known = groups.get(providers);
  if (known) return known;
  const rows = groupModels(
    providerListings(providers.catalog),
    providers.matches,
  );
  groups.set(providers, rows);
  return rows;
};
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

const nameFor = (row: ModelGroup): string => {
  const via = row.offers[0]?.offer.id.split("/")[0] ?? "";
  const name = row.name.endsWith(` (${via})`)
    ? row.name.slice(0, -` (${via})`.length)
    : row.name;
  return name.slice(name.lastIndexOf("/") + 1);
};

const servedFor = (row: ModelGroup): string | null =>
  [
    ...new Set(row.offers.flatMap(({ offer }) => servedBy(offer.id) ?? [])),
  ].join(", ") || null;

const byMaker = (
  rows: readonly ModelGroup[],
  families: readonly ModelGroup[],
): readonly (readonly [string, readonly ModelGroup[]])[] => {
  const makers = new Map<string, ModelGroup[]>();
  for (const row of rows) {
    const maker = families.includes(row) ? "Families" : makerFor(row);
    makers.set(maker, [...(makers.get(maker) ?? []), row]);
  }
  return [...makers].sort(
    ([a], [b]) => Number(a === OTHER_MAKER) - Number(b === OTHER_MAKER),
  );
};

export const modelShown = (
  options: ModelOptions,
  model: ModelId,
):
  | "default"
  | { readonly name: string; readonly served: string | null }
  | null => {
  if (namesProgramDefault(providerListings(options.providers.catalog), model))
    return "default";
  const row = groupOf(catalogRows(options), model, options.providers.matches);
  return row && { name: nameFor(row), served: servedFor(row) };
};

export const modelName = (
  options: ModelOptions,
  model: ModelId | null,
): string | null => {
  const shown = model && modelShown(options, model);
  return shown === "default" ? null : shown ? shown.name : model;
};

export const routeName = (
  options: ModelOptions,
  row: Pick<ModelRoute, "family" | "model">,
) =>
  row.model === null
    ? "Program default"
    : row.family
      ? familyName(options.providers.families, row.model)
      : modelName(options, row.model);
export const choiceName = (options: ModelOptions, choice: ProviderChoice) =>
  "routes" in choice
    ? routeName(options, choice.routes[0]!)
    : modelName(options, choice.model);
export const choiceEffort = (choice: ProviderChoice) =>
  "routes" in choice ? choice.routes[0]!.effort : choice.effort;
export const standsAside = (choice: ProviderChoice): ProviderChoice =>
  awaitsAChoice(choice) ? EMPTY : withoutStandIn(choice);

export const selectionUnder = (
  own: ProviderChoice | null,
  base: ProviderChoice,
): ProviderChoice =>
  providerSelection(own, own && !awaitsAChoice(own) ? standsAside(base) : base);

function RoutePreview({
  options,
  chosen,
  waits,
  candidates,
  saved,
}: {
  readonly options: ModelOptions;
  readonly chosen: ProviderChoice;
  readonly waits: boolean;
  readonly candidates: readonly {
    readonly provider: string;
    readonly route: Picked;
  }[];
  readonly saved: boolean;
}) {
  const lock = legacyLock(chosen);
  const fixed = "routes" in chosen && chosen.routes.length === 1;
  const locked = lock ? providerWords(options, lock.account) : null;
  const routes = waits
    ? []
    : candidates.map(({ provider, route }) => {
        const live = options.providers.catalog.find((p) => p.id === provider)!;
        return {
          route,
          provider: providerWords(options, live),
          offer: live.offers.find((o) => o.id === route.model),
          reason: live.reason,
        };
      });
  const next = saved
    ? routes.find(
        ({ route }) => options.next && samePicked(route, options.next),
      )
    : routes.find(({ reason }) => !reason);
  return (
    <div className="rounded-row bg-turn px-3 py-2 text-meta">
      <div role="status">
        {next ? (
          <span>
            Next turn via {next.provider.name}
            {next.provider.metered ? " · Metered" : ""} ·{" "}
            {next.offer?.name ?? next.route.model ?? "Program default"} ·{" "}
            {next.route.effort ?? "Default effort"}
          </span>
        ) : locked ? (
          "Waiting for " + locked.name
        ) : waits ? (
          "Work waits until you choose a model"
        ) : (
          "No provider available for this choice."
        )}
      </div>
      {(fixed || locked) && (
        <p className={SUB}>
          {locked && `${locked.endpoint ?? lock?.machine} · `}No fallback to
          another provider
        </p>
      )}
      {routes.length > 0 && (
        <ol
          aria-label="Routes in order"
          className="mb-0 mt-1 list-decimal pl-4"
        >
          {routes.map(({ route, provider, offer, reason }, i) => (
            <li key={i} className="break-words py-1">
              {[
                offer?.name ?? route.model ?? "Program default",
                route.model && servedBy(route.model),
                route.effort ?? "Default effort",
              ]
                .filter(Boolean)
                .join(" · ")}
              <span className={cx("block", SUB)}>
                {provider.via} · {provider.kind} · {reason ?? "Available"}
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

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
  const [applied, apply] = useState<{
    before: ProviderChoice | null;
    next: ProviderChoice | null;
  } | null>(null);
  const [query, search] = useState("");
  const [limit, show] = useState(40);
  const [index, select] = useState(0);
  const [adding, add] = useState(false);
  const [pending, ask] = useState<
    Omit<ModelRoute, "provider"> | "current" | null
  >(null);
  const [busy, setBusy] = useState(false);
  const [notice, say] = useState<Notice | null>(null);
  const newest = useRef<{ next: ProviderChoice | null } | null>(null);
  const saving = useRef(false);
  const saveCurrent = useRef(save);
  useLayoutEffect(() => {
    saveCurrent.current = save;
  }, [save]);
  if (applied !== null && !sameJson(value, applied.before))
    apply(busy ? { before: value, next: applied.next } : null);
  const shown = applied ? applied.next : value;
  const pick = standsAside(shown ?? EMPTY);
  const chosen = providerSelection(pick, defaults);
  const exact = catalogRows(options);
  const families = useMemo(
    () => familyRows(exact, info.families),
    [exact, info.families],
  );
  const rows = "routes" in chosen ? chosen.routes : [];
  const position = adding
    ? rows.length
    : Math.min(index, Math.max(0, rows.length - 1));
  const active = rows[position];
  const model = adding ? null : active ? active.model : firstModel(chosen);
  const effort = adding ? null : active ? active.effort : choiceEffort(chosen);
  const lock = adding ? null : (active?.provider ?? chosenProvider(chosen));
  const selected = active?.family
    ? families.find((r) => r.id === model)
    : groupOf(exact, model, info.matches);
  const available = (c: ModelProvider, row: Omit<ModelRoute, "provider">) =>
    c.lockable &&
    providerRoutes(
      [c],
      { routes: [{ ...row, provider: c.id }] },
      info.matches,
      info.families,
    ).length > 0;
  const filtered = [...families, ...exact].filter((row) =>
    [row.name, row.id, ...row.offers.map((o) => o.offer.id)]
      .join(" ")
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  const visible =
    !query && selected && filtered.indexOf(selected) >= limit
      ? [selected, ...filtered.filter((r) => r !== selected)]
      : filtered;
  const waits = awaitsAChoice(
    scope
      ? selectionUnder(shown, info.defaults)
      : providerSelection(shown && standsAside(shown), info.defaults),
  );
  const locked = info.catalog.find((p) => p.id === lock);
  const update = async (whole: ProviderChoice): Promise<void> => {
    const next =
      "routes" in whole || whole.model || whole.lock ? whole : cleared;
    const settled = shown !== null && !awaitsAChoice(shown);
    if (sameJson(next, shown) || (settled && sameJson(whole, pick))) return;
    say(null);
    apply({ before: value, next });
    newest.current = { next };
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    let kept = applied;
    try {
      while (newest.current) {
        const { next } = newest.current;
        newest.current = null;
        const refused = await saveCurrent.current(next);
        if (refused === null) kept = { before: value, next };
        else if (!newest.current) {
          say(refused);
          apply(kept);
        }
      }
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };
  const source =
    scope ??
    (hasModelChoice(pick)
      ? "Only this Tendy"
      : info.source === "role"
        ? "From " + (roleName ?? "role")
        : info.source === "home"
          ? "Home default"
          : "From garden");
  const standard = choiceName(options, defaults);
  const change = (next: readonly ModelRoute[], at: number) => {
    select(at);
    add(false);
    ask(null);
    search("");
    void update(next.length ? { routes: next } : EMPTY);
  };
  const place = (row: ModelRoute) => {
    const next = [...rows];
    next.splice(position, 1, row);
    change(next, position);
  };
  const move = (i: number, to: number) => {
    const next = [...rows];
    next.splice(i, 1);
    next.splice(to, 0, rows[i]!);
    change(next, to);
  };
  const choose = (row: ModelGroup, family: boolean) => {
    const request = {
      model: row.id,
      family,
      effort: effort && row.efforts.includes(effort) ? effort : null,
      nearest: active?.nearest ?? false,
    };
    const eligible = info.catalog.filter((c) => available(c, request));
    const provider = lock
      ? eligible.find((c) => lock === c.id)
      : eligible.length === 1
        ? eligible[0]
        : null;
    if (provider) place({ ...request, provider: provider.id });
    else ask(request);
  };
  const request =
    pending && pending !== "current"
      ? pending
      : (active ?? { model, family: false, effort, nearest: false });
  const candidates = routeCandidates(
    info.catalog,
    chosen,
    info.matches,
    info.families,
  );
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
            aria-pressed={effort === level}
            className={cx(
              FOCUS_RING,
              "rounded-press px-2 py-1 text-meta capitalize text-muted hover:bg-hover aria-pressed:bg-card aria-pressed:text-ink touch:min-h-11",
            )}
            onClick={() =>
              active
                ? place({ ...active, effort: level })
                : void update({ model, effort: level, lock: legacyLock(pick) })
            }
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
      aria-busy={busy}
    >
      {pending ? (
        <>
          <button type="button" className={ROW} onClick={() => ask(null)}>
            ‹ Back to models
          </button>
          <div className="text-ui font-medium">
            Choose the provider for{" "}
            {request.model ? routeName(options, request) : "this route"}
          </div>
          {pending === "current" && !rows.length && (
            <button
              type="button"
              className={ROW}
              onClick={() => {
                void update(EMPTY);
                ask(null);
              }}
            >
              Program default
            </button>
          )}
          {info.catalog
            .filter((c) => c.lockable)
            .map((c) => {
              const item = providerWords(options, c);
              const missing = !available(c, request);
              return (
                <button
                  key={c.id}
                  type="button"
                  className={ROW}
                  aria-pressed={lock === c.id}
                  disabled={missing}
                  onClick={() => place({ ...request, provider: c.id })}
                >
                  <span className="min-w-0 flex-1 break-words">
                    {item.via}
                    <span className={cx("block", SUB)}>
                      {" "}
                      ·{" "}
                      {[
                        item.kind,
                        item.endpoint,
                        c.reason ??
                          (missing
                            ? request.model
                              ? "Model or effort unavailable"
                              : "Program default unavailable"
                            : null),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </span>
                </button>
              );
            })}
        </>
      ) : (
        <>
          <div className="text-ui font-medium">Configured · {source}</div>
          {rows.map((row, i) => {
            const present = info.catalog.some(
              (c) => c.id === row.provider && c.lockable,
            );
            const missing = !candidates.some((hit) => hit.index === i);
            return (
              <div
                key={i}
                className="flex min-w-0 flex-wrap items-center gap-1 border-b border-line pb-1"
              >
                <button
                  type="button"
                  aria-pressed={!adding && i === position}
                  className={cx(
                    ROW,
                    "flex-[1_1_10rem] aria-pressed:bg-selected",
                  )}
                  onClick={() => {
                    select(i);
                    add(false);
                    search("");
                  }}
                >
                  <span className="min-w-0 break-words">
                    Route {i + 1} · {routeName(options, row)} ·{" "}
                    {row.effort ?? "Default effort"}
                    <span className={cx("block", SUB)}>
                      {routeProvider([options], row.provider)}
                      {present && missing
                        ? " · Model or effort unavailable"
                        : ""}
                    </span>
                  </span>
                </button>
                <div className="ml-auto flex items-center">
                  {(
                    [
                      [-1, "up", "chevron_u"],
                      [1, "down", "chevron_d"],
                    ] as const
                  ).map(
                    ([delta, direction, icon]) =>
                      rows.length > 1 && (
                        <GlyphPress
                          key={direction}
                          look="square"
                          keys={null}
                          words={"Move route " + (i + 1) + " " + direction}
                          glyph={icon}
                          current={false}
                          disabled={i + delta < 0 || i + delta >= rows.length}
                          onPress={() => move(i, i + delta)}
                        />
                      ),
                  )}
                  <GlyphPress
                    look="square"
                    keys={null}
                    words={"Remove route " + (i + 1)}
                    glyph="x"
                    current={false}
                    disabled={false}
                    onPress={() =>
                      change(
                        rows.filter((_, at) => at !== i),
                        0,
                      )
                    }
                  />
                </div>
              </div>
            );
          })}
          {!rows.length && model && (
            <span className={SUB}>
              {choiceName(options, chosen)} · {effort ?? "Default effort"} ·{" "}
              {lock
                ? routeProvider([options], lock)
                : "Existing provider order"}
            </span>
          )}
          {adding ? (
            <button type="button" className={ROW} onClick={() => add(false)}>
              Cancel new route
            </button>
          ) : (
            rows.length > 0 && (
              <button
                type="button"
                className={cx(labelledPress("quiet"), "self-start")}
                onClick={() => {
                  add(true);
                  search("");
                }}
              >
                <Icon name="plus" size={14} />
                Add route
              </button>
            )
          )}
          {initialEffort && effortRow}
          {exact.length + families.length > 7 && (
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
              "min-w-0 overflow-y-auto [scrollbar-width:thin]",
              scope ? "max-h-80" : "max-h-56",
            )}
          >
            {byMaker(visible.slice(0, limit), families).map(([maker, rows]) => (
              <Fragment key={maker}>
                <div className="px-3 pb-1 pt-2 text-group text-muted">
                  {maker}
                </div>
                {rows.map((row) => {
                  const active = row === selected;
                  const distinct = row.id.startsWith("separate.")
                    ? info.catalog.find((c) =>
                        c.offers.some((one) => one === row.offers[0]?.offer),
                      )
                    : null;
                  const family = families.includes(row);
                  const usable =
                    (!family &&
                      row.offers.some((o) =>
                        info.catalog.some(
                          (c) => c.id === o.provider && c.lockable,
                        ),
                      )) ||
                    info.catalog.some((c) =>
                      available(c, {
                        model: row.id,
                        effort: null,
                        family,
                        nearest: false,
                      }),
                    );
                  return (
                    <button
                      type="button"
                      key={`${family}:${row.id}`}
                      className={cx(ROW, active && "bg-selected font-medium")}
                      data-order-panel="model"
                      disabled={!usable}
                      aria-pressed={active}
                      onClick={() => choose(row, family)}
                    >
                      <span className="min-w-0 flex-1 break-words">
                        {family ? row.name : nameFor(row)}
                      </span>
                      <span className={SUB}>
                        {usable
                          ? ((family ? null : servedFor(row)) ??
                            (distinct
                              ? providerWords(options, distinct).name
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
          <div className="flex min-w-0 flex-col gap-2">
            {!initialEffort && effortRow}
            {active?.model && (
              <div className="flex items-center justify-between gap-2 text-ui">
                Use nearest supported effort
                <Switch
                  label="Use nearest supported effort"
                  on={active.nearest}
                  onFlip={(nearest) => place({ ...active, nearest })}
                />
              </div>
            )}
            {!adding && (
              <button
                type="button"
                className={ROW}
                onClick={() => ask("current")}
              >
                <span className="flex-1">Provider</span>
                <span className="break-words">
                  {locked
                    ? providerLabel(options, locked).name
                    : lock
                      ? "Provider unavailable"
                      : "Choose provider"}
                </span>
                <Icon name="chevron_r" size={15} />
              </button>
            )}
            {(hasModelChoice(pick) || legacyLock(pick)) && (
              <button
                type="button"
                className={labelledPress("ghost")}
                onClick={() => change([], 0)}
              >
                Use default{standard ? " · " + standard : ""}
              </button>
            )}
            <RoutePreview
              options={options}
              chosen={chosen}
              waits={waits}
              candidates={candidates}
              saved={!scope && !applied && sameJson(value, info.personal)}
            />
            {notice && (
              <p
                role={notice.tone === "error" ? "alert" : "status"}
                className={cx(
                  "m-0 text-meta",
                  notice.tone === "error" ? "text-red" : "text-muted",
                )}
              >
                {notice.words}
              </p>
            )}
            {scope && (
              <div className="flex justify-end">
                <button
                  type="button"
                  className={labelledPress("ghost")}
                  onClick={close}
                >
                  Done
                </button>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
