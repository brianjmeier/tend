import { useRef, useState, type ReactNode } from "react";

import type { Json } from "../../../../packages/protocol/src/index";
import type { Notice } from "../kit/refusal";

export function HeldNumber({
  value,
  pending,
  onChoose,
  onPutBack,
  children,
}: {
  readonly value: Json;
  readonly pending: boolean;
  readonly onChoose: (value: Json) => Promise<Notice | null>;
  readonly onPutBack: () => void;
  readonly children: (value: Json, choose: (value: Json) => void) => ReactNode;
}) {
  const [refused, setRefused] = useState<Json | null>(null);
  const last = useRef(0);
  const before = useRef(0);
  const choose = async (next: Json): Promise<void> => {
    const mine = (last.current += 1);
    const told = await onChoose(next);
    if (mine === last.current) setRefused(told?.tone === "error" ? next : null);
  };
  return (
    <span
      className="contents"
      onKeyDownCapture={() => (before.current = last.current)}
      onKeyDown={(event) => {
        if (refused === null) return;
        if (event.key === "Enter" && before.current === last.current)
          void choose(refused);
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          last.current += 1;
          setRefused(null);
          onPutBack();
        }
      }}
    >
      {children(
        pending ? value : (refused ?? value),
        (next) => void choose(next),
      )}
    </span>
  );
}
