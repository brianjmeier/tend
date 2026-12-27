import { createContext, useContext, type ReactNode } from "react";

import type {
  LineWordShown,
  PhoneWords,
} from "../../../../packages/view/src/phone-line";
import { useWindowPorts } from "../descriptions/window";
import { cx } from "../kit/icons";
import { Loader } from "../kit/loader";
import { FOCUS_RING } from "../kit/primitives";
import { instantWords } from "../transcript/turn-time";
import { BottomSheet, SheetPresses } from "./native";

export type LineHeld = {
  readonly shown: LineWordShown;
  readonly since: number | null;
  readonly now: number;
  readonly asOf: PhoneWords["asOf"];
  readonly open: () => void;
};

const LineWordContext = createContext<LineHeld | null>(null);

export const ShownAsOf = createContext<number | null>(null);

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

export function LineWord() {
  const held = useContext(LineWordContext);
  return held === null ? null : <LineWordPress held={held} />;
}

function LineWordPress({ held }: { readonly held: LineHeld }) {
  const { viewer } = useWindowPorts();
  const kept = useContext(ShownAsOf);
  const { shown, now, asOf, open } = held;
  const since = kept ?? held.since;
  const when =
    shown.kind !== "reconnecting" && since !== null
      ? asOf(instantWords(since, now, viewer))
      : null;
  return (
    <button
      type="button"
      data-line-word={shown.kind}
      aria-haspopup="dialog"
      aria-label={when === null ? shown.word : `${shown.word} ${when}`}
      className={cx(
        "inline-flex min-w-0 flex-none cursor-pointer items-center gap-1.5 rounded-press border-0 bg-transparent px-2 text-meta text-muted hover:bg-hover touch:min-h-11",
        FOCUS_RING,
      )}
      onClick={open}
    >
      {shown.kind === "reconnecting" ? <Loader /> : null}
      <span className="font-medium text-ink">{shown.word}</span>
      {when === null ? null : <span className="tabular-nums">{when}</span>}
    </button>
  );
}

export function LineSheet({
  shown,
  waits,
  onTry,
  onClose,
}: {
  readonly shown: LineWordShown;
  readonly waits: string;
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
  if (shown.kind === "behind")
    return (
      <BottomSheet title={shown.title} onDismiss={onClose}>
        <p className="m-0 text-ui wrap-anywhere">{shown.words}</p>
        <SheetPresses presses={[close]} />
      </BottomSheet>
    );
  return (
    <BottomSheet title={shown.title} onDismiss={onClose}>
      <p className="m-0 text-ui wrap-anywhere">{shown.words}</p>
      <p className="m-0 text-ui text-muted wrap-anywhere">{waits}</p>
      <SheetPresses
        presses={[
          {
            key: "try",
            label: "Try now",
            icon: "retry",
            kind: "primary",
            onPress: onTry,
          },
          close,
        ]}
      />
    </BottomSheet>
  );
}
