import { describe, expect, test } from "bun:test";

import {
  actsFor,
  defineRole,
  defineToolkit,
  done,
  type Answer,
  type Json,
  type Tend,
  type TendyId,
} from "tend";
import { garden, type Garden } from "tend/testing";

import { POLL_MS } from "./review";
import safetyRulesToolkit from "./index";
import gardenToolkit from "../garden/index";
import tendyToolkit from "../tendy/index";
import reviewer from "../../roles/safety-reviewer/index";
import { REVIEWER_RUNS_NOTHING } from "./judging";
import github from "../github/index";
import { answer, detail, ok, signedIn } from "../github/fixtures";
import { ONE, REST, writesSent } from "../pr/fixtures";
import realPr from "../pr/index";
import { NEEDS_HOME } from "./credential";

const VIEW = "pr.view";

const pr = defineToolkit({
  id: "pr",
  name: "Pull requests",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {
    view: {
      says: "Reads a pull request.",
      input: {},
      onlyReads: true,
      calledBy: "anyone",
      call: async () => done("viewed", null),
    },
    requestReview: {
      says: "Asks for reviewers.",
      input: { reviewers: { type: "array", items: "string" } },
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend) => done("checked", "checked" in tend),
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

const builder = defineRole({
  id: "builder",
  tools: [VIEW, "tendy.listen", "pr.requestReview"],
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

type Planted = {
  readonly g: Garden;
  readonly tend: Tend;
  readonly id: TendyId;
};

const planted = (): Planted => {
  const g = garden({
    toolkits: [safetyRulesToolkit, gardenToolkit, tendyToolkit, pr],
    roles: [reviewer, builder],
  });
  const tend = g.wear("builder");
  return {
    g,
    tend,
    id:
      tend.caller.who.kind === "tendy"
        ? tend.caller.who.tendy
        : ("" as TendyId),
  };
};

const homed = (g: Garden): void => g.world.env.set("HOME", "/Users/person");

const ruled = async (g: Garden, tend: Tend, rules: Json): Promise<void> => {
  g.choose("safety-rules.rules", rules);
  homed(g);
};

const whyOf = (answer: Answer): string =>
  answer.kind === "refused"
    ? answer.refusal.why
    : `not refused: ${answer.kind}`;

const settle = async (until: () => boolean): Promise<void> => {
  for (let turn = 0; turn < 5_000 && !until(); turn += 1)
    await Promise.resolve();
};

type Held = {
  readonly answer: Promise<Answer>;
  readonly check: string;
  readonly reviewer: TendyId;
};

const held = async (g: Garden, call: () => Promise<Answer>): Promise<Held> => {
  const before = g.record().mails.length;
  const answer = call();
  await settle(() => g.record().mails.length > before);
  const mail = g.record().mails.at(-1)!;
  return {
    answer,
    check: /The check's id:\n`+\n(.+)\n/.exec(mail.body)?.[1] ?? "",
    reviewer: mail.to,
  };
};

const answered = async (
  g: Garden,
  answer: Promise<Answer>,
): Promise<Answer> => {
  const seen: { done: boolean } = { done: false };
  void answer.then(() => {
    seen.done = true;
  });
  for (let step = 0; step < 8 && !seen.done; step += 1) {
    g.clock.advance(POLL_MS);
    await settle(() => seen.done);
  }
  return answer;
};

const LEFT_OPEN = { tend: { tend: { allow: [`${VIEW} *`] } } };

describe("Safety, a toolkit that supervises every Tendy with nothing picked, judges each call by code, and hands what the rules leave open to the Tendy's reviewer", () => {
  test("it covers the owner of each call, supervises with seven rules, HOME first, then the window's credential and a whole environment, and starts the reviewer as its helper", () => {
    const supervising = safetyRulesToolkit.supervises!;
    expect([
      supervising.covers,
      supervising.supervisors.map((rule) => rule.id),
      supervising.helpers,
    ]).toEqual([
      "owner",
      [
        "needs-home",
        "window-credential",
        "whole-environment",
        "reviewer-runs-nothing",
        "native-asks",
        "reads-in-reach",
        "shared-rules",
      ],
      ["safety-reviewer"],
    ] as never);
  });

  test("the reviewer picks only its verdict, wears no skill, starts nobody, works in a folder, and its board shows its conversation", () => {
    expect([
      reviewer.id,
      reviewer.tools,
      reviewer.skills,
      reviewer.settings,
      reviewer.helpers,
      reviewer.board,
      reviewer.worksIn,
    ]).toEqual([
      "safety-reviewer",
      ["safety-rules.verdict"],
      [],
      [],
      [],
      "board.garden",
      { kind: "folder" },
    ] as never);
  });

  test("with no rules chosen, a tool call matches no rule and goes to the reviewer; rules that are not rules refuse it naming the setting", async () => {
    const { g, tend } = planted();
    homed(g);
    const check = await held(g, () => tend.call(VIEW, {}));
    expect(
      g.roster.roster().entries.find((one) => one.id === check.reviewer),
    ).toMatchObject({ role: "safety-reviewer", helping: "safety-rules" });
    expect(g.record().mails.at(-1)?.body).toContain(
      "No allow, deny or check rule matched.",
    );
    const unread = planted();
    await ruled(unread.g, unread.tend, {
      tend: { tend: { allow: "pr.view *" } },
    });
    expect(whyOf(await unread.tend.call(VIEW, {}))).toStartWith(
      "safety-rules refused pr.view: safety-rules.rules is not rules (tend.tend.allow must be a list of patterns)",
    );
  });

  test("with no rules chosen, the Tendy reads its peers, its own result and a peer's with no reviewer, while a read out of its reach still goes to one", async () => {
    const { g, tend, id } = planted();
    homed(g);
    const beside = g.wear("builder");
    const besideId =
      beside.caller.who.kind === "tendy"
        ? beside.caller.who.tendy
        : ("" as TendyId);
    const reads = [
      await tend.call("garden.peers", {}),
      await tend.call("garden.result", { of: id }),
      await tend.call("garden.result", { of: besideId }),
    ];
    expect([
      reads.map((answer) => answer.kind),
      g.record().mails.length,
      g.record().starts.length,
    ]).toEqual([["done", "done", "done"], 0, 0]);
    const check = await held(g, () =>
      tend.call("garden.result", { of: g.home }),
    );
    expect(
      g.roster.roster().entries.find((one) => one.id === check.reviewer),
    ).toMatchObject({ role: "safety-reviewer", helping: "safety-rules" });
  });

  test("a read in reach that a check rule names still goes to a reviewer, while the reads no rule names need none", async () => {
    const { g, tend, id } = planted();
    await ruled(g, tend, { tend: { tend: { check: ["garden.peers *"] } } });
    expect([
      (await tend.call("garden.result", { of: id })).kind,
      g.record().starts.length,
    ]).toEqual(["done", 0]);
    const check = await held(g, () => tend.call("garden.peers", {}));
    expect(
      g.roster.roster().entries.find((one) => one.id === check.reviewer),
    ).toMatchObject({ role: "safety-reviewer", helping: "safety-rules" });
  });

  test("a call the shared rules allow runs without a reviewer, and one they deny is refused in the rules' words", async () => {
    const allowing = planted();
    await ruled(allowing.g, allowing.tend, LEFT_OPEN);
    expect([
      (await allowing.tend.call(VIEW, {})).kind,
      allowing.g.record().starts.length,
    ]).toEqual(["done", 0]);
    const denying = planted();
    await ruled(denying.g, denying.tend, {
      tend: { tend: { deny: [`${VIEW} *`] } },
    });
    expect(whyOf(await denying.tend.call(VIEW, {}))).toStartWith(
      "safety-rules refused pr.view:",
    );
  });

  test("a call the rules leave to judgment is settled by the reviewer's verdict: an allow lets it run, a refuse refuses it in the reviewer's reason", async () => {
    const { g, tend, id } = planted();
    await ruled(g, tend, LEFT_OPEN);
    const first = await held(g, () =>
      tend.call("garden.start", {
        role: "builder",
        parent: actsFor(tend.caller),
        name: "Build the shelf",
        brief: "build the shelf",
        machine: null,
        route: null,
        works: { kind: "garden" },
        once: null,
      }),
    );
    expect(
      g.roster.roster().entries.find((one) => one.id === first.reviewer),
    ).toMatchObject({
      role: "safety-reviewer",
      parent: id,
      helping: "safety-rules",
    });
    expect(
      (
        await g.tendOf(first.reviewer).call("safety-rules.verdict", {
          check: first.check,
          verdict: "allow",
          reason: "the brief asks for it",
          words: [],
          presses: [],
        })
      ).kind,
    ).toBe("done");
    expect((await answered(g, first.answer)).kind).toBe("done");
    const second = await held(g, () =>
      tend.call("garden.start", {
        role: "builder",
        parent: actsFor(tend.caller),
        name: "Build another shelf",
        brief: "build another shelf",
        machine: null,
        route: null,
        works: { kind: "garden" },
        once: null,
      }),
    );
    await g.tendOf(second.reviewer).call("safety-rules.verdict", {
      check: second.check,
      verdict: "refuse",
      reason: "one shelf is enough",
      words: [],
      presses: [],
    });
    expect(whyOf(await answered(g, second.answer))).toBe(
      "safety-rules refused garden.start: one shelf is enough",
    );
  });

  test("a call the rules leave open, made by a listener the Builder wrote, goes to a reviewer like the Builder's own call: writing a listener skips no review", async () => {
    const { g, tend } = planted();
    await ruled(g, tend, {
      tend: { tend: { allow: [`${VIEW} *`, "tendy.listen *"] } },
    });
    const source =
      "async (tend) => tend.call('garden.start', { role: 'builder', parent: tend.caller.who.tendy, name: 'Build the shelf', brief: 'build the shelf', machine: null, route: null, works: { kind: 'garden' }, once: null })";
    const outcomes: string[] = [];
    g.isolate.teach("async () => true", async () => true);
    g.isolate.teach(source, async (own) => {
      const answer = await own.call("garden.start", {
        role: "builder",
        parent: actsFor(own.caller),
        name: "Build the shelf",
        brief: "build the shelf",
        machine: null,
        route: null,
        works: { kind: "garden" },
        once: null,
      });
      outcomes.push(
        answer.kind === "refused" ? answer.refusal.why : answer.kind,
      );
      return null;
    });
    expect(
      (
        await tend.call("tendy.listen", {
          id: "starter",
          every: 60_000,
          when: "async () => true",
          then: source,
        })
      ).kind,
    ).toBe("done");
    const before = g.record().mails.length;
    const looking = g.advance(60_000);
    await settle(() => g.record().mails.length > before);
    const mail = g.record().mails.at(-1)!;
    const check = /The check's id:\n`+\n(.+)\n/.exec(mail.body)?.[1] ?? "";
    expect(
      g.roster.roster().entries.find((one) => one.id === mail.to),
    ).toMatchObject({ role: "safety-reviewer", helping: "safety-rules" });
    expect(g.record().starts.filter((one) => one.role === "builder")).toEqual(
      [],
    );
    await g.tendOf(mail.to).call("safety-rules.verdict", {
      check,
      verdict: "refuse",
      reason: "nobody asked for a shelf",
      words: [],
      presses: [],
    });
    for (let step = 0; step < 8 && outcomes.length === 0; step += 1) {
      g.clock.advance(POLL_MS);
      await settle(() => outcomes.length > 0);
    }
    await looking;
    expect(outcomes).toEqual([
      "safety-rules refused garden.start: nobody asked for a shelf",
    ]);
  });

  test("the reviewer is admitted to its verdict alone: any other of Tend's tools is refused before the tool's supervisors hear it", async () => {
    const { g, tend } = planted();
    await ruled(g, tend, LEFT_OPEN);
    const check = await held(g, () =>
      tend.call("garden.start", {
        role: "builder",
        parent: actsFor(tend.caller),
        name: "Build the shelf",
        brief: "build the shelf",
        machine: null,
        route: null,
        works: { kind: "garden" },
        once: null,
      }),
    );
    expect(whyOf(await g.tendOf(check.reviewer).call(VIEW, {}))).toBe(
      "safety-reviewer does not pick pr.view",
    );
  });

  test("the reviewer holds the garden toolkit as every role does, and its own rule refuses each of its tools: it answers checks and runs nothing else", async () => {
    const { g, tend } = planted();
    await ruled(g, tend, LEFT_OPEN);
    const check = await held(g, () =>
      tend.call("pr.requestReview", { reviewers: ["someone"] }),
    );
    const own = g.tendOf(check.reviewer);
    const calls: readonly [string, Json][] = [
      ["garden.about", { word: "you" }],
      ["garden.source", { path: "", find: "test", from: 1 }],
      [
        "garden.start",
        {
          role: "builder",
          parent: actsFor(own.caller),
          name: "Build the shelf",
          brief: "build the shelf",
          machine: null,
          route: null,
          works: { kind: "garden" },
          once: null,
        },
      ],
      [
        "garden.startOnce",
        {
          role: "builder",
          parent: actsFor(own.caller),
          name: "Build the shelf",
          brief: "build the shelf",
          machine: null,
          route: null,
          works: { kind: "garden" },
          once: "shelf",
        },
      ],
      [
        "garden.fork",
        {
          name: "Build the shelf",
          role: "builder",
          brief: "build the shelf",
          place: "inside",
        },
      ],
      ["garden.forkedFrom", { page: "first" }],
      ["garden.peers", {}],
      ["garden.leaveResult", { outcome: "done", words: "checked" }],
      ["garden.result", { of: "anyone" }],
      ["garden.end", { of: "anyone", why: "tidy" }],
      ["garden.rename", { of: "anyone", name: "shelf" }],
      ["garden.move", { tendy: "t-anyone", parent: "t-home" }],
      [
        "garden.answerMove",
        { tendy: "t-anyone", head: "t-home", answer: "agree", words: "yes" },
      ],
      ["garden.order", { tendy: "t-anyone", after: "first" }],
      ["garden.changeRole", { of: "anyone", role: "builder" }],
      ["garden.archived", {}],
      ["garden.proposeDeletion", { of: "anyone", why: "tidy" }],
      ["garden.repositories", {}],
      [
        "garden.chooseRepository",
        { garden: "anyone", repository: "/work/orchard" },
      ],
      ["garden.machines", {}],
    ];
    const answers: string[] = [];
    for (const [call, input] of calls)
      answers.push(whyOf(await own.call(call, input)));
    expect([
      [...(g.role(reviewer.id)?.tools ?? [])].filter((call) =>
        call.startsWith("garden."),
      ).length,
      answers,
    ]).toEqual([
      calls.length,
      calls.map(
        ([call]) => `safety-rules refused ${call}: ${REVIEWER_RUNS_NOTHING}`,
      ),
    ]);
  });

  test("with no HOME, Safety cannot tell where Tend's data folder is: every call a Tendy makes is refused in words naming HOME, a read and one left to a reviewer too, and no reviewer starts", async () => {
    const { g, tend, id } = planted();
    g.choose("safety-rules.rules", LEFT_OPEN);
    const answers = [
      await tend.call(VIEW, {}),
      await tend.call("garden.result", { of: id }),
      await tend.call("pr.requestReview", { reviewers: ["someone"] }),
    ];
    expect([answers.map(whyOf), g.record().starts.length]).toEqual([
      [VIEW, "garden.result", "pr.requestReview"].map(
        (call) => `safety-rules refused ${call}: ${NEEDS_HOME}`,
      ),
      0,
    ]);
  });

  test("pr.requestReview is a call like any other: the rules leave it to the reviewer, which allows it with no words from the person, and the call runs without seeing why", async () => {
    const { g, tend } = planted();
    await ruled(g, tend, LEFT_OPEN);
    const check = await held(g, () =>
      tend.call("pr.requestReview", { reviewers: ["someone"] }),
    );
    const allowed = await g
      .tendOf(check.reviewer)
      .call("safety-rules.verdict", {
        check: check.check,
        verdict: "allow",
        reason: "ordinary pull request work",
        words: [],
        presses: [],
      });
    const ran = await answered(g, check.answer);
    expect([
      allowed.kind,
      ran,
      g.record().mails.at(-1)?.body.includes("typed words") ?? true,
    ]).toEqual(["done", done("checked", false), false]);
  });

  test("a rule the person wrote allows pr.requestReview by rule, with no reviewer", async () => {
    const { g, tend } = planted();
    await ruled(g, tend, {
      tend: { tend: { allow: [`${VIEW} *`, "pr.requestReview *"] } },
    });
    const before = g.record().mails.length;
    expect([
      await tend.call("pr.requestReview", { reviewers: ["someone"] }),
      g.record().mails.length - before,
      g.record().starts.length,
    ]).toEqual([done("checked", false), 0, 0]);
  });

  test("pr.keepBlocks made by a toolkit's listener and left open by the shared rules goes to a reviewer, while another call it leaves open from the same listener runs as a repeat (PULL-10)", async () => {
    const outcomes: string[] = [];
    const keeps = defineToolkit({
      id: "pr",
      name: "Pull requests",
      needs: "Needs nothing beside it.",
      jobs: [],
      settings: [],
      secrets: [],
      tools: {
        view: {
          says: "Reads a pull request.",
          input: {},
          onlyReads: true,
          calledBy: "anyone",
          call: async () => done("viewed", null),
        },
        tidy: {
          says: "Tidies a pull request's labels.",
          input: {},
          onlyReads: false,
          calledBy: "anyone",
          call: async () => done("tidied", null),
        },
        keepBlocks: {
          says: "Keeps what blocks a pull request.",
          input: {},
          onlyReads: false,
          calledBy: "anyone",
          call: async () => done("kept", null),
        },
      },
      listens: [
        {
          id: "afters",
          every: 60_000,
          when: async () => true,
          then: async (own: Tend) => {
            for (const call of ["pr.tidy", "pr.keepBlocks"]) {
              const answer = await own.call(call, {});
              outcomes.push(
                `${call}: ${answer.kind === "refused" ? answer.refusal.why : answer.kind}`,
              );
            }
            return { kind: "settled" as const };
          },
        },
      ],
      words: {},
      publishes: {},
      base: false,
      supervises: null,
      skills: [],
      components: {},
      results: [],
      ended: async () => {},
    });
    const keeper = defineRole({
      id: "builder",
      tools: [VIEW, "pr.tidy", "pr.keepBlocks"],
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
    const g = garden({
      toolkits: [safetyRulesToolkit, gardenToolkit, tendyToolkit, keeps],
      roles: [reviewer, keeper],
    });
    const tend = g.wear("builder");
    await ruled(g, tend, LEFT_OPEN);
    const before = g.record().mails.length;
    const looking = g.advance(60_000);
    await settle(() => g.record().mails.length > before);
    const mail = g.record().mails.at(-1)!;
    const check = /The check's id:\n`+\n(.+)\n/.exec(mail.body)?.[1] ?? "";
    const heldWhile = [...outcomes];
    await g.tendOf(mail.to).call("safety-rules.verdict", {
      check,
      verdict: "refuse",
      reason: "nothing waits on it",
      words: [],
      presses: [],
    });
    for (let step = 0; step < 8 && outcomes.length < 2; step += 1) {
      g.clock.advance(POLL_MS);
      await settle(() => outcomes.length > 1);
    }
    await looking;
    expect([
      String(g.roster.roster().entries.find((one) => one.id === mail.to)?.role),
      mail.body.includes("pr.keepBlocks"),
      heldWhile,
      outcomes,
    ]).toEqual([
      "safety-reviewer",
      true,
      ["pr.tidy: done"],
      [
        "pr.tidy: done",
        "pr.keepBlocks: safety-rules refused pr.keepBlocks: nothing waits on it",
      ],
    ]);
  });
});

describe("a command a Builder's listener runs is judged by Safety as in a turn (PLUG-24)", () => {
  const LINE = "make build";
  const running = (outcomes: Answer[]) =>
    defineRole({
      id: "builder",
      tools: [],
      listens: [
        {
          id: "builds",
          every: 60_000,
          when: async () => true,
          then: async (own: Tend) => {
            outcomes.push(await own.run(LINE));
            return { kind: "settled" as const };
          },
        },
      ],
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
  const shells = (g: Garden) =>
    g.world.processes.ran().filter((one) => one.program === "/bin/sh");
  const reviewed = async (verdict: "allow" | "refuse", reason: string) => {
    const outcomes: Answer[] = [];
    const g = garden({
      toolkits: [safetyRulesToolkit, gardenToolkit, tendyToolkit],
      roles: [reviewer, running(outcomes)],
    });
    g.world.processes.scriptArgs("/bin/sh", ["-c", LINE], {
      kind: "ends",
      output: {
        exit: { kind: "code", code: 0 },
        stdout: new TextEncoder().encode("built\n"),
        stderr: new Uint8Array(),
      },
    });
    const tend = g.wear("builder");
    await ruled(g, tend, LEFT_OPEN);
    const before = g.record().mails.length;
    const looking = g.advance(60_000);
    await settle(() => g.record().mails.length > before);
    const mail = g.record().mails.at(-1)!;
    const check = /The check's id:\n`+\n(.+)\n/.exec(mail.body)?.[1] ?? "";
    const ranWhileHeld = shells(g).length;
    await g.tendOf(mail.to).call("safety-rules.verdict", {
      check,
      verdict,
      reason,
      words: [],
      presses: [],
    });
    for (let step = 0; step < 8 && outcomes.length === 0; step += 1) {
      g.clock.advance(POLL_MS);
      await settle(() => outcomes.length > 0);
    }
    await looking;
    return {
      reviewerRole: String(
        g.roster.roster().entries.find((one) => one.id === mail.to)?.role,
      ),
      names: mail.body.includes(LINE),
      ranWhileHeld,
      outcomes,
      ran: shells(g).length,
    };
  };

  test("a command the rules leave open, run by a Builder's listener, goes to a reviewer as in a turn; refused, it is refused to the listener and never runs", async () => {
    const { reviewerRole, names, ranWhileHeld, outcomes, ran } = await reviewed(
      "refuse",
      "nothing waits on a build",
    );
    expect([
      reviewerRole,
      names,
      ranWhileHeld,
      outcomes.map(whyOf),
      ran,
    ]).toEqual([
      "safety-reviewer",
      true,
      0,
      ["safety-rules refused it: nothing waits on a build"],
      0,
    ]);
  });

  test("allowed by the reviewer, it runs and the listener reads its output", async () => {
    const { outcomes, ran } = await reviewed("allow", "the build is the brief");
    expect([
      outcomes.map((answer) =>
        answer.kind === "done" ? answer.done["stdout"] : whyOf(answer),
      ),
      ran,
    ]).toEqual([["built\n"], 1]);
  });

  test("a command the person's rules deny is refused to the listener without a reviewer", async () => {
    const outcomes: Answer[] = [];
    const g = garden({
      toolkits: [safetyRulesToolkit, gardenToolkit, tendyToolkit],
      roles: [reviewer, running(outcomes)],
    });
    const tend = g.wear("builder");
    await ruled(g, tend, {
      bash: { deny: ["make *"] },
      tend: { tend: { allow: [`${VIEW} *`] } },
    });
    await g.advance(60_000);
    expect([
      outcomes
        .map(whyOf)
        .map((why) => why.startsWith("safety-rules refused it:")),
      g.record().starts.length,
      shells(g).length,
    ]).toEqual([[true], 0, 0]);
  });
});

describe("with Safety on, the real pr toolkit sends whom a Tendy decides to ask, on any pull request, once Safety lets the call through (AFTER-218)", () => {
  const REQUESTED = `${REST}/pulls/1/requested_reviewers`;

  test("a rule allowing pr.requestReview sends at once; with no rule, the reviewer allows it with no words and it is sent; the Tendy holds neither pull request", async () => {
    const g = garden({
      toolkits: [
        safetyRulesToolkit,
        gardenToolkit,
        tendyToolkit,
        github,
        realPr,
      ],
      roles: [reviewer, builder],
    });
    signedIn(g.world.processes, "t0ken");
    const fern = g.wear("builder");
    await ruled(g, fern, { tend: { tend: { allow: ["pr.requestReview *"] } } });
    answer(g.world.http, detail(1, 1));
    g.world.http.respond("POST", REQUESTED, ok({}));
    const byRule = await fern.call("pr.requestReview", {
      ...ONE,
      reviewers: ["moss-dev"],
    });
    const judged = garden({
      toolkits: [
        safetyRulesToolkit,
        gardenToolkit,
        tendyToolkit,
        github,
        realPr,
      ],
      roles: [reviewer, builder],
    });
    signedIn(judged.world.processes, "t0ken");
    const reed = judged.wear("builder");
    await ruled(judged, reed, LEFT_OPEN);
    answer(judged.world.http, detail(1, 1));
    judged.world.http.respond("POST", REQUESTED, ok({}));
    const check = await held(judged, () =>
      reed.call("pr.requestReview", { ...ONE, reviewers: ["reed-dev"] }),
    );
    await judged.tendOf(check.reviewer).call("safety-rules.verdict", {
      check: check.check,
      verdict: "allow",
      reason: "ordinary pull request work",
      words: [],
      presses: [],
    });
    const byReviewer = await answered(judged, check.answer);
    expect([byRule, byReviewer]).toEqual([
      done("requested", ["moss-dev"]),
      done("requested", ["reed-dev"]),
    ]);
    expect([writesSent(g), writesSent(judged)]).toEqual([
      [
        {
          method: "POST",
          url: REQUESTED,
          body: { reviewers: ["moss-dev"], team_reviewers: [] },
        },
      ],
      [
        {
          method: "POST",
          url: REQUESTED,
          body: { reviewers: ["reed-dev"], team_reviewers: [] },
        },
      ],
    ]);
  });
});
