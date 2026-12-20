import { useEffect, useRef } from "react";

import {
  TendyId as TendyIdKind,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import { inGardenBody, nextFrom, opensOn } from "../frame/reach";
import {
  heldBack,
  ownerOf,
  ownsLetters,
  shellCommandOf,
  shortcutOf,
  type Platform,
  type ShellCommand,
} from "./keys";

export const rowTendyOf = (target: EventTarget | null): TendyId | null => {
  const row =
    target instanceof Element
      ? target.closest<HTMLElement>('[role="treeitem"][data-garden]')
      : null;
  if (row === null) return null;
  const parsed = TendyIdKind.parse(row.dataset.garden ?? "");
  return parsed.kind === "id" ? parsed.id : null;
};

export const useShellCommands = (
  platform: Platform,
  command: (order: ShellCommand, target: EventTarget | null) => void,
  enabled: boolean,
): void => {
  const commands = useRef(command);
  commands.current = command;
  useEffect(() => {
    if (!enabled) return;
    const answer = (event: KeyboardEvent) => {
      const where = {
        letters: ownsLetters(event.target),
        owner: ownerOf(event.target),
        row: rowTendyOf(event.target) !== null,
        garden: inGardenBody(event.target),
        opens: opensOn(event.target),
      };
      if (heldBack(platform, event, where)) return void event.preventDefault();
      const order = shellCommandOf(platform, event, where);
      if (
        order === null ||
        (order.kind === "move" &&
          nextFrom(event.target, order.direction) === null)
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      commands.current(order, event.target);
    };
    const early = (event: KeyboardEvent) => {
      if (shortcutOf(platform, event)?.reach === "row") answer(event);
    };
    const late = (event: KeyboardEvent) => {
      if (
        !event.defaultPrevented &&
        shortcutOf(platform, event)?.reach !== "row"
      )
        answer(event);
    };
    window.addEventListener("keydown", early, true);
    window.addEventListener("keydown", late);
    return () => {
      window.removeEventListener("keydown", early, true);
      window.removeEventListener("keydown", late);
    };
  }, [platform, enabled]);
};
