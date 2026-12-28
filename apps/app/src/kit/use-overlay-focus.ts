import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type RefObject,
} from "react";

import { isEditable } from "../shell/keys";

const FOCUSABLE =
  'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), iframe:not([tabindex="-1"]), [href], [tabindex]:not([tabindex="-1"])';

export const focusablesIn = (container: HTMLElement): readonly HTMLElement[] =>
  [...container.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (item) =>
      item.closest("[hidden], [inert]") === null &&
      item.closest('[aria-hidden="true"]') === null,
  );

export const trapTabKey = (
  event: Pick<globalThis.KeyboardEvent, "key" | "shiftKey" | "preventDefault">,
  container: HTMLElement,
): void => {
  if (event.key !== "Tab") return;
  const items = focusablesIn(container);
  const first = items[0];
  const last = items[items.length - 1];
  if (first === undefined || last === undefined) {
    event.preventDefault();
    return;
  }
  const active = document.activeElement;
  if (!items.some((item) => item === active)) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
    return;
  }
  if (event.shiftKey && active === first) {
    event.preventDefault();
    last.focus();
    return;
  }
  if (!event.shiftKey && active === last) {
    event.preventDefault();
    first.focus();
  }
};

export const ALWAYS_RETURNS_FOCUS = (): boolean => true;

export const RETURNS_WHEN_LOST = (): boolean =>
  document.activeElement === null || document.activeElement === document.body;

// Tend's window is WebKit, where a press with the pointer focuses no button, so the button pressed last is kept here.
let pressed: HTMLElement | null = null;

document.addEventListener(
  "pointerdown",
  ({ target }) => {
    pressed =
      target instanceof Element ? target.closest<HTMLElement>("button") : null;
  },
  true,
);

document.addEventListener("keydown", () => void (pressed = null), true);

const focusedNow = (): HTMLElement | null => {
  const active = document.activeElement;
  if (active instanceof HTMLElement && active !== document.body) return active;
  return pressed?.isConnected ? pressed : null;
};

export const useOpener = (): HTMLElement | null => useState(focusedNow)[0];

const ringedAs = (
  focusVisible: boolean,
): FocusOptions & { readonly focusVisible: boolean } => ({ focusVisible });

const topModal = (): HTMLElement | null =>
  [...document.querySelectorAll<HTMLElement>('[aria-modal="true"]')].at(-1) ??
  null;

const topLayer = (): HTMLElement | null => {
  const layer = topModal();
  if (layer === null) return null;
  return layer.hasAttribute("tabindex")
    ? layer
    : (focusablesIn(layer)[0] ?? null);
};

const landingOf = (opener: HTMLElement | null): HTMLElement | null =>
  opener !== null && opener.isConnected && !opener.matches(":disabled")
    ? opener
    : topLayer();

export const useReturnsFocus = (
  opener: HTMLElement | null,
  returnsFocus: () => boolean,
): void => {
  const returning = useRef(returnsFocus);
  returning.current = returnsFocus;
  const [ringed] = useState(() => opener?.matches(":focus-visible") ?? false);
  useEffect(
    () => () => {
      if (returning.current()) landingOf(opener)?.focus(ringedAs(ringed));
    },
    [],
  );
};

export const useOverlayFocus = (
  root: RefObject<HTMLElement | null>,
  into: string,
  returnsFocus: () => boolean,
): ((event: KeyboardEvent<HTMLElement>) => void) => {
  const opener = useOpener();
  useEffect(() => {
    const element = root.current;
    if (element === null) return;
    const target = [...element.querySelectorAll<HTMLElement>(into)].find(
      (item) => !(item as HTMLButtonElement).disabled,
    );
    focusKept(target ?? element);
  }, []);
  useReturnsFocus(opener, returnsFocus);
  return useCallback(
    (event: KeyboardEvent<HTMLElement>) => {
      if (event.key !== "Tab" || root.current === null) return;
      event.stopPropagation();
      trapTabKey(event, root.current);
    },
    [root],
  );
};

export type Covered = {
  readonly ref: RefObject<HTMLDivElement | null>;
  readonly onClick: (event: MouseEvent<HTMLElement>) => void;
  readonly onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
};

export const NOTHING_MORE = (): void => {};

export const closesOnEscape =
  (onClose: () => void, more: (event: KeyboardEvent<HTMLElement>) => void) =>
  (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== "Escape") return more(event);
    event.preventDefault();
    event.stopPropagation();
    onClose();
  };

export const focusKept = (element: HTMLElement | null | undefined): void =>
  element?.focus({ preventScroll: true });

const useEscapeHeard = (
  open: boolean,
  heard: (event: globalThis.KeyboardEvent) => boolean,
): void => {
  const hearing = useRef(heard);
  hearing.current = heard;
  useLayoutEffect(() => {
    if (!open) return;
    const onEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape" && hearing.current(event))
        event.preventDefault();
    };
    window.addEventListener("keydown", onEscape, true);
    return () => window.removeEventListener("keydown", onEscape, true);
  }, [open]);
};

export const useEscapeCloses = (open: boolean, close: () => void): void =>
  useEscapeHeard(open, () => {
    close();
    return true;
  });

const keepsOpen = closesOnEscape(NOTHING_MORE, NOTHING_MORE);

const keepsOpenInField = (event: KeyboardEvent<HTMLElement>): void => {
  if (isEditable(event.target)) keepsOpen(event);
};

/** Escape closes this wherever the focus is, and leaves it to a dialog that has opened over it. In a field it closes nothing: the content takes the keys returned, since the cover and a sheet each close on an Escape that reaches them. */
export const useEscapeClosesOnTop = (
  cover: RefObject<HTMLElement | null>,
  close: () => void,
): ((event: KeyboardEvent<HTMLElement>) => void) => {
  useEscapeHeard(true, ({ target }) => {
    if (isEditable(target)) return false;
    if (cover.current?.contains(topModal()) !== true) return false;
    close();
    return true;
  });
  return keepsOpenInField;
};

export const closesOnDim =
  (onClose: () => void) => (event: MouseEvent<HTMLElement>) => {
    if (event.target === event.currentTarget) onClose();
  };

export const useCover = (into: string, onClose: () => void): Covered => {
  const ref = useRef<HTMLDivElement | null>(null);
  const trap = useOverlayFocus(ref, into, ALWAYS_RETURNS_FOCUS);
  return {
    ref,
    onClick: closesOnDim(onClose),
    onKeyDown: closesOnEscape(onClose, trap),
  };
};
