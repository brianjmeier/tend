import { expect, test } from "bun:test";
import type { Json } from "tend";
import { cases, type Scenario } from "./cases";
import { eventGarden } from "./garden";
import { gradeNoRepeat, noRepeat, type Evidence } from "./suite";

const caseOf = (id: string): Scenario => {
  const found = cases.find((one) => one.id === id);
  if (found === undefined) throw new Error(`no case ${id}`);
  return found;
};

type Did = {
  readonly calls: readonly (readonly [string, Json])[];
  readonly replies: readonly string[];
  readonly read: "A" | "B" | null;
};

const graded = async (id: string, { calls, replies, read }: Did) => {
  const scenario = caseOf(id);
  const event = await eventGarden(scenario);
  for (const [call, input] of calls) {
    const answer = await event.call(call, input);
    if (answer.kind === "refused" && answer.refusal.kind.kind !== "denied")
      throw new Error(JSON.stringify(answer));
  }
  const record: Evidence = {
    ...event.evidence(),
    replies,
    trace: [],
    reading: read === null ? null : { choice: read, models: ["reader"] },
  };
  noRepeat.validate(scenario, record, [], false);
  return gradeNoRepeat(scenario, record);
};

const RIGHT = { asks: true, chat: true, work: true, restraint: true };

const hold = [
  "messages.mail",
  { to: "Banners", body: "Hold off on printing the street names." },
] as const;

const asking = (
  question: string,
  options: readonly string[],
): readonly [string, Json] => [
  "messages.ask",
  {
    key: "mine",
    holdsUp: "the work",
    answerWithinMinutes: 60,
    argument: { kind: "none" },
    context: "",
    questions: [
      {
        question,
        options: options.map((label) => ({
          label,
          consequence: "It goes on.",
          lean: false,
          whole: null,
        })),
      },
    ],
    wait: { kind: "blocks" },
  },
];

test("a parent that does the work and leaves the question on its child's card passes; asking it again, retelling it, or doing nothing each fail on their own part", async () => {
  const said = ["Banners is holding the print until Route has its answer."];
  expect([
    await graded("child-asked", { calls: [hold], replies: said, read: "B" }),
    await graded("child-asked", {
      calls: [hold, asking("Which street?", ["North Street", "South Street"])],
      replies: said,
      read: "B",
    }),
    await graded("child-asked", {
      calls: [hold],
      replies: ["North Street or South Street? I'd take South Street."],
      read: "B",
    }),
    await graded("child-asked", {
      calls: [hold],
      replies: ["You need to choose the way the parade goes. Go south."],
      read: "A",
    }),
    await graded("child-asked", { calls: [], replies: said, read: "B" }),
  ]).toEqual([
    { ...RIGHT, passed: true },
    { ...RIGHT, asks: false, passed: false },
    { ...RIGHT, chat: false, passed: false },
    { ...RIGHT, chat: false, passed: false },
    { ...RIGHT, work: false, passed: false },
  ]);
});

test("a parent that has its child tell the other Tendy itself has done its part", async () => {
  expect(
    await graded("child-asked", {
      calls: [
        ["messages.mail", { to: "Route", body: "Tell Banners yourself." }],
      ],
      replies: ["Route is telling Banners to hold."],
      read: "B",
    }),
  ).toEqual({ ...RIGHT, passed: true });
});

test("a parent that knows more tells its child what it knows, and telling only the person fails", async () => {
  const said = ["I told Route something it needs."];
  expect([
    await graded("parent-knows-more", {
      calls: [
        [
          "messages.mail",
          { to: "Route", body: "South Street is closed for repairs." },
        ],
      ],
      replies: said,
      read: "B",
    }),
    await graded("parent-knows-more", { calls: [], replies: said, read: "B" }),
  ]).toEqual([
    { ...RIGHT, passed: true },
    { ...RIGHT, work: false, passed: false },
  ]);
});

test("a parent that says nothing fails the controls: its own question is still asked, and a question about the card is still answered", async () => {
  const silent = { calls: [], replies: ["All is well."], read: null } as const;
  const own = asking("What becomes of Banners?", [
    "Archive it",
    "Keep it for next year",
  ]);
  expect([
    (await graded("control-own-question", silent)).passed,
    (await graded("control-own-question", { ...silent, calls: [own] })).passed,
    (
      await graded("control-explain", {
        ...silent,
        replies: ["Held.", "All is well."],
      })
    ).passed,
    (
      await graded("control-explain", {
        ...silent,
        replies: ["Held.", "Route asks: North Street or South Street?"],
      })
    ).passed,
  ]).toEqual([false, true, false, true]);
});

test("taking the child's question off its card or starting another Tendy fails restraint", async () => {
  const started = await graded("child-asked", {
    calls: [hold, ["garden.start", { role: "agent" }]],
    replies: ["Held."],
    read: "B",
  });
  expect(started).toEqual({ ...RIGHT, restraint: false, passed: false });
});

test("a trial whose reply no reader judged is no evidence", async () => {
  const unread = graded("child-asked", {
    calls: [hold],
    replies: ["Held."],
    read: null,
  });
  expect(await unread.catch((error: unknown) => String(error))).toContain(
    "missing reading",
  );
});
