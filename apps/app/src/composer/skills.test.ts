import { describe, expect, test } from "bun:test";

import type { ProgramCommand } from "../../../../packages/protocol/src/index";
import { skillsLineOf } from "./skills";

const command = (
  name: string,
  kind: ProgramCommand["kind"],
): ProgramCommand => ({ name, description: null, kind });

describe("the skills line at the foot of the / menu", () => {
  test("names the skills Tend handed and the program's own, by the program's name", () => {
    expect(
      skillsLineOf("pi", [
        command("reload", "command"),
        command("skill:gardening", "tendSkill"),
        command("skill:review", "ownSkill"),
        command("skill:tidy", "ownSkill"),
      ]),
    ).toBe(
      "Guidance this process registered from Tend: gardening; pi's own skills: review, tidy — registration only, not proof a model read or followed it.",
    );
  });

  test("says no Tend guidance is registered when only the program's own skills are", () => {
    expect(skillsLineOf("pi", [command("skill:review", "ownSkill")])).toBe(
      "No Tend-supplied guidance is registered; pi's own skills: review — registration only, not proof a model read or followed it.",
    );
  });

  test("says no skill guidance is registered when the program lists commands and no skills", () => {
    expect(skillsLineOf("pi", [command("reload", "command")])).toBe(
      "No skill guidance is registered in this process.",
    );
  });

  test("a program that does not say which of its commands are skills, or lists none, gets no line", () => {
    expect([
      skillsLineOf("claude-code", [
        command("compact", "unsaid"),
        command("review", "unsaid"),
      ]),
      skillsLineOf("pi", []),
    ]).toEqual([null, null]);
  });
});
