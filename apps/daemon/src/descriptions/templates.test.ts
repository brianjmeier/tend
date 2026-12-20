import { describe, expect, test } from "bun:test";

import { problemsIn } from "../../../../packages/kit/src/check";
import type { TendyId } from "../../../../packages/protocol/src/index";
import type { Role, Tend, Toolkit } from "../../../../packages/tend/src/index";
import builder from "../../../../roles/builder/index";
import fixer from "../../../../roles/fixer/index";
import gardener from "../../../../roles/gardener/index";
import reader from "../../../../roles/reader/index";
import reviewer from "../../../../roles/reviewer/index";
import safetyReviewer from "../../../../roles/safety-reviewer/index";
import board from "../../../../toolkits/board/index";
import pr from "../../../../toolkits/pr/index";
import { templatesDaemon } from "../runtime/test-support/bench";

const TOOLKITS: readonly Toolkit[] = [board, pr];

const startable = (role: Role): Role => ({
  ...role,
  tools: [],
  helpers: [],
  worksIn: { kind: "folder" },
});

const ROLES: readonly Role[] = [
  gardener,
  builder,
  fixer,
  reader,
  reviewer,
  safetyReviewer,
].map(startable);

const tendyOf = (tend: Tend): TendyId => {
  if (tend.caller.who.kind !== "tendy") throw new Error("no Tendy was worn");
  return tend.caller.who.tendy;
};

describe("a garden whose Tendy has written no description is handed its role's template", () => {
  test("Home shows Home's, a Gardener in it a lead's, each worker role the garden's, and a Fixer the garden's without the Databases its pull-request board no longer holds, each with no problems", async () => {
    const b = await templatesDaemon(TOOLKITS, ROLES);
    const shown = async (role: string) =>
      b.described(tendyOf(await b.wear(role)));
    const handed = [
      await shown("gardener"),
      await shown("builder"),
      await shown("reader"),
      await shown("reviewer"),
      await shown("safety-reviewer"),
      await shown("fixer"),
    ];
    const home = await b.described(b.home);
    const texts = [home, ...handed].map((one) =>
      one.kind === "described" ? one.text : null,
    );
    const pullRequest = board.templates
      .garden!.replace(
        'details = More("Details", "list", [databases])',
        'details = More("Details", "list", [])',
      )
      .replace('databases = Listed("databases")\n', "");
    expect(texts).toEqual([
      board.templates.home!,
      board.templates.lead!,
      board.templates.garden!,
      board.templates.garden!,
      board.templates.garden!,
      board.templates.garden!,
      pullRequest,
    ]);
    texts.forEach((text) => expect(problemsIn(text ?? "")).toEqual([]));
    expect(new Set(texts).size).toBe(4);
  });
  test("the board each role starts from, kept in a garden, chooses the template its Tendies there show", async () => {
    const b = await templatesDaemon(TOOLKITS, ROLES);
    const builder = await b.wear("builder");
    const before = await b.described(tendyOf(builder));
    const written = await b.startFrom(b.home, "builder", "board.lead");
    const after = await b.described(tendyOf(builder));
    const textOf = (one: typeof before): string | null =>
      one.kind === "described" ? one.text : null;
    expect([textOf(before), written.kind, textOf(after)]).toEqual([
      board.templates.garden!,
      "done",
      board.templates.lead!,
    ]);
  });
});
