import { describe, expect, test } from "bun:test";

import { decodeWith } from "./decode";
import {
  errand,
  LINK_MOST,
  linkRefusal,
  PHONE_SIGHT_MOST,
  PHONE_WORDS_MOST,
  phoneSaying,
} from "./phone-agent";

const taken = (value: unknown): boolean =>
  decodeWith(errand, value).kind === "decoded";

describe("what a Tendy may ask of the person's phone", () => {
  test("a link is a whole web address: no other scheme, no name or password in it, no space, and no longer than the bound", () => {
    const at = (length: number): string =>
      `https://example.com/${"a".repeat(length - "https://example.com/".length)}`;
    expect(
      [
        "https://example.com/report?id=3#top",
        "http://192.168.0.4:5299/",
        at(LINK_MOST),
      ].map(linkRefusal),
    ).toEqual([null, null, null]);
    expect(
      [
        "example.com",
        "javascript:alert(1)",
        "intent://scan/#Intent;scheme=zxing;end",
        "tel:+5491100000000",
        "file:///sdcard/notes.txt",
        "tend://pair?code=ABCD2345",
        "https://bank.example@evil.example/",
        "https://user:secret@example.com/",
        "https://example.com/a b",
        "https://example.com/\u202Egnp.exe",
        at(LINK_MOST + 1),
      ].map((url) => linkRefusal(url) === null),
    ).toEqual(Array.from({ length: 11 }, () => false));
  });

  test("a message goes to one number or one address, or to nobody yet, and an address carries no more fields", () => {
    const message = (to: unknown, text = "On my way") => ({
      kind: "message",
      to,
      text,
    });
    expect(
      [
        message(null),
        message("+54 9 11 5555-0000"),
        message("ana@example.com"),
      ].map(taken),
    ).toEqual([true, true, true]);
    expect(
      [
        message("Ana"),
        message("ana@example.com,eva@example.com"),
        message("ana@example.com?bcc=eva@example.com"),
        message("555&body=hi"),
        message(null, "  "),
        message(null, "a".repeat(PHONE_WORDS_MOST + 1)),
        message("\u202Emoc.elpmaxe@ana"),
        message("ana\u200B@example.com"),
        message("x%3Fbcc%3Dy@example.com"),
        message(null, "Pay \u202E01$\u202C now"),
        message("ana@example[com"),
        message("ana@example.com#x"),
        message("ana@example.com:80"),
        message("ana@xn--a"),
      ].map(taken),
    ).toEqual(Array.from({ length: 14 }, () => false));
    expect(
      taken(message(null, "See you \u{1F468}\u200D\u{1F469}\u200D\u{1F467}")),
    ).toBe(true);
  });

  test("an alarm is a time of day and a timer runs a second to a day", () => {
    const alarm = (hour: number, minute: number) => ({
      kind: "alarm",
      hour,
      minute,
      label: "Release",
    });
    const timer = (seconds: number) => ({ kind: "timer", seconds, label: "" });
    expect(
      [
        alarm(0, 0),
        alarm(23, 59),
        timer(1),
        timer(86_400),
        alarm(24, 0),
        alarm(7, 60),
        alarm(7.5, 0),
        timer(0),
        timer(86_401),
      ].map(taken),
    ).toEqual([true, true, true, true, false, false, false, false, false]);
  });
});

test("words said to the phone go with one app's screen or none, and neither runs past its bound", () => {
  const saying = (words: string, seen: unknown) =>
    decodeWith(phoneSaying, { id: "say-1", words, seen }).kind;
  const seen = (text: string) => ({ app: "Slack", text });
  expect([
    saying("Start a Builder", null),
    saying("What is this?", seen("a".repeat(PHONE_SIGHT_MOST))),
    saying("  ", null),
    saying("a".repeat(PHONE_WORDS_MOST + 1), null),
    saying("What is this?", seen("a".repeat(PHONE_SIGHT_MOST + 1))),
    saying("What is this?", { app: " ", text: "" }),
    saying("What is this?", { app: "Slack\u202E", text: "" }),
  ]).toEqual([
    "decoded",
    "decoded",
    "refused",
    "refused",
    "refused",
    "refused",
    "refused",
  ]);
});
