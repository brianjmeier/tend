import { useId, useRef, useState, type ReactNode } from "react";

import {
  banJson,
  banScopeWords,
  credentialWords,
  decodeWith,
  EVERYWHERE_BAN,
  LadderName,
  OWN_SIGN_IN,
  pickedModelBan,
  ProgramName,
  sameCredential,
  type BanScope,
  type Json,
  type ModelBan,
  type PickedCredential,
  type PickEntry,
} from "../../../../packages/protocol/src/index";
import { FIELD } from "../kit/field";
import { GlyphPress } from "../kit/glyph-press";
import { Press } from "../kit/primitives";
import type { Notice } from "../kit/refusal";
import { entriesOf } from "../kit/route-picker";
import { Segmented } from "../kit/segmented";
import { SourceChip, type Mark } from "../kit/source-mark";
import { allPicks, type MachinePicks } from "./machine-picks";
import { Note } from "./note";

export type KeptBan = { readonly value: Json; readonly keptAbove: Mark | null };

export type BannedModelsProps = {
  readonly items: readonly KeptBan[];
  readonly pools: readonly LadderName[];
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
  if (a.kind === "pool" && b.kind === "pool") return a.pool === b.pool;
  if (a.kind === "program" && b.kind === "program")
    return a.program === b.program;
  if (a.kind === "account" && b.kind === "account")
    return (
      a.program === b.program && sameCredential(a.credential, b.credential)
    );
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

const accountsIn = (
  entries: readonly PickEntry[],
): readonly {
  readonly key: string;
  readonly label: string;
  readonly program: ProgramName;
  readonly credential: PickedCredential;
}[] =>
  entries
    .filter((entry) => entry.on)
    .flatMap((entry) => {
      const creds: readonly PickedCredential[] = [
        OWN_SIGN_IN,
        ...entry.accounts,
      ];
      return creds.map((credential) => ({
        key: `${entry.name}:${credential.kind}:${credential.kind === "own" ? "" : credential.name}`,
        label: `${entry.shown} · ${credentialWords(credential)}`,
        program: entry.name,
        credential,
      }));
    });

export function BannedModelsEditor({
  items,
  pools,
  picks,
  readOnly,
  write,
}: BannedModelsProps): ReactNode {
  const offered = allPicks(picks);
  const entries = entriesOf(offered);
  const allAccounts = accountsIn(entries);
  const suggestedModels = [
    ...new Set(
      entries.flatMap((entry) =>
        (entry.models?.listed?.models ?? []).map((offer) => String(offer.id)),
      ),
    ),
  ];
  const poolOptions = [
    ...new Set([
      ...pools,
      ...(offered.kind === "read" ? offered.pickable.ladders : []),
    ]),
  ];
  const { rows, own } = readBans(items);

  const listId = useId();
  const [adding, setAdding] = useState(false);
  const [pattern, setPattern] = useState("");
  const [scopeKind, setScopeKind] = useState<BanScope["kind"]>("everywhere");
  const [poolName, setPoolName] = useState<string>(
    poolOptions[0] ? String(poolOptions[0]) : "",
  );
  const [programName, setProgramName] = useState<string>(
    entries.find((e) => e.on)?.name ?? "",
  );
  const [accountKey, setAccountKey] = useState<string>(
    allAccounts[0]?.key ?? "",
  );
  const [notice, setNotice] = useState<Notice | null>(null);

  // Each opening of the form has its own number, so a save of one closed since says and holds up nothing.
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
    if (scopeKind === "pool") {
      const parsed = LadderName.parse(poolName.trim());
      if (parsed.kind === "refused") {
        setNotice({
          tone: "error",
          words: "Choose or type a valid pool name (for example, API).",
        });
        return;
      }
      scope = { kind: "pool", pool: parsed.id };
    } else if (scopeKind === "program") {
      const parsed = ProgramName.parse(programName.trim());
      if (parsed.kind === "refused") {
        setNotice({ tone: "error", words: "Choose a program." });
        return;
      }
      scope = { kind: "program", program: parsed.id };
    } else if (scopeKind === "account") {
      const chosen = allAccounts.find((one) => one.key === accountKey);
      if (chosen === undefined) {
        setNotice({ tone: "error", words: "Choose an account." });
        return;
      }
      scope = {
        kind: "account",
        program: chosen.program,
        credential: chosen.credential,
      };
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
        words: `${checked.value.model} (${banScopeWords(checked.value.on)}) is already banned.`,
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
      {rows.length === 0 ? (
        <p className="m-0 text-meta text-muted">
          No models banned. Ban a model everywhere (e.g. glm-*) or on a specific
          pool, program, or account (e.g. opus on API).
        </p>
      ) : (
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
                  {banScopeWords(row.ban.on)}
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
          <input
            type="text"
            autoFocus
            list={listId}
            aria-label="Model or pattern"
            placeholder="Model id or pattern (e.g. glm-*, opus)"
            className={FIELD}
            value={pattern}
            onChange={(event) => setPattern(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.nativeEvent.isComposing)
                void submit();
            }}
          />
          <datalist id={listId}>
            {suggestedModels.map((id) => (
              <option key={id} value={id} />
            ))}
          </datalist>
          <Segmented
            label="Ban scope"
            value={scopeKind}
            options={[
              { value: "everywhere", label: "Everywhere" },
              { value: "pool", label: "Pool" },
              { value: "program", label: "Program" },
              { value: "account", label: "Account" },
            ]}
            onChange={setScopeKind}
          />
          {scopeKind === "pool" ? (
            poolOptions.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {poolOptions.map((pool) => {
                  const on = poolName === String(pool);
                  return (
                    <button
                      key={pool}
                      type="button"
                      aria-pressed={on}
                      className={`rounded-chip border px-2.5 py-1 text-meta ${on ? "border-ink bg-ink text-surface" : "border-line bg-surface text-ink"}`}
                      onClick={() => setPoolName(String(pool))}
                    >
                      {pool}
                    </button>
                  );
                })}
              </div>
            ) : (
              <input
                type="text"
                aria-label="Pool name"
                placeholder="Pool name (e.g. API)"
                className={FIELD}
                value={poolName}
                onChange={(event) => setPoolName(event.target.value)}
              />
            )
          ) : null}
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
          {scopeKind === "account" ? (
            <div className="flex flex-wrap gap-1.5">
              {allAccounts.map((acct) => {
                const on = accountKey === acct.key;
                return (
                  <button
                    key={acct.key}
                    type="button"
                    aria-pressed={on}
                    className={`rounded-chip border px-2.5 py-1 text-meta ${on ? "border-ink bg-ink text-surface" : "border-line bg-surface text-ink"}`}
                    onClick={() => setAccountKey(acct.key)}
                  >
                    {acct.label}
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
        <div>
          <Press kind="quiet" icon="plus" onClick={() => setAdding(true)}>
            Add banned model
          </Press>
        </div>
      )}
    </div>
  );
}
