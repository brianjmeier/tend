import { useId, useRef, useState } from "react";
import { GlyphPress } from "../kit/glyph-press";
import { labelledPress, TYPED } from "../kit/primitives";
import { FIELD } from "./row";

const rules = [
  ["pr.nothingWithoutYou", "My approval"],
  ["pr.adrLabel", "Protected changes"],
  ["pr.hazardPaths", "Protected changes"],
  ["pr.reviewerClearsAddOnly", "Protected changes"],
  ["pr.landNeedsApproval", "Review requirements"],
  ["pr.approvalChecks", "Review requirements"],
] as const;

export const approvalGroup = (id: string) =>
  rules.find(([key]) => id === key)?.[1];

export const approvalOrder = (id: string) => {
  const index = rules.findIndex(([key]) => key === id);
  return index < 0 ? rules.length : index;
};

type Field = {
  readonly label: string;
  readonly value: string;
  readonly choose: (value: string) => void;
};

const action = labelledPress("quiet");

export function ApprovalTime({
  label,
  value,
  choose,
  now,
}: Field & { readonly now: number }) {
  const saved = value.trim();
  const until =
    saved.startsWith("until ") && saved.endsWith("Z")
      ? saved.slice(6, -1)
      : null;
  const [draft, type] = useState<string | null>(null);
  const mode = draft !== null || until !== null ? "until" : saved;
  const date = draft ?? until ?? "";
  const time = Date.parse(`${date}Z`);
  const valid = time > now && /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d)?$/.test(date);
  const note = useId();
  const expired = draft === null && until !== null && time <= now;
  const chooseMode = (next: string) => {
    if (next === "until") return type("");
    type(null);
    if (next !== saved) choose(next);
  };
  return (
    <div className="contents">
      <select
        aria-label={label}
        aria-describedby={note}
        className={FIELD + " max-w-full"}
        value={mode}
        onChange={(e) => chooseMode(e.currentTarget.value)}
      >
        {mode !== "never" && mode !== "always" && mode !== "until" && (
          <option disabled value={mode}>
            Unknown setting
          </option>
        )}
        <option value="never">Never</option>
        <option value="always">Always</option>
        <option value="until">Until</option>
      </select>
      {mode === "until" && (
        <div className="flex min-w-0 basis-full flex-wrap items-center gap-2">
          <label className="flex min-w-0 flex-wrap items-center gap-2 text-meta text-muted">
            End time (UTC)
            <input
              className={FIELD + " min-w-0 max-w-full"}
              type="datetime-local"
              step="1"
              aria-describedby={note}
              aria-invalid={draft !== null && !valid}
              value={date}
              onKeyDown={(e) => {
                if (e.key === "Escape" && draft !== null) {
                  e.preventDefault();
                  e.stopPropagation();
                  type(null);
                }
              }}
              onChange={(e) => type(e.currentTarget.value)}
            />
          </label>
          {draft !== null && (
            <>
              <button
                type="button"
                className={action}
                onClick={() => type(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className={labelledPress("primary")}
                disabled={!valid}
                onClick={() => {
                  if (valid) choose(`until ${date}Z`);
                }}
              >
                Set time
              </button>
            </>
          )}
        </div>
      )}
      <span id={note} className="basis-full text-meta text-muted">
        {draft !== null && !valid ? (
          <span role="alert" className={date ? "text-red" : "text-muted"}>
            Choose a date and time in the future (UTC).
          </span>
        ) : expired ? (
          "Time expired. Other approval rules still apply."
        ) : mode === "never" ? (
          "Decisions and protected files can still require your approval."
        ) : mode === "always" ? (
          "Every pull request needs your approval."
        ) : mode === "until" && valid ? (
          "Ask before every merge until this time."
        ) : (
          "Choose when Tend should ask before merging."
        )}
      </span>
    </div>
  );
}

export function ApprovalList({
  label,
  value,
  choose,
  paths,
}: Field & { readonly paths: boolean }) {
  const entries = value
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const body = (
    <Entries
      key={value}
      label={label}
      entries={entries}
      choose={choose}
      paths={paths}
    />
  );
  return (
    <div className="min-w-0 basis-full">
      {paths ? (
        <details>
          <summary className="cursor-pointer py-1 text-ui text-accent-text touch:min-h-11 touch:py-3">
            {entries.length} protected {entries.length === 1 ? "path" : "paths"}
          </summary>
          <div className="pt-2">{body}</div>
        </details>
      ) : (
        body
      )}
    </div>
  );
}

function Entries({
  label,
  entries,
  choose,
  paths,
}: Omit<Field, "value"> & {
  readonly entries: readonly string[];
  readonly paths: boolean;
}) {
  const [editing, edit] = useState<number | null>(null);
  const [text, type] = useState("");
  const field = useRef<HTMLInputElement>(null);
  const note = useId();
  const entry = text.trim();
  const noun = paths ? "path" : "check";
  const invalid = entry.includes(",")
    ? `Enter one ${noun} at a time.`
    : entries.some((s, i) => i !== editing && s === entry)
      ? `This ${noun} is already listed.`
      : null;
  const ready =
    entry !== "" &&
    invalid === null &&
    (editing === null || entries[editing] !== entry);
  const start = (at: number | null) => {
    edit(at);
    type(at === null ? "" : entries[at]!);
    field.current?.focus();
  };
  const save = () => {
    if (!ready) return;
    const next = [...entries];
    next[editing ?? next.length] = entry;
    choose(next.join(", "));
  };
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {entries.length > 0 && (
        <ul
          aria-label={paths ? "Protected paths" : "Approval checks"}
          className="m-0 flex list-none flex-col gap-1 p-0"
        >
          {entries.map((name, i) => (
            <li
              key={i}
              className="flex min-w-0 items-center gap-2 rounded-press bg-paper px-2 py-1"
            >
              <span className="min-w-0 flex-1 break-all font-mono text-ui text-ink">
                {name}
              </span>
              <GlyphPress
                look="action"
                glyph="pencil"
                words={`Edit ${name}`}
                keys={null}
                current={editing === i}
                disabled={false}
                onPress={() => start(i)}
              />
              <GlyphPress
                look="action"
                glyph="trash"
                words={`Remove ${name}`}
                keys={null}
                current={false}
                disabled={editing !== null}
                onPress={() =>
                  choose(entries.filter((_, at) => at !== i).join(", "))
                }
              />
            </li>
          ))}
        </ul>
      )}
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <input
          {...TYPED}
          ref={field}
          className={FIELD + " min-w-0 flex-[1_1_12rem]"}
          aria-label={
            editing === null
              ? label
              : paths
                ? "Edit path pattern"
                : "Edit check name"
          }
          aria-describedby={note}
          aria-invalid={invalid !== null}
          placeholder={paths ? "Path pattern, e.g. db/**" : "Exact check name"}
          value={text}
          onChange={(e) => type(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Enter") {
              e.preventDefault();
              save();
            }
            if (e.key === "Escape" && (text || editing !== null)) {
              e.preventDefault();
              e.stopPropagation();
              start(null);
            }
          }}
        />
        {editing !== null && (
          <button type="button" className={action} onClick={() => start(null)}>
            Cancel
          </button>
        )}
        <button
          type="button"
          className={action}
          onClick={save}
          disabled={!ready}
        >
          {editing === null ? "Add" : "Save"} {noun}
        </button>
      </div>
      <span className="text-meta text-muted" id={note}>
        {invalid ? (
          <span className="text-red" role="alert">
            {invalid}
          </span>
        ) : paths ? (
          "Use * for a name or ** for nested folders."
        ) : (
          "Reviews can start while these checks wait. Required checks must still pass before merging."
        )}
      </span>
    </div>
  );
}
