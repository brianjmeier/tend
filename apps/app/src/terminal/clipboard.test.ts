import { describe, expect, test } from "bun:test";

import {
  decodeOsc52,
  terminalKeyAction,
  type TerminalKeyEvent,
} from "./clipboard";

const key = (overrides: Partial<TerminalKeyEvent>): TerminalKeyEvent => ({
  type: "keydown",
  key: "",
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  preventDefault: () => {},
  ...overrides,
});

describe("terminal clipboard & shortcuts", () => {
  test("decodes valid OSC 52 UTF-8 payloads and refuses clipboard read queries or bad base64", () => {
    expect(decodeOsc52("c;aGVsbG8g8J+Mvw==")).toBe("hello 🌿");
    expect(decodeOsc52(";d29ybGQ=")).toBe("world");
    expect(decodeOsc52("c;?")).toBeNull();
    expect(decodeOsc52("c;")).toBeNull();
    expect(decodeOsc52("no-semicolon")).toBeNull();
    expect(decodeOsc52("c;not!base64")).toBeNull();
  });

  test("maps Cmd+C, Ctrl+Shift+C, and selected Ctrl+C to copy while leaving bare Ctrl+C as interrupt", () => {
    expect(terminalKeyAction(key({ key: "c", metaKey: true }), true)).toEqual({
      kind: "copy",
    });
    expect(terminalKeyAction(key({ key: "c", metaKey: true }), false)).toEqual({
      kind: "ignore",
    });
    expect(
      terminalKeyAction(key({ key: "C", ctrlKey: true, shiftKey: true }), true),
    ).toEqual({ kind: "copy" });
    expect(terminalKeyAction(key({ key: "c", ctrlKey: true }), true)).toEqual({
      kind: "copy",
    });
    expect(terminalKeyAction(key({ key: "c", ctrlKey: true }), false)).toEqual({
      kind: "pass",
    });
  });

  test("releasing Ctrl+C leaves the selection alone", () => {
    expect(
      terminalKeyAction(key({ type: "keyup", key: "c", ctrlKey: true }), true),
    ).toEqual({ kind: "pass" });
  });

  test("maps paste, select-all, find, clear, font zoom, macOS line editing, and scroll shortcuts", () => {
    expect(terminalKeyAction(key({ key: "v", metaKey: true }), false)).toEqual({
      kind: "native-paste",
    });
    expect(
      terminalKeyAction(
        key({ key: "V", ctrlKey: true, shiftKey: true }),
        false,
      ),
    ).toEqual({ kind: "clipboard-paste" });
    expect(terminalKeyAction(key({ key: "a", metaKey: true }), false)).toEqual({
      kind: "select-all",
    });
    expect(terminalKeyAction(key({ key: "f", metaKey: true }), false)).toEqual({
      kind: "find",
    });
    expect(
      terminalKeyAction(
        key({ key: "F", ctrlKey: true, shiftKey: true }),
        false,
      ),
    ).toEqual({ kind: "find" });
    expect(terminalKeyAction(key({ key: "k", metaKey: true }), false)).toEqual({
      kind: "clear",
    });
    expect(terminalKeyAction(key({ key: "+", metaKey: true }), false)).toEqual({
      kind: "font",
      key: "+",
    });
    expect(
      terminalKeyAction(key({ key: "Backspace", metaKey: true }), false),
    ).toEqual({ kind: "input", data: "\u0015" });
    expect(
      terminalKeyAction(key({ key: "ArrowLeft", metaKey: true }), false),
    ).toEqual({ kind: "input", data: "\u0001" });
    expect(
      terminalKeyAction(key({ key: "ArrowRight", metaKey: true }), false),
    ).toEqual({ kind: "input", data: "\u0005" });
    expect(
      terminalKeyAction(key({ key: "PageUp", shiftKey: true }), false),
    ).toEqual({ kind: "scroll", where: "page-up" });
    expect(
      terminalKeyAction(key({ key: "End", metaKey: true }), false),
    ).toEqual({ kind: "scroll", where: "bottom" });
  });
});
