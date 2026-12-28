import { createContext, useContext, type ReactNode } from "react";

import {
  asOf,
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
  readonly open: () => void;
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

function LineSaying({ said }: { readonly said: LineSaid }) {
  const { kind, word } = said.shown;
  return (
    <>
      {kind === "reconnecting" ? (
        <Loader />
      ) : (
        <span className="flex flex-none text-muted [&_[data-glyph]]:size-3.5!">
          <Icon name={MARKS[kind]} size={14} />
        </span>
      )}
      <span className="flex-none font-medium text-ink">{word}</span>
      {said.time === null ? null : (
        <span className="truncate tabular-nums">· {said.time}</span>
      )}
    </>
  );
}

function LinePress({
  said,
  className,
}: {
  readonly said: LineSaid;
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
        onClick={said.open}
      >
        <LineSaying said={said} />
      </button>
    </Tip>
  );
}

export function LineWord() {
  const said = useLineSaid();
  return said === null ? null : (
    <LinePress
      said={said}
      className="inline-flex gap-1.5 rounded-press px-2 hover:bg-hover touch:min-h-11"
    />
  );
}

export function LineInPlaceOf({ word }: { readonly word: string }) {
  const said = useLineSaid();
  return said === null ? (
    <span className="text-meta leading-tight text-muted">{word}</span>
  ) : (
    <LinePress
      said={said}
      className="relative flex gap-1 rounded-press p-0 text-left leading-tight after:absolute after:-inset-x-1 after:-inset-y-3.5 after:content-['']"
    />
  );
}

export function LineSheet({
  shown,
  onTry,
  onClose,
}: {
  readonly shown: LineWordShown;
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
