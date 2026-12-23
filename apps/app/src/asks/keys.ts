import { useLayoutEffect, useRef, type KeyboardEvent } from "react";

import { NOTHING_CHOSEN, replyOf } from "../../../../packages/view/src/asks";
import type { AskView } from "../../../../packages/view/src/index";
import {
  isCommit,
  hasTheKeys,
  isEditable,
  LOOK_KEY,
  WRITE_KEY,
} from "../shell/keys";
import { ARROW_WAYS } from "../kit/primitives";
import type { Answering } from "./answering";

export const QUESTION_FOCUS =
  "rounded-press focus-within:outline-1 focus-within:outline-line-strong focus-within:outline-offset-6";

const CHOICES =
  "button[data-option]:not([disabled]), button[data-aside]:not([disabled])";
const QUESTION = "[data-question]";
const FIELD = "[data-option-words], [data-aside-words], [data-question-words]";

const choicesOf = (row: HTMLElement) => [
  ...row.querySelectorAll<HTMLButtonElement>(CHOICES),
];

const currentChoice = (row: HTMLElement) =>
  choicesOf(row).find((one) => one.getAttribute("aria-checked") === "true");

const optionOf = (row: HTMLElement) =>
  currentChoice(row) ?? row.querySelector<HTMLElement>(CHOICES);

const focusQuestion = (row: HTMLElement) => {
  const first =
    optionOf(row) ?? row.querySelector<HTMLElement>("[data-question-words]");
  first?.focus();
};

const moveChoice = (row: HTMLElement, target: HTMLElement, by: number) => {
  const choices = choicesOf(row);
  if (choices.length === 0) return;
  const at = choices.findIndex((one) => one === target);
  const from = at === -1 && by < 0 ? 0 : at;
  choices[(from + by + choices.length) % choices.length]?.focus();
};

const wordsFor = (row: HTMLElement, button: HTMLElement) => {
  if (button.dataset.aside !== undefined)
    return row.querySelector<HTMLElement>("[data-aside-words]");
  return button.parentElement?.querySelector<HTMLElement>(
    "[data-option-words]",
  );
};

const shortcutOf = (event: KeyboardEvent<HTMLElement>) => {
  if (event.shiftKey && /^Digit[0-9]$/.test(event.code))
    return event.code.slice(-1);
  return event.key.toUpperCase();
};

const shortcutIn = (row: HTMLElement, event: KeyboardEvent<HTMLElement>) => {
  const key = shortcutOf(event);
  return [
    ...row.querySelectorAll<HTMLElement>(`${CHOICES}, [data-question-words]`),
  ].find((one) => one.getAttribute("aria-keyshortcuts") === key);
};

const ownTarget = (event: KeyboardEvent<HTMLElement>): HTMLElement | null => {
  const { target, currentTarget } = event;
  return event.defaultPrevented ||
    event.nativeEvent.isComposing ||
    !(target instanceof HTMLElement) ||
    !currentTarget.contains(target)
    ? null
    : target;
};

const PLAIN_ENTER = (event: KeyboardEvent<HTMLElement>): boolean =>
  event.key === "Enter" &&
  !event.metaKey &&
  !event.ctrlKey &&
  !event.altKey &&
  !event.shiftKey;

// Enter on what holds the focus only moves into it. It never presses, and never goes into a field, where the next T would be typed.
export const entersAt =
  (first: (from: HTMLElement) => HTMLElement | null | undefined) =>
  (event: KeyboardEvent<HTMLElement>): void => {
    const target = ownTarget(event);
    if (target !== event.currentTarget || !PLAIN_ENTER(event)) return;
    const into = first(target);
    if (!into) return;
    event.preventDefault();
    if (!event.repeat) into.focus();
  };

// W goes into the one field a question holds, asked for by its letter where Enter would not.
export const writesAt = (event: KeyboardEvent<HTMLElement>): void => {
  const target = ownTarget(event);
  if (
    target !== event.currentTarget ||
    event.key.toUpperCase() !== WRITE_KEY ||
    event.metaKey ||
    event.ctrlKey ||
    event.altKey ||
    event.shiftKey
  )
    return;
  const field = target.querySelector<HTMLElement>("input:not(:disabled)");
  if (field === null) return;
  event.preventDefault();
  if (!event.repeat) field.focus();
};

const leave = (event: KeyboardEvent<HTMLElement>, target: HTMLElement) => {
  event.preventDefault();
  target.blur();
};

export const SENDS = "data-sends";

export const useAskKeys = (ask: AskView, answering: Answering) => {
  const ref = useRef<HTMLElement>(null);
  const editAside = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    editAside.current
      ?.querySelector<HTMLElement>("[data-aside-words]")
      ?.focus();
    editAside.current = null;
  }, [answering.chosen]);

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const { currentTarget, key, shiftKey } = event;
    const target = ownTarget(event);
    const sending = isCommit(event.nativeEvent);
    if (
      target === null ||
      (!sending && (event.metaKey || event.ctrlKey || event.altKey)) ||
      answering.held ||
      answering.pressed !== null ||
      target.closest("[data-held-settings]") !== null
    )
      return;
    const writing = target.matches(FIELD);
    if (sending && !writing) return;
    if (writing && (shiftKey || (key !== "Enter" && key !== "Escape"))) return;
    const onCard = target === currentTarget || target.matches(QUESTION);
    if (!writing && !onCard && !target.matches(CHOICES)) return;
    if (!hasTheKeys(currentTarget)) return;
    const rows = [...currentTarget.querySelectorAll<HTMLElement>(QUESTION)];
    const row = target.closest<HTMLElement>(QUESTION) ?? rows[0];
    if (row === undefined) return;
    const at = rows.indexOf(row);
    const question = ask.questions[at];
    if (question === undefined) return;
    const advance = (stay: HTMLElement) => {
      for (let offset = 1; offset < rows.length; offset++) {
        const next = (at + offset) % rows.length;
        if (
          replyOf(
            ask.questions[next]!,
            answering.chosen[next] ?? NOTHING_CHOSEN,
          ) === null
        )
          return focusQuestion(rows[next]!);
      }
      const sends = stay.matches(QUESTION)
        ? currentTarget.querySelector<HTMLElement>(`[${SENDS}]:not(:disabled)`)
        : null;
      (sends ?? stay).focus();
    };
    if (writing) {
      event.preventDefault();
      if (event.repeat) return;
      const label = target.dataset.optionWords;
      const back = currentChoice(row) ?? row;
      if (key === "Escape") return back.focus();
      if (label !== undefined && ask.sendsOnPick)
        return answering.pick(at, label);
      if (sending || rows.length === 1) return answering.send();
      if (label !== undefined) answering.choose(at, label);
      else if (
        replyOf(question, answering.chosen[at] ?? NOTHING_CHOSEN) === null
      )
        return;
      return advance(back);
    }
    if (key === "Escape") return leave(event, target);
    if (key === "Tab") {
      if (shiftKey) return;
      const choice = currentChoice(row);
      const field = choice && wordsFor(row, choice);
      if (field && (onCard || target === choice)) {
        event.preventDefault();
        field.focus();
      }
      return;
    }
    const way = ARROW_WAYS[key];
    if (way !== undefined) {
      event.preventDefault();
      if (way.y !== 0 && rows.length > 1)
        return focusQuestion(rows[(at + way.y + rows.length) % rows.length]!);
      return moveChoice(row, target, way.x + way.y);
    }
    if (key === "Enter") {
      event.preventDefault();
      if (event.repeat || shiftKey) return;
      if (target.matches(QUESTION)) return optionOf(target)?.focus();
      if (answering.replies !== null) return answering.send();
      if (onCard || target.getAttribute("aria-checked") === "true")
        return advance(target);
    }
    if (key.length !== 1 && key !== "Enter") return;
    const button =
      key === " " || key === "Enter" ? target : shortcutIn(row, event);
    if (button === undefined || button === currentTarget || button === row)
      return;
    event.preventDefault();
    if (event.repeat) return;
    if (button.hasAttribute("data-question-words")) return button.focus();
    const aside = button.dataset.aside;
    if (aside === "own") {
      editAside.current = row;
      return answering.chooseAside(at, aside);
    }
    if (aside === "out") {
      answering.chooseAside(at, aside);
      return advance(button);
    }
    const option = question.options.find(
      (one) => one.key === button.dataset.option,
    );
    if (option === undefined) return;
    answering.choose(at, option.label);
    const words = wordsFor(row, button);
    if (shiftKey && words) return words.focus();
    if (question.several) return button.focus();
    advance(button);
  };
  return { ref, onKeyDown };
};

export const LOOK_SHOWS = "data-look-shows";

export const useLookKeys = (clear: (() => void) | null) => {
  const ref = useRef<HTMLElement>(null);
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const { currentTarget, key } = event;
    const target = ownTarget(event);
    if (
      target === null ||
      event.metaKey ||
      event.ctrlKey ||
      event.altKey ||
      event.shiftKey ||
      isEditable(target) ||
      !hasTheKeys(currentTarget)
    )
      return;
    const onCard = target === currentTarget;
    if (key === "Escape" && onCard) return leave(event, target);
    if (key === "Enter" && onCard && clear !== null) {
      event.preventDefault();
      if (!event.repeat) clear();
      return;
    }
    if (key.toUpperCase() !== LOOK_KEY) return;
    const shown = ref.current?.querySelector<HTMLElement>(
      `[${LOOK_SHOWS}] :is(a, button)`,
    );
    if (!shown) return;
    event.preventDefault();
    if (!event.repeat) shown.click();
  };
  return { ref, onKeyDown };
};
