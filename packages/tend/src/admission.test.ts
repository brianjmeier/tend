import { describe, expect, test } from "bun:test";

import {
  GARDENER,
  RoleId,
  TendyId,
  ToolkitId,
  type Answer,
  type Json,
  type Refusal,
  type TendyReach,
} from "../../protocol/src/index";
import { done } from "./answers";
import { defineRole, type Role } from "./role";
import {
  defineToolkit,
  type SupervisorDeclaration,
  type Toolkit,
} from "./toolkit";
import { CallName } from "./ids";
import {
  personCaller,
  tendyCaller,
  type Admission,
  type Admit,
  type Caller,
  type RosterEntry,
} from "./ports";
import type { Tend } from "./tend";
import { garden, type Garden } from "./testing/index";
import { fakeRoster } from "./testing/fakes";
import { localMachine } from "../../world/src/index";
import { admission, admit, listing, reachTendy } from "./admission";
import { holding } from "./holding";
import { onlyToolkitsWords } from "./tool";

type Verdict = "admitted" | Refusal;

type Made = {
  readonly caller: Caller;
  readonly answers: { readonly [call: string]: Answer };
};

const carrying = (
  id: string,
  tools: readonly string[],
  carries: readonly string[],
): Role =>
  defineRole({
    id,
    tools,
    listens: [],
    skills: [],
    settings: [],
    secrets: [],
    board: "board.garden",
    helpers: [],
    carries,
    worksIn: { kind: "folder" },
    programTools: "all",
    palette: "role-1",
    offeredFirst: false,
  });

const role = (id: string, tools: readonly string[]): Role =>
  carrying(id, tools, []);

const INPUTS: { readonly [call: string]: Json } = {
  "shelf.put": { item: "jam" },
  "shelf.peek": {},
  "shelf.count": {},
  "watch.seen": {},
  "ledger.look": {},
  "ledger.write": {},
  "notes.read": {},
};

const callAll = async (tend: Tend, calls: readonly string[]): Promise<Made> => {
  const answers: { [call: string]: Answer } = {};
  for (const call of calls)
    answers[call] = await tend.call(call, INPUTS[call]!);
  return { caller: tend.caller, answers };
};

const planted = () => {
  const bySupervisor: Made[] = [];
  const byTool: Made[] = [];
  const shelf = defineToolkit({
    id: "shelf",
    name: "Shelf",
    needs: "Needs nothing beside it.",
    jobs: [],
    settings: [],
    secrets: [],
    tools: {
      put: {
        says: "Puts an item on the shelf.",
        input: { item: "string" },
        onlyReads: false,
        calledBy: "anyone",
        call: async (_tend, input) => done("put", input.item),
      },
      peek: {
        says: "What is on the shelf.",
        input: {},
        onlyReads: true,
        calledBy: "anyone",
        call: async () => done("items", []),
      },
      count: {
        says: "How many items the shelf holds.",
        input: {},
        onlyReads: true,
        calledBy: "anyone",
        call: async () => done("count", 0),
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
    ended: async (tend) => {
      byTool.push(await callAll(tend, ["shelf.put", "shelf.count"]));
    },
  });
  const look: SupervisorDeclaration<unknown> = {
    id: "look",
    when: async () => true,
    then: async (tend) => {
      bySupervisor.push(await callAll(tend, ["watch.seen", "shelf.put"]));
      return { kind: "allow", reason: "seen", words: null };
    },
  };
  const watch = defineToolkit({
    id: "watch",
    name: "Watch",
    needs: "Needs nothing beside it.",
    jobs: [],
    settings: [],
    secrets: [],
    tools: {
      seen: {
        says: "What the watch has seen.",
        input: {},
        onlyReads: true,
        calledBy: "anyone",
        call: async () => done("seen", []),
      },
    },
    listens: [],
    words: {},
    publishes: {},
    base: false,
    supervises: { covers: "owner", supervisors: [look], helpers: [] },
    skills: [],
    components: {},
    results: [],
    ended: async () => {},
  });
  const g: Garden = garden({
    toolkits: [shelf, watch],
    roles: [
      role("builder", ["shelf.put", "shelf.peek"]),
      role("fixer", ["shelf.count"]),
      role("lister", ["shelf.put", "shelf.peek", "ghost.haunt"]),
      carrying("keeper", ["watch.seen"], ["shelf"]),
    ],
  });
  const port = admission(
    () => g.roster.roster(),
    () => g,
  );
  return { g, port, bySupervisor, byTool };
};

const fromGarden = (answer: Answer): Verdict =>
  answer.kind === "refused" ? answer.refusal : "admitted";

const fromAdmission = (answer: Admission): Verdict =>
  answer.kind === "refused" ? answer.refusal : "admitted";

const ask = (
  port: Admit,
  caller: Caller,
  call: string,
  input: Json = INPUTS[call] ?? {},
): Verdict =>
  fromAdmission(
    port.admit({ caller, within: null, call: CallName.spelled(call), input }),
  );

const tendyOf = (tend: Tend): TendyId => {
  if (tend.caller.who.kind !== "tendy")
    throw new Error("the garden wore no Tendy");
  return tend.caller.who.tendy;
};

const entryIn = (g: Garden, tendy: TendyId): RosterEntry => {
  const found = g.roster.roster().entries.find((entry) => entry.id === tendy);
  if (found === undefined)
    throw new Error(`${tendy} is not on the garden's roster`);
  return found;
};

const kindOf = (verdict: Verdict): string =>
  verdict === "admitted" ? verdict : verdict.kind.kind;

describe("admit, beside the fake garden", () => {
  test("a Tendy is admitted to a call its role picks and refused denied one it does not, naming the role and the call, as the garden refuses it", async () => {
    const { g, port } = planted();
    const builder = g.wear("builder");
    const made = await callAll(builder, ["shelf.put", "shelf.count"]);
    const verdicts = ["shelf.put", "shelf.count"].map((call) =>
      ask(port, builder.caller, call),
    );
    expect(verdicts).toEqual(
      ["shelf.put", "shelf.count"].map((call) =>
        fromGarden(made.answers[call]!),
      ),
    );
    expect(verdicts).toEqual([
      "admitted",
      { kind: { kind: "denied" }, why: "builder does not pick shelf.count" },
    ]);
  });

  test("the role is read from the roster on each call: a Builder that becomes a Fixer is admitted to the Fixer's calls and refused the Builder's, whatever role its call still claims", async () => {
    const { g, port } = planted();
    const builder = g.wear("builder");
    const id = tendyOf(builder);
    expect(ask(port, builder.caller, "shelf.put")).toBe("admitted");
    g.roster.put({ ...entryIn(g, id), role: RoleId.spelled("fixer") });
    const made = await callAll(g.tendOf(id), ["shelf.put", "shelf.count"]);
    const verdicts = ["shelf.put", "shelf.count"].map((call) =>
      ask(port, builder.caller, call),
    );
    expect(verdicts).toEqual(
      ["shelf.put", "shelf.count"].map((call) =>
        fromGarden(made.answers[call]!),
      ),
    );
    expect(verdicts).toEqual([
      { kind: { kind: "denied" }, why: "fixer does not pick shelf.put" },
      "admitted",
    ]);
  });

  test("the role book is read on each call: a reloaded role that picks one more call is admitted to it on the next call", async () => {
    const { g, port } = planted();
    const builder = g.wear("builder");
    expect(kindOf(ask(port, builder.caller, "shelf.count"))).toBe("denied");
    g.swap({
      kind: "role",
      role: role("builder", ["shelf.put", "shelf.peek", "shelf.count"]),
    });
    expect(ask(port, builder.caller, "shelf.count")).toBe("admitted");
    expect(ask(port, builder.caller, "shelf.count")).toEqual(
      fromGarden(await builder.call("shelf.count", {})),
    );
  });

  test("a caller not on the roster, ended or never there, is refused unknown, not denied", async () => {
    const { g, port } = planted();
    const builder = g.wear("builder");
    const left = entryIn(g, tendyOf(builder));
    await g.leave(left.id, { kind: "person" });
    const never = tendyCaller({ ...left, id: TendyId.spelled("t-never") });
    const verdicts = [
      ask(port, builder.caller, "shelf.put"),
      ask(port, never, "shelf.put"),
    ];
    expect(verdicts.map(kindOf)).toEqual(["unknown", "unknown"]);
    expect(
      verdicts.map((verdict) => (verdict === "admitted" ? "" : verdict.why)),
    ).toEqual([
      `no Tendy ${left.id} is on the roster`,
      "no Tendy t-never is on the roster",
    ]);
  });

  test("no claim in the call widens it: a caller claiming another role or garden, or an input naming another caller, role or garden, is admitted or refused as the same call without it, and admitted as the roster has it", async () => {
    const { g, port } = planted();
    const builder = g.wear("builder");
    const entry = entryIn(g, tendyOf(builder));
    const claiming: Caller = {
      kind: "tendy",
      who: { kind: "tendy", tendy: entry.id },
      role: GARDENER,
      garden: TendyId.spelled("t-elsewhere"),
    };
    const claims: Json = {
      caller: g.home,
      role: GARDENER,
      garden: g.home,
      item: "jam",
    };
    ["shelf.put", "shelf.count"].forEach((call) => {
      const plain = ask(port, builder.caller, call);
      expect([
        ask(port, claiming, call),
        ask(port, builder.caller, call, claims),
        ask(port, claiming, call, claims),
      ]).toEqual([plain, plain, plain]);
    });
    const admitted = port.admit({
      caller: claiming,
      within: null,
      call: CallName.spelled("shelf.put"),
      input: claims,
    });
    expect(admitted).toEqual({
      kind: "admitted",
      admitted: { caller: tendyCaller(entry) },
    });
  });

  test("a supervisor is admitted to its own toolkit's tools and nothing more, as the garden admits it", async () => {
    const { g, port, bySupervisor } = planted();
    const builder = g.wear("builder");
    await builder.call("shelf.peek", {});
    const made = bySupervisor[0]!;
    expect(made.caller.kind).toBe("supervisor");
    const verdicts = ["watch.seen", "shelf.put"].map((call) =>
      ask(port, made.caller, call),
    );
    expect(verdicts).toEqual(
      ["watch.seen", "shelf.put"].map((call) =>
        fromGarden(made.answers[call]!),
      ),
    );
    expect(verdicts).toEqual([
      "admitted",
      {
        kind: { kind: "denied" },
        why: "a supervisor of watch calls only watch's own tools and the reads every role holds, and shelf.put is neither",
      },
    ]);
  });

  test("a supervisor is admitted to a read of a toolkit every role holds, and refused that toolkit's write and another toolkit's read, as the garden admits it", async () => {
    const heard: Made[] = [];
    const toolkitOf = (
      id: string,
      tools: Parameters<typeof defineToolkit>[0]["tools"],
      base: boolean,
      supervises: Parameters<typeof defineToolkit>[0]["supervises"],
    ) =>
      defineToolkit({
        id,
        name: id,
        needs: "Needs nothing beside it.",
        jobs: [],
        settings: [],
        secrets: [],
        tools,
        listens: [],
        words: {},
        publishes: {},
        base,
        supervises,
        skills: [],
        components: {},
        results: [],
        ended: async () => {},
      });
    const ledger = toolkitOf(
      "ledger",
      {
        look: {
          says: "Reads the ledger.",
          input: {},
          onlyReads: true,
          calledBy: "anyone",
          call: async () => done("lines", []),
        },
        write: {
          says: "Writes the ledger.",
          input: {},
          onlyReads: false,
          calledBy: "anyone",
          call: async () => done("written", true),
        },
      },
      true,
      null,
    );
    const notes = toolkitOf(
      "notes",
      {
        read: {
          says: "Reads the notes.",
          input: {},
          onlyReads: true,
          calledBy: "anyone",
          call: async () => done("notes", []),
        },
      },
      false,
      null,
    );
    const hearing: SupervisorDeclaration<unknown> = {
      id: "hear",
      when: async () => true,
      then: async (tend) => {
        heard.push(
          await callAll(tend, ["ledger.look", "ledger.write", "notes.read"]),
        );
        return { kind: "allow", reason: "heard", words: null };
      },
    };
    const watch = toolkitOf(
      "watch",
      {
        seen: {
          says: "What the watch has seen.",
          input: {},
          onlyReads: true,
          calledBy: "anyone",
          call: async () => done("seen", []),
        },
      },
      false,
      { covers: "owner", supervisors: [hearing], helpers: [] },
    );
    const g = garden({
      toolkits: [ledger, notes, watch],
      roles: [role("builder", ["notes.read"])],
    });
    const port = admission(
      () => g.roster.roster(),
      () => g,
    );
    await g.wear("builder").call("notes.read", {});
    const made = heard[0]!;
    const calls = ["ledger.look", "ledger.write", "notes.read"];
    const verdicts = calls.map((call) => ask(port, made.caller, call));
    expect(verdicts).toEqual(
      calls.map((call) => fromGarden(made.answers[call]!)),
    );
    expect(verdicts).toEqual([
      "admitted",
      {
        kind: { kind: "denied" },
        why: "a supervisor of watch calls only watch's own tools and the reads every role holds, and ledger.write is neither",
      },
      {
        kind: { kind: "denied" },
        why: "a supervisor of watch calls only watch's own tools and the reads every role holds, and notes.read is neither",
      },
    ]);
  });

  test("a toolkit, wearing no role, is admitted to every call, as the garden admits it", async () => {
    const { g, port, byTool } = planted();
    const builder = g.wear("builder");
    await g.leave(tendyOf(builder), { kind: "person" });
    const made = byTool[0]!;
    expect(made.caller.kind).toBe("toolkit");
    const verdicts = ["shelf.put", "shelf.count"].map((call) =>
      ask(port, made.caller, call),
    );
    expect(verdicts).toEqual(
      ["shelf.put", "shelf.count"].map((call) =>
        fromGarden(made.answers[call]!),
      ),
    );
    expect(verdicts).toEqual(["admitted", "admitted"]);
  });
  test("the person, wearing no role, is admitted to every call, a call no role picks too, as the garden admits them, and an unknown call is still refused unknown", async () => {
    const { g, port } = planted();
    const person = g.press(g.home);
    const made = await callAll(person, ["shelf.put", "shelf.count"]);
    const verdicts = ["shelf.put", "shelf.count", "nobody.picks"].map((call) =>
      ask(port, personCaller(g.home), call),
    );
    expect(verdicts).toEqual(["admitted", "admitted", "admitted"]);
    expect(
      ["shelf.put", "shelf.count"].map((call) =>
        fromGarden(made.answers[call]!),
      ),
    ).toEqual(["admitted", "admitted"]);
    expect(
      port.admit({
        caller: person.caller,
        within: null,
        call: CallName.spelled("shelf.put"),
        input: {},
      }),
    ).toEqual({ kind: "admitted", admitted: { caller: personCaller(g.home) } });
    expect(kindOf(fromGarden(await person.call("nobody.picks", {})))).toBe(
      "unknown",
    );
  });
});

describe("listing", () => {
  test("answers each call the role picks with the input the book gives it, in the role's order, leaving out a call no tool holds", () => {
    const { g } = planted();
    const lister = tendyOf(g.wear("lister"));
    expect(listing(lister, g.roster.roster(), g)).toEqual({
      tools: [
        {
          call: CallName.spelled("shelf.put"),
          input: g.input(CallName.spelled("shelf.put"))!,
        },
        {
          call: CallName.spelled("shelf.peek"),
          input: g.input(CallName.spelled("shelf.peek"))!,
        },
      ],
    });
    expect(g.input(CallName.spelled("shelf.put"))).not.toBeNull();
  });

  test("follows the role the Tendy wears now, and lists nothing for a caller not on the roster", () => {
    const { g } = planted();
    const builder = tendyOf(g.wear("builder"));
    g.roster.put({ ...entryIn(g, builder), role: RoleId.spelled("fixer") });
    expect(
      listing(builder, g.roster.roster(), g).tools.map((listed) => listed.call),
    ).toEqual([CallName.spelled("shelf.count")]);
    expect(listing(TendyId.spelled("t-never"), g.roster.roster(), g)).toEqual({
      tools: [],
    });
  });

  test("a role that carries a toolkit is listed every tool of it after its own picks, and admitted to each, though it picks none of them", () => {
    const { g, port } = planted();
    const keeper = g.wear("keeper");
    expect(
      listing(tendyOf(keeper), g.roster.roster(), g).tools.map(
        (one) => one.call,
      ),
    ).toEqual(
      ["watch.seen", "shelf.put", "shelf.peek", "shelf.count"].map(
        CallName.spelled,
      ),
    );
    expect(
      ["shelf.put", "shelf.count", "watch.seen"].map((call) =>
        ask(port, keeper.caller, call),
      ),
    ).toEqual(["admitted", "admitted", "admitted"]);
  });

  test("admit and listing agree on a direct call with the same roster and book", () => {
    const { g } = planted();
    const builder = g.wear("builder");
    const listed = listing(tendyOf(builder), g.roster.roster(), g).tools.map(
      (one) => one.call,
    );
    const admitted = [...listed, CallName.spelled("shelf.count")].filter(
      (call) =>
        admit(
          { caller: builder.caller, within: null, call, input: {} },
          g.roster.roster(),
          g,
        ).kind === "admitted",
    );
    expect(admitted).toEqual(listed);
  });
});

describe("a tool only toolkits call", () => {
  const inside = CallName.spelled("vault.inside");
  const shut: Verdict = {
    kind: { kind: "denied" },
    why: onlyToolkitsWords(inside),
  };
  const reaching = (
    id: string,
    tools: Toolkit["tools"],
    made: Made[],
  ): Toolkit =>
    defineToolkit({
      id,
      name: id,
      needs: "Needs nothing beside it.",
      jobs: [],
      settings: [],
      secrets: [],
      tools,
      listens: [],
      words: {},
      publishes: {},
      base: false,
      supervises: null,
      skills: [],
      components: {},
      results: [],
      ended: async (tend) => {
        made.push({
          caller: tend.caller,
          answers: { "vault.inside": await tend.call("vault.inside", {}) },
        });
      },
    });
  const vaulted = (thieving: boolean) => {
    const byVault: Made[] = [];
    const byThief: Made[] = [];
    const vault = reaching(
      "vault",
      {
        open: {
          says: "Opens the vault.",
          input: {},
          onlyReads: true,
          calledBy: "anyone",
          call: async (tend) => tend.call("vault.inside", {}),
        },
        shared: {
          says: "Read by another toolkit.",
          input: {},
          onlyReads: true,
          calledBy: "any-toolkit",
          call: async () => done("ok", true),
        },
        locked: {
          says: "Read by a named toolkit.",
          input: {},
          onlyReads: true,
          calledBy: "toolkit:key",
          call: async () => done("ok", true),
        },
        inside: {
          says: "What the vault holds, read by its own code.",
          input: {},
          onlyReads: true,
          calledBy: "toolkits",
          call: async () => done("held", ["gold"]),
        },
      },
      byVault,
    );
    const thief = reaching(
      "thief",
      {
        pick: {
          says: "Picks the vault.",
          input: {},
          onlyReads: true,
          calledBy: "anyone",
          call: async (tend) => tend.call("vault.inside", {}),
        },
      },
      byThief,
    );
    const toolkits = thieving ? [vault, thief] : [vault];
    const g: Garden = garden({
      toolkits,
      roles: [
        carrying(
          "keeper",
          [],
          toolkits.map((one) => one.id),
        ),
      ],
    });
    return {
      g,
      byVault,
      byThief,
      port: admission(
        () => g.roster.roster(),
        () => g,
      ),
    };
  };

  test("the declared caller restriction applies even when the caller is a person or has the tool", () => {
    const { g, port } = vaulted(true);
    for (const caller of [g.wear("keeper").caller, personCaller(g.home)]) {
      for (const [name, origins] of [
        ["vault.open", [null, "vault", "key", "thief"]],
        ["vault.inside", ["vault"]],
        ["vault.shared", ["vault", "key", "thief"]],
        ["vault.locked", ["key"]],
      ] as const) {
        for (const within of [null, "vault", "key", "thief"]) {
          const result = port.admit({
            caller,
            call: CallName.spelled(name),
            within: within === null ? null : ToolkitId.spelled(within),
            input: {},
          });
          expect(result.kind).toBe(
            origins.some((origin) => origin === within)
              ? "admitted"
              : "refused",
          );
        }
      }
    }
  });

  test("a tool shared with one or all toolkits is never admitted directly", () => {
    const { g, port } = vaulted(true);
    const caller = g.wear("keeper").caller;
    const allowed = (name: string) =>
      [null, ToolkitId.spelled("thief"), ToolkitId.spelled("key")].map(
        (within) =>
          port.admit({
            caller,
            within,
            call: CallName.spelled(name),
            input: {},
          }).kind,
      );
    expect(allowed("vault.shared")).toEqual([
      "refused",
      "admitted",
      "admitted",
    ]);
    expect(allowed("vault.locked")).toEqual(["refused", "refused", "admitted"]);
  });

  test("is left out of what a role carrying its toolkit is listed, and refused to that Tendy and to the person", async () => {
    const { g, port } = vaulted(false);
    const keeper = g.wear("keeper");
    expect(
      listing(tendyOf(keeper), g.roster.roster(), g).tools.map(
        (one) => one.call,
      ),
    ).toEqual([CallName.spelled("vault.open")]);
    expect([
      ask(port, keeper.caller, "vault.inside"),
      ask(port, personCaller(g.home), "vault.inside"),
      fromGarden(await keeper.call("vault.inside", {})),
    ]).toEqual([shut, shut, shut]);
  });

  test("is admitted to its toolkit's own code, which reads it for a Tendy that calls the tool listed to it", async () => {
    const { g, port, byVault } = vaulted(false);
    const keeper = g.wear("keeper");
    const opened = await keeper.call("vault.open", {});
    await g.leave(tendyOf(keeper), { kind: "person" });
    const made = byVault[0]!;
    const own = fromAdmission(
      port.admit({
        caller: made.caller,
        within: ToolkitId.spelled("vault"),
        call: inside,
        input: {},
      }),
    );
    expect([
      made.caller.kind,
      own,
      fromGarden(made.answers["vault.inside"]!),
      opened,
    ]).toEqual(["toolkit", "admitted", "admitted", done("held", ["gold"])]);
  });

  test("is refused to another toolkit's code, in its own hand or calling it for a Tendy", async () => {
    const { g, byThief } = vaulted(true);
    const keeper = g.wear("keeper");
    const picked = await keeper.call("thief.pick", {});
    await g.leave(tendyOf(keeper), { kind: "person" });
    expect([
      fromGarden(picked),
      fromGarden(byThief[0]!.answers["vault.inside"]!),
    ]).toEqual([shut, shut]);
  });
});

describe("a Tendy started with limited reach", () => {
  const bell = defineToolkit({
    id: "bell",
    name: "Bell",
    needs: "Needs nothing beside it.",
    jobs: [],
    settings: [],
    secrets: [],
    tools: {
      ring: {
        says: "Rings another Tendy.",
        input: {},
        onlyReads: false,
        reachesTendies: true,
        calledBy: "anyone",
        call: async () => done("rung", 0),
      },
      hush: {
        says: "Hushes the bell.",
        input: {},
        onlyReads: false,
        reachesTendies: false,
        calledBy: "anyone",
        call: async () => done("hushed", 0),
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
  const ringer = carrying("ringer", ["bell.ring", "bell.hush"], []);
  const held = holding(
    () => ({
      role: (id) => (id === ringer.id ? ringer : null),
      toolkit: (id) => (id === bell.id ? bell : null),
    }),
    () => [],
  );
  const one = (id: string, reach: TendyReach): RosterEntry => ({
    id: TendyId.spelled(id),
    name: id,
    role: ringer.id,
    parent: null,
    machine: localMachine(),
    worktree: null,
    state: { kind: "idle" },
    helping: null,
    reach,
    kept: { kind: "none" },
    turns: 0,
    result: null,
    runsOn: null,
    snooze: { kind: "awake" },
    owing: "nothing",
    generation: 0,
    stall: null,
    restsOn: "nothing",
  });
  const roster = fakeRoster([
    one("t-port", "limited"),
    one("t-moss", "all"),
  ]).roster();
  const asked = (
    tendy: string,
    within: string | null,
    call: string,
  ): string => {
    const answer = admit(
      {
        caller: tendyCaller(one(tendy, "all")),
        within: within === null ? null : ToolkitId.spelled(within),
        call: CallName.spelled(call),
        input: {},
      },
      roster,
      held,
    );
    return answer.kind === "admitted" ? "admitted" : answer.refusal.why;
  };

  test("is not listed a tool that reaches other Tendies, and a call to one is refused, directly or from a toolkit's code", () => {
    const listed = (tendy: string): readonly string[] =>
      listing(TendyId.spelled(tendy), roster, held).tools.map(
        (tool) => tool.call,
      );
    expect([
      listed("t-port"),
      listed("t-moss"),
      asked("t-port", null, "bell.ring"),
      asked("t-port", "shelf", "bell.ring"),
      asked("t-port", "shelf", "bell.hush"),
      asked("t-moss", "shelf", "bell.ring"),
    ]).toEqual([
      ["bell.hush"],
      ["bell.ring", "bell.hush"],
      "ringer does not pick bell.ring",
      "t-port was started with limited reach, so it holds only tools that read or that say they reach no other Tendy, and bell.ring is not one",
      "admitted",
      "admitted",
    ]);
  });
});

describe("reachTendy", () => {
  const at = (
    id: string,
    name: string,
    wears: string,
    parent: string | null,
    helping: string | null,
  ): RosterEntry => ({
    id: TendyId.spelled(id),
    name,
    role: RoleId.spelled(wears),
    parent: parent === null ? null : TendyId.spelled(parent),
    machine: localMachine(),
    worktree: null,
    state: { kind: "idle" },
    helping: helping === null ? null : ToolkitId.spelled(helping),
    reach: "all",
    kept: { kind: "none" },
    turns: 0,
    result: null,
    runsOn: null,
    snooze: { kind: "awake" },
    owing: "nothing",
    generation: 0,
    stall: null,
    restsOn: "nothing",
  });
  const roster = fakeRoster([
    at("t-home", "home", GARDENER, null, null),
    at("t-ada", "ada", "builder", "t-home", null),
    at("t-fern1", "quiet fern", "fixer", "t-ada", null),
    at("t-fern2", "quiet fern", "reviewer", "t-fern1", null),
    at("t-moss1", "moss", "builder", "t-ada", null),
    at("t-help", "helper", "reviewer", "t-ada", "watch"),
    at("t-bea", "bea", "builder", "t-home", null),
    at("t-moss2", "moss", "builder", "t-bea", null),
  ]).roster();
  const ADA = TendyId.spelled("t-ada");
  const reached = (caller: TendyId, ref: string): string => {
    const reach = reachTendy(caller, ref, roster);
    return reach.kind === "reached" ? reach.entry.id : reach.refusal.kind.kind;
  };

  test("a Tendy reaches itself and every Tendy below it in its tree, whatever each wears", () => {
    expect(
      ["t-ada", "ada", "t-fern1", "t-fern2", "t-moss1"].map((ref) =>
        reached(ADA, ref),
      ),
    ).toEqual(["t-ada", "t-ada", "t-fern1", "t-fern2", "t-moss1"]);
  });

  test("it does not reach its parent, a sibling or a Tendy in another garden", () => {
    expect(
      ["t-home", "home", "t-bea", "t-moss2"].map((ref) => reached(ADA, ref)),
    ).toEqual(["denied", "denied", "denied", "denied"]);
    expect(reached(TendyId.spelled("t-fern1"), "t-moss1")).toBe("denied");
  });

  test("a name that matches two Tendies it could reach is refused, naming both", () => {
    const reach = reachTendy(ADA, "quiet fern", roster);
    expect(reach).toEqual({
      kind: "refused",
      refusal: {
        kind: { kind: "invalid" },
        why: "quiet fern names 2 Tendies: quiet fern (t-fern1), quiet fern (t-fern2). Name one by its full id.",
      },
    });
  });

  test("a name that matches one it may reach and one it may not answers the one it may reach", () => {
    expect([
      reached(ADA, "moss"),
      reached(TendyId.spelled("t-bea"), "moss"),
    ]).toEqual(["t-moss1", "t-moss2"]);
  });

  test("a supervisor's helper below it is not reached and reads as no Tendy at all", () => {
    expect([reached(ADA, "t-help"), reached(ADA, "helper")]).toEqual([
      "unknown",
      "unknown",
    ]);
  });

  test("a garden Tend keeps below it is not reached, so a garden of the person's under the same name is the one a name reaches", () => {
    const home = TendyId.spelled("t-home");
    const kept = fakeRoster([
      at("t-home", "home", GARDENER, null, null),
      at("t-mine", "Settings", "builder", "t-home", null),
      {
        ...at("t-kept", "Settings", "settings-keeper", "t-home", null),
        kept: { kind: "settings" },
      },
    ]).roster();
    const reach = (ref: string): string => {
      const one = reachTendy(home, ref, kept);
      return one.kind === "reached" ? one.entry.id : one.refusal.kind.kind;
    };
    expect([reach("Settings"), reach("t-kept")]).toEqual(["t-mine", "unknown"]);
  });

  test("a name no Tendy has, and a caller not on the roster, are refused unknown", () => {
    expect([
      reached(ADA, "nobody"),
      reached(TendyId.spelled("t-never"), "ada"),
    ]).toEqual(["unknown", "unknown"]);
  });
});

describe("the one rule, on the fake garden", () => {
  test("a Tend opened while its Tendy wore builder is admitted as the role the roster names now, not the role it was opened with", async () => {
    const { g } = planted();
    const builder = g.wear("builder");
    g.roster.put({
      ...entryIn(g, tendyOf(builder)),
      role: RoleId.spelled("fixer"),
    });
    const made = await callAll(builder, ["shelf.put", "shelf.count"]);
    expect(
      ["shelf.put", "shelf.count"].map((call) =>
        fromGarden(made.answers[call]!),
      ),
    ).toEqual([
      { kind: { kind: "denied" }, why: "fixer does not pick shelf.put" },
      "admitted",
    ]);
  });

  test("a Tend whose Tendy left the roster is refused unknown, as admission refuses it", async () => {
    const { g } = planted();
    const builder = g.wear("builder");
    const id = tendyOf(builder);
    await g.leave(id, { kind: "person" });
    const answer = await builder.call("shelf.put", { item: "jam" });
    expect(fromGarden(answer)).toEqual({
      kind: { kind: "unknown", closest: [g.home] },
      why: `no Tendy ${id} is on the roster`,
    });
  });
});
