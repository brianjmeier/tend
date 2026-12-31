import { useRef, useState, type ReactNode } from "react";

import {
  banJson,
  banScopeWords,
  providerLabel,
  sameModelAccount,
  decodeWith,
  EVERYWHERE_BAN,
  pickedModelBan,
  ProgramName,
  type BanScope,
  type Json,
  type ModelBan,
} from "../../../../packages/protocol/src/index";
import { SuggestField } from "../kit/suggest-field";
import { GlyphPress } from "../kit/glyph-press";
import { Press } from "../kit/primitives";
import type { Notice } from "../kit/refusal";

import { Segmented } from "../kit/segmented";
import { SourceChip, type Mark } from "../kit/source-mark";
import { allPicks, type MachinePicks } from "./machine-picks";
import { Note } from "./note";

export type KeptBan = { readonly value: Json; readonly keptAbove: Mark | null };

export type BannedModelsProps = {
  readonly items: readonly KeptBan[];
  readonly picks: MachinePicks;
  readonly readOnly: boolean;
  readonly write: (own: readonly Json[]) => Promise<Notice | null>;
};

type BanRowData = {
  readonly ban: ModelBan;
  readonly keptAbove: Mark | null;
  readonly ownIndex: number | null;
};

const sameScope = (a: BanScope, b: BanScope): boolean => {
  if (a.kind !== b.kind) return false;
  if (a.kind === "everywhere") return true;
  if (a.kind === "program" && b.kind === "program")
    return a.program === b.program;
  if (a.kind === "provider" && b.kind === "provider")
    return a.provider === b.provider;
  if (a.kind === "account" && b.kind === "account")
    return sameModelAccount(a, b);
  return false;
};

const sameBan = (a: ModelBan, b: ModelBan): boolean =>
  a.model.toLowerCase() === b.model.toLowerCase() && sameScope(a.on, b.on);

const readBans = (
  items: readonly KeptBan[],
): {
  readonly rows: readonly BanRowData[];
  readonly own: readonly ModelBan[];
} => {
  const own: ModelBan[] = [];
  const rows: BanRowData[] = [];
  for (const item of items) {
    const decoded = decodeWith(pickedModelBan, item.value);
    if (decoded.kind !== "decoded") continue;
    if (item.keptAbove === null) {
      const ownIndex = own.length;
      own.push(decoded.value);
      rows.push({ ban: decoded.value, keptAbove: null, ownIndex });
    } else {
      rows.push({
        ban: decoded.value,
        keptAbove: item.keptAbove,
        ownIndex: null,
      });
    }
  }
  return { rows, own };
};

export function BannedModelsEditor({
  items,
  picks,
  readOnly,
  write,
}: BannedModelsProps): ReactNode {
  const offered = allPicks(picks);
  const entries = offered.kind === "read" ? offered.pickable.entries : [];
  const providers = [...picks.values()].flatMap((pick) =>
    pick.kind === "read"
      ? pick.options.providers.catalog
          .filter((provider) => provider.lockable)
          .map((provider) => ({
            provider,
            label: [
              picks.size > 1 ? pick.options.machine : null,
              providerLabel(pick.options, provider).via,
            ]
              .filter(Boolean)
              .join(" · "),
          }))
      : [],
  );
  const scopeWords = (on: BanScope) => {
    if (on.kind === "provider") {
      const found = providers.find(
        ({ provider }) => provider.id === on.provider,
      );
      return found ? "on " + found.label : "on an unavailable provider";
    }
    const named =
      on.kind === "account" &&
      providers.find(({ provider }) => sameModelAccount(provider, on));
    return named ? "on " + named.label : banScopeWords(on);
  };
  const suggestedModels = [
    ...new Set(
      entries.flatMap((entry) =>
        (entry.models?.listed?.models ?? []).map((offer) => String(offer.id)),
      ),
    ),
  ];
  const { rows, own } = readBans(items);

  const [adding, setAdding] = useState(false);
  const [pattern, setPattern] = useState("");
  const [scopeKind, setScopeKind] = useState<BanScope["kind"]>("everywhere");
  const [programName, setProgramName] = useState<string>(
    entries.find((e) => e.on)?.name ?? "",
  );
  const [providerKey, setProviderKey] = useState<string>(
    providers[0]?.provider.id ?? "",
  );
  const [notice, setNotice] = useState<Notice | null>(null);

  const opened = useRef(0);
  const saving = useRef<number | null>(null);
  const saveBans = async (next: readonly ModelBan[]): Promise<boolean> => {
    const form = opened.current;
    setNotice(null);
    const err = await write(next.map(banJson));
    if (form !== opened.current) return false;
    if (err !== null) {
      setNotice(err);
      return false;
    }
    return true;
  };

  const cancel = (): void => {
    opened.current += 1;
    setAdding(false);
    setNotice(null);
  };

  const submit = async (): Promise<void> => {
    if (saving.current === opened.current) return;
    const trimmed = pattern.trim();
    if (trimmed === "") {
      setNotice({
        tone: "error",
        words:
          "Enter a model id or pattern (for example, glm-3.5.3, glm-*, or opus).",
      });
      return;
    }
    let scope: BanScope = EVERYWHERE_BAN;
    if (scopeKind === "program") {
      const parsed = ProgramName.parse(programName.trim());
      if (parsed.kind === "refused") {
        setNotice({ tone: "error", words: "Choose a program." });
        return;
      }
      scope = { kind: "program", program: parsed.id };
    } else if (scopeKind === "provider") {
      const chosen = providers.find(
        (one) => one.provider.id === providerKey,
      )?.provider;
      if (chosen === undefined) {
        setNotice({ tone: "error", words: "Choose a provider." });
        return;
      }
      scope = { kind: "provider", provider: chosen.id };
    }

    const candidate: ModelBan = { model: trimmed, on: scope };
    const checked = decodeWith(pickedModelBan, banJson(candidate));
    if (checked.kind === "refused") {
      setNotice({ tone: "error", words: checked.why });
      return;
    }
    if (own.some((one) => sameBan(one, checked.value))) {
      setNotice({
        tone: "error",
        words: `${checked.value.model} (${scopeWords(checked.value.on)}) is already banned.`,
      });
      return;
    }
    const form = opened.current;
    saving.current = form;
    try {
      if (!(await saveBans([...own, checked.value]))) return;
    } finally {
      if (saving.current === form) saving.current = null;
    }
    setPattern("");
    setAdding(false);
  };

  return (
    <div data-banned-models="" className="flex flex-col gap-2 py-2 row-inset">
      {rows.length === 0 ? null : (
        <ul
          aria-label="Banned models"
          className="m-0 flex list-none flex-col gap-1 p-0"
        >
          {rows.map((row, index) => (
            <li
              key={`${row.ban.model}-${banScopeWords(row.ban.on)}-${index}`}
              className="flex items-center gap-2 rounded-tab border border-line bg-surface px-2.5 py-1.5"
            >
              <span className="min-w-0 flex-1 text-ui text-ink">
                <code className="font-mono text-ui">{row.ban.model}</code>{" "}
                <span className="rounded-chip bg-turn px-2 py-0.5 text-meta text-muted">
                  {scopeWords(row.ban.on)}
                </span>
              </span>
              {row.keptAbove === null ? null : (
                <SourceChip mark={row.keptAbove} />
              )}
              {readOnly || row.ownIndex === null ? null : (
                <GlyphPress
                  glyph="trash"
                  words={`Remove ban ${row.ban.model}`}
                  keys={null}
                  look="row"
                  current={false}
                  disabled={false}
                  onPress={() =>
                    void saveBans(own.filter((_, i) => i !== row.ownIndex))
                  }
                />
              )}
            </li>
          ))}
        </ul>
      )}

      <Note notice={notice} />

      {readOnly && rows.length === 0 ? (
        <p className="m-0 text-row-title text-ink">No model is banned.</p>
      ) : null}
      {readOnly ? null : adding ? (
        <div
          role="group"
          aria-label="Add banned model"
          className="flex flex-col gap-2.5 rounded-tab border border-line bg-turn p-3"
          onKeyDown={(event) => {
            if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
            event.preventDefault();
            cancel();
          }}
        >
          <SuggestField
            label="Model or pattern"
            placeholder="Model id or pattern (e.g. glm-*, opus)"
            value={pattern}
            suggestions={suggestedModels}
            onType={setPattern}
            onEnter={() => void submit()}
          />
          <Segmented
            label="Ban scope"
            value={scopeKind}
            options={[
              { value: "everywhere", label: "Everywhere" },

              { value: "program", label: "Program" },
              { value: "provider", label: "Provider" },
            ]}
            onChange={setScopeKind}
          />
          {scopeKind === "program" ? (
            <div className="flex flex-wrap gap-1.5">
              {entries
                .filter((entry) => entry.on)
                .map((entry) => {
                  const on = programName === String(entry.name);
                  return (
                    <button
                      key={entry.name}
                      type="button"
                      aria-pressed={on}
                      className={`rounded-chip border px-2.5 py-1 text-meta ${on ? "border-ink bg-ink text-surface" : "border-line bg-surface text-ink"}`}
                      onClick={() => setProgramName(String(entry.name))}
                    >
                      {entry.shown}
                    </button>
                  );
                })}
            </div>
          ) : null}
          {scopeKind === "provider" ? (
            <div className="flex flex-wrap gap-1.5">
              {providers.map(({ provider, label }) => {
                const on = providerKey === provider.id;
                return (
                  <button
                    key={provider.id}
                    type="button"
                    aria-pressed={on}
                    className={`rounded-chip border px-2.5 py-1 text-meta ${on ? "border-ink bg-ink text-surface" : "border-line bg-surface text-ink"}`}
                    onClick={() => setProviderKey(provider.id)}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          ) : null}
          <div className="flex items-center gap-2">
            <Press kind="primary" icon="check" onClick={() => void submit()}>
              Add ban
            </Press>
            <Press kind="quiet" icon="x" onClick={cancel}>
              Cancel
            </Press>
          </div>
        </div>
      ) : (
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <p className="m-0 min-w-0 flex-1 text-row-title text-ink">
            {rows.length === 0 ? "No model is banned." : null}
          </p>
          <Press kind="quiet" icon="plus" onClick={() => setAdding(true)}>
            Add banned model
          </Press>
        </div>
      )}
    </div>
  );
}
