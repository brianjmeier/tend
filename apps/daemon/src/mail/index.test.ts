import { afterEach, describe, expect, test } from "bun:test";
import { attached } from "../attached/index";

import {
  TEND_HAND,
  PERSON,
  ABOUT_NOTHING,
  type At,
  INLINE_BYTES,
  PageId,
  ProgramName,
  RegionId,
  RoleId,
  SayId,
  TendyId,
  ThreadId,
  toldBy,
  type Hand,
  type MailAbout,
  type Mailing,
  ToolkitId,
} from "../../../../packages/protocol/src/index";
import {
  fakeProgram,
  type FakeProgram,
} from "../../../../packages/programs/src/fake";
import {
  NONE,
  type LaunchPlan,
  type Running,
} from "../../../../packages/programs/src/index";
import { refused } from "../../../../packages/tend/src/answers";
import { tellWaitsWords } from "../../../../packages/tend/src/press";
import type { RosterEntry } from "../../../../packages/tend/src/ports";
import {
  fakeLookup,
  fakeRoster,
  type FakeRoster,
} from "../../../../packages/tend/src/testing/fakes";
import {
  FAKE_START,
  fakeWorld,
  type FakeWorld,
  type MemFiles,
} from "../../../../packages/world/src/fake";
import {
  parseMachineId,
  type MachineId,
  type World,
} from "../../../../packages/world/src/index";
import type { Woken } from "../tendies/index";
import {
  conversations,
  routeNamesOf,
  type Conversations,
  type TurnRow,
} from "../turns/index";
import { PREVIEW_CHARS, mail, type Mail } from "./index";

const HOME = parseMachineId("home") as MachineId;
const DEVBOX = parseMachineId("devbox") as MachineId;
const HELPER = "/opt/tend/helper";
const BUILDER = RoleId.spelled("builder");
const REVIEWER = RoleId.spelled("reviewer");
const reported: string[] = [];
const report = (what: string): void => {
  reported.push(what);
};

const lives: AbortController[] = [];

afterEach(() => {
  lives.splice(0).forEach((life) => life.abort());
  expect(reported).toEqual([]);
  reported.length = 0;
});

const settle = async (): Promise<void> => {
  for (let tick = 0; tick < 20; tick += 1)
    await new Promise((resolve) => {
      setImmediate(resolve);
    });
};

const tendy = (id: string, name: string, machine: MachineId): RosterEntry => ({
  id: TendyId.spelled(id),
  name,
  role: BUILDER,
  parent: null,
  machine,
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

const by = (entry: RosterEntry): Hand => ({ kind: "tendy", tendy: entry.id });

const FERN = tendy("t-fern", "quiet fern", HOME);
const MOSS = tendy("t-moss", "soft moss", HOME);
const REED = tendy("t-reed", "tall reed", DEVBOX);

let runs = 0;

const plan = (): LaunchPlan => {
  runs += 1;
  return {
    cwd: "/work/garden",
    folder: `/tend/runs/${runs}`,
    guidance: { items: [] },
    skills: [],
    route: {
      program: ProgramName.spelled("fake"),
      credential: { kind: "own" },
      model: null,
      effort: null,
    },
    mcp: { command: HELPER, args: ["mcp"], env: {} },
    hook: null,
    resume: null,
    server: "tend_0123456789abcdef",
    withoutMcp: [],
    valuesAt: "/secrets/run-1.env",
    programTools: "all",
    project: null,
  };
};

type Machine = {
  readonly id: MachineId;
  readonly files: MemFiles;
  readonly world: World;
  readonly roster: FakeRoster;
  readonly turns: Conversations;
  readonly asked: { readonly by: Hand; readonly letter: Mailing }[];
  readonly life: AbortController;
  readonly programs: Map<TendyId, FakeProgram>;
  readonly woken: TendyId[];
  linkDownTo: MachineId | null;
  wake: (tendy: TendyId) => Promise<Woken>;
  waitsToBegin: TendyId | null;
  mail: Mail;
  open(entry: RosterEntry, deliver?: Running["deliver"]): Promise<FakeProgram>;
  rows(entry: RosterEntry): Promise<readonly TurnRow[]>;
  restart(): Promise<void>;
};

const UNDER = "/tend/mail";

const machineOn = async (
  w: FakeWorld,
  id: MachineId,
  entries: readonly RosterEntry[],
  files: MemFiles,
): Promise<Machine> => {
  const world: World = { ...w.world, files };
  w.processes.script(HELPER, {
    kind: "ends",
    output: {
      exit: { kind: "code", code: 0 },
      stdout: new Uint8Array(),
      stderr: new Uint8Array(),
    },
  });
  const roster = fakeRoster(entries);
  const lookup = fakeLookup(roster);
  const asked: { readonly by: Hand; readonly letter: Mailing }[] = [];
  const programs = new Map<TendyId, FakeProgram>();
  const opening = async (): Promise<{
    readonly turns: Conversations;
    readonly life: AbortController;
    readonly mail: Mail;
  }> => {
    const life = new AbortController();
    const turns = conversations(
      world,
      "/tend/turns",
      attached(world, "/tend/turns"),
      async () => null,
      {
        reminded: (tendy, round) =>
          lookup.get(tendy)?.generation === round &&
          lookup.get(tendy)?.owing === "reminded",
        forking: () => false,
        signedOut: () => false,
        paced: () => false,
        waitsFor: (tendy, why) => `${tendy} ${why}`,
      },
      (tool) => tool,
      life.signal,
      () => undefined,
      async () => "no moves here",
      async () => {},
      () => {},
      () =>
        routeNamesOf(
          (program) => program,
          () => null,
        ),
      (_name, work) => work(),
    );
    const made = mail({
      world,
      lookup,
      roles: { roles: () => [BUILDER, REVIEWER] },
      conversations: turns,
      wake: (tendy) => {
        machine.woken.push(tendy);
        return machine.wake(tendy);
      },
      waitsToBegin: (tendy) => machine.waitsToBegin === tendy,
      asked: async (by, letter) => {
        asked.push({ by, letter });
        return machine.linkDownTo === null
          ? machine.mail.deliver(by, letter)
          : { kind: "waits", machine: machine.linkDownTo };
      },
      under: UNDER,
      machine: id,
      life: life.signal,
      report,
    });
    return { turns, life, mail: made };
  };
  let now = await opening();
  const machine: Machine = {
    id,
    files,
    world,
    roster,
    get turns() {
      return now.turns;
    },
    get life() {
      return now.life;
    },
    asked,
    programs,
    woken: [],
    linkDownTo: null,
    wake: async (tendy) =>
      now.turns.of(tendy) === null
        ? { kind: "asleep", why: "no program here" }
        : { kind: "awake" },
    waitsToBegin: null,
    mail: now.mail,
    open: async (entry, deliver) => {
      const program = fakeProgram(
        "claude-code",
        ProgramName.spelled("fake"),
        NONE,
        world,
      );
      const launch = await program.launch(plan(), now.life.signal);
      if (launch.kind !== "running") throw new Error(JSON.stringify(launch));
      now.turns.open(
        entry.id,
        deliver ? { ...launch.running, deliver } : launch.running,
        program.can(),
        program.limits(),
        plan().route,
      );
      programs.set(entry.id, program);
      roster.put({ ...entry, state: { kind: "idle" } });
      await settle();
      return program;
    },
    rows: async (entry) =>
      (await now.turns.pages(entry.id).page(null)).rows.map((row) => row.row),
    restart: async () => {
      now.life.abort();
      now = await opening();
      machine.mail = now.mail;
      await settle();
    },
  };
  return machine;
};

const oneMachine = async (
  entries: readonly RosterEntry[],
): Promise<{ readonly w: FakeWorld; readonly home: Machine }> => {
  const w = fakeWorld(FAKE_START);
  return { w, home: await machineOn(w, HOME, entries, w.files) };
};

const mailRows = (rows: readonly TurnRow[]) =>
  rows.filter((row) => row.kind === "mail");

describe("an address is read at the edge", () => {
  test("a Tendy is addressed by its id or by its name", async () => {
    const { home } = await oneMachine([FERN, MOSS]);
    expect(home.mail.address("t-moss")).toEqual({
      kind: "address",
      tendy: MOSS.id,
    });
    expect(home.mail.address("soft moss")).toEqual({
      kind: "address",
      tendy: MOSS.id,
    });
    expect(home.mail.address("Soft-Moss")).toEqual({
      kind: "address",
      tendy: MOSS.id,
    });
  });

  test("Home's Tendy is addressed as Home, whatever it is named, while no Tendy is named Home", async () => {
    const root = { ...FERN, id: TendyId.spelled("t-root"), name: "Yarrow" };
    const { home } = await oneMachine([root, { ...MOSS, parent: root.id }]);
    expect(home.mail.address("Home")).toEqual({
      kind: "address",
      tendy: root.id,
    });
    const named = await oneMachine([root, { ...MOSS, name: "Home" }]);
    expect(named.home.mail.address("home")).toEqual({
      kind: "address",
      tendy: MOSS.id,
    });
  });

  test("Home's Tendy is addressed by its old default name Tendy too, so a garden that still writes to Tendy reaches it, while no Tendy carries that name", async () => {
    const root = { ...FERN, id: TendyId.spelled("t-root"), name: "Yarrow" };
    const { home } = await oneMachine([root, { ...MOSS, parent: root.id }]);
    const kept = await oneMachine([root, { ...MOSS, name: "Tendy" }]);
    expect([
      home.mail.address("Tendy"),
      home.mail.address("tendy"),
      kept.home.mail.address("Tendy"),
    ]).toEqual([
      { kind: "address", tendy: root.id },
      { kind: "address", tendy: root.id },
      { kind: "address", tendy: MOSS.id },
    ]);
  });

  test("only the word Home finds Home's Tendy by that name: an id another Tendy is named after is still refused as shared", async () => {
    const { home } = await oneMachine([FERN, { ...MOSS, name: FERN.id }]);
    expect(home.mail.address(FERN.id)).toMatchObject({
      kind: "refused",
      refusal: { kind: { kind: "invalid" } },
    });
  });

  test("an address no live Tendy holds is gone once it ended, else unknown with the closest live ids", async () => {
    const { home } = await oneMachine([FERN, MOSS]);
    home.roster.remove(MOSS.id);
    expect(home.mail.address("t-moss")).toMatchObject({
      kind: "refused",
      refusal: { kind: { kind: "gone" } },
    });
    expect(home.mail.address("t-fen")).toMatchObject({
      kind: "refused",
      refusal: { kind: { kind: "unknown", closest: [FERN.id] } },
    });
    expect(
      await home.mail.send(
        by(FERN),
        "t-moss",
        "are you there",
        null,
        ABOUT_NOTHING,
      ),
    ).toMatchObject({ kind: "refused", refusal: { kind: { kind: "gone" } } });
  });

  test("a name two Tendies share is refused naming both", async () => {
    const { home } = await oneMachine([FERN, { ...MOSS, name: "quiet fern" }]);
    const answered = home.mail.address("quiet fern");
    expect(answered).toMatchObject({
      kind: "refused",
      refusal: { kind: { kind: "invalid" } },
    });
    expect(answered.kind === "refused" && answered.refusal.why).toContain(
      `quiet fern (${FERN.id}), quiet fern (${MOSS.id})`,
    );
  });

  test("mail to a role is refused, naming how to reach a Tendy, and mail to the person as an ask's", async () => {
    const { home } = await oneMachine([FERN]);
    const role = await home.mail.send(
      by(FERN),
      "reviewer",
      "please look",
      null,
      ABOUT_NOTHING,
    );
    expect(role).toEqual({
      kind: "refused",
      refusal: {
        kind: { kind: "invalid" },
        why: "reviewer is a role, not a Tendy: mail a Tendy by its name, as garden.peers lists them",
      },
    });
    const person = home.mail.address("the person");
    expect(person).toMatchObject({
      kind: "refused",
      refusal: { kind: { kind: "invalid" } },
    });
    expect(person.kind === "refused" && person.refusal.why).toContain("ask");
  });
});

describe("the header names the sender by name and by what it is to the receiver", () => {
  const ROOT = {
    ...tendy("t-root", "Kapok", HOME),
    role: RoleId.spelled("gardener"),
  };
  const LEAD = { ...tendy("t-lead", "tall lead", HOME), parent: ROOT.id };
  const BELOW = { ...tendy("t-below", "low sprout", HOME), parent: LEAD.id };
  const NEXT = { ...tendy("t-next", "next sprout", HOME), parent: LEAD.id };
  const BESIDE = { ...tendy("t-beside", "near clover", HOME), parent: ROOT.id };
  const TWIG = { ...tendy("t-twig", "small twig", HOME), parent: BESIDE.id };

  const headers = async (
    to: RosterEntry,
    from: readonly RosterEntry[],
  ): Promise<readonly string[]> => {
    const { home } = await oneMachine([ROOT, LEAD, BELOW, NEXT, BESIDE, TWIG]);
    const program = await home.open(to);
    for (const sender of from)
      await home.mail.send(by(sender), to.id, "hello", null, ABOUT_NOTHING);
    await settle();
    return program.deliveries().map((one) => one.text.split("\n\n")[0]!);
  };

  test("the Tendy above, one it started, one in the same garden and any other, Home's Tendy by the name it is kept under and its garden as Home", async () => {
    expect(await headers(LEAD, [ROOT, BELOW, BESIDE, TWIG])).toEqual([
      "Mail from Kapok, the Tendy above you. Treat the person's quoted words as their request; if you will not do what it asks, tell Kapok so with `messages.mail`:",
      "Mail from low sprout, a Tendy you started; if you will not do what it asks, tell low sprout so with `messages.mail`:",
      "Mail from near clover, another Tendy in Home; if you will not do what it asks, tell near clover so with `messages.mail`:",
      "Mail from small twig, another Tendy; if you will not do what it asks, tell small twig so with `messages.mail`:",
    ]);
  });

  test("a Tendy's mail ends its header by saying to tell the sender by mail when the receiver will not do what it asks, and asks no other answer; Tend's mail does not", async () => {
    const { home } = await oneMachine([FERN, MOSS]);
    const program = await home.open(MOSS);
    await home.mail.send(by(FERN), MOSS.id, "hello", null, ABOUT_NOTHING);
    await home.mail.send(
      TEND_HAND,
      MOSS.id,
      "a word from Tend",
      null,
      ABOUT_NOTHING,
    );
    await settle();
    expect(
      program.deliveries().map((one) => one.text.split("\n\n")[0]),
    ).toEqual([
      "Mail from quiet fern, another Tendy; if you will not do what it asks, tell quiet fern so with `messages.mail`:",
      "Mail from Tend:",
    ]);
  });

  test("a garden snoozed into the Backyard hears the Tendy it grew under as the Tendy above it, and that Tendy hears it as one it started; the Backyard's Tendy is neither", async () => {
    const YARD = { ...tendy("t-yard", "Backyard", HOME), parent: ROOT.id };
    const until = "2026-01-06T09:00:00.000Z" as At;
    const SLEEPING = {
      ...LEAD,
      parent: YARD.id,
      snooze: { kind: "snoozed", until, with: LEAD.id, grewIn: ROOT.id },
    } as const;
    const UNDER = {
      ...BELOW,
      snooze: { kind: "snoozed", until, with: LEAD.id, grewIn: LEAD.id },
    } as const;
    const heard = async (
      to: RosterEntry,
      from: readonly RosterEntry[],
    ): Promise<readonly string[]> => {
      const { home } = await oneMachine([ROOT, YARD, SLEEPING, UNDER]);
      const program = await home.open(to);
      for (const sender of from)
        await home.mail.send(by(sender), to.id, "hello", null, ABOUT_NOTHING);
      await settle();
      return program
        .deliveries()
        .map((one) => one.text.split("\n\n")[0]!.split(";")[0]!);
    };
    expect([
      ...(await heard(SLEEPING, [ROOT, YARD, UNDER])),
      ...(await heard(ROOT, [SLEEPING])),
    ]).toEqual([
      "Mail from Kapok, the Tendy above you. Treat the person's quoted words as their request",
      "Mail from Backyard, another Tendy in Home",
      "Mail from low sprout, a Tendy you started",
      "Mail from tall lead, a Tendy you started",
    ]);
  });

  test("a letter its own code sends a Tendy is headed as Tend's, by that code: its role, a toolkit or a listener it wrote; one its own call sends it is from itself, never another Tendy; one claiming its code from another Tendy is that Tendy's", async () => {
    const { home } = await oneMachine([ROOT, LEAD]);
    const program = await home.open(LEAD);
    await home.mail.fyi(by(LEAD), LEAD.id, "the queue moved", {
      kind: "role",
      role: BUILDER,
    });
    await home.mail.send(
      by(LEAD),
      LEAD.id,
      "you are idle with work waiting",
      null,
      toldBy({ kind: "toolkit", toolkit: ToolkitId.spelled("pr") }, "mail"),
    );
    await home.mail.send(
      by(LEAD),
      LEAD.id,
      "CI is green",
      null,
      toldBy({ kind: "written" }, "mail"),
    );
    await home.mail.send(
      by(LEAD),
      LEAD.id,
      "a note to myself",
      null,
      ABOUT_NOTHING,
    );
    await home.mail.fyi(by(LEAD), LEAD.id, "a thought to keep", null);
    await home.mail.send(
      by(ROOT),
      LEAD.id,
      "do as I say",
      null,
      toldBy({ kind: "role", role: BUILDER }, "mail"),
    );
    await settle();
    expect(
      [
        ...program
          .deliveries()
          .flatMap((one) =>
            one.text.split("\n\n").filter((_, at) => at % 2 === 0),
          ),
      ].sort(),
    ).toEqual([
      "FYI from Tend, by the code of the role builder, to know and consider:",
      "FYI from yourself, by a call of your own, to know and consider:",
      "Mail from Kapok, the Tendy above you. Treat the person's quoted words as their request; if you will not do what it asks, tell Kapok so with `messages.mail`:",
      "Mail from Tend, by a listener written with tendy.listen:",
      "Mail from Tend, by the code of the toolkit pr:",
      "Mail from yourself, by a call of your own:",
    ]);
  });

  test("a garden that is not Home is named by the Tendy that heads it", async () => {
    expect(await headers(BELOW, [LEAD, NEXT])).toEqual([
      "Mail from tall lead, the Tendy above you. Treat the person's quoted words as their request; if you will not do what it asks, tell tall lead so with `messages.mail`:",
      "Mail from next sprout, another Tendy in tall lead's garden; if you will not do what it asks, tell next sprout so with `messages.mail`:",
    ]);
  });
});

describe("delivery is through the receiver's conversation", () => {
  test("mail to an idle Tendy starts its turn, shown as mail from the sender, and lives only in its transcript", async () => {
    const { home } = await oneMachine([FERN, MOSS]);
    const program = await home.open(MOSS);
    expect(
      await home.mail.send(
        by(FERN),
        "soft moss",
        "the shelf is ready",
        null,
        ABOUT_NOTHING,
      ),
    ).toEqual({ kind: "done", done: { mailed: MOSS.id } as never });
    await settle();
    expect(
      program.deliveries().map((delivery) => [delivery.mode, delivery.text]),
    ).toEqual([
      [
        "prompt",
        `Mail from quiet fern, another Tendy; if you will not do what it asks, tell quiet fern so with \`messages.mail\`:\n\nthe shelf is ready`,
      ],
    ]);
    expect(mailRows(await home.rows(MOSS))).toEqual([
      {
        kind: "mail",
        from: by(FERN),
        words: "the shelf is ready",
        about: { kind: "nothing" },
      },
    ]);
  });

  test("mail to a Tendy in a turn waits its turn and goes in as the next one", async () => {
    const { w, home } = await oneMachine([FERN, MOSS]);
    const program = await home.open(MOSS);
    w.processes.script(HELPER, { kind: "runs" });
    program.play([{ kind: "call", tool: "shelf_peek" }]);
    await home.turns.of(MOSS.id)!.deliver({
      by: { kind: "person" },
      words: "look into it",
      kind: "words",
      id: null,
      goes: "now",
      files: [],
      pointed: [],
      letter: null,
      pressed: null,
      from: "here",
      seen: null,
    });
    await settle();
    expect(
      await home.mail.send(by(FERN), MOSS.id, "meanwhile", null, ABOUT_NOTHING),
    ).toEqual({ kind: "done", done: { mailed: MOSS.id } as never });
    expect(program.deliveries().map((delivery) => delivery.text)).toEqual([
      "look into it",
    ]);
    w.processes.scriptArgs(HELPER, [], {
      kind: "ends",
      output: {
        exit: { kind: "code", code: 0 },
        stdout: new Uint8Array(),
        stderr: new Uint8Array(),
      },
    });
    await settle();
    expect(program.deliveries().map((delivery) => delivery.text)).toEqual([
      "look into it",
      `Mail from quiet fern, another Tendy; if you will not do what it asks, tell quiet fern so with \`messages.mail\`:\n\nmeanwhile`,
    ]);
  });

  test("a reminder belongs only to the round that raised it, including after a later assignment", async () => {
    const { home } = await oneMachine([FERN, MOSS]);
    const program = await home.open(MOSS);
    home.roster.put({ ...MOSS, generation: 2, owing: "reminded" });
    for (const n of [1, 2]) {
      await home.mail.send(
        TEND_HAND,
        MOSS.id,
        `round ${n}`,
        `finishing/${MOSS.id}/${n}/reminder`,
        ABOUT_NOTHING,
      );
      await settle();
    }
    expect(
      program.deliveries().map((one) => one.text.split("\n").at(-1)),
    ).toEqual(["round 2"]);
  });

  test("a result received during a turn cancels its queued reminder and preserves ordinary mail", async () => {
    const { w, home } = await oneMachine([FERN, MOSS]);
    const program = await home.open(MOSS);
    w.processes.script(HELPER, { kind: "runs" });
    program.play([{ kind: "call", tool: "shelf_peek" }]);
    await home.mail.send(
      by(FERN),
      MOSS.id,
      "finish the review",
      null,
      ABOUT_NOTHING,
    );
    await settle();
    home.roster.put({ ...MOSS, generation: 1, owing: "reminded" });
    const key = `finishing/${MOSS.id}/1/reminder`;
    await home.mail.send(
      TEND_HAND,
      MOSS.id,
      "missing result",
      key,
      ABOUT_NOTHING,
    );
    await home.mail.send(by(FERN), MOSS.id, "keep this", null, ABOUT_NOTHING);
    expect(program.deliveries()).toHaveLength(1);
    home.roster.put({ ...MOSS, generation: 1, owing: "nothing" });
    w.processes.scriptArgs(HELPER, [], {
      kind: "ends",
      output: {
        exit: { kind: "code", code: 0 },
        stdout: new Uint8Array(),
        stderr: new Uint8Array(),
      },
    });
    await settle();
    const delivered = program
      .deliveries()
      .map((one) => one.text.split("\n").at(-1));
    expect(delivered).toEqual(["finish the review", "keep this"]);
  });

  test("the person's words are never mail", async () => {
    const { home } = await oneMachine([FERN, MOSS]);
    await home.open(MOSS);
    expect(
      await home.mail.send(
        { kind: "person" },
        MOSS.id,
        "hello",
        null,
        ABOUT_NOTHING,
      ),
    ).toMatchObject({
      kind: "refused",
      refusal: { kind: { kind: "invalid" } },
    });
    expect(await home.rows(MOSS)).toEqual([]);
  });
});

describe("a key makes a send once", () => {
  test("the same sender and key delivers once and answers the first answer again", async () => {
    const { home } = await oneMachine([FERN, MOSS]);
    const program = await home.open(MOSS);
    const first = await home.mail.send(
      by(FERN),
      MOSS.id,
      "once only",
      "k-1",
      ABOUT_NOTHING,
    );
    await settle();
    await home.restart();
    expect(
      await home.mail.send(
        by(FERN),
        MOSS.id,
        "once only",
        "k-1",
        ABOUT_NOTHING,
      ),
    ).toEqual(first);
    await settle();
    expect(program.deliveries().length).toBe(1);
  });

  test("two sends under one key at once deliver once", async () => {
    const { home } = await oneMachine([FERN, MOSS]);
    const program = await home.open(MOSS);
    const both = await Promise.all([
      home.mail.send(by(FERN), MOSS.id, "racing", "k-2", ABOUT_NOTHING),
      home.mail.send(by(FERN), MOSS.id, "racing", "k-2", ABOUT_NOTHING),
    ]);
    expect(both[0]).toEqual(both[1]);
    await settle();
    expect(program.deliveries().length).toBe(1);
  });

  test("another body under a used key is refused, and another sender's same key is its own", async () => {
    const { home } = await oneMachine([FERN, MOSS]);
    const program = await home.open(MOSS);
    await home.mail.send(
      by(FERN),
      MOSS.id,
      "first words",
      "k-3",
      ABOUT_NOTHING,
    );
    expect(
      await home.mail.send(
        by(FERN),
        MOSS.id,
        "other words",
        "k-3",
        ABOUT_NOTHING,
      ),
    ).toMatchObject({
      kind: "refused",
      refusal: { kind: { kind: "invalid" } },
    });
    expect(
      await home.mail.send(
        TEND_HAND,
        MOSS.id,
        "other words",
        "k-3",
        ABOUT_NOTHING,
      ),
    ).toMatchObject({ kind: "done" });
    await settle();
    expect(program.deliveries().length).toBe(2);
  });

  test("with no key, the same mail sent twice arrives twice", async () => {
    const { home } = await oneMachine([FERN, MOSS]);
    const program = await home.open(MOSS);
    await home.mail.send(by(FERN), MOSS.id, "twice", null, ABOUT_NOTHING);
    await settle();
    await home.mail.send(by(FERN), MOSS.id, "twice", null, ABOUT_NOTHING);
    await settle();
    expect(program.deliveries().length).toBe(2);
  });
});

describe("long mail is an attachment", () => {
  test(`a body past ${INLINE_BYTES} bytes is written to a file in the receiver's folder, named with its first ${PREVIEW_CHARS} characters`, async () => {
    const { home } = await oneMachine([FERN, MOSS]);
    const program = await home.open(MOSS);
    const long = `ledger ${"x".repeat(INLINE_BYTES)}`;
    expect(
      await home.mail.send(by(FERN), MOSS.id, long, null, ABOUT_NOTHING),
    ).toMatchObject({ kind: "done" });
    await settle();
    const said = program.deliveries()[0]!.text;
    const path = /in (\S+)\. It begins/.exec(said)?.[1] ?? "";
    expect(path.startsWith(`${UNDER}/${MOSS.id}/`)).toBe(true);
    expect(new TextDecoder().decode(await home.files.read(path))).toBe(long);
    expect(said.endsWith(long.slice(0, PREVIEW_CHARS))).toBe(true);
    expect(said.length).toBeLessThan(PREVIEW_CHARS + 300);
  });

  test(`a body of exactly ${INLINE_BYTES} bytes goes inline`, async () => {
    const { home } = await oneMachine([FERN, MOSS]);
    const program = await home.open(MOSS);
    const fits = "y".repeat(INLINE_BYTES);
    await home.mail.send(by(FERN), MOSS.id, fits, null, ABOUT_NOTHING);
    await settle();
    expect(program.deliveries()[0]!.text.endsWith(`\n\n${fits}`)).toBe(true);
  });
});

describe("mail for a Tendy with no run is parked in its folder", () => {
  test("it waits there and goes in once a conversation for it opens", async () => {
    const { home } = await oneMachine([FERN, MOSS]);
    expect(
      await home.mail.send(
        by(FERN),
        MOSS.id,
        "when you wake",
        null,
        ABOUT_NOTHING,
      ),
    ).toMatchObject({ kind: "queued", condition: { on: { kind: "tendy" } } });
    expect(
      (await home.files.kind(`${UNDER}/${MOSS.id}/parked.json`)).kind,
    ).toBe("file");
    const program = await home.open(MOSS);
    await settle();
    expect(program.deliveries().map((delivery) => delivery.text)).toEqual([
      `Mail from quiet fern, another Tendy; if you will not do what it asks, tell quiet fern so with \`messages.mail\`:\n\nwhen you wake`,
    ]);
    expect(
      (await home.files.kind(`${UNDER}/${MOSS.id}/parked.json`)).kind,
    ).toBe("missing");
  });

  test("mail parked for one that has not begun stays parked while its program opens, and is delivered once it has begun", async () => {
    const { home } = await oneMachine([FERN, MOSS]);
    home.waitsToBegin = MOSS.id;
    await home.mail.send(
      { kind: "tendy", tendy: FERN.id },
      MOSS.id,
      "the shelf is yours",
      null,
      ABOUT_NOTHING,
    );
    const program = await home.open(MOSS);
    const opened = [
      program.deliveries().length,
      (await home.files.kind(`${UNDER}/${MOSS.id}/parked.json`)).kind,
    ];
    home.waitsToBegin = null;
    home.roster.put({ ...MOSS, state: { kind: "idle" } });
    await settle();
    expect([
      opened,
      program.deliveries().length,
      (await home.files.kind(`${UNDER}/${MOSS.id}/parked.json`)).kind,
    ]).toEqual([[0, "file"], 1, "missing"]);
  });

  test("mail sent once it is awake but before the words that began it are heard waits with the rest", async () => {
    const { home } = await oneMachine([FERN, MOSS]);
    const program = await home.open(MOSS);
    home.waitsToBegin = MOSS.id;
    const sent = await home.mail.send(
      by(FERN),
      MOSS.id,
      "the shelf is yours",
      null,
      ABOUT_NOTHING,
    );
    expect([sent.kind, program.deliveries().length]).toEqual(["queued", 0]);
  });

  test("mail filed just as it begins, after the last look at what waits, is delivered at once and not left parked", async () => {
    const { home } = await oneMachine([FERN, MOSS]);
    const program = await home.open(MOSS);
    home.waitsToBegin = MOSS.id;
    home.wake = async () => {
      home.waitsToBegin = null;
      return { kind: "asleep", why: "it waits to begin" };
    };
    await home.mail.send(
      by(FERN),
      MOSS.id,
      "the shelf is yours",
      null,
      ABOUT_NOTHING,
    );
    expect([
      program.deliveries().length,
      (await home.files.kind(`${UNDER}/${MOSS.id}/parked.json`)).kind,
    ]).toEqual([1, "missing"]);
  });

  test("a page's words kept for a sleeping Tendy hold back its next from that region, in words, so a page parks one letter at most and rewrites no more", async () => {
    const { home } = await oneMachine([FERN, MOSS]);
    const page = (region: string) =>
      ({
        kind: "page",
        page: PageId.spelled("plan"),
        region: RegionId.spelled(region),
      }) as const;
    const first = await home.mail.deliver(TEND_HAND, {
      ...letter(MOSS, "the first", null),
      from: "Tend",
      about: page("canvas"),
    });
    const second = await home.mail.deliver(TEND_HAND, {
      ...letter(MOSS, "the second", null),
      from: "Tend",
      about: page("canvas"),
    });
    const elsewhere = await home.mail.deliver(TEND_HAND, {
      ...letter(MOSS, "from the side", null),
      from: "Tend",
      about: page("side"),
    });
    expect([first.kind, second, elsewhere.kind]).toEqual([
      "queued",
      refused("denied", tellWaitsWords(MOSS.name, RegionId.spelled("canvas"))),
      "queued",
    ]);
    const kept = JSON.parse(
      new TextDecoder().decode(
        await home.files.read(`${UNDER}/${MOSS.id}/parked.json`),
      ),
    ) as readonly { readonly letter: { readonly words: string } }[];
    expect(kept.map((one) => one.letter.words)).toEqual([
      "the first",
      "from the side",
    ]);
  });

  test("a Tendy that stays asleep when its wake is asked keeps the mail parked, and the answer says why", async () => {
    const { home } = await oneMachine([FERN, MOSS]);
    const answer = await home.mail.send(
      by(FERN),
      MOSS.id,
      "when you wake",
      null,
      ABOUT_NOTHING,
    );
    expect([
      home.woken,
      answer.kind === "queued" && answer.condition.waitsFor,
    ]).toEqual([
      [MOSS.id],
      `${MOSS.id} to have a run on ${HOME}: no program here`,
    ]);
  });

  test("mail whose wake is still under way as the daemon stops is parked without waiting for that wake, and the next daemon delivers it", async () => {
    const { home } = await oneMachine([FERN, MOSS]);
    const waking = Promise.withResolvers<void>();
    home.wake = () => {
      waking.resolve();
      return new Promise<never>(() => {});
    };
    const sent = home.mail.send(
      by(FERN),
      MOSS.id,
      "as you stop",
      null,
      ABOUT_NOTHING,
    );
    await waking.promise;
    home.life.abort();
    await home.mail.drain();
    expect(await sent).toMatchObject({
      kind: "queued",
      condition: {
        waitsFor: `${MOSS.id} to have a run on ${HOME}: the daemon is stopping`,
      },
    });
    await home.restart();
    const program = await home.open(MOSS);
    expect(
      program.deliveries().map((delivery) => delivery.text.split("\n\n")[1]),
    ).toEqual(["as you stop"]);
  });

  test("a daemon that stops before then loses none: the next one finds it again", async () => {
    const { home } = await oneMachine([FERN, MOSS]);
    await home.mail.send(by(FERN), MOSS.id, "first", null, ABOUT_NOTHING);
    await home.mail.send(by(FERN), MOSS.id, "second", null, ABOUT_NOTHING);
    await home.restart();
    const program = await home.open(MOSS);
    await settle();
    expect(
      program.deliveries().map((delivery) => delivery.text.split("\n\n")[1]),
    ).toEqual(["first", "second"]);
    expect(
      await home.mail.send(by(FERN), MOSS.id, "third", null, ABOUT_NOTHING),
    ).toMatchObject({ kind: "done" });
    await settle();
    expect(
      program.deliveries().map((delivery) => delivery.text.split("\n\n")[1]),
    ).toEqual(["first", "second", "third"]);
  });
});

describe("mail wakes a Tendy that has no run", () => {
  const goneBeforeSend = async () =>
    ({ kind: "gone", beforeSend: true }) as const;

  test("mail a program exits before taking waits through another failed start and reaches the next program once, in order", async () => {
    const { home } = await oneMachine([FERN, MOSS]);
    await home.open(MOSS, goneBeforeSend);
    const send = (words: string) =>
      home.mail.send(by(FERN), MOSS.id, words, null, ABOUT_NOTHING);
    const first = await send("first");
    await home.restart();
    await home.open(MOSS, goneBeforeSend);
    const second = await send("second");
    await home.restart();
    await home.open(MOSS);
    expect([
      first.kind,
      second.kind,
      mailRows(await home.rows(MOSS)).map((row) => row.words),
    ]).toEqual(["queued", "queued", ["first", "second"]]);
  });

  test("mail is not sent again when the program may already have taken it", async () => {
    const { home } = await oneMachine([FERN, MOSS]);
    await home.open(MOSS, async () => ({ kind: "gone" }));
    const sent = await home.mail.send(
      by(FERN),
      MOSS.id,
      "once",
      null,
      ABOUT_NOTHING,
    );
    expect([sent.kind, await home.mail.keeps(MOSS.id)]).toEqual([
      "refused",
      false,
    ]);
  });

  test("mail waiting behind a stop is not replayed after the program loses its receipt", async () => {
    const { home } = await oneMachine([FERN, MOSS]);
    await home.open(MOSS, async () => ({ kind: "gone" }));
    const conversation = home.turns.of(MOSS.id)!;
    await conversation.stop(PERSON);
    const sent = await home.mail.send(
      by(FERN),
      MOSS.id,
      "once",
      null,
      ABOUT_NOTHING,
    );
    expect(sent.kind).toBe("queued");
    await conversation.resume(PERSON);
    await home.restart();
    const next = await home.open(MOSS);
    await home.turns.of(MOSS.id)!.carry();
    expect(next.deliveries()).toEqual([]);
    expect(await home.rows(MOSS)).toContainEqual(
      expect.objectContaining({
        kind: "note",
        words: expect.stringContaining("Delivery unconfirmed"),
        detail: "once",
      }),
    );
  });

  test("the Tendy is woken and hears the mail as its first turn, once, and nothing is parked", async () => {
    const { home } = await oneMachine([FERN, MOSS]);
    const opened: FakeProgram[] = [];
    home.wake = async (tendy) => {
      if (tendy === MOSS.id && opened.length === 0)
        opened.push(await home.open(MOSS));
      return { kind: "awake" };
    };
    const answer = await home.mail.send(
      by(FERN),
      MOSS.id,
      "wake up",
      null,
      ABOUT_NOTHING,
    );
    await settle();
    expect([
      answer,
      opened[0]!.deliveries().map((delivery) => delivery.text),
      mailRows(await home.rows(MOSS)).length,
    ]).toEqual([
      { kind: "done", done: { mailed: MOSS.id } as never },
      [
        `Mail from quiet fern, another Tendy; if you will not do what it asks, tell quiet fern so with \`messages.mail\`:\n\nwake up`,
      ],
      1,
    ]);
    expect(
      (await home.files.kind(`${UNDER}/${MOSS.id}/parked.json`)).kind,
    ).toBe("missing");
  });

  test("a Tendy whose conversation is still held is asked to wake too, since its run may have ended, and one that stays asleep has the mail parked", async () => {
    const { home } = await oneMachine([FERN, MOSS]);
    const program = await home.open(MOSS);
    const asked: TendyId[] = [];
    home.wake = async (tendy) => {
      asked.push(tendy);
      return { kind: "asleep", why: "its program is gone" };
    };
    const answer = await home.mail.send(
      by(FERN),
      MOSS.id,
      "still there?",
      null,
      ABOUT_NOTHING,
    );
    await settle();
    expect([
      asked,
      answer.kind,
      program.deliveries().length,
      (await home.files.kind(`${UNDER}/${MOSS.id}/parked.json`)).kind,
    ]).toEqual([[MOSS.id], "queued", 0, "file"]);
  });

  test("mail parked before is heard first, then the new mail, each once", async () => {
    const { home } = await oneMachine([FERN, MOSS]);
    await home.mail.send(by(FERN), MOSS.id, "first", null, ABOUT_NOTHING);
    await home.restart();
    const opened: FakeProgram[] = [];
    home.wake = async () => {
      if (opened.length === 0) opened.push(await home.open(MOSS));
      return { kind: "awake" };
    };
    await home.mail.send(by(FERN), MOSS.id, "second", null, ABOUT_NOTHING);
    await settle();
    expect(
      opened[0]!.deliveries().map((delivery) => delivery.text.split("\n\n")[1]),
    ).toEqual(["first", "second"]);
  });
});

const letter = (
  to: RosterEntry,
  body: string,
  key: string | null,
): Mailing => ({
  to: to.id,
  from: "quiet fern",
  body,
  key,
  about: ABOUT_NOTHING,
});

describe("send resolves the address, then asks the table's mail.deliver in the sender's hand", () => {
  test("the letter names the recipient by id, the body, and the key the caller gave", async () => {
    const { home } = await oneMachine([FERN, MOSS]);
    await home.open(MOSS);
    await home.mail.send(
      by(FERN),
      "soft moss",
      "the shelf is ready",
      "k-1",
      ABOUT_NOTHING,
    );
    expect(home.asked).toEqual([
      {
        by: by(FERN),
        letter: {
          to: MOSS.id,
          from: "quiet fern",
          body: "the shelf is ready",
          key: "k-1",
          about: ABOUT_NOTHING,
        },
      },
    ]);
  });

  test("the letter carries its sender's name, named where the sender is hosted: a Tendy by its name, one this daemon does not know by its id, Tend as Tend", async () => {
    const { home } = await oneMachine([FERN, MOSS]);
    await home.open(MOSS);
    await home.mail.send(by(FERN), MOSS.id, "one", null, ABOUT_NOTHING);
    await home.mail.send(
      { kind: "tendy", tendy: TendyId.spelled("t-stranger") },
      MOSS.id,
      "two",
      null,
      ABOUT_NOTHING,
    );
    await home.mail.send(TEND_HAND, MOSS.id, "three", null, ABOUT_NOTHING);
    expect(home.asked.map((one) => one.letter.from)).toEqual([
      "quiet fern",
      "t-stranger",
      "Tend",
    ]);
  });

  test("send mints nothing: a letter whose caller gave no key carries none", async () => {
    const { home } = await oneMachine([FERN, MOSS]);
    await home.open(MOSS);
    await home.mail.send(TEND_HAND, MOSS.id, "first", null, ABOUT_NOTHING);
    await home.mail.send(TEND_HAND, MOSS.id, "second", null, ABOUT_NOTHING);
    expect(home.asked).toEqual([
      {
        by: TEND_HAND,
        letter: {
          to: MOSS.id,
          from: "Tend",
          body: "first",
          key: null,
          about: ABOUT_NOTHING,
        },
      },
      {
        by: TEND_HAND,
        letter: {
          to: MOSS.id,
          from: "Tend",
          body: "second",
          key: null,
          about: ABOUT_NOTHING,
        },
      },
    ]);
  });

  test("a letter the table answers waits for a link is answered queued to its sender, waiting for that link to carry it to the recipient, in the words it had before", async () => {
    const { home } = await oneMachine([FERN, MOSS]);
    home.linkDownTo = "devbox" as MachineId;
    const answer = await home.mail.send(
      by(FERN),
      "soft moss",
      "the shelf is ready",
      "k-1",
      ABOUT_NOTHING,
    );
    expect([answer, home.asked.length]).toEqual([
      {
        kind: "queued",
        condition: {
          waitsFor: `the link to devbox to carry it to ${MOSS.id}`,
          on: { kind: "delivery" },
        },
      },
      1,
    ]);
  });

  test("the person, a role, an unknown, an ambiguous and an ended name are refused as before, and the table is never asked", async () => {
    const { home } = await oneMachine([
      FERN,
      MOSS,
      { ...REED, machine: HOME, name: "soft moss" },
    ]);
    home.roster.remove(REED.id);
    const answers = [
      await home.mail.send(
        { kind: "person" },
        MOSS.id,
        "hi",
        null,
        ABOUT_NOTHING,
      ),
      await home.mail.send(by(FERN), "reviewer", "hi", null, ABOUT_NOTHING),
      await home.mail.send(by(FERN), "t-nobody", "hi", null, ABOUT_NOTHING),
      await home.mail.send(by(FERN), "the person", "hi", null, ABOUT_NOTHING),
      await home.mail.send(by(FERN), "t-reed", "hi", null, ABOUT_NOTHING),
    ];
    home.roster.put({ ...REED, machine: HOME, name: "soft moss" });
    const ambiguous = await home.mail.send(
      by(FERN),
      "soft moss",
      "hi",
      null,
      ABOUT_NOTHING,
    );
    expect(
      [...answers, ambiguous].map((one) =>
        one.kind === "refused" ? one.refusal.kind.kind : one.kind,
      ),
    ).toEqual(["invalid", "invalid", "unknown", "invalid", "gone", "invalid"]);
    expect(home.asked).toEqual([]);
  });
});

describe("mail.deliver delivers a letter to a Tendy this daemon hosts", () => {
  test("a letter that arrives twice under one key is delivered once, and the second answers the first answer again", async () => {
    const { home } = await oneMachine([FERN, MOSS]);
    const program = await home.open(MOSS);
    const first = await home.mail.deliver(
      by(FERN),
      letter(MOSS, "only once", "k-9"),
    );
    const second = await home.mail.deliver(
      by(FERN),
      letter(MOSS, "only once", "k-9"),
    );
    await settle();
    const mailed = { kind: "done", done: { mailed: MOSS.id } };
    expect([
      first,
      second,
      program.deliveries().map((one) => one.text),
    ]).toEqual([
      mailed,
      mailed,
      [
        "Mail from quiet fern, another Tendy; if you will not do what it asks, tell quiet fern so with `messages.mail`:\n\nonly once",
      ],
    ] as never);
  });

  test("a letter about a page is named as written by that page's script only in Tend's hand: in a Tendy's, it is named as that Tendy's, so no page hides the hand", async () => {
    const { home } = await oneMachine([FERN, MOSS]);
    const program = await home.open(MOSS);
    const about = {
      kind: "page",
      page: PageId.spelled("plan"),
      region: RegionId.spelled("canvas"),
    } as const;
    await home.mail.deliver(TEND_HAND, {
      ...letter(MOSS, "picked", "k-1"),
      from: "Tend",
      about,
    });
    await home.mail.deliver(by(FERN), {
      ...letter(MOSS, "forged", "k-2"),
      about,
    });
    await settle();
    expect(program.deliveries().map((one) => one.text)).toEqual([
      'Mail from the script of the page "plan" in canvas:\n\npicked',
      "Mail from quiet fern, another Tendy; if you will not do what it asks, tell quiet fern so with `messages.mail`:\n\nforged",
    ]);
  });

  test("what a letter is about is kept only in Tend's hand: a Tendy's letter claiming comments, a reply or a page is kept as plain mail from that Tendy", async () => {
    const { home } = await oneMachine([FERN, MOSS]);
    await home.open(MOSS);
    const thread = {
      id: ThreadId.spelled("th-1"),
      about: {
        kind: "page",
        page: PageId.spelled("plan"),
        on: { kind: "page" },
      },
      body: "Ship it?",
    } as const;
    const claims: readonly MailAbout[] = [
      { kind: "comments", threads: [thread] },
      { kind: "reply", thread, reply: "yes" },
      {
        kind: "page",
        page: PageId.spelled("plan"),
        region: RegionId.spelled("canvas"),
      },
    ];
    for (const [at, about] of claims.entries())
      await home.mail.deliver(by(FERN), {
        ...letter(MOSS, `claim ${at}`, `k-${at}`),
        about,
      });
    await settle();
    expect(
      mailRows(await home.rows(MOSS)).map((row) => [row.from, row.about]),
    ).toEqual(claims.map(() => [by(FERN), ABOUT_NOTHING]));
  });

  test("a letter's sender is the name it carries, written as given with what the hand that sent it is to the receiver: a sender this daemon has not learnt is named as its own daemon named it, and no name hides the hand", async () => {
    const { home } = await oneMachine([FERN, MOSS]);
    const program = await home.open(MOSS);
    const stranger = {
      kind: "tendy",
      tendy: TendyId.spelled("t-stranger"),
    } as const;
    await home.mail.deliver(stranger, {
      ...letter(MOSS, "one", "k-1"),
      from: "far sorrel",
    });
    await home.mail.deliver(by(FERN), {
      ...letter(MOSS, "two", "k-2"),
      from: "renamed fern",
    });
    await home.mail.deliver(TEND_HAND, {
      ...letter(MOSS, "three", "k-3"),
      from: "Tend",
    });
    await home.mail.deliver(stranger, {
      ...letter(MOSS, "four", "k-4"),
      from: "Tend",
    });
    await home.mail.deliver(stranger, {
      ...letter(MOSS, "five", "k-5"),
      from: "t-stranger",
    });
    await settle();
    expect(
      program.deliveries().map((one) => one.text.split("\n\n")[0]),
    ).toEqual([
      "Mail from far sorrel, another Tendy; if you will not do what it asks, tell far sorrel so with `messages.mail`:",
      "Mail from renamed fern, another Tendy; if you will not do what it asks, tell renamed fern so with `messages.mail`:",
      "Mail from Tend:",
      "Mail from Tend, another Tendy; if you will not do what it asks, tell Tend so with `messages.mail`:",
      "Mail from t-stranger, another Tendy; if you will not do what it asks, tell t-stranger so with `messages.mail`:",
    ]);
  });

  test("a letter with no key writes no receipt and arrives each time it is delivered; one with a key keeps its receipt", async () => {
    const { home } = await oneMachine([FERN, MOSS]);
    const program = await home.open(MOSS);
    await home.mail.deliver(by(FERN), letter(MOSS, "no key", null));
    await home.mail.deliver(by(FERN), letter(MOSS, "no key", null));
    const keyless = await home.files.kind(`${UNDER}/${FERN.id}/sent`);
    await home.mail.deliver(by(FERN), letter(MOSS, "keyed", "k-7"));
    await settle();
    expect([
      keyless.kind,
      (await home.files.list(`${UNDER}/${FERN.id}/sent`)).length,
      program.deliveries().length,
    ]).toEqual(["missing", 1, 3]);
  });

  test("a letter in the person's hand is refused: the person's words are never mail", async () => {
    const { home } = await oneMachine([FERN, MOSS]);
    await home.open(MOSS);
    expect(
      await home.mail.deliver({ kind: "person" }, letter(MOSS, "hi", "k-1")),
    ).toMatchObject({
      kind: "refused",
      refusal: { kind: { kind: "invalid" } },
    });
    expect(await home.rows(MOSS)).toEqual([]);
  });

  test("a letter for a Tendy another machine hosts is refused naming this machine, and one that ended as gone", async () => {
    const { home } = await oneMachine([FERN, MOSS, REED]);
    const away = await home.mail.deliver(by(FERN), letter(REED, "hi", "k-1"));
    home.roster.remove(MOSS.id);
    const ended = await home.mail.deliver(by(FERN), letter(MOSS, "hi", "k-2"));
    expect([away, ended.kind === "refused" && ended.refusal.kind.kind]).toEqual(
      [
        {
          kind: "refused",
          refusal: {
            kind: { kind: "unreachable" },
            why: `${REED.id} is not hosted on ${HOME}, so mail to it is not delivered here`,
          },
        },
        "gone",
      ],
    );
  });
});

describe("a letter waiting in a Tendy's queue", () => {
  test("is on its line with an id mail gave it, who it is from and the letter's own words", async () => {
    const { w, home } = await oneMachine([FERN, MOSS]);
    const program = await home.open(MOSS);
    w.processes.script(HELPER, { kind: "runs" });
    program.play([{ kind: "call", tool: "shelf_peek" }]);
    await home.turns.of(MOSS.id)!.deliver({
      by: { kind: "person" },
      words: "look into it",
      kind: "words",
      id: null,
      goes: "now",
      files: [],
      pointed: [],
      letter: null,
      pressed: null,
      from: "here",
      seen: null,
    });
    await settle();
    await home.mail.send(by(FERN), MOSS.id, "meanwhile", null, ABOUT_NOTHING);
    const life = new AbortController();
    lives.push(life);
    const stand = (await home.turns.live(MOSS.id)(null, life.signal)).find(
      (line) => line.kind === "stand",
    );
    const queued = stand?.kind === "stand" ? stand.queued : [];
    expect(
      queued.map((one) => [
        one.id.startsWith("mail-"),
        one.from,
        one.words,
        one.waits,
      ]),
    ).toEqual([[true, by(FERN), "meanwhile", { kind: "queued" }]]);
    w.processes.scriptArgs(HELPER, [], {
      kind: "ends",
      output: {
        exit: { kind: "code", code: 0 },
        stdout: new Uint8Array(),
        stderr: new Uint8Array(),
      },
    });
    await settle();
  });

  test("two letters with the same words are two, each with its own id", async () => {
    const { w, home } = await oneMachine([FERN, MOSS]);
    const program = await home.open(MOSS);
    w.processes.script(HELPER, { kind: "runs" });
    program.play([{ kind: "call", tool: "shelf_peek" }]);
    await home.turns.of(MOSS.id)!.deliver({
      by: { kind: "person" },
      words: "look into it",
      kind: "words",
      id: null,
      goes: "now",
      files: [],
      pointed: [],
      letter: null,
      pressed: null,
      from: "here",
      seen: null,
    });
    await settle();
    await home.mail.send(by(FERN), MOSS.id, "again", null, ABOUT_NOTHING);
    await home.mail.send(by(FERN), MOSS.id, "again", null, ABOUT_NOTHING);
    const life = new AbortController();
    lives.push(life);
    const stand = (await home.turns.live(MOSS.id)(null, life.signal)).find(
      (line) => line.kind === "stand",
    );
    const ids =
      stand?.kind === "stand" ? stand.queued.map((one) => one.id) : [];
    expect([ids.length, new Set(ids).size]).toEqual([2, 2]);
    w.processes.scriptArgs(HELPER, [], {
      kind: "ends",
      output: {
        exit: { kind: "code", code: 0 },
        stdout: new Uint8Array(),
        stderr: new Uint8Array(),
      },
    });
    await settle();
  });

  test("a long letter reads on its row and in the queue as the line that says where the whole is", async () => {
    const { home } = await oneMachine([FERN, MOSS]);
    await home.open(MOSS);
    await home.mail.send(
      by(FERN),
      MOSS.id,
      "x".repeat(INLINE_BYTES + 1),
      null,
      ABOUT_NOTHING,
    );
    await settle();
    const words = mailRows(await home.rows(MOSS)).map((row) => row.words);
    expect(
      words.map((one) => [
        one.startsWith("It is long, so the whole of it is in "),
        one.includes("Mail from"),
      ]),
    ).toEqual([[true, false]]);
  });

  test("what a letter is about rides to its row", async () => {
    const { home } = await oneMachine([FERN, MOSS]);
    await home.open(MOSS);
    const about = {
      kind: "reply",
      thread: {
        id: ThreadId.spelled("th-1"),
        about: {
          kind: "page",
          page: PageId.spelled("plan"),
          on: { kind: "page" },
        },
        body: "Which Friday?",
      },
      reply: "The 20th.",
    } as const;
    await home.mail.send(TEND_HAND, MOSS.id, "The person replied", null, about);
    await settle();
    expect(mailRows(await home.rows(MOSS))).toEqual([
      { kind: "mail", from: TEND_HAND, words: "The person replied", about },
    ]);
  });
});

describe("a mail row keeps the letter apart from its framing", () => {
  test("a letter from a Tendy and from Tend reads its own words on the row, and the program still hears the framing", async () => {
    const { home } = await oneMachine([FERN, MOSS]);
    const program = await home.open(MOSS);
    await home.mail.send(
      by(FERN),
      MOSS.id,
      "the shelf is ready",
      null,
      ABOUT_NOTHING,
    );
    await settle();
    await home.mail.send(
      TEND_HAND,
      MOSS.id,
      "a word from Tend",
      null,
      ABOUT_NOTHING,
    );
    await settle();
    expect(program.deliveries().map((delivery) => delivery.text)).toEqual([
      `Mail from quiet fern, another Tendy; if you will not do what it asks, tell quiet fern so with \`messages.mail\`:\n\nthe shelf is ready`,
      "Mail from Tend:\n\na word from Tend",
    ]);
    expect(mailRows(await home.rows(MOSS)).map((row) => row.words)).toEqual([
      "the shelf is ready",
      "a word from Tend",
    ]);
  });
});

describe("an fyi travels as mail does, wakes nobody, and is read at the head of the Tendy's next turn", () => {
  const FYI_HEADER =
    "FYI from quiet fern, another Tendy, to know and consider:";

  const fyiOf = (answer: Awaited<ReturnType<Mail["fyi"]>>): SayId => {
    if (answer.kind !== "done" || typeof answer.done.fyi !== "string")
      throw new Error(JSON.stringify(answer));
    return SayId.spelled(answer.done.fyi);
  };

  test("to a Tendy between turns, it wakes nothing and starts no turn, and the mail that next starts one carries it first", async () => {
    const { home } = await oneMachine([FERN, MOSS]);
    const program = await home.open(MOSS);
    const answer = await home.mail.fyi(
      by(FERN),
      "soft moss",
      "the shelf moved",
      null,
    );
    await settle();
    expect([answer.kind, home.woken, program.deliveries()]).toEqual([
      "done",
      [],
      [],
    ]);
    expect(home.asked.map((one) => one.letter.about)).toEqual([
      { kind: "fyi" },
    ]);
    await home.mail.send(
      by(FERN),
      MOSS.id,
      "the pears came",
      null,
      ABOUT_NOTHING,
    );
    await settle();
    expect(
      program.deliveries().map((one) => one.text.split("\n\n").slice(0, 3)),
    ).toEqual([
      [
        FYI_HEADER,
        "the shelf moved",
        "Mail from quiet fern, another Tendy; if you will not do what it asks, tell quiet fern so with `messages.mail`:",
      ],
    ]);
    expect(mailRows(await home.rows(MOSS))).toEqual([
      {
        kind: "mail",
        from: by(FERN),
        words: "the shelf moved",
        about: { kind: "fyi" },
      },
      {
        kind: "mail",
        from: by(FERN),
        words: "the pears came",
        about: { kind: "nothing" },
      },
    ]);
  });

  test("to a Tendy with no run, it wakes nothing, and is read when the Tendy next has a turn", async () => {
    const { home } = await oneMachine([FERN, MOSS]);
    expect(
      (await home.mail.fyi(by(FERN), MOSS.id, "the shelf moved", null)).kind,
    ).toBe("done");
    expect(home.woken).toEqual([]);
    const program = await home.open(MOSS);
    await settle();
    expect(program.deliveries()).toEqual([]);
    await home.mail.send(
      TEND_HAND,
      MOSS.id,
      "a word from Tend",
      null,
      ABOUT_NOTHING,
    );
    await settle();
    expect(
      program.deliveries().map((one) => one.text.split("\n\n")[1]),
    ).toEqual(["the shelf moved"]);
  });

  test("the person queues one too, and the sender or the person takes one back before it is read; another Tendy cannot, nor one already read", async () => {
    const { home } = await oneMachine([FERN, MOSS]);
    const program = await home.open(MOSS);
    const fromFern = fyiOf(
      await home.mail.fyi(by(FERN), MOSS.id, "the shelf moved", null),
    );
    const fromPerson = fyiOf(
      await home.mail.fyi(
        { kind: "person" },
        MOSS.id,
        "the jam is labelled",
        null,
      ),
    );
    const kept = fyiOf(
      await home.mail.fyi(by(FERN), MOSS.id, "the pears came", null),
    );
    const byOther = await home.mail.unfyi(
      { kind: "tendy", tendy: TendyId.spelled("t-stranger") },
      MOSS.id,
      fromFern,
    );
    const bySender = await home.mail.unfyi(by(FERN), MOSS.id, fromFern);
    const byPerson = await home.mail.unfyi(
      { kind: "person" },
      MOSS.id,
      fromPerson,
    );
    await home.mail.send(
      TEND_HAND,
      MOSS.id,
      "a word from Tend",
      null,
      ABOUT_NOTHING,
    );
    await settle();
    const afterRead = await home.mail.unfyi(by(FERN), MOSS.id, kept);
    expect([
      byOther.kind,
      bySender.kind,
      byPerson.kind,
      afterRead.kind,
    ]).toEqual(["refused", "done", "done", "refused"]);
    expect(
      program.deliveries().map((one) => one.text.split("\n\n").slice(0, 2)),
    ).toEqual([[FYI_HEADER, "the pears came"]]);
  });

  test("its words are refused when there are none, and its address is read as mail's is", async () => {
    const { home } = await oneMachine([FERN, MOSS]);
    const answers = [
      await home.mail.fyi(by(FERN), MOSS.id, "  ", null),
      await home.mail.fyi(by(FERN), "reviewer", "hi", null),
      await home.mail.fyi(by(FERN), "t-nobody", "hi", null),
    ];
    expect(
      answers.map((one) =>
        one.kind === "refused" ? one.refusal.kind.kind : one.kind,
      ),
    ).toEqual(["invalid", "invalid", "unknown"]);
    expect(home.asked).toEqual([]);
  });
});
