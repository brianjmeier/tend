import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

import type { TendyId } from "../../../../packages/protocol/src/index";
import { cx } from "../kit/icons";
import { useScroll } from "../transcript/scroll";
import { useSwipe } from "./swipe";

const besideOf = (
  faces: readonly TendyId[],
  here: TendyId,
  to: -1 | 1,
): TendyId | null => faces[faces.indexOf(here) + to] ?? null;

/** The pages side by side, in the order of their faces. Only the one in view is drawn, and the one it is turned to or from while it turns. */
export function Pages({
  faces,
  here,
  page,
  onTurn,
}: {
  readonly faces: readonly TendyId[];
  readonly here: TendyId;
  readonly page: (tendy: TendyId) => ReactNode;
  readonly onTurn: (tendy: TendyId) => void;
}) {
  const scroll = useScroll();
  const track = useRef<HTMLDivElement | null>(null);
  const [from, setFrom] = useState(here);
  const [leaving, setLeaving] = useState<TendyId | null>(null);
  const { turning, handlers } = useSwipe({
    width: () =>
      track.current === null ? 0 : scroll.size(track.current).width,
    can: (to) => besideOf(faces, here, to) !== null,
    onTurn: (to) => {
      const next = besideOf(faces, here, to);
      if (next !== null) onTurn(next);
    },
  });
  useLayoutEffect(() => {
    if (from === here) return;
    const element = track.current;
    setLeaving(from);
    element?.getBoundingClientRect();
    setFrom(here);
  }, [here, from]);
  useLayoutEffect(() => {
    if (leaving === null || from !== here) return;
    let current = true;
    const moving =
      track.current
        ?.getAnimations?.({ subtree: true })
        .filter(
          (one) =>
            one.effect instanceof KeyframeEffect &&
            one.effect.target?.parentElement === track.current,
        ) ?? [];
    const settled = (): void => {
      if (current) setLeaving(null);
    };
    if (moving.length === 0) settled();
    else
      void Promise.allSettled(moving.map((one) => one.finished)).then(settled);
    return () => {
      current = false;
    };
  }, [leaving, from, here]);
  const beside = turning === null ? null : besideOf(faces, here, turning.to);
  const drawn = [...new Set([...faces, here])].filter((one) =>
    [here, from, leaving, beside].includes(one),
  );
  const at = (one: TendyId): number => faces.indexOf(one);
  return (
    <div
      ref={track}
      data-pages=""
      className="relative min-h-0 min-w-0 flex-1 touch-pan-y overflow-hidden"
      {...handlers}
    >
      {drawn.map((one) => (
        <div
          key={one}
          data-page-of={one}
          inert={one !== here}
          className={cx(
            "absolute inset-0 flex min-w-0 flex-col bg-paper",
            turning === null &&
              "transition-transform duration-(--duration-sheet) ease-(--ease-drawer) motion-reduce:transition-none",
          )}
          style={{
            transform:
              one === here && from === here && turning === null
                ? undefined
                : `translateX(calc(${(at(one) - at(from)) * 100}% + ${turning?.by ?? 0}px))`,
          }}
        >
          {page(one)}
        </div>
      ))}
    </div>
  );
}
