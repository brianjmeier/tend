import { describe, expect, test } from "bun:test";

import {
  CallId,
  RoleId,
  TendyId,
  ToolkitId,
  type Call,
} from "../../protocol/src/index";
import {
  OPEN_ASKS_OF_ITS_TENDY,
  openAsksOf,
  type OpenAsksRead,
} from "./open-asks";
import { personCaller, toolkitCaller, type Caller } from "./ports";

const FERN = TendyId.spelled("t-fern");
const MOSS = TendyId.spelled("t-moss");

const askOf = (
  id: string,
  from: TendyId,
  key: string | null,
  askedBy: Call["askedBy"],
): Call => ({
  id: CallId.spelled(id),
  from,
  askedBy,
  key,
  version: 1,
  changes: [],
  context: "Which shelf?",
  wants: {
    kind: "answer",
    questions: [],
    wait: { kind: "blocks" },
    holdsUp: null,
    overdue: false,
    argument: { kind: "none" },
    answerBy: "2026-01-05T10:00:00.000Z",
  },
  raisedAt: "2026-01-05T09:00:00.000Z",
});

const LOOK: Call = {
  ...askOf("ask-6", FERN, "shed", "tendy"),
  wants: { kind: "look", what: "The shed is built.", at: { kind: "none" } },
};

const OPEN: readonly Call[] = [
  askOf("ask-1", FERN, "shed", "tendy"),
  askOf("ask-2", MOSS, "moss", "tendy"),
  askOf("ask-3", FERN, null, "program"),
  askOf("ask-4", FERN, "safe", "safety"),
  askOf("ask-5", FERN, "lamp", "tendy"),
  LOOK,
  askOf("ask-7", FERN, "proposals", "proposal"),
  askOf("ask-8", MOSS, "proposals", "proposal"),
];

const FERNS: OpenAsksRead = {
  kind: "asks",
  asks: [
    { key: "shed", ask: CallId.spelled("ask-1") },
    { key: "lamp", ask: CallId.spelled("ask-5") },
    { key: "proposals", ask: CallId.spelled("ask-7") },
  ],
};

const fern: Caller = {
  kind: "tendy",
  who: { kind: "tendy", tendy: FERN },
  role: RoleId.spelled("keeper"),
  garden: FERN,
};

describe("openAsksOf decides, for the fake garden and the daemon alike, whose open asks a caller reads", () => {
  test("a Tendy reads its own keyed asks and the card its proposals wait on, in the order raised, with none of its program's, none raised in Safety's name, none of another Tendy and none of its looks, even under an ask's key", () => {
    expect(openAsksOf(fern, OPEN)).toEqual(FERNS);
  });

  test("a toolkit's own code, a published read and a listener alike, reads the asks of its garden's Tendy", () => {
    expect(openAsksOf(toolkitCaller(FERN), OPEN)).toEqual(FERNS);
  });

  test("the person and a supervisor read none, refused in words", () => {
    const supervisor: Caller = {
      kind: "supervisor",
      who: { kind: "tend" },
      toolkit: ToolkitId.spelled("watch"),
      owner: FERN,
      covers: "owner",
      role: null,
      garden: FERN,
    };
    expect([
      openAsksOf(personCaller(FERN), OPEN),
      openAsksOf(supervisor, OPEN),
    ]).toEqual([
      { kind: "refused", why: OPEN_ASKS_OF_ITS_TENDY },
      { kind: "refused", why: OPEN_ASKS_OF_ITS_TENDY },
    ]);
  });
});
