import { NEW_TENDY } from "../../../../packages/view/src/index";
import type { ComposerCommand } from "../composer/keys";
import type { Direction } from "./move";

export const TEND_ACTION = "Tend: go to what waits on you";

export type ShellCommand =
  | { readonly kind: "palette" }
  | { readonly kind: "find" }
  | { readonly kind: "split"; readonly edge: "right" | "bottom" }
  | { readonly kind: "close-tab" }
  | { readonly kind: "new-tab" }
  | { readonly kind: "focus-pane"; readonly index: number }
  | { readonly kind: "tab"; readonly delta: 1 | -1 }
  | { readonly kind: "history"; readonly delta: -1 | 1 }
  | { readonly kind: "beside" }
  | { readonly kind: "archive" }
  | { readonly kind: "rename" }
  | { readonly kind: "settings" }
  | { readonly kind: "reload" }
  | { readonly kind: "composer"; readonly command: ComposerCommand }
  | { readonly kind: "talk" }
  | { readonly kind: "start"; readonly noGarden: "home" | "nothing" }
  | { readonly kind: "kit" }
  | { readonly kind: "sidebar" }
  | { readonly kind: "along" }
  | { readonly kind: "next" }
  | { readonly kind: "skip" }
  | { readonly kind: "out" }
  | { readonly kind: "move"; readonly direction: Direction }
  | { readonly kind: "open" };

export type KeyFacts = {
  readonly key: string;
  readonly metaKey: boolean;
  readonly ctrlKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
  readonly repeat: boolean;
};

export type Mods = "⌘" | "⌘⇧" | "⌥" | "none";

export type Platform = "mac" | "other";

export type Chord = {
  readonly mods: Mods;
  readonly keys: readonly string[];
  readonly printed: string;
};

export type Reach =
  | "anywhere"
  | "page"
  | "page-held"
  | "page-or-palette"
  | "no-text"
  | "no-field"
  | "row"
  | "box"
  | "conversation"
  | "garden"
  | "garden-or-ask"
  | "opens";

export type KeyGroup = "Shell" | "Garden" | "Questions" | "Composer";

export type Shortcut = {
  readonly keys: Chord;
  readonly group: KeyGroup;
  readonly words: string;
  readonly reach: Reach;
  readonly command: (key: string) => ShellCommand;
};

const chord = (
  mods: Mods,
  printed: string,
  keys: readonly string[],
): Chord => ({ mods, keys, printed });

const DIGITS = ["1", "2", "3", "4", "5", "6", "7", "8", "9"];

const DIRECTIONS: ReadonlyMap<string, Direction> = new Map([
  ["arrowleft", "left"],
  ["arrowup", "up"],
  ["arrowright", "right"],
  ["arrowdown", "down"],
]);

const directionOf = (key: string): Direction => {
  const direction = DIRECTIONS.get(key);
  if (direction === undefined) throw new Error(`${key} is not an arrow`);
  return direction;
};

const composer = (command: ComposerCommand) => (): ShellCommand => ({
  kind: "composer",
  command,
});

export const COMPOSER_KEYS: readonly Shortcut[] = [
  {
    keys: chord("none", "↵", ["enter"]),
    group: "Composer",
    words: "Send now, into the run if one is live",
    reach: "box",
    command: composer({ kind: "send" }),
  },
  {
    keys: chord("⌘", "⌘↵", ["enter"]),
    group: "Composer",
    words: "Send after the run",
    reach: "box",
    command: composer({ kind: "follow-up" }),
  },
  {
    keys: chord("none", "Tab", ["tab"]),
    group: "Composer",
    words: "Queue after the live run",
    reach: "box",
    command: composer({ kind: "queue" }),
  },
  {
    keys: chord("⌘", "⌘S", ["s"]),
    group: "Composer",
    words: "Stash the draft, or bring the latest back",
    reach: "box",
    command: composer({ kind: "stash" }),
  },
  {
    keys: chord("none", "↑", ["arrowup"]),
    group: "Composer",
    words: "Earlier message you sent",
    reach: "box",
    command: composer({ kind: "history", delta: -1 }),
  },
  {
    keys: chord("none", "↓", ["arrowdown"]),
    group: "Composer",
    words: "Later message, then your draft",
    reach: "box",
    command: composer({ kind: "history", delta: 1 }),
  },
  {
    keys: chord("⌥", "⌥↑", ["arrowup"]),
    group: "Composer",
    words: "Raise the effort",
    reach: "box",
    command: composer({ kind: "effort", delta: 1 }),
  },
  {
    keys: chord("⌥", "⌥↓", ["arrowdown"]),
    group: "Composer",
    words: "Lower the effort",
    reach: "box",
    command: composer({ kind: "effort", delta: -1 }),
  },
  {
    keys: chord("⌘", "⌘B", ["b"]),
    group: "Composer",
    words: "Bold the selection",
    reach: "box",
    command: composer({ kind: "mark", mark: "bold" }),
  },
  {
    keys: chord("⌘", "⌘I", ["i"]),
    group: "Composer",
    words: "Italicise the selection",
    reach: "box",
    command: composer({ kind: "mark", mark: "italic" }),
  },
  {
    keys: chord("⌘", "⌘E", ["e"]),
    group: "Composer",
    words: "Mark the selection as code",
    reach: "box",
    command: composer({ kind: "mark", mark: "code" }),
  },
  {
    keys: chord("⌘", "⌘K", ["k"]),
    group: "Composer",
    words: "Link the selection",
    reach: "box",
    command: composer({ kind: "mark", mark: "link" }),
  },
  {
    keys: chord("none", "Esc", ["escape"]),
    group: "Composer",
    words: "Stop the run",
    reach: "conversation",
    command: composer({ kind: "abort" }),
  },
];

const SHELL_KEYS: readonly Shortcut[] = [
  {
    keys: chord("⌘", "⌘K", ["k"]),
    group: "Shell",
    words: "Jump to…",
    reach: "page-or-palette",
    command: () => ({ kind: "palette" }),
  },
  {
    keys: chord("⌘", "⌘F", ["f"]),
    group: "Shell",
    words: "Find in the conversation",
    reach: "page",
    command: () => ({ kind: "find" }),
  },
  {
    keys: chord("⌘", "⌘B", ["b"]),
    group: "Shell",
    words: "Hide or show the sidebar",
    reach: "page",
    command: () => ({ kind: "sidebar" }),
  },
  {
    keys: chord("⌘", "⌘\\", ["\\"]),
    group: "Shell",
    words: "Split right",
    reach: "page",
    command: () => ({ kind: "split", edge: "right" }),
  },
  {
    keys: chord("⌘⇧", "⌘⇧\\", ["\\", "|"]),
    group: "Shell",
    words: "Split down",
    reach: "page",
    command: () => ({ kind: "split", edge: "bottom" }),
  },
  {
    keys: chord("⌘", "⌘N", ["n"]),
    group: "Shell",
    words: NEW_TENDY,
    reach: "page-held",
    command: () => ({ kind: "start", noGarden: "home" }),
  },
  {
    keys: chord("⌘", "⌘T", ["t"]),
    group: "Shell",
    words: "Show Home in a tab",
    reach: "page-held",
    command: () => ({ kind: "new-tab" }),
  },
  {
    keys: chord("⌘", "⌘W", ["w"]),
    group: "Shell",
    words: "Close tab",
    reach: "page",
    command: () => ({ kind: "close-tab" }),
  },
  {
    keys: chord("⌘", "⌘1…9", DIGITS),
    group: "Shell",
    words: "Focus pane",
    reach: "page",
    command: (key) => ({ kind: "focus-pane", index: Number(key) - 1 }),
  },
  {
    keys: chord("⌘⇧", "⌘⇧]", ["]", "}"]),
    group: "Shell",
    words: "Next tab",
    reach: "page",
    command: () => ({ kind: "tab", delta: 1 }),
  },
  {
    keys: chord("⌘⇧", "⌘⇧[", ["[", "{"]),
    group: "Shell",
    words: "Previous tab",
    reach: "page",
    command: () => ({ kind: "tab", delta: -1 }),
  },
  {
    keys: chord("⌘", "⌘[", ["["]),
    group: "Shell",
    words: "Back",
    reach: "page",
    command: () => ({ kind: "history", delta: -1 }),
  },
  {
    keys: chord("⌘", "⌘]", ["]"]),
    group: "Shell",
    words: "Forward",
    reach: "page",
    command: () => ({ kind: "history", delta: 1 }),
  },
  {
    keys: chord("⌘", "⌘↵", ["enter"]),
    group: "Shell",
    words: "Open beside",
    reach: "row",
    command: () => ({ kind: "beside" }),
  },
  {
    keys: chord("⌘", "⌘E", ["e"]),
    group: "Shell",
    words: "Archive",
    reach: "page",
    command: () => ({ kind: "archive" }),
  },
  {
    keys: chord("none", "⌫ · ⌦", ["backspace", "delete"]),
    group: "Shell",
    words: "Archive the focused row",
    reach: "row",
    command: () => ({ kind: "archive" }),
  },
  {
    keys: chord("⌘", "⌘,", [","]),
    group: "Shell",
    words: "Settings",
    reach: "anywhere",
    command: () => ({ kind: "settings" }),
  },
  {
    keys: chord("⌘⇧", "⌘⇧R", ["r"]),
    group: "Shell",
    words: "Reload Tend",
    reach: "anywhere",
    command: () => ({ kind: "reload" }),
  },
  {
    keys: chord("none", "R", ["r"]),
    group: "Garden",
    words: "Rename",
    reach: "no-text",
    command: () => ({ kind: "rename" }),
  },
  {
    keys: chord("none", "H", ["h"]),
    group: "Garden",
    words: "Hey: say something to this garden's Tendy",
    reach: "garden",
    command: () => ({ kind: "talk" }),
  },
  {
    keys: chord("none", "C", ["c"]),
    group: "Garden",
    words: NEW_TENDY,
    reach: "garden",
    command: () => ({ kind: "start", noGarden: "nothing" }),
  },
  {
    keys: chord("none", "K", ["k"]),
    group: "Garden",
    words: "The kit",
    reach: "garden",
    command: () => ({ kind: "kit" }),
  },
  {
    keys: chord("none", "[", ["["]),
    group: "Garden",
    words: "Hide or show the sidebar",
    reach: "garden",
    command: () => ({ kind: "sidebar" }),
  },
  {
    keys: chord("none", "/", ["/"]),
    group: "Garden",
    words: "Jump to…",
    reach: "garden",
    command: () => ({ kind: "palette" }),
  },
  {
    keys: chord("none", "L", ["l"]),
    group: "Garden",
    words: "Along a tie",
    reach: "garden",
    command: () => ({ kind: "along" }),
  },
  {
    keys: chord("none", "T", ["t"]),
    group: "Garden",
    words: "Tend",
    reach: "garden-or-ask",
    command: () => ({ kind: "next" }),
  },
  {
    keys: chord("none", "S", ["s"]),
    group: "Garden",
    words: "Skip for now: leave it waiting, and go to the next",
    reach: "no-field",
    command: () => ({ kind: "skip" }),
  },
  {
    keys: chord("none", "Esc", ["escape"]),
    group: "Garden",
    words: "Stop the run, put talk away, or step out",
    reach: "garden",
    command: () => ({ kind: "out" }),
  },
  {
    keys: chord("none", "← ↑ → ↓", [
      "arrowleft",
      "arrowup",
      "arrowright",
      "arrowdown",
    ]),
    group: "Garden",
    words: "Move between what is here",
    reach: "garden",
    command: (key) => ({ kind: "move", direction: directionOf(key) }),
  },
  {
    keys: chord("none", "↵ · Space", ["enter", " "]),
    group: "Garden",
    words: "Open what is focused",
    reach: "opens",
    command: () => ({ kind: "open" }),
  },
];

export const SHORTCUTS: readonly Shortcut[] = [...SHELL_KEYS, ...COMPOSER_KEYS];

export type KeyRow = Pick<Shortcut, "keys" | "group" | "words">;

export const COMMENT_KEY = "M";

export const COMMENT_WORDS = "Comment on what is selected";

export const LOOK_KEY = "O";

export const WRITE_KEY = "W";

export const CARD_KEYS = {
  deleteAll: ["⇧D", "Delete all the ended Tendies a card asks about"],
  keepAll: ["⇧K", "Keep all the ended Tendies a card asks about"],
} as const satisfies Readonly<
  Record<string, readonly [printed: `⇧${string}`, words: string]>
>;

export type CardKey = keyof typeof CARD_KEYS;

export const cardKeys = Object.keys(CARD_KEYS) as readonly CardKey[];

export const cardKeyPrinted = (key: CardKey): string => CARD_KEYS[key][0];

export const cardKeyShortcut = (key: CardKey): string =>
  cardKeyPrinted(key).replace("⇧", "Shift+");

export const cardKeyOf = (
  event: Pick<KeyFacts, "key" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey">,
): CardKey | null =>
  !event.shiftKey || event.metaKey || event.ctrlKey || event.altKey
    ? null
    : (cardKeys.find(
        (key) => cardKeyPrinted(key) === `⇧${event.key.toUpperCase()}`,
      ) ?? null);

export const COMMIT_KEY = "⌘↵";

export const COMMIT_SHORTCUTS = "Meta+Enter Control+Enter";

export const isCommit = (event: KeyboardEvent): boolean =>
  event.key === "Enter" &&
  event.metaKey !== event.ctrlKey &&
  !event.shiftKey &&
  !event.altKey &&
  !event.defaultPrevented &&
  !event.isComposing &&
  !event.repeat;

const LISTED_ONLY: readonly KeyRow[] = [
  {
    keys: chord("none", "A, B, …", []),
    group: "Questions",
    words: "Pick an option by its key",
  },
  {
    keys: chord("none", "⇧A, ⇧B, …", []),
    group: "Questions",
    words: "Pick an option and add words",
  },
  ...cardKeys.map((key): KeyRow => ({
    keys: chord("none", CARD_KEYS[key][0], []),
    group: "Questions",
    words: CARD_KEYS[key][1],
  })),
  {
    keys: chord("none", WRITE_KEY, []),
    group: "Questions",
    words: "Write your own answer, or a secret",
  },
  {
    keys: chord("none", "← →", []),
    group: "Questions",
    words: "Move between options",
  },
  {
    keys: chord("none", "↑ ↓", []),
    group: "Questions",
    words: "Move between questions",
  },
  {
    keys: chord("none", "Space", []),
    group: "Questions",
    words: "Pick or toggle the focused option",
  },
  {
    keys: chord("none", "Tab", []),
    group: "Questions",
    words: "Add words to your pick",
  },
  {
    keys: chord("none", "↵", []),
    group: "Questions",
    words: "Finish writing, send the completed answer, or mark a look seen",
  },
  {
    keys: chord("⌘", COMMIT_KEY, []),
    group: "Questions",
    words: "Send the answer from any field once every question is answered",
  },
  {
    keys: chord("none", LOOK_KEY, []),
    group: "Questions",
    words: "Open what a look shows",
  },
  { keys: chord("none", "⇧↵", []), group: "Questions", words: "New line" },
  {
    keys: chord("none", "Esc", []),
    group: "Questions",
    words: "Leave the field or deselect the card",
  },
  { keys: chord("none", "⇧↵", []), group: "Composer", words: "New line" },
  { keys: chord("none", "/", []), group: "Composer", words: "Commands" },
  {
    keys: chord("none", COMMENT_KEY, []),
    group: "Garden",
    words: COMMENT_WORDS,
  },
  {
    keys: chord("none", "N", []),
    group: "Garden",
    words: "Comment mode on or off",
  },
  {
    keys: chord("⌘", COMMIT_KEY, []),
    group: "Garden",
    words:
      "Save a draft in the comment field or send checked comments from the board",
  },
  {
    keys: chord("⌘", "⌘-click", []),
    group: "Garden",
    words: "Pick a card to send with your next message, or put it back",
  },
  {
    keys: chord("⌘", "⌘-drag", []),
    group: "Garden",
    words: "Pick every card in the box you draw",
  },
];

export const KEY_ROWS: readonly KeyRow[] = [...SHORTCUTS, ...LISTED_ONLY];

export const KEY_GROUPS: readonly KeyGroup[] = [
  "Shell",
  "Garden",
  "Questions",
  "Composer",
];

const REPEATS: ReadonlySet<ShellCommand["kind"]> = new Set([
  "tab",
  "history",
  "move",
]);

export const isEditable = (target: EventTarget | null): boolean => {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  return (
    target.closest(
      "input, textarea, select, [role=combobox], [contenteditable]",
    ) !== null
  );
};

export const writesText = (target: EventTarget | null): boolean => {
  if (!(target instanceof HTMLElement)) return false;
  return target.tagName === "TEXTAREA" || target.isContentEditable;
};

export type LettersOf = "page" | "ask" | "field";

export const lettersOf = (target: EventTarget | null): LettersOf => {
  if (isEditable(target)) return "field";
  return target instanceof HTMLElement && target.closest("[data-ask]") !== null
    ? "ask"
    : "page";
};

export const ownsLetters = (target: EventTarget | null): boolean =>
  lettersOf(target) !== "page";

export const escapesOwnedSurface = (shortcut: Shortcut): boolean =>
  shortcut.reach === "anywhere";

export type Owner = "page" | "palette" | "dialog";

export type Where = {
  readonly letters: LettersOf;
  readonly owner: Owner;
  readonly row: boolean;
  readonly garden: boolean;
  readonly opens: boolean;
};

export const platformOf = (userAgent: string): Platform =>
  /Macintosh|iPhone|iPad/.test(userAgent) ? "mac" : "other";

export const modsOf = (
  platform: Platform,
  event: Pick<KeyFacts, "metaKey" | "ctrlKey" | "shiftKey" | "altKey">,
): Mods | null => {
  if (platform === "mac" && event.ctrlKey) return null;
  if (event.altKey)
    return event.metaKey || event.ctrlKey || event.shiftKey ? null : "⌥";
  if (event.metaKey || event.ctrlKey) return event.shiftKey ? "⌘⇧" : "⌘";
  return event.shiftKey ? null : "none";
};

const reaches = (reach: Reach, where: Where): boolean => {
  if (reach === "box" || reach === "conversation") return false;
  if (reach === "anywhere") return true;
  if (reach === "page-or-palette") return where.owner !== "dialog";
  if (where.owner !== "page") return false;
  if (reach === "page" || reach === "page-held") return true;
  if (reach === "garden") return where.garden && where.letters === "page";
  if (reach === "garden-or-ask")
    return where.garden && where.letters !== "field";
  if (reach === "opens") return where.garden && where.opens;
  if (reach === "no-field") return where.letters !== "field";
  if (where.letters !== "page") return false;
  return reach === "no-text" || where.row;
};

export const shortcutOf = (
  platform: Platform,
  event: KeyFacts,
): Shortcut | null => {
  const mods = modsOf(platform, event);
  const key = event.key.toLowerCase();
  return mods === null
    ? null
    : (SHELL_KEYS.find(
        (each) => each.keys.mods === mods && each.keys.keys.includes(key),
      ) ?? null);
};

export const shellCommandOf = (
  platform: Platform,
  event: KeyFacts,
  where: Where,
): ShellCommand | null => {
  const shortcut = shortcutOf(platform, event);
  if (shortcut === null || !reaches(shortcut.reach, where)) return null;
  const command = shortcut.command(event.key.toLowerCase());
  return event.repeat && !REPEATS.has(command.kind) ? null : command;
};

export const heldBack = (
  platform: Platform,
  event: KeyFacts,
  where: Where,
): boolean =>
  shortcutOf(platform, event)?.reach === "page-held" &&
  !reaches("page-held", where);

export type Answered =
  ShellCommand["kind"] | { readonly kind: "history"; readonly delta: -1 | 1 };

const answers = (command: ShellCommand, answered: Answered): boolean => {
  if (typeof answered === "string") return command.kind === answered;
  return command.kind === answered.kind && command.delta === answered.delta;
};

export const printedFor = (answered: Answered, mods: Mods): string => {
  const named = SHORTCUTS.filter(
    (each) =>
      each.keys.mods === mods &&
      answers(each.command(each.keys.keys[0]!), answered),
  );
  if (named.length !== 1)
    throw new Error(
      `${named.length} keys answer ${JSON.stringify(answered)} with ${mods}, and a press names exactly one`,
    );
  return named[0]!.keys.printed;
};

const boxCommandOf = (shortcut: Shortcut): ComposerCommand["kind"] | null => {
  const command = shortcut.command(shortcut.keys.keys[0]!);
  return command.kind === "composer" ? command.command.kind : null;
};

export const printedForBox = (kind: ComposerCommand["kind"]): string | null =>
  COMPOSER_KEYS.find((each) => boxCommandOf(each) === kind)?.keys.printed ??
  null;

export const ownerOf = (target: EventTarget | null): Owner => {
  if (!(target instanceof Element)) return modalOpen();
  if (target.closest("[data-palette]") !== null) return "palette";
  if (
    target.closest(
      '[role="alertdialog"], [aria-modal="true"], [data-terminal]',
    ) !== null
  )
    return "dialog";
  return modalOpen();
};

const modalOpen = (): Owner => {
  const modals = [...document.querySelectorAll('[aria-modal="true"]')].filter(
    (modal) => modal.closest("[hidden]") === null,
  );
  if (modals.some((dialog) => dialog.closest("[data-palette]") === null))
    return "dialog";
  return modals.length > 0 ? "palette" : "page";
};

export const hasTheKeys = (card: Element): boolean =>
  ownerOf(card) === "page" || card.closest('[aria-modal="true"]') !== null;
