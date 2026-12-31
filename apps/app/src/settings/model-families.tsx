import { useState } from "react";
import {
  type ModelId,
  type ModelFamily,
  type ModelOptions,
  readModelFamilies,
  servedBy,
} from "../../../../packages/protocol/src/index";
import { catalogRows } from "../kit/provider-picker";
import { GlyphPress } from "../kit/glyph-press";
import { Combobox } from "@base-ui/react/combobox";
import { KEPT_INSIDE } from "../kit/select";
import { ITEM, POPUP } from "../kit/menu";
import { cx } from "../kit/icons";
import { FIELD } from "../kit/field";
import { labelledPress } from "../kit/primitives";
import type { Notice } from "../kit/refusal";

function ModelSearch({
  names,
  members,
  add,
}: {
  readonly names: ReadonlyMap<string, string>;
  readonly members: readonly string[];
  readonly add: (id: string) => void;
}) {
  const [query, search] = useState("");
  const available = [...names.keys()].filter((id) => !members.includes(id));
  return (
    <Combobox.Root<string>
      items={available}
      itemToStringLabel={(id) => names.get(id) + " " + id}
      autoHighlight
      value={null}
      inputValue={query}
      onInputValueChange={(value, event) =>
        search(event.reason === "input-change" ? value : "")
      }
      onValueChange={(id) => {
        if (id) add(id);
        search("");
      }}
    >
      <Combobox.Input
        aria-label="Search models"
        placeholder="Search models"
        className={cx(FIELD, "min-w-0 flex-1")}
      />
      <Combobox.Portal>
        <Combobox.Positioner
          align="start"
          sideOffset={4}
          collisionPadding={8}
          className="z-[var(--z-menu)]"
          {...KEPT_INSIDE}
        >
          <Combobox.Popup className={cx(POPUP, "w-[var(--anchor-width)]")}>
            <Combobox.Empty className="px-2 text-meta text-muted">
              {!names.size
                ? "No models listed"
                : !available.length
                  ? "All models added"
                  : "No matching models"}
            </Combobox.Empty>
            <Combobox.List className="max-h-64 overflow-y-auto overscroll-contain">
              {(id: string) => (
                <Combobox.Item
                  key={id}
                  value={id}
                  className={cx(ITEM, "text-ink")}
                >
                  <span className="min-w-0 [overflow-wrap:anywhere]">
                    {names.get(id)}
                    <span className="block text-meta text-muted">{id}</span>
                  </span>
                </Combobox.Item>
              )}
            </Combobox.List>
          </Combobox.Popup>
        </Combobox.Positioner>
      </Combobox.Portal>
    </Combobox.Root>
  );
}

const quiet = labelledPress("quiet");
export function ModelFamilies({
  rows,
  catalogs,
  editable,
  mint,
  write,
}: {
  readonly rows: readonly ModelFamily[];
  readonly catalogs: readonly ModelOptions[];
  readonly editable: boolean;
  readonly mint: () => ModelId;
  readonly write: (rows: readonly ModelFamily[]) => Promise<Notice | null>;
}) {
  const [draft, edit] = useState<ModelFamily | null>(null);
  const [custom, type] = useState<string | null>(null);
  const [busy, saving] = useState(false);
  const [issue, report] = useState<string | null>(null);
  const [deleting, confirm] = useState(false);
  const names = new Map(
    catalogs
      .flatMap(catalogRows)
      .map((row) => [
        row.id as string,
        [row.name, servedBy(row.id)].filter(Boolean).join(" · "),
      ]),
  );
  const title = (id: string) =>
    id.includes("*")
      ? "Latest matching “" + id + "”"
      : (names.get(id) ?? id + " · Not listed");
  const begin = (family: ModelFamily | null) => {
    edit(family);
    type(null);
    report(null);
    confirm(false);
  };
  const save = async (next: readonly ModelFamily[]) => {
    const checked = readModelFamilies(next);
    if (checked.kind === "refused") return report(checked.why);
    saving(true);
    try {
      const notice = await write(checked.value);
      if (notice) report(notice.words);
      else begin(null);
    } finally {
      saving(false);
    }
  };
  const kept = rows.some((row) => row.id === draft?.id);
  const change = (members: readonly string[]) => {
    if (draft) {
      edit({ ...draft, members });
      report(null);
    }
  };
  const append = (id: string) => {
    if (!draft) return;
    if (draft.members.includes(id))
      return report("That model is already in this family.");
    change([...draft.members, id]);
    type(null);
  };
  const move = (i: number, to: number) => {
    if (!draft) return;
    const members = [...draft.members];
    members.splice(i, 1);
    members.splice(to, 0, draft.members[i]!);
    change(members);
  };
  return (
    <div className="flex min-w-0 flex-col gap-2 text-ui">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-meta text-muted">
          {editable ? "Shared across gardens" : "Managed at Home"}
        </span>
        {editable && !draft && (
          <button
            type="button"
            className={quiet}
            onClick={() => begin({ id: mint(), name: "", members: [] })}
          >
            New family
          </button>
        )}
      </div>
      {rows
        .filter((row) => row.id !== draft?.id)
        .map((row) => (
          <div
            key={row.id}
            className="flex min-w-0 items-center gap-2 border-b border-line py-2"
          >
            <div className="min-w-0 flex-1 break-words">
              {row.name}
              <div className="text-meta text-muted">
                {row.members.map(title).join(" → ")}
              </div>
            </div>
            {editable && !draft && (
              <button
                type="button"
                className={quiet}
                aria-label={"Edit " + row.name}
                onClick={() => begin(row)}
              >
                Edit
              </button>
            )}
          </div>
        ))}
      {!editable && !rows.length && (
        <p className="m-0 text-meta text-muted">No families set at Home.</p>
      )}
      {draft && (
        <fieldset
          disabled={busy}
          className="flex min-w-0 flex-col gap-2 border-0 p-0"
        >
          <label>
            Family name
            <input
              className={FIELD}
              value={draft.name}
              maxLength={80}
              onChange={(e) => edit({ ...draft, name: e.target.value })}
            />
          </label>
          {draft.members.map((id, i) => (
            <div key={id} className="flex min-w-0 items-center gap-1">
              <span className="min-w-0 flex-1 break-words">
                {i + 1}. {title(id)}
              </span>
              <GlyphPress
                words={`Move member ${i + 1} up`}
                glyph="chevron_u"
                look="square"
                keys={null}
                disabled={!i}
                current={false}
                onPress={() => move(i, i - 1)}
              />
              <GlyphPress
                words={`Move member ${i + 1} down`}
                glyph="chevron_d"
                look="square"
                keys={null}
                disabled={i === draft.members.length - 1}
                current={false}
                onPress={() => move(i, i + 1)}
              />
              <GlyphPress
                words={`Remove member ${i + 1}`}
                glyph="x"
                look="square"
                keys={null}
                disabled={false}
                current={false}
                onPress={() => change(draft.members.filter((m) => m !== id))}
              />
            </div>
          ))}
          <div className="flex flex-wrap items-end gap-2">
            {custom === null ? (
              <ModelSearch names={names} members={draft.members} add={append} />
            ) : (
              <>
                <label className="min-w-0 flex-1">
                  Custom ID or wildcard
                  <input
                    className={FIELD}
                    placeholder="Use * for the latest match"
                    value={custom}
                    onChange={(e) => type(e.target.value)}
                  />
                </label>
                <button
                  type="button"
                  className={quiet}
                  disabled={!custom.trim()}
                  onClick={() => append(custom.trim())}
                >
                  Add member
                </button>
              </>
            )}
            <button
              type="button"
              className={quiet}
              onClick={() => type(custom === null ? "" : null)}
            >
              {custom === null ? "Advanced" : "Back to search"}
            </button>
          </div>
          {issue && (
            <p role="alert" className="m-0 text-red">
              {issue}
            </p>
          )}
          {deleting && (
            <p className="m-0 text-meta">
              Routes using this family will be unavailable until you replace it.
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            {kept && (
              <button
                type="button"
                className={quiet}
                onClick={() =>
                  deleting
                    ? void save(rows.filter((row) => row.id !== draft.id))
                    : confirm(true)
                }
              >
                {deleting ? "Confirm removal" : "Remove family"}
              </button>
            )}
            <button type="button" className={quiet} onClick={() => begin(null)}>
              Cancel
            </button>
            {!deleting && (
              <button
                type="button"
                className={labelledPress("primary")}
                disabled={!!custom?.trim()}
                onClick={() => {
                  const next = { ...draft, name: draft.name.trim() };
                  void save(
                    kept
                      ? rows.map((row) => (row.id === next.id ? next : row))
                      : [...rows, next],
                  );
                }}
              >
                Save family
              </button>
            )}
          </div>
        </fieldset>
      )}
    </div>
  );
}
