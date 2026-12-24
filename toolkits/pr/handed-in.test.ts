import { describe, expect, test } from "bun:test";

import {
  defineRole,
  getTendy,
  type Answer,
  type Json,
  type Tend,
  type TendyId,
} from "tend";
import { garden, type Garden } from "tend/testing";

import build from "../build/index";
import github from "../github/index";
import {
  answer,
  ends,
  kindOf,
  ok,
  signedIn,
  status,
  why,
} from "../github/fixtures";
import { notTheTipWords } from "./handed-in";
import pr from "./index";

const REMOTE = "https://github.com/o/r.git";

const PULLS = "https://api.github.com/repos/o/r/pulls";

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

const planted = (): Garden => {
  const g = garden({
    toolkits: [github, pr, build],
    roles: [role("builder", ["build.handIn", "build.stop"])],
  });
  signedIn(g.world.processes, "t0ken");
  return g;
};

const idOf = (tend: Tend): TendyId => {
  if (tend.caller.who.kind !== "tendy") throw new Error("not a Tendy");
  return tend.caller.who.tendy;
};

const doneOf = (answered: Answer): { readonly [field: string]: Json } => {
  if (answered.kind !== "done")
    throw new Error(`not done: ${JSON.stringify(answered)}`);
  return answered.done as { readonly [field: string]: Json };
};

type Open = {
  readonly number: number;
  readonly url: string;
  readonly isCrossRepository: boolean;
};

const looked = (tip: string | null, open: readonly Open[]) =>
  ok({
    data: {
      repository: {
        defaultBranchRef: { name: "main" },
        branch: tip === null ? null : { target: { oid: tip } },
        pullRequests: { nodes: open },
      },
    },
  });

const branchesFound = (branch: string) =>
  ok({
    data: {
      repository: {
        head: { name: branch },
        base: { name: "main" },
        pullRequests: { nodes: [] },
      },
    },
  });

const posts = (g: Garden): number =>
  g.world.http
    .sent()
    .filter((one) => one.method === "POST" && one.url === PULLS).length;

const builderIn = (
  g: Garden,
): {
  readonly builder: Tend;
  readonly branch: string;
  readonly head: string;
} => {
  const builder = g.wear("builder");
  g.worktree(idOf(builder), REMOTE);
  return { builder, branch: idOf(builder), head: g.commitIn(idOf(builder)) };
};

describe("pr.handedIn receives a Builder's hand-in", () => {
  test("a head that is not the remote branch's tip is refused, nothing opens and no result is kept", async () => {
    const g = planted();
    const { builder, branch, head } = builderIn(g);
    answer(g.world.http, looked("c".repeat(40), []));
    const handed = await builder.call("build.handIn", {
      branch,
      head,
      why: "Silent.",
      summary: "Sing.",
    });
    expect([
      kindOf(handed),
      why(handed),
      posts(g),
      getTendy(builder.roster(), idOf(builder))?.result,
    ]).toEqual([
      "invalid",
      notTheTipWords(branch, head, "c".repeat(40)),
      0,
      null,
    ]);
  });

  test("a branch that has an open pull request opens nothing and answers that one", async () => {
    const g = planted();
    const { builder, branch, head } = builderIn(g);
    answer(
      g.world.http,
      looked(head, [
        {
          number: 4,
          url: "https://github.com/o/r/pull/4",
          isCrossRepository: false,
        },
      ]),
    );
    const handed = await builder.call("build.handIn", {
      branch,
      head,
      why: "Silent.",
      summary: "Sing.",
    });
    expect([doneOf(handed), posts(g)]).toEqual([
      { number: 4, url: "https://github.com/o/r/pull/4", opened: false },
      0,
    ]);
  });

  test("when opening is refused, the refusal reaches the Builder's call and no result is kept; the next hand-in opens it", async () => {
    const g = planted();
    const { builder, branch, head } = builderIn(g);
    answer(g.world.http, looked(head, []));
    answer(g.world.http, branchesFound(branch));
    g.world.http.respond("POST", PULLS, status(403, [], "{}"));
    const first = await builder.call("build.handIn", {
      branch,
      head,
      why: "Silent.",
      summary: "Sing.",
    });
    const kept = getTendy(builder.roster(), idOf(builder))?.result;
    answer(g.world.http, looked(head, []));
    answer(g.world.http, branchesFound(branch));
    g.world.http.respond(
      "POST",
      PULLS,
      ok({
        number: 9,
        html_url: "https://github.com/o/r/pull/9",
        head: { sha: head },
      }),
    );
    const second = await builder.call("build.handIn", {
      branch,
      head,
      why: "Silent.",
      summary: "Sing.",
    });
    expect([first.kind, kept, doneOf(second)]).toEqual([
      "refused",
      null,
      { number: 9, url: "https://github.com/o/r/pull/9", opened: true },
    ]);
  });

  test("a worktree whose remote is not on GitHub hands in with no pull request: nothing is sent and the hand-in is kept", async () => {
    const g = planted();
    const builder = g.wear("builder");
    g.worktree(idOf(builder), "https://git.example.org/o/r.git");
    const handed = await builder.call("build.handIn", {
      branch: idOf(builder),
      head: g.commitIn(idOf(builder)),
      why: "Silent.",
      summary: "Sing.",
    });
    expect([
      doneOf(handed),
      g.world.http.sent(),
      getTendy(builder.roster(), idOf(builder))?.result?.words,
    ]).toEqual([{ number: null, url: null, opened: false }, [], "Sing."]);
  });

  test("only build can hand in a branch, so a direct call from either the Builder or the person is refused", async () => {
    const g = planted();
    const { builder, branch, head } = builderIn(g);
    const own = await builder.call("pr.handedIn", {
      branch,
      head,
      why: "Silent.",
      summary: "Sing.",
    });
    const pressed = await g
      .press(g.home)
      .call("pr.handedIn", { branch, head, why: "Silent.", summary: "Sing." });
    const denied =
      "pr.handedIn is called only from toolkits' own code, never directly";
    expect([kindOf(own), why(own), kindOf(pressed), why(pressed)]).toEqual([
      "denied",
      denied,
      "denied",
      denied,
    ]);
    expect(g.world.http.sent()).toEqual([]);
  });
});

describe("pr.handedIn and the most files a pull request may change", () => {
  const checkedOut = (g: Garden, files: readonly string[]) => {
    const { builder, branch, head } = builderIn(g);
    g.roster.put({
      ...getTendy(g.roster.roster(), idOf(builder))!,
      worktree: "/w/builder",
    });
    g.world.processes.scriptArgs(
      "git",
      ["-C", "/w/builder", "diff"],
      ends(0, files.map((file) => `${file}\n`).join("")),
    );
    answer(g.world.http, looked(head, []));
    answer(g.world.http, branchesFound(branch));
    g.world.http.respond(
      "POST",
      PULLS,
      ok({
        number: 9,
        html_url: "https://github.com/o/r/pull/9",
        head: { sha: head },
      }),
    );
    return { builder, branch, head };
  };

  test("a hand-in of a branch over the set limit opens nothing and keeps no result, saying the count, the limit and to split it", async () => {
    const g = planted();
    g.choose("pr.mostFiles", "2");
    const { builder, branch, head } = checkedOut(g, ["a.ts", "b.ts", "c.ts"]);
    const handed = await builder.call("build.handIn", {
      branch,
      head,
      summary: "Sing.",
    });
    expect([
      kindOf(handed),
      why(handed),
      posts(g),
      getTendy(builder.roster(), idOf(builder))?.result,
    ]).toEqual([
      "invalid",
      `${branch} changes 3 files against main, more than the 2 a pull request may change: split it into pull requests of at most 2 files each; nothing was sent`,
      0,
      null,
    ]);
  });

  test("a hand-in of a branch within the set limit opens it", async () => {
    const g = planted();
    g.choose("pr.mostFiles", "2");
    const { builder, branch, head } = checkedOut(g, ["a.ts", "b.ts"]);
    const handed = await builder.call("build.handIn", {
      branch,
      head,
      summary: "Sing.",
    });
    expect([doneOf(handed), posts(g)]).toEqual([
      { number: 9, url: "https://github.com/o/r/pull/9", opened: true },
      1,
    ]);
  });
});
