import { useId, useState, type ReactNode } from "react";

import type { Value } from "../../../../../packages/kit/src/index";
import type { Setting, Told } from "./drawing";
import { Sentence } from "../../kit/press-button";

export const useHeld = <V extends Value>(
  given: V,
): readonly [V, (next: V) => void] => {
  const [held, setHeld] = useState(given);
  const [was, setWas] = useState(given);
  const same = JSON.stringify(was) === JSON.stringify(given);
  if (!same) {
    setWas(given);
    setHeld(given);
  }
  return [same ? held : given, setHeld];
};

export const useSent = <V,>(
  from: number,
  given: V,
): readonly [V, (next: V) => void] => {
  const [sent, setSent] = useState<{
    readonly from: number;
    readonly value: V;
  } | null>(null);
  return [
    sent !== null && sent.from === from ? sent.value : given,
    (value) => setSent({ from, value }),
  ];
};

export const useField = <V extends Value>(
  told: Setting,
  given: V,
): { readonly held: V; readonly write: (next: V) => void } => {
  const [held, keep] = useSent(told.from, given);
  return {
    held,
    write: (next) => {
      keep(next);
      told.set(next);
    },
  };
};

export function FieldRow(
  given: ({ readonly name: string } | { readonly told: Told }) & {
    readonly children: ReactNode;
  },
) {
  const label = useId();
  const controls = (described: string | undefined) => (
    <div
      role="group"
      aria-labelledby={label}
      aria-describedby={described}
      className="flex min-w-0 max-w-full flex-wrap items-center gap-2"
    >
      {given.children}
    </div>
  );
  return (
    <div
      data-field=""
      className="@container/field min-w-0 border-b border-line py-2.5 last:border-b-0 row-inset"
    >
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-5 gap-y-1.5">
        <span
          id={label}
          className="min-w-0 max-w-full break-words text-balance text-ui font-semibold text-ink"
        >
          {"told" in given ? given.told.word : given.name}
        </span>
        {"told" in given ? (
          <Sentence told={given.told}>{controls}</Sentence>
        ) : (
          controls(undefined)
        )}
      </div>
    </div>
  );
}
