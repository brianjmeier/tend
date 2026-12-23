import type { FrameActs } from "../descriptions/frame-state";
import { firstStop, nextStop, type Box, type Direction } from "../shell/move";

const FRAME = "[data-frame-host] [data-shell]";

const NOT_THE_GARDEN =
  '[role="menu"], [role="listbox"], [role="tree"], [role="dialog"], [role="alertdialog"], iframe, [data-terminal]';

const frameShell = (): HTMLElement | null =>
  document.querySelector<HTMLElement>(FRAME);

const ownBody = (shell: HTMLElement): HTMLElement | null =>
  [...shell.querySelectorAll<HTMLElement>("[data-shell-body]")].find(
    (each) => each.closest("[data-shell]") === shell,
  ) ?? null;

const gardenBody = (): HTMLElement | null => {
  const shell = frameShell();
  return shell === null ? null : ownBody(shell);
};

const stopsHere = (): readonly HTMLElement[] => [
  ...(gardenBody()?.querySelectorAll<HTMLElement>("[data-stop]") ?? []),
];

const stopAt = (target: EventTarget | null): HTMLElement | null =>
  target instanceof Element ? target.closest<HTMLElement>("[data-stop]") : null;

const boxOf = (element: HTMLElement): Box => {
  const { left, top, right, bottom } = element.getBoundingClientRect();
  return { left, top, right, bottom };
};

const focusOn = (element: HTMLElement): void => {
  element.focus({ preventScroll: true });
  element.scrollIntoView?.({ block: "nearest", inline: "nearest" });
};

export const inGardenBody = (target: EventTarget | null): boolean => {
  if (target === document.body) return gardenBody() !== null;
  if (!(target instanceof Element)) return false;
  const body = gardenBody();
  return (
    body !== null &&
    body.contains(target) &&
    target.closest(NOT_THE_GARDEN) === null
  );
};

export const opensOn = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  target.hasAttribute("data-stop") &&
  target.tagName !== "BUTTON" &&
  target.querySelector("[data-opens]") !== null;

const restsOn = (target: EventTarget | null): boolean =>
  target === document.body || target === gardenBody();

export const nextFrom = (
  target: EventTarget | null,
  direction: Direction,
): HTMLElement | null => {
  const from =
    target instanceof HTMLElement && target.hasAttribute("data-stop")
      ? target
      : null;
  if (from === null && !restsOn(target)) return null;
  const stops = stopsHere();
  const at = from === null ? -1 : stops.indexOf(from);
  const body = gardenBody();
  const boxes = stops.map(boxOf);
  const next =
    at < 0
      ? body === null
        ? null
        : firstStop(boxes, boxOf(body), direction)
      : nextStop(boxes, at, direction);
  return next === null ? null : (stops[next] ?? null);
};

export const moveFrom = (
  target: EventTarget | null,
  direction: Direction,
): void => {
  const to = nextFrom(target, direction);
  if (to !== null) focusOn(to);
};

const actIn = (
  target: EventTarget | null,
  selector: string,
  acts: WeakMap<Element, () => void>,
): void => {
  const holder = stopAt(target)?.querySelector(selector);
  if (holder !== null && holder !== undefined) acts.get(holder)?.();
};

export const openStop = (target: EventTarget | null, acts: FrameActs): void =>
  actIn(target, "[data-opens]", acts.opens);

export const alongFrom = (target: EventTarget | null, acts: FrameActs): void =>
  actIn(target, "[data-tie]", acts.ties);

const needsHere = (): readonly HTMLElement[] =>
  stopsHere().filter((stop) => stop.matches("[data-need]:not(:disabled)"));

const needAt = (target: EventTarget | null): HTMLElement | null => {
  if (!(target instanceof Element)) return null;
  const stop = stopAt(target);
  if (stop?.hasAttribute("data-need")) return stop;
  for (const holder of ["[data-question]", "[data-ask]"]) {
    const need = target
      .closest(holder)
      ?.querySelector<HTMLElement>("[data-need]");
    if (need) return need;
  }
  return null;
};

export type NeedStep = "went" | "at the last" | "none here";

export const nextNeedFrom = (target: EventTarget | null): NeedStep => {
  const needs = needsHere();
  if (needs.length === 0) return "none here";
  const from = needAt(target);
  const to = needs[from === null ? 0 : needs.indexOf(from) + 1];
  if (to === undefined) return "at the last";
  focusOn(to);
  return "went";
};

export const askersDrawn = (): ReadonlySet<string> =>
  new Set(needsHere().flatMap((need) => need.dataset.needFrom ?? []));

export const firstNeed = (): void => {
  const [first] = needsHere();
  if (first !== undefined) focusOn(first);
};
