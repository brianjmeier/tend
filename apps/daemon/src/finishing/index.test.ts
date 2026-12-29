import { describe, expect, test } from "bun:test";
import {
  defineRole,
  type Assignment,
  type Json,
  type ListenerDeclaration,
  type Tend,
} from "../../../../packages/tend/src/index";
import {
  garden,
  type Garden,
} from "../../../../packages/tend/src/testing/index";
import {
  answer,
  detailOf,
  head,
  ok,
  pull,
  startOf,
  TEND,
  type Pull,
  onGitHub,
} from "../../../../toolkits/github/fixtures";
import github from "../../../../toolkits/github/index";
import pr from "../../../../toolkits/pr/index";
import { WATCH } from "../../../../toolkits/pr/acting";
import { keyOf } from "../../../../toolkits/pr/record";
import { WATCH_LOOK_MS } from "../../../../toolkits/pr/watch";
import {
  CallId,
  GARDENER,
  ProgramName,
  type Hand,
  type Showing,
  ResultId,
  RoleId,
  TendyId,
  type Answer,
  type TendyId as Tendy,
  type TendyResult,
} from "../../../../packages/protocol/src/index";
import { fakeTurnEvents } from "../../../../packages/programs/src/fake";
import { manualClock } from "../../../../packages/world/src/fake";
import type {
  After,
  Begun,
  Route,
  TurnEvent,
} from "../../../../packages/programs/src/index";
import { done, queued, refused } from "../../../../packages/tend/src/answers";
import {
  callName,
  ToolkitId,
  ToolName,
  type CallName,
} from "../../../../packages/tend/src/ids";
import type {
  Cause,
  Excused,
  RosterEntry,
} from "../../../../packages/tend/src/ports";
import {
  finishedOf,
  firstRound,
  obligationsOnly,
  type Finishing,
} from "../tendies/finishing";
import { restsOn } from "../tendies/rests";
import {
  finishedWords,
  finishing,
  RESULT_LOOK,
  IDLE_AGAIN,
  idleReminder,
  idleTwiceWords,
  stalledOwingWords,
  stillOwedWords,
  unkeptFailure,
  unkeptReminder,
  unremindedFailure,
  unremindedWords,
} from "./index";

const TOP = TendyId.spelled("t-top");
const LEAD = TendyId.spelled("t-lead");
const CHILD = TendyId.spelled("t-child");
const GRAND = TendyId.spelled("t-grand");
const LONE = TendyId.spelled("t-lone");

const NAMES: Readonly<Record<string, string>> = {
  [TOP]: "oak",
  [LEAD]: "fern",
  [CHILD]: "moss",
  [GRAND]: "sorrel",
  [LONE]: "thistle",
};

const ON: Route = {
  program: ProgramName.spelled("stand-in"),
  credential: { kind: "own" },
  model: null,
  effort: null,
};

const BY_STARTER: Begun = { kind: "tendy", tendy: LEAD };

const HAND_IN = callName(
  ToolkitId.spelled("build"),
  ToolName.spelled("handIn"),
);
const STOP = callName(ToolkitId.spelled("build"), ToolName.spelled("stop"));

const ASSIGNER: Hand = { kind: "tendy", tendy: TOP };

const CHORES = ToolkitId.spelled("chores");

const DATABASES = ToolkitId.spelled("databases");

const AT = Date.parse("2026-12-07T12:00:00.000Z");

const HOUR = 3_600_000;

const REMINDER = `finishing/${CHILD}/1/reminder`;

const TOLD_IDLE = `finishing/${CHILD}/1/idle`;

const ended = (
  begun: Begun,
  after: After,
  how: "itself" | "stopped" = "itself",
): TurnEvent => ({
  kind: "ended",
  of: "work",
  how,
  on: ON,
  begun,
  after,
  mail: [],
  goesOn: false,
});

const BY_TEND: Begun = { kind: "tend" };

const WORKING: RosterEntry["state"] = {
  kind: "working",
  verb: "working",
  silentFor: null,
};

const IDLE = ended(BY_TEND, "nothing");

const startedBy = (begun: Begun): TurnEvent => ({
  kind: "started",
  of: "work",
  begun,
});

const entry = (
  id: Tendy,
  parent: Tendy | null,
  result: TendyResult | null,
  state: RosterEntry["state"],
): RosterEntry => ({
  id,
  name: NAMES[id]!,
  role: parent === null ? GARDENER : RoleId.spelled("builder"),
  parent,
  machine: "local" as RosterEntry["machine"],
  worktree: null,
  state,
  helping: null,
  reach: "all",
  kept: { kind: "none" },
  turns: 1,
  result,
  runsOn: null,
  snooze: { kind: "awake" },
  owing: "nothing",
  generation: 0,
  stall: null,
});

const resultOf = (id: string, outcome: string, words: string): TendyResult => ({
  id: ResultId.spelled(id),
  outcome,
  words,
  at: "2026-12-07T12:00:00.000Z",
});

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 10; turn += 1)
    await new Promise<void>((resolve) => {
      setImmediate(resolve);
    });
};

type Sent = {
  readonly to: Tendy;
  readonly words: string;
  readonly key: string;
};

type Shape = {
  readonly parts: ReadonlyMap<Tendy, Finishing>;
  readonly entries: readonly RosterEntry[];
};

const bench = (shape: Shape) => {
  const turns = fakeTurnEvents();
  const parts = new Map<Tendy, Finishing>(shape.parts);
  const entries = new Map<Tendy, RosterEntry>(
    shape.entries.map((one) => [one.id, one]),
  );
  const busy = new Set<Tendy>();
  const approvals = new Set<Tendy>();
  const keys = new Set<string>();
  const sent: Sent[] = [];
  const shown: { readonly tendy: Tendy; readonly look: Showing }[] = [];
  const tried: string[] = [];
  const answers = new Map<Tendy, () => Promise<Answer>>();
  const failing: {
    keep: boolean;
    send: boolean;
    show: boolean;
    keepsBeforeBreak: number | null;
  } = { keep: false, send: false, show: false, keepsBeforeBreak: null };
  const reported: string[] = [];
  const owed = new Map<Tendy, readonly CallName[]>();
  let snapshots = 0;
  const clock = manualClock(AT);
  const unheld = new Map<ToolkitId, "unheld" | "unloaded">();
  const open = () =>
    finishing({
      turns,
      roster: () => {
        snapshots += 1;
        return { entries: [...entries.values()] };
      },
      rests: restsOn({
        entry: (tendy) => entries.get(tendy) ?? null,
        own: (tendy) => {
          const state = entries.get(tendy)?.state;
          return busy.has(tendy)
            ? WORKING
            : state?.kind === "stoppedByDaemon"
              ? state
              : null;
        },
        background: () => false,
        approving: (tendy) =>
          approvals.has(tendy)
            ? {
                ask: CallId.spelled("c-proposal"),
                since: "2026-12-07T12:00:00.000Z",
              }
            : null,
        started: (tendy) =>
          [...entries.keys()].filter((one) => {
            const part = parts.get(one);
            return part !== undefined && part.starter === tendy;
          }),
        holder: (_entry, toolkit) => unheld.get(toolkit) ?? "held",
        when: (until) => `until ${until}`,
        now: () => clock.now(),
      }),
      kept: (tendy) => parts.get(tendy) ?? "none",
      keep: async (tendy, kept) => {
        const broken =
          failing.keep ||
          (failing.keepsBeforeBreak !== null && failing.keepsBeforeBreak <= 0);
        if (failing.keepsBeforeBreak !== null) failing.keepsBeforeBreak -= 1;
        if (broken) throw new Error("the daemon stopped");
        parts.set(tendy, kept);
      },
      send: async (to, words, key) => {
        if (failing.send) throw new Error("the daemon stopped before it sent");
        tried.push(key);
        const answered = answers.get(to);
        if (answered !== undefined) return answered();
        if (keys.has(key)) return done("mailed", to);
        keys.add(key);
        sent.push({ to, words, key });
        return done("mailed", to);
      },
      show: async (tendy, look) => {
        if (failing.show) throw new Error("the board could not be written");
        shown.push({ tendy, look });
        return done("shown", tendy);
      },
      owes: (one) => owed.get(one.id) ?? [],
      own: (_what, work) => {
        void work(new AbortController().signal).catch((error: unknown) =>
          reported.push(String(error)),
        );
      },
      clock,
      report: (what, error) => {
        reported.push(`${what}: ${String(error)}`);
      },
    });
  let life = new AbortController();
  let owned = open();
  let following = owned.follow(life.signal);
  owned.resume();
  const stop = async (): Promise<void> => {
    life.abort();
    await following;
  };
  return {
    snapshots: () => snapshots,
    waitFor: (who: Tendy, peer: Tendy) =>
      owned.waitForResult(who, peer, null, false),
    observed: () => owned.observed({ entries: [...entries.values()] }),
    unheld,
    advance: (ms: number): void => {
      clock.advance(ms);
    },
    parts,
    runs: busy,
    approvals,
    sent,
    shown,
    tried,
    answers,
    failing,
    reported,
    owed,
    assigned: async (tendy: Tendy): Promise<void> => {
      owned.assigned(tendy, ASSIGNER, null);
      await settle();
    },
    oblige: async (
      tendy: Tendy,
      key: string,
      generation: string,
      words: string,
      toolkit = CHORES,
    ): Promise<"held" | "assigned"> => {
      const about = { toolkit, key, generation, words };
      const held = owned.again(tendy, about);
      if (!held) owned.assigned(tendy, ASSIGNER, about);
      await settle();
      return held ? "held" : "assigned";
    },
    unstall: async (tendy: Tendy, how: "remind" | "rest"): Promise<string> => {
      const answer = owned.unstall(tendy, how);
      await settle();
      return answer.kind;
    },
    clear: async (
      tendy: Tendy,
      key: string,
      toolkit = CHORES,
    ): Promise<void> => {
      owned.settled(tendy, { toolkit, key });
      await settle();
    },
    promise: async (
      tendy: Tendy,
      key: string,
      words: string,
      within: number,
      toolkit = CHORES,
      excuses: Excused = "everything",
    ): Promise<void> => {
      owned.promised(tendy, {
        toolkit,
        key,
        words,
        until: new Date(clock.now() + within).toISOString(),
        excuses,
      });
      await settle();
    },
    unpromise: async (
      tendy: Tendy,
      key: string,
      how: "mailed" | "dropped",
      toolkit = CHORES,
    ): Promise<void> => {
      owned.unpromised(tendy, { toolkit, key }, how);
      await settle();
    },
    snoozed: (tendy: Tendy, until: number, holder: Tendy): void => {
      const was = entries.get(tendy)!;
      entries.set(tendy, {
        ...was,
        snooze: {
          kind: "snoozed",
          until: new Date(until).toISOString(),
          with: holder,
          grewIn: was.parent ?? tendy,
        },
      });
    },
    wokeAtOnce: (tendy: Tendy): void => {
      entries.set(tendy, { ...entries.get(tendy)!, snooze: { kind: "awake" } });
      owned.woke(tendy);
    },
    woke: async (tendy: Tendy): Promise<void> => {
      entries.set(tendy, { ...entries.get(tendy)!, snooze: { kind: "awake" } });
      owned.woke(tendy);
      await settle();
    },
    turn: async (
      tendy: Tendy,
      ...events: readonly TurnEvent[]
    ): Promise<void> => {
      for (const event of events) turns.send(tendy, event);
      await settle();
    },
    leave: async (tendy: Tendy, result: TendyResult): Promise<void> => {
      entries.set(tendy, { ...entries.get(tendy)!, result });
      owned.resulted(tendy);
      await settle();
    },
    leftWhileDown: (tendy: Tendy, result: TendyResult): void => {
      entries.set(tendy, { ...entries.get(tendy)!, result });
    },
    working: (tendy: Tendy): void => {
      entries.set(tendy, {
        ...entries.get(tendy)!,
        state: { kind: "working", verb: "reading", silentFor: null },
      });
    },
    cut: (tendy: Tendy): void => {
      entries.set(tendy, {
        ...entries.get(tendy)!,
        state: { kind: "stoppedByDaemon", revival: { kind: "untried" } },
      });
    },
    unrevived: async (tendy: Tendy): Promise<void> => {
      entries.set(tendy, {
        ...entries.get(tendy)!,
        state: {
          kind: "stoppedByDaemon",
          revival: { kind: "refused", why: "its role is gone" },
        },
      });
      owned.unrevived(tendy);
      await settle();
    },
    gone: (tendy: Tendy): void => {
      entries.delete(tendy);
    },
    forget: (tendy: Tendy): void => {
      entries.delete(tendy);
      parts.delete(tendy);
      owned.forget(tendy);
    },
    nothingFollows: async (tendy: Tendy): Promise<void> => {
      owned.nothingFollows(tendy);
      await settle();
    },
    endedUnder: async (tendy: Tendy, starter: Tendy): Promise<void> => {
      entries.delete(tendy);
      parts.delete(tendy);
      owned.forget(tendy);
      owned.childEnded(starter);
      await settle();
    },
    restored: (back: RosterEntry): void => {
      entries.set(back.id, back);
    },
    stop,
    restart: async (): Promise<void> => {
      await stop();
      life = new AbortController();
      owned = open();
      following = owned.follow(life.signal);
      owned.resume();
      await settle();
    },
  };
};

const startCause = (by: Tendy): Cause => ({
  kind: "start",
  by: { kind: "tendy", tendy: by },
});

const started = (by: Tendy): Finishing => firstRound(by, 1, startCause(by));

const roundOf = (
  part: Finishing | undefined,
): { readonly n: number; readonly state: string } | undefined =>
  part === undefined ? undefined : { n: part.round.n, state: part.round.state };

const family = (child: TendyResult | null) =>
  bench({
    parts: new Map([[CHILD, started(LEAD)]]),
    entries: [
      entry(LEAD, null, null, { kind: "idle" }),
      entry(CHILD, LEAD, child, { kind: "idle" }),
    ],
  });

const DONE = resultOf("r-1", "done", "The shelf holds the jam.");

describe("a Tendy started to tell its starter wakes it once when it finishes", () => {
  test("startup delivers pending results from one roster and a later result sees the starter has left", async () => {
    const b = bench({
      parts: new Map([
        [CHILD, started(LEAD)],
        [GRAND, started(CHILD)],
        [LONE, started(LEAD)],
      ]),
      entries: [
        entry(LEAD, null, null, { kind: "idle" }),
        entry(CHILD, LEAD, DONE, { kind: "idle" }),
        entry(GRAND, CHILD, DONE, { kind: "idle" }),
        entry(LONE, LEAD, null, { kind: "idle" }),
      ],
    });
    await settle();
    const startup = b.snapshots();
    b.gone(LEAD);
    await b.leave(LONE, DONE);
    await b.stop();
    expect([
      startup,
      b.snapshots(),
      b.sent.map((one) => one.to),
      b.parts.get(LONE)?.told,
    ]).toEqual([1, 2, [LEAD, CHILD], { kind: "result", id: DONE.id }]);
  });

  test("a result followed by a turn end mails the starter once, keyed by the result; a second end with the same result mails nothing", async () => {
    const b = family(DONE);
    await b.turn(CHILD, IDLE);
    await b.turn(CHILD, IDLE);
    await b.stop();
    expect([b.tried, b.sent]).toEqual([
      [`finishing/${CHILD}/result/r-1`],
      [
        {
          to: LEAD,
          words: finishedWords("moss", "done", "The shelf holds the jam."),
          key: `finishing/${CHILD}/result/r-1`,
        },
      ],
    ]);
  });

  test("a result is mailed even while background work runs and the Tendy is busy", async () => {
    const b = family(DONE);
    b.runs.add(CHILD);
    await b.turn(CHILD, ended({ kind: "tend" }, "background"));
    await b.stop();
    expect(b.sent.map((one) => one.to)).toEqual([LEAD]);
  });

  test("with no result: the first idle reminds the Tendy, the second tells its starter it went idle twice, and the third mails nothing", async () => {
    const b = family(null);
    await b.turn(CHILD, IDLE);
    await b.turn(CHILD, IDLE);
    await b.turn(CHILD, IDLE);
    await b.stop();
    expect(b.sent).toEqual([
      {
        to: CHILD,
        words: idleReminder([], "fern"),
        key: `finishing/${CHILD}/1/reminder`,
      },
      {
        to: LEAD,
        words: idleTwiceWords("moss"),
        key: `finishing/${CHILD}/1/idle`,
      },
    ]);
  });

  test("waiting on a board approval does not consume the reminder or flag the Builder as idle", async () => {
    const b = family(null);
    b.approvals.add(CHILD);
    await b.turn(CHILD, IDLE);
    await b.turn(CHILD, IDLE);
    await b.turn(CHILD, { kind: "background", work: "none" });
    expect(b.sent).toEqual([]);
    b.approvals.delete(CHILD);
    b.approvals.add(LEAD);
    await b.turn(CHILD, IDLE);
    await b.stop();
    expect(b.sent.map((one) => one.key)).toEqual([
      `finishing/${CHILD}/1/reminder`,
    ]);
  });

  test("mail queued, background work running, or a busy Tendy leave the idle path alone; background work ending with no turn open judges it", async () => {
    const b = family(null);
    await b.turn(CHILD, ended({ kind: "tend" }, "queued"));
    await b.turn(CHILD, ended({ kind: "tend" }, "background"));
    b.runs.add(CHILD);
    await b.turn(CHILD, IDLE);
    const waited = [...b.sent];
    b.runs.delete(CHILD);
    await b.turn(CHILD, { kind: "background", work: "none" });
    await b.stop();
    expect([waited, b.sent.map((one) => one.key)]).toEqual([
      [],
      [`finishing/${CHILD}/1/reminder`],
    ]);
  });

  test("background work ending while a turn is open judges nothing", async () => {
    const b = family(null);
    await b.turn(CHILD, startedBy(BY_STARTER), {
      kind: "background",
      work: "none",
    });
    await b.stop();
    expect(b.sent).toEqual([]);
  });

  test("a Tendy whose child's round is open waits; once the child is told, its own next end is judged", async () => {
    const b = bench({
      parts: new Map([
        [LEAD, started(TOP)],
        [CHILD, started(LEAD)],
      ]),
      entries: [
        entry(TOP, null, null, { kind: "idle" }),
        entry(LEAD, TOP, null, { kind: "idle" }),
        entry(CHILD, LEAD, null, { kind: "idle" }),
      ],
    });
    await b.turn(LEAD, IDLE);
    const waiting = [...b.sent];
    await b.leave(CHILD, DONE);
    await b.turn(LEAD, IDLE);
    await b.stop();
    expect([waiting, b.sent.map((one) => [one.to, one.key])]).toEqual([
      [],
      [
        [LEAD, `finishing/${CHILD}/result/r-1`],
        [LEAD, `finishing/${LEAD}/1/reminder`],
      ],
    ]);
  });

  test("a child that left its result and now works on something else does not excuse its starter's owed result", async () => {
    const b = bench({
      parts: new Map([
        [LEAD, started(TOP)],
        [CHILD, started(LEAD)],
      ]),
      entries: [
        entry(TOP, null, null, { kind: "idle" }),
        entry(LEAD, TOP, null, { kind: "idle" }),
        entry(CHILD, LEAD, null, { kind: "idle" }),
      ],
    });
    await b.leave(CHILD, DONE);
    b.working(CHILD);
    await b.turn(LEAD, IDLE);
    await b.stop();
    expect(b.sent.map((one) => one.key)).toEqual([
      `finishing/${CHILD}/result/r-1`,
      `finishing/${LEAD}/1/reminder`,
    ]);
  });

  test("a child that left its result and is mailed again by its starter excuses the starter while it works on that mail", async () => {
    const b = bench({
      parts: new Map([
        [LEAD, started(TOP)],
        [CHILD, { ...started(LEAD), starterRound: 1 }],
      ]),
      entries: [
        entry(TOP, null, null, { kind: "idle" }),
        entry(LEAD, TOP, null, { kind: "idle" }),
        entry(CHILD, LEAD, null, { kind: "idle" }),
      ],
    });
    await b.leave(CHILD, DONE);
    await b.turn(CHILD, startedBy(BY_STARTER));
    b.working(CHILD);
    await b.turn(LEAD, IDLE);
    await b.stop();
    expect([b.sent.map((one) => one.key), roundOf(b.parts.get(CHILD))]).toEqual(
      [[`finishing/${CHILD}/result/r-1`], { n: 2, state: "open" }],
    );
  });

  test("a child a restart cut excuses its starter while its revival is untried, and not once the revival is refused", async () => {
    const b = bench({
      parts: new Map([
        [LEAD, started(TOP)],
        [CHILD, started(LEAD)],
      ]),
      entries: [
        entry(TOP, null, null, { kind: "idle" }),
        entry(LEAD, TOP, null, { kind: "idle" }),
        entry(CHILD, LEAD, null, {
          kind: "working",
          verb: "reading",
          silentFor: null,
        }),
      ],
    });
    b.cut(CHILD);
    await b.turn(LEAD, IDLE);
    const untried = [...b.sent];
    await b.unrevived(CHILD);
    await b.turn(LEAD, IDLE);
    await b.stop();
    expect([untried, b.sent.map((one) => one.key)]).toEqual([
      [],
      [`finishing/${LEAD}/1/reminder`, `finishing/${LEAD}/1/idle`],
    ]);
  });

  test("a starter excused by a working child is reminded once when a restart cuts the child and its revival is refused, and neither the restart nor a second refusal sends more", async () => {
    const b = bench({
      parts: new Map([
        [LEAD, started(TOP)],
        [CHILD, started(LEAD)],
      ]),
      entries: [
        entry(TOP, null, null, { kind: "idle" }),
        entry(LEAD, TOP, null, { kind: "idle" }),
        entry(CHILD, LEAD, null, {
          kind: "working",
          verb: "reading",
          silentFor: null,
        }),
      ],
    });
    await b.turn(LEAD, IDLE);
    const excused = [...b.sent];
    b.cut(CHILD);
    await b.restart();
    const restarted = [...b.sent];
    await b.unrevived(CHILD);
    await b.restart();
    await b.unrevived(CHILD);
    await b.stop();
    expect([
      excused,
      restarted,
      b.sent.map((one) => one.key),
      roundOf(b.parts.get(LEAD)),
    ]).toEqual([
      [],
      [],
      [`finishing/${LEAD}/1/reminder`],
      { n: 1, state: "reminded" },
    ]);
  });

  test("a child stopped by the person closes its round, and its starter, excused until then and at rest, is reminded once", async () => {
    const b = bench({
      parts: new Map([
        [LEAD, started(TOP)],
        [CHILD, started(LEAD)],
      ]),
      entries: [
        entry(TOP, null, null, { kind: "idle" }),
        entry(LEAD, TOP, null, { kind: "idle" }),
        entry(CHILD, LEAD, null, {
          kind: "working",
          verb: "reading",
          silentFor: null,
        }),
      ],
    });
    await b.turn(LEAD, IDLE);
    const excused = [...b.sent];
    await b.turn(CHILD, ended({ kind: "person" }, "nothing", "stopped"));
    await b.stop();
    expect([excused, b.sent.map((one) => one.key)]).toEqual([
      [],
      [`finishing/${LEAD}/1/reminder`],
    ]);
  });

  test("a child whose end completes after its starter came to rest no longer excuses it: the starter is reminded once when the end completes", async () => {
    const b = bench({
      parts: new Map([
        [LEAD, started(TOP)],
        [CHILD, started(LEAD)],
      ]),
      entries: [
        entry(TOP, null, null, { kind: "idle" }),
        entry(LEAD, TOP, null, { kind: "idle" }),
        entry(CHILD, LEAD, null, { kind: "idle" }),
      ],
    });
    await b.turn(LEAD, IDLE);
    const excused = [...b.sent];
    await b.endedUnder(CHILD, LEAD);
    await b.stop();
    expect([excused, b.sent.map((one) => one.key)]).toEqual([
      [],
      [`finishing/${LEAD}/1/reminder`],
    ]);
  });

  test("a child started for an earlier assignment does not excuse the result owed for the assignment that followed", async () => {
    const b = bench({
      parts: new Map([
        [LEAD, started(TOP)],
        [CHILD, { ...started(LEAD), starterRound: 1 }],
      ]),
      entries: [
        entry(TOP, null, null, { kind: "idle" }),
        entry(LEAD, TOP, null, { kind: "idle" }),
        entry(CHILD, LEAD, null, {
          kind: "working",
          verb: "reading",
          silentFor: null,
        }),
      ],
    });
    await b.turn(LEAD, IDLE);
    const waited = [...b.sent];
    await b.assigned(LEAD);
    await b.turn(LEAD, IDLE);
    await b.stop();
    expect([waited, b.sent.map((one) => one.key)]).toEqual([
      [],
      [`finishing/${LEAD}/2/reminder`],
    ]);
  });

  test("a child kept before rounds were recorded with it still excuses its starter while it owes a result", async () => {
    const b = bench({
      parts: new Map([
        [LEAD, started(TOP)],
        [CHILD, { ...started(LEAD), starterRound: null }],
      ]),
      entries: [
        entry(TOP, null, null, { kind: "idle" }),
        entry(LEAD, TOP, null, { kind: "idle" }),
        entry(CHILD, LEAD, null, { kind: "idle" }),
      ],
    });
    await b.assigned(LEAD);
    await b.turn(LEAD, IDLE);
    await b.stop();
    expect(b.sent).toEqual([]);
  });

  test("a child its starter mails again after its result works on the starter's current round, so it excuses that round until it answers", async () => {
    const b = bench({
      parts: new Map([
        [LEAD, started(TOP)],
        [CHILD, { ...started(LEAD), starterRound: 1 }],
      ]),
      entries: [
        entry(TOP, null, null, { kind: "idle" }),
        entry(LEAD, TOP, null, { kind: "idle" }),
        entry(CHILD, LEAD, null, { kind: "idle" }),
      ],
    });
    await b.leave(CHILD, DONE);
    await b.assigned(LEAD);
    await b.turn(CHILD, startedBy(BY_STARTER), ended(BY_STARTER, "nothing"));
    const reopened = b.parts.get(CHILD);
    await b.turn(LEAD, IDLE);
    await b.stop();
    expect([
      roundOf(reopened),
      reopened?.starterRound,
      b.sent.map((one) => one.key),
    ]).toEqual([
      { n: 2, state: "reminded" },
      2,
      [`finishing/${CHILD}/result/r-1`, `finishing/${CHILD}/2/reminder`],
    ]);
  });

  test("a child started or mailed again during the turn that reopens its starter's round works for that new round, so it excuses it", async () => {
    const BY_TOP: Begun = { kind: "tendy", tendy: TOP };
    const b = bench({
      parts: new Map([
        [LEAD, started(TOP)],
        [CHILD, { ...started(LEAD), starterRound: 1 }],
        [GRAND, { ...started(LEAD), starterRound: 2 }],
      ]),
      entries: [
        entry(TOP, null, null, { kind: "idle" }),
        entry(LEAD, TOP, null, { kind: "idle" }),
        entry(CHILD, LEAD, null, { kind: "idle" }),
        entry(GRAND, LEAD, null, {
          kind: "working",
          verb: "reading",
          silentFor: null,
        }),
      ],
    });
    await b.leave(CHILD, DONE);
    await b.leave(LEAD, resultOf("r-lead", "done", "The first shelf is up."));
    await b.turn(LEAD, startedBy(BY_TOP));
    await b.turn(CHILD, startedBy(BY_STARTER), ended(BY_STARTER, "nothing"));
    const child = b.parts.get(CHILD);
    await b.turn(LEAD, ended(BY_TOP, "nothing"));
    await b.leave(GRAND, DONE);
    await b.turn(LEAD, IDLE);
    await b.stop();
    expect([
      roundOf(child),
      child?.starterRound,
      roundOf(b.parts.get(LEAD)),
      b.sent.map((one) => one.key),
    ]).toEqual([
      { n: 2, state: "reminded" },
      2,
      { n: 2, state: "open" },
      [
        `finishing/${CHILD}/result/r-1`,
        `finishing/${LEAD}/result/r-lead`,
        `finishing/${CHILD}/2/reminder`,
        `finishing/${GRAND}/result/r-1`,
      ],
    ]);
  });

  test("a restart between two idle ends buys no second reminder: the second end tells the starter", async () => {
    const b = family(null);
    await b.turn(CHILD, IDLE);
    await b.restart();
    await b.turn(CHILD, IDLE);
    await b.restart();
    await b.turn(CHILD, IDLE);
    await b.stop();
    expect(b.sent.map((one) => one.key)).toEqual([
      `finishing/${CHILD}/1/reminder`,
      `finishing/${CHILD}/1/idle`,
    ]);
  });

  test("a reminder judged but never kept is lost with the crash, and the next idle end after the restart is reminded instead", async () => {
    const b = family(null);
    b.failing.keep = true;
    await b.turn(CHILD, IDLE);
    b.failing.keep = false;
    await b.restart();
    await b.turn(CHILD, IDLE);
    await b.turn(CHILD, IDLE);
    await b.stop();
    expect([b.tried, b.sent.map((one) => one.key)]).toEqual([
      [REMINDER, TOLD_IDLE],
      [REMINDER, TOLD_IDLE],
    ]);
  });

  test("a reminder kept before a crash that came before it was sent is sent at start, once, and the next idle end tells the starter", async () => {
    const b = family(null);
    b.failing.send = true;
    await b.turn(CHILD, IDLE);
    const pending = b.parts.get(CHILD)?.sending.map((one) => one.key);
    b.failing.send = false;
    await b.restart();
    await b.turn(CHILD, IDLE);
    await b.stop();
    expect([
      pending,
      b.tried,
      b.sent.map((one) => one.key),
      b.parts.get(CHILD)?.sending,
    ]).toEqual([[REMINDER], [REMINDER, TOLD_IDLE], [REMINDER, TOLD_IDLE], []]);
  });

  test("a reminder whose send never answered before a crash goes again at start under the same key, which the mail takes once", async () => {
    const b = family(null);
    b.answers.set(CHILD, () => new Promise<Answer>(() => {}));
    await b.turn(CHILD, IDLE);
    b.answers.delete(CHILD);
    await b.restart();
    await b.restart();
    await b.stop();
    expect([
      b.tried,
      b.sent.map((one) => one.key),
      b.parts.get(CHILD)?.sending,
    ]).toEqual([[REMINDER, REMINDER], [REMINDER], []]);
  });

  test("a reminder the mail took, whose part a crash kept still sending, is sent again at start under the same key, the mail answers from its receipt, and no second letter reaches the Tendy", async () => {
    const b = family(null);
    b.failing.keepsBeforeBreak = 1;
    await b.turn(CHILD, IDLE);
    b.failing.keepsBeforeBreak = null;
    await b.restart();
    await b.restart();
    await b.stop();
    expect([
      b.tried,
      b.sent.map((one) => one.key),
      b.parts.get(CHILD)?.sending,
      roundOf(b.parts.get(CHILD)),
    ]).toEqual([
      [REMINDER, REMINDER],
      [REMINDER],
      [],
      { n: 1, state: "reminded" },
    ]);
  });

  test("a result whose letter its starter refuses while it is still on the roster stays to send, and goes at the next start under the same key", async () => {
    const b = family(null);
    b.answers.set(LEAD, async () =>
      refused("unreachable", "the starter's machine is away"),
    );
    await b.leave(CHILD, DONE);
    const pending = b.parts.get(CHILD)?.sending.map((one) => one.key);
    b.answers.delete(LEAD);
    await b.restart();
    await b.restart();
    await b.stop();
    expect([
      pending,
      b.sent.map((one) => one.key),
      b.parts.get(CHILD)?.sending,
    ]).toEqual([
      [`finishing/${CHILD}/result/r-1`],
      [`finishing/${CHILD}/result/r-1`],
      [],
    ]);
  });

  test("a starter that ends while the letter telling it the result is on its way is not mailed again: the letter is dropped and the round stays closed", async () => {
    const b = family(null);
    b.answers.set(LEAD, async () => {
      b.gone(LEAD);
      return refused("gone", "fern has ended");
    });
    await b.leave(CHILD, DONE);
    b.answers.delete(LEAD);
    await b.restart();
    await b.stop();
    expect([
      b.tried,
      b.sent,
      b.parts.get(CHILD)?.sending,
      roundOf(b.parts.get(CHILD)),
    ]).toEqual([
      [`finishing/${CHILD}/result/r-1`],
      [],
      [],
      { n: 1, state: "closed" },
    ]);
  });

  test("a refused reminder is a miss, not a delivery: the round reads stalled with the owed call, the cause, the refusal and when, the starter is told why, and the next idle end sends nothing", async () => {
    const b = family(null);
    b.owed.set(CHILD, [HAND_IN]);
    b.answers.set(CHILD, async () =>
      refused("unreachable", "the conversation is closed"),
    );
    b.advance(60_000);
    await b.turn(CHILD, IDLE);
    b.answers.delete(CHILD);
    await b.turn(CHILD, IDLE);
    await b.stop();
    expect([
      b.reported.length,
      b.tried,
      b.sent,
      finishedOf(b.parts.get(CHILD) ?? "none"),
    ]).toEqual([
      1,
      [`finishing/${CHILD}/1/reminder`, `finishing/${CHILD}/1/idle`],
      [
        {
          to: LEAD,
          words: unremindedWords("moss", "the conversation is closed"),
          key: `finishing/${CHILD}/1/idle`,
        },
      ],
      {
        owing: "missed",
        generation: 1,
        stall: {
          owes: [HAND_IN],
          cause: startCause(LEAD),
          failure: unremindedFailure("the conversation is closed"),
          at: "2026-12-07T12:01:00.000Z",
          of: null,
        },
      },
    ]);
  });

  test("a second idle end after a delivered reminder reads stalled with the owed call, the cause, that it went idle again, and when; the first reads only reminded", async () => {
    const b = family(null);
    b.owed.set(CHILD, [HAND_IN]);
    await b.turn(CHILD, IDLE);
    const reminded = finishedOf(b.parts.get(CHILD) ?? "none");
    b.advance(5 * 60_000);
    await b.turn(CHILD, IDLE);
    await b.stop();
    expect([reminded, finishedOf(b.parts.get(CHILD) ?? "none")]).toEqual([
      { owing: "reminded", generation: 1, stall: null },
      {
        owing: "missed",
        generation: 1,
        stall: {
          owes: [HAND_IN],
          cause: startCause(LEAD),
          failure: IDLE_AGAIN,
          at: "2026-12-07T12:05:00.000Z",
          of: null,
        },
      },
    ]);
  });

  test("the work generation rises with each assignment and each time the starter mails it again, and stays put through a reminder, a miss, a refused reminder, a result and a restart", async () => {
    const b = family(null);
    const generation = (): number =>
      finishedOf(b.parts.get(CHILD) ?? "none").generation;
    const seen = [generation()];
    await b.turn(CHILD, IDLE);
    seen.push(generation());
    await b.restart();
    await b.turn(CHILD, IDLE);
    seen.push(generation());
    await b.assigned(CHILD);
    seen.push(generation());
    b.answers.set(CHILD, async () =>
      refused("unreachable", "the conversation is closed"),
    );
    await b.turn(CHILD, IDLE);
    b.answers.delete(CHILD);
    seen.push(generation());
    await b.leave(CHILD, DONE);
    seen.push(generation());
    await b.turn(CHILD, startedBy(BY_STARTER));
    seen.push(generation());
    await b.stop();
    expect(seen).toEqual([1, 1, 1, 2, 2, 2, 3]);
  });

  test("work assigned after a miss names who assigned it as the new round's cause, and a later miss carries it", async () => {
    const b = family(null);
    await b.turn(CHILD, IDLE, IDLE);
    await b.assigned(CHILD);
    await b.turn(CHILD, IDLE, IDLE);
    await b.stop();
    expect(finishedOf(b.parts.get(CHILD) ?? "none").stall?.cause).toEqual({
      kind: "assign",
      by: ASSIGNER,
    });
  });

  test("a starter mailing it again after a result names the starter as the new round's cause", async () => {
    const b = family(null);
    await b.leave(CHILD, DONE);
    await b.turn(CHILD, startedBy(BY_STARTER));
    await b.stop();
    expect(b.parts.get(CHILD)?.round.cause).toEqual({
      kind: "mailedAgain",
      by: BY_STARTER,
    });
  });

  test("the starter and a waiting peer each hear a Builder result once, even if delivery is interrupted", async () => {
    const b = bench({
      parts: new Map([
        [CHILD, started(LEAD)],
        [LONE, started(LEAD)],
      ]),
      entries: [
        entry(LEAD, null, null, { kind: "idle" }),
        entry(CHILD, LEAD, null, { kind: "idle" }),
        entry(LONE, LEAD, null, { kind: "idle" }),
      ],
    });
    b.owed.set(CHILD, [HAND_IN, STOP]);
    expect(b.waitFor(LEAD, CHILD)).toEqual(done("waiting", "moss"));
    expect(b.waitFor(LONE, CHILD)).toEqual(done("waiting", "moss"));
    await b.turn(LONE, IDLE);
    expect(b.sent).toEqual([]);
    expect(b.parts.has(LEAD)).toBe(false);
    b.failing.send = true;
    await b.leave(CHILD, DONE);
    b.observed();
    await settle();
    expect(b.parts.get(LONE)?.sending).toHaveLength(1);
    b.failing.send = false;
    await b.restart();
    b.observed();
    await b.restart();
    await b.stop();
    expect(b.sent.map((one) => one.to).sort()).toEqual([LEAD, LONE]);
    const answer = finishedWords("moss", DONE.outcome, DONE.words);
    expect(b.sent.map((one) => one.words)).toEqual([answer, answer]);
    expect(b.parts.get(LONE)?.peers).toEqual([]);
  });

  test("a grandchild's result mails its own starter only", async () => {
    const b = bench({
      parts: new Map([
        [CHILD, started(LEAD)],
        [GRAND, started(CHILD)],
      ]),
      entries: [
        entry(LEAD, null, null, { kind: "idle" }),
        entry(CHILD, LEAD, null, {
          kind: "working",
          verb: "reading",
          silentFor: null,
        }),
        entry(GRAND, CHILD, null, { kind: "idle" }),
      ],
    });
    await b.leave(GRAND, DONE);
    await b.stop();
    expect(b.sent.map((one) => one.to)).toEqual([CHILD]);
  });

  test("a Tendy nobody started shows the person each result it leaves as one look, under one key, and mails nobody; a Tendy with a starter shows nothing", async () => {
    const b = bench({
      parts: new Map([
        [
          LONE,
          firstRound(null, null, { kind: "start", by: { kind: "person" } }),
        ],
        [CHILD, started(LEAD)],
      ]),
      entries: [
        entry(LEAD, null, null, { kind: "idle" }),
        entry(LONE, LEAD, null, { kind: "idle" }),
        entry(CHILD, LEAD, null, { kind: "idle" }),
      ],
    });
    await b.leave(LONE, DONE);
    await b.turn(LONE, IDLE);
    await b.leave(LONE, resultOf("r-2", "done", "The jam is labelled."));
    await b.leave(CHILD, DONE);
    await b.stop();
    expect([b.shown, b.sent.map((one) => one.to)]).toEqual([
      [
        {
          tendy: LONE,
          look: {
            key: RESULT_LOOK,
            what: finishedWords("thistle", "done", "The shelf holds the jam."),
            context: "",
            at: { kind: "none" },
          },
        },
        {
          tendy: LONE,
          look: {
            key: RESULT_LOOK,
            what: finishedWords("thistle", "done", "The jam is labelled."),
            context: "",
            at: { kind: "none" },
          },
        },
      ],
      [LEAD],
    ]);
  });

  test("a Tendy a Tendy or a toolkit started telling nobody, or one only assigned work, shows the person nothing when it leaves a result", async () => {
    const BY_TOOLKIT = firstRound(null, null, {
      kind: "start",
      by: { kind: "tendy", tendy: LEAD },
    });
    const b = bench({
      parts: new Map([
        [LONE, BY_TOOLKIT],
        [CHILD, obligationsOnly()],
      ]),
      entries: [
        entry(LEAD, null, null, { kind: "idle" }),
        entry(LONE, LEAD, null, { kind: "idle" }),
        entry(CHILD, LEAD, null, { kind: "idle" }),
      ],
    });
    await b.leave(LONE, DONE);
    await b.leave(CHILD, DONE);
    await b.stop();
    expect([b.shown, b.sent]).toEqual([[], []]);
  });

  test("a result whose starter has ended is shown to the person, since no Tendy hears it", async () => {
    const b = bench({
      parts: new Map([[CHILD, started(LEAD)]]),
      entries: [entry(CHILD, LEAD, null, { kind: "idle" })],
    });
    await b.leave(CHILD, DONE);
    await b.stop();
    expect([b.shown.map((one) => [one.tendy, one.look.what]), b.sent]).toEqual([
      [[CHILD, finishedWords("moss", "done", "The shelf holds the jam.")]],
      [],
    ]);
  });

  test("a look that fails to show is reported, and the result is still kept as told", async () => {
    const b = bench({
      parts: new Map([
        [
          LONE,
          firstRound(null, null, { kind: "start", by: { kind: "person" } }),
        ],
      ]),
      entries: [entry(LONE, null, null, { kind: "idle" })],
    });
    b.failing.show = true;
    await b.leave(LONE, DONE);
    await b.stop();
    expect([b.parts.get(LONE)?.told, b.reported]).toEqual([
      { kind: "result", id: DONE.id },
      [
        `showing the person how ${LONE} finished: Error: the board could not be written`,
      ],
    ]);
  });

  test("a Tendy started with no part is never mailed", async () => {
    const b = bench({
      parts: new Map(),
      entries: [
        entry(LEAD, null, null, { kind: "idle" }),
        entry(LONE, LEAD, null, { kind: "idle" }),
      ],
    });
    await b.turn(LONE, IDLE, IDLE);
    await b.leave(LONE, DONE);
    await b.stop();
    expect(b.sent).toEqual([]);
  });

  test("a stopped end closes the round and mails nothing, and a result left later is still mailed", async () => {
    const b = family(null);
    await b.turn(CHILD, ended({ kind: "person" }, "nothing", "stopped"));
    await b.turn(CHILD, IDLE);
    const stopped = [...b.sent];
    await b.leave(CHILD, DONE);
    await b.stop();
    expect([stopped, b.sent.map((one) => one.key)]).toEqual([
      [],
      [`finishing/${CHILD}/result/r-1`],
    ]);
  });

  test("a turn the person began does not count toward going idle, but the result it leaves is mailed", async () => {
    const b = family(null);
    await b.turn(
      CHILD,
      ended({ kind: "person" }, "nothing"),
      ended({ kind: "person" }, "nothing"),
    );
    const idle = [...b.sent];
    await b.leave(CHILD, DONE);
    await b.turn(CHILD, ended({ kind: "person" }, "nothing"));
    await b.stop();
    expect([idle, b.sent.map((one) => one.key)]).toEqual([
      [],
      [`finishing/${CHILD}/result/r-1`],
    ]);
  });

  test("a turn begun by the starter's mail after the round closed opens the next round, which is reminded again", async () => {
    const b = family(null);
    await b.turn(CHILD, IDLE, IDLE);
    await b.turn(CHILD, startedBy(BY_STARTER), ended(BY_STARTER, "nothing"));
    await b.stop();
    expect(b.sent.map((one) => one.key)).toEqual([
      `finishing/${CHILD}/1/reminder`,
      `finishing/${CHILD}/1/idle`,
      `finishing/${CHILD}/2/reminder`,
    ]);
  });

  test("a turn the starter's mail began while the round was open, which closes it with a result, opens no new round", async () => {
    const b = family(null);
    await b.turn(CHILD, startedBy(BY_STARTER));
    await b.leave(CHILD, DONE);
    await b.turn(CHILD, ended(BY_STARTER, "nothing"), startedBy(BY_TEND), IDLE);
    await b.stop();
    expect([b.sent.map((one) => one.key), roundOf(b.parts.get(CHILD))]).toEqual(
      [[`finishing/${CHILD}/result/r-1`], { n: 1, state: "closed" }],
    );
  });

  describe("the starter mailing it again after a result", () => {
    const AGAIN = resultOf("r-2", "done again", "The second shelf holds too.");

    const followedUp = async () => {
      const b = family(null);
      await b.turn(CHILD, startedBy(BY_STARTER));
      await b.leave(CHILD, DONE);
      await b.turn(CHILD, ended(BY_STARTER, "nothing"));
      await b.turn(CHILD, startedBy(BY_STARTER));
      return b;
    };

    test("which leaves a second result during its turn mails that result once, and no reminder", async () => {
      const b = await followedUp();
      await b.leave(CHILD, AGAIN);
      await b.turn(CHILD, ended(BY_STARTER, "nothing"), IDLE);
      await b.stop();
      expect([b.sent.map((one) => one.key), b.parts.get(CHILD)?.told]).toEqual([
        [`finishing/${CHILD}/result/r-1`, `finishing/${CHILD}/result/r-2`],
        { kind: "result", id: AGAIN.id },
      ]);
    });

    test("which leaves a second result while its background work still runs mails it, and no reminder when that work ends", async () => {
      const b = await followedUp();
      await b.leave(CHILD, AGAIN);
      await b.turn(CHILD, ended(BY_STARTER, "background"), {
        kind: "background",
        work: "none",
      });
      await b.stop();
      expect(b.sent.map((one) => one.key)).toEqual([
        `finishing/${CHILD}/result/r-1`,
        `finishing/${CHILD}/result/r-2`,
      ]);
    });

    test("which ends with no new result is still reminded", async () => {
      const b = await followedUp();
      await b.turn(CHILD, ended(BY_STARTER, "nothing"));
      await b.stop();
      expect(b.sent.map((one) => one.key)).toEqual([
        `finishing/${CHILD}/result/r-1`,
        `finishing/${CHILD}/2/reminder`,
      ]);
    });
  });

  test("when the starter is not live, nothing is mailed and the round closes", async () => {
    const b = family(null);
    b.gone(LEAD);
    await b.turn(CHILD, IDLE);
    await b.leave(CHILD, DONE);
    await b.stop();
    expect([b.sent, b.parts.get(CHILD)]).toEqual([
      [],
      {
        starter: LEAD,
        starterRound: 1,
        round: { n: 1, state: "closed", cause: startCause(LEAD), miss: null },
        told: { kind: "result", id: DONE.id },
        sending: [],
        obligations: [],
        settledRounds: [],
        peers: [],
        promised: [],
      },
    ]);
  });

  test("at start, an idle Tendy with a result not yet told is mailed; a judgement a crash kept nothing of is made again at the next start and mailed once", async () => {
    const b = family(null);
    b.leftWhileDown(CHILD, DONE);
    b.failing.keep = true;
    await b.restart();
    b.failing.keep = false;
    await b.restart();
    await b.restart();
    await b.stop();
    expect([
      b.tried,
      b.sent.map((one) => one.key),
      b.parts.get(CHILD)?.told,
    ]).toEqual([
      [`finishing/${CHILD}/result/r-1`],
      [`finishing/${CHILD}/result/r-1`],
      { kind: "result", id: DONE.id },
    ]);
  });

  test("a send that waits does not hold up judging another Tendy", async () => {
    const b = bench({
      parts: new Map([
        [CHILD, started(LEAD)],
        [LONE, started(TOP)],
      ]),
      entries: [
        entry(TOP, null, null, { kind: "idle" }),
        entry(LEAD, null, null, { kind: "idle" }),
        entry(CHILD, LEAD, null, { kind: "idle" }),
        entry(LONE, TOP, null, { kind: "idle" }),
      ],
    });
    b.answers.set(CHILD, () => new Promise<Answer>(() => {}));
    await b.turn(CHILD, IDLE);
    await b.turn(LONE, IDLE);
    await b.stop();
    expect(b.sent.map((one) => one.to)).toEqual([LONE]);
  });

  test("a send answered queued keeps the part as sent", async () => {
    const b = family(null);
    b.answers.set(CHILD, async () =>
      queued("the conversation to settle", { kind: "asks", asks: [] }),
    );
    await b.turn(CHILD, IDLE);
    await b.stop();
    expect(roundOf(b.parts.get(CHILD))).toEqual({ n: 1, state: "reminded" });
  });

  test("a compaction's end is not judged", async () => {
    const b = family(null);
    await b.turn(CHILD, {
      kind: "ended",
      of: "compaction",
      how: "itself",
      on: ON,
      begun: { kind: "program" },
      after: "nothing",
      mail: [],
      goesOn: false,
    });
    await b.stop();
    expect(b.sent).toEqual([]);
  });
});

test("one held back while its refused turn was owed is reminded once nothing of that turn is asked again, and not while its next turn runs", async () => {
  const b = family(null);
  await settle();
  const begins: TurnEvent = {
    kind: "started",
    of: "work",
    begun: { kind: "tend" },
  };
  b.runs.add(CHILD);
  await b.turn(CHILD, begins, ended({ kind: "program" }, "nothing"));
  b.runs.delete(CHILD);
  await b.turn(CHILD, begins);
  await b.nothingFollows(CHILD);
  const whileOneRuns = b.sent.length;
  b.runs.add(CHILD);
  await b.turn(CHILD, ended({ kind: "program" }, "nothing"));
  b.runs.delete(CHILD);
  const whileOwed = b.sent.length;
  await b.nothingFollows(CHILD);
  await b.stop();
  expect([whileOneRuns, whileOwed, b.sent.map((one) => one.to)]).toEqual([
    0,
    0,
    [CHILD],
  ]);
});

const owing = () => {
  const b = bench({
    parts: new Map([
      [
        LONE,
        firstRound(null, null, {
          kind: "start",
          by: { kind: "tendy", tendy: LEAD },
        }),
      ],
    ]),
    entries: [
      entry(LEAD, null, null, { kind: "idle" }),
      entry(LONE, LEAD, null, { kind: "idle" }),
    ],
  });
  b.owed.set(LONE, [HAND_IN, STOP]);
  return b;
};

describe("what holds a reminder back and what does not, one owed result at a time", () => {
  const lead = () =>
    bench({
      parts: new Map([
        [LEAD, started(TOP)],
        [CHILD, started(LEAD)],
      ]),
      entries: [
        entry(TOP, null, null, { kind: "idle" }),
        entry(LEAD, TOP, null, { kind: "idle" }),
        entry(CHILD, LEAD, null, {
          kind: "working",
          verb: "reading",
          silentFor: null,
        }),
      ],
    });

  test("a wait for a reply and a command still running stay quiet; a command that ends with nothing left is reminded once; a promise to fix that ends the turn is the miss, told once with what it owes; later idle ends send nothing", async () => {
    const b = family(null);
    b.owed.set(CHILD, [HAND_IN, STOP]);
    await b.turn(CHILD, ended(BY_STARTER, "queued"));
    await b.turn(CHILD, startedBy(BY_TEND), ended(BY_TEND, "background"));
    b.runs.add(CHILD);
    const quiet = [...b.sent];
    b.runs.delete(CHILD);
    await b.turn(CHILD, { kind: "background", work: "none" });
    const reminded = b.sent.map((one) => one.key);
    b.advance(60_000);
    await b.turn(CHILD, startedBy(BY_TEND), IDLE);
    await b.turn(CHILD, startedBy(BY_TEND), IDLE, IDLE);
    await b.stop();
    expect([
      quiet,
      reminded,
      b.sent.map((one) => one.key),
      finishedOf(b.parts.get(CHILD) ?? "none"),
    ]).toEqual([
      [],
      [REMINDER],
      [REMINDER, TOLD_IDLE],
      {
        owing: "missed",
        generation: 1,
        stall: {
          owes: [HAND_IN, STOP],
          cause: startCause(LEAD),
          failure: IDLE_AGAIN,
          at: "2026-12-07T12:01:00.000Z",
          of: null,
        },
      },
    ]);
  });

  test("a child working for an earlier assignment and a command of its own: the command holds the reminder back while it runs, the child never does, so the starter is reminded once the command ends", async () => {
    const b = lead();
    await b.assigned(LEAD);
    b.runs.add(LEAD);
    await b.turn(LEAD, ended(BY_TEND, "background"));
    const running = [...b.sent];
    b.runs.delete(LEAD);
    await b.turn(LEAD, { kind: "background", work: "none" });
    await b.stop();
    expect([running, b.sent.map((one) => one.key)]).toEqual([
      [],
      [`finishing/${LEAD}/2/reminder`],
    ]);
  });

  test("a Tendy whose turn ends while it waits for a free turn is not reminded; the turn it then gets is judged when it ends", async () => {
    const b = family(null);
    b.runs.add(CHILD);
    await b.turn(CHILD, IDLE);
    const paced = [...b.sent];
    b.runs.delete(CHILD);
    await b.turn(CHILD, startedBy(BY_TEND), IDLE);
    await b.stop();
    expect([paced, b.sent.map((one) => one.key)]).toEqual([[], [REMINDER]]);
  });

  test("a reminder to a snoozed Tendy that the mail queues counts as sent once, and its waking turn ending with nothing is the miss", async () => {
    const b = family(null);
    b.answers.set(CHILD, async () =>
      queued("the garden to wake", { kind: "asks", asks: [] }),
    );
    await b.turn(CHILD, IDLE);
    b.answers.delete(CHILD);
    const snoozed = [roundOf(b.parts.get(CHILD)), b.parts.get(CHILD)?.sending];
    await b.turn(CHILD, startedBy(BY_TEND), IDLE);
    await b.stop();
    expect([snoozed, b.tried, roundOf(b.parts.get(CHILD))]).toEqual([
      [{ n: 1, state: "reminded" }, []],
      [REMINDER, TOLD_IDLE],
      { n: 1, state: "missed" },
    ]);
  });
});

describe("work a tool promised to mail back holds a Tendy's ended turns until the tool ends it", () => {
  test("while a promise holds, ended turns are neither reminded nor told to the starter", async () => {
    const b = family(null);
    await b.promise(CHILD, "lease", "its database", HOUR);
    await b.turn(CHILD, IDLE);
    await b.turn(CHILD, startedBy(BY_TEND), IDLE);
    await b.turn(CHILD, { kind: "background", work: "none" });
    await b.stop();
    expect([b.sent, roundOf(b.parts.get(CHILD))]).toEqual([
      [],
      { n: 1, state: "open" },
    ]);
  });

  test("a promise kept by its mail judges nothing then, and the turn that mail starts is judged as usual when it ends", async () => {
    const b = family(null);
    await b.promise(CHILD, "lease", "its database", HOUR);
    await b.turn(CHILD, IDLE);
    await b.unpromise(CHILD, "lease", "mailed");
    const kept = [...b.sent];
    await b.turn(CHILD, startedBy(BY_TEND), IDLE);
    await b.stop();
    expect([kept, b.sent.map((one) => one.key)]).toEqual([[], [REMINDER]]);
  });

  test("a promise dropped with no mail while the Tendy rests judges it at once: it is reminded", async () => {
    const b = family(null);
    await b.promise(CHILD, "lease", "its database", HOUR);
    await b.turn(CHILD, IDLE);
    await b.unpromise(CHILD, "lease", "dropped");
    await b.stop();
    expect(b.sent.map((one) => one.key)).toEqual([REMINDER]);
  });

  test("a promise dropped during a turn judges nothing until that turn ends", async () => {
    const b = family(null);
    await b.promise(CHILD, "lease", "its database", HOUR);
    await b.turn(CHILD, startedBy(BY_TEND));
    await b.unpromise(CHILD, "lease", "dropped");
    const during = [...b.sent];
    await b.turn(CHILD, IDLE);
    await b.stop();
    expect([during, b.sent.map((one) => one.key)]).toEqual([[], [REMINDER]]);
  });

  test("one promise ending leaves another still holding the Tendy's turns", async () => {
    const b = family(null);
    await b.promise(CHILD, "lease", "its database", HOUR);
    await b.promise(CHILD, "browser", "its browser", HOUR);
    await b.unpromise(CHILD, "lease", "dropped");
    await b.turn(CHILD, IDLE);
    await b.stop();
    expect([
      b.sent,
      b.parts.get(CHILD)?.promised.map((one) => one.words),
    ]).toEqual([[], ["its browser"]]);
  });

  const ranOut = (within: number) => ({
    toolkit: CHORES,
    key: "lease",
    words: "its database",
    until: new Date(AT + within).toISOString(),
    excuses: "everything" as const,
    why: "ranOut" as const,
  });

  test("a promise that runs out while the Tendy rests judges it then: it is reminded with what will not come", async () => {
    const b = family(null);
    await b.promise(CHILD, "lease", "its database", 60_000);
    await b.turn(CHILD, IDLE);
    const before = [...b.sent];
    b.advance(60_000);
    await settle();
    await b.stop();
    expect([before, b.sent]).toEqual([
      [],
      [
        {
          to: CHILD,
          words: idleReminder([], "fern") + unkeptReminder([ranOut(60_000)]),
          key: REMINDER,
        },
      ],
    ]);
  });

  test("a promise that ran out while the daemon was down is judged as finishing resumes", async () => {
    const b = family(null);
    await b.promise(CHILD, "lease", "its database", 60_000);
    await b.turn(CHILD, IDLE);
    await b.stop();
    b.advance(120_000);
    await b.restart();
    b.advance(0);
    await settle();
    await b.stop();
    expect(b.sent.map((one) => one.key)).toEqual([REMINDER]);
  });

  test("the stall after a promise ran out says what will not come, and the promise is dropped", async () => {
    const b = family(null);
    await b.promise(CHILD, "lease", "its database", 60_000);
    await b.turn(CHILD, IDLE);
    b.advance(60_000);
    await settle();
    await b.turn(CHILD, startedBy(BY_TEND), IDLE);
    await b.stop();
    const part = b.parts.get(CHILD);
    expect([
      b.sent.map((one) => one.key),
      part?.round.miss?.failure,
      part?.promised,
    ]).toEqual([[REMINDER, TOLD_IDLE], unkeptFailure([ranOut(60_000)]), []]);
  });

  test("a promise from a toolkit the Tendy no longer holds, or that is not loaded, holds nothing, and the reminder names it", async () => {
    const b = family(null);
    b.unheld.set(CHORES, "unloaded");
    await b.promise(CHILD, "lease", "its database", HOUR);
    await b.turn(CHILD, IDLE);
    await b.stop();
    expect(b.sent.map((one) => one.words)).toEqual([
      idleReminder([], "fern") +
        unkeptReminder([{ ...ranOut(HOUR), why: "unloaded" }]),
    ]);
  });

  test("two promises that run out together while the daemon is down remind the Tendy once, and tell its starter nothing until the turn that reminder starts ends", async () => {
    const b = family(null);
    await b.promise(CHILD, "lease", "its database", 60_000);
    await b.promise(CHILD, "browser", "its browser", 60_000);
    await b.turn(CHILD, IDLE);
    await b.stop();
    b.advance(120_000);
    await b.restart();
    b.advance(0);
    await settle();
    const woken = [b.sent.map((one) => one.key), roundOf(b.parts.get(CHILD))];
    await b.turn(CHILD, startedBy(BY_TEND), IDLE);
    await b.stop();
    expect([woken, b.sent.map((one) => one.key)]).toEqual([
      [[REMINDER], { n: 1, state: "reminded" }],
      [REMINDER, TOLD_IDLE],
    ]);
  });

  test("a promise made after the reminder that runs out judges the reminded round: its starter is told the Tendy stalled", async () => {
    const b = family(null);
    await b.turn(CHILD, IDLE);
    await b.turn(CHILD, startedBy(BY_TEND));
    await b.promise(CHILD, "lease", "its database", 60_000);
    await b.turn(CHILD, IDLE);
    const held = b.sent.map((one) => one.key);
    b.advance(60_000);
    await settle();
    await b.stop();
    expect([
      held,
      b.sent.map((one) => one.key),
      b.parts.get(CHILD)?.round.miss?.failure,
    ]).toEqual([
      [REMINDER],
      [REMINDER, TOLD_IDLE],
      unkeptFailure([ranOut(60_000)]),
    ]);
  });

  test("a promise made after the reminder that is dropped with no mail judges the reminded round at once", async () => {
    const b = family(null);
    await b.turn(CHILD, IDLE);
    await b.turn(CHILD, startedBy(BY_TEND));
    await b.promise(CHILD, "lease", "its database", HOUR);
    await b.turn(CHILD, IDLE);
    await b.unpromise(CHILD, "lease", "dropped");
    await b.stop();
    expect(b.sent.map((one) => one.key)).toEqual([REMINDER, TOLD_IDLE]);
  });

  test("a promise is kept over a restart and still holds the turn that ends after it", async () => {
    const b = family(null);
    await b.promise(CHILD, "lease", "its database", HOUR);
    await b.restart();
    await b.turn(CHILD, IDLE);
    await b.stop();
    expect(b.sent).toEqual([]);
  });
});

describe("a time the person gave, a snooze of the Tendy's garden, holds its ended turns until it comes", () => {
  const MONDAY = AT + 4 * 24 * HOUR;

  test("while the snooze holds, ended turns are neither reminded nor told to the starter", async () => {
    const b = family(null);
    b.snoozed(CHILD, MONDAY, CHILD);
    await b.turn(CHILD, IDLE);
    await b.turn(CHILD, startedBy(BY_TEND), IDLE);
    await b.turn(CHILD, { kind: "background", work: "none" });
    await b.stop();
    expect([b.sent, roundOf(b.parts.get(CHILD))]).toEqual([
      [],
      { n: 1, state: "open" },
    ]);
  });

  test("at the wake the resting Tendy is reminded as usual, which wakes it, and resting again stalls it", async () => {
    const b = family(null);
    b.snoozed(CHILD, MONDAY, CHILD);
    await b.turn(CHILD, IDLE);
    b.advance(MONDAY - AT);
    await b.woke(CHILD);
    const woken = b.sent.map((one) => one.key);
    await b.turn(CHILD, startedBy(BY_TEND), IDLE);
    await b.stop();
    expect([woken, b.sent.map((one) => one.key)]).toEqual([
      [REMINDER],
      [REMINDER, TOLD_IDLE],
    ]);
  });

  test("a wake during a turn judges nothing until that turn ends", async () => {
    const b = family(null);
    b.snoozed(CHILD, MONDAY, CHILD);
    await b.turn(CHILD, startedBy(BY_TEND));
    await b.woke(CHILD);
    const during = [...b.sent];
    await b.turn(CHILD, IDLE);
    await b.stop();
    expect([during, b.sent.map((one) => one.key)]).toEqual([[], [REMINDER]]);
  });

  test("a snooze whose time has passed holds nothing: the Tendy that rests then is reminded", async () => {
    const b = family(null);
    b.snoozed(CHILD, AT + 60_000, CHILD);
    b.advance(60_000);
    await b.turn(CHILD, IDLE);
    await b.stop();
    expect(b.sent.map((one) => one.key)).toEqual([REMINDER]);
  });

  test("the snooze still holds after a restart", async () => {
    const b = family(null);
    b.snoozed(CHILD, MONDAY, CHILD);
    await b.turn(CHILD, IDLE);
    await b.restart();
    await b.turn(CHILD, startedBy(BY_TEND), IDLE);
    await b.stop();
    expect(b.sent).toEqual([]);
  });

  test("a Tendy reminded before the person snoozed its garden is reminded afresh at the wake, under a new round, and stalls only when it rests after that", async () => {
    const b = family(null);
    await b.turn(CHILD, IDLE);
    await b.turn(CHILD, startedBy(BY_TEND));
    b.snoozed(CHILD, MONDAY, CHILD);
    await b.turn(CHILD, IDLE);
    const held = b.sent.map((one) => one.key);
    b.advance(MONDAY - AT);
    await b.woke(CHILD);
    const woken = b.sent.map((one) => one.key);
    const fresh = roundOf(b.parts.get(CHILD));
    await b.turn(CHILD, startedBy(BY_TEND), IDLE);
    await b.stop();
    expect([held, woken, fresh, b.sent.map((one) => one.key)]).toEqual([
      [REMINDER],
      [REMINDER, `finishing/${CHILD}/2/reminder`],
      { n: 2, state: "reminded" },
      [REMINDER, `finishing/${CHILD}/2/reminder`, `finishing/${CHILD}/2/idle`],
    ]);
  });

  test("work a toolkit reminded before the snooze is reminded at the wake under a new round, so the Tendy gets a turn then, not a stall at the toolkit's next look", async () => {
    const b = bench({
      parts: new Map(),
      entries: [entry(LONE, null, null, { kind: "idle" })],
    });
    await b.oblige(LONE, "lid", "h1", "the lid: fix it");
    await b.turn(LONE, IDLE);
    await b.oblige(LONE, "lid", "h1", "the lid: fix it");
    b.snoozed(LONE, MONDAY, LONE);
    await b.turn(LONE, startedBy(BY_TEND), IDLE);
    await b.oblige(LONE, "lid", "h1", "the lid: fix it");
    const held = b.sent.length;
    b.advance(MONDAY - AT);
    await b.woke(LONE);
    const woken = b.sent.map((one) => one.words);
    const round = b.parts.get(LONE)?.obligations[0]?.round;
    await b.oblige(LONE, "lid", "h1", "the lid: fix it");
    await b.stop();
    expect([held, woken, round?.n, round?.state, b.sent.length]).toEqual([
      1,
      [stillOwedWords("the lid: fix it"), stillOwedWords("the lid: fix it")],
      2,
      "reminded",
      2,
    ]);
  });

  test("a snooze and a promise that end together while the daemon is down remind the Tendy once, and tell its starter nothing until the turn that reminder starts ends", async () => {
    const b = family(null);
    await b.promise(CHILD, "lease", "its database", 60_000);
    b.snoozed(CHILD, AT + 60_000, CHILD);
    await b.turn(CHILD, IDLE);
    await b.stop();
    b.advance(120_000);
    await b.restart();
    b.advance(0);
    b.wokeAtOnce(CHILD);
    await settle();
    const woken = [b.sent.map((one) => one.key), roundOf(b.parts.get(CHILD))];
    await b.turn(CHILD, startedBy(BY_TEND), IDLE);
    await b.stop();
    expect([woken, b.sent.map((one) => one.key)]).toEqual([
      [[REMINDER], { n: 1, state: "reminded" }],
      [REMINDER, TOLD_IDLE],
    ]);
  });

  test("a Tendy still waiting at the wake on a child it started keeps its round, so the child goes on excusing it", async () => {
    const reminded = started(LEAD);
    const b = bench({
      parts: new Map([
        [
          CHILD,
          { ...reminded, round: { ...reminded.round, state: "reminded" } },
        ],
        [GRAND, { ...started(CHILD), starterRound: 1 }],
      ]),
      entries: [
        entry(LEAD, null, null, { kind: "idle" }),
        entry(CHILD, LEAD, null, { kind: "idle" }),
        entry(GRAND, CHILD, null, {
          kind: "working",
          verb: "reading",
          silentFor: null,
        }),
      ],
    });
    b.snoozed(CHILD, MONDAY, CHILD);
    await b.turn(CHILD, startedBy(BY_TEND), IDLE);
    b.advance(MONDAY - AT);
    await b.woke(CHILD);
    await b.stop();
    expect([b.sent, roundOf(b.parts.get(CHILD))]).toEqual([
      [],
      { n: 1, state: "reminded" },
    ]);
  });

  test("work reminded before the snooze is not stalled by the toolkit's look once the time has passed but before the wake has run; the wake reminds it afresh", async () => {
    const b = bench({
      parts: new Map(),
      entries: [entry(LONE, null, null, { kind: "idle" })],
    });
    await b.oblige(LONE, "lid", "h1", "the lid: fix it");
    await b.turn(LONE, IDLE);
    await b.oblige(LONE, "lid", "h1", "the lid: fix it");
    b.snoozed(LONE, MONDAY, LONE);
    await b.turn(LONE, startedBy(BY_TEND), IDLE);
    b.advance(MONDAY - AT + 60_000);
    const held = await b.oblige(LONE, "lid", "h1", "the lid: fix it");
    const before = b.parts.get(LONE)?.obligations[0]?.round.state;
    await b.woke(LONE);
    await b.stop();
    expect([held, before, b.sent.map((one) => one.words)]).toEqual([
      "held",
      "reminded",
      [stillOwedWords("the lid: fix it"), stillOwedWords("the lid: fix it")],
    ]);
  });

  test("a Tendy inside a garden snoozed above it rests on no time of its own: it is reminded as usual", async () => {
    const b = family(null);
    b.snoozed(CHILD, MONDAY, LEAD);
    await b.turn(CHILD, IDLE);
    await b.stop();
    expect(b.sent.map((one) => one.key)).toEqual([REMINDER]);
  });

  test("the toolkit seeing work still owed reminds nothing while the snooze holds; after the wake it reminds as usual", async () => {
    const b = bench({
      parts: new Map(),
      entries: [entry(LONE, null, null, { kind: "idle" })],
    });
    await b.oblige(LONE, "lid", "h1", "the lid: fix it");
    b.snoozed(LONE, MONDAY, LONE);
    await b.turn(LONE, IDLE);
    const held = await b.oblige(LONE, "lid", "h1", "the lid: fix it");
    const quiet = [...b.sent];
    b.advance(MONDAY - AT);
    await b.woke(LONE);
    await b.oblige(LONE, "lid", "h1", "the lid: fix it");
    await b.stop();
    expect([held, quiet, b.sent.map((one) => one.words)]).toEqual([
      "held",
      [],
      [stillOwedWords("the lid: fix it")],
    ]);
  });
});

describe("a Tendy whose work owes a result left with its toolkit's calls", () => {
  test("without a starter, one reminder leaves the result outstanding and later idle turns send nothing", async () => {
    const b = owing();
    await b.turn(LONE, IDLE, IDLE, IDLE);
    await b.stop();
    expect([b.sent, roundOf(b.parts.get(LONE))]).toEqual([
      [
        {
          to: LONE,
          words: idleReminder([HAND_IN, STOP], null),
          key: `finishing/${LONE}/1/reminder`,
        },
      ],
      { n: 1, state: "missed" },
    ]);
  });

  test("the reminder names the calls that leave the result", () => {
    expect(idleReminder([HAND_IN, STOP], null)).toContain(
      "build.handIn or build.stop",
    );
  });

  test("work assigned after a missed round opens the next round, which is reminded again", async () => {
    const b = owing();
    await b.turn(LONE, IDLE, IDLE);
    await b.assigned(LONE);
    const reopened = roundOf(b.parts.get(LONE));
    await b.turn(LONE, IDLE);
    await b.stop();
    expect([reopened, b.sent.map((one) => one.key)]).toEqual([
      { n: 2, state: "open" },
      [`finishing/${LONE}/1/reminder`, `finishing/${LONE}/2/reminder`],
    ]);
  });

  test("work assigned while the round was reminded opens the next round, whose idle is reminded again under its own key", async () => {
    const b = owing();
    await b.turn(LONE, IDLE);
    await b.assigned(LONE);
    const reopened = roundOf(b.parts.get(LONE));
    await b.turn(LONE, IDLE);
    await b.stop();
    expect([reopened, b.sent.map((one) => one.key)]).toEqual([
      { n: 2, state: "open" },
      [`finishing/${LONE}/1/reminder`, `finishing/${LONE}/2/reminder`],
    ]);
  });

  test("work assigned after a result opens the next round", async () => {
    const b = owing();
    await b.leave(LONE, DONE);
    await b.assigned(LONE);
    await b.stop();
    expect(roundOf(b.parts.get(LONE))).toEqual({ n: 2, state: "open" });
  });

  test("a delayed reminder cannot overwrite the result that arrived before the reminder finished", async () => {
    const b = owing();
    const sending = Promise.withResolvers<Answer>();
    b.answers.set(LONE, () => sending.promise);
    await b.turn(LONE, IDLE);
    await b.leave(LONE, DONE);
    sending.resolve(done("mailed", LONE));
    await b.turn(
      LONE,
      startedBy(BY_STARTER),
      ended(BY_STARTER, "nothing"),
      IDLE,
    );
    await b.stop();
    expect([
      roundOf(b.parts.get(LONE)),
      b.parts.get(LONE)?.told,
      b.tried,
    ]).toEqual([
      { n: 1, state: "closed" },
      { kind: "result", id: DONE.id },
      [`finishing/${LONE}/1/reminder`],
    ]);
  });
});

describe("work a toolkit assigns under its own key is owed on its own, beside the result and beside other keys", () => {
  const LID = "Tighten the lid.";
  const LABEL = "Write the label.";
  const keyed = (tendy: Tendy, key: string, n: number): string =>
    `finishing/${tendy}/chores/${key}/${n}/reminder/${AT}`;
  const lone = () =>
    bench({
      parts: new Map(),
      entries: [entry(LONE, null, null, { kind: "idle" })],
    });
  const obligationsOf = (part: Finishing | undefined) =>
    part?.obligations.map((one) => ({
      key: one.key,
      generation: one.generation,
      n: one.round.n,
      state: one.round.state,
      idle: one.idle,
    })) ?? [];

  test("the same key and generation assigned again is held, sends nothing and keeps the round; a new generation opens the next round", async () => {
    const b = lone();
    const answers = [
      await b.oblige(LONE, "lid", "h1 ci", LID),
      await b.oblige(LONE, "lid", "h1 ci", LID),
      await b.oblige(LONE, "lid", "h2 ci", LID),
    ];
    await b.stop();
    expect([
      answers,
      obligationsOf(b.parts.get(LONE)),
      finishedOf(b.parts.get(LONE) ?? "none"),
    ]).toEqual([
      ["assigned", "held", "assigned"],
      [{ key: "lid", generation: "h2 ci", n: 2, state: "open", idle: false }],
      { owing: "nothing", generation: 0, stall: null },
    ]);
  });

  test("while another toolkit's promise holds, the toolkit seeing its work still owed reminds nothing; once the promise ends, it reminds as usual", async () => {
    const b = lone();
    await b.oblige(LONE, "lid", "h1", LID);
    await b.promise(LONE, "lease", "its database", HOUR, DATABASES);
    await b.turn(LONE, IDLE);
    const held = await b.oblige(LONE, "lid", "h1", LID);
    const quiet = [...b.sent];
    await b.unpromise(LONE, "lease", "mailed", DATABASES);
    await b.oblige(LONE, "lid", "h1", LID);
    await b.stop();
    expect([held, quiet, b.sent.map((one) => one.key)]).toEqual([
      "held",
      [],
      [keyed(LONE, "lid", 1)],
    ]);
  });

  test("a promise that excuses only the result leaves work another toolkit gave owed: neither the result nor a stall is told of while it holds, and that work is reminded of", async () => {
    const slack = ToolkitId.spelled("slack");
    const b = family(null);
    await b.oblige(CHILD, "o/r#1", "h1", LID);
    await b.promise(CHILD, "ask", "a reply in Slack", HOUR, slack, "result");
    await b.turn(CHILD, IDLE, startedBy(BY_TEND), IDLE);
    const quiet = [...b.sent];
    await b.oblige(CHILD, "o/r#1", "h1", LID);
    const work = b.sent.map((one) => one.key);
    await b.unpromise(CHILD, "ask", "mailed", slack);
    await b.turn(CHILD, startedBy(BY_TEND), IDLE);
    await b.stop();
    expect([quiet, work, b.sent.map((one) => one.key)]).toEqual([
      [],
      [keyed(CHILD, "o/r#1", 1)],
      [keyed(CHILD, "o/r#1", 1), REMINDER],
    ]);
  });

  test("a toolkit's promise holds only its own work under the same key: work it owes under another key is reminded as usual", async () => {
    const b = lone();
    await b.oblige(LONE, "o/r#1", "h1", LID);
    await b.oblige(LONE, "o/r#2", "h1", LABEL);
    await b.promise(LONE, "o/r#1", "#7 to land before o/r#1", HOUR);
    await b.turn(LONE, IDLE);
    const waits = await b.oblige(LONE, "o/r#1", "h1", LID);
    const owed = await b.oblige(LONE, "o/r#2", "h1", LABEL);
    await b.stop();
    expect([waits, owed, b.sent.map((one) => one.key)]).toEqual([
      "held",
      "held",
      [keyed(LONE, "o/r#2", 1)],
    ]);
  });

  test("a Tendy forgotten after its part was dropped keeps nothing in memory: the same work assigned again opens a fresh first round", async () => {
    const b = lone();
    await b.oblige(LONE, "lid", "h1", LID);
    b.forget(LONE);
    const again = await b.oblige(LONE, "lid", "h1", LID);
    await b.stop();
    expect([again, obligationsOf(b.parts.get(LONE))]).toEqual([
      "assigned",
      [{ key: "lid", generation: "h1", n: 1, state: "open", idle: false }],
    ]);
  });

  test("a turn end alone reminds nothing; the toolkit seeing the same work still owed after it reminds once, and seeing it again after the next end stalls it, naming the key", async () => {
    const b = lone();
    await b.oblige(LONE, "lid", "h1", LID);
    await b.turn(LONE, IDLE);
    const quiet = [...b.sent];
    await b.oblige(LONE, "lid", "h1", LID);
    await b.oblige(LONE, "lid", "h1", LID);
    const once = b.sent.map((one) => one.key);
    b.advance(60_000);
    await b.turn(LONE, IDLE);
    await b.oblige(LONE, "lid", "h1", LID);
    await b.oblige(LONE, "lid", "h1", LID);
    await b.stop();
    expect([
      quiet,
      once,
      b.sent,
      finishedOf(b.parts.get(LONE) ?? "none").stall,
    ]).toEqual([
      [],
      [keyed(LONE, "lid", 1)],
      [{ to: LONE, words: stillOwedWords(LID), key: keyed(LONE, "lid", 1) }],
      {
        owes: [],
        cause: { kind: "assign", by: ASSIGNER },
        failure: IDLE_AGAIN,
        at: "2026-12-07T12:01:00.000Z",
        of: { toolkit: CHORES, key: "lid" },
      },
    ]);
  });

  test("a stalled obligation is told to the live Tendy that started its holder, once, naming what it owes and why", async () => {
    const b = bench({
      parts: new Map([[CHILD, started(LEAD)]]),
      entries: [
        entry(LEAD, null, null, { kind: "idle" }),
        entry(CHILD, LEAD, null, {
          kind: "working",
          verb: "working",
          silentFor: null,
        }),
      ],
    });
    await b.oblige(CHILD, "lid", "h1", `${LID}\nRead it and do it.`);
    await b.turn(CHILD, IDLE);
    await b.oblige(CHILD, "lid", "h1", `${LID}\nRead it and do it.`);
    await b.turn(CHILD, IDLE);
    await b.oblige(CHILD, "lid", "h1", `${LID}\nRead it and do it.`);
    await b.oblige(CHILD, "lid", "h1", `${LID}\nRead it and do it.`);
    await b.stop();
    expect(
      b.sent.filter((one) => one.to === LEAD && one.key.includes("/chores/")),
    ).toEqual([
      {
        to: LEAD,
        words: stalledOwingWords("moss", "Tighten the lid.", IDLE_AGAIN),
        key: `finishing/${CHILD}/chores/lid/1/idle/${AT}`,
      },
    ]);
  });

  const stalledLid = async () => {
    const b = lone();
    await b.oblige(LONE, "lid", "h1", LID);
    await b.turn(LONE, IDLE);
    await b.oblige(LONE, "lid", "h1", LID);
    await b.turn(LONE, IDLE);
    await b.oblige(LONE, "lid", "h1", LID);
    return b;
  };

  test("the person lets a stall rest: it reads stalled no longer, the same work seen again stays quiet, and new work is owed afresh", async () => {
    const b = await stalledLid();
    const before = b.sent.length;
    const answer = await b.unstall(LONE, "rest");
    const after = finishedOf(b.parts.get(LONE) ?? "none").stall;
    await b.turn(LONE, IDLE);
    await b.oblige(LONE, "lid", "h1", LID);
    const quiet = b.sent.length - before;
    const fresh = await b.oblige(LONE, "lid", "h2", LID);
    await b.stop();
    expect([
      answer,
      after,
      quiet,
      fresh,
      obligationsOf(b.parts.get(LONE)),
    ]).toEqual([
      "done",
      null,
      0,
      "assigned",
      [{ key: "lid", generation: "h2", n: 2, state: "open", idle: false }],
    ]);
  });

  test("the person reminds a stalled Tendy once more: it is mailed in a new round, and going idle again stalls it again", async () => {
    const b = await stalledLid();
    const answer = await b.unstall(LONE, "remind");
    const reminded = b.sent.at(-1);
    const cleared = finishedOf(b.parts.get(LONE) ?? "none").stall;
    await b.turn(LONE, IDLE);
    await b.oblige(LONE, "lid", "h1", LID);
    await b.stop();
    expect([
      answer,
      reminded,
      cleared,
      finishedOf(b.parts.get(LONE) ?? "none").stall?.failure,
    ]).toEqual([
      "done",
      { to: LONE, words: stillOwedWords(LID), key: keyed(LONE, "lid", 2) },
      null,
      IDLE_AGAIN,
    ]);
  });

  test("work settled and assigned again counts its rounds on, so its reminder never reuses a key an earlier round sent", async () => {
    const b = lone();
    await b.oblige(LONE, "lid", "h1", LID);
    await b.turn(LONE, IDLE);
    await b.oblige(LONE, "lid", "h1", LID);
    await b.clear(LONE, "lid");
    await b.oblige(LONE, "lid", "h1", LID);
    await b.turn(LONE, IDLE);
    await b.oblige(LONE, "lid", "h1", LID);
    await b.stop();
    expect(b.sent.map((one) => one.key)).toEqual([
      keyed(LONE, "lid", 1),
      keyed(LONE, "lid", 2),
    ]);
  });

  test("a Tendy ended and restored, which counts its rounds from one again, is reminded of the same work under a key no earlier reminder used", async () => {
    const b = lone();
    const remindedOnce = async () => {
      await b.oblige(LONE, "lid", "h1", LID);
      await b.turn(LONE, IDLE);
      await b.oblige(LONE, "lid", "h1", LID);
    };
    await remindedOnce();
    b.forget(LONE);
    b.restored(entry(LONE, null, null, { kind: "idle" }));
    b.advance(60_000);
    await remindedOnce();
    await b.stop();
    expect([
      b.sent.map((one) => one.words),
      new Set(b.sent.map((one) => one.key)).size,
    ]).toEqual([[stillOwedWords(LID), stillOwedWords(LID)], 2]);
  });

  test("the starter mailing a Tendy whose work stalled reminds it in a new round, as the person's Remind it would", async () => {
    const b = bench({
      parts: new Map([[CHILD, started(LEAD)]]),
      entries: [
        entry(LEAD, null, null, { kind: "idle" }),
        entry(CHILD, LEAD, null, {
          kind: "working",
          verb: "working",
          silentFor: null,
        }),
      ],
    });
    await b.oblige(CHILD, "lid", "h1", LID);
    await b.turn(CHILD, IDLE);
    await b.oblige(CHILD, "lid", "h1", LID);
    await b.oblige(CHILD, "lid", "h1", LID);
    await b.turn(CHILD, IDLE);
    await b.oblige(CHILD, "lid", "h1", LID);
    const stalled = obligationsOf(b.parts.get(CHILD));
    await b.turn(CHILD, startedBy(BY_STARTER));
    await b.stop();
    expect([stalled, obligationsOf(b.parts.get(CHILD))]).toEqual([
      [{ key: "lid", generation: "h1", n: 1, state: "missed", idle: false }],
      [{ key: "lid", generation: "h1", n: 2, state: "reminded", idle: false }],
    ]);
  });

  test("of two presses on one stall the first alone acts, and the second is refused", async () => {
    const answers: (readonly string[])[] = [];
    for (const [first, second] of [
      ["remind", "rest"],
      ["rest", "remind"],
    ] as const) {
      const b = await stalledLid();
      const before = b.sent.length;
      answers.push(
        await Promise.all([b.unstall(LONE, first), b.unstall(LONE, second)]),
      );
      await b.stop();
      expect(b.sent.length - before).toBe(first === "remind" ? 1 : 0);
    }
    expect(answers).toEqual([
      ["done", "refused"],
      ["done", "refused"],
    ]);
  });

  test("nothing stalled is refused, and sends nothing", async () => {
    const b = lone();
    await b.oblige(LONE, "lid", "h1", LID);
    const answer = await b.unstall(LONE, "remind");
    await b.stop();
    expect([answer, b.sent]).toEqual(["refused", []]);
  });

  test("work settled after the turn ended and before the toolkit looked again is never reminded", async () => {
    const b = lone();
    await b.oblige(LONE, "lid", "h1", LID);
    await b.turn(LONE, IDLE);
    await b.clear(LONE, "lid");
    await b.stop();
    expect([b.sent, obligationsOf(b.parts.get(LONE))]).toEqual([[], []]);
  });

  test("two keys on one Tendy: settling one leaves the other owed, reminded and stalled on its own, and the result it owes is untouched", async () => {
    const b = owing();
    await b.oblige(LONE, "lid", "h1", LID);
    await b.oblige(LONE, "label", "h1", LABEL);
    await b.turn(LONE, IDLE);
    await b.clear(LONE, "lid");
    await b.oblige(LONE, "label", "h1", LABEL);
    await b.turn(LONE, IDLE);
    await b.oblige(LONE, "label", "h1", LABEL);
    await b.stop();
    expect([
      b.sent.map((one) => one.key),
      obligationsOf(b.parts.get(LONE)),
      finishedOf(b.parts.get(LONE) ?? "none"),
    ]).toEqual([
      [`finishing/${LONE}/1/reminder`, keyed(LONE, "label", 1)],
      [{ key: "label", generation: "h1", n: 1, state: "missed", idle: false }],
      {
        owing: "missed",
        generation: 1,
        stall: {
          owes: [HAND_IN, STOP],
          cause: startCause(LEAD),
          failure: IDLE_AGAIN,
          at: "2026-12-07T12:00:00.000Z",
          of: null,
        },
      },
    ]);
  });

  test("an unrelated child at work and a background command running excuse the result the Tendy owes but never a keyed obligation", async () => {
    const b = bench({
      parts: new Map([[CHILD, started(LEAD)]]),
      entries: [
        entry(LEAD, null, null, { kind: "idle" }),
        entry(CHILD, LEAD, null, {
          kind: "working",
          verb: "reading",
          silentFor: null,
        }),
      ],
    });
    b.runs.add(LEAD);
    await b.oblige(LEAD, "lid", "h1", LID);
    await b.turn(LEAD, IDLE);
    await b.oblige(LEAD, "lid", "h1", LID);
    await b.stop();
    expect(b.sent).toEqual([
      { to: LEAD, words: stillOwedWords(LID), key: keyed(LEAD, "lid", 1) },
    ]);
  });

  test("the toolkit looking while the Tendy's next turn still runs holds the reminder until that turn ends", async () => {
    const b = lone();
    await b.oblige(LONE, "lid", "h1", LID);
    await b.turn(LONE, IDLE, startedBy(BY_TEND));
    await b.oblige(LONE, "lid", "h1", LID);
    const during = [...b.sent];
    await b.turn(LONE, IDLE);
    await b.oblige(LONE, "lid", "h1", LID);
    await b.stop();
    expect([during, b.sent.map((one) => one.key)]).toEqual([
      [],
      [keyed(LONE, "lid", 1)],
    ]);
  });

  test("a turn ended with more queued, or a turn the person began, does not count as the Tendy resting on it", async () => {
    const b = lone();
    await b.oblige(LONE, "lid", "h1", LID);
    await b.turn(
      LONE,
      ended(BY_TEND, "queued"),
      ended({ kind: "person" }, "nothing"),
    );
    await b.oblige(LONE, "lid", "h1", LID);
    await b.stop();
    expect([b.sent, obligationsOf(b.parts.get(LONE))]).toEqual([
      [],
      [{ key: "lid", generation: "h1", n: 1, state: "open", idle: false }],
    ]);
  });

  test("a turn the person stops closes the obligation; the same work seen again stays quiet, and new work opens the next round", async () => {
    const b = lone();
    await b.oblige(LONE, "lid", "h1", LID);
    await b.turn(LONE, ended(BY_TEND, "nothing", "stopped"));
    const again = await b.oblige(LONE, "lid", "h1", LID);
    const closedRound = obligationsOf(b.parts.get(LONE));
    const next = await b.oblige(LONE, "lid", "h2", LID);
    await b.stop();
    expect([
      again,
      closedRound,
      next,
      obligationsOf(b.parts.get(LONE)),
      b.sent,
    ]).toEqual([
      "held",
      [{ key: "lid", generation: "h1", n: 1, state: "closed", idle: false }],
      "assigned",
      [{ key: "lid", generation: "h2", n: 2, state: "open", idle: false }],
      [],
    ]);
  });

  test("a reminder of owed work that cannot be delivered is told to the live Tendy that started its holder, once, with the refusal", async () => {
    const b = bench({
      parts: new Map([[CHILD, started(LEAD)]]),
      entries: [
        entry(LEAD, null, null, { kind: "idle" }),
        entry(CHILD, LEAD, null, {
          kind: "working",
          verb: "working",
          silentFor: null,
        }),
      ],
    });
    b.answers.set(CHILD, async () =>
      refused("denied", "the conversation is closed"),
    );
    await b.oblige(CHILD, "lid", "h1", LID);
    await b.turn(CHILD, IDLE);
    await b.oblige(CHILD, "lid", "h1", LID);
    await b.oblige(CHILD, "lid", "h1", LID);
    await b.stop();
    expect(b.sent.filter((one) => one.key.includes("/chores/"))).toEqual([
      {
        to: LEAD,
        words: stalledOwingWords(
          "moss",
          "Tighten the lid.",
          unremindedFailure("the conversation is closed"),
        ),
        key: `finishing/${CHILD}/chores/lid/1/idle/${AT}`,
      },
    ]);
  });

  test("a refused reminder stalls the obligation at once with the refusal as its failure", async () => {
    const b = lone();
    b.answers.set(LONE, async () =>
      refused("denied", "the conversation is closed"),
    );
    await b.oblige(LONE, "lid", "h1", LID);
    await b.turn(LONE, IDLE);
    await b.oblige(LONE, "lid", "h1", LID);
    await b.stop();
    expect(finishedOf(b.parts.get(LONE) ?? "none").stall).toEqual({
      owes: [],
      cause: { kind: "assign", by: ASSIGNER },
      failure: unremindedFailure("the conversation is closed"),
      at: "2026-12-07T12:00:00.000Z",
      of: { toolkit: CHORES, key: "lid" },
    });
  });

  test("a restart keeps what is owed and that the Tendy rested on it, so the toolkit's next look reminds once", async () => {
    const b = lone();
    await b.oblige(LONE, "lid", "h1", LID);
    await b.turn(LONE, IDLE);
    await b.restart();
    await b.oblige(LONE, "lid", "h1", LID);
    await b.stop();
    expect(b.sent.map((one) => one.key)).toEqual([keyed(LONE, "lid", 1)]);
  });
});

describe("a tended pull request, as pr's watch records it and the judge holds it: quiet waits record nothing, a failure is held once and reminded after a rest", () => {
  const PR = ToolkitId.spelled("pr");
  const ONE = { owner: "o", repo: "r", number: 1 };
  const KEY = keyOf(ONE);
  const AT = head(1, 2);
  const OLDER = head(1, 1);
  type Called =
    | {
        readonly kind: "assign";
        readonly to: string;
        readonly words: string;
        readonly about: Assignment | null;
      }
    | { readonly kind: "settled"; readonly to: string; readonly key: string };
  const fixer = defineRole({
    id: "fixer",
    tools: [
      ...Object.keys(pr.tools).map((name) => `pr.${name}`),
      "github.pulls",
    ],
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
  const review = (
    id: string,
    login: string,
    state: string,
    at: string,
    submittedAt: string,
  ): Json => ({
    id,
    author: { __typename: "User", login },
    authorAssociation: "MEMBER",
    state,
    submittedAt,
    body: "",
    commit: { oid: at },
  });
  const shown = (changes: Pull): Pull => ({
    ...pull(1, 2),
    author: { __typename: "User", login: TEND },
    comments: { nodes: [] },
    reviewThreads: { nodes: [] },
    ...changes,
  });
  const ci = (state: string): Pull => ({
    commits: {
      nodes: [
        {
          commit: {
            committedDate: "2026-01-05T08:00:00.000Z",
            statusCheckRollup: { state },
          },
        },
      ],
    },
  });
  const APPROVALS = [
    review("R1", "ana", "APPROVED", AT, "2026-01-05T08:30:00Z"),
    review("R2", "lee", "APPROVED", AT, "2026-01-05T08:40:00Z"),
  ];
  const wren = (at: string): Json =>
    review("R0", "wren", "CHANGES_REQUESTED", at, "2026-01-05T07:00:00Z");
  const REQUESTED =
    "https://api.github.com/repos/o/r/pulls/1/requested_reviewers";

  const watched = async () => {
    const calls: Called[] = [];
    const spied = (tend: Tend): Tend => ({
      ...tend,
      assign: (to, words, about) => {
        calls.push({ kind: "assign", to, words, about });
        return tend.assign(to, words, about);
      },
      settled: (to, key) => {
        calls.push({ kind: "settled", to, key });
        return tend.settled(to, key);
      },
    });
    const listens = pr.listens.map((one) =>
      one.id === WATCH
        ? {
            ...one,
            then: (tend: Tend, seen: never) =>
              (one as ListenerDeclaration<never>).then(spied(tend), seen),
          }
        : one,
    );
    const g: Garden = garden({
      toolkits: [github, { ...pr, listens } as typeof pr],
      roles: [fixer],
    });
    onGitHub(g.world, "t0ken");
    g.choose("automations", "on");
    const wearer = g.wear("fixer");
    await wearer.call("pr.take", ONE);
    const me =
      wearer.caller.who.kind === "tendy" ? wearer.caller.who.tendy : null;
    const looked = async (
      pulled: Pull,
      reads = 1,
    ): Promise<readonly Called[]> => {
      for (let n = 0; n < reads; n += 1)
        answer(g.world.http, detailOf(shown(pulled), { login: TEND }));
      const from = calls.length;
      await g.advance(WATCH_LOOK_MS);
      await g.acted();
      return calls.slice(from);
    };
    return { g, me, looked };
  };

  const settledOnly = (me: string | null): readonly Called[] => [
    { kind: "settled", to: me ?? "", key: KEY },
  ];

  test("a change request on an older head, with newer approvals at the head, records nothing owed", async () => {
    const { g, me, looked } = await watched();
    g.world.http.respond("POST", REQUESTED, ok({}));
    expect(
      await looked(
        {
          reviewDecision: "CHANGES_REQUESTED",
          reviews: startOf([wren(OLDER), ...APPROVALS]),
        },
        2,
      ),
    ).toEqual(settledOnly(me));
  });

  test("control: the same change request at the head is recorded quietly, keyed by the pull request, at the head and that cause", async () => {
    const { me, looked } = await watched();
    const calls = await looked({
      reviewDecision: "CHANGES_REQUESTED",
      reviews: startOf([...APPROVALS, wren(AT)]),
    });
    expect(
      calls.map((one) =>
        one.kind === "assign" ? { to: one.to, about: one.about } : one,
      ),
    ).toEqual([
      {
        to: me ?? "",
        about: { key: KEY, generation: `${AT} change:R0`, quiet: true },
      },
    ]);
  });

  test("a reviewer asked and not yet reviewing records nothing owed", async () => {
    const { me, looked } = await watched();
    expect(
      await looked({
        reviews: startOf([]),
        reviewRequests: {
          nodes: [{ requestedReviewer: { __typename: "User", login: "fern" } }],
        },
      }),
    ).toEqual(settledOnly(me));
  });

  test("CI pending records nothing; failing is held once however often it is seen; a rest after it is reminded once in pr's words, the next rest stalls under the pull request's key, and green settles it", async () => {
    const { looked } = await watched();
    const b = bench({
      parts: new Map(),
      entries: [entry(LONE, null, null, { kind: "idle" })],
    });
    const replay = async (
      calls: readonly Called[],
    ): Promise<readonly string[]> => {
      const answers: string[] = [];
      for (const one of calls) {
        if (one.kind === "settled") await b.clear(LONE, one.key, PR);
        else
          answers.push(
            await b.oblige(
              LONE,
              one.about?.key ?? "",
              one.about?.generation ?? "",
              one.words,
              PR,
            ),
          );
      }
      return answers;
    };
    const pending = await replay(await looked(ci("PENDING")));
    const opened = await replay(await looked(ci("FAILURE")));
    const before = [...b.sent];
    await b.turn(LONE, IDLE);
    const confirmed = await replay(await looked(ci("FAILURE")));
    await b.turn(LONE, IDLE);
    const again = await replay(await looked(ci("FAILURE")));
    const stall = finishedOf(b.parts.get(LONE) ?? "none").stall;
    await replay(await looked(ci("SUCCESS")));
    await b.stop();
    const failing =
      "the fixes o/r#1 still needs: CI fails at the head. Read what it owes at https://github.com/o/r/pull/1 with `pr.owes` and do it, or, if it must wait for a ticket or pull request to land first, say which with `pr.waitFor`; if the person said to take it up at a later time, propose `garden.snooze` of your garden until then.";
    expect([
      pending,
      opened,
      before,
      confirmed,
      again,
      b.sent,
      stall?.of,
      stall?.failure,
      finishedOf(b.parts.get(LONE) ?? "none").stall,
      b.parts.get(LONE)?.obligations,
    ]).toEqual([
      [],
      ["assigned"],
      [],
      ["held"],
      ["held"],
      [
        {
          to: LONE,
          words: stillOwedWords(failing),
          key: expect.stringContaining(`finishing/${LONE}/pr/${KEY}/1/`),
        },
      ],
      { toolkit: PR, key: KEY },
      IDLE_AGAIN,
      null,
      [],
    ]);
  });
});
