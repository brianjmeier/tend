import { useEffect, useRef, useState, type ReactNode } from "react";

import type {
  Act,
  Acts,
  ClearAll,
  ClearOne,
} from "../../../../packages/view/src/index";
import { useCanvasSeat } from "../descriptions/selection";
import { Icon, type IconName } from "../kit/icons";
import { PressButton } from "../kit/press-button";
import { Press, labelledPress } from "../kit/primitives";
import {
  RETURNS_WHEN_LOST,
  focusKept,
  useOpener,
  useReturnsFocus,
} from "../kit/use-overlay-focus";

function ClearAsked({
  title,
  body,
  verb,
  icon,
  onSure,
  onCancel,
}: {
  readonly title: string;
  readonly body: string;
  readonly verb: string;
  readonly icon: IconName;
  readonly onSure: () => void;
  readonly onCancel: () => void;
}) {
  const asked = useRef<HTMLDivElement>(null);
  const seat = useCanvasSeat();
  useReturnsFocus(useOpener(), RETURNS_WHEN_LOST);
  useEffect(() => {
    if (asked.current === null) return;
    focusKept(asked.current.querySelector("button"));
    seat?.bring(asked.current);
  }, []);
  return (
    <div
      ref={asked}
      role="group"
      aria-label={title}
      data-clear-asked=""
      className="flex w-full min-w-0 basis-full flex-col gap-2 rounded-press bg-paper p-2.5"
      onKeyDown={(event) => {
        if (event.key === "Tab") return;
        event.stopPropagation();
        if (event.key !== "Escape") return;
        event.preventDefault();
        onCancel();
      }}
    >
      <p className="m-0 text-ui [overflow-wrap:anywhere]">
        <span className="font-semibold text-ink">{title}</span>{" "}
        <span className="text-muted">{body}</span>
      </p>
      <div className="flex flex-wrap justify-end gap-2">
        <Press kind="ghost" icon="x" onClick={onCancel}>
          Cancel
        </Press>
        <button
          type="button"
          className={labelledPress("primary")}
          onClick={onSure}
        >
          <Icon name={icon} size={14} />
          {verb}
        </button>
      </div>
    </div>
  );
}

export const clearTogether = (acts: readonly Act[], onAct: Acts) =>
  Promise.allSettled(acts.map((act) => Promise.resolve(onAct(act))));

export type ClearSaid = "press" | "named";

export type ClearingAll = {
  readonly ask: () => void;
  readonly confirm: ReactNode;
};

export const useClearAll = (
  all: ClearAll | null,
  said: ClearSaid,
  onAct: (act: Act) => Promise<void> | void,
): ClearingAll => {
  const [asking, setAsking] = useState(false);
  const clear = (sure: ClearAll) => {
    setAsking(false);
    void clearTogether(sure.acts, onAct);
  };
  const confirm =
    all === null || !asking ? null : (
      <ClearAsked
        title={all.title}
        body={all.body}
        verb={all[said]}
        icon="close_all"
        onSure={() => clear(all)}
        onCancel={() => setAsking(false)}
      />
    );
  return { ask: () => setAsking(true), confirm };
};

export type ClearingOne = {
  readonly press: () => void;
  readonly confirm: ReactNode;
};

export const useClearOne = (clear: ClearOne, run: () => void): ClearingOne => {
  const [asking, setAsking] = useState(false);
  const asks = clear.asks;
  const sure = () => {
    setAsking(false);
    run();
  };
  const confirm =
    asks === null || !asking ? null : (
      <ClearAsked
        title={asks.title}
        body={asks.body}
        verb="Clear"
        icon="x"
        onSure={sure}
        onCancel={() => setAsking(false)}
      />
    );
  return { press: () => (asks === null ? run() : setAsking(true)), confirm };
};

export const CLEAR_GLYPH: { readonly [W in ClearOne["word"]]: IconName } = {
  Clear: "x",
  Seen: "check",
};

export function ClearPress({
  clear,
  run,
  disabled,
}: {
  readonly clear: ClearOne;
  readonly run: () => void;
  readonly disabled: boolean;
}) {
  const clearing = useClearOne(clear, run);
  return (
    <>
      <PressButton
        look="ghost"
        glyph={CLEAR_GLYPH[clear.word]}
        word={clear.word}
        title={clear.says}
        aria-label={clear.says}
        disabled={disabled}
        onPress={clearing.press}
      />
      {clearing.confirm}
    </>
  );
}

function ClearTogetherPress({
  all,
  said,
  onAct,
}: {
  readonly all: ClearAll;
  readonly said: ClearSaid;
  readonly onAct: (act: Act) => Promise<void> | void;
}) {
  const clearing = useClearAll(all, said, onAct);
  return (
    <>
      <Press kind="ghost" icon="close_all" onClick={clearing.ask}>
        {all[said]}
      </Press>
      {clearing.confirm}
    </>
  );
}

export function ClearTogether({
  alls,
  said,
  onAct,
}: {
  readonly alls: readonly ClearAll[];
  readonly said: ClearSaid;
  readonly onAct: (act: Act) => Promise<void> | void;
}) {
  if (alls.length === 0) return null;
  return (
    <div data-clear-together="" className="flex flex-wrap justify-end gap-1.5">
      {alls.map((all) => (
        <ClearTogetherPress
          key={all.named}
          all={all}
          said={said}
          onAct={onAct}
        />
      ))}
    </div>
  );
}
