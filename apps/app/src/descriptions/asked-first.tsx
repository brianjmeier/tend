import { useEffect, useRef, useState, type ReactNode } from "react";

import { Press } from "../kit/primitives";
import type { AskedChange, AsksFirst } from "../settings/readers";
import { ConfirmCover } from "./parts/confirm/confirm";
import { Hides } from "./parts/overlay/covering";

export type CriticalPresses = "asks first" | "writes at once";

type Pending = {
  readonly change: AskedChange;
  readonly why: string;
  readonly settle: (go: boolean) => void;
};

const OWN_HIDING = { hidden: false, hide: () => {} };

const sentence = (why: string): string =>
  `${why.charAt(0).toUpperCase()}${why.slice(1)}.`;

const sentences = (why: string): string =>
  why.split("\n").map(sentence).join("\n");

function Asking({
  change,
  why,
  onAnswer,
}: {
  readonly change: AskedChange;
  readonly why: string;
  readonly onAnswer: (go: boolean) => void;
}) {
  return (
    <Hides.Provider value={OWN_HIDING}>
      <ConfirmCover
        title={change.title}
        says={sentences(why)}
        onClose={() => onAnswer(false)}
      >
        {() => (
          <>
            <Press kind="quiet" icon="x" onClick={() => onAnswer(false)}>
              Cancel
            </Press>
            <Press kind="primary" icon="check" onClick={() => onAnswer(true)}>
              Change
            </Press>
          </>
        )}
      </ConfirmCover>
    </Hides.Provider>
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
    const made: AsksFirst = async (changeOf) => {
      if (rule.current === "writes at once") return true;
      const change = await changeOf();
      const why = change.why;
      if (why === null) return true;
      return new Promise<boolean>((settle) => {
        held.current?.settle(false);
        const next = { change, why, settle };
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
      pending === null ? null : (
        <Asking change={pending.change} why={pending.why} onAnswer={answered} />
      ),
  };
};
