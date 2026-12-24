import type { Call } from "../../../../packages/client/src/index";
import { SettingId } from "../../../../packages/protocol/src/index";
import {
  keysOf,
  keysRefusal,
  OVERLAY_KEYS_DEFAULT,
  OVERLAY_KEYS_SETTING,
  OVERLAY_ON_SETTING,
  OVERLAY_OUT_OF_CAPTURES_SETTING,
  spelledKeys,
  type Keys,
  type Modifier,
} from "../../../../packages/protocol/src/overlay";
import { thrownWords } from "../../../../packages/world/src/index";
import { noticeOf, outcomeOf } from "../outcome";
import type { Shell } from "../shell-bridge";

export type OverlayChoice = { readonly on: boolean; readonly keys: Keys };

/** The choice as this machine's settings hold it, and whether the window is kept out of screen recordings, as the setting is listed and on. */
export type OverlayRead = OverlayChoice & { readonly outOfCaptures: boolean };

export type OverlayKept = {
  readonly read: () => Promise<OverlayRead | null>;
  readonly write: (
    choice: OverlayChoice,
    was: OverlayChoice,
  ) => Promise<string | null>;
};

export type OverlayShell = {
  /** Whether the window is kept out of screen recordings counts only when the shell makes it. */
  readonly set: (
    choice: OverlayChoice,
    outOfCaptures: boolean,
  ) => Promise<string | null>;
};

export type OverlayEdge = OverlayKept &
  OverlayShell & { readonly onShown: (shown: () => void) => void };

export type OverlaySwitch = {
  readonly chosen: () => OverlayChoice;
  readonly refused: () => string | null;
  readonly choose: (choice: OverlayChoice) => Promise<string | null>;
  readonly watch: (changed: () => void) => () => void;
};

export const OVERLAY_ON = SettingId.spelled(OVERLAY_ON_SETTING);
export const OVERLAY_KEYS = SettingId.spelled(OVERLAY_KEYS_SETTING);
export const OVERLAY_OUT_OF_CAPTURES = SettingId.spelled(
  OVERLAY_OUT_OF_CAPTURES_SETTING,
);

const NOTHING_KEPT: OverlayChoice = { on: false, keys: OVERLAY_KEYS_DEFAULT };

const MARKS: Readonly<Record<Modifier, string>> = {
  Control: "⌃",
  Option: "⌥",
  Shift: "⇧",
  Command: "⌘",
};

const PRINTED: Readonly<Record<string, string>> = {
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
  Enter: "Return",
  Backquote: "`",
  Minus: "-",
  Equal: "=",
  BracketLeft: "[",
  BracketRight: "]",
  Backslash: "\\",
  Semicolon: ";",
  Quote: "'",
  Comma: ",",
  Period: ".",
  Slash: "/",
};

const keyPrinted = (key: string): string =>
  PRINTED[key] ?? key.replace(/^Key|^Digit/, "");

export const keysPrinted = (keys: Keys): readonly string[] => [
  ...keys.modifiers.map((modifier) => MARKS[modifier]),
  keyPrinted(keys.key),
];

export const keysSaid = (keys: Keys): string =>
  [...keys.modifiers, keyPrinted(keys.key)].join(" ");

const sameChoice = (one: OverlayChoice, other: OverlayChoice): boolean =>
  one.on === other.on && spelledKeys(one.keys) === spelledKeys(other.keys);

const choiceOf = ({ on, keys }: OverlayChoice): OverlayChoice => ({ on, keys });

export const overlayKept = (call: Call): OverlayKept => ({
  read: async () => {
    const listed = outcomeOf(await call("settings.listHere", {}));
    if (listed.kind !== "answer") return null;
    const valueOf = (id: SettingId): unknown =>
      listed.answer.find((one) => one.setting.id === id)?.setting.value;
    const keys = valueOf(OVERLAY_KEYS);
    return {
      on: valueOf(OVERLAY_ON) === "on",
      keys:
        (typeof keys === "string" ? keysOf(keys) : null) ??
        OVERLAY_KEYS_DEFAULT,
      outOfCaptures: valueOf(OVERLAY_OUT_OF_CAPTURES) === true,
    };
  },
  write: async (choice, was) => {
    const onRefused =
      choice.on === was.on
        ? null
        : noticeOf(
            await call("settings.writeHere", {
              id: OVERLAY_ON,
              path: [],
              value: choice.on ? "on" : "off",
            }),
          );
    if (onRefused !== null) return onRefused;
    const keys = spelledKeys(choice.keys);
    return keys === spelledKeys(was.keys)
      ? null
      : noticeOf(
          await call("settings.writeHere", {
            id: OVERLAY_KEYS,
            path: [],
            value: keys,
          }),
        );
  },
});

export const overlayShellOf = (shell: Shell): OverlayShell => ({
  set: (choice, outOfCaptures) =>
    shell
      .invoke("overlay_set", {
        on: choice.on,
        keys: spelledKeys(choice.keys),
        outOfCaptures,
      })
      .then(
        () => null,
        (error: unknown) => thrownWords(error),
      ),
});

export const keptOverlay = async (
  edge: OverlayEdge,
): Promise<OverlaySwitch> => {
  const read = await edge.read();
  let chosen = read === null ? NOTHING_KEPT : choiceOf(read);
  let outOfCaptures = read?.outOfCaptures === true;
  let refused: string | null = null;
  const watchers = new Set<() => void>();
  const told = (): void => watchers.forEach((changed) => changed());
  const said = (words: string | null): string | null => {
    refused = words;
    told();
    return words;
  };
  const handed = async (choice: OverlayChoice): Promise<string | null> => {
    const shellRefused = await edge.set(choice, outOfCaptures);
    if (shellRefused !== null) {
      await edge.set(chosen, outOfCaptures);
      return shellRefused;
    }
    const daemonRefused = await edge.write(choice, chosen);
    if (daemonRefused !== null) {
      await edge.set(chosen, outOfCaptures);
      return daemonRefused;
    }
    chosen = choice;
    return null;
  };
  if (read !== null) refused = await edge.set(chosen, outOfCaptures);
  edge.onShown(() => {
    void edge.read().then(async (again) => {
      if (again === null) return;
      outOfCaptures = again.outOfCaptures;
      if (sameChoice(again, chosen)) return;
      chosen = choiceOf(again);
      said(await edge.set(chosen, outOfCaptures));
    });
  });
  return {
    chosen: () => chosen,
    refused: () => refused,
    choose: async (choice) =>
      said(keysRefusal(spelledKeys(choice.keys)) ?? (await handed(choice))),
    watch: (changed) => {
      watchers.add(changed);
      return () => {
        watchers.delete(changed);
      };
    },
  };
};
