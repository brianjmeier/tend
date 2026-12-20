import { describe, expect, test } from "bun:test";

import { refusal, waits } from "../../../packages/client/src/index";
import { done, type Answer } from "../../../packages/protocol/src/index";
import { noticeOf, outcomeOf, toldOf } from "./outcome";

const DONE: Answer = { kind: "done", done: done("said", true) };

const QUEUED: Answer = {
  kind: "queued",
  condition: {
    waitsFor: "Thistle's turn running now to end",
    on: { kind: "delivery" },
  },
};

const REFUSED: Answer = {
  kind: "refused",
  refusal: { kind: { kind: "gone" }, why: "Thistle has ended" },
};

describe("what a call answered, read in one place", () => {
  test("an answer is the procedure's answer, untouched, whatever it says", () => {
    expect([
      outcomeOf(DONE),
      outcomeOf(QUEUED),
      outcomeOf(REFUSED),
      outcomeOf([1, 2]),
    ]).toEqual([
      { kind: "answer", answer: DONE },
      { kind: "answer", answer: QUEUED },
      { kind: "answer", answer: REFUSED },
      { kind: "answer", answer: [1, 2] },
    ]);
  });

  test("a refusal is its words", () => {
    expect(outcomeOf(refusal("invalid", "words must not be empty"))).toEqual({
      kind: "refused",
      cause: "invalid",
      why: "words must not be empty",
    });
  });

  test("a call that waits says in words that it waits for the link to its machine", () => {
    expect(outcomeOf(waits("call-7", "devbox"))).toEqual({
      kind: "waits",
      call: "call-7",
      machine: "devbox",
      waitsFor: "the link to devbox",
      why: "It waits for the link to devbox.",
    });
  });

  test("a notice is a refusal's words, an answer's refusal, an answer that is queued or a call that waits, and nothing for one that is done", () => {
    expect([
      noticeOf(refusal("invalid", "words must not be empty")),
      noticeOf(REFUSED),
      noticeOf(QUEUED),
      noticeOf(waits("call-7", "devbox")),
      noticeOf(DONE),
    ]).toEqual([
      "words must not be empty",
      "Thistle has ended",
      "It waits for Thistle's turn running now to end.",
      "It waits for the link to devbox.",
      null,
    ]);
  });

  test("told in the shell: a call that waits informs, naming what waits and the link; a refusal, an answer's refusal and a queued answer stay errors; done says nothing", () => {
    expect([
      toldOf(waits("call-7", "devbox"), "Rename Thistle"),
      toldOf(refusal("invalid", "words must not be empty"), "Rename Thistle"),
      toldOf(REFUSED, "Rename Thistle"),
      toldOf(QUEUED, "Rename Thistle"),
      toldOf(DONE, "Rename Thistle"),
    ]).toEqual([
      { words: "Rename Thistle waits for the link to devbox.", tone: "info" },
      { words: "words must not be empty", tone: "error" },
      { words: "Thistle has ended", tone: "error" },
      {
        words: "It waits for Thistle's turn running now to end.",
        tone: "error",
      },
      null,
    ]);
  });
});

describe("a call the phone's door refuses", () => {
  test("reads as one plain sentence, not the door's words", () => {
    const refused = refusal(
      "unauthorized",
      "palette.history is not one a phone may call",
    );
    expect([outcomeOf(refused), noticeOf(refused)]).toEqual([
      {
        kind: "refused",
        cause: "unauthorized",
        why: "This is done on the computer.",
      },
      "This is done on the computer.",
    ]);
  });
});
