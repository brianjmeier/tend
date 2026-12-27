import { afterEach, describe, expect, test } from "bun:test";

import {
  ProgramName,
  type Answer,
  type TendyId,
} from "../../../packages/protocol/src/index";
import {
  fakeAdapters,
  fakeProgram,
  type FakeProgram,
} from "../../../packages/programs/src/fake";
import { NONE } from "../../../packages/programs/src/index";
import { done } from "../../../packages/tend/src/answers";
import { fakeRepo } from "../../../packages/repo/src/fake";
import { realWorld } from "../../../packages/world/src/real";
import { compose, NO_MODEL_SETTINGS } from "./compose";
import { fetchOver } from "./mcp-proxy/index";
import { createDaemonRuntime } from "./scope/daemon-runtime";
import { fakeSecretStore } from "./settings/fake";
import { CONTINUE_WORDS, GIVEN_AGAIN } from "./turns/index";
import {
  ACCEPTANCE,
  automationsOn,
  BUILD,
  BUILT_FROM,
  cleanupScratch,
  diagnosed,
  HELPER,
  helperStandIn,
  HOLDER,
  homeOf,
  imported,
  ISOLATE,
  ROOT,
  rowsOf,
  rpc,
  rpcAnswer,
  running,
  sayOf,
  scratch,
  startBuilder,
  stateValuesOf,
  tendyToken,
  UNTOLD,
  until,
  yolo,
  type Daemon,
} from "./test-support/compose-harness";

afterEach(cleanupScratch);

// Takes the words and says nothing of them, as a program killed before it read its input.
const silent = (played: FakeProgram): FakeProgram => ({
  ...played,
  launch: async (plan, signal) => {
    const launched = await played.launch(plan, signal);
    if (launched.kind !== "running") return launched;
    const { running: run } = launched;
    return {
      ...launched,
      running: {
        ...run,
        events: async function* () {
          for await (const event of run.events()) {
            if (event.kind === "turn-started") {
              await new Promise<void>((resolve) =>
                signal.addEventListener("abort", () => resolve(), {
                  once: true,
                }),
              );
              return;
            }
            yield event;
          }
        },
      },
    };
  },
});

const daemonAt = async (
  under: string,
  home: string,
  shaped: (program: FakeProgram) => FakeProgram,
  beforeHeldSave?: () => Promise<void>,
): Promise<Daemon> => {
  const base = helperStandIn(realWorld());
  const world = beforeHeldSave
    ? {
        ...base,
        files: {
          ...base.files,
          async writePrivate(path: string, bytes: Uint8Array) {
            if (path.endsWith("/held.json")) await beforeHeldSave();
            return base.files.writePrivate(path, bytes);
          },
        },
      }
    : base;
  const runtime = createDaemonRuntime();
  const program = shaped(
    fakeProgram("claude-code", ProgramName.spelled("stand-in"), NONE, world),
  );
  const composed = running(
    await compose({
      world,
      mcpSecretCarrier: fetchOver(world.http),
      runtime,
      adapters: fakeAdapters(() => program),
      helper: HELPER,
      isolate: ISOLATE,
      build: imported,
      report: () => {},
      repo: fakeRepo(),
      worktrees: `${under}/worktrees`,
      holder: HOLDER,
      machine: UNTOLD,
      under,
      code: ACCEPTANCE,
      home,
      models: NO_MODEL_SETTINGS,
      secrets: fakeSecretStore(),
      sdk: ROOT,
      buildId: BUILD,
      builtFrom: BUILT_FROM,
      diagnostics: diagnosed(world).diagnostics,
    }),
  );
  const app = new TextDecoder().decode(
    await world.files.read(composed.credential),
  );
  return automationsOn(
    await yolo({
      under,
      socket: composed.socket,
      app,
      program,
      stop: () => runtime.dispose(),
    }),
  );
};

for (const call of ["tendies.say", "overlay.say"] as const) {
  test(`${call} retry after a lost reply preserves the time the person last wrote here`, async () => {
    const under = await scratch();
    const home = await scratch();
    const start = () => daemonAt(under, home, (p) => p);
    let daemon = await start();
    try {
      const tendy = await homeOf(daemon);
      const send = (id: string) => {
        const say = { id, words: "read the shelf", pointed: [] };
        return call === "tendies.say"
          ? rpcAnswer(daemon, call, daemon.app, {
              ...say,
              tendy,
              goes: "now",
              files: [],
            })
          : rpcAnswer(daemon, call, daemon.app, {
              ...say,
              seen: { app: "Notes", title: "Shelf", text: "Fern" },
            });
      };
      const wrote = async () => {
        const kept = (await stateValuesOf(daemon)).get(
          "wrote-from-here",
        ) as Record<string, string>;
        return kept[tendy]!;
      };
      // The app loses its first reply and repeats exactly the same request.
      const id = sayOf("first");
      daemon.program.play([{ kind: "say", text: "Shelved." }]);
      await send(id);
      await until(
        () => rowsOf(daemon, tendy),
        (rows) => rows.some((row) => row.kind === "agent"),
      );
      const first = await wrote();
      expect(first).toBeString();
      expect((await send(id)).kind).toBe("done");
      expect(await wrote()).toBe(first);
      await daemon.stop();
      daemon = await start();
      expect((await send(id)).kind).toBe("done");
      expect(await wrote()).toBe(first);
      expect((await send(sayOf("second"))).kind).not.toBe("refused");
      const latest = await wrote();
      expect(latest > first).toBe(true);
      expect((await send(id)).kind).toBe("done");
      expect(await wrote()).toBe(latest);
    } finally {
      await daemon.stop();
    }
  });
}

test("writing elsewhere while a Tendy is archived does not make a retry fresh writing after restore", async () => {
  const daemon = await daemonAt(await scratch(), await scratch(), (p) => p);
  try {
    const tendy = await startBuilder(daemon);
    const send = (to: TendyId, words: string) =>
      rpcAnswer(daemon, "tendies.say", daemon.app, {
        tendy: to,
        words,
        id: sayOf(words),
        goes: "now",
        files: [],
        pointed: [],
      });
    const wrote = async () => {
      const kept = (await stateValuesOf(daemon)).get(
        "wrote-from-here",
      ) as Record<string, string>;
      return kept[tendy] ?? "";
    };
    const toBuilder = () => send(tendy, "read the shelf");
    daemon.program.play([{ kind: "say", text: "Shelved." }]);
    expect((await toBuilder()).kind).toBe("done");
    await until(
      () => rowsOf(daemon, tendy),
      (rows) => rows.some((row) => row.kind === "agent"),
    );
    const first = await wrote();
    expect(first).not.toBe("");
    const ended = await rpcAnswer(daemon, "tendies.end", daemon.app, {
      tendy,
      why: "done",
    });
    expect(ended.kind).toBe("done");
    const home = await homeOf(daemon);
    expect((await send(home, "read the list")).kind).toBe("done");
    expect(
      (await rpcAnswer(daemon, "tendies.restore", daemon.app, { tendy })).kind,
    ).toBe("done");
    expect(await wrote()).toBe(first);
    expect((await toBuilder()).kind).toBe("done");
    const rows = await rowsOf(daemon, tendy);
    expect(rows.filter((row) => row.kind === "person")).toHaveLength(1);
    expect(await wrote()).toBe(first);
  } finally {
    await daemon.stop();
  }
});

describe("a turn cut by a restart before its program showed any sign of it", () => {
  const cutTwice = async (
    begins: (daemon: Daemon, tendy: TendyId) => Promise<Answer>,
  ) => {
    const under = await scratch();
    const home = await scratch();
    const first = await daemonAt(under, home, silent);
    const tendy = await startBuilder(first);
    const answer = await begins(first, tendy);
    await until(
      () => rowsOf(first, tendy),
      (rows) => rows.length > 0,
    );
    const given = first.program.deliveries()[0]!.text;
    await first.stop();
    const heard: (readonly string[])[] = [];
    for (const shaped of [silent, (program: FakeProgram) => program]) {
      const next = await daemonAt(under, home, shaped);
      heard.push(
        await until(
          async () => next.program.deliveries().map((one) => one.text),
          (texts) => texts.length > 0,
        ),
      );
      if (shaped !== silent) {
        const rows = await until(
          () => rowsOf(next, tendy),
          (seen) =>
            seen.filter(
              (row) => row.kind === "mail" && row.words === CONTINUE_WORDS,
            ).length === 2,
        );
        await next.stop();
        return { answer, given, heard, rows };
      }
      await next.stop();
    }
    throw new Error("no daemon was started after the cuts");
  };

  const repeated = (given: string): string =>
    [GIVEN_AGAIN, given, CONTINUE_WORDS].join("\n\n");

  test("two restarts preserve uncertain personal input once without asking the program to run it again", async () => {
    const under = await scratch();
    const home = await scratch();
    const first = await daemonAt(under, home, silent);
    const tendy = await startBuilder(first);
    const words = "build the shelf";
    const input = {
      tendy,
      words,
      id: sayOf(words),
      goes: "now" as const,
      files: [],
      pointed: [],
    };
    try {
      expect(
        (await rpcAnswer(first, "tendies.say", first.app, input)).kind,
      ).toBe("done");
      expect(first.program.deliveries().map((one) => one.text)).toEqual([
        words,
      ]);
    } finally {
      await first.stop();
    }
    for (let boot = 0; boot < 2; boot++) {
      const next = await daemonAt(under, home, (p) => p);
      try {
        const rows = await rowsOf(next, tendy);
        expect(
          rows.filter((r) => r.kind === "person" && r.id === input.id),
        ).toHaveLength(1);
        expect(
          rows.filter(
            (r) =>
              r.kind === "note" && r.words.startsWith("Delivery unconfirmed."),
          ),
        ).toHaveLength(1);
        const page = await rpcAnswer(next, "tendies.transcript", next.app, {
          tendy,
          at: null,
        });
        expect(page.rows.at(-1)?.row).toEqual({
          kind: "turn",
          edge: "stopped",
        });
        expect(
          await rpcAnswer(next, "tendies.say", next.app, input),
        ).toMatchObject({
          kind: "refused",
          refusal: { kind: { kind: "unreachable" } },
        });
        expect(next.program.deliveries()).toHaveLength(0);
        expect(await rowsOf(next, tendy)).toEqual(rows);
        if (boot === 1) {
          const fresh = "check the shelf first";
          expect(
            (
              await rpcAnswer(next, "tendies.say", next.app, {
                ...input,
                words: fresh,
                id: sayOf(fresh),
              })
            ).kind,
          ).toBe("done");
          expect(next.program.deliveries().map((one) => one.text)).toEqual([
            fresh,
          ]);
        }
      } finally {
        await next.stop();
      }
    }
  });

  test("mail answered as mailed is in the prompt once after each of two restarts, and once in the chat", async () => {
    const cut = await cutTwice((daemon, tendy) =>
      rpcAnswer(daemon, "tools.call", tendyToken(daemon, 0), {
        call: "crew.mail",
        input: { to: tendy, body: "the jars are in" },
      }),
    );
    expect([
      cut.answer.kind,
      cut.given.includes("the jars are in"),
      cut.heard,
      cut.rows.filter(
        (row) => row.kind === "mail" && row.words === "the jars are in",
      ).length,
    ]).toEqual([
      "done",
      true,
      [[repeated(cut.given)], [repeated(cut.given)]],
      1,
    ]);
  });
});

test("a retiring local program cannot start work while Start Over saves its last held file", async () => {
  const under = await scratch();
  const reached = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  let armed = false;
  const daemon = await daemonAt(under, await scratch(), silent, async () => {
    if (!armed) return;
    armed = false;
    reached.resolve();
    await resume.promise;
  });
  try {
    const tendy = await startBuilder(daemon);
    const old = tendyToken(daemon, 0);
    const say = (words: string) =>
      rpcAnswer(daemon, "tendies.say", daemon.app, {
        tendy,
        words,
        id: sayOf(words),
        goes: "now",
        files: [],
        pointed: [],
      });
    const input = (item: string) => ({ call: "shelf.put", input: { item } });
    const put = (token: string, item: string) =>
      rpcAnswer(daemon, "tools.call", token, input(item));
    const command = (token: string) =>
      rpcAnswer(daemon, "gate.judge", token, {
        tool: "Bash",
        input: { command: "ls" },
        call: "command",
        subject: "ls",
        cwd: under,
      });
    expect(await put(old, "before")).toEqual(done("items", ["before"]));
    expect((await say("first")).kind).toBe("done");
    // The owner detaches before the durable write. The run's credential
    // remains valid until that write completes and runs.end returns.
    armed = true;
    const retiring = rpcAnswer(daemon, "tendies.startOver", daemon.app, {
      tendy,
    });
    try {
      expect(
        await Promise.race([
          reached.promise.then(() => true),
          retiring.then(() => false),
        ]),
      ).toBe(true);
      expect((await put(old, "during")).kind).toBe("refused");
      expect((await command(old)).kind).toBe("refuse");
    } finally {
      resume.resolve();
      expect((await retiring).kind).toBe("done");
    }
    expect(
      (await rpc(daemon, "tools.call", old, input("retired"))).status,
    ).toBe(401);
    expect((await say("new turn")).kind).toBe("done");
    const fresh = tendyToken(daemon, 1);
    expect((await command(fresh)).kind).toBe("allow");
    expect(await put(fresh, "after")).toEqual(
      done("items", ["before", "after"]),
    );
  } finally {
    resume.resolve();
    await daemon.stop();
  }
});
