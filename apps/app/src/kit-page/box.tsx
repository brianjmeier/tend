import { cx } from "../kit/icons";
import { ITEM, POPUP } from "../kit/menu";
import type { Place } from "../descriptions/place";
import {
  Checked,
  Heading,
  Note,
  Title,
  Word,
  type Listed,
  type Row,
} from "../descriptions/parts/menu/listed";
import { useField } from "../descriptions/parts/fields";
import { Sentence } from "../descriptions/parts/press/press";
import { SURFACE, type Covering } from "../descriptions/parts/overlay/covering";
import {
  closesOnDim,
  closesOnEscape,
  NOTHING_MORE,
} from "../kit/use-overlay-focus";

function BoxCover({ name, role, surface, onClose, children }: Covering) {
  return (
    <div
      data-dimmed="box"
      className="relative flex min-h-[220px] min-w-0 overflow-hidden rounded-card bg-scrim-strong p-4"
      onClick={closesOnDim(onClose)}
      onKeyDown={closesOnEscape(onClose, () => {})}
    >
      <div
        role={role}
        aria-modal="false"
        aria-label={name}
        tabIndex={-1}
        className={cx(SURFACE, surface)}
      >
        {children}
      </div>
    </div>
  );
}

const BOX_ITEM = cx(ITEM, "text-ink hover:bg-hover focus-visible:bg-hover");

function BoxCheck({
  row,
}: {
  readonly row: Extract<Row, { readonly kind: "check" }>;
}) {
  const { held, write } = useField(row.flip, row.checked);
  return (
    <Sentence told={row.flip}>
      {(described) => (
        <button
          type="button"
          role="menuitemcheckbox"
          aria-checked={held}
          aria-describedby={described}
          className={BOX_ITEM}
          onClick={() => write(!held)}
        >
          <Checked glyph={row.glyph} word={row.flip.word} checked={held} />
        </button>
      )}
    </Sentence>
  );
}

function BoxRow({ row }: { readonly row: Row }) {
  if (row.kind === "note") return <Note words={row.words} />;
  if (row.kind === "check") return <BoxCheck row={row} />;
  return (
    <Sentence told={row.press}>
      {(described) => (
        <button
          type="button"
          role="menuitem"
          aria-describedby={described}
          className={BOX_ITEM}
          onClick={row.press.act}
        >
          <Word glyph={row.glyph} word={row.press.word} />
        </button>
      )}
    </Sentence>
  );
}

function BoxMenu({ name, rows, close }: Listed) {
  return (
    <div
      role="menu"
      aria-label={name}
      className={cx(
        POPUP,
        "w-max min-w-[200px] max-w-full self-start bg-surface",
      )}
      onKeyDown={closesOnEscape(close.act, NOTHING_MORE)}
    >
      <Title name={name} />
      {rows.map((entry, index) =>
        entry.kind === "group" ? (
          <div key={index} role="group" aria-label={entry.name}>
            <Heading name={entry.name} />
            {entry.rows.map((row, at) => (
              <BoxRow key={at} row={row} />
            ))}
          </div>
        ) : (
          <BoxRow key={index} row={entry} />
        ),
      )}
    </div>
  );
}

export const IN_THE_BOX: Place = {
  Cover: BoxCover,
  Menu: BoxMenu,
  toast: { at: "box", placed: "self-start" },
};
