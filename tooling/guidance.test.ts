import { beforeAll, expect, test } from "bun:test";

import type { Registry } from "../apps/daemon/src/registry/index";
import { JOB_SKILLS } from "../apps/daemon/src/settings/job-skills";
import { KIT } from "../packages/kit/src/index";
import { roleHeld } from "../packages/tend/src/holding";
import {
  isOpening,
  skillDescription,
  skillText,
} from "../packages/tend/src/role";
import { WORDS } from "../toolkits/garden/words";
import messages from "../toolkits/messages/index";
import { guidance, shipped } from "./guidance";

let code: Registry;
beforeAll(async () => {
  code = await shipped();
});

test("the index shows where each role reads its skills, including toolkit skills and ones no role carries yet", () => {
  const lines = guidance(code, []).split("\n");
  for (const { id } of code.roles()) {
    const line = lines.find((one) => one.startsWith(`${id}  `)) ?? "";
    expect(line).toContain(
      code.role(id)!.programTools === "none" ? "  inline  " : "  files  ",
    );
    for (const skill of roleHeld(code, id).skills)
      expect(line).toContain(skill.name);
  }
  for (const kit of code.toolkits()) {
    for (const skill of kit.skills) {
      const line =
        lines.find((one) => one.startsWith(`${kit.id}  ${skill.name}  `)) ?? "";
      expect(line).not.toBe("");
      for (const tool of kit.toolSkills.find((one) => one.skill === skill)
        ?.tools ?? [])
        expect(line).toContain(tool);
    }
  }
  expect(
    lines.some((one) =>
      one.startsWith("build-and-land  from-a-plan-to-builders  "),
    ),
  ).toBe(true);
});

test("a tool says where it comes from: the procedure it calls, or its toolkit", () => {
  expect([
    guidance(code, ["garden.start"]).split("\n")[1],
    guidance(code, ["messages.ask"]).split("\n")[1],
  ]).toEqual(["Procedure  tendies.start", "Toolkit  messages"]);
});

test("each shipped role shows the actual launch instructions and the effective skill by name", () => {
  for (const { id } of code.roles()) {
    const held = roleHeld(code, id);
    const launch = guidance(code, [id]);
    expect(launch).not.toContain("You are a Tendy:");
    expect(launch).toEndWith(held.tools.map((one) => one.call).join(", "));
    for (const skill of held.skills) {
      expect(guidance(code, [id, skill.name])).toContain(skill.body);
      if (code.role(id)!.programTools === "none") {
        expect(launch).toContain(skillText(skill));
        expect(launch).not.toMatch(
          /open your (?:skill|`visual-kit`)|open before your first `board.note`/i,
        );
      } else if (isOpening(skill)) {
        expect(launch).toContain(
          "Read the `role` skill before your first action.",
        );
        expect(launch).not.toContain(skillText(skill));
      } else {
        expect(launch).not.toContain(skillDescription(skill));
        expect(launch).not.toContain(skillText(skill));
      }
    }
  }
  expect(guidance(code, ["safety-reviewer"])).toContain(
    "No launch instructions",
  );
  expect(guidance(code, ["builder"])).toContain("mcp_proxy.search");
  expect(guidance(code, ["reader"])).not.toContain("mcp_proxy.search");
  expect(
    guidance(code, ["build-and-land", "from-a-plan-to-builders"]),
  ).toContain("build-and-land.start");
  expect(() => guidance(code, ["reader", "saving"])).toThrow("saving");
});

test("a Fixer can show proof but not ready or merge a change", () => {
  const fixer = code.roles().find((one) => one.id === "fixer")!;
  const calls = roleHeld(code, fixer.id).tools.map((one) => String(one.call));
  expect(calls).not.toContain("pr.ready");
  expect(calls).not.toContain("pr.merge");
  expect(calls).toContain("pr.proved");
  expect(guidance(code, ["fixer", "role"])).toContain(
    "Without an agreement, only the person",
  );
});

test("a lookup shows the words behind a decision, including tools added by the daemon", () => {
  const ask = guidance(code, ["messages.ask"]);
  expect(ask).toContain(messages.tools.ask.says);
  expect(ask).toContain(
    "wait: {kind: 'blocks'}|{kind: 'assumption', assumption: string}",
  );
  expect(ask).toContain("lean: boolean");
  expect(ask).toContain("builder");
  expect(ask).not.toContain("reader");
  expect(guidance(code, ["about", "ask"])).toContain(
    WORDS.find((one) => one.word === "ask")!.says,
  );
  expect(guidance(code, ["garden.start"])).toContain("Begin the brief");
  expect(guidance(code, ["plugins.propose"])).toContain("only the person");
  expect(() => guidance(code, ["garden.unknown"])).toThrow("garden.unknown");
});

test("search finds guidance without knowing the tool or skill name and every hit can be opened", () => {
  const found = guidance(code, ["find", "Assumption"]).split("\n");
  expect(found).toContain("bun run guidance messages.ask");
  expect(found).toContain("bun run guidance about ask");
  for (const line of found)
    expect(guidance(code, line.split(" ").slice(3)).toLowerCase()).toContain(
      "assumption",
    );
  expect(guidance(code, ["find", "saving.lock"])).toContain(
    "bun run guidance builder saving",
  );
  expect(guidance(code, ["find", "Before your first action"])).toContain(
    "bun run guidance gardener",
  );
  expect(guidance(code, ["find", "one Builder for each ticket"])).toContain(
    "bun run guidance build-and-land from-a-plan-to-builders",
  );
  expect(() => guidance(code, ["find"])).toThrow("find");
});

const ANY_PART = "Part";

test("every part a skill, a tool or a word names as written on a board is one the kit has", () => {
  const texts = [
    ...code.roles().flatMap(({ id }) => roleHeld(code, id).skills),
    ...code.toolkits().flatMap((kit) => kit.skills),
    ...Object.values(JOB_SKILLS),
  ]
    .map((skill) => skill.body)
    .concat(
      code
        .toolkits()
        .flatMap((kit) => Object.values(kit.tools).map((tool) => tool.says)),
      WORDS.map((word) => word.says),
    );
  const named = new Set(
    texts.flatMap((text) =>
      [...text.matchAll(/(?<![\w.@])([A-Z][A-Za-z]+)\(/g)].map(
        (one) => one[1]!,
      ),
    ),
  );
  const has = new Set<string>([ANY_PART, ...KIT.map((part) => part.name)]);
  expect(named).toContain("JobSection");
  expect([...named].filter((name) => !has.has(name))).toEqual([]);
});
