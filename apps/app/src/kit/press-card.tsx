import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import type {
  InputField,
  PressGlyph,
  RowAsks,
} from "../../../../packages/protocol/src/index";
import {
  sentOf,
  type OpenFields,
  type PressedOn,
  type PressShown,
  type Typed,
} from "../../../../packages/view/src/index";
import type { BoardResult, PressAnswer } from "../descriptions/acts";
import { usePresses } from "../descriptions/presses";
import { Confirm } from "./confirm";
import { FIELD } from "./field";
import { GlyphPress } from "./glyph-press";
import { usePressShape } from "./press-button";
import { cx, Icon, type IconName } from "./icons";
import {
  Breakable,
  BREAKABLE_WORDS,
  FOCUS_RING,
  LABELLED_PRESS,
  labelledPress,
  Press,
} from "./primitives";
import { useSamePress } from "./multiple-click";
import { useTimers } from "./timers";

export const RAN_MS = 2_500;

const GLYPH: Readonly<Record<PressGlyph, IconName>> = {
  trash: "trash",
  play: "play",
  on: "pin",
  off: "pin_off",
};

const QUIET_PRESS = labelledPress("ghost");

const RUNS = cx("m-0 min-w-0 font-mono text-fact text-muted", BREAKABLE_WORDS);

type Outcome =
  { readonly kind: "idle" } | { readonly kind: "pressing" } | PressAnswer;

type Fields =
  | { readonly kind: "none" }
  | { readonly kind: "reading" }
  | { readonly kind: "read"; readonly fields: OpenFields };

const useFields = (press: PressShown, on: PressedOn): Fields => {
  const { ask } = usePresses();
  const asking = useRef(ask);
  useLayoutEffect(() => {
    asking.current = ask;
  });
  const asked = press.open.length > 0;
  const [fields, setFields] = useState<Fields>(
    asked ? { kind: "reading" } : { kind: "none" },
  );
  const board = JSON.stringify(on.board);
  const shown = JSON.stringify([press.tool, press.input, press.open]);
  useEffect(() => {
    if (!asked) return;
    let live = true;
    void asking.current({ kind: "readFields", on, press }).then((read) => {
      if (live) setFields({ kind: "read", fields: read });
    });
    return () => {
      live = false;
    };
  }, [board, shown]);
  return fields;
};

function RunsOpen({ press }: { readonly press: PressShown }) {
  const [whole, setWhole] = useState(false);
  const runs = press.runs;
  if (runs.whole === null)
    return (
      <p data-runs="" className={RUNS}>
        <Breakable text={runs.line} />
      </p>
    );
  return (
    <div data-runs="" className="flex min-w-0 flex-col items-start gap-1">
      {whole ? (
        <pre className={cx(RUNS, "whitespace-pre-wrap")}>
          <Breakable text={runs.whole} />
        </pre>
      ) : (
        <p className={RUNS}>
          <Breakable text={runs.line} />
        </p>
      )}
      <Press
        kind="ghost"
        icon={whole ? "up" : "down"}
        onClick={() => setWhole(!whole)}
      >
        {whole ? "Show less of the input" : "Show the whole input"}
      </Press>
    </div>
  );
}

function OpenInput({
  field,
  typed,
  onType,
}: {
  readonly field: InputField;
  readonly typed: string | boolean | undefined;
  readonly onType: (value: string | boolean) => void;
}) {
  const text = typeof typed === "string" ? typed : "";
  const takes = field.takes;
  if (takes.kind === "toggle")
    return (
      <input
        type="checkbox"
        aria-label={field.name}
        className={cx("size-4 accent-accent touch:size-6", FOCUS_RING)}
        checked={typed === true}
        onChange={(event) => onType(event.currentTarget.checked)}
      />
    );
  if (takes.kind === "choice")
    return (
      <select
        aria-label={field.name}
        className={FIELD}
        value={text}
        onChange={(event) => onType(event.currentTarget.value)}
      >
        <option value="">{field.required ? "Pick one" : "None"}</option>
        {takes.of.map((member) => (
          <option key={String(member)} value={String(member)}>
            {String(member)}
          </option>
        ))}
      </select>
    );
  if (takes.kind === "json")
    return (
      <textarea
        aria-label={field.name}
        placeholder={field.says ?? undefined}
        className={cx(FIELD, "h-auto min-h-14 py-1 font-mono text-meta")}
        value={text}
        onChange={(event) => onType(event.currentTarget.value)}
      />
    );
  return (
    <input
      type="text"
      inputMode={takes.kind === "number" ? "decimal" : "text"}
      aria-label={field.name}
      placeholder={field.says ?? undefined}
      className={cx(FIELD, "flex-1")}
      value={text}
      onChange={(event) => onType(event.currentTarget.value)}
    />
  );
}

function OpenInputs({
  fields,
  typed,
  onType,
}: {
  readonly fields: Fields;
  readonly typed: Typed;
  readonly onType: (name: string, value: string | boolean) => void;
}) {
  if (fields.kind === "none") return null;
  if (fields.kind === "reading")
    return (
      <p className="m-0 text-meta text-muted">Reading what its fields take…</p>
    );
  if (fields.fields.kind !== "fields")
    return (
      <p data-fields-unread="" className="m-0 text-meta text-amber">
        {fields.fields.words}
      </p>
    );
  return (
    <div className="flex flex-col gap-2">
      {fields.fields.fields.map((one) =>
        one.kind === "untaken" ? (
          <p
            key={one.name}
            className="m-0 text-meta text-amber"
          >{`It leaves ${one.name} open, a field its tool does not take.`}</p>
        ) : (
          <label
            key={one.field.name}
            className="flex min-w-0 flex-wrap items-center gap-2 text-ui text-ink"
          >
            <span className="font-mono text-meta">{one.field.name}</span>
            <OpenInput
              field={one.field}
              typed={typed[one.field.name]}
              onType={(value) => onType(one.field.name, value)}
            />
          </label>
        ),
      )}
    </div>
  );
}

type Pressing = {
  readonly on: PressedOn;
  readonly press: PressShown;
  readonly glyph: IconName;
  readonly fields: Fields;
  readonly typed: Typed;
  readonly onType: (name: string, value: string | boolean) => void;
  readonly outcome: Outcome;
  readonly send: () => Promise<void>;
};

export const PressNames = createContext<ReadonlyMap<number, string>>(new Map());

export const ReceivePress = createContext<
  (() => (reply: BoardResult) => void) | null
>(null);

const usePressing = (press: PressShown, on: PressedOn): Pressing => {
  const { ask } = usePresses();
  const timers = useTimers();
  const fields = useFields(press, on);
  const [typed, setTyped] = useState<Typed>({});
  const [outcome, setOutcome] = useState<Outcome>({ kind: "idle" });
  const receive = useContext(ReceivePress);
  const generation = useRef(0);
  const identity = receive === null ? null : JSON.stringify([on, press]);
  useLayoutEffect(() => {
    if (identity === null) return;
    setOutcome((now) => (now.kind === "idle" ? now : { kind: "idle" }));
    return () => {
      generation.current++;
    };
  }, [identity]);
  useEffect(() => {
    if (outcome.kind !== "ran") return;
    const timer = timers.setTimeout(() => setOutcome({ kind: "idle" }), RAN_MS);
    return () => timers.clearTimeout(timer);
  }, [outcome, timers]);
  const send = async () => {
    const sendable = sentOf(
      press,
      fields.kind === "read" ? fields.fields : { kind: "fields", fields: [] },
      typed,
    );
    if (sendable.kind === "unready")
      return setOutcome({ kind: "refused", words: sendable.words });
    setOutcome({ kind: "pressing" });
    const pending = generation.current;
    const show = receive?.();
    const result = await ask({
      kind: "pressBoard",
      on,
      press,
      input: sendable.input,
    });
    if (pending !== generation.current) return;
    if (result.kind === "refused" || result.kind === "waits")
      return setOutcome(result);
    if (press.open.length > 0) setTyped((now) => (now === typed ? {} : now));
    if (result.kind !== "ran" && show) {
      setOutcome({ kind: "idle" });
      show(result);
    } else setOutcome({ kind: "ran" });
  };
  return {
    press,
    on,
    glyph: press.glyph === null ? "send" : GLYPH[press.glyph],
    fields,
    typed,
    onType: (name, value) => setTyped({ ...typed, [name]: value }),
    outcome,
    send,
  };
};

function Ran({ outcome }: { readonly outcome: Outcome }) {
  const ran = outcome.kind === "ran";
  return (
    <span
      data-ran=""
      aria-live="polite"
      aria-hidden={!ran || undefined}
      className={cx(
        "inline-flex items-center gap-1 text-meta text-green",
        ran ? "" : "invisible",
      )}
    >
      <Icon name="check" size={14} />
      Ran
    </span>
  );
}

function useConfirmation(pressing: Pressing, asks: RowAsks | null) {
  const [asking, setAsking] = useState<string | null>(null);
  const { press, glyph, on, typed } = pressing;
  // A live list can replace the action without replacing its row.
  const proposal = () => JSON.stringify([on, press, typed, asks]);
  const changed = asking !== null && asking !== proposal();
  useLayoutEffect(() => {
    if (changed) setAsking(null);
  }, [changed]);
  const proceed = () =>
    asks === null ? void pressing.send() : setAsking(proposal());
  const confirm =
    asking !== null && !changed && asks !== null ? (
      <Confirm
        title={asks.question}
        verb={press.label}
        icon={glyph}
        press="danger"
        onCancel={() => setAsking(null)}
        onConfirm={() => {
          setAsking(null);
          void pressing.send();
        }}
      >
        <span className="whitespace-pre-wrap">{asks.says}</span>
      </Confirm>
    ) : null;
  return { proceed, confirm };
}

function PressButton({
  pressing,
  asks,
  kind,
}: {
  readonly pressing: Pressing;
  readonly asks: RowAsks | null;
  readonly kind: "labelled" | "quiet";
}) {
  const { press, outcome, fields, glyph } = pressing;
  const { proceed, confirm } = useConfirmation(pressing, asks);
  const same = useSamePress(JSON.stringify([press.tool, press.label]));
  const shape = usePressShape();
  const name = useContext(PressNames).get(press.at);
  return (
    <>
      <button
        type="button"
        aria-label={name}
        aria-busy={outcome.kind === "pressing" || undefined}
        disabled={outcome.kind === "pressing" || fields.kind === "reading"}
        className={kind === "labelled" ? LABELLED_PRESS : QUIET_PRESS}
        onClick={(event) => {
          if (same(event)) proceed();
        }}
      >
        {shape === "glyph" && press.glyph === null ? null : (
          <Icon name={glyph} size={14} />
        )}
        <bdi>{press.label}</bdi>
      </button>
      <Ran outcome={outcome} />
      {confirm}
    </>
  );
}

function PressSaid({
  pressing,
  runs,
}: {
  readonly pressing: Pressing;
  readonly runs: boolean;
}) {
  return (
    <>
      {runs ? <RunsOpen press={pressing.press} /> : null}
      <OpenInputs
        fields={pressing.fields}
        typed={pressing.typed}
        onType={pressing.onType}
      />
      <Result outcome={pressing.outcome} />
    </>
  );
}

function Result({ outcome }: { readonly outcome: Outcome }) {
  return (
    <>
      {outcome.kind === "waits" ? (
        <p
          data-press-waits=""
          className="m-0 text-meta text-amber"
        >{`It waits for ${outcome.waitsFor}, and has not run yet.`}</p>
      ) : null}
      {outcome.kind === "refused" ? (
        <p
          role="alert"
          data-press-refused=""
          className="m-0 text-meta text-red"
        >
          {outcome.words}
        </p>
      ) : null}
    </>
  );
}

export function FormPress({
  label,
  press,
  on,
  asks,
}: {
  readonly label: string;
  readonly press: PressShown;
  readonly on: PressedOn;
  readonly asks: RowAsks;
}) {
  const pressing = usePressing(press, on);
  const { fields, outcome, typed, onType } = pressing;
  const { proceed, confirm } = useConfirmation(pressing, asks);
  const one =
    fields.kind === "read" && fields.fields.kind === "fields"
      ? fields.fields.fields[0]
      : null;
  const field =
    one?.kind === "field" && one.field.takes.kind === "text" ? one.field : null;
  const disabled =
    one?.kind !== "field" ||
    outcome.kind === "pressing" ||
    (field?.required && !String(typed[field.name] ?? "").trim());
  return (
    <>
      <form
        data-press={press.at}
        className="flex min-w-0 flex-wrap items-center gap-2 [&>[data-ran][aria-hidden='true']]:sr-only"
        onSubmit={(event) => {
          event.preventDefault();
          if (!disabled) proceed();
        }}
      >
        {field === null ? (
          <OpenInputs fields={fields} typed={typed} onType={onType} />
        ) : (
          <input
            type="text"
            className={cx(FIELD, "h-8 flex-1 basis-44")}
            aria-label={label}
            placeholder={field.says ?? label}
            value={String(typed[field.name] ?? "")}
            onChange={(event) => onType(field.name, event.currentTarget.value)}
          />
        )}
        <button
          type="submit"
          className={labelledPress("primary")}
          disabled={disabled}
          aria-busy={outcome.kind === "pressing" || undefined}
        >
          <Icon name={pressing.glyph} size={14} />
          <bdi>{press.label}</bdi>
        </button>
        <Ran outcome={outcome} />
      </form>
      <Result outcome={outcome} />
      {confirm}
    </>
  );
}

export function PressCard({
  press,
  on,
}: {
  readonly press: PressShown;
  readonly on: PressedOn;
}) {
  const pressing = usePressing(press, on);
  return (
    <div
      data-press={press.at}
      className="flex min-w-0 max-w-full flex-col items-start gap-1 self-start rounded-card border border-line bg-surface p-2"
    >
      <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
        <PressButton pressing={pressing} asks={null} kind="labelled" />
      </div>
      <PressSaid pressing={pressing} runs />
    </div>
  );
}

export const ROW_END =
  "ml-auto inline-flex min-w-0 max-w-full flex-wrap items-center justify-end gap-x-3 gap-y-1";

export function AlsoPress({
  press,
  on,
}: {
  readonly press: PressShown;
  readonly on: PressedOn;
}) {
  const pressing = usePressing(press, on);
  return (
    <>
      <span data-press={press.at} className="inline-flex items-center gap-1">
        <PressButton pressing={pressing} asks={null} kind="quiet" />
      </span>
      <div className="flex basis-full flex-col items-start gap-1 empty:hidden">
        <PressSaid pressing={pressing} runs={false} />
      </div>
    </>
  );
}

export function RowPress({
  press,
  also,
  on,
  asks,
  before,
}: {
  readonly press: PressShown;
  readonly also: PressShown | null;
  readonly on: PressedOn;
  readonly asks: RowAsks | null;
  readonly before: ReactNode;
}) {
  const pressing = usePressing(press, on);
  return (
    <>
      <span className={ROW_END}>
        {before}
        <span className="inline-flex min-w-0 max-w-full flex-wrap items-center justify-end gap-2">
          <span
            data-press={press.at}
            className="inline-flex items-center gap-1"
          >
            <PressButton pressing={pressing} asks={asks} kind="quiet" />
          </span>
          {also === null ? null : <AlsoPress press={also} on={on} />}
        </span>
      </span>
      <div className="flex basis-full flex-col items-start gap-1 empty:hidden">
        <PressSaid pressing={pressing} runs={asks === null} />
      </div>
    </>
  );
}

function CardPress({
  press,
  on,
  asks,
  runs,
  kind,
}: {
  readonly press: PressShown;
  readonly on: PressedOn;
  readonly asks: RowAsks | null;
  readonly runs: boolean;
  readonly kind: "labelled" | "quiet";
}) {
  const pressing = usePressing(press, on);
  return (
    <div
      data-press={press.at}
      className="flex min-w-0 max-w-full flex-col items-start gap-1"
    >
      <div className="flex min-w-0 max-w-full flex-wrap items-center gap-1.5 [&>[data-ran][aria-hidden='true']]:sr-only">
        <PressButton pressing={pressing} asks={asks} kind={kind} />
      </div>
      <PressSaid pressing={pressing} runs={runs} />
    </div>
  );
}

/** A press that makes a new one of what it stands among. */
export function NewPress({
  press,
  on,
}: {
  readonly press: PressShown;
  readonly on: PressedOn;
}) {
  const pressing: Pressing = { ...usePressing(press, on), glyph: "plus" };
  return (
    <div
      data-press={press.at}
      className="flex min-w-0 max-w-full flex-col items-start gap-1"
    >
      <div className="flex min-w-0 max-w-full flex-wrap items-center gap-1.5 [&>[data-ran][aria-hidden='true']]:sr-only">
        <PressButton pressing={pressing} asks={null} kind="labelled" />
      </div>
      <PressSaid pressing={pressing} runs={false} />
    </div>
  );
}

const foldWords = (count: number, open: boolean): string =>
  `${open ? "Hide" : "Show"} what ${count === 1 ? "this runs" : "these run"}`;

export function PressRow({
  presses,
  on,
}: {
  readonly presses: readonly PressShown[];
  readonly on: PressedOn;
}) {
  const [open, setOpen] = useState(false);
  const compact = usePressShape() === "glyph";
  const toggle = () => setOpen(!open);
  const words = foldWords(presses.length, open);
  return (
    <div className="flex min-w-0 max-w-full flex-col items-start gap-1 self-stretch">
      <div
        data-press-row=""
        className="flex min-w-0 max-w-full flex-wrap items-start gap-x-2 gap-y-1.5"
      >
        {presses.map((press, at) => (
          <CardPress
            key={press.at}
            press={press}
            on={on}
            asks={null}
            runs={false}
            kind={at === 0 ? "labelled" : "quiet"}
          />
        ))}
        {compact ? (
          <GlyphPress
            glyph={open ? "chevron_u" : "dots"}
            words={words}
            keys={null}
            look="action"
            current={false}
            disabled={false}
            onPress={toggle}
          />
        ) : null}
      </div>
      {open
        ? presses.map((press) => (
            <div
              key={press.at}
              className="flex min-w-0 max-w-full flex-col items-start gap-0.5"
            >
              {presses.length === 1 ? null : (
                <span className="text-meta font-medium text-ink">
                  {press.label}
                </span>
              )}
              <RunsOpen press={press} />
            </div>
          ))
        : null}
      {compact ? null : (
        <Press kind="ghost" icon={open ? "up" : "down"} onClick={toggle}>
          {words}
        </Press>
      )}
    </div>
  );
}

export function CardPresses({
  press,
  also,
  on,
  asks,
}: {
  readonly press: PressShown | null;
  readonly also: PressShown | null;
  readonly on: PressedOn;
  readonly asks: RowAsks | null;
}) {
  if (press === null && also === null) return null;
  return (
    <div
      data-card-presses=""
      className="flex min-w-0 max-w-full flex-wrap items-start gap-x-2 gap-y-1.5 self-stretch"
    >
      {press === null ? null : (
        <CardPress
          press={press}
          on={on}
          asks={asks}
          runs={asks === null}
          kind="labelled"
        />
      )}
      {also === null ? null : (
        <CardPress
          press={also}
          on={on}
          asks={null}
          runs={false}
          kind="labelled"
        />
      )}
    </div>
  );
}
