import { describe, expect, test } from "bun:test";

import { KIT_DESCRIBER } from "../../../packages/kit/src/index";
import { VISUAL_KIT_SKILL } from "../../../toolkits/board/visual-kit";
import type { TrialRecord } from "./grade";
import { activeScenarios, EVAL_SCENARIOS } from "./scenarios";
import { visual } from "./suite";

const WAYS = ["natural", "named", "noisy"] as const;
const [arm] = visual.arms({});
const groupOf = (s: { id: string }) => visual.plan(s, arm!).group;
const asked = (way: string) =>
  activeScenarios.find((s) => s.id === "explain-" + way)!;

describe("one request asked plainly, by skill name and beside a distraction", () => {
  test("only the wording around the request differs, and only one names the skill", () => {
    const [natural, named, noisy] = WAYS.map(
      (way) => visual.plan(asked(way), arm!).launch,
    );
    const request = natural!.prompts[0]!;
    expect(natural!.prompts).toHaveLength(1);
    expect(named!.prompts).toEqual([
      `${request} Use the ${VISUAL_KIT_SKILL.name} skill.`,
    ]);
    expect(noisy!.prompts).toHaveLength(1);
    expect(noisy!.prompts[0]).toEndWith(" " + request);
    for (const launch of [natural!, noisy!])
      expect(launch.brief + launch.prompts.join(" ")).not.toMatch(
        /visual-kit|skill/i,
      );
    for (const launch of [named!, noisy!])
      expect(launch.brief).toBe(natural!.brief);
  });

  test("each is scored in a group of its own, so neither diagnostic counts in the natural score", () => {
    for (const way of WAYS)
      expect(
        visual.scenarios.filter((s) => groupOf(s) === way).map((s) => s.id),
      ).toEqual(["explain-" + way]);
  });

  test("the same answer earns the same grade however it was asked", () => {
    const statements = [
      'root = Diagram("From order to customer", "flow", [counter, proof, press, cut, out, e1, e2, e3, e4, p1])',
      'counter = Node("counter", "Counter and website", [], "", "same")',
      'proof = Node("proof", "Proofing desk", ["checks the file"], "", "same")',
      'press = Node("press", "Two presses", ["35 jobs an hour"], "", "same")',
      'cut = Node("cut", "Cutter", ["20 jobs an hour"], ["backs up", "warn"], "same")',
      'out = Node("out", "Pickup or van", [], "", "same")',
      'e1 = Edge("counter", "proof", "order", "solid", "", "same")',
      'e2 = Edge("proof", "press", "approved", "solid", "", "same")',
      'e3 = Edge("press", "cut", "sheets", "solid", "", "same")',
      'e4 = Edge("cut", "out", "finished", "solid", "", "same")',
      'p1 = Pin("cut", "1", "The presses outrun it by 15 jobs an hour.", "warn")',
    ].join("\n");
    const title = "From order to customer";
    const note = KIT_DESCRIBER.prepareNote(
      "order",
      "order__",
      title,
      statements,
    );
    if (note.kind === "refused") throw new Error(note.reasons.join("\n"));
    const drawn = {
      attempts: [
        { name: "order", title, statements, accepted: true, reasons: [] },
      ],
      finalBoardText: [
        'root = Stack("stack", [order])',
        note.card,
        note.helpers,
      ].join("\n"),
      chatReply: "Jobs pile up at the cutter. The route is on the board.",
    };
    const toldInChat = {
      attempts: [],
      finalBoardText: "",
      chatReply: "Jobs pile up at the cutter.",
    };
    const passes = (way: string, answer: typeof drawn | typeof toldInChat) => {
      const scenario = asked(way);
      const record: TrialRecord = {
        ...answer,
        scenario,
        openedSkill: false,
        calledKit: false,
      };
      return visual.grade(scenario, record, "v2").passed;
    };
    for (const way of WAYS) {
      expect(passes(way, drawn)).toBe(true);
      expect(passes(way, toldInChat)).toBe(false);
    }
  });

  test("the frozen release list has none of them, so its saved scores replay as they were", () => {
    const ways: readonly string[] = WAYS;
    expect(
      EVAL_SCENARIOS.filter(
        (s) => s.id.startsWith("explain-") || ways.includes(groupOf(s)),
      ),
    ).toEqual([]);
  });
});
