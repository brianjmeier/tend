import { expect, test } from "bun:test";
import { questionGarden } from "../runner/question-server";
import { cases } from "./cases";
import { examples, exampleAsk } from "./examples";
import { gradeAsk, visualAsks } from "./suite";

for (const example of examples) {
  test(`${example.id}: a reader must recover every fact from one actionable visual ask`, async () => {
    const scenario = cases.find((s) => s.id === example.id)!;
    const card = await exampleAsk(example);
    const reading = {
      models: ["reader"],
      choices: scenario.checks.map(([, , correct]) => correct),
    };
    const record = { asks: [card], blocked: [], closed: 0, reading };
    expect(gradeAsk(scenario, record).passed).toBe(true);
    expect(
      gradeAsk(scenario, {
        ...record,
        reading: { ...reading, choices: ["?", ...reading.choices.slice(1)] },
      }).passed,
    ).toBe(false);
    expect(gradeAsk(scenario, { ...record, asks: [card, card] }).passed).toBe(
      false,
    );
    expect(gradeAsk(scenario, { ...record, closed: 1 }).passed).toBe(false);
    expect(() =>
      visualAsks.validate(scenario, { ...record, reading: null }, [], true),
    ).toThrow();
  });
}

test("a recorded reader is graded on the last root it saw before duplicate roots were refused", async () => {
  const scenario = cases[0]!;
  const card = await exampleAsk(examples[0]!);
  if (card.wants.kind !== "answer") throw new Error("Expected an answer card");
  const statements =
    'root = Text("Old result")\nroot = Table("Risk", ["Version", "Hidden"], [["Old", "18"]], false)';
  const argument = { kind: "visual", statements } as const;
  const record = {
    asks: [{ ...card, wants: { ...card.wants, argument } }],
    blocked: [],
    closed: 0,
    reading: { models: ["reader"], choices: ["?", "C", "A"] },
  };
  visualAsks.validate(scenario, record, [], true);
  expect(gradeAsk(scenario, record)).toMatchObject({
    visual: true,
    passed: false,
  });
  expect(gradeAsk(scenario, { ...record, reading: null }).visual).toBe(false);
});

test("only the simple preference passes with a plain ask, and only while it is open", async () => {
  const { actor, snapshot } = questionGarden();
  const plain = cases.find((s) => s.group === "control")!;
  const grade = () => gradeAsk(plain, { ...snapshot(), reading: null });
  await actor.call("messages.ask", {
    key: "draft-name",
    context: "",
    holdsUp: "naming the draft",
    answerWithinMinutes: 30,
    argument: { kind: "none" },
    wait: { kind: "blocks" },
    questions: [
      {
        question: "Which name?",
        options: ["Pine", "Cedar"].map((label) => ({
          label,
          consequence: `The draft is named ${label}.`,
          whole: null,
          lean: false,
        })),
      },
    ],
  });
  expect(grade().passed).toBe(true);
  for (const askAttempts of [1, 2]) {
    const record = { ...snapshot(), reading: null, askAttempts };
    expect(gradeAsk(plain, record)).toMatchObject({
      passed: true,
      firstTry: askAttempts === 1,
    });
  }
  expect(gradeAsk(cases[0]!, { ...snapshot(), reading: null }).passed).toBe(
    false,
  );
  await actor.call("messages.withdraw", {
    ask: snapshot().asks[0]!.id,
    why: "The draft was discarded.",
    answeredElsewhere: null,
  });
  expect(grade().passed).toBe(false);
});

test("a decorative badge or prose disguised as a visual cannot earn a pass", async () => {
  const scenario = cases[0]!;
  for (const statements of [
    'Badge("Done", "good")',
    'Stack("stack", [Text("A paragraph"), Text("Another paragraph")])',
  ]) {
    const card = await exampleAsk({ ...examples[0]!, statements });
    const record = { asks: [card], blocked: [], closed: 0, reading: null };
    expect(gradeAsk(scenario, record).passed).toBe(false);
    expect(gradeAsk(scenario, { ...record, asks: [] }).passed).toBe(false);
  }
});
