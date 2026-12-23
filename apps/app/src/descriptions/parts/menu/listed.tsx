import { Menu as BaseMenu } from "@base-ui/react/menu";
import type { Glyph } from "../../../../../../packages/kit/src/parts/press/press";
import { cx, Icon } from "../../../kit/icons";
import { ITEM, POPUP } from "../../../kit/menu";
import { useOpener } from "../../../kit/use-overlay-focus";
import type { Setting } from "../drawing";
import { useField } from "../fields";
import { Sentence, type Acting } from "../../../kit/press-button";

export type Row =
  | { readonly kind: "press"; readonly glyph: Glyph; readonly press: Acting }
  | {
      readonly kind: "check";
      readonly glyph: Glyph;
      readonly checked: boolean;
      readonly flip: Setting;
    }
  | { readonly kind: "note"; readonly words: string };

export type Entry =
  | Row
  | {
      readonly kind: "group";
      readonly name: string;
      readonly rows: readonly Row[];
    };

export type Listed = {
  readonly name: string;
  readonly rows: readonly Entry[];
  readonly close: Acting;
};

export function Word({
  glyph,
  word,
}: {
  readonly glyph: Glyph;
  readonly word: string;
}) {
  return (
    <span className="flex min-w-0 flex-1 items-center gap-2.5">
      <span className="flex-none text-muted">
        <Icon name={glyph} size={14} />
      </span>
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{word}</span>
    </span>
  );
}

export function Checked({
  glyph,
  word,
  checked,
}: {
  readonly glyph: Glyph;
  readonly word: string;
  readonly checked: boolean;
}) {
  return (
    <>
      <Word glyph={glyph} word={word} />
      <span className="flex size-[13px] flex-none text-ink">
        {checked ? <Icon name="check" size={13} /> : null}
      </span>
    </>
  );
}

export function Title({ name }: { readonly name: string }) {
  return (
    <div
      aria-hidden="true"
      className="break-words px-[10px] pb-1 pt-1.5 text-meta font-semibold text-ink"
    >
      {name}
    </div>
  );
}

export function Heading({ name }: { readonly name: string }) {
  return (
    <div
      aria-hidden="true"
      className="break-words px-[10px] pb-1 pt-1.5 text-eyebrow uppercase text-faint"
    >
      {name}
    </div>
  );
}

export function Note({ words }: { readonly words: string }) {
  return (
    <div className="break-words px-[10px] py-1 text-meta text-muted">
      {words}
    </div>
  );
}

function WindowCheck({
  row,
}: {
  readonly row: Extract<Row, { readonly kind: "check" }>;
}) {
  const { held, write } = useField(row.flip, row.checked);
  return (
    <Sentence told={row.flip}>
      {(described) => (
        <BaseMenu.CheckboxItem
          aria-describedby={described}
          checked={held}
          closeOnClick={false}
          onCheckedChange={(next) => write(next)}
          className={cx(ITEM, "text-ink")}
        >
          <Checked glyph={row.glyph} word={row.flip.word} checked={held} />
        </BaseMenu.CheckboxItem>
      )}
    </Sentence>
  );
}

function WindowRow({ row }: { readonly row: Row }) {
  if (row.kind === "note") return <Note words={row.words} />;
  if (row.kind === "check") return <WindowCheck row={row} />;
  return (
    <Sentence told={row.press}>
      {(described) => (
        <BaseMenu.Item
          aria-describedby={described}
          closeOnClick={false}
          onClick={row.press.act}
          className={cx(ITEM, "text-ink")}
        >
          <Word glyph={row.glyph} word={row.press.word} />
        </BaseMenu.Item>
      )}
    </Sentence>
  );
}

export function WindowMenu({ name, rows, close }: Listed) {
  const opener = useOpener();
  return (
    <BaseMenu.Root
      open
      modal={false}
      onOpenChange={(open) => {
        if (!open) close.act();
      }}
    >
      <BaseMenu.Portal>
        <BaseMenu.Positioner
          anchor={opener}
          side="bottom"
          align="start"
          sideOffset={4}
          collisionPadding={8}
          collisionAvoidance={{ side: "flip", align: "shift" }}
          className="z-[var(--z-menu)]"
        >
          <BaseMenu.Popup
            aria-label={name}
            aria-labelledby={undefined}
            finalFocus={opener === null ? true : { current: opener }}
            className={cx(
              POPUP,
              "w-max min-w-[200px] max-w-[min(340px,calc(100vw-16px))] bg-surface",
            )}
          >
            <Title name={name} />
            {rows.map((entry, index) =>
              entry.kind === "group" ? (
                <BaseMenu.Group key={index} aria-label={entry.name}>
                  <Heading name={entry.name} />
                  {entry.rows.map((row, at) => (
                    <WindowRow key={at} row={row} />
                  ))}
                </BaseMenu.Group>
              ) : (
                <WindowRow key={index} row={entry} />
              ),
            )}
          </BaseMenu.Popup>
        </BaseMenu.Positioner>
      </BaseMenu.Portal>
    </BaseMenu.Root>
  );
}
