import { useLayoutEffect, useRef, type KeyboardEvent } from "react";

import { NOTHING_CHOSEN, replyOf } from "../../../../packages/view/src/asks";
import type { AskView } from "../../../../packages/view/src/index";
import {
  cardKeyOf,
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

export const pressesCardKey = (event: KeyboardEvent<HTMLElement>): boolean => {
  const key = cardKeyOf(event);
  const target = ownTarget(event);
  if (
    key === null ||
    target === null ||
    isEditable(target) ||
    target.closest('[role="menu"], [role="alertdialog"]') !== null ||
    !hasTheKeys(event.currentTarget)
  )
    return false;
  const button = event.currentTarget.querySelector<HTMLButtonElement>(
    `[data-pressed-by="${key}"]`,
  );
  if (button === null) return false;
  event.preventDefault();
  if (!event.repeat) button.click();
  return true;
};

const PLAIN_ENTER = (event: KeyboardEvent<HTMLElement>): boolean =>
  event.key === "Enter" &&
  !event.metaKey &&
  !event.ctrlKey &&
  !event.altKey &&
  !event.shiftKey;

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

const advance = (
  card: HTMLElement,
  row: HTMLElement,
  stay: HTMLElement,
  ask: AskView,
  answering: Answering,
) => {
  const rows = [...card.querySelectorAll<HTMLElement>(QUESTION)];
  const start = rows.indexOf(row);
  if (start === -1 && rows[0] !== undefined) return focusQuestion(rows[0]);
  for (let offset = 1; offset < rows.length; offset++) {
    const next = rows[(start + offset) % rows.length]!;
    const at = Number(next.dataset.question);
    if (
      replyOf(ask.questions[at]!, answering.chosen[at] ?? NOTHING_CHOSEN) ===
      null
    )
      return focusQuestion(next);
  }
  const sends = stay.matches(QUESTION)
    ? card.querySelector<HTMLElement>(`[${SENDS}]:not(:disabled)`)
    : null;
  (sends ?? stay).focus();
};

export const useAskKeys = (ask: AskView, answering: Answering) => {
  const ref = useRef<HTMLElement>(null);
  const editAside = useRef<HTMLElement | null>(null);
  const afterPick = useRef<{ row: HTMLElement; stay: HTMLElement } | null>(
    null,
  );
  useLayoutEffect(() => {
    const next = afterPick.current;
    afterPick.current = null;
    if (next !== null && ref.current !== null)
      advance(ref.current, next.row, next.stay, ask, answering);
    editAside.current
      ?.querySelector<HTMLElement>("[data-aside-words]")
      ?.focus({ preventScroll: true });
    editAside.current = null;
  }, [answering.chosen, answering.editing]);

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (pressesCardKey(event)) return;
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
    const onCard =
      target === currentTarget || target.matches(`${QUESTION}, video`);
    if (!writing && !onCard && !target.matches(CHOICES)) return;
    if (!hasTheKeys(currentTarget)) return;
    const rows = [...currentTarget.querySelectorAll<HTMLElement>(QUESTION)];
    const row = target.closest<HTMLElement>(QUESTION) ?? rows[0];
    if (row === undefined) return;
    const at = Number(row.dataset.question);
    const question = ask.questions[at];
    if (question === undefined) return;
    const picked = (stay: HTMLElement) => {
      if (answering.branches !== null) afterPick.current = { row, stay };
      else advance(currentTarget, row, stay, ask, answering);
    };
    if (writing) {
      event.preventDefault();
      if (event.repeat) return;
      const label = target.dataset.optionWords;
      const back = currentChoice(row) ?? row;
      if (key === "Escape") return back.focus();
      if (label !== undefined && ask.sendsOnPick)
        return answering.pick(at, label);
      if (sending || ask.questions.length === 1) return answering.send();
      if (label !== undefined) {
        answering.choose(at, label);
        return picked(back);
      }
      if (replyOf(question, answering.chosen[at] ?? NOTHING_CHOSEN) === null)
        return;
      if (
        answering.branches !== null &&
        answering.next > 0 &&
        answering.next !== at + 1
      ) {
        answering.edit(answering.next - 1);
        return picked(back);
      }
      return advance(currentTarget, row, back, ask, answering);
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
        return focusQuestion(
          rows[(rows.indexOf(row) + way.y + rows.length) % rows.length]!,
        );
      return moveChoice(row, target, way.x + way.y);
    }
    if (key === "Enter") {
      event.preventDefault();
      if (event.repeat || shiftKey) return;
      if (target.matches(QUESTION)) return optionOf(target)?.focus();
      const confirms = onCard || target.getAttribute("aria-checked") === "true";
      if (
        answering.replies !== null &&
        (answering.branches === null || confirms)
      )
        return answering.send();
      if (confirms) return advance(currentTarget, row, target, ask, answering);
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
      return picked(button);
    }
    const option = question.options.find(
      (one) => one.key === button.dataset.option,
    );
    if (option === undefined) return;
    answering.choose(at, option.label, shiftKey);
    const words = wordsFor(row, button);
    if (shiftKey && words) return words.focus();
    if (question.several) return button.focus();
    picked(button);
  };
  return { ref, onKeyDown };
};

export const LOOK_SHOWS = "data-look-shows";

export const useLookKeys = (clear: (() => void) | null) => {
  const ref = useRef<HTMLElement>(null);
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (pressesCardKey(event)) return;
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
    const scope =
      ref.current?.closest("[data-shared-look-link]") ?? ref.current;
    const shown = scope?.querySelector<HTMLElement>(
      `[${LOOK_SHOWS}] :is(a, button)`,
    );
    if (!shown) return;
    event.preventDefault();
    if (!event.repeat) shown.click();
  };
  return { ref, onKeyDown };
};
