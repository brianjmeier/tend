import { describe, expect, test } from "bun:test";
import { defineRole, type Answer, type Json, type Tend } from "tend";
import { garden } from "tend/testing";

import github from "../github/index";
import { signedIn } from "../github/fixtures";
import { ONE } from "./fixtures";
import pr from "./index";
import { keyOf } from "./record";

const role = defineRole({
  id: "fixer",
  tools: [...Object.keys(pr.tools).map((name) => `pr.${name}`), "github.pulls"],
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

describe("what a tended pull request owes its tender is settled when the tender lets it go", () => {
  test("leaving the pull request settles what pr recorded as owed by its tender", async () => {
    const settles: string[] = [];
    const leave = pr.tools.leave as unknown as {
      call: (tend: Tend, input: Json) => Promise<Answer>;
    };
    const watched = {
      ...pr,
      tools: {
        ...pr.tools,
        leave: {
          ...leave,
          call: (tend: Tend, input: Json) =>
            leave.call(
              {
                ...tend,
                settled: (to, key) => {
                  settles.push(`${to} ${key}`);
                  return tend.settled(to, key);
                },
              },
              input,
            ),
        },
      },
    } as unknown as typeof pr;
    const g = garden({ toolkits: [github, watched], roles: [role] });
    signedIn(g.world.processes, "t0ken");
    const fixer = g.wear("fixer");
    await fixer.call("pr.take", ONE);
    const me =
      fixer.caller.who.kind === "tendy" ? fixer.caller.who.tendy : null;
    const left = await fixer.call("pr.leave", {
      ...ONE,
      why: "the person takes it",
    });
    expect([left.kind, settles]).toEqual(["done", [`${me} ${keyOf(ONE)}`]]);
  });
});
