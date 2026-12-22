import { describe, expect, test } from "bun:test";

import {
  questionsOf,
  text,
  type Answer,
  type Call,
  type Json,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import { done } from "../../../../packages/tend/src/answers";
import type { Ruling } from "../../../../packages/tend/src/ports";
import { defineRole } from "../../../../packages/tend/src/role";
import type { Tend } from "../../../../packages/tend/src/tend";
import { defineToolkit } from "../../../../packages/tend/src/toolkit";
import board from "../../../../toolkits/board/index";
import { safetyDaemon } from "../runtime/test-support/bench";
import { ALLOW_VALUE, REFUSE } from "./asked";
import { CHECK_WAIT_MS } from "./index";

const SCRIPT = "keeper.script";

const RUN = "keeper.run";

const DECLARED = {
  needs: "Needs nothing beside it.",
  jobs: [],
  secrets: [],
  listens: [],
  words: {},
  publishes: {},
  base: false,
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
} as const;

const BUILDER = defineRole({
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
});

const REFUSE_IT = {
  kind: "refuse",
  reason: "it deletes files",
  stands: "until the person speaks",
} as const satisfies Ruling;

const ALLOW_IT: Ruling = { kind: "allow", reason: "it reads", words: null };

const planted = async () => {
  const ran: string[] = [];
  const judged: string[] = [];
  const listed: string[] = [];
  const rules: { now: (line: string) => Ruling | Promise<Ruling> } = {
    now: () => ALLOW_IT,
  };
  const keeper = defineToolkit({
    ...DECLARED,
    id: "keeper",
    name: "Keeper",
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
    tools: {
      run: {
        says: "Runs the script.",
        input: {},
        onlyReads: false,
        calledBy: "anyone",
        call: async (tend: Tend): Promise<Answer> => {
          const script = tend.setting(SCRIPT, text);
          if (script.kind === "refused") throw new Error(script.refusal.why);
          const may = await tend.keptCommand({
            setting: SCRIPT,
            line: script.value,
            cwd: script.value.startsWith("browse") ? null : "/",
          });
          if (may.kind !== "done") return may;
          ran.push(script.value);
          return done("ran", script.value);
        },
      },
    },
    supervises: null,
  });
  const notes = defineToolkit({
    ...DECLARED,
    id: "notes",
    name: "Notes",
    settings: [],
    tools: {},
    supervises: {
      covers: "owner",
      supervisors: [
        {
          id: "commands",
          when: async (_tend, call) =>
            call.gated.kind === "command" ? call.gated.line : null,
          then: async (tend, call, line: string): Promise<Ruling> => {
            if ("rulesOnly" in call.madeBy)
              return {
                kind: "review",
                answer: { kind: "unjudged", reason: "" },
              };
            judged.push(line);
            const read = tend.refused();
            if (read.kind === "refused") throw new Error(read.why);
            listed.splice(
              0,
              listed.length,
              ...read.refusals.map((one) => one.call),
            );
            return rules.now(line);
          },
        },
      ],
      helpers: [],
    },
  });
  const b = await safetyDaemon([keeper, notes, board], [BUILDER]);
  return { b, ran, judged, listed, rules };
};

type Planted = Awaited<ReturnType<typeof planted>>;

const idOf = (tend: Tend): TendyId => {
  if (tend.caller.who.kind !== "tendy") throw new Error("no Tendy was worn");
  return tend.caller.who.tendy;
};

const saidIn = (answer: Answer): string => {
  if (answer.kind === "refused") return answer.refusal.why;
  return answer.kind === "queued" ? answer.condition.waitsFor : answer.kind;
};

const chooseAtHome = async (
  { b }: Pick<Planted, "b">,
  value: Json,
): Promise<void> => {
  const written = await b.write(b.home, SCRIPT, value);
  if (written.kind !== "done") throw new Error(JSON.stringify(written));
};

const onlyAsk = async ({ b }: Pick<Planted, "b">): Promise<Call> => {
  await b.acted();
  const [ask, ...more] = b.asks();
  if (ask === undefined || more.length > 0)
    throw new Error(`${b.asks().length} asks are open, not one`);
  return ask;
};

describe("a command kept in a setting, once Safety has judged it", () => {
  test("a refusal asks the person once, naming the setting, the garden, the command and why, however many Tendies need it", async () => {
    const p = await planted();
    p.rules.now = () => REFUSE_IT;
    await chooseAtHome(p, "wipe-everything");
    const [builder, other] = [
      await p.b.wear("builder"),
      await p.b.wear("builder"),
    ];
    const first = saidIn(await builder.call(RUN, {}));
    await p.b.acted();
    const second = saidIn(await other.call(RUN, {}));
    const ask = await onlyAsk(p);
    expect([first, second]).toEqual(
      [1, 2].map(() =>
        [
          "Safety refused the command kept in The script (keeper.script, set in Home), so Tend did not run it: it deletes files",
          "The person has been asked whether to allow it, and it runs the next time it is needed once they do. Only the Tendy refused first is told their answer, so go on with your other work and try this again later.",
        ].join("\n\n"),
      ),
    );
    expect([ask.askedBy, questionsOf(ask)[0]?.question, ask.context]).toEqual([
      "safety",
      "Safety stopped the command kept in The script, set in Home. Let Tend run it?",
      expect.stringMatching(
        /The script \(keeper\.script\), set in Home.*it deletes files[^]*Tend keeps no record of who[^]*wipe-everything/,
      ),
    ]);
    expect([p.ran, p.judged]).toEqual([[], ["wipe-everything"]]);
  });

  test("when the Tendy refused first ends, the next call of another that needs the command asks the person again, and allowing it there lets it run with no second review", async () => {
    const p = await planted();
    p.rules.now = () => REFUSE_IT;
    await chooseAtHome(p, "wipe-everything");
    const first = await p.b.wear("builder");
    const second = await p.b.wear("builder");
    await first.call(RUN, {});
    await p.b.acted();
    await second.call(RUN, {});
    await p.b.endByPerson(idOf(first));
    await p.b.acted();
    const left = p.b.asks().length;
    await second.call(RUN, {});
    const ask = await onlyAsk(p);
    await p.b.answer(ask.id, ALLOW_VALUE);
    const next = await second.call(RUN, {});
    expect([left, ask.from, next.kind, p.ran, p.judged]).toEqual([
      0,
      idOf(second),
      "done",
      ["wipe-everything"],
      ["wipe-everything"],
    ]);
  });

  test("the ask shows the folder the command runs in, or that each run gets a new one", async () => {
    const shown = async (command: string): Promise<string> => {
      const p = await planted();
      p.rules.now = () => REFUSE_IT;
      await chooseAtHome(p, command);
      await (await p.b.wear("builder")).call(RUN, {});
      await p.b.acted();
      return (await onlyAsk(p)).context;
    };
    expect([await shown("wipe"), await shown("browse")]).toEqual([
      expect.stringContaining("│ folder: /\n│ command: wipe"),
      expect.stringContaining(
        "│ folder: a new folder made for each run\n│ command: browse",
      ),
    ]);
  });

  test("the person allowing it through the ask lets the next call run, with no second reviewer, and it stays allowed after a restart", async () => {
    const p = await planted();
    p.rules.now = () => REFUSE_IT;
    await chooseAtHome(p, "wipe-everything");
    const builder = await p.b.wear("builder");
    await builder.call(RUN, {});
    const ask = await onlyAsk(p);
    const answered = await p.b.answer(ask.id, ALLOW_VALUE);
    const next = await builder.call(RUN, {});
    await p.b.restart();
    const after = await (await p.b.wear("builder")).call(RUN, {});
    expect([answered.kind, next.kind, after.kind, p.ran, p.judged]).toEqual([
      "done",
      "done",
      "done",
      ["wipe-everything", "wipe-everything"],
      ["wipe-everything"],
    ]);
  });

  test("the ask can still be answered after a restart", async () => {
    const p = await planted();
    p.rules.now = () => REFUSE_IT;
    await chooseAtHome(p, "wipe-everything");
    const builder = await p.b.wear("builder");
    await builder.call(RUN, {});
    const ask = await onlyAsk(p);
    await p.b.restart();
    const answered = await p.b.answer(ask.id, ALLOW_VALUE);
    const next = await (await p.b.tendOf(idOf(builder))).call(RUN, {});
    expect([answered.kind, next.kind, p.judged.length]).toEqual([
      "done",
      "done",
      1,
    ]);
  });

  test("the person refusing it in the ask stands: no Tendy is asked for again, nobody judges it again, and a new value is judged", async () => {
    const p = await planted();
    p.rules.now = (line) => (line === "wipe-everything" ? REFUSE_IT : ALLOW_IT);
    await chooseAtHome(p, "wipe-everything");
    const builder = await p.b.wear("builder");
    await builder.call(RUN, {});
    await p.b.answer((await onlyAsk(p)).id, REFUSE);
    const again = saidIn(await builder.call(RUN, {}));
    await p.b.acted();
    expect([again, p.b.asks().length, p.judged]).toEqual([
      "The person refused the command kept in The script (keeper.script, set in Home), so Tend did not run it: The person said no when asked.\n\nThis stands until the setting's value changes.",
      0,
      ["wipe-everything"],
    ]);
    await chooseAtHome(p, "tidy-up");
    expect([(await builder.call(RUN, {})).kind, p.judged]).toEqual([
      "done",
      ["wipe-everything", "tidy-up"],
    ]);
  });

  test("the ask closes by itself once the setting holds another value in the garden it was set in, also after a restart, and not when it changes elsewhere", async () => {
    const left = async (
      moves: (p: Planted, garden: TendyId) => Promise<unknown>,
      restarts = false,
    ): Promise<number> => {
      const p = await planted();
      p.rules.now = () => REFUSE_IT;
      await chooseAtHome(p, "wipe-everything");
      const outer = idOf(await p.b.wear("builder"));
      await (await p.b.wear("builder")).call(RUN, {});
      await onlyAsk(p);
      if (restarts) await p.b.restart();
      await moves(p, outer);
      await p.b.acted();
      return p.b.asks().length;
    };
    const cleared = ({ b }: Planted) => b.write(b.home, SCRIPT, null);
    expect([
      await left(cleared),
      await left(cleared, true),
      await left((p) => chooseAtHome(p, "tidy-up")),
      await left((p) => chooseAtHome(p, "wipe-everything")),
      await left(({ b }, garden) => b.write(garden, SCRIPT, "tidy-up")),
    ]).toEqual([0, 0, 0, 1, 1]);
  });

  test("an allowed value is not judged again after a restart, and a refused one is not either", async () => {
    const p = await planted();
    p.rules.now = (line) => (line === "wipe-everything" ? REFUSE_IT : ALLOW_IT);
    const builder = idOf(await p.b.wear("builder"));
    const run = async (): Promise<string> =>
      (await (await p.b.tendOf(builder)).call(RUN, {})).kind;
    await chooseAtHome(p, "tidy-up");
    const allowed = await run();
    await chooseAtHome(p, "wipe-everything");
    const refusedOnce = await run();
    await p.b.restart();
    const refusedAfter = await run();
    await chooseAtHome(p, "tidy-up");
    expect([allowed, refusedOnce, refusedAfter, await run()]).toEqual([
      "done",
      "refused",
      "refused",
      "done",
    ]);
    expect(p.judged).toEqual(["tidy-up", "wipe-everything"]);
  });

  test("the same value set in another garden is judged there afresh", async () => {
    const p = await planted();
    const outer = await p.b.wear("builder");
    const inner = await p.b.wearUnder(idOf(outer), "builder");
    await chooseAtHome(p, "tidy-up");
    await outer.call(RUN, {});
    await p.b.write(idOf(outer), SCRIPT, "tidy-up");
    await inner.call(RUN, {});
    await inner.call(RUN, {});
    expect([p.ran.length, p.judged]).toEqual([3, ["tidy-up", "tidy-up"]]);
  });

  test("with Safety letting every call through it runs unjudged and keeps nothing, so turning review on judges it", async () => {
    const p = await planted();
    p.rules.now = () => REFUSE_IT;
    await chooseAtHome(p, "wipe-everything");
    const builder = await p.b.wear("builder");
    p.b.reviews("yolo");
    const free = await builder.call(RUN, {});
    const before = [...p.judged];
    p.b.reviews("reviewing");
    const reviewed = await builder.call(RUN, {});
    expect([free.kind, before, reviewed.kind, p.judged, p.ran]).toEqual([
      "done",
      [],
      "refused",
      ["wipe-everything"],
      ["wipe-everything"],
    ]);
  });

  test("a review that takes longer than a call waits says Safety is still judging, and its verdict is kept when it lands", async () => {
    const p = await planted();
    const lands = Promise.withResolvers<Ruling>();
    p.rules.now = () => lands.promise;
    await chooseAtHome(p, "tidy-up");
    const builder = await p.b.wear("builder");
    const first = builder.call(RUN, {});
    await p.b.advance(CHECK_WAIT_MS + 1);
    const late = saidIn(await first);
    lands.resolve(ALLOW_IT);
    await p.b.acted();
    expect([late, (await builder.call(RUN, {})).kind, p.judged]).toEqual([
      "Safety to review the command kept in The script (keeper.script, set in Home), which Tend runs once Safety allows it: ask again then",
      "done",
      ["tidy-up"],
    ]);
  });

  test("a review nobody answered asks the person, and the ask closes by itself once a later review allows it", async () => {
    const p = await planted();
    p.rules.now = () => ({
      kind: "review",
      answer: { kind: "unjudged", reason: "its reviewer did not answer" },
    });
    await chooseAtHome(p, "tidy-up");
    const builder = await p.b.wear("builder");
    await builder.call(RUN, {});
    await onlyAsk(p);
    p.rules.now = () => ALLOW_IT;
    const next = await builder.call(RUN, {});
    await p.b.acted();
    expect([next.kind, p.b.asks().length, p.judged.length]).toEqual([
      "done",
      0,
      2,
    ]);
  });

  test("the person allowing it while a later review is under way stands, whatever that review says", async () => {
    const p = await planted();
    p.rules.now = () => ({
      kind: "review",
      answer: { kind: "unjudged", reason: "its reviewer did not answer" },
    });
    await chooseAtHome(p, "tidy-up");
    const builder = await p.b.wear("builder");
    await builder.call(RUN, {});
    const ask = await onlyAsk(p);
    const lands = Promise.withResolvers<Ruling>();
    p.rules.now = () => lands.promise;
    const under = builder.call(RUN, {});
    await p.b.acted();
    await p.b.answer(ask.id, ALLOW_VALUE);
    lands.resolve(REFUSE_IT);
    expect([(await under).kind, (await builder.call(RUN, {})).kind]).toEqual([
      "done",
      "done",
    ]);
  });

  test("a refusal no decision of the person changes stands without asking them", async () => {
    const p = await planted();
    p.rules.now = () => ({ ...REFUSE_IT, remember: false });
    await chooseAtHome(p, "read-the-key");
    const builder = await p.b.wear("builder");
    const said = [
      saidIn(await builder.call(RUN, {})),
      saidIn(await builder.call(RUN, {})),
    ];
    await p.b.acted();
    expect([said, p.b.asks().length, p.judged.length]).toEqual([
      [1, 2].map(
        () =>
          "Safety refused the command kept in The script (keeper.script, set in Home), so Tend did not run it: it deletes files\n\nThis stands until the setting's value changes.",
      ),
      0,
      1,
    ]);
  });

  test("what Safety refused lists it with its setting, and an allow for the setting does not let a Tendy run the same words itself", async () => {
    const p = await planted();
    p.rules.now = () => REFUSE_IT;
    await chooseAtHome(p, "wipe-everything");
    const builder = await p.b.wear("builder");
    await builder.call(RUN, {});
    await p.b.answer((await onlyAsk(p)).id, ALLOW_VALUE);
    const own = await builder.run("wipe-everything");
    expect([own.kind, p.listed]).toEqual([
      "refused",
      ["The script: wipe-everything"],
    ]);
  });

  test("the person writing to the Tendy clears what Safety asked about its own calls, and leaves the ask about the setting", async () => {
    const p = await planted();
    p.rules.now = () => REFUSE_IT;
    await chooseAtHome(p, "wipe-everything");
    const builder = await p.b.wear("builder");
    await builder.call(RUN, {});
    const kept = await onlyAsk(p);
    await builder.run("rm -r notes");
    await p.b.acted();
    const before = p.b.asks().length;
    await p.b.tell(idOf(builder), "go on");
    await p.b.acted();
    expect([before, p.b.asks().map((ask) => ask.id)]).toEqual([2, [kept.id]]);
  });

  test("the person's refusal ends once the setting holds another value, though nothing ran meanwhile: the first value saved again asks them again, with no second review", async () => {
    const p = await planted();
    p.rules.now = () => REFUSE_IT;
    await chooseAtHome(p, "wipe-everything");
    const builder = await p.b.wear("builder");
    await builder.call(RUN, {});
    await p.b.answer((await onlyAsk(p)).id, REFUSE);
    await chooseAtHome(p, "tidy-up");
    await chooseAtHome(p, "wipe-everything");
    const again = (await builder.call(RUN, {})).kind;
    const ask = await onlyAsk(p);
    await p.b.answer(ask.id, ALLOW_VALUE);
    expect([again, (await builder.call(RUN, {})).kind, p.judged]).toEqual([
      "refused",
      "done",
      ["wipe-everything"],
    ]);
  });

  test("a setting changed while its value is under review leaves no ask about the value it no longer holds", async () => {
    const p = await planted();
    const lands = Promise.withResolvers<Ruling>();
    p.rules.now = () => lands.promise;
    await chooseAtHome(p, "wipe-everything");
    const builder = await p.b.wear("builder");
    const under = builder.call(RUN, {});
    await p.b.acted();
    await chooseAtHome(p, "tidy-up");
    lands.resolve(REFUSE_IT);
    const said = saidIn(await under);
    await p.b.acted();
    expect([said.includes("has been asked"), p.b.asks()]).toEqual([false, []]);
  });
});
