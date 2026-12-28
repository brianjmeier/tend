import {
  useCallback,
  useLayoutEffect,
  useRef,
  type RefCallback,
  type RefObject,
} from "react";

const markMore = (scroller: HTMLElement): void => {
  scroller.toggleAttribute("data-more-before", scroller.scrollLeft > 1);
  scroller.toggleAttribute(
    "data-more-after",
    scroller.scrollLeft + scroller.clientWidth < scroller.scrollWidth - 1,
  );
  scroller.toggleAttribute(
    "data-more-lines",
    scroller.clientHeight < scroller.scrollHeight - 1,
  );
};

export function useShowsMore<T extends HTMLElement>(): {
  readonly ref: RefCallback<T>;
  readonly seen: RefObject<T | null>;
} {
  const seen = useRef<T | null>(null);
  useLayoutEffect(() => {
    if (seen.current) markMore(seen.current);
  });
  const ref = useCallback((scroller: T) => {
    seen.current = scroller;
    const mark = () => markMore(scroller);
    const observer = new ResizeObserver(mark);
    observer.observe(scroller);
    scroller.addEventListener("scroll", mark, { passive: true });
    mark();
    return () => {
      seen.current = null;
      observer.disconnect();
      scroller.removeEventListener("scroll", mark);
    };
  }, []);
  return { ref, seen };
}

export function useBoardScrollX<T extends HTMLElement>() {
  const { ref } = useShowsMore<T>();
  const onBoard = useCallback<RefCallback<T>>(
    (element) => {
      if (element?.closest("[data-board-column]")) return ref(element);
    },
    [ref],
  );
  return { ref: onBoard, "data-scroll-x": "" };
}
