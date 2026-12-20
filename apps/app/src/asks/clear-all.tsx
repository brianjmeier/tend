import { useState, type ReactNode } from "react";

import type {
  Act,
  ClearAll,
  ClearOne,
} from "../../../../packages/view/src/index";
import { Confirm } from "../kit/confirm";
import { Icon, type IconName } from "../kit/icons";
import { Press, pressClass } from "../kit/primitives";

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
    void Promise.allSettled(
      sure.acts.map((act) => Promise.resolve(onAct(act))),
    );
  };
  const confirm =
    all === null || !asking ? null : (
      <Confirm
        title={all.title}
        verb={all[said]}
        icon="close_all"
        press="primary"
        onConfirm={() => clear(all)}
        onCancel={() => setAsking(false)}
      >
        {all.body}
      </Confirm>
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
      <Confirm
        title={asks.title}
        verb="Clear"
        icon="x"
        press="primary"
        onConfirm={sure}
        onCancel={() => setAsking(false)}
      >
        {asks.body}
      </Confirm>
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
      <button
        type="button"
        title={clear.says}
        aria-label={clear.says}
        disabled={disabled}
        className={pressClass("ghost")}
        onClick={clearing.press}
      >
        <Icon name={CLEAR_GLYPH[clear.word]} size={14} />
        {clear.word}
      </button>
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
