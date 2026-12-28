import { createContext, useContext, type ReactNode } from "react";

import {
  asOf,
  cameBy,
  type LineWordShown,
} from "../../../../packages/view/src/phone-line";
import { useLive } from "../descriptions/live";
import { useWindowPorts } from "../descriptions/window";
import { cx, Icon } from "../kit/icons";
import { Loader } from "../kit/loader";
import { FOCUS_RING } from "../kit/primitives";
import { Tip } from "../kit/tip";
import { instantWords } from "../transcript/turn-time";
import { ShownAsOf } from "../use-daemon";
import { BottomSheet, SheetPresses } from "./native";

export type LineHeld = {
  readonly shown: LineWordShown;
  readonly open: (time: string | null) => void;
};

type LineSaid = LineHeld & {
  readonly time: string | null;
  readonly label: string;
};

const LineWordContext = createContext<LineHeld | null>(null);

export function LineWordGiven({
  held,
  children,
}: {
  readonly held: LineHeld | null;
  readonly children: ReactNode;
}) {
  return (
    <LineWordContext.Provider value={held}>{children}</LineWordContext.Provider>
  );
}

const useLineSaid = (): LineSaid | null => {
  const held = useContext(LineWordContext);
  const since = useContext(ShownAsOf);
  const { now } = useLive();
  const { viewer } = useWindowPorts();
  if (held === null) return null;
  const { word, kind } = held.shown;
  const time =
    kind !== "reconnecting" && since !== null
      ? instantWords(since, now, viewer)
      : null;
  return {
    ...held,
    time,
    label: time === null ? word : `${word} ${asOf(time)}`,
  };
};

const MARKS = { waiting: "retry", behind: "clock" } as const;

function LineMark({ kind }: { readonly kind: LineWordShown["kind"] }) {
  return kind === "reconnecting" ? (
    <Loader />
  ) : (
    <span className="flex flex-none text-muted [&_[data-glyph]]:size-3.5!">
      <Icon name={MARKS[kind]} size={14} />
    </span>
  );
}

function LinePress({
  said,
  marked,
  className,
}: {
  readonly said: LineSaid;
  readonly marked: boolean;
  readonly className: string;
}) {
  return (
    <Tip text={said.label} detail={null} keys={null}>
      <button
        type="button"
        data-line-word={said.shown.kind}
        aria-haspopup="dialog"
        aria-label={said.label}
        className={cx(
          "min-w-0 cursor-pointer items-center border-0 bg-transparent text-meta text-muted",
          FOCUS_RING,
          className,
        )}
        onClick={() => said.open(said.time)}
      >
        <span className="flex h-[1lh] min-w-0 flex-wrap gap-x-1 overflow-hidden">
          <span className="flex min-w-0 items-center gap-1.5">
            {marked ? <LineMark kind={said.shown.kind} /> : null}
            <span className="min-w-0 truncate font-medium text-ink">
              {said.shown.word}
            </span>
          </span>
          {said.time === null ? null : (
            <span data-line-time="" className="flex-none tabular-nums">
              {asOf(said.time)}
            </span>
          )}
        </span>
      </button>
    </Tip>
  );
}

export function LineWord() {
  const said = useLineSaid();
  return said === null ? null : (
    <LinePress
      said={said}
      marked
      className="inline-flex rounded-press px-2 *:justify-end hover:bg-hover touch:min-h-11"
    />
  );
}

export function LineOnFace() {
  const said = useLineSaid();
  return said === null ? null : (
    <span
      aria-hidden="true"
      data-line-mark={said.shown.kind}
      className="absolute right-0 -bottom-1 flex size-5 items-center justify-center rounded-full bg-chrome"
    >
      <LineMark kind={said.shown.kind} />
    </span>
  );
}

export function LineInPlaceOf({ word }: { readonly word: string }) {
  const said = useLineSaid();
  return said === null ? (
    <span
      data-preview=""
      className="truncate text-meta leading-tight text-muted"
    >
      {word}
    </span>
  ) : (
    <LinePress
      said={said}
      marked={false}
      className="relative flex rounded-press p-0 text-left leading-tight after:absolute after:-inset-x-1 after:-inset-y-3.5 after:content-['']"
    />
  );
}

export function LineSheet({
  shown,
  time,
  onTry,
  onClose,
}: {
  readonly shown: LineWordShown;
  readonly time: string | null;
  readonly onTry: () => void;
  readonly onClose: () => void;
}) {
  const close = {
    key: "close",
    label: "Close",
    icon: "x",
    kind: "quiet",
    onPress: onClose,
  } as const;
  return (
    <BottomSheet title={shown.title} onDismiss={onClose}>
      <p className="m-0 text-ui wrap-anywhere">{shown.words}</p>
      {time === null ? null : (
        <p className="m-0 text-meta text-muted tabular-nums">{cameBy(time)}</p>
      )}
      {shown.doing === null ? null : (
        <p role="status" className="m-0 text-meta text-muted">
          {shown.doing}
        </p>
      )}
      {shown.waits === null ? null : (
        <p className="m-0 text-ui text-muted wrap-anywhere">{shown.waits}</p>
      )}
      <SheetPresses
        presses={
          shown.press === "try"
            ? [
                {
                  key: "try",
                  label: "Try now",
                  icon: "retry",
                  kind: "primary",
                  onPress: onTry,
                },
                close,
              ]
            : [close]
        }
      />
    </BottomSheet>
  );
}
