import { expect, test } from "bun:test";

import { callerOf, defineRole, type Json } from "tend";
import { garden } from "tend/testing";

import { questionsOf } from "../../packages/protocol/src/index";
import readerRole from "../../roles/reader/index";
import { doneOf } from "../pr/fixtures";
import { answeredTwice } from "../reading/fixtures";
import reading, { KEPT_NOTHING } from "../reading/index";
import type { Transcript } from "./fireflies";
import { meetingsWith } from "./index";
import { LOOK_MS } from "./look";

const KEEPER = defineRole({
  id: "keeper",
  tools: [],
  listens: [],
  skills: [],
  settings: [],
  secrets: [],
  board: "meetings.board",
  helpers: [],
  carries: [],
  worksIn: { kind: "folder" },
  programTools: "all",
  palette: "role-1",
  offeredFirst: false,
});

const meetingOn = (date: number): Transcript => ({
  id: "m-1",
  title: "Kettle catch-up",
  date,
  attendees: ["Sam", "Robin"],
  overview: "The kettle.",
  actions: "",
  link: null,
  said: Array.from({ length: 45 }, (_, at) => ({
    speaker: at % 2 === 0 ? "Sam" : "Robin",
    words: `We talked about the kettle, point ${at + 1}.`,
  })),
});

const VERDICTS: Json = [
  {
    section: 1,
    to: { kind: "new" },
    kind: "plan-change",
    reason: " The kettle is work of its own. ",
  },
];

test("verdicts meetings.sorted kept in a call that ended before reading saved it are answered again the same way: it answers kept, changing nothing, and the person is asked once", async () => {
  const held: Transcript[] = [];
  const meetings = meetingsWith(() => ({
    list: async () => ({
      kind: "value",
      value: { meetings: held, cut: false, unowned: 0 },
    }),
    read: async () => ({ kind: "value", value: held[0]! }),
    recordedFor: async () => ({ kind: "value", value: "owner" }),
  }));
  const g = garden({
    toolkits: [meetings, reading],
    roles: [KEEPER, readerRole],
  });
  held.push(meetingOn(g.world.clock.now() - 60 * 60_000));
  const keeper = g.wear("keeper");
  expect(g.carry(callerOf(keeper)!, "keeper", "meetings").kind).toBe("done");
  const look = async (): Promise<void> => {
    await g.advance(LOOK_MS);
    await g.acted();
  };
  await look();
  const reader = g.tendOf(
    g.record().starts.find((one) => one.role === "reader")!.tendy,
  );
  await reader.call("reading.waiting", {});
  const { first, again, received } = await answeredTwice(
    g,
    meetings,
    "sorted",
    () =>
      reader.call("reading.answer", {
        answers: [{ item: "m-1", answer: { verdicts: VERDICTS } }],
      }),
  );
  await look();
  await look();
  const outcomes = [{ kind: "kept", item: "m-1" }];
  expect([
    first.kind === "refused" ? first.refusal.why : first.kind,
    received,
    doneOf(again),
    g
      .record()
      .asks.map((one) =>
        questionsOf(one)[0]?.question.startsWith("Where does section 1 "),
      ),
  ]).toEqual([
    KEPT_NOTHING,
    [
      { outcomes, changed: true },
      { outcomes, changed: false },
    ],
    { answered: outcomes, waiting: 0 },
    [true],
  ]);
});
