import type { ReactNode, Ref } from "react";

import { DELETE_ANSWER } from "../../../../packages/protocol/src/index";
import { isLook } from "../../../../packages/view/src/asks";
import type {
  Acts,
  AskView,
  ShownPage,
} from "../../../../packages/view/src/index";
import { waitsWords } from "../../../../packages/view/src/waiting";
import { forAllKey, type Answering } from "./answering";
import { SENDS } from "./keys";
import { useShowWords } from "./shown-page";
import { cx, Icon } from "../kit/icons";
import { PressButton } from "../kit/press-button";
import { KeyHint } from "../shell/key-hint";
import {
  COMMIT_SHORTCUTS,
  DELETE_ALL_KEY,
  DELETE_ALL_SHORTCUT,
} from "../shell/keys";

export function WaitsForLink({ view }: { readonly view: AskView }) {
  const what = isLook(view) ? "Seen" : "Your answer";
  if (view.waitsFor === null) return null;
  return (
    <p
      role="status"
      className="m-0 flex items-center gap-[6px] text-meta text-muted"
    >
      <span className="text-faint">
        <Icon name="clock" size={14} />
      </span>
      {`${waitsWords(what, view.waitsFor)}.`}
    </p>
  );
}

export const callMarks = (view: AskView) => ({
  "data-call": view.key,
  "data-ask": isLook(view) ? undefined : view.key,
});

export function OpenPress({
  view,
  onAct,
}: {
  readonly view: AskView;
  readonly onAct: Acts;
}) {
  return (
    <span className="ml-auto">
      <PressButton
        look="ghost"
        glyph="external"
        word="Open"
        aria-label={`Open ${view.who.name}`}
        onPress={() => void onAct(view.open)}
      />
    </span>
  );
}

export function AnswerPress({
  word,
  ready,
  going,
  disabled,
  onPress,
}: {
  readonly word: string;
  readonly ready: boolean;
  readonly going: boolean;
  readonly disabled: boolean;
  readonly onPress: () => void;
}) {
  return (
    <PressButton
      look="primary"
      glyph={going ? "busy" : "send"}
      word={word}
      {...{ [SENDS]: "" }}
      aria-keyshortcuts={`Enter ${COMMIT_SHORTCUTS}`}
      aria-busy={going || undefined}
      disabled={!ready || disabled}
      onPress={onPress}
    >
      {ready ? <KeyHint keys="↵" /> : null}
    </PressButton>
  );
}

export function ForAllPresses({
  view,
  keyed,
  answering: { pressed, held, pickForAll },
}: {
  readonly view: AskView;
  readonly keyed: boolean;
  readonly answering: Pick<Answering, "pressed" | "held" | "pickForAll">;
}) {
  return view.forAll.map(({ label, word, says }) => {
    const going = pressed === forAllKey(label) && !held;
    const deletes = keyed && label === DELETE_ANSWER;
    return (
      <PressButton
        key={label}
        look="plain"
        glyph={going ? "busy" : "check"}
        word={word}
        title={says}
        aria-keyshortcuts={deletes ? DELETE_ALL_SHORTCUT : undefined}
        aria-busy={going || undefined}
        disabled={held || pressed !== null}
        onPress={() => pickForAll(label)}
      >
        {deletes ? <KeyHint keys={DELETE_ALL_KEY} /> : null}
      </PressButton>
    );
  });
}

export function CallFoot({
  ref,
  lined,
  children,
}: {
  readonly ref: Ref<HTMLDivElement> | null;
  readonly lined: boolean;
  readonly children: ReactNode;
}) {
  return (
    <div
      ref={ref}
      className={cx(
        "flex flex-wrap items-center gap-1.5",
        lined && "border-t border-line pt-2.5",
      )}
    >
      {children}
    </div>
  );
}

export function ShowPress({
  shown,
  asker,
  hint,
  onAct,
}: {
  readonly shown: ShownPage;
  readonly asker: string;
  readonly hint: string | null;
  readonly onAct: Acts;
}) {
  const words = useShowWords(shown, asker);
  return (
    <PressButton
      look="plain"
      glyph="file"
      tells={{ ...words, act: () => void onAct(shown.show) }}
    >
      {hint === null ? null : <KeyHint keys={hint} />}
    </PressButton>
  );
}
