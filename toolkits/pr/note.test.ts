import { expect, test } from "bun:test";
import { defineRole, type Hand, type TendyId } from "tend";
import { gardenDescribedBy } from "tend/testing";

import { KIT_DESCRIBER } from "../../packages/kit/src/index";
import { problemsIn } from "../../packages/kit/src/check";
import board from "../board/index";
import databases from "../databases/index";
import github from "../github/index";
import pr from "./index";

const tendyOf = (hand: Hand): TendyId => {
  if (hand.kind !== "tendy") throw new Error("a Tendy calls here");
  return hand.tendy;
};

const GRAPH =
  'Graph("Who reads the list", [["rule", "Read rule", "Only hosts read it", "", "", ""], ["page", "Event page", "", "", "", ""]], [["rule", "page", "used by"]])';

test("a Fixer's note stands on its pull-request board, in its talk before its canvas, and the kit draws it with no problems", async () => {
  const fixer = defineRole({
    id: "fixer",
    tools: ["board.note", "board.erase"],
    listens: [],
    skills: [],
    settings: [],
    secrets: [],
    board: "pr.pull-request",
    helpers: [],
    carries: [],
    worksIn: { kind: "folder" },
    programTools: "all",
    palette: "role-1",
    offeredFirst: false,
  });
  const g = gardenDescribedBy(
    { toolkits: [github, pr, board, databases], roles: [fixer] },
    KIT_DESCRIBER,
  );
  const worn = g.wear("fixer");
  const noted = await worn.call("board.note", {
    name: "pr-482-reads",
    title: "What pull request 482 does",
    statements: GRAPH,
  });
  const shown = g.described(tendyOf(worn.caller.who));
  const text = shown.kind === "described" ? shown.text : "";
  const talk =
    text.split("\n").find((line) => line.startsWith("talk = ")) ?? "";
  expect([
    noted.kind,
    text.includes(
      `pr_482Reads = Card([Title("What pull request 482 does"), ${GRAPH}])`,
    ),
    talk.includes("pr_482Reads, page"),
    problemsIn(text),
  ]).toEqual(["done", true, true, []] as never);
});
