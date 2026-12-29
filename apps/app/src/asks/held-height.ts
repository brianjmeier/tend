import { useCallback, type RefCallback } from "react";

import { useCanvasScale } from "../descriptions/selection";
import { useScroll } from "../transcript/scroll";
import type { Acted } from "./answering";

/** Keeps a copy of a card as tall as it is while its question is answered on another copy, so nothing moves under the hand there. It takes its own height again once it is pressed, takes the focus, gets another width or shows a new revision. */
export const useHeldHeight = (
  acts: Acted,
  revision: number | string,
): RefCallback<HTMLElement> => {
  const scroll = useScroll();
  const scale = useCanvasScale();
  return useCallback(
    (card) => {
      if (card === null) return;
      let width: number | null = null;
      const release = () => {
        width = null;
        card.style.removeProperty("min-height");
      };
      const hold = () => {
        if (width !== null) return;
        const size = scroll.size(card);
        width = size.width;
        card.style.minHeight = `${size.height / scale}px`;
      };
      const sizes = scroll.sizes(() => {
        if (width !== null && scroll.size(card).width !== width) release();
      });
      sizes.watch(card);
      const stop = acts((here) => (here ? release() : hold()));
      card.addEventListener("pointerdown", release, true);
      card.addEventListener("focusin", release);
      return () => {
        stop();
        sizes.stop();
        card.removeEventListener("pointerdown", release, true);
        card.removeEventListener("focusin", release);
        release();
      };
    },
    [acts, revision, scroll, scale],
  );
};
