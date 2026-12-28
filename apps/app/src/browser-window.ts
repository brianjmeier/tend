import { flushSync } from "react-dom";
import {
  entryHolding,
  firstEntry,
  type Box,
  type Scroll,
} from "./transcript/scroll";
import type { Visibility } from "./transcript/visibility";

const isPlaced = (element: Element | null): element is HTMLElement =>
  element !== null && "offsetParent" in element;

const offsetIn = (
  element: Element | null,
  within: HTMLElement,
): { readonly x: number; readonly y: number; readonly scale: number } => {
  if (!isPlaced(element) || element === within) return { x: 0, y: 0, scale: 1 };
  const above = offsetIn(element.offsetParent, within);
  const local = element.dataset?.drawingScale;
  return {
    x: above.x + element.offsetLeft * above.scale,
    y: above.y + element.offsetTop * above.scale,
    scale: local === undefined ? above.scale : above.scale * Number(local),
  };
};

const boxIn = (element: HTMLElement, within: HTMLElement): Box => {
  const { x, y, scale } = offsetIn(element, within);
  return {
    x,
    y,
    width: element.offsetWidth * scale,
    height: element.offsetHeight * scale,
  };
};

const scrollerOf = (element: HTMLElement): HTMLElement | null => {
  const above = element.parentElement;
  if (above === null) return null;
  return ["auto", "scroll"].includes(getComputedStyle(above).overflowY)
    ? above
    : scrollerOf(above);
};

const MS_IN_A_SECOND = 1000;

export const millisecondsOf = (written: string): number => {
  const said = written.trim();
  return said.endsWith("ms")
    ? parseFloat(said)
    : parseFloat(said) * MS_IN_A_SECOND;
};

export const sheetMotionOf = (
  element: Element,
): { readonly duration: number; readonly easing: string } => {
  const motion = getComputedStyle(element.ownerDocument.documentElement);
  return {
    duration: millisecondsOf(motion.getPropertyValue("--duration-sheet")),
    easing: motion.getPropertyValue("--ease-drawer") || "linear",
  };
};

const EVEN = (done: number): number => done;

const bezier = (one: number, two: number, at: number): number =>
  3 * one * (1 - at) ** 2 * at + 3 * two * (1 - at) * at ** 2 + at ** 3;

const CURVE_STEPS = 30;

export const curveOf = (written: string): ((done: number) => number) => {
  const found = /cubic-bezier\(([^)]+)\)/.exec(written);
  const numbers = found?.[1]?.split(",").map(Number) ?? [];
  if (numbers.length !== 4 || numbers.some(Number.isNaN)) return EVEN;
  const [x1 = 0, y1 = 0, x2 = 1, y2 = 1] = numbers;
  return (done) => {
    if (done <= 0) return 0;
    if (done >= 1) return 1;
    let low = 0;
    let high = 1;
    for (let step = 0; step < CURVE_STEPS; step += 1) {
      const middle = (low + high) / 2;
      if (bezier(x1, x2, middle) < done) low = middle;
      else high = middle;
    }
    return bezier(y1, y2, (low + high) / 2);
  };
};

const STOPS_A_GLIDE = [
  "wheel",
  "touchstart",
  "pointerdown",
  "keydown",
] as const;

const gliding = new WeakMap<HTMLElement, () => void>();

const landingIn = (element: HTMLElement, scroller: HTMLElement): number => {
  const margin = parseFloat(getComputedStyle(element).scrollMarginTop) || 0;
  const wanted =
    scroller.scrollTop +
    element.getBoundingClientRect().top -
    scroller.getBoundingClientRect().top -
    margin;
  return Math.max(
    0,
    Math.min(wanted, scroller.scrollHeight - scroller.clientHeight),
  );
};

const jump = (element: HTMLElement): void => {
  const scroller = scrollerOf(element);
  if (scroller === null) return element.scrollIntoView({ block: "start" });
  gliding.get(scroller)?.();
  scroller.scrollTop = landingIn(element, scroller);
};

const nearest = (element: HTMLElement): void => {
  const scroller = scrollerOf(element);
  if (scroller === null) return;
  const pane = scroller.getBoundingClientRect();
  const row = element.getBoundingClientRect();
  if (row.top < pane.top) scroller.scrollTop += row.top - pane.top;
  else if (row.bottom > pane.bottom)
    scroller.scrollTop += row.bottom - pane.bottom;
};

const glide = (element: HTMLElement): void => {
  const scroller = scrollerOf(element);
  const style = getComputedStyle(element);
  const ms = millisecondsOf(style.getPropertyValue("--duration-glide"));
  if (scroller === null || !(ms > 0)) return jump(element);
  gliding.get(scroller)?.();
  const ease = curveOf(style.getPropertyValue("--ease-out"));
  const from = scroller.scrollTop;
  let started: number | null = null;
  let frame = 0;
  const stop = (): void => {
    cancelAnimationFrame(frame);
    STOPS_A_GLIDE.forEach((name) => scroller.removeEventListener(name, stop));
    if (gliding.get(scroller) === stop) gliding.delete(scroller);
  };
  const step = (now: number): void => {
    started ??= now;
    const done = Math.min(1, (now - started) / ms);
    scroller.scrollTop =
      from + (landingIn(element, scroller) - from) * ease(done);
    if (done < 1) frame = requestAnimationFrame(step);
    else stop();
  };
  STOPS_A_GLIDE.forEach((name) =>
    scroller.addEventListener(name, stop, { passive: true }),
  );
  gliding.set(scroller, stop);
  frame = requestAnimationFrame(step);
};

export const roomOnScreen =
  (height: () => number): Scroll["under"] =>
  (element, changed) => {
    const scroller = scrollerOf(element);
    const told = (): void => {
      if (scroller === null || scroller.clientHeight === 0)
        return changed(null);
      changed(
        Math.min(
          height(),
          scroller.clientHeight -
            (element.getBoundingClientRect().top -
              scroller.getBoundingClientRect().top +
              scroller.scrollTop),
        ),
      );
    };
    told();
    let left = false;
    // What stands above takes its place right after the page is drawn.
    queueMicrotask(() => {
      if (!left) flushSync(told);
    });
    const observer = new ResizeObserver(told);
    observer.observe(element);
    if (scroller !== null) observer.observe(scroller);
    return () => {
      left = true;
      observer.disconnect();
    };
  };

export const browserScroll: Scroll = {
  viewport: (log) => {
    const box = log.getBoundingClientRect();
    const entries = log.querySelectorAll<HTMLElement>("[data-entry-key]");
    // A new fork may have only inherited messages. Its join stays put across pages.
    if (entries.length === 0) {
      const join = entryHolding(log, "fork");
      return {
        anchor:
          join === null
            ? null
            : {
                row: "fork",
                offset: join.getBoundingClientRect().top - box.top,
              },
        seen: [],
      };
    }
    const first = firstEntry(
      entries,
      (entry) => entry.getBoundingClientRect().bottom <= box.top,
    );
    let anchor = null;
    const seen: number[] = [];
    for (let i = first; i < entries.length; i++) {
      const entry = entries[i]!;
      const at = entry.getBoundingClientRect();
      const row = Number(entry.dataset.entryKey);
      // Keep the first own row as a reference even while reading a fork above it.
      anchor ??= { row, offset: at.top - box.top };
      if (at.top >= box.bottom) break;
      seen.push(row);
    }
    return { anchor, seen };
  },
  hold: (log, anchor) => {
    const entry = entryHolding(log, anchor.row);
    if (entry === null) return false;
    log.scrollTop +=
      entry.getBoundingClientRect().top -
      log.getBoundingClientRect().top -
      anchor.offset;
    return true;
  },
  near: (log, within) =>
    log.scrollTop + log.clientHeight >= log.scrollHeight - within,
  position: (log) => log.scrollTop,
  end: (log) => log.scrollHeight - log.clientHeight,
  bottom: (log) => {
    log.scrollTop = log.scrollHeight;
  },
  move: (log, position) => {
    log.scrollTop = position;
  },
  reveal: (element, way) => ({ jump, glide, nearest })[way](element),
  revealAcross: (element, row) => {
    const padding = getComputedStyle(row);
    const before = parseFloat(padding.scrollPaddingInlineStart) || 0;
    const after = parseFloat(padding.scrollPaddingInlineEnd) || 0;
    const box = element.getBoundingClientRect();
    const start = row.getBoundingClientRect().left - row.scrollLeft;
    const left = box.left - start;
    const right = box.right - start;
    if (left - before < row.scrollLeft)
      row.scrollLeft = Math.floor(left - before);
    else if (right + after > row.scrollLeft + row.clientWidth)
      row.scrollLeft = Math.ceil(right + after - row.clientWidth);
  },
  resized: (log, changed) => {
    const observer = new ResizeObserver(changed);
    observer.observe(log);
    return () => observer.disconnect();
  },
  sizes: (changed) => {
    const observer = new ResizeObserver(() => changed());
    return {
      watch: (element) => observer.observe(element),
      unwatch: (element) => observer.unobserve(element),
      stop: () => observer.disconnect(),
    };
  },
  size: (element) => {
    const box = element.getBoundingClientRect();
    return { width: box.width, height: box.height };
  },
  place: (element) => ({
    width: element.offsetWidth,
    height: element.offsetHeight,
  }),
  pointed: (document, at) => document.elementFromPoint(at.x, at.y),
  box: boxIn,
  inFlow: (element, within) => {
    const box = boxIn(element, within);
    return { ...box, y: box.y - (parseFloat(element.style.marginTop) || 0) };
  },
  roomAbove: (element) => {
    const scroller = scrollerOf(element);
    return scroller === null
      ? null
      : element.getBoundingClientRect().top -
          scroller.getBoundingClientRect().top;
  },
  under: roomOnScreen(() => window.screen.availHeight),
  nearView: (root, elements, marginPx, changed) => {
    if (typeof IntersectionObserver === "undefined") {
      changed(elements.map((element) => ({ element, shown: true })));
      return () => {};
    }
    const observer = new IntersectionObserver(
      (entries) =>
        changed(
          entries.map((entry) => ({
            element: entry.target,
            shown: entry.isIntersecting,
          })),
        ),
      { root, rootMargin: `${marginPx}px 0px` },
    );
    elements.forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  },
};

export const browserVisibility: Visibility = {
  watch: (changed) => {
    const seen = (): void =>
      changed(document.visibilityState === "hidden" ? "hidden" : "shown");
    document.addEventListener("visibilitychange", seen);
    seen();
    return () => document.removeEventListener("visibilitychange", seen);
  },
  box: (element, changed) => {
    const observer = new IntersectionObserver((entries) => {
      const last = entries.at(-1);
      if (last !== undefined) changed(last.isIntersecting ? "shown" : "hidden");
    });
    observer.observe(element);
    return () => observer.disconnect();
  },
};

const STEADY_FRAME_MS = 34;
const STEADY_BY_MS = 300;

/** Runs once two frames in a row came on time, so what starts then is seen from its start. A busy or hidden window waits no longer than the limit. */
export const onceSteady = (then: () => void): void => {
  let ran = false;
  const run = (): void => {
    if (ran) return;
    ran = true;
    then();
  };
  const after = (last: number, steady: number) => (now: number) => {
    if (ran) return;
    const on = now - last <= STEADY_FRAME_MS ? steady + 1 : 0;
    if (on === 2) return run();
    requestAnimationFrame(after(now, on));
  };
  requestAnimationFrame(after(-Infinity, 0));
  window.setTimeout(run, STEADY_BY_MS);
};

export const imageDecoded = async (src: string): Promise<void> => {
  const image = new Image();
  image.src = src;
  await image.decode();
};
