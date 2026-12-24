import {
  useLayoutEffect,
  useRef,
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
} from "react";

import type { ChatKeyboard } from "../../../../packages/protocol/src/overlay";
import { STOP_LISTENING } from "../composer/composer";

/** How long a press or a key outside the message box counts. */
export const PRESSED_FOR_MS = 2_000;

const TYPED_IN =
  "textarea, input:not([type=checkbox], [type=radio], [type=button])";

const MESSAGE = 'textarea[aria-label="Message"]';

export type InUse = Extract<ChatKeyboard, "writing" | "used">;

const OPEN = [
  "[data-menu]",
  "[role=menu]",
  "[role=listbox]",
  "[role=dialog]",
  `button[aria-label="${STOP_LISTENING}"]`,
].join();

/** What the person does with the keyboard on the overlay's page, or null when nothing would miss it. */
export const inUseOn = (
  page: Document,
  isWriting: boolean,
  untouchedMs: number,
): InUse | null => {
  const fields = [
    ...page.querySelectorAll<HTMLTextAreaElement | HTMLInputElement>(TYPED_IN),
  ];
  if (isWriting || fields.some((field) => field.value.trim() !== ""))
    return "writing";
  const at = page.activeElement;
  const isInOther =
    at !== null && at.matches(`${TYPED_IN}, select`) && !at.matches(MESSAGE);
  return isInOther ||
    untouchedMs < PRESSED_FOR_MS ||
    page.querySelector(OPEN) !== null
    ? "used"
    : null;
};

const isBox = (target: EventTarget): boolean =>
  target instanceof Element && target.matches(MESSAGE);

/** Follows whether the person writes in the chat: from their press in its box, or from anything in it, until they send or the chat closes. Where Tend itself puts the keyboard is not theirs. */
export const useWriting = (
  holds: boolean,
  isOpen: boolean,
  now: () => number,
) => {
  const isWriting = useRef(false);
  const held = useRef(false);
  const takesOut = useRef(false);
  const tabs = useRef(false);
  const pressedAt = useRef(now() - PRESSED_FOR_MS);
  useLayoutEffect(() => {
    const isSent = held.current && !holds && !takesOut.current;
    if (!isOpen || isSent) isWriting.current = false;
    if (isOpen && holds) isWriting.current = true;
    held.current = holds;
  }, [holds, isOpen]);
  const pressed = (target: EventTarget): void => {
    takesOut.current = false;
    if (!isBox(target)) pressedAt.current = now();
  };
  return {
    isWriting: () => isWriting.current,
    untouchedMs: () => now() - pressedAt.current,
    follows: {
      onPointerDownCapture: ({ target }: PointerEvent) => {
        pressed(target);
        tabs.current = false;
        if (isBox(target)) isWriting.current = true;
      },
      onKeyDownCapture: ({ target, key }: KeyboardEvent) => {
        pressed(target);
        tabs.current = key === "Tab";
      },
      onFocusCapture: ({ target }: FocusEvent) => {
        if (tabs.current && isBox(target)) isWriting.current = true;
      },
      onInputCapture: () => {
        takesOut.current = true;
      },
      onClickCapture: ({ target }: MouseEvent) => {
        takesOut.current =
          target instanceof Element &&
          target.closest('button[aria-label^="Remove "]') !== null;
      },
    },
  };
};
