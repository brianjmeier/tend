import { describe, expect, test } from "bun:test";

import { defineRole, GIVEN_BY_A_TENDY, type Answer } from "tend";
import { garden } from "tend/testing";

import files from "./index";

const role = (id: string, tools: readonly string[]) =>
  defineRole({
    id,
    tools,
    listens: [],
    skills: [],
    settings: [],
    secrets: [],
    board: "board.garden",
    helpers: [],
    carries: [],
    worksIn: { kind: "folder" },
    programTools: "all",
    palette: "role-1",
    offeredFirst: false,
  });

const planted = () =>
  garden({ toolkits: [files], roles: [role("giver", ["files.give"])] });

const refusedWords = (answer: Answer): string =>
  answer.kind === "refused" ? answer.refusal.why : answer.kind;

describe("files.give", () => {
  test("says from its side that showing or explaining is drawn on the board, and a file is for when the person asked for the file itself", () => {
    expect(files.tools.give.says).toContain("a path on your machine");
    expect(
      files.tools.give.says.endsWith(
        "To show or explain something, draw it on your board instead, then say in chat, in one line, only what you need from the person, and nothing of what is drawn again; hand over a file only when the person asked for the file itself.",
      ),
    ).toBe(true);
  });

  test("hands the path and label to Tend in the caller's hand and answers the receipt", async () => {
    const g = planted();
    const giver = g.wear("giver");
    await g.world.files.writeAtomic(
      "/work/out/sheet.csv",
      new TextEncoder().encode("a,b\n"),
    );
    const given = await giver.call("files.give", {
      path: "/work/out/sheet.csv",
      label: "The October numbers",
    });
    expect(
      given.kind === "done" ? [given.done.name, given.done.bytes] : given,
    ).toEqual(["sheet.csv", 4]);
    expect(g.record().gives).toEqual([
      {
        by: giver.caller.who,
        path: "/work/out/sheet.csv",
        label: "The October numbers",
      },
    ]);
  });

  test("a null label is none, and a label left out or not text is refused before anything is given", async () => {
    const g = planted();
    await g.world.files.writeAtomic(
      "/work/out/sheet.csv",
      new TextEncoder().encode("a"),
    );
    const giver = g.wear("giver");
    await giver.call("files.give", {
      path: "/work/out/sheet.csv",
      label: null,
    });
    const refusals = [
      await giver.call("files.give", { path: "/work/out/sheet.csv" }),
      await giver.call("files.give", { path: "/work/out/sheet.csv", label: 3 }),
    ];
    expect([
      g.record().gives.map((one) => one.label),
      refusals.map((one) =>
        one.kind === "refused" ? one.refusal.kind.kind : one.kind,
      ),
    ]).toEqual([[null], ["invalid", "invalid"]]);
  });

  test("the person's own press gives nothing, in words", async () => {
    const g = planted();
    expect(
      refusedWords(
        await g
          .press(g.home)
          .call("files.give", { path: "/work/out/sheet.csv", label: null }),
      ),
    ).toBe(GIVEN_BY_A_TENDY);
    expect(g.record().gives).toEqual([]);
  });
});
