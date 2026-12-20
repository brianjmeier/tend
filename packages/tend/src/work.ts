import type { Answer, RoleId } from "../../protocol/src/index";
import { refused } from "./answers";
import type { CallName, ListenerId } from "./ids";

const WORD = /[A-Za-z0-9.:_-]+/g;

export const briefNames = (brief: string, call: string): boolean => {
  if (brief.includes(`\`${call}\``)) return true;
  if (/^[a-z]+$/.test(call)) return false;
  return (brief.match(WORD) ?? []).some(
    (word) => word.replace(/[.:_-]+$/, "") === call,
  );
};

export const briefRefusal = (
  calls: readonly CallName[],
  picked: readonly CallName[],
  to: RoleId,
  brief: string,
): Answer | null => {
  const instructions = brief.replace(/^[>|] .*$/gm, "");
  const foreign = calls.filter(
    (call) => !picked.includes(call) && briefNames(instructions, call),
  );
  if (foreign.length === 0) return null;
  return refused(
    "invalid",
    `the brief names ${foreign.map((call) => `\`${call}\``).join(", ")}, which ${to} does not pick`,
  );
};

export type ListenerSource = {
  readonly id: ListenerId;
  readonly every: number;
  readonly when: string;
  readonly then: string;
};

export type LastLook =
  | { readonly answered: "nothing"; readonly at: string }
  | {
      readonly answered: "fired";
      readonly at: string;
      readonly thenRan: string;
    }
  | { readonly answered: "threw"; readonly at: string; readonly error: string };

export type ListenerHeld = ListenerSource & {
  readonly looks: number;
  readonly last: LastLook | null;
  readonly next: string | null;
};
