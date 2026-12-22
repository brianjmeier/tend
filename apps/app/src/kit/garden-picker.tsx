import { useEffect, useId, useState, type KeyboardEvent } from "react";

import { ModalLayer } from "./modal-layer";
import type { TendyId } from "../../../../packages/protocol/src/index";
import type { GardenChoice } from "../../../../packages/view/src/index";
import {
  labelParts,
  searchScorer,
} from "../../../../packages/view/src/search-match";
import { LabelText, Palette } from "./palette";
import { Kbd } from "./primitives";

const FIND = "Find a garden";

const GARDENS = "Gardens";

const firstAfter = (
  choices: readonly GardenChoice[],
  current: TendyId,
): TendyId | null => {
  const at = choices.findIndex((choice) => choice.value === current);
  return (
    [...choices.slice(at + 1), ...choices.slice(0, at)].find(
      (choice) => choice.value !== current,
    )?.value ?? null
  );
};

export function GardenPicker({
  title,
  choices,
  current,
  onPick,
  onCancel,
}: {
  readonly title: string;
  readonly choices: readonly GardenChoice[];
  readonly current: TendyId;
  readonly onPick: (choice: GardenChoice) => void;
  readonly onCancel: () => void;
}) {
  const ids = useId();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState<TendyId | null>(() =>
    firstAfter(choices, current),
  );
  const score = searchScorer(query);
  const shown = choices.flatMap((choice) => {
    const match = score(choice.label, "", []);
    return match === null
      ? []
      : [{ choice, parts: labelParts(choice.label, match.ranges) }];
  });
  const open = shown
    .map(({ choice }) => choice)
    .filter((choice) => choice.value !== current);
  const lit = open.find((choice) => choice.value === active) ?? open[0] ?? null;
  const idOf = (value: TendyId): string => `${ids}-${value}`;
  useEffect(() => {
    if (lit !== null)
      document
        .getElementById(idOf(lit.value))
        ?.scrollIntoView?.({ block: "nearest" });
  }, [lit?.value]);
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onCancel();
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (open.length === 0) return;
      const at = lit === null ? -1 : open.indexOf(lit);
      setActive(
        open[
          (at + (event.key === "ArrowDown" ? 1 : -1) + open.length) %
            open.length
        ]!.value,
      );
      return;
    }
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
    event.preventDefault();
    if (lit !== null) onPick(lit);
  };
  const rows = shown.map(({ choice, parts }) => {
    const here = choice.value === current;
    return {
      id: idOf(choice.value),
      icon: here ? "check" : choice.depth === 0 ? "home" : "leaf",
      label: <LabelText parts={parts} />,
      sub: "",
      keys: null,
      depth: choice.depth,
      disabled: here,
      selected: choice.value === lit?.value,
      onSelect: () => onPick(choice),
      onHover: () => setActive(choice.value),
    } as const;
  });
  return (
    <ModalLayer
      over="window"
      dismiss={onCancel}
      className="fixed inset-0 z-[var(--z-dialog)] dims-in bg-scrim"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onCancel();
      }}
    >
      <div className="absolute left-1/2 top-[120px] -translate-x-1/2 touch:contents">
        <Palette
          title={title}
          placeholder={FIND}
          query={query}
          onQuery={setQuery}
          onKeyDown={onKeyDown}
          onClose={onCancel}
          sections={[{ label: GARDENS, rows }]}
          returnsFocus={() => true}
          foot={
            <>
              <span className="inline-flex items-center gap-1">
                <Kbd>↑↓</Kbd> move
              </span>
              <span className="inline-flex items-center gap-1">
                <Kbd>↵</Kbd> choose
              </span>
              <span className="inline-flex items-center gap-1">
                <Kbd>Esc</Kbd> cancel
              </span>
            </>
          }
        />
      </div>
    </ModalLayer>
  );
}
