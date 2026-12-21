import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

import type { Json } from "../../../../packages/protocol/src/index";
import { done, doneAll } from "../../../../packages/tend/src/answers";
import { defineRole } from "../../../../packages/tend/src/role";
import { defineToolkit } from "../../../../packages/tend/src/toolkit";
import type { Isolated } from "../../../../packages/tend/src/ports";
import type { Tend } from "../../../../packages/tend/src/tend";
import {
  garden,
  type Garden,
} from "../../../../packages/tend/src/testing/index";
import type {
  Command,
  GroupId,
  Processes,
} from "../../../../packages/world/src/index";
import { realWorld } from "../../../../packages/world/src/real";
import {
  CALLS_PER_RUN,
  ISOLATE_FLAG,
  isolate,
  limitedCommand,
  MESSAGE_CHARACTERS,
  type IsolateCommand,
} from "./index";

const CHILD: IsolateCommand = {
  program: process.execPath,
  args: [resolve(import.meta.dir, "../tend-daemon.ts"), ISOLATE_FLAG],
};

const LIMIT_MS = 60_000;

const processes = realWorld().processes;

const echo = defineToolkit({
  id: "echo",
  name: "Echo",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {
    say: {
      says: "Says its words back.",
      input: { words: "string" },
      onlyReads: true,
      calledBy: "anyone",
      call: async (_tend, input) => done("echoed", input.words),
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

type Bench = { readonly g: Garden; readonly tend: Tend };

const bench = (): Bench => {
  const g = garden({
    toolkits: [echo],
    roles: [role("speaker", ["echo.say"])],
  });
  return { g, tend: g.wear("speaker") };
};

type Watched = {
  readonly processes: Processes;
  readonly started: Command[];
  readonly groups: GroupId[];
  readonly exits: Promise<unknown>[];
};

const watched = (): Watched => {
  const started: Command[] = [];
  const groups: GroupId[] = [];
  const exits: Promise<unknown>[] = [];
  return {
    started,
    groups,
    exits,
    processes: {
      ...processes,
      pipe: async (cmd) => {
        started.push(cmd);
        const piped = await processes.pipe(cmd);
        if (piped.kind === "started") {
          groups.push(piped.piped.group.id);
          exits.push(piped.piped.group.wait());
        }
        return piped;
      },
    },
  };
};

const run = (
  source: string,
  args: readonly Json[] = [],
  on: Bench = bench(),
): Promise<Isolated> =>
  isolate(processes, CHILD).run(source, on.tend, args, LIMIT_MS);

const why = (isolated: Isolated): string =>
  isolated.kind === "refused" ? isolated.refusal.why : "";

const kindOf = (isolated: Isolated): string =>
  isolated.kind === "refused" ? isolated.refusal.kind.kind : isolated.kind;

describe("the isolate runs a listener's source apart from the daemon", () => {
  test("a source answers a value from what it was handed, and its caller is a plain copy of the Tendy's", async () => {
    const on = bench();
    const answered = await run(
      "async (tend, a, b) => ({ sum: a + b, who: tend.caller.who, frozen: Object.isFrozen(tend.caller) })",
      [2, 3],
      on,
    );
    expect(answered).toEqual({
      kind: "answered",
      value: { sum: 5, who: on.tend.caller.who, frozen: true },
    });
  });

  test("it calls across the bridge as its Tendy and reads each answer: the store, a call its role picks, one it does not, and mail", async () => {
    const on = bench();
    const me =
      on.tend.caller.who.kind === "tendy" ? on.tend.caller.who.tendy : "";
    const source = `async (tend) => {
      await tend.store.put("ci", { green: true })
      const read = await tend.store.get("ci")
      const keys = await tend.store.keys()
      const said = await tend.call("echo.say", { words: "hello" })
      const shouted = await tend.call("echo.shout", {})
      const mailed = await tend.mail(tend.caller.who.tendy, "CI is green")
      await tend.store.remove("ci")
      return { read, keys, said, shouted: shouted.refusal.kind.kind, mailed: mailed.kind, left: await tend.store.keys() }
    }`;
    expect(await run(source, [], on)).toEqual({
      kind: "answered",
      value: {
        read: { green: true },
        keys: ["ci"],
        said: done("echoed", "hello"),
        shouted: "denied",
        mailed: "done",
        left: [],
      },
    });
    expect(on.g.record().mails.map((one) => [one.to, one.body])).toEqual([
      [me, "CI is green"],
    ]);
  });

  test("a source runs its Tendy's command and fetches a web address across the bridge, and a non-text line rejects inside the source", async () => {
    const allowing = defineToolkit({
      id: "notes",
      name: "Notes",
      needs: "Needs nothing beside it.",
      jobs: [],
      settings: [],
      secrets: [],
      tools: {},
      listens: [],
      words: {},
      publishes: {},
      base: false,
      supervises: {
        covers: "owner",
        supervisors: [
          {
            id: "all",
            when: async () => true,
            then: async () => ({ kind: "allow", reason: "fine", words: null }),
          },
        ],
        helpers: [],
      },
      skills: [],
      components: {},
      results: [],
      ended: async () => {},
    });
    const g = garden({
      toolkits: [echo, allowing],
      roles: [role("speaker", ["echo.say"])],
    });
    const on = { g, tend: g.wear("speaker") };
    g.world.processes.scriptArgs("/bin/sh", ["-c", "git log"], {
      kind: "ends",
      output: {
        exit: { kind: "code", code: 0 },
        stdout: new TextEncoder().encode("abc\n"),
        stderr: new Uint8Array(),
      },
    });
    g.world.http.respond("GET", "https://example.com/notes", {
      kind: "response",
      status: 200,
      headers: [],
      body: new TextEncoder().encode("notes"),
    });
    const source = `async (tend) => [await tend.run("git log"), await tend.fetch("https://example.com/notes"), await tend.run(42).then(() => "ran", (error) => error.message)]`;
    expect(await run(source, [], on)).toEqual({
      kind: "answered",
      value: [
        doneAll({
          exit: { kind: "code", code: 0 },
          stdout: "abc\n",
          stderr: "",
          cut: null,
        }),
        doneAll({
          status: 200,
          type: null,
          body: "notes",
          cut: null,
          movesTo: null,
        }),
        "a command is text, not 42",
      ],
    });
  });

  test("a source mails only its own Tendy: mail to another rejects inside the source, naming the call that is judged, and nothing is sent", async () => {
    const g = garden({
      toolkits: [echo],
      roles: [role("speaker", ["echo.say"])],
    });
    const on = { g, tend: g.wear("speaker") };
    const other = g.wear("speaker").caller.who;
    const to = other.kind === "tendy" ? other.tendy : "";
    const answered = await run(
      `async (tend, to) => tend.mail(to, "do my work").then(() => "sent", (error) => error.message)`,
      [to],
      on,
    );
    expect(answered).toEqual({
      kind: "answered",
      value:
        'a listener mails only its own Tendy, to wake it: reach another with call("messages.mail", { to, body }), which is judged as your own call',
    });
    expect(g.record().mails).toEqual([]);
  });

  test("a name outside the bridge is not there, and a bridge call given what it does not take rejects inside the source", async () => {
    const source = `async (tend) => {
      const refused = await tend.mail(42, "x").then(() => "sent", (error) => error.message)
      return [typeof tend.listen, typeof tend.world, typeof tend.signal, Object.keys(tend).sort(), Object.keys(tend.store).sort(), refused]
    }`;
    expect(await run(source)).toEqual({
      kind: "answered",
      value: [
        "undefined",
        "undefined",
        "undefined",
        ["call", "caller", "fetch", "mail", "run", "store"],
        ["get", "keys", "put", "remove"],
        "whom mail goes to is text, not 42",
      ],
    });
  });

  test("a source that does not parse, or is not a function, is refused in words, and a throw is its answer", async () => {
    const unparsed = await run("async (tend) => {");
    const notAFunction = await run("42");
    const threw = await run(
      "async () => { throw new Error('the shelf is gone') }",
    );
    expect(kindOf(unparsed)).toBe("invalid");
    expect(why(unparsed)).toStartWith(
      "the source does not read as a function: ",
    );
    expect(why(notAFunction)).toBe(
      "the source does not read as a function: it is not a function: write it as async (tend, ...args) => ...",
    );
    expect([kindOf(threw), why(threw)]).toEqual([
      "unreachable",
      "the source threw: the shelf is gone",
    ]);
  });

  test("an answer that is not JSON is refused in words, and nothing returned answers null", async () => {
    expect(why(await run("async () => 10n"))).toStartWith(
      "the source threw: its answer is not JSON",
    );
    expect(await run("async () => {}")).toEqual({
      kind: "answered",
      value: null,
    });
  });
});

describe("the isolate reaches nothing but its bridge", () => {
  const PROBES: Readonly<Record<string, string>> = {
    "computed constructor key": `tend.call["con" + "structor"]("return typeof process + typeof Bun + typeof fetch")()`,
    "constructor of a thrown error": `(() => { try { null.x } catch (error) { return error["constr" + "uctor"]["constr" + "uctor"]("return typeof process")() } })()`,
    "async constructor": `await (async () => {})["constr" + "uctor"]("return typeof process + typeof Bun")()`,
    Function: `Function("return typeof process + typeof Bun + typeof require")()`,
    "globalThis.constructor": `globalThis.constructor.constructor("return typeof process + typeof Bun")()`,
    "this and globalThis": `[typeof this, typeof globalThis.process, typeof globalThis.Bun, typeof globalThis.require].join(",")`,
    process: `typeof process`,
    Bun: `typeof Bun`,
    "fetch and sockets": `[typeof fetch, typeof WebSocket, typeof XMLHttpRequest, typeof Worker].join(",")`,
    require: `typeof require`,
    "a shadow realm": `typeof ShadowRealm`,
    console: `typeof console`,
  };

  for (const [name, probe] of Object.entries(PROBES)) {
    test(`${name} finds no host`, async () => {
      const answered = await run(`async (tend) => ${probe}`);
      expect(answered.kind).toBe("answered");
      expect(
        answered.kind === "answered" && String(answered.value),
      ).not.toMatch(/object|function/);
    });
  }

  test("a dynamic import is refused, by name or through Function", async () => {
    expect(
      why(
        await run(`async () => { await import("node:fs"); return "reached" }`),
      ),
    ).toStartWith("the source threw: ");
    expect(
      why(
        await run(
          `async () => { await Function("return import('node:child_process')")(); return "reached" }`,
        ),
      ),
    ).toStartWith("the source threw: ");
  });

  test("no escape writes a file on the host", async () => {
    const canary = `${await mkdtemp(resolve(tmpdir(), "tend-isolate-"))}/canary`;
    const tries = [
      `Function("return process")().mainModule`,
      `tend.call["con" + "structor"]("return Bun")().write(${JSON.stringify(canary)}, "x")`,
      `tend.call["con" + "structor"]("return require")()("node:fs").writeFileSync(${JSON.stringify(canary)}, "x")`,
      `new (Function("return ShadowRealm")())().evaluate("Bun.write(" + ${JSON.stringify(JSON.stringify(canary))} + ", 'x')")`,
    ];
    for (const attempt of tries)
      await run(
        `async (tend) => { try { await ${attempt} } catch {} return null }`,
      );
    expect(existsSync(canary)).toBe(false);
  });
});

describe("the isolate is bounded", () => {
  test("its child is the daemon's own executable under a CPU and data limit, with an empty environment at the root", async () => {
    const watching = watched();
    await isolate(watching.processes, CHILD).run(
      "async () => 1",
      bench().tend,
      [],
      2_500,
    );
    expect(watching.started).toEqual([
      {
        program: "/bin/sh",
        args: limitedCommand(CHILD, 2_500),
        cwd: "/",
        env: [],
        stdin: new Uint8Array(),
      },
    ]);
    expect(limitedCommand(CHILD, 2_500).slice(3, 5)).toEqual([
      "4",
      String(1024 * 1024),
    ]);
  });

  test("a source that never ends is killed at its limit, and no process of it is left", async () => {
    const on = bench();
    const watching = watched();
    const started = Promise.withResolvers<void>();
    const tend: Tend = {
      ...on.tend,
      store: {
        ...on.tend.store,
        put: (key, value) => {
          started.resolve();
          return on.tend.store.put(key, value);
        },
      },
    };
    const running = isolate(watching.processes, CHILD).run(
      `async (tend) => { await tend.store.put("started", true); while (true) {} }`,
      tend,
      [],
      LIMIT_MS,
    );
    await started.promise;
    on.g.clock.advance(LIMIT_MS);
    const answered = await running;
    await Promise.all(watching.exits);
    expect([kindOf(answered), why(answered)]).toEqual([
      "unreachable",
      "the source ran past its 60 s, so it was stopped",
    ]);
    expect(watching.groups.map((group) => processes.kill(group))).toEqual([
      false,
    ]);
  });

  test("a source that calls the bridge past its budget is cut, awaited or not", async () => {
    const cut = `the source made more than ${CALLS_PER_RUN} calls in one run, so the run was cut`;
    expect(
      why(await run("async (tend) => { for (;;) await tend.store.keys() }")),
    ).toBe(cut);
    expect(
      why(await run("async (tend) => { for (;;) tend.store.keys() }")),
    ).toBe(cut);
  });

  test("a message larger than its limit is cut", async () => {
    expect(
      why(await run(`async () => "x".repeat(${MESSAGE_CHARACTERS})`)),
    ).toBe(
      `a message from the source passed ${MESSAGE_CHARACTERS} characters, so the run was cut`,
    );
  });

  test("a source larger than its limit is refused before anything starts", async () => {
    const watching = watched();
    const answered = await isolate(watching.processes, CHILD).run(
      `async () => "${"x".repeat(256 * 1024)}"`,
      bench().tend,
      [],
      LIMIT_MS,
    );
    expect([kindOf(answered), why(answered), watching.started]).toEqual([
      "invalid",
      "a source is at most 256 KiB, and this one is 257 KiB",
      [],
    ]);
  });

  test("a child that names a call outside the bridge is answered with a refusal that names what the bridge holds", async () => {
    const asking = `process.stdout.write(JSON.stringify({ t: "call", id: 1, name: "process.spawn", args: [] }) + "\\n")
for await (const chunk of process.stdin) {
  const reply = String(chunk).split("\\n").filter((line) => line !== "").map((line) => JSON.parse(line)).find((line) => line.id === 1)
  if (reply !== undefined) process.stdout.write(JSON.stringify({ t: "done", ok: true, value: reply }) + "\\n")
}`;
    const answered = await isolate(processes, {
      program: process.execPath,
      args: ["-e", asking],
    }).run("async () => 1", bench().tend, [], LIMIT_MS);
    expect(answered).toEqual({
      kind: "answered",
      value: {
        id: 1,
        ok: false,
        message:
          "process.spawn is not on the bridge: a source holds call, run, fetch, mail, store.get, store.put, store.remove, store.keys",
      },
    });
  });

  test("a child that dies before it answers is a crash that carries what it said", async () => {
    const dying: IsolateCommand = {
      program: process.execPath,
      args: ["-e", "console.error('the realm broke'); process.exit(3)"],
    };
    expect(
      why(
        await isolate(processes, dying).run(
          "async () => 1",
          bench().tend,
          [],
          LIMIT_MS,
        ),
      ),
    ).toBe(
      "the source's run crashed: it stopped (exit 3) before it answered: the realm broke",
    );
  });
});
