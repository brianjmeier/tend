import type { ReactNode } from "react";

import {
  unseenEscaped,
  type GardenProposal,
  type Json,
  type ProposedRow,
} from "../../../../packages/protocol/src/index";
import {
  capitalised,
  isLeftOut,
  type Chosen,
} from "../../../../packages/view/src/asks";
import { secretWords } from "../../../../packages/view/src/machines";
import { useLive } from "../descriptions/live";
import { GlyphPress } from "../kit/glyph-press";
import { cx } from "../kit/icons";
import {
  ABOVE_UNREAD,
  NOWHERE_READ,
  savedRow,
  type WrittenIn,
} from "../settings/asked-change";
import { Was } from "../settings/declared";
import { JsonCode } from "../settings/json-code";
import { ROW_LINE } from "../settings/row";
import { RowLabel } from "../settings/row-label";
import type { HeldDrawing, HeldFrame, Hold } from "./answering";

export type SettingRow = Extract<ProposedRow, { readonly kind: "setting" }>;

type SecretRow = Extract<ProposedRow, { readonly kind: "secret" }>;

const lowered = (words: string): string =>
  `${words.charAt(0).toLowerCase()}${words.slice(1)}`;

export const typedSecretWords = (kept: string): string =>
  `Typed by you just now · ${lowered(kept)} when you Save`;

export const SECRET_LEFT_OUT = "Left out: nothing is kept";

const sentenceOf = (why: string): string =>
  `${capitalised(why)}${why.endsWith(".") ? "" : "."}`;

const notKeptWords = (why: string): string =>
  `Not kept last time. ${sentenceOf(why)}`;

const HIDDEN = "••••••••";

const SAID_VALUE =
  "row-inset m-0 pb-2 whitespace-pre-wrap text-ui text-ink [overflow-wrap:anywhere]";

export function CriticalWhy({ why }: { readonly why: string }) {
  return (
    <p
      data-critical-why=""
      className="row-inset m-0 -mt-1 pb-2 text-meta text-muted [overflow-wrap:anywhere]"
    >
      {sentenceOf(why)}
    </p>
  );
}

const wholeSaid = (value: Json, said: string | null): string | null => {
  if (said !== null) return said;
  if (value === null) return capitalised(ABOVE_UNREAD);
  return typeof value === "string" ? unseenEscaped(value) : null;
};

// All of a value a row would save, in its daemon's words where it gave any. With no words and no value it is what a garden above holds, which was not read here.
export function WholeValue({
  value,
  said,
}: {
  readonly value: Json;
  readonly said: string | null;
}) {
  const words = wholeSaid(value, said);
  if (words === null)
    return (
      <div className="row-inset pb-2">
        <JsonCode value={value} />
      </div>
    );
  return (
    <p data-held-value="" className={SAID_VALUE}>
      {words}
    </p>
  );
}

// Tend's words with each value they quote drawn as code, in its own direction so that it never turns the words around it. A value never holds a backquote of its own, so the quotes always pair.
const withCode = (words: string): readonly ReactNode[] =>
  words.split("`").map((part, at) =>
    at % 2 === 0 ? (
      part
    ) : (
      <code
        key={at}
        dir="auto"
        className="rounded-[4px] bg-paper px-1 font-mono text-meta"
      >
        {part}
      </code>
    ),
  );

export function SaidEffect({ effect }: { readonly effect: string }) {
  return (
    <div
      data-held-effect=""
      className={cx(SAID_VALUE, "flex flex-col gap-1 pt-3")}
    >
      {capitalised(effect)
        .split("\n")
        .map((line, at) => (
          <p key={at} className="m-0">
            {withCode(line)}
          </p>
        ))}
    </div>
  );
}

// A row drawn from what the daemon says of it, for a page that cannot list its setting, with nothing on it to change.
export function SaidRow({
  row,
  at,
}: {
  readonly row: SettingRow;
  readonly at: WrittenIn;
}) {
  const { says } = row;
  const effect = says?.effect ?? null;
  const to = says?.to ?? null;
  const saysAll = effect !== null && to !== null;
  const { why } = savedRow(at, row, row.value);
  return (
    <div data-held-row={row.id} className="flex min-w-0 flex-col">
      <div className={cx(ROW_LINE, "row-inset pb-1")}>
        <RowLabel
          label={says?.label ?? row.id}
          sub={
            saysAll ? null : <Was was={{ words: row.now, changed: false }} />
          }
        />
      </div>
      {effect === null ? null : <SaidEffect effect={effect} />}
      {saysAll ? null : <WholeValue value={row.value} said={to} />}
      {why === null ? null : <CriticalWhy why={why} />}
    </div>
  );
}

export function HeldSecret({
  row,
  chosen,
  kept,
  onHold,
}: {
  readonly row: SecretRow;
  readonly chosen: Chosen;
  readonly kept: string;
  readonly onHold: Hold;
}) {
  const left = isLeftOut(chosen, row);
  return (
    <div
      data-held-row={row.id}
      data-left-out={left ? "" : undefined}
      className="row-inset flex min-w-0 flex-col"
    >
      <div className={cx(ROW_LINE, "flex-wrap")}>
        <RowLabel
          label={row.label}
          sub={left ? SECRET_LEFT_OUT : typedSecretWords(kept)}
        />
        <span className="flex flex-none items-center gap-2">
          {left ? null : <span className="text-meta text-muted">{HIDDEN}</span>}
          <GlyphPress
            mark={null}
            glyph={left ? "undo" : "x"}
            words={left ? `Keep ${row.label}` : `Leave out ${row.label}`}
            keys={null}
            look="row"
            current={false}
            disabled={false}
            onPress={() => onHold(row, left ? true : null)}
          />
        </span>
      </div>
      {left || row.why === null ? null : (
        <p className="m-0 -mt-1 pb-2 text-meta text-muted [overflow-wrap:anywhere]">
          {notKeptWords(row.why)}
        </p>
      )}
    </div>
  );
}

const FRAME: Readonly<Record<HeldFrame, string>> = {
  edge: "",
  boxed: "rounded-press border border-line bg-card px-3.5",
};

export function HeldRows({
  settings,
  frame,
  children,
}: {
  readonly settings: GardenProposal;
  readonly frame: HeldFrame;
  readonly children: ReactNode;
}) {
  return (
    <div
      data-held-settings={settings.garden}
      className={cx(
        "flex min-w-0 flex-col divide-y divide-line py-1 [&_[data-row-label]]:min-w-[120px]",
        FRAME[frame],
      )}
    >
      {children}
    </div>
  );
}

// A proposal where no settings are read to draw its rows live, as in a conversation: each value stands whole, to save or drop as proposed.
export const SaidSettings: HeldDrawing = ({
  settings,
  chosen,
  onHold,
  frame,
}) => {
  const { data } = useLive();
  return (
    <HeldRows settings={settings} frame={frame}>
      {settings.rows.map((row) =>
        row.kind === "setting" ? (
          <SaidRow key={row.id} row={row} at={NOWHERE_READ} />
        ) : (
          <HeldSecret
            key={row.id}
            row={row}
            chosen={chosen}
            kept={secretWords(data)}
            onHold={onHold}
          />
        ),
      )}
    </HeldRows>
  );
};
