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
  imported,
  ISOLATE,
  ROOT,
  rowsOf,
  rpcAnswer,
  running,
  sayOf,
  scratch,
  startBuilder,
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
): Promise<Daemon> => {
  const world = helperStandIn(realWorld());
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

  test("the person's words are in the prompt once after each of two restarts, and once in the chat", async () => {
    const cut = await cutTwice((daemon, tendy) =>
      rpcAnswer(daemon, "tendies.say", daemon.app, {
        tendy,
        words: "build the shelf",
        id: sayOf("build the shelf"),
        goes: "now",
        files: [],
        pointed: [],
      }),
    );
    expect([
      cut.heard,
      cut.rows.filter((row) => row.kind === "person").length,
    ]).toEqual([[[repeated(cut.given)], [repeated(cut.given)]], 1]);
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
