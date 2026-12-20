import { useEffect, useRef, useState, type RefObject } from "react";

import type { Refused, Waits } from "../../../../packages/client/src/index";
import type {
  Json,
  RoleId,
  TendyId,
} from "../../../../packages/protocol/src/index";
import type { Choice } from "../../../../packages/view/src/index";
import type { Notice } from "../kit/refusal";
import { outcomeOf } from "../outcome";

export type GardenReading<A> =
  | { readonly kind: "reading" }
  | { readonly kind: "read"; readonly answer: A }
  | { readonly kind: "refused"; readonly why: string };

export type ReadGarden<A> = (garden: TendyId) => Promise<A | Refused | Waits>;

export const readingKey = (
  value: Json,
  roles: readonly Choice<RoleId>[],
): string => JSON.stringify([value, roles]);

export const useGardenReading = <A>(
  read: ReadGarden<A>,
  garden: TendyId,
  key: string,
): GardenReading<A> => {
  const [reading, setReading] = useState<GardenReading<A>>({ kind: "reading" });
  useEffect(() => {
    let live = true;
    void read(garden).then((answer) => {
      const outcome = outcomeOf(answer);
      if (live)
        setReading(
          outcome.kind === "answer"
            ? { kind: "read", answer: outcome.answer }
            : { kind: "refused", why: outcome.why },
        );
    });
    return () => {
      live = false;
    };
  }, [read, garden, key]);
  return reading;
};

type Pending<P> = { readonly value: P; readonly before: Notice | null };

export type PendingFocus<P> = {
  readonly box: RefObject<HTMLDivElement | null>;
  readonly mark: (pending: P) => void;
};

export const usePendingFocus = <P>(
  note: Notice | null,
  settled: (pending: P) => boolean,
  focusAfter: (box: HTMLElement, pending: P) => void,
): PendingFocus<P> => {
  const [pending, setPending] = useState<Pending<P> | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const failed =
    pending !== null && note !== pending.before && note?.tone === "error";
  const done = pending !== null && !failed && settled(pending.value);
  useEffect(() => {
    if (pending === null) return;
    if (failed) {
      setPending(null);
      return;
    }
    if (!done || box.current === null) return;
    focusAfter(box.current, pending.value);
    setPending(null);
  }, [pending, failed, done]);
  return { box, mark: (value) => setPending({ value, before: note }) };
};
