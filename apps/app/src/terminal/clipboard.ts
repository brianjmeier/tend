import { bytesOf } from "./port";

const MAX_OSC52_BASE64 = 1_400_000;

const BASE64_TEXT = /^[A-Za-z0-9+/]*={0,2}$/;

export const decodeOsc52 = (data: string): string | null => {
  const sep = data.indexOf(";");
  if (sep < 0) return null;
  const payload = data.slice(sep + 1);
  if (payload === "" || payload === "?" || payload.length > MAX_OSC52_BASE64)
    return null;
  const clean = payload.replace(/\s+/g, "");
  if (clean.length === 0 || clean.length % 4 !== 0 || !BASE64_TEXT.test(clean))
    return null;
  try {
    return new TextDecoder().decode(bytesOf(clean));
  } catch {
    return null;
  }
};

export type TerminalKeyEvent = Pick<
  KeyboardEvent,
  | "type"
  | "key"
  | "ctrlKey"
  | "metaKey"
  | "shiftKey"
  | "altKey"
  | "preventDefault"
>;

export type TerminalKeyAction =
  | { readonly kind: "copy" }
  | { readonly kind: "ignore" }
  | { readonly kind: "native-paste" }
  | { readonly kind: "clipboard-paste" }
  | { readonly kind: "select-all" }
  | { readonly kind: "find" }
  | { readonly kind: "clear" }
  | { readonly kind: "font"; readonly key: string }
  | { readonly kind: "input"; readonly data: string }
  | {
      readonly kind: "scroll";
      readonly where: "page-up" | "page-down" | "top" | "bottom";
    }
  | { readonly kind: "pass" };

const FONT_KEYS = new Set(["=", "+", "-", "0"]);

const PASS: TerminalKeyAction = { kind: "pass" };

export const terminalKeyAction = (
  event: TerminalKeyEvent,
  hasSelection: boolean,
): TerminalKeyAction => {
  if (event.type !== "keydown") return PASS;
  const lower = event.key.toLowerCase();
  const cmdOnly = event.metaKey && !event.ctrlKey && !event.altKey;
  const ctrlOnly = event.ctrlKey && !event.metaKey && !event.altKey;

  if (cmdOnly && !event.shiftKey && lower === "c")
    return hasSelection ? { kind: "copy" } : { kind: "ignore" };
  if (ctrlOnly && event.shiftKey && lower === "c")
    return hasSelection ? { kind: "copy" } : { kind: "ignore" };
  if (ctrlOnly && !event.shiftKey && lower === "c" && hasSelection)
    return { kind: "copy" };

  if (cmdOnly && !event.shiftKey && lower === "v")
    return { kind: "native-paste" };
  if (ctrlOnly && event.shiftKey && lower === "v")
    return { kind: "clipboard-paste" };

  if (
    (cmdOnly && !event.shiftKey && lower === "a") ||
    (ctrlOnly && event.shiftKey && lower === "a")
  )
    return { kind: "select-all" };
  if (
    (cmdOnly && !event.shiftKey && lower === "f") ||
    (ctrlOnly && event.shiftKey && lower === "f")
  )
    return { kind: "find" };
  if (cmdOnly && !event.shiftKey && lower === "k") return { kind: "clear" };

  if ((cmdOnly || ctrlOnly) && FONT_KEYS.has(event.key))
    return { kind: "font", key: event.key };

  if (cmdOnly && !event.shiftKey && event.key === "Backspace")
    return { kind: "input", data: "\u0015" };
  if (cmdOnly && !event.shiftKey && event.key === "ArrowLeft")
    return { kind: "input", data: "\u0001" };
  if (cmdOnly && !event.shiftKey && event.key === "ArrowRight")
    return { kind: "input", data: "\u0005" };

  if (event.shiftKey && !event.metaKey && !event.ctrlKey && !event.altKey) {
    if (event.key === "PageUp") return { kind: "scroll", where: "page-up" };
    if (event.key === "PageDown") return { kind: "scroll", where: "page-down" };
  }
  if (cmdOnly && !event.shiftKey && event.key === "Home")
    return { kind: "scroll", where: "top" };
  if (cmdOnly && !event.shiftKey && event.key === "End")
    return { kind: "scroll", where: "bottom" };

  return PASS;
};
