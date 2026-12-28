import type { Mark } from "./marks";
import {
  COMPOSER_KEYS,
  modsOf,
  type Platform,
  type Shortcut,
} from "../shell/keys";

export type ComposerKeyFacts = {
  readonly key: string;
  readonly metaKey: boolean;
  readonly ctrlKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
  readonly composing: boolean;
};

export type ComposerCommand =
  | { readonly kind: "send" }
  | { readonly kind: "follow-up" }
  | { readonly kind: "queue" }
  | { readonly kind: "stash" }
  | { readonly kind: "abort" }
  | { readonly kind: "effort"; readonly delta: 1 | -1 }
  | { readonly kind: "history"; readonly delta: 1 | -1 }
  | { readonly kind: "mark"; readonly mark: Mark };

export type ReturnKey = "send" | "enter";

export const returnKeyOn = (touched: boolean): ReturnKey =>
  touched ? "enter" : "send";

export type ComposerFacts = {
  readonly returnKey: ReturnKey;
  readonly running: boolean;
  readonly draft: string;
  readonly caretAtStart: boolean;
  readonly caretAtEnd: boolean;
  readonly selected: boolean;
  readonly menuOpen: boolean;
};

export const composerShortcutOf = (
  platform: Platform,
  event: Omit<ComposerKeyFacts, "composing">,
): Shortcut | null => {
  const mods = modsOf(platform, event);
  const key = event.key.toLowerCase();
  return mods === null
    ? null
    : (COMPOSER_KEYS.find(
        (each) => each.keys.mods === mods && each.keys.keys.includes(key),
      ) ?? null);
};

const answers = (
  command: ComposerCommand,
  facts: ComposerFacts,
): ComposerCommand | null => {
  if (command.kind === "history" && command.delta === -1)
    return facts.caretAtStart ? command : null;
  if (command.kind === "history") return facts.caretAtEnd ? command : null;
  if (command.kind === "abort") return facts.running ? command : null;
  if (command.kind === "send")
    return facts.returnKey === "send" ? command : null;
  if (command.kind === "mark") return facts.selected ? command : null;
  if (command.kind === "follow-up")
    return facts.running ? command : { kind: "send" };
  if (command.kind === "queue")
    return facts.running && !facts.menuOpen && facts.draft.trim() !== ""
      ? command
      : null;
  return command;
};

const SEND_KEYS = ["send", "follow-up"] as const;

export const sendNowKey = (
  facts: Pick<ComposerFacts, "returnKey" | "running">,
): (typeof SEND_KEYS)[number] | null =>
  SEND_KEYS.find(
    (kind) =>
      answers(
        { kind },
        {
          ...facts,
          draft: "",
          caretAtStart: false,
          caretAtEnd: false,
          selected: false,
          menuOpen: false,
        },
      )?.kind === "send",
  ) ?? null;

export const composerCommandOf = (
  platform: Platform,
  event: ComposerKeyFacts,
  facts: ComposerFacts,
): ComposerCommand | null => {
  if (event.composing) return null;
  const shortcut = composerShortcutOf(platform, event);
  if (shortcut === null) return null;
  const order = shortcut.command(event.key.toLowerCase());
  return order.kind === "composer" ? answers(order.command, facts) : null;
};
