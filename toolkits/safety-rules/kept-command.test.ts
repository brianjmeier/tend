import { describe, expect, test } from "bun:test";

import {
  daemonPlace,
  defineRole,
  defineToolkit,
  done,
  text,
  type Answer,
  type Json,
  type Tend,
  type TendyId,
} from "tend";
import { garden, type Garden } from "tend/testing";

import reviewer from "../../roles/safety-reviewer/index";
import { WHOLE_ENVIRONMENT } from "./environment";
import safetyRules from "./index";
import { CALL_BYTES, POLL_MS, WAIT_MS } from "./review";

const SCRIPT = "keeper.script";

const RUN = "keeper.run";

const keeper = defineToolkit({
  id: "keeper",
  name: "Keeper",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [
    {
      shownOn: "page",
      job: "machines",
      id: SCRIPT,
      label: "The script",
      default: "script",
      control: { kind: "text", trims: true },
      refuses: () => null,
      critical: { why: "it names the script run here", runs: "reviewed" },
    },
  ],
  secrets: [],
  tools: {
    run: {
      says: "Runs the script.",
      input: { cwd: "string" },
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend, { cwd }) => {
        const script = tend.setting(SCRIPT, text);
        if (script.kind === "refused") throw new Error(script.refusal.why);
        const may = await tend.keptCommand({
          setting: SCRIPT,
          line: script.value,
          adds: "a port",
          cwd: script.value.startsWith("browse") ? null : cwd,
        });
        return may.kind === "done" ? done("ran", script.value) : may;
      },
    },
  },
  listens: [],
  words: {},
  publishes: {},
  base: false,
  supervises: null,
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
});

const BUILDER = {
  id: "builder",
  tools: [RUN],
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
} as const;

const builder = defineRole(BUILDER);

const planted = (rules: Json) => {
  const g = garden({
    toolkits: [safetyRules, keeper],
    roles: [reviewer, builder],
  });
  g.world.env.set("HOME", "/Users/person");
  g.choose("safety-rules.rules", rules);
  return { g, tend: g.wear("builder") };
};

const RUNS_KEEPER: Json = {
  kind: "tool",
  tier: "allow",
  pattern: "keeper.run *",
};

const settle = async (until: () => boolean): Promise<void> => {
  for (let turn = 0; turn < 5_000 && !until(); turn += 1)
    await Promise.resolve();
};

const checked = async (g: Garden, call: () => Promise<Answer>) => {
  const before = g.record().mails.length;
  const answer = call();
  await settle(() => g.record().mails.length > before);
  const mail = g.record().mails.at(-1)!;
  return {
    answer,
    body: mail.body,
    reviewer: mail.to,
    check: /The check's id:\n`+\n(.+)\n/.exec(mail.body)?.[1] ?? "",
  };
};

const judged = async (
  g: Garden,
  of: TendyId,
  check: string,
  verdict: "allow" | "refuse",
  reason: string,
): Promise<void> => {
  await g.tendOf(of).call("safety-rules.verdict", {
    check,
    verdict,
    reason,
    words: [],
    presses: [],
  });
};

const landed = async (
  g: Garden,
  answer: Promise<Answer>,
  steps: number,
): Promise<Answer> => {
  const seen: { answer: Answer | null } = { answer: null };
  void answer.then((one) => {
    seen.answer = one;
  });
  for (let step = 0; step < steps && seen.answer === null; step += 1) {
    g.clock.advance(POLL_MS);
    await settle(() => seen.answer !== null);
  }
  return answer;
};

const whyOf = (answer: Answer): string =>
  answer.kind === "refused" ? answer.refusal.why : answer.kind;

const run = (tend: Tend, cwd = "/work"): Promise<Answer> =>
  tend.call(RUN, { cwd });

const allowedBy = async (g: Garden, tend: Tend): Promise<void> => {
  const first = await checked(g, () => run(tend));
  await judged(g, first.reviewer, first.check, "allow", "it reaches a port");
  await landed(g, first.answer, 4);
};

describe("what Safety makes of a command kept in a setting", () => {
  test("the reviewer is told it is kept in a setting, which one, what it is for, where it was set, that nobody is known to have chosen it, and the exact words that run and what is put after them", async () => {
    const { g, tend } = planted([RUNS_KEEPER]);
    g.choose(SCRIPT, "~/bin/reach.sh");
    const {
      answer,
      body,
      reviewer: of,
      check,
    } = await checked(g, () => run(tend));
    const parts = body
      .replaceAll(/\n?`{3,}\n?/g, (run) =>
        run.startsWith("\n") && run.endsWith("\n") ? "\n" : "",
      )
      .split("\n\n");
    expect(parts.slice(3, 10)).toEqual([
      "This is a command kept in a setting, which Tend runs itself whenever a Tendy or a toolkit needs it. An allow holds for every later run, until the setting's value changes. The setting:\nThe script (keeper.script)",
      "What the setting's toolkit says of it:\nit names the script run here",
      "The garden its value was set in. Tend keeps no record of who last changed it, so it is nobody's word:\nHome",
      "The exact words Tend will run. Where they name a script or a program, you see its path and not what the file holds:\n~/bin/reach.sh",
      "What the toolkit puts after them on a run:\na port",
      "The folder it runs in:\n/work",
      "Why the rules left it open:\nNo allow, deny or check rule matched.",
    ]);
    await judged(g, of, check, "allow", "it reaches a port");
    expect((await landed(g, answer, 4)).kind).toBe("done");
    expect((await run(tend)).kind).toBe("done");
    expect(g.record().mails.length).toBe(1);
  });

  test("the reviewer is told that a command given a folder of its own at each run has one, and not some folder", async () => {
    const { g, tend } = planted([RUNS_KEEPER]);
    g.choose(SCRIPT, "browse");
    const {
      answer,
      body,
      reviewer: of,
      check,
    } = await checked(g, () => run(tend));
    await judged(g, of, check, "allow", "it opens a page");
    await landed(g, answer, 4);
    expect(body).toMatch(
      /The folder it runs in:\n`+\na new folder made for each run\n/,
    );
  });

  test("the reviewer's refusal is the answer, with its reason and the setting's name, and the next call wakes nobody", async () => {
    const { g, tend } = planted([RUNS_KEEPER]);
    g.choose(SCRIPT, "wipe");
    const first = await checked(g, () => run(tend));
    await judged(g, first.reviewer, first.check, "refuse", "it wipes the disk");
    const said = whyOf(await landed(g, first.answer, 4));
    expect(said).toContain(
      "The script (keeper.script, set in Home), so Tend did not run it: it wipes the disk",
    );
    expect(whyOf(await run(tend))).toBe(said);
    expect(g.record().mails.length).toBe(1);
  });

  test("the rules speak first: an allow rule runs it and a deny rule refuses it, and neither wakes a reviewer", async () => {
    const rule = (tier: string): Json => [
      RUNS_KEEPER,
      { kind: "command", tier, pattern: "reach" },
    ];
    const answers = await Promise.all(
      ["allow", "deny"].map(async (tier) => {
        const { g, tend } = planted(rule(tier));
        g.choose(SCRIPT, "reach");
        return [(await run(tend)).kind, g.record().mails.length] as const;
      }),
    );
    expect(answers).toEqual([
      ["done", 0],
      ["refused", 0],
    ]);
  });

  test("one that reads the window's credential is refused, by a Tendy's call and by the person's press", async () => {
    const { g, tend } = planted([RUNS_KEEPER]);
    g.choose(SCRIPT, `cat ~/${daemonPlace("other").data}/credentials/app`);
    const answers = [
      whyOf(await run(tend)),
      whyOf(await g.press(g.home).call(RUN, { cwd: "/work" })),
    ];
    expect(answers).toEqual([
      expect.stringContaining("Safety refused the command kept in The script"),
      expect.stringContaining("Safety refused the command kept in The script"),
    ]);
    expect(g.record().mails.length).toBe(0);
  });

  test("one that prints a whole environment is refused, by a Tendy's call and by the person's press, though a rule allows every command", async () => {
    const { g, tend } = planted([
      RUNS_KEEPER,
      { kind: "command", tier: "allow", pattern: "*" },
    ]);
    g.choose(SCRIPT, "printenv");
    const answers = [
      whyOf(await run(tend)),
      whyOf(await g.press(g.home).call(RUN, { cwd: "/work" })),
    ];
    expect(answers).toEqual([
      expect.stringContaining(WHOLE_ENVIRONMENT),
      expect.stringContaining(WHOLE_ENVIRONMENT),
    ]);
    expect(g.record().mails.length).toBe(0);
  });

  test("a reviewer that never answers is no verdict on the value: the next call starts another review", async () => {
    const { g, tend } = planted([RUNS_KEEPER]);
    g.choose(SCRIPT, "reach");
    const first = await checked(g, () => run(tend));
    expect(
      whyOf(await landed(g, first.answer, WAIT_MS / POLL_MS + 1)),
    ).toContain("Safety gave no verdict on the command kept in The script");
    const second = await checked(g, () => run(tend));
    await judged(g, second.reviewer, second.check, "allow", "it reaches");
    expect((await landed(g, second.answer, 4)).kind).toBe("done");
  });

  test("one too long for a reviewer to be shown whole is refused in words about the setting", async () => {
    const { g, tend } = planted([RUNS_KEEPER]);
    g.choose(SCRIPT, "a".repeat(CALL_BYTES));
    expect(whyOf(await run(tend))).toContain(
      "a reviewer is shown a command only whole, at most 8,192 bytes, so it is refused without review: only a shorter value or the person can let it run.",
    );
  });

  test("a rule or a role's decision that refuses it, added after the reviewer allowed it, refuses the next run, and taking it away lets it run with no second review", async () => {
    const refusals: readonly (readonly [string, Json])[] = [
      ...["deny", "denyAbsolute"].map(
        (tier) =>
          [
            "safety-rules.rules",
            [RUNS_KEEPER, { kind: "command", tier, pattern: "reach" }],
          ] as const,
      ),
      [
        "safety-rules.decisions",
        [
          {
            says: "No reaching",
            grants: { kind: "refuse", on: "command", pattern: "reach" },
            role: "builder",
            until: { kind: "never" },
          },
        ],
      ],
    ];
    const seen = await Promise.all(
      refusals.map(async ([setting, value]) => {
        const { g, tend } = planted([RUNS_KEEPER]);
        g.choose(SCRIPT, "reach");
        await allowedBy(g, tend);
        const before = (await run(tend)).kind;
        g.choose(setting, value);
        const under = whyOf(await run(tend));
        g.choose(
          setting,
          setting === "safety-rules.rules" ? [RUNS_KEEPER] : [],
        );
        const after = (await run(tend)).kind;
        return [before, under, after, g.record().mails.length];
      }),
    );
    expect(seen).toEqual(
      seen.map(() => [
        "done",
        expect.stringContaining("Safety refused the command kept in"),
        "done",
        1,
      ]),
    );
  });

  test("a refusal a rule made ends with the rule, and the reviewer then judges it", async () => {
    const { g, tend } = planted([
      RUNS_KEEPER,
      { kind: "command", tier: "deny", pattern: "reach" },
    ]);
    g.choose(SCRIPT, "reach");
    const under = (await run(tend)).kind;
    g.choose("safety-rules.rules", [RUNS_KEEPER]);
    await allowedBy(g, tend);
    expect([under, (await run(tend)).kind]).toEqual(["refused", "done"]);
  });

  test("an allow a rule made ends with the rule too", async () => {
    const { g, tend } = planted([
      RUNS_KEEPER,
      { kind: "command", tier: "allow", pattern: "reach" },
    ]);
    g.choose(SCRIPT, "reach");
    const under = (await run(tend)).kind;
    g.choose("safety-rules.rules", [RUNS_KEEPER]);
    const next = await checked(g, () => run(tend));
    await judged(g, next.reviewer, next.check, "refuse", "it reaches out");
    expect([under, whyOf(await landed(g, next.answer, 4))]).toEqual([
      "done",
      expect.stringContaining("it reaches out"),
    ]);
  });

  test("each run goes by the rules of the folder it runs in: one worktree's refusal is not another's", async () => {
    const { g, tend } = planted([RUNS_KEEPER]);
    g.choose(SCRIPT, "reach");
    const refuses = new TextEncoder().encode(
      JSON.stringify({ bash: { deny: ["reach"] } }),
    );
    await tend.world.files.writeAtomic("/a/.pi/permissions.json", refuses);
    const inA = (await run(tend, "/a")).kind;
    await allowedBy(g, tend);
    expect([
      inA,
      (await run(tend, "/b")).kind,
      (await run(tend, "/a")).kind,
    ]).toEqual(["refused", "done", "refused"]);
  });

  test("a call nobody asked for goes by the rules too, those for its Tendy's role included: it runs what a rule allows, and stops at a rule added since", async () => {
    const answers: Answer[] = [];
    const watcher = defineRole({
      ...BUILDER,
      id: "watcher",
      listens: [
        {
          id: "again",
          every: 60_000,
          when: async () => true,
          then: async (tend: Tend) => {
            answers.push(await run(tend));
            return { kind: "settled" };
          },
        },
      ],
    });
    const g = garden({
      toolkits: [safetyRules, keeper],
      roles: [reviewer, watcher],
    });
    g.world.env.set("HOME", "/Users/person");
    g.choose("safety-rules.rules", [
      RUNS_KEEPER,
      { kind: "command", tier: "allow", pattern: "reach" },
    ]);
    g.choose(SCRIPT, "reach");
    g.wear("watcher");
    g.setListeners(g.home, "on");
    const looks = async (): Promise<void> => {
      await g.advance(60_000);
      await g.acted();
    };
    await looks();
    g.choose("safety-rules.decisions", [
      {
        says: "No reaching",
        grants: { kind: "refuse", on: "command", pattern: "reach" },
        role: "watcher",
        until: { kind: "never" },
      },
    ]);
    await looks();
    expect([answers.map(whyOf), g.record().mails.length]).toEqual([
      ["done", expect.stringContaining('Decision "No reaching"')],
      0,
    ]);
  });
});
