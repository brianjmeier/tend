import "../../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render, within } from "@testing-library/react";

import {
  longMessageFile,
  type FileFacts,
} from "../../../../packages/protocol/src/index";
import { WordsContext, type Words } from "./markdown";
import { PersonWords, type Carried, type SlotShown } from "./rows";
import { NO_TENDY_REFS } from "./tendy-refs";
import type { Caption } from "./turns";

afterEach(cleanup);

const WORDS: Words = {
  open: () => {},
  copy: async () => {},
  file: async () => ({ kind: "opened" }),
  notice: () => {},
  tendies: NO_TENDY_REFS,
  machine: null,
};

const AGENDA: FileFacts = {
  name: "Team agenda.pdf",
  mimeType: "application/pdf",
  sizeBytes: 512 * 1024,
};
const PLAN: FileFacts = {
  name: "Floor plan.png",
  mimeType: "image/png",
  sizeBytes: 2.1 * 1024 * 1024,
};

const onItsWay = (
  file: FileFacts,
  part: number,
  stalled: { readonly why: string; readonly words: string } | null,
): SlotShown => ({
  ...file,
  key: file.name,
  state: { kind: "attaching", part, stalled },
});
const attached = (file: FileFacts): SlotShown => ({
  ...file,
  key: file.name,
  state: { kind: "attached" },
});
const slots = (...held: readonly SlotShown[]): Carried => ({
  kind: "slots",
  slots: held,
});

const nothing = () => {};
const SENDING: Caption = { kind: "sending" };
const ATTACHING: Caption = { kind: "attaching", onTakeBack: nothing };
const DOWN = {
  why: "The computer is not answering",
  words: "Waiting for the connection to devbox",
};
const RETRYING: Caption = {
  kind: "retrying",
  holdup: DOWN,
  onTakeBack: nothing,
};
const PAUSED: Caption = {
  kind: "paused",
  onResume: nothing,
  onTakeBack: nothing,
};
const notDelivered = (unconfirmed: boolean): Caption => ({
  kind: "failed",
  why: "The link to devbox closed.",
  unconfirmed,
  onRetry: nothing,
  onTakeBack: nothing,
  onDelete: null,
});

const sent = (words: string, carried: Carried, caption: Caption) =>
  render(
    <WordsContext.Provider value={WORDS}>
      <PersonWords
        words={words}
        caption={caption}
        carried={carried}
        pointed={[]}
        edit={null}
      />
    </WordsContext.Provider>,
  ).container;

const filesIn = (root: HTMLElement) =>
  [...root.querySelectorAll("[data-file]")].map((one) => [
    one.getAttribute("data-file"),
    one.textContent,
  ]);
const pressesIn = (root: HTMLElement) =>
  within(root)
    .queryAllByRole("button")
    .map((one) => one.textContent);
const loads = (root: HTMLElement) =>
  root.querySelector("[data-loader]") !== null;

describe("a sent file says how it stands", () => {
  test.each([
    [
      "on its way",
      slots(onItsWay(AGENDA, 50, null)),
      ATTACHING,
      [["going", "Team agenda.pdf50% of 512 KB"]],
      ["Take back"],
    ],
    [
      "held up by the connection to a machine",
      slots(onItsWay(AGENDA, 50, DOWN)),
      RETRYING,
      [["waits", "Team agenda.pdfWaiting for the connection to devbox"]],
      ["Take back"],
    ],
    [
      "paused",
      slots(onItsWay(AGENDA, 50, DOWN)),
      PAUSED,
      [["paused", "Team agenda.pdfPaused at 50%"]],
      ["Resume", "Take back"],
    ],
    [
      "one of several still on its way",
      slots(attached(AGENDA), onItsWay(PLAN, 20, null)),
      ATTACHING,
      [
        ["here", "Team agenda.pdf512 KB"],
        ["going", "Floor plan.png20% of 2.1 MB"],
      ],
      ["Take back"],
    ],
    [
      "not delivered",
      slots(attached(AGENDA), onItsWay(PLAN, 20, null)),
      notDelivered(false),
      [
        ["failed", "Team agenda.pdfNot delivered"],
        ["failed", "Floor plan.pngNot delivered"],
      ],
      ["Retry", "Take back"],
    ],
    [
      "maybe delivered",
      slots(attached(AGENDA)),
      notDelivered(true),
      [["failed", "Team agenda.pdfDelivery unconfirmed"]],
      ["Retry", "Take back"],
    ],
  ] as const)("%s", (_, carried, caption, files, presses) => {
    const root = sent("Can you check this?", carried, caption);
    expect(filesIn(root)).toEqual(files.map((one) => [...one]));
    expect(pressesIn(root)).toEqual([...presses]);
    expect(loads(root)).toBe(false);
  });

  test("a screen reader hears whose progress it is, how far it is, and why it waits", () => {
    const root = sent("", slots(onItsWay(AGENDA, 50, DOWN)), RETRYING);
    const ring = within(root).getByRole("progressbar", {
      name: "Sending Team agenda.pdf",
    });
    const waits = within(root).getByRole("status");
    expect([
      ring.getAttribute("aria-valuenow"),
      ring.getAttribute("aria-valuetext"),
      waits.textContent,
      waits.getAttribute("title"),
    ]).toEqual(["50", DOWN.words, DOWN.words, DOWN.why]);
  });

  test("an arrived file is drawn the same before and after its message is sent", () => {
    const drawn = (carried: Carried, caption: Caption) =>
      sent("", carried, caption).querySelector("[data-carried-files]")
        ?.outerHTML;
    const before = drawn(slots(attached(AGENDA), attached(PLAN)), SENDING);
    expect(before).toBeDefined();
    expect(before).toBe(
      drawn({ kind: "sent", files: [AGENDA, PLAN] }, { kind: "none" }),
    );
  });
});

describe("a message no file speaks for", () => {
  test("shows Tend's loader while it is sent, and nothing once it is", () => {
    expect(loads(sent("hello", slots(), SENDING))).toBe(true);
    expect(loads(sent("hello", slots(attached(AGENDA)), SENDING))).toBe(true);
    expect(loads(sent("hello", slots(), { kind: "none" }))).toBe(false);
  });

  test("shows the loader beside what it waits for, with why and Take back", () => {
    for (const carried of [slots(), slots(attached(AGENDA))]) {
      const root = sent("hello", carried, RETRYING);
      const mark = within(root).getByRole("status", { name: "Sending" });
      expect([
        loads(mark),
        mark.getAttribute("title"),
        within(root).getByText(DOWN.words) !== null,
        pressesIn(root),
      ]).toEqual([true, DOWN.why, true, ["Take back"]]);
      cleanup();
    }
  });

  test("a long message, whose own file is hidden, still shows that it is on its way or not delivered", () => {
    const file = longMessageFile("x", "abc");
    const carried = slots(
      onItsWay(
        { name: file.name, mimeType: "text/plain", sizeBytes: 9 },
        10,
        null,
      ),
    );
    const going = sent(file.words, carried, ATTACHING);
    expect([filesIn(going), loads(going)]).toEqual([[], true]);
    cleanup();
    const failed = sent(file.words, carried, notDelivered(false));
    expect(filesIn(failed)).toEqual([]);
    expect(within(failed).getByRole("status").textContent).toBe(
      "Not delivered",
    );
  });
});
