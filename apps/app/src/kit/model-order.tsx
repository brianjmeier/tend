import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  canonicalModel,
  matchModelOffer,
  targetOf,
  type Effort,
  type ModelId,
  type ProgramName,
  credentialWords,
  OWN_SIGN_IN,
  sameModelAccount as same,
  sameJson,
  type MapCard,
  type ModelOrder,
  type ModelPreference,
  type ModelAccount,
  type ModelOffer,
  type PickEntry,
} from "../../../../packages/protocol/src/index";
import { accountKey, accountPreview, accountSummary } from "./account-preview";
import { cx, Icon } from "./icons";
import { PressMenu } from "./menu";
import { ProgramMark } from "./program-mark";
import { labelledPress, navRowClass } from "./primitives";
import { focusKept } from "./use-overlay-focus";
import { useRemoves } from "./removes";
import type { Notice } from "./refusal";

type Order = ModelOrder;
type Model = ModelPreference;
type Panel = "model" | "backup" | "order" | "accounts" | "effort";
type Draft = { readonly before: Order; readonly value: Order };
const sameModel = (a: Model, b: Model) =>
  a.model === b.model && a.effort === b.effort;
const rearranged = <T,>(
  list: readonly T[],
  index: number,
  delta: -1 | 0 | 1 | "first",
) => {
  const next = [...list];
  const [one] = next.splice(index, 1);
  if (delta !== 0) next.splice(delta === "first" ? 0 : index + delta, 0, one!);
  return next;
};
const FIRST_ACCOUNT = "Choose first account";
const ROW =
  "flex w-full min-w-0 items-center gap-2 border-b border-line px-3 py-2 text-left text-ui text-ink last:border-b-0";
const BOX = "min-w-0 overflow-hidden rounded-row border border-line bg-card";
const SUB = "m-0 break-words text-meta text-muted";
const ACTION = cx(labelledPress("ghost"), "shrink-0");
const LINK =
  "min-h-8 rounded-press px-2 text-meta font-medium text-accent-text hover:bg-hover touch:min-h-11";
const PAGE_SIZE = 40;
const NO_ACCOUNTS: readonly MapCard[] = [];
const AUTO: Model = { model: null, effort: null };

type EffortTarget = {
  readonly program: ProgramName;
  readonly model: ModelId;
  readonly effort: string | null;
};

// The current model may be a backup, and different programs may list an
// alias under a different ID. Keep the user's spelling and order intact.
export function withEffort(
  order: Order,
  entries: readonly PickEntry[],
  target: EffortTarget,
  effort: Effort | null,
): Order | string {
  const listed =
    entries.find((entry) => entry.name === target.program)?.models?.listed
      ?.models ?? [];
  const models = order.models?.length
    ? order.models
    : [{ model: target.model, effort: null }];
  const matches = models.filter(
    (step) =>
      matchModelOffer(targetOf(step.model), step.effort, listed)?.offer?.id ===
      target.model,
  );
  const current =
    matches.find((step) => step.effort === target.effort) ??
    (matches.length === 1 ? matches[0] : undefined);
  if (!current)
    return "The running model changed. Reopen the picker to adjust its effort.";
  const next = { ...current, effort };
  if (models.some((step) => step !== current && sameModel(step, next)))
    return "That model and effort are already in the order.";
  return {
    ...order,
    models: models.map((step) => (step === current ? next : step)),
  };
}

function Moves({
  name,
  index,
  count,
  change,
}: {
  readonly name: string;
  readonly index: number;
  readonly count: number;
  readonly change: (delta: -1 | 0 | 1) => void;
}) {
  const remove = useRemoves();
  return (
    <span className="flex flex-none items-center">
      {([-1, 1, 0] as const).map((delta) => (
        <button
          key={delta}
          type="button"
          className="flex size-7 items-center justify-center rounded-press text-muted hover:bg-hover disabled:opacity-30 touch:size-10"
          disabled={
            (delta === -1 && !index) || (delta === 1 && index === count - 1)
          }
          aria-label={
            delta === 0
              ? "Remove " + name
              : "Move " + name + (delta < 0 ? " up" : " down")
          }
          onClick={delta === 0 ? remove(() => change(0)) : () => change(delta)}
        >
          <Icon
            name={delta === 0 ? "x" : delta === -1 ? "up" : "down"}
            size={14}
          />
        </button>
      ))}
    </span>
  );
}

export function ModelOrderEditor({
  order,
  entries,
  available,
  save,
  opening,
  inherit,
  close,
  refresh,
  effort: target,
  cancelCreate,
  heading,
  finishEdit,
}: {
  readonly order: Order;
  readonly entries: readonly PickEntry[];
  readonly available: readonly ModelAccount[];
  readonly save: ((order: Order) => Promise<Notice | null>) | null;
  readonly effort?: EffortTarget | null;
  readonly opening?: Panel;
  readonly inherit?: (() => Promise<Notice | null>) | null;
  readonly close?: () => void;
  readonly cancelCreate?: () => void;
  readonly heading?: ReactNode;
  readonly finishEdit?: () => void;
  readonly refresh?: (entry: PickEntry) => Promise<string | null>;
}) {
  const [panel, go] = useState<Panel | null>(opening ?? null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [query, search] = useState("");
  const [limit, show] = useState(PAGE_SIZE);
  const [effortFor, setEffortFor] = useState<ModelOffer | null>(() =>
    target
      ? (entries
          .find((entry) => entry.name === target.program)
          ?.models?.listed?.models.find((one) => one.id === target.model) ??
        null)
      : null,
  );
  const [busy, setBusy] = useState(false);
  const [notice, say] = useState<Notice | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const choicesPanel = useRef<HTMLDivElement>(null);
  const backButton = useRef<HTMLButtonElement>(null);
  const firstEffort = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  const primary = useRef<HTMLButtonElement | null>(null);
  const headed = useRef<HTMLDivElement>(null);
  const readOnly = save === null;
  const value = draft?.value ?? order;
  const models = value.models ?? [],
    accounts = value.accounts ?? [];
  const { active, choices, offers, catalog } = useMemo(() => {
    const active = entries.filter((e) => e.on);
    const choices = active
      .flatMap((e) =>
        [OWN_SIGN_IN, ...e.accounts].map((credential) => ({
          program: e.name,
          credential,
        })),
      )
      .filter((a, i, all) => all.findIndex((b) => same(a, b)) === i);
    const offers = new Map<string, ModelOffer>();
    const indexed = new Map<string, { offer: ModelOffer; words: string }>();
    for (const entry of active)
      for (const m of entry.models?.listed?.models ?? []) {
        offers.set(m.id, m);
        const key = canonicalModel(m.id);
        const words = [m.name, m.id, entry.shown, entry.name]
          .join(" ")
          .toLowerCase();
        const found = indexed.get(key);
        if (found) found.words += " " + words;
        else indexed.set(key, { offer: m, words });
      }
    return { active, choices, offers, catalog: [...indexed.values()] };
  }, [entries]);
  const label = (m: Model) =>
    [
      m.model === null
        ? "Program default"
        : (offers.get(m.model)?.name ?? m.model),
      m.effort,
    ]
      .filter(Boolean)
      .join(" · ");
  const preview = !panel ? NO_ACCOUNTS : accounts.length ? accounts : choices;
  const { program, title, accountText, live, through } = useMemo(
    () => accountPreview(entries, available, preview),
    [entries, available, preview],
  );
  const open = (next: Panel | null) => {
    // Hand focus to the one control that survives the change of panel.
    if (
      (next === "order" || next === "accounts") &&
      choicesPanel.current?.contains(document.activeElement)
    )
      focusKept(backButton.current);
    go(next);
    show(PAGE_SIZE);
    if (next !== "effort") setEffortFor(null);
    search("");
    say(null);
  };
  const back = () => {
    say(null);
    if (effortFor && panel !== "effort") return setEffortFor(null);
    focusKept(opener.current ?? primary.current);
    open(null);
  };
  useEffect(() => {
    if (panel !== "model" && panel !== "backup") return;
    focusKept(effortFor ? firstEffort.current : input.current);
  }, [panel, effortFor]);
  const edit = (part: Partial<Order>) => {
    setDraft({ before: draft?.before ?? order, value: { ...value, ...part } });
    say(null);
  };
  const choose = (m: Model) => {
    if (panel === "backup" && models.some((step) => sameModel(step, m))) {
      say({
        tone: "error",
        words: label(m) + " is already in the model order.",
      });
      return;
    }
    edit({
      models:
        panel === "backup"
          ? [...models, m]
          : [m, ...models.slice(1).filter((step) => !sameModel(step, m))],
    });
    open(accounts.length && through(m) ? "order" : "accounts");
  };
  const select = (m: ModelOffer) => {
    say(null);
    if (m.efforts.length) setEffortFor(m);
    else choose({ model: m.id, effort: null });
  };
  const submit = async (action: () => Promise<Notice | null>) => {
    if (busy) return;
    if (draft && !sameJson(draft.before, order)) {
      say({
        tone: "error",
        words: "The order changed elsewhere. Cancel to see the latest choices.",
      });
      return;
    }
    setBusy(true);
    try {
      const result = await action();
      if (result) {
        say(result);
        return;
      }
      setDraft(null);
      open(null);
      finishEdit?.();
      close?.();
    } finally {
      setBusy(false);
    }
  };
  const accountReason = (a: MapCard) =>
    live(a)?.reason ?? (!program(a) ? "Unavailable here" : null);
  const summary = (name: string, what: ReactNode, to: Panel) => (
    <button
      type="button"
      disabled={readOnly || busy}
      aria-label={name}
      ref={to === "model" ? primary : undefined}
      data-order-panel={to}
      className={cx(ROW, "enabled:hover:bg-hover")}
      onClick={(event) => {
        opener.current = event.currentTarget;
        open(to);
      }}
    >
      <span className="w-20 shrink-0 text-meta text-muted">{name}</span>
      <span className="min-w-0 flex-1 break-words font-medium">{what}</span>
      {readOnly ? null : <Icon name="chevron_r" size={14} />}
    </button>
  );
  const selecting = panel === "model" || panel === "backup";
  const term = query.toLowerCase().trim();
  const filtered =
    selecting && !effortFor
      ? catalog.filter((m) => m.words.includes(term))
      : [];
  const selected = accountSummary(accounts, readOnly ? "all" : "summary");
  const modelList = (
    <div ref={choicesPanel} className="flex min-w-0 flex-col gap-2">
      <input
        ref={input}
        type="search"
        aria-label="Search models"
        placeholder="Search all programs"
        className="h-9 w-full min-w-0 rounded-press border border-line-strong bg-card px-3 text-ui text-ink touch:h-11 touch:text-touch"
        value={query}
        onChange={(e) => {
          say(null);
          search(e.target.value);
          show(PAGE_SIZE);
        }}
        onKeyDown={(e) => {
          if (
            e.key === "Enter" &&
            !e.nativeEvent.isComposing &&
            filtered.length === 1
          ) {
            e.preventDefault();
            select(filtered[0]!.offer);
          }
        }}
      />
      <div className={BOX}>
        {!query && (
          <button
            type="button"
            className={cx(ROW, "hover:bg-hover")}
            onClick={() => choose(AUTO)}
          >
            Program default
          </button>
        )}
        {filtered.slice(0, limit).map(({ offer: m }) => {
          const run = through({ model: m.id, effort: null }, "summary");
          return (
            <button
              key={m.id}
              type="button"
              className={cx(ROW, "hover:bg-hover")}
              onClick={() => select(m)}
            >
              <span className="min-w-0 flex-1 break-words">
                {m.name}
                <span className={cx("block", SUB)}>
                  {run || "No eligible account selected"}
                </span>
              </span>
              <Icon name="chevron_r" size={14} />
            </button>
          );
        })}
        {filtered.length === 0 && (
          <p className={cx(ROW, SUB)}>No matching models.</p>
        )}
      </div>
      {filtered.length > limit && (
        <button
          type="button"
          className={LINK}
          onClick={() => show(limit + PAGE_SIZE)}
        >
          Show more models ({filtered.length - limit} remaining)
        </button>
      )}
      {refresh && (
        <div className="flex flex-wrap gap-1">
          {active.map((e) => (
            <button
              type="button"
              className={LINK}
              key={e.name}
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  const why = await refresh(e);
                  say(why ? { words: why, tone: "error" } : null);
                } finally {
                  setBusy(false);
                }
              }}
            >
              Refresh {e.shown}
            </button>
          ))}
        </div>
      )}
    </div>
  );
  const feedback = notice && (
    <p
      className={cx(SUB, notice.tone === "error" && "text-red")}
      role={notice.tone === "error" ? "alert" : "status"}
    >
      {notice.words}
    </p>
  );
  const changed = draft !== null && !sameJson(order, value);
  return (
    <div
      className="flex min-w-0 shrink-0 flex-col gap-2 text-ui text-ink"
      onKeyDown={(event) => {
        if (
          event.key === "Escape" &&
          panel &&
          !headed.current?.contains(event.target as Node)
        ) {
          event.preventDefault();
          event.stopPropagation();
          if (!effortFor && query) search("");
          else back();
        }
      }}
    >
      {heading && (
        <div ref={headed} inert={busy}>
          {heading}
        </div>
      )}
      <div className={BOX}>
        {summary(
          "Model",
          models.length ? label(models[0]!) : "Program default",
          "model",
        )}
        {summary(
          "Try next",
          models.slice(1).map(label).join(" → ") || "None",
          "order",
        )}
        {summary(
          "Accounts",
          accounts.length ? (
            <>
              {selected.first.map((a, i) => (
                <span key={i}>
                  {i > 0 ? " → " : ""}
                  <span>{title(a)}</span>
                  {a.credential.kind === "own"
                    ? null
                    : " · " + a.credential.name}
                </span>
              ))}
              {selected.more}
            </>
          ) : (
            "Inherited"
          ),
          "accounts",
        )}
      </div>
      {panel && (
        <div className="flex min-w-0 flex-col gap-2" inert={busy}>
          <div className="flex items-center justify-between gap-2">
            <strong className="text-ui">
              {effortFor
                ? "Effort"
                : panel === "accounts"
                  ? "Accounts for every model"
                  : panel === "order"
                    ? "Model order"
                    : panel === "backup"
                      ? "Add backup"
                      : "Choose a model"}
            </strong>
            <button
              ref={backButton}
              type="button"
              className={LINK}
              onClick={back}
            >
              Back
            </button>
          </div>
          {panel === "backup" && feedback}
          {effortFor ? (
            <div ref={choicesPanel} className={BOX}>
              {[null, ...effortFor.efforts].map((effort) => (
                <button
                  type="button"
                  key={effort ?? ""}
                  ref={effort === null ? firstEffort : undefined}
                  aria-pressed={
                    panel === "effort" ? effort === target?.effort : undefined
                  }
                  className={navRowClass("page")}
                  onClick={() => {
                    if (panel === "effort" && target) {
                      const next = withEffort(value, entries, target, effort);
                      if (typeof next === "string")
                        return say({ tone: "error", words: next });
                      edit(next);
                      back();
                    } else choose({ model: effortFor.id, effort });
                  }}
                >
                  {effort ?? "Model default"}
                </button>
              ))}
            </div>
          ) : selecting ? (
            modelList
          ) : panel === "accounts" ? (
            <>
              <p className={SUB}>
                Try each eligible account before changing models.
              </p>
              {accounts.length > 3 && (
                <PressMenu
                  kind="quiet"
                  label={FIRST_ACCOUNT}
                  word={FIRST_ACCOUNT}
                  menuLabel={FIRST_ACCOUNT}
                  glyph={<Icon name="up" size={14} />}
                  width={252}
                  items={accounts.slice(1).map((a, i) => ({
                    kind: "item",
                    label: [accountText(a), accountReason(a)]
                      .filter(Boolean)
                      .join(" · "),
                    onSelect: () =>
                      edit({ accounts: rearranged(accounts, i + 1, "first") }),
                  }))}
                />
              )}
              <div className={BOX}>
                {accounts.map((a, i) => (
                  <div className={ROW} key={accountKey(a)}>
                    <span className="min-w-0 flex-1 break-words">
                      {i + 1}. {accountText(a)}
                      <span className={cx(SUB, "block")}>
                        {accountReason(a)}
                      </span>
                    </span>
                    <Moves
                      name={
                        accounts.some((b) => a !== b && b.program === a.program)
                          ? accountText(a)
                          : title(a)
                      }
                      index={i}
                      count={accounts.length}
                      change={(delta) =>
                        edit({ accounts: rearranged(accounts, i, delta) })
                      }
                    />
                  </div>
                ))}
                {choices
                  .filter((a) => !accounts.some((b) => same(a, b)))
                  .map((a) => (
                    <button
                      type="button"
                      key={accountKey(a)}
                      className={cx(ROW, "hover:bg-hover")}
                      onClick={() => edit({ accounts: [...accounts, a] })}
                    >
                      <ProgramMark kind={program(a)?.kind ?? null} size={15} />
                      <span className="min-w-0 flex-1 break-words">
                        {title(a)} · {credentialWords(a.credential)}{" "}
                        {live(a)?.reason}
                      </span>
                      <Icon name="plus" size={14} />
                    </button>
                  ))}
                {!accounts.length && !choices.length ? (
                  <p className="m-0 p-3 text-meta text-muted">
                    Enable a program in Settings to use an account.
                  </p>
                ) : null}
              </div>
            </>
          ) : (
            <>
              <div className={BOX}>
                {models.map((m, i) => (
                  <div className={ROW} key={JSON.stringify(m)}>
                    <span className="min-w-0 flex-1 break-words">
                      {label(m)}
                    </span>
                    <Moves
                      name={"model " + (i + 1)}
                      index={i}
                      count={models.length}
                      change={(delta) =>
                        edit({ models: rearranged(models, i, delta) })
                      }
                    />
                  </div>
                ))}
              </div>
              <button
                type="button"
                className={ACTION}
                onClick={() => open(models.length ? "backup" : "model")}
              >
                {models.length ? "Add backup" : "Choose model"}
              </button>
            </>
          )}
          {accounts.length > 0 && !selecting && !effortFor && (
            <div
              role="group"
              aria-label="Effective order"
              className="rounded-row bg-turn p-3 text-meta"
            >
              {(models.length ? models : [AUTO]).map((m, i) => (
                <div key={i} className="flex flex-wrap justify-between gap-x-2">
                  <span>{label(m)}</span>
                  <span className="break-words text-muted">
                    {through(m) || "No eligible account"}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      {panel !== "backup" && feedback}
      {!readOnly && (
        <div className="flex flex-wrap items-center gap-2">
          {inherit && (
            <button
              type="button"
              className={LINK}
              disabled={busy}
              onClick={() => void submit(inherit)}
            >
              Use garden defaults
            </button>
          )}
          {(changed || cancelCreate || finishEdit) && (
            <>
              <button
                type="button"
                className={labelledPress("primary")}
                disabled={busy || (!changed && !finishEdit)}
                aria-busy={busy}
                onClick={() => void submit(() => save(value))}
              >
                {busy ? "Saving…" : cancelCreate ? "Create defaults" : "Save"}
              </button>
              <button
                type="button"
                className={ACTION}
                disabled={busy}
                onClick={() => {
                  cancelCreate?.();
                  finishEdit?.();
                  setDraft(null);
                  setEffortFor(null);
                  open(null);
                }}
              >
                Cancel
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
