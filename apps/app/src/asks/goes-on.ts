import { useLayoutEffect, useRef, type FocusEvent } from "react";

import { RETURNS_WHEN_LOST } from "../kit/use-overlay-focus";

const CALL = "[data-call]";

const keyOf = (call: HTMLElement): string => call.dataset.call ?? "";

const callFocused = (target: Element): string | null => {
  const call =
    target.closest<HTMLElement>(CALL) ??
    [
      ...(target
        .closest("[data-card], [data-shared-look-link]")
        ?.querySelectorAll<HTMLElement>(CALL) ?? []),
    ].at(-1);
  return call === undefined ? null : keyOf(call);
};

export const useGoesOn = () => {
  const ref = useRef<HTMLElement>(null);
  const at = useRef<string | null>(null);
  const order = useRef<readonly string[]>([]);
  useLayoutEffect(() => {
    const drawn = [...(ref.current?.querySelectorAll<HTMLElement>(CALL) ?? [])];
    const was = order.current;
    order.current = drawn.map(keyOf);
    const left = at.current;
    if (left === null || !RETURNS_WHEN_LOST()) return;
    const before = was
      .slice(0, was.indexOf(left))
      .filter((key) => order.current.includes(key))
      .at(-1);
    const after = before === undefined ? 0 : order.current.indexOf(before) + 1;
    const next =
      drawn.find((call) => keyOf(call) === left) ??
      drawn[after] ??
      drawn.at(-1);
    at.current = null;
    next?.focus();
  });
  return {
    ref,
    onFocus: ({ target }: FocusEvent<HTMLElement>) => {
      at.current = callFocused(target);
    },
    onBlur: () => {
      at.current = null;
    },
  };
};
