import { describe, expect, test } from "bun:test";

import {
  CheckId,
  ProgramName,
  RoleId,
  TendyId,
  type Hand,
  type Refusal,
} from "../../../../packages/protocol/src/index";
import {
  fakeTurnEvents,
  type FakeTurnEvents,
} from "../../../../packages/programs/src/fake";
import {
  CallName,
  ListenerId,
  ToolkitId,
} from "../../../../packages/tend/src/ids";
import {
  tendyCaller,
  weigh,
  type Checked,
  type Checker,
  type Gated,
  type GatedCall,
  type MadeBy,
  type Ruled,
  type Roster,
  type RosterEntry,
} from "../../../../packages/tend/src/ports";
import {
  fakeChecker,
  fakeLookup,
  fakeRoster,
} from "../../../../packages/tend/src/testing/fakes";
import { FAKE_START, manualClock } from "../../../../packages/world/src/fake";
import { localMachine } from "../../../../packages/world/src/index";
import {
  CHECK_WAIT_MS,
  JOURNAL_SIZE,
  STOP_AFTER,
  WARN_AFTER,
  gate,
  type Safety,
} from "./index";

const SAFETY = ToolkitId.spelled("safety-rules");
const HOME = TendyId.spelled("t-home");
const BUILDER = TendyId.spelled("t-builder");
const FIXER = TendyId.spelled("t-fixer");
const PLANTER = TendyId.spelled("t-planter");
const WORKER = TendyId.spelled("t-worker");
const PERSON: Hand = { kind: "person" };
const CALLER: MadeBy = { kind: "caller" };
const LISTENER: MadeBy = {
  kind: "listener",
  listener: ListenerId.spelled("watch-ci"),
  toolkit: null,
};
const WRITTEN: MadeBy = {
  kind: "written",
  listener: ListenerId.spelled("watch-ci"),
};

const entry = (
  id: TendyId,
  role: string,
  parent: TendyId | null,
): RosterEntry => ({
  id,
  name: id,
  role: RoleId.spelled(role),
  parent,
  machine: localMachine(),
  worktree: null,
  state: { kind: "idle" },
  helping: null,
  reach: "all",
  kept: { kind: "none" },
  turns: 0,
  result: null,
  runsOn: null,
  snooze: { kind: "awake" },
  owing: "nothing",
  generation: 0,
  stall: null,
});

const ENTRIES = [
  entry(HOME, "gardener", null),
  entry(BUILDER, "builder", HOME),
  entry(FIXER, "fixer", HOME),
  entry(PLANTER, "planter", HOME),
  entry(WORKER, "builder", PLANTER),
];

const ALLOWED: Checked = {
  kind: "allowed",
  allowed: [{ reason: "it only reads", by: SAFETY, words: null }],
};
const REFUSED: Checked = {
  kind: "refused",
  reason: "it deletes the checkout",
  by: SAFETY,
  stands: "until the person speaks",
};
const HOLDS = ToolkitId.spelled("holds");
const HELD_WORDS = "a merge-hold is on";
const HELD: Checked = {
  kind: "refused",
  reason: HELD_WORDS,
  by: HOLDS,
  stands: "while what it read is so",
};

const command = (line: string): Gated => ({
  kind: "command",
  line,
  cwd: "/work",
});
const read = (path: string): Gated => ({
  kind: "tool",
  call: CallName.spelled("files.read"),
  input: { path },
  onlyReads: true,
});
const merge: Gated = {
  kind: "tool",
  call: CallName.spelled("holds.merge"),
  input: { pr: 7 },
  onlyReads: false,
};

let made = 0;
const callBy = (tendy: TendyId, gated: Gated, madeBy: MadeBy): GatedCall => {
  made += 1;
  return {
    check: CheckId.spelled(`check-${made}`),
    caller: tendyCaller(ENTRIES.find((one) => one.id === tendy)!),
    gated,
    at: "2026-01-05T09:00:00.000Z",
    madeBy,
  };
};
const by = (tendy: TendyId, gated: Gated): GatedCall =>
  callBy(tendy, gated, CALLER);

const flush = async (): Promise<void> => {
  for (let turn = 0; turn < 20; turn += 1) await Promise.resolve();
};

const refusingRm: Checker = {
  check: async (call) =>
    call.gated.kind === "command" && call.gated.line.startsWith("rm")
      ? REFUSED
      : ALLOWED,
};

const counting = (inner: Checker): Checker & { asked(): number } => {
  let asked = 0;
  return {
    check: (call) => {
      asked += 1;
      return inner.check(call);
    },
    asked: () => asked,
  };
};

const stopsOf = (turns: FakeTurnEvents): { readonly stops: () => number } => {
  let stops = 0;
  const hearing = async (): Promise<void> => {
    for await (const { event } of turns.subscribe(new AbortController().signal))
      if (event.kind === "stopped") stops += 1;
  };
  void hearing();
  return { stops: () => stops };
};

const setup = (checker: Checker, roster = fakeRoster(ENTRIES)) => {
  const clock = manualClock(FAKE_START);
  const turns = fakeTurnEvents();
  const settings = new Map<TendyId, Safety>();
  const asked: TendyId[] = [];
  const ran: Gated[] = [];
  const life = new AbortController();
  const safety = (garden: TendyId): Safety => {
    asked.push(garden);
    return settings.get(garden) ?? "reviewing";
  };
  const kept = gate(
    checker,
    safety,
    fakeLookup(roster),
    turns,
    { clock },
    life.signal,
    () => "unasked",
    (event) => {
      if (event.kind === "ran") ran.push(event.gated);
    },
    { before: [], keep: () => {} },
    { before: [], keep: () => {} },
  );
  const spoke = async (tendy: TendyId): Promise<void> => {
    turns.send(tendy, { kind: "person-said", how: "typed" });
    await flush();
  };
  return {
    kept,
    clock,
    turns,
    settings,
    asked,
    ran,
    spoke,
    life,
    ...stopsOf(turns),
  };
};

describe("gate", () => {
  test("a call the checker allows is allowed with its reasons, one it refuses is refused naming the role, and both are journalled", async () => {
    const { kept } = setup(refusingRm);
    const ls = by(BUILDER, command("ls"));
    const rm = by(BUILDER, command("rm -rf ."));
    expect(await kept.judge(ls, null)).toEqual({
      kind: "allowed",
      allowed: [{ reason: "it only reads", by: SAFETY, words: null }],
    });
    const refused = await kept.judge(rm, null);
    expect(
      refused.kind === "refused" &&
        refused.by === SAFETY &&
        refused.reason.startsWith("it deletes the checkout"),
    ).toBe(true);
    expect(
      kept.journal().map((check) => [check.check, check.decided.kind]),
    ).toEqual([
      [rm.check, "refused"],
      [ls.check, "allowed"],
    ]);
  });

  test("one Tendy's calls are judged in order, the second only after the first settled; two Tendies' calls are judged at once", async () => {
    const checker = fakeChecker.held();
    const { kept } = setup(checker);
    const first = by(BUILDER, command("ls"));
    const second = by(BUILDER, command("pwd"));
    const elsewhere = by(FIXER, command("ls"));
    const judged: string[] = [];
    const one = kept.judge(first, null).then(() => judged.push("first"));
    const two = kept.judge(second, null).then(() => judged.push("second"));
    void kept.judge(elsewhere, null);
    await flush();
    expect(checker.asked().map((call) => call.check)).toEqual([
      first.check,
      elsewhere.check,
    ]);
    checker.answer(first.check, ALLOWED);
    await flush();
    expect(checker.asked().map((call) => call.check)).toEqual([
      first.check,
      elsewhere.check,
      second.check,
    ]);
    checker.answer(second.check, ALLOWED);
    await Promise.all([one, two]);
    expect(judged).toEqual(["first", "second"]);
  });

  test("a check undecided at 45 s answers pending, and the verdict that comes later is journalled", async () => {
    const checker = fakeChecker.held();
    const { kept, clock } = setup(checker);
    const call = by(BUILDER, command("make"));
    const judging = kept.judge(call, null);
    await flush();
    clock.advance(CHECK_WAIT_MS - 1);
    await flush();
    expect(kept.journal()).toEqual([]);
    clock.advance(1);
    expect(await judging).toEqual({ kind: "pending", check: call.check });
    expect(kept.journal()[0]!.decided).toEqual({ kind: "pending" });
    checker.answer(call.check, ALLOWED);
    await flush();
    expect(kept.journal()[0]!.decided).toEqual({
      kind: "allowed",
      allowed: [{ reason: "it only reads", by: SAFETY, words: null }],
    });
  });

  test("a late allow of a read reaches the caller waiting for it and leaves no pass behind", async () => {
    const checker = fakeChecker.held();
    const { kept, clock, ran } = setup(checker);
    const call = by(BUILDER, read("README.md"));
    const judging = kept.judge(call, null);
    await flush();
    clock.advance(CHECK_WAIT_MS);
    await judging;
    const late = kept.late(call.check, null);
    checker.answer(call.check, ALLOWED);
    expect(await late).toEqual({
      kind: "allowed",
      allowed: [{ reason: "it only reads", by: SAFETY, words: null }],
    });
    expect(kept.journal()[0]!.call.gated).not.toHaveProperty("input");
    expect(ran).toEqual([read("README.md")]);
    void kept.judge(by(BUILDER, read("README.md")), null);
    await flush();
    expect(checker.asked()).toHaveLength(2);
  });

  test("a late allow nobody waits for lets the same call run once, without asking the checker", async () => {
    const checker = fakeChecker.held();
    const { kept, clock } = setup(checker);
    const call = by(BUILDER, command("git push"));
    const judging = kept.judge(call, null);
    await flush();
    clock.advance(CHECK_WAIT_MS);
    await judging;
    checker.answer(call.check, ALLOWED);
    await flush();
    expect(await kept.judge(by(BUILDER, command("git push")), null)).toEqual({
      kind: "allowed",
      allowed: [{ reason: "it only reads", by: SAFETY, words: null }],
    });
    void kept.judge(by(BUILDER, command("git push")), null);
    await flush();
    expect(checker.asked()).toHaveLength(2);
  });

  test("a late allow of a turn's call is the turn's: its listener's same call is judged afresh and leaves the pass for the turn", async () => {
    const checker = fakeChecker.held();
    const { kept, clock } = setup(checker);
    const call = by(BUILDER, command("git push"));
    const judging = kept.judge(call, null);
    await flush();
    clock.advance(CHECK_WAIT_MS);
    await judging;
    checker.answer(call.check, ALLOWED);
    await flush();
    void kept.judge(callBy(BUILDER, command("git push"), LISTENER), null);
    await flush();
    const asked = checker.asked().length;
    expect([
      asked,
      await kept.judge(by(BUILDER, command("git push")), null),
      checker.asked().length,
    ]).toEqual([
      2,
      {
        kind: "allowed",
        allowed: [{ reason: "it only reads", by: SAFETY, words: null }],
      },
      2,
    ]);
  });

  test("a late allow after the person spoke runs nothing and leaves no pass", async () => {
    const checker = fakeChecker.held();
    const { kept, clock, spoke } = setup(checker);
    const call = by(BUILDER, read("README.md"));
    const judging = kept.judge(call, null);
    await flush();
    clock.advance(CHECK_WAIT_MS);
    await judging;
    const late = kept.late(call.check, null);
    await spoke(BUILDER);
    checker.answer(call.check, ALLOWED);
    expect(await late).toBeNull();
    void kept.judge(by(BUILDER, read("README.md")), null);
    await flush();
    expect(checker.asked()).toHaveLength(2);
  });

  test("a call refused and repeated unchanged in one stretch is refused by the gate without the checker; after the person speaks it is judged afresh", async () => {
    const checker = counting(refusingRm);
    const { kept, spoke } = setup(checker);
    await kept.judge(by(BUILDER, command("rm -rf .")), null);
    const repeat = await kept.judge(by(BUILDER, command("rm -rf .")), null);
    expect(
      repeat.kind === "refused" &&
        repeat.by === null &&
        repeat.reason.startsWith("This exact call was already refused"),
    ).toBe(true);
    expect(checker.asked()).toBe(1);
    await spoke(BUILDER);
    const afresh = await kept.judge(by(BUILDER, command("rm -rf .")), null);
    expect(afresh.kind === "refused" && afresh.by === SAFETY).toBe(true);
    expect(checker.asked()).toBe(2);
  });

  test("a refusal that stands holds a Tendy's listener and its turns alike: neither asks again until the person speaks", async () => {
    const checker = counting(refusingRm);
    const { kept, spoke } = setup(checker);
    const repeated = (reason: string): boolean =>
      reason.startsWith(
        "This exact call was already refused since the person last spoke.",
      );
    const first = await kept.judge(
      callBy(BUILDER, command("rm -rf ."), LISTENER),
      null,
    );
    const listenerAgain = await kept.judge(
      callBy(BUILDER, command("rm -rf ."), LISTENER),
      null,
    );
    const turnAfter = await kept.judge(by(BUILDER, command("rm -rf .")), null);
    expect([
      first.kind === "refused" && first.by === SAFETY,
      listenerAgain.kind === "refused" &&
        listenerAgain.by === null &&
        repeated(listenerAgain.reason),
      turnAfter.kind === "refused" &&
        turnAfter.by === null &&
        repeated(turnAfter.reason),
      checker.asked(),
    ]).toEqual([true, true, true, 1]);
    await spoke(BUILDER);
    const afresh = await kept.judge(
      callBy(BUILDER, command("rm -rf ."), LISTENER),
      null,
    );
    expect([
      afresh.kind === "refused" && afresh.by === SAFETY,
      checker.asked(),
    ]).toEqual([true, 2]);
  });

  test("a refusal that stands from a Tendy's turn holds its written listener too", async () => {
    const checker = counting(refusingRm);
    const { kept } = setup(checker);
    await kept.judge(by(BUILDER, command("rm -rf .")), null);
    const listened = await kept.judge(
      callBy(BUILDER, command("rm -rf ."), WRITTEN),
      null,
    );
    expect([
      listened.kind === "refused" &&
        listened.by === null &&
        listened.reason.startsWith("This exact call was already refused"),
      checker.asked(),
    ]).toEqual([true, 1]);
  });

  test("a call refused by a ruling that rests on what it read is weighed again on an exact retry, and runs once the supervisor allows it, with no word from the person", async () => {
    const hold = { on: true };
    const checker = counting({ check: async () => (hold.on ? HELD : ALLOWED) });
    const { kept } = setup(checker);
    const first = await kept.judge(by(FIXER, merge), null);
    const again = await kept.judge(by(FIXER, merge), null);
    hold.on = false;
    const runs = await kept.judge(by(FIXER, merge), null);
    expect([
      first.kind === "refused" && first.reason.startsWith(HELD_WORDS),
      again.kind === "refused" &&
        again.by === HOLDS &&
        again.reason.startsWith(HELD_WORDS),
      runs,
      checker.asked(),
    ]).toEqual([true, true, ALLOWED, 3]);
  });

  test("a call refused by a ruling that stands is refused unseen until the person speaks, and an unrelated press on another Tendy's board does not speak for it", async () => {
    const checker = counting(refusingRm);
    const { kept } = setup(checker);
    await kept.judge(by(BUILDER, command("rm -rf .")), null);
    kept.pressed(FIXER);
    const repeat = await kept.judge(by(BUILDER, command("rm -rf .")), null);
    expect([
      repeat.kind === "refused" &&
        repeat.by === null &&
        repeat.reason.startsWith(
          "This exact call was already refused since the person last spoke.",
        ),
      checker.asked(),
    ]).toEqual([true, 1]);
  });

  for (const order of ["the hold heard first", "Safety heard first"])
    test(`a call refused both by a ruling that rests on what it read and by one that stands, ${order}, is remembered as standing`, async () => {
      const held: Ruled = {
        by: HOLDS,
        ruling: {
          kind: "refuse",
          reason: HELD_WORDS,
          stands: "while what it read is so",
        },
      };
      const safety: Ruled = {
        by: SAFETY,
        ruling: {
          kind: "refuse",
          reason: "it deletes the checkout",
          stands: "until the person speaks",
        },
      };
      const checker = counting({
        check: async () =>
          weigh(
            order === "the hold heard first" ? [held, safety] : [safety, held],
          ),
      });
      const { kept } = setup(checker);
      await kept.judge(by(FIXER, merge), null);
      const repeat = await kept.judge(by(FIXER, merge), null);
      expect([
        repeat.kind === "refused" &&
          repeat.reason.startsWith("This exact call was already refused"),
        checker.asked(),
      ]).toEqual([true, 1]);
    });

  test("a Tendy that retries a held call in a loop is asked each time and still stopped by the count of refusals", async () => {
    const checker = counting({ check: async () => HELD });
    const { kept, stops } = setup(checker);
    const judged: string[] = [];
    for (let n = 1; n <= STOP_AFTER; n += 1) {
      const one = await kept.judge(by(FIXER, merge), null);
      judged.push(
        one.kind === "refused" ? one.reason.split("\n\n").at(-1)! : one.kind,
      );
    }
    await flush();
    expect([judged.at(-1), stops(), checker.asked()]).toEqual([
      "This turn is stopped.",
      1,
      STOP_AFTER,
    ]);
  });

  test("a Tendy the count stopped is stopped again in each later turn that is refused before the person speaks: a held call retried turn after turn is asked once a turn, and each turn is told truly that it is stopped", async () => {
    const checker = counting({ check: async () => HELD });
    const { kept, stops, turns } = setup(checker);
    for (let n = 1; n <= STOP_AFTER; n += 1)
      await kept.judge(by(FIXER, merge), null);
    await flush();
    const later: (string | undefined)[] = [];
    for (let turn = 1; turn <= 3; turn += 1) {
      turns.send(FIXER, {
        kind: "ended",
        of: "work",
        how: "stopped",
        on: {
          program: ProgramName.spelled("stand-in"),
          credential: { kind: "own" },
          model: null,
          effort: null,
        },
        begun: { kind: "person" },
        after: "nothing",
        mail: [],
        goesOn: false,
      });
      await flush();
      const one = await kept.judge(by(FIXER, merge), null);
      await flush();
      later.push(
        one.kind === "refused" ? one.reason.split("\n\n").at(-1) : one.kind,
      );
    }
    expect([later, stops(), checker.asked()]).toEqual([
      Array(3).fill("This turn is stopped."),
      4,
      STOP_AFTER + 3,
    ]);
  });

  test("a refusal that rests on what it read and comes late is weighed again on the exact retry", async () => {
    const checker = fakeChecker.held();
    const { kept, clock } = setup(checker);
    const late = by(FIXER, merge);
    const judging = kept.judge(late, null);
    await flush();
    clock.advance(CHECK_WAIT_MS);
    expect((await judging).kind).toBe("pending");
    checker.answer(late.check, HELD);
    await flush();
    const retry = by(FIXER, merge);
    const again = kept.judge(retry, null);
    await flush();
    checker.answer(retry.check, ALLOWED);
    expect([await again, checker.asked().length]).toEqual([ALLOWED, 2]);
  });

  test("a press the person made on a Tendy's board clears its refusals as a line they typed does: the count starts again and a refused call is judged afresh", async () => {
    const checker = counting(refusingRm);
    const { kept } = setup(checker);
    await kept.judge(by(BUILDER, command("rm a")), null);
    await kept.judge(by(BUILDER, command("rm b")), null);
    kept.pressed(BUILDER);
    const afresh = await kept.judge(by(BUILDER, command("rm a")), null);
    expect([
      afresh.kind === "refused" &&
        afresh.by === SAFETY &&
        afresh.reason.includes("refusal 1 since the person last spoke"),
      checker.asked(),
    ]).toEqual([true, 3]);
  });

  test("from the third refusal a Tendy is told to stop and say why in its answer, never to ask the person", async () => {
    const { kept } = setup(refusingRm);
    const tails: string[] = [];
    for (let n = 1; n <= WARN_AFTER; n += 1) {
      const judged = await kept.judge(by(BUILDER, command(`rm ${n}`)), null);
      tails.push(
        judged.kind === "refused"
          ? judged.reason.split("\n\n").at(-1)!
          : judged.kind,
      );
    }
    expect([
      tails.at(-1),
      tails.filter((words) => words.toLowerCase().includes("ask the person")),
    ]).toEqual([
      `WARNING: ${WARN_AFTER} refusals since the person last spoke. Stop attempting refused calls, and say in your answer what was refused and why you needed it; ${STOP_AFTER - WARN_AFTER} more will stop this turn.`,
      [],
    ]);
  });

  test("at the refusal limit Tend stops the Tendy's turn once, and the count starts again when the person speaks", async () => {
    const { kept, stops, spoke } = setup(refusingRm);
    for (let n = 1; n < STOP_AFTER; n += 1)
      await kept.judge(by(BUILDER, command(`rm ${n}`)), null);
    await flush();
    expect(stops()).toBe(0);
    const last = await kept.judge(by(BUILDER, command("rm last")), null);
    expect(
      last.kind === "refused" && last.reason.endsWith("This turn is stopped."),
    ).toBe(true);
    await kept.judge(by(BUILDER, command("rm after")), null);
    await flush();
    expect(stops()).toBe(1);
    await spoke(BUILDER);
    for (let n = 1; n < STOP_AFTER; n += 1)
      await kept.judge(by(BUILDER, command(`rm again ${n}`)), null);
    await flush();
    expect(stops()).toBe(1);
  });

  test("a stop that fails at the limit is said so and tried again at the next refusal, which says the turn is stopped only once it is", async () => {
    const clock = manualClock(FAKE_START);
    const turns = fakeTurnEvents();
    const tried: (Refusal | null)[] = [
      { kind: { kind: "unreachable" }, why: "the link to devbox is down" },
      null,
    ];
    let stops = 0;
    const failingOnce = {
      subscribe: turns.subscribe,
      stop: async (): Promise<Refusal | null> => tried[stops++] ?? null,
    };
    const kept = gate(
      refusingRm,
      () => "reviewing",
      fakeLookup(fakeRoster(ENTRIES)),
      failingOnce,
      { clock },
      new AbortController().signal,
      () => "unasked",
      () => {},
      { before: [], keep: () => {} },
      { before: [], keep: () => {} },
    );
    for (let n = 1; n < STOP_AFTER; n += 1)
      await kept.judge(by(BUILDER, command(`rm ${n}`)), null);
    const tails: string[] = [];
    for (const words of ["rm last", "rm after", "rm later"]) {
      const judged = await kept.judge(by(BUILDER, command(words)), null);
      tails.push(
        judged.kind === "refused"
          ? judged.reason.split("\n\n").at(-1)!
          : judged.kind,
      );
    }
    expect([tails, stops]).toEqual([
      [
        "Tend could not stop this turn (the link to devbox is down): stop now, and say in your answer what was refused and why you needed it.",
        "This turn is stopped.",
        "This turn is stopped.",
      ],
      2,
    ]);
  });

  test("the person's allow once lets that call through once in this stretch, and only the person gives it", async () => {
    const checker = counting(refusingRm);
    const { kept } = setup(checker);
    const refused = by(BUILDER, command("rm -rf ."));
    await kept.judge(refused, null);
    expect(
      kept.allowOnce(refused.check, { kind: "tendy", tendy: BUILDER }),
    ).toEqual({
      kind: "refused",
      refusal: {
        kind: { kind: "denied" },
        why: "Only the person lets a refused call run once.",
      },
    });
    expect(kept.allowOnce(refused.check, PERSON).kind).toBe("done");
    const once = by(BUILDER, command("rm -rf ."));
    expect(await kept.judge(once, null)).toEqual({
      kind: "allowed",
      allowed: [],
    });
    expect(kept.journal()[0]).toMatchObject({
      check: once.check,
      decided: { kind: "once" },
    });
    expect(checker.asked()).toBe(1);
    const used = await kept.judge(by(BUILDER, command("rm -rf .")), null);
    expect(used.kind === "refused" && used.by === SAFETY).toBe(true);
    expect(checker.asked()).toBe(2);
    expect(kept.allowOnce(refused.check, PERSON).kind).toBe("refused");
  });

  test("the person's allow once stays for the next call when the one it let through did not run, and only then", async () => {
    const checker = counting(refusingRm);
    const { kept } = setup(checker);
    const refused = by(BUILDER, command("rm -rf ."));
    await kept.judge(refused, null);
    kept.allowOnce(refused.check, PERSON);
    const judged = async () =>
      (await kept.judge(by(BUILDER, command("rm -rf .")), null)).kind;
    const first = await judged();
    kept.notRun(BUILDER, command("rm -rf ."));
    kept.notRun(BUILDER, command("rm -rf ."));
    const again = [await judged(), await judged()];
    kept.notRun(BUILDER, command("rm -rf ."));
    expect([first, ...again, await judged()]).toEqual([
      "allowed",
      "allowed",
      "refused",
      "refused",
    ]);
  });

  test("the person's allow once that was used does not come back through a call that Safety did not judge", async () => {
    const checker = counting(refusingRm);
    const { kept, settings } = setup(checker);
    const rm = command("rm -rf .");
    const refused = by(BUILDER, rm);
    await kept.judge(refused, null);
    kept.allowOnce(refused.check, PERSON);
    const used = await kept.judge(by(BUILDER, rm), null);
    settings.set(BUILDER, "yolo");
    await kept.judge(by(BUILDER, rm), null);
    kept.notRun(BUILDER, rm);
    settings.set(BUILDER, "reviewing");
    const after = await kept.judge(by(BUILDER, rm), null);
    expect([used.kind, after.kind]).toEqual(["allowed", "refused"]);
  });

  test("the person's allow once on a listener's refused call lets whichever of the Tendy's callers repeats it first through, once", async () => {
    const checker = counting(refusingRm);
    const { kept } = setup(checker);
    const refused = callBy(BUILDER, command("rm -rf ."), LISTENER);
    await kept.judge(refused, null);
    expect(kept.allowOnce(refused.check, PERSON).kind).toBe("done");
    const once = callBy(BUILDER, command("rm -rf ."), LISTENER);
    expect([await kept.judge(once, null), checker.asked()]).toEqual([
      { kind: "allowed", allowed: [] },
      1,
    ]);
    expect(kept.journal()[0]).toMatchObject({
      check: once.check,
      decided: { kind: "once" },
    });
    const turnAfter = await kept.judge(by(BUILDER, command("rm -rf .")), null);
    expect([
      turnAfter.kind === "refused" && turnAfter.by === SAFETY,
      checker.asked(),
    ]).toEqual([true, 2]);
  });

  test("a pass from an earlier stretch is dropped when the person speaks", async () => {
    const checker = counting(refusingRm);
    const { kept, spoke } = setup(checker);
    const refused = by(BUILDER, command("rm -rf ."));
    await kept.judge(refused, null);
    kept.allowOnce(refused.check, PERSON);
    await spoke(BUILDER);
    const judged = await kept.judge(by(BUILDER, command("rm -rf .")), null);
    expect(judged.kind === "refused" && judged.by === SAFETY).toBe(true);
    expect(checker.asked()).toBe(2);
  });

  test("a call joins a check still being decided only when that check began in this stretch", async () => {
    const checker = fakeChecker.held();
    const { kept, clock, spoke } = setup(checker);
    const first = by(BUILDER, command("make"));
    const judging = kept.judge(first, null);
    await flush();
    clock.advance(CHECK_WAIT_MS);
    await judging;
    const joined = kept.judge(by(BUILDER, command("make")), null);
    await flush();
    expect(checker.asked()).toHaveLength(1);
    checker.answer(first.check, ALLOWED);
    expect((await joined).kind).toBe("allowed");
    const older = by(BUILDER, command("make check"));
    const waiting = kept.judge(older, null);
    await flush();
    clock.advance(CHECK_WAIT_MS);
    await waiting;
    await spoke(BUILDER);
    void kept.judge(by(BUILDER, command("make check")), null);
    await flush();
    expect(checker.asked().map((call) => call.gated)).toEqual([
      command("make"),
      command("make check"),
      command("make check"),
    ]);
  });

  test("the person dismisses a refused check and the journal keeps it; nothing else is dismissed", async () => {
    const { kept } = setup(refusingRm);
    const rm = by(BUILDER, command("rm -rf ."));
    const ls = by(BUILDER, command("ls"));
    await kept.judge(rm, null);
    await kept.judge(ls, null);
    expect(kept.dismiss(rm.check, { kind: "tendy", tendy: BUILDER }).kind).toBe(
      "refused",
    );
    expect(kept.dismiss(ls.check, PERSON).kind).toBe("refused");
    expect(kept.dismiss(rm.check, PERSON).kind).toBe("done");
    expect(
      kept.journal().find((check) => check.check === rm.check)!.decided,
    ).toEqual({
      kind: "dismissed",
      reason: "it deletes the checkout",
      by: SAFETY,
    });
    expect(kept.dismiss(rm.check, PERSON).kind).toBe("refused");
  });

  test("a Tendy's Safety is read at its own garden on every call: on yolo the checker is not asked and the call is allowed", async () => {
    const checker = counting(refusingRm);
    const { kept, settings, asked } = setup(checker);
    settings.set(WORKER, "yolo");
    const yolo = by(WORKER, command("rm -rf ."));
    expect(await kept.judge(yolo, null)).toEqual({
      kind: "allowed",
      allowed: [],
    });
    expect(kept.journal()[0]).toMatchObject({
      check: yolo.check,
      decided: { kind: "yolo" },
    });
    expect(checker.asked()).toBe(0);
    expect(
      (await kept.judge(by(BUILDER, command("rm -rf .")), null)).kind,
    ).toBe("refused");
    expect(checker.asked()).toBe(1);
    settings.set(WORKER, "reviewing");
    expect((await kept.judge(by(WORKER, command("rm -rf .")), null)).kind).toBe(
      "refused",
    );
    expect([checker.asked(), asked]).toEqual([2, [WORKER, BUILDER, WORKER]]);
  });

  test("the person's own call reads Safety at the garden pressed on", async () => {
    const { kept, settings, asked } = setup(counting(refusingRm));
    settings.set(PLANTER, "yolo");
    const pressed: GatedCall = {
      ...by(WORKER, command("rm -rf .")),
      caller: { kind: "person", who: PERSON, role: null, garden: PLANTER },
    };
    expect([await kept.judge(pressed, null), asked]).toEqual([
      { kind: "allowed", allowed: [] },
      [PLANTER],
    ]);
  });

  test("a checker that throws ends in a refusal by the gate, never an allow", async () => {
    const { kept } = setup({
      check: async () => {
        throw new Error("the reviewer's model is gone");
      },
    });
    const judged = await kept.judge(by(BUILDER, command("ls")), null);
    expect(judged).toEqual({
      kind: "refused",
      reason:
        "Nobody could judge this call, so it did not run: the reviewer's model is gone",
      by: null,
    });
  });

  test("a checker that never answers ends in pending; a cancelled call rejects at once", async () => {
    const { kept, clock } = setup(fakeChecker.silent());
    const judging = kept.judge(by(BUILDER, command("ls")), null);
    await flush();
    clock.advance(CHECK_WAIT_MS);
    expect((await judging).kind).toBe("pending");
    const cancel = new AbortController();
    const cancelled = kept.judge(by(FIXER, command("ls")), cancel.signal);
    await flush();
    cancel.abort(new Error("the caller left"));
    await expect(cancelled).rejects.toThrow("the caller left");
  });

  test("a verdict after the cancel changes nothing but the journal", async () => {
    const checker = fakeChecker.held();
    const { kept } = setup(checker);
    const cancel = new AbortController();
    const call = by(BUILDER, command("rm -rf ."));
    const cancelled = kept.judge(call, cancel.signal);
    await flush();
    cancel.abort(new Error("stopped"));
    await cancelled.catch(() => null);
    checker.answer(call.check, REFUSED);
    await flush();
    expect(kept.journal()[0]).toMatchObject({
      check: call.check,
      decided: {
        kind: "refused",
        reason: "it deletes the checkout",
        by: SAFETY,
      },
    });
    void kept.judge(by(BUILDER, command("rm -rf .")), null);
    await flush();
    expect(checker.asked()).toHaveLength(2);
  });

  test("a lone standing decision ends when its Tendy leaves the roster", async () => {
    const roster = fakeRoster(ENTRIES);
    const checker = counting(refusingRm);
    const { kept } = setup(checker, roster);
    const check = () =>
      kept.judge(callBy(BUILDER, read("ci.json"), LISTENER), null);
    await check();
    roster.remove(FIXER);
    await check();
    expect(checker.asked()).toBe(1);
    roster.remove(BUILDER);
    roster.put(entry(BUILDER, "builder", HOME));
    await check();
    expect(checker.asked()).toBe(2);
  });

  test("a roster change reads the roster at most once and forgets decisions only for Tendies that left", async () => {
    let changed!: (roster: Roster) => void;
    const checked: TendyId[] = [];
    const checker: Checker = {
      check: (call) => {
        if (call.caller.kind === "tendy") checked.push(call.caller.who.tendy);
        return refusingRm.check(call);
      },
    };
    const { kept } = setup(checker, {
      ...fakeRoster(ENTRIES),
      watch: (seen) => {
        changed = seen;
      },
    });
    const check = async (): Promise<void> => {
      for (const { id } of ENTRIES) {
        const gated = id === FIXER ? command("rm file") : read("ci.json");
        await kept.judge(callBy(id, gated, LISTENER), null);
      }
    };
    await check();
    let reads = 0;
    const remaining = ENTRIES.filter(
      ({ id }) => id !== BUILDER && id !== FIXER,
    ).reverse();
    changed({
      entries: remaining.map((one) => ({
        ...one,
        get id() {
          reads += 1;
          return one.id;
        },
      })),
    });
    expect(reads).toBeLessThanOrEqual(remaining.length);
    changed({ entries: ENTRIES });
    await check();
    expect(checked).toEqual([...ENTRIES.map((one) => one.id), BUILDER, FIXER]);
  });

  test("a listener's exact repeat of an allowed read rides the allow; its other calls are judged, never counted or queued, and a refusal that stands is not asked again", async () => {
    const held = fakeChecker.held();
    const checker = counting({
      check: (call) =>
        call.gated.kind === "command" && call.gated.line === "sleep"
          ? held.check(call)
          : refusingRm.check(call),
    });
    const { kept, stops } = setup(checker);
    await kept.judge(by(BUILDER, read("ci.json")), null);
    expect(
      await kept.judge(callBy(BUILDER, read("ci.json"), LISTENER), null),
    ).toEqual({
      kind: "allowed",
      allowed: [{ reason: "it only reads", by: SAFETY, words: null }],
    });
    expect(checker.asked()).toBe(1);
    void kept.judge(by(BUILDER, command("sleep")), null);
    await flush();
    expect(
      (await kept.judge(callBy(BUILDER, read("other.json"), LISTENER), null))
        .kind,
    ).toBe("allowed");
    expect(checker.asked()).toBe(3);
    const reasons: string[] = [];
    for (let n = 0; n <= STOP_AFTER; n += 1) {
      const refused = await kept.judge(
        callBy(BUILDER, command("rm -rf ."), LISTENER),
        null,
      );
      reasons.push(refused.kind === "refused" ? refused.reason : refused.kind);
    }
    await flush();
    expect([reasons, checker.asked(), stops()]).toEqual([
      [
        "it deletes the checkout",
        ...Array.from(
          { length: STOP_AFTER },
          () =>
            "This exact call was already refused since the person last spoke.",
        ),
      ],
      4,
      0,
    ]);
  });

  test("a listener's repeat of an allowed call that does more than read is judged every time", async () => {
    const checker = counting(refusingRm);
    const { kept } = setup(checker);
    const push: Gated = {
      kind: "tool",
      call: CallName.spelled("repo.push"),
      input: { branch: "work" },
      onlyReads: false,
    };
    await kept.judge(by(BUILDER, push), null);
    await kept.judge(by(BUILDER, command("ls")), null);
    await kept.judge(callBy(BUILDER, push, LISTENER), null);
    await kept.judge(callBy(BUILDER, command("ls"), LISTENER), null);
    expect(checker.asked()).toBe(4);
  });

  test("a call a listener its Tendy wrote makes is judged like a declared listener's: never counted or queued behind the Tendy's own, and only an allowed read rides", async () => {
    const held = fakeChecker.held();
    const checker = counting({
      check: (call) =>
        call.gated.kind === "command" && call.gated.line === "sleep"
          ? held.check(call)
          : refusingRm.check(call),
    });
    const { kept, stops } = setup(checker);
    void kept.judge(by(BUILDER, command("sleep")), null);
    await flush();
    expect(
      (await kept.judge(callBy(BUILDER, read("ci.json"), WRITTEN), null)).kind,
    ).toBe("allowed");
    expect(
      (await kept.judge(callBy(BUILDER, read("ci.json"), WRITTEN), null)).kind,
    ).toBe("allowed");
    expect(checker.asked()).toBe(2);
    const reasons: string[] = [];
    for (let n = 0; n <= STOP_AFTER; n += 1) {
      const refused = await kept.judge(
        callBy(BUILDER, command("rm -rf ."), WRITTEN),
        null,
      );
      reasons.push(refused.kind === "refused" ? refused.reason : refused.kind);
    }
    await flush();
    expect([reasons, checker.asked(), stops()]).toEqual([
      [
        "it deletes the checkout",
        ...Array.from(
          { length: STOP_AFTER },
          () =>
            "This exact call was already refused since the person last spoke.",
        ),
      ],
      3,
      0,
    ]);
  });

  test("once the daemon's life ends the gate hears no more of the person's messages", async () => {
    const checker = counting(refusingRm);
    const { kept, spoke, life } = setup(checker);
    await kept.judge(by(BUILDER, command("rm notes.txt")), null);
    life.abort();
    await spoke(BUILDER);
    await kept.judge(by(BUILDER, command("rm notes.txt")), null);
    expect(checker.asked()).toBe(1);
  });

  test("the journal drops allowed inputs but reports the exact calls that ran", async () => {
    const { kept, settings, ran } = setup(refusingRm);
    const write = {
      kind: "program",
      tool: "Write",
      callKind: "edit",
      subject: "/work/notes.md",
      cwd: "/work",
    } as const;
    const program = {
      ...write,
      input: { file_path: write.subject, content: "notes" },
    };
    const ls = command("ls");
    await kept.judge(by(BUILDER, program), null);
    await kept.judge(by(BUILDER, ls), null);
    settings.set(BUILDER, "yolo");
    await kept.judge(by(BUILDER, merge), null);
    expect(
      kept.journal().map(({ call, decided }) => [call.gated, decided]),
    ).toEqual([
      [
        {
          kind: "tool",
          call: CallName.spelled("holds.merge"),
          onlyReads: false,
        },
        { kind: "yolo" },
      ],
      [ls, ALLOWED],
      [write, ALLOWED],
    ]);
    expect(ran).toEqual([program, ls, merge]);
    expect(ran[0]).toBe(program);
    expect(program.input.content).toBe("notes");
  });

  test("a pending input survives refusal and dismissal for one exact retry", async () => {
    const checker = fakeChecker.held();
    const { kept, clock, ran } = setup(checker);
    const original = by(BUILDER, merge);
    const judging = kept.judge(original, null);
    await flush();
    clock.advance(CHECK_WAIT_MS);
    expect((await judging).kind).toBe("pending");
    expect(kept.journal()[0]!.call).toEqual(original);
    checker.answer(original.check, REFUSED);
    await flush();
    expect(kept.journal()[0]!.call).toEqual(original);
    expect(kept.dismiss(original.check, PERSON).kind).toBe("done");
    expect(kept.journal()[0]!.call).toEqual(original);
    expect(kept.allowOnce(original.check, PERSON).kind).toBe("done");
    const other = by(BUILDER, { ...merge, input: { pr: 8 } });
    const changed = kept.judge(other, null);
    await flush();
    checker.answer(other.check, REFUSED);
    expect((await changed).kind).toBe("refused");
    expect((await kept.judge(by(BUILDER, merge), null)).kind).toBe("allowed");
    expect(kept.journal()[0]!.decided.kind).toBe("once");
    expect(ran).toEqual([merge]);
    expect(kept.journal()[0]!.call.gated).not.toHaveProperty("input");
    expect(kept.allowOnce(original.check, PERSON).kind).toBe("refused");
  });

  test("the journal drops its oldest allow before any refusal", async () => {
    const { kept } = setup(refusingRm);
    const refused = by(BUILDER, command("rm -rf ."));
    await kept.judge(refused, null);
    for (let n = 0; n < JOURNAL_SIZE; n += 1)
      await kept.judge(by(BUILDER, command(`ls ${n}`)), null);
    expect(kept.journal()).toHaveLength(JOURNAL_SIZE);
    expect(kept.journal().at(-1)!.check).toBe(refused.check);
  });
});
