import { useEffect, useRef, useState, type ReactNode } from "react";

import { typesGateWords } from "../../../../packages/protocol/src/index";
import { FIELD } from "../kit/field";
import { cx, Icon } from "../kit/icons";
import { labelledPress, Press, TYPED } from "../kit/primitives";
import { isSure, type AsksFirst } from "../settings/asked-change";
import { ConfirmCover, DIALOG } from "./parts/confirm/confirm";
import { Hides } from "./parts/overlay/covering";
import { IN_THE_WINDOW, OverlaysIn, usePlaceHere } from "./place";

export type CriticalPresses = "asks first" | "writes at once";

type Pending = {
  readonly title: string;
  readonly why: string;
  readonly types: string | null;
  readonly settle: (go: boolean) => void;
};

const OWN_HIDING = { hidden: false, hide: () => {} };

const sentence = (why: string): string =>
  `${why.charAt(0).toUpperCase()}${why.slice(1)}.`;

const sentences = (why: string): string =>
  why.split("\n").map(sentence).join("\n");

function TypedWords({
  types,
  typed,
  onType,
}: {
  readonly types: string;
  readonly typed: string;
  readonly onType: (typed: string) => void;
}) {
  return (
    <label className="flex w-full flex-col gap-1.5 text-ui text-muted">
      <span>
        Type <span className="font-medium text-ink">{types}</span> to go on
      </span>
      <input
        {...TYPED}
        value={typed}
        className={cx(FIELD, "w-full")}
        onChange={(event) => onType(event.target.value)}
      />
    </label>
  );
}

function Asking({
  asked,
  onAnswer,
}: {
  readonly asked: Pending;
  readonly onAnswer: (go: boolean) => void;
}) {
  const [typed, setTyped] = useState("");
  // An ask also stands outside any description, on a phone's answer sheet or over other windows, and its cover is then the window's.
  const place = usePlaceHere() ?? IN_THE_WINDOW;
  const ready = asked.types === null || typesGateWords(typed);
  return (
    <OverlaysIn place={place}>
      <Hides.Provider value={OWN_HIDING}>
        <ConfirmCover
          title={asked.title}
          says={sentences(asked.why)}
          into={asked.types === null ? DIALOG : "input"}
          onClose={() => onAnswer(false)}
        >
          {() => (
            <form
              className="contents"
              onSubmit={(event) => {
                event.preventDefault();
                if (ready) onAnswer(true);
              }}
            >
              {asked.types === null ? null : (
                <TypedWords
                  types={asked.types}
                  typed={typed}
                  onType={setTyped}
                />
              )}
              <Press kind="quiet" icon="x" onClick={() => onAnswer(false)}>
                Cancel
              </Press>
              <button
                type="submit"
                disabled={!ready}
                className={labelledPress("primary")}
              >
                <Icon name="check" size={14} />
                Change
              </button>
            </form>
          )}
        </ConfirmCover>
      </Hides.Provider>
    </OverlaysIn>
  );
}

export const useAskedFirst = (
  critical: CriticalPresses,
): { readonly asks: AsksFirst; readonly asking: ReactNode } => {
  const rule = useRef(critical);
  rule.current = critical;
  const held = useRef<Pending | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const answered = (go: boolean): void => {
    const was = held.current;
    held.current = null;
    setPending(null);
    was?.settle(go);
  };
  const [asks] = useState(() => {
    const made: AsksFirst = async (asked) => {
      if (typeof asked === "function" && rule.current === "writes at once")
        return true;
      const change = typeof asked === "function" ? await asked() : asked;
      const { title, why } = change;
      if (why === null) return true;
      const types = isSure(change) ? change.types : null;
      return new Promise<boolean>((settle) => {
        held.current?.settle(false);
        const next = { title, why, types, settle };
        held.current = next;
        setPending(next);
      });
    };
    return made;
  });
  useEffect(() => () => held.current?.settle(false), []);
  return {
    asks,
    asking:
      pending === null ? null : <Asking asked={pending} onAnswer={answered} />,
  };
};
