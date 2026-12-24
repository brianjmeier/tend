import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
} from "react";

import type { ChatKeyboard } from "../../../../packages/protocol/src/overlay";
import { STOP_LISTENING } from "../composer/composer";
import type { TrayPort } from "./tray";

/** How long the person may still be about to type after a press or a key, after they opened the chat or sent from it, and after it got the keyboard in any other way. */
export const PRESSED_FOR_MS = 5_000;

const TYPED_IN =
  "textarea, input:not([type=checkbox], [type=radio], [type=button])";

/** Where words left behind are a search and nothing the person still means to send. */
const SEARCH = "input[type=search]";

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
  const holdsWords = fields.some(
    (field) => !field.matches(SEARCH) && field.value.trim() !== "",
  );
  if (isWriting || holdsWords) return "writing";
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

/** Follows what the person does with the chat's keyboard. They write from their press in its box, or from anything in it, until they send or the chat closes. Where Tend itself puts the keyboard is not theirs. */
export const useKeyboard = (
  tray: Pick<TrayPort, "keyboard">,
  holds: boolean,
  isOpen: boolean,
  now: () => number,
) => {
  const isWriting = useRef(false);
  const held = useRef(false);
  const takesOut = useRef(false);
  const tabs = useRef(false);
  const pressedAt = useRef(now() - PRESSED_FOR_MS);
  const [isLost, setLost] = useState(false);
  useLayoutEffect(() => {
    if (!isOpen) return;
    pressedAt.current = now();
    tabs.current = false;
    setLost(false);
  }, [isOpen, now]);
  useLayoutEffect(() => {
    const isSent = held.current && !holds && !takesOut.current;
    if (!isOpen || isSent) isWriting.current = false;
    if (isOpen && holds) isWriting.current = true;
    held.current = holds;
  }, [holds, isOpen]);
  useEffect(
    () =>
      tray.keyboard((has) => {
        if (has) pressedAt.current = now();
        setLost(!has);
      }),
    [tray, now],
  );
  const pressed = (): void => {
    takesOut.current = false;
    pressedAt.current = now();
  };
  return {
    isLost,
    lost: () => setLost(true),
    isWriting: () => isWriting.current,
    untouchedMs: () => now() - pressedAt.current,
    follows: {
      onPointerDownCapture: ({ target }: PointerEvent) => {
        pressed();
        tabs.current = false;
        if (isBox(target)) isWriting.current = true;
      },
      onKeyDownCapture: ({ key }: KeyboardEvent) => {
        pressed();
        tabs.current = key === "Tab";
        setLost(false);
      },
      onKeyUpCapture: () => {
        tabs.current = false;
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
