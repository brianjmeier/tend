import { routePick } from "../../../packages/programs/src/index";
import { afterEach, describe, expect, test } from "bun:test";
import { UNPLANTED_WORDS } from "./tendies/kept";
import { SW_VERS } from "./overlay/captures";
import {
  chmod,
  cp,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { join, resolve } from "node:path";
import {
  GARDENER,
  questionsOf,
  PERSON_ZONE,
  ModelId,
  ProgramName,
  startedBy,
  TendyId,
  type Answer,
  type SourceRead,
  type Json,
  type ProcedureName,
  type TranscriptRow,
  type Pickable,
  GATE_SAFETY,
  list,
  text,
} from "../../../packages/protocol/src/index";
import { WIRE_MARK } from "../../../packages/protocol/src/wire";
import { decoded } from "../../../packages/protocol/test-support/decoded";
import {
  fakeAdapters,
  fakeProgram,
  type FakeProgram,
} from "../../../packages/programs/src/fake";
import { done, refused } from "../../../packages/tend/src/answers";
import { HOME_STANDS_IN_NO_GARDEN } from "../../../packages/tend/src/tend";
import { NAMED_BY_A_TENDY } from "../../../packages/tend/src/starting";
import {
  CredentialName,
  Effort,
  NONE,
  WindowName,
  type Capabilities,
  type Program,
  type ProgramEvent,
  type Route,
} from "../../../packages/programs/src/index";
import { TOKEN_VARIABLE } from "./runs/index";
import { UNSAID } from "../../../packages/programs/src/models";
import { fakePipe } from "../../../packages/pipe/src/fake";
import { fakeRepo } from "../../../packages/repo/src/fake";
import {
  FAKE_START,
  fakeLines,
  manualClock,
  type ManualClock,
} from "../../../packages/world/src/fake";
import { type World } from "../../../packages/world/src/index";
import {
  installedTendFolders,
  installForHome,
  installUnder,
  type Install,
  type System,
} from "../../../packages/world/src/install";
import { realWorld } from "../../../packages/world/src/real";
import {
  compose,
  refusedUnder,
  NO_MODEL_SETTINGS,
  safetyOf,
  START_PHASES,
  type Composed,
  type ModelSettings,
} from "./compose";
import type { Safety } from "./gate/index";
import { BEAT_MS, type Build } from "./loader/index";
import { link, mintLinkCredential } from "./link/index";
import type { ThisMachine } from "./machines/here";
import { FAR_BUILD } from "./machines/linking";
import { FAR_ZONE } from "./machines/zone";
import { ANYTHING, NO_PROGRAM_CHOSEN, stampOf } from "./models/index";
import { partKey } from "./runtime/stores";
import { openWriter } from "./state/index";
import { createDaemonRuntime } from "./scope/daemon-runtime";
import { fakeSecretStore } from "./settings/fake";
import { relayInProcess } from "../../relay/test-support/recording";
import { UNPAIRS_ITSELF } from "./phone/index";
import { fetchOver } from "./mcp-proxy/index";
import { NO_SECRET_CARRIED } from "./mcp-proxy/fake-server";
import {
  dataLines,
  ACCEPTANCE,
  ANSWERS,
  BUILD,
  BUILT_FROM,
  DEVBOX,
  FAKE_REPO,
  FAR_COMMAND,
  HELPER,
  HOLDER,
  ISOLATE,
  KEEP_TOOL,
  LEAP_BUDGET,
  LEAP_MS,
  LEDGER,
  POSTER,
  POST_TOOL,
  PRESSER,
  ROOT,
  SDK,
  STAND_IN_PROGRAMS,
  TAKES_GOOD_CODE,
  UNTOLD,
  WORDS,
  accountsOn,
  buildersAtHome,
  chosen,
  cleanupScratch,
  composedAs,
  composedOn,
  composedWith,
  daemonOf,
  diagnosed,
  doneWith,
  farStandIn,
  filesUnder,
  firstData,
  folders,
  helperStandIn,
  homeOf,
  homeStarted,
  imported,
  kindOfBody,
  launched,
  leapedUntil,
  leaping,
  leapingClock,
  linesOf,
  linkedAs,
  linkedPair,
  listedAsks,
  listedOf,
  listedOn,
  mcpTools,
  nameOn,
  partsOf,
  peersSeen,
  plainRole,
  postCode,
  posted,
  programmed,
  programmedAs,
  readWhy,
  readingTool,
  realBuild,
  restingLeaps,
  rostersInOnePulse,
  rowsOf,
  rpc,
  rpcAnswer,
  running,
  sayOf,
  scratch,
  send,
  settingsIn,
  startHeld,
  socketOf,
  socketPipe,
  standInSignIn,
  startAs,
  startBuilder,
  startOn,
  startUnder,
  started,
  startedOn,
  tendyToken,
  phoneLineOn,
  until,
  whyOfBody,
  writtenAtHome,
  yolo,
  type Daemon,
} from "./test-support/compose-harness";

afterEach(cleanupScratch);

describe("the roster in one pulse", () => {
  test("one pulse and the window's data push build the roster at most 11 times, and as often with six Tendies as with one", async () => {
    const one = await rostersInOnePulse(1);
    expect(one).toBeGreaterThan(0);
    expect(one).toBeLessThanOrEqual(11);
    expect(await rostersInOnePulse(6)).toBe(one);
  });
});

describe("the leaping clock the linked daemons share", () => {
  test("a due timer cleared by another due timer's callback in the same leap does not fire", () => {
    const clock = leapingClock();
    const fired: string[] = [];
    let later: unknown = null;
    clock.setTimeout(() => {
      fired.push("first");
      clock.clearTimeout(later);
    }, LEAP_MS / 4);
    later = clock.setTimeout(() => {
      fired.push("cleared");
    }, LEAP_MS / 2);
    clock.leap(LEAP_MS);
    expect(fired).toEqual(["first"]);
  });

  test("a wait that leaps through its whole budget fails, naming what it waited for and what it saw last", async () => {
    const clock = leapingClock();
    const waited = await leapedUntil(
      clock,
      async () => "not yet",
      (seen) => seen === "ready",
    ).then(
      () => "held",
      (error: Error) => error.message,
    );
    expect(waited).toBe(
      `${LEAP_BUDGET} leaps of ${LEAP_MS} ms went by waiting for (seen) => seen === "ready", and the last look saw "not yet"`,
    );
  });

  test("a held call that leaps through the whole budget fails, saying it never answered", async () => {
    const clock = leapingClock();
    const waited = await leaping(clock, new Promise<never>(() => {})).then(
      () => "answered",
      (error: Error) => error.message,
    );
    expect(waited).toBe(
      `${LEAP_BUDGET} leaps of ${LEAP_MS} ms went by waiting for a held call to answer, and it has not`,
    );
  });
});

describe("the composed daemon, over its socket", () => {
  test("answers health, and keeps its app credential where only the person reads it", async () => {
    const daemon = await started("yolo");
    const health = await send(daemon, "GET", "/v1/health", null, null);
    const mode =
      (await stat(join(daemon.under, "credentials/app"))).mode & 0o777;
    await daemon.stop();
    expect([
      health.status,
      (health.body as { status: string }).status,
      mode,
    ]).toEqual([200, "ready", 0o600]);
  });

  test("a Builder started under Home stands under it in the data stream, wearing builder", async () => {
    const daemon = await started("yolo");
    const tendy = await startBuilder(daemon);
    const { data } = await firstData(daemon);
    await daemon.stop();
    const home = data.tendies.find((one) => one.parent === null)!;
    const builder = data.tendies.find((one) => one.id === tendy)!;
    expect([
      home.role,
      builder.parent,
      builder.role,
      builder.board.template.id,
      data.roles.map((role): string => role.id),
    ] as readonly unknown[]).toEqual([
      GARDENER,
      home.id,
      "builder",
      "board.garden",
      ["builder", "fixer", "gardener", "reviewer", "safety-reviewer"],
    ]);
  });

  test("words said reach the program; the transcript holds them once, a shelf.put row done and the agent's words once, from exactly one run", async () => {
    const daemon = await started("yolo");
    const tendy = await startBuilder(daemon);
    daemon.program.play([
      { kind: "call", tool: "shelf_put" },
      { kind: "say", text: "jam is on the shelf" },
    ]);
    const said = await rpc(daemon, "tendies.say", daemon.app, {
      tendy,
      words: "put jam on the shelf",
      id: sayOf("put jam on the shelf"),
      goes: "now",
      files: [],
      pointed: [],
    });
    const transcript = await until(
      () => rowsOf(daemon, tendy),
      (rows) => rows.some((row) => row.kind === "agent"),
    );
    const launches = daemon.program.launches().length;
    await daemon.stop();
    expect([(said.body as { kind: string }).kind, launches]).toEqual([
      "done",
      1,
    ]);
    expect(transcript).toEqual([
      {
        kind: "person",
        words: "put jam on the shelf",
        id: sayOf("put jam on the shelf"),
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      },
      {
        kind: "tool",
        tool: "shelf.put",
        called: { kind: "tend" },
        input: { kind: "unsaid" },
        output: "",
        outcome: { kind: "done" },
        cut: { kind: "whole" },
        edits: { files: [], cut: { kind: "whole" }, added: 0, removed: 0 },
      },
      { kind: "agent", words: "jam is on the shelf", ended: { kind: "whole" } },
    ]);
  });

  const during = async (can: Capabilities) => {
    const free = Promise.withResolvers<void>();
    const real = helperStandIn(realWorld());
    const held: World = {
      ...real,
      processes: {
        ...real.processes,
        run: async (cmd, signal) => {
          if (cmd.program !== SW_VERS) await free.promise;
          return real.processes.run(cmd, signal);
        },
      },
    };
    const daemon = await startedOn(
      held,
      ACCEPTANCE,
      () => imported,
      can,
      "yolo",
    );
    const tendy = await startBuilder(daemon);
    daemon.program.play([{ kind: "call", tool: "shelf_put" }]);
    await rpc(daemon, "tendies.say", daemon.app, {
      tendy,
      words: "put jam on the shelf",
      id: sayOf("put jam on the shelf"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await until(
      async () =>
        (await rpc(daemon, "tendies.state", daemon.app, { tendy })).body as {
          kind: string;
        },
      (state) => state.kind === "working",
    );
    const second = await rpcAnswer(daemon, "tendies.say", daemon.app, {
      tendy,
      words: "and the honey",
      id: sayOf("and the honey"),
      goes: "now",
      files: [],
      pointed: [],
    });
    free.resolve();
    const rows = await until(
      () => rowsOf(daemon, tendy),
      (seen) =>
        seen.filter((row) => row.kind === "person").length === 2 &&
        seen.some((row) => row.kind === "tool"),
    );
    const modes = daemon.program.deliveries().map((one) => one.mode);
    await daemon.stop();
    return {
      second,
      modes,
      persons: rows.filter((row) => row.kind === "person"),
    };
  };

  test("words said while a turn runs are steered in by a program that steers, and show once (R-664)", async () => {
    const { second, modes, persons } = await during({ ...NONE, steer: true });
    expect([second.kind, modes]).toEqual(["done", ["prompt", "steer"]]);
    expect(persons).toEqual([
      {
        kind: "person",
        words: "put jam on the shelf",
        id: sayOf("put jam on the shelf"),
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      },
      {
        kind: "person",
        words: "and the honey",
        id: sayOf("and the honey"),
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      },
    ]);
  });

  test("words said while a turn runs in a program that takes nothing more are answered queued, go in as its next turn, and show once (R-664)", async () => {
    const { second, modes, persons } = await during(NONE);
    expect([second.kind, modes]).toEqual(["queued", ["prompt", "prompt"]]);
    expect(persons).toEqual([
      {
        kind: "person",
        words: "put jam on the shelf",
        id: sayOf("put jam on the shelf"),
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      },
      {
        kind: "person",
        words: "and the honey",
        id: sayOf("and the honey"),
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      },
    ]);
  });

  test("the same id said twice is delivered once, and the second say answers as the first did", async () => {
    const daemon = await started("yolo");
    const tendy = await startBuilder(daemon);
    daemon.program.play([{ kind: "say", text: "jam is on the shelf" }]);
    const twice = await Promise.all(
      [1, 2].map(() =>
        rpc(daemon, "tendies.say", daemon.app, {
          tendy,
          words: "put jam on the shelf",
          id: sayOf("one send"),
          goes: "now",
          files: [],
          pointed: [],
        }),
      ),
    );
    const rows = await until(
      () => rowsOf(daemon, tendy),
      (seen) => seen.some((row) => row.kind === "agent"),
    );
    const deliveries = daemon.program.deliveries().map((one) => one.text);
    await daemon.stop();
    expect([twice.map((one) => one.body), deliveries]).toEqual([
      [
        { kind: "done", done: { said: tendy } },
        { kind: "done", done: { said: tendy } },
      ],
      ["put jam on the shelf"],
    ]);
    expect(rows.filter((row) => row.kind === "person")).toEqual([
      {
        kind: "person",
        words: "put jam on the shelf",
        id: sayOf("one send"),
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      },
    ]);
  });

  test("one queued message is taken back by its id through the app's call, and steering one into a program that cannot be steered is refused in words", async () => {
    const free = Promise.withResolvers<void>();
    const real = helperStandIn(realWorld());
    const held: World = {
      ...real,
      processes: {
        ...real.processes,
        run: async (cmd, signal) => {
          if (cmd.program !== SW_VERS) await free.promise;
          return real.processes.run(cmd, signal);
        },
      },
    };
    const daemon = await startedOn(
      held,
      ACCEPTANCE,
      () => imported,
      NONE,
      "yolo",
    );
    const tendy = await startBuilder(daemon);
    daemon.program.play([{ kind: "call", tool: "shelf_put" }]);
    await rpc(daemon, "tendies.say", daemon.app, {
      tendy,
      words: "put jam on the shelf",
      id: sayOf("put jam on the shelf"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await until(
      async () =>
        (await rpc(daemon, "tendies.state", daemon.app, { tendy })).body as {
          kind: string;
        },
      (state) => state.kind === "working",
    );
    await rpc(daemon, "tendies.say", daemon.app, {
      tendy,
      words: "and the honey",
      id: sayOf("and the honey"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await rpc(daemon, "tendies.say", daemon.app, {
      tendy,
      words: "and the bread",
      id: sayOf("and the bread"),
      goes: "now",
      files: [],
      pointed: [],
    });
    const steered = (
      await rpc(daemon, "tendies.steer", daemon.app, {
        tendy,
        id: sayOf("and the bread"),
      })
    ).body;
    const taken = (
      await rpc(daemon, "tendies.withdraw", daemon.app, {
        tendy,
        id: sayOf("and the honey"),
      })
    ).body;
    free.resolve();
    const rows = await until(
      () => rowsOf(daemon, tendy),
      (seen) =>
        seen.filter((row) => row.kind === "person").length === 2 &&
        seen.some((row) => row.kind === "tool"),
    );
    await daemon.stop();
    expect([taken, steered]).toEqual([
      { kind: "taken", words: "and the honey", files: [] },
      {
        kind: "refused",
        refusal: {
          kind: { kind: "invalid" },
          why: "This program cannot take a message mid-turn; it goes when the turn ends.",
        },
      },
    ]);
    expect(
      rows.filter((row) => row.kind === "person").map((row) => row.words),
    ).toEqual(["put jam on the shelf", "and the bread"]);
  });

  test("the call was the Tendy's: tools.call as it peeks the jam, and a call its role does not pick is denied", async () => {
    const daemon = await started("yolo");
    const tendy = await startBuilder(daemon);
    daemon.program.play([{ kind: "call", tool: "shelf_put" }]);
    await rpc(daemon, "tendies.say", daemon.app, {
      tendy,
      words: "put jam on the shelf",
      id: sayOf("put jam on the shelf"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await until(
      () => rowsOf(daemon, tendy),
      (rows) => rows.some((row) => row.kind === "tool"),
    );
    const token = tendyToken(daemon, 0);
    const peek = await rpc(daemon, "tools.call", token, {
      call: "shelf.peek",
      input: {},
    });
    const count = await rpc(daemon, "tools.call", token, {
      call: "shelf.count",
      input: {},
    });
    await daemon.stop();
    expect(peek.body).toEqual({ kind: "done", done: { items: ["jam"] } });
    expect(
      (count.body as { refusal: { kind: { kind: string } } }).refusal.kind.kind,
    ).toBe("denied");
  });

  test("refuses a request with no credential, a made-up one, and a Tendy's credential where only the app may go", async () => {
    const daemon = await started("yolo");
    const tendy = await startBuilder(daemon);
    const token = tendyToken(daemon, 0);
    const answers = await Promise.all([
      rpc(daemon, "tools.call", null, { call: "shelf.peek", input: {} }),
      rpc(daemon, "tools.call", "0".repeat(64), {
        call: "shelf.peek",
        input: {},
      }),
      rpc(daemon, "tendies.transcript", token, { tendy, at: null }),
      send(daemon, "POST", "/v1/mcp", null, {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/list",
      }),
    ]);
    await daemon.stop();
    expect(answers.map((answer) => answer.status)).toEqual([
      401, 401, 401, 401,
    ]);
  });

  test("the phone's procedures are the app's alone: a Tendy's own credential is refused each, the app reads the phone off, and a phone's own unpairing is refused off its sealed line", async () => {
    const daemon = await started("yolo");
    await startBuilder(daemon);
    const token = tendyToken(daemon, 0);
    const asked = await Promise.all([
      ...["phone.state", "phone.pair", "phone.devices", "phone.rekey"].map(
        (name) => rpc(daemon, name, token, { machine: "local" }),
      ),
      rpc(daemon, "phone.revoke", token, {
        machine: "local",
        device: "a-device",
      }),
      rpc(daemon, "phone.approve", token, { machine: "local", ask: "x" }),
      rpc(daemon, "phone.decline", token, { machine: "local", ask: "x" }),
      rpc(daemon, "phone.unpair", token, {}),
    ]);
    const shown = await rpc(daemon, "phone.state", daemon.app, {
      machine: "local",
    });
    const unpaired = await rpc(daemon, "phone.unpair", daemon.app, {});
    await daemon.stop();
    expect([
      asked.map((answer) => answer.status),
      shown.status,
      shown.body,
      unpaired.body,
    ]).toEqual([
      [401, 401, 401, 401, 401, 401, 401, 401],
      200,
      {
        on: false,
        relay: "",
        line: { kind: "off" },
        devices: [],
        pairing: null,
        ended: null,
        ask: null,
        relayHere: { kind: "off" },
      },
      {
        kind: "refused",
        refusal: { kind: { kind: "invalid" }, why: UNPAIRS_ITSELF },
      },
    ]);
  });

  test("off, a daemon dials no relay; turned on with a relay's address, it claims its route, and a phone paired from the app calls as the app on a sealed line", async () => {
    const lines = fakeLines();
    const real = realWorld();
    const relay = relayInProcess(lines, "https://relay.test", {
      clock: real.clock,
      random: real.random,
      crypto: real.crypto,
    });
    const daemon = await startedOn(
      { ...helperStandIn(real), lines },
      ACCEPTANCE,
      () => imported,
      NONE,
      "yolo",
    );
    const dialledOff = lines.dialed().length;
    const line = await phoneLineOn(daemon, lines, real.crypto);
    const client = await line.dial();
    const verdict = await line.pair(client);
    const listed = await client.request("POST", "/v1/rpc/tendies.list", {});
    const devices = (
      await rpc(daemon, "phone.devices", daemon.app, { machine: "local" })
    ).body as { name: string }[];
    await daemon.stop();
    relay.stop();
    expect([
      dialledOff,
      verdict.kind,
      listed.status,
      devices.map((one) => one.name),
    ]).toEqual([0, "admitted", 200, ["the test phone"]]);
  });

  test("a paired phone stops a Tendy's turn and attaches a file through its door to the daemon's own handlers, and a phone never paired, or revoked, reaches none of them", async () => {
    const lines = fakeLines();
    const real = realWorld();
    const relay = relayInProcess(lines, "https://relay.test", {
      clock: real.clock,
      random: real.random,
      crypto: real.crypto,
    });
    const free = Promise.withResolvers<void>();
    const daemon = await startedOn(
      {
        ...helperStandIn(real),
        lines,
        processes: {
          ...real.processes,
          run: async (cmd, signal) => {
            if (cmd.program !== SW_VERS) await free.promise;
            return real.processes.run(cmd, signal);
          },
        },
      },
      ACCEPTANCE,
      () => imported,
      NONE,
      "yolo",
    );
    const line = await phoneLineOn(daemon, lines, real.crypto);
    const phone = await line.dial();
    const stranger = await line.dial();
    await line.pair(phone);
    const tendy = await startBuilder(daemon);
    daemon.program.play([{ kind: "call", tool: "shelf_put" }]);
    await rpc(daemon, "tendies.say", daemon.app, {
      tendy,
      words: "put jam on the shelf",
      id: sayOf("put jam on the shelf"),
      goes: "now",
      files: [],
      pointed: [],
    });
    const stateOf = async () =>
      (
        (await rpc(daemon, "tendies.state", daemon.app, { tendy })).body as {
          kind: string;
        }
      ).kind;
    await until(stateOf, (kind) => kind === "working");
    const asks = (
      from: typeof phone,
      name: ProcedureName,
      input: Json,
    ): Promise<number | string> =>
      Promise.race([
        from
          .request("POST", `/v1/rpc/${name}`, input)
          .then(({ status, body }) =>
            status === 200
              ? (JSON.parse(new TextDecoder().decode(body)) as { kind: string })
                  .kind
              : status,
          ),
        from.closed.then(() => 401),
      ]);
    const upload = "notes-upload";
    const strangerAsked = await asks(stranger, "tendies.stop", { tendy });
    const stopped = await asks(phone, "tendies.stop", { tendy });
    const idle = await until(stateOf, (kind) => kind !== "working");
    const attached = [
      await asks(phone, "files.begin", {
        tendy,
        upload,
        name: "notes.txt",
        mimeType: "text/plain",
        sizeBytes: 3,
      }),
      await asks(phone, "files.append", {
        tendy,
        upload,
        offset: 0,
        data: Buffer.from("jam").toString("base64"),
      }),
      await asks(phone, "files.complete", { tendy, upload }),
    ];
    const [device] = (
      await rpc(daemon, "phone.devices", daemon.app, { machine: "local" })
    ).body as { id: string }[];
    await rpc(daemon, "phone.revoke", daemon.app, {
      machine: "local",
      device: device!.id,
    });
    const revoked = await asks(phone, "files.begin", {
      tendy,
      upload: "more-upload",
      name: "more.txt",
      mimeType: "text/plain",
      sizeBytes: 3,
    });
    free.resolve();
    await daemon.stop();
    relay.stop();
    expect([strangerAsked, stopped, idle, attached, revoked]).toEqual([
      401,
      "stopped",
      "idle",
      ["begun", "appended", "kept"],
      401,
    ]);
  });

  test("a paired phone starts a Tendy and looks at a folder through its door to the daemon's own handlers, and a phone never paired, or revoked, starts none", async () => {
    const lines = fakeLines();
    const real = realWorld();
    const relay = relayInProcess(lines, "https://relay.test", {
      clock: real.clock,
      random: real.random,
      crypto: real.crypto,
    });
    const daemon = await startedOn(
      { ...helperStandIn(real), lines },
      ACCEPTANCE,
      () => imported,
      NONE,
      "yolo",
    );
    const line = await phoneLineOn(daemon, lines, real.crypto);
    const phone = await line.dial();
    const stranger = await line.dial();
    await line.pair(phone);
    const listed = await rpcAnswer(daemon, "tendies.list", daemon.app, {});
    const home = listed.find((tendy) => tendy.parent === null)!;
    const start = (brief: string) => ({
      name: null,
      role: "builder",
      parent: home.id,
      brief,
      machine: "local",
      route: null,
      works: { kind: "garden" },
      once: null,
      reads: { kind: "tip" },
      tells: "nobody",
      reach: "all",
    });
    const asks = (
      from: typeof phone,
      name: ProcedureName,
      input: Json,
    ): Promise<number | string> =>
      Promise.race([
        from
          .request("POST", `/v1/rpc/${name}`, input)
          .then(({ status, body }) =>
            status === 200
              ? (JSON.parse(new TextDecoder().decode(body)) as { kind: string })
                  .kind
              : status,
          ),
        from.closed.then(() => 401),
      ]);
    const strangerAsked = await asks(
      stranger,
      "tendies.start",
      start("sort the jam jars"),
    );
    const startedFromPhone = await asks(
      phone,
      "tendies.start",
      start("sort the jam jars"),
    );
    const looked = await asks(phone, "folders.look", {
      on: { kind: "machine", machine: "local" },
      at: daemon.under,
    });
    const briefs = async () =>
      (await rpcAnswer(daemon, "tendies.list", daemon.app, {})).length;
    const grown = await until(briefs, (count) => count === listed.length + 1);
    const [device] = (
      await rpc(daemon, "phone.devices", daemon.app, { machine: "local" })
    ).body as { id: string }[];
    await rpc(daemon, "phone.revoke", daemon.app, {
      machine: "local",
      device: device!.id,
    });
    const revoked = await asks(phone, "tendies.start", start("and the honey"));
    const after = await briefs();
    await daemon.stop();
    relay.stop();
    expect([
      strangerAsked,
      startedFromPhone,
      looked,
      grown - listed.length,
      revoked,
      after - listed.length,
    ]).toEqual([401, "done", "plain", 1, 401, 1]);
  });

  test("judges a Tendy's own program call at gate.judge by the Tendy's credential alone, refusing what Safety rules on nothing of, with nothing picked", async () => {
    const daemon = await started("reviewing");
    const builder = await nameOn(daemon, await startBuilder(daemon));
    const token = tendyToken(daemon, 0);
    const call = {
      tool: "Bash",
      input: { command: "bun test" },
      call: "command",
      subject: "bun test",
      cwd: daemon.under,
    };
    const answers = await Promise.all([
      rpc(daemon, "gate.judge", token, call),
      rpc(daemon, "gate.judge", token, { ...call, subject: null }),
      rpc(daemon, "gate.judge", token, {
        tool: "Read",
        input: {},
        call: "read",
        subject: ".",
        cwd: daemon.under,
      }),
      rpc(daemon, "gate.judge", daemon.app, call),
      rpc(daemon, "gate.judge", null, call),
    ]);
    await daemon.stop();
    expect(answers.map((answer) => answer.status)).toEqual([
      200, 200, 200, 401, 401,
    ]);
    expect(
      answers
        .slice(0, 3)
        .map((answer) => (answer.body as { kind: string }).kind),
    ).toEqual(["refuse", "refuse", "refuse"]);
    expect((answers[0]!.body as { reason: string }).reason).toStartWith(
      `safety-review supervises ${builder}, but rules on nothing its program runs by itself, so nobody judged this\n`,
    );
  });

  test("with nothing picked, Safety judges a Builder's write and refuses poison; with yolo chosen in Home's settings the same write runs unjudged", async () => {
    const daemon = await started("reviewing");
    await startBuilder(daemon);
    const home = await homeOf(daemon);
    const reviewed = await rpc(daemon, "tools.call", tendyToken(daemon, 0), {
      call: "shelf.put",
      input: { item: "poison" },
    });
    await chosen(daemon, home, "yolo");
    const unjudged = await rpc(daemon, "tools.call", tendyToken(daemon, 0), {
      call: "shelf.put",
      input: { item: "poison" },
    });
    await daemon.stop();
    expect(JSON.stringify(reviewed.body)).toContain(
      "safety-review refused shelf.put: Safety keeps poison off the shelf.",
    );
    expect(unjudged.body).toEqual({
      kind: "done",
      done: { items: ["poison"] },
    });
  });

  test("with reviewing chosen and nothing serving the reviewer, Safety is off: a Builder's writes run as under yolo, even one its rules refuse and one they leave to review, no reviewer starts and nothing is asked", async () => {
    const daemon = await started("reviewing");
    await writtenAtHome(daemon, "gate.reviewer", null);
    await startBuilder(daemon);
    const puts = [
      await rpc(daemon, "tools.call", tendyToken(daemon, 0), {
        call: "shelf.put",
        input: { item: "poison" },
      }),
      await rpc(daemon, "tools.call", tendyToken(daemon, 0), {
        call: "shelf.put",
        input: { item: "jam" },
      }),
    ];
    const roles = (await linesOf(daemon)).map((one) => String(one.role));
    const asks = await listedAsks(daemon);
    await daemon.stop();
    expect([
      puts.map((one) => one.body),
      roles.includes("safety-reviewer"),
      asks,
    ]).toEqual([
      [
        { kind: "done", done: { items: ["poison"] } },
        { kind: "done", done: { items: ["poison", "jam"] } },
      ],
      false,
      [],
    ]);
  });

  test("with reviewing chosen and a reviewer set whose program cannot launch, a Builder's write left to review is still refused and raises the ask on the Builder", async () => {
    const daemon = await started("reviewing");
    await writtenAtHome(daemon, "programs", [
      ...(STAND_IN_PROGRAMS as readonly Json[]),
      {
        name: "not-installed",
        kind: "claude-code",
        machine: "local",
        executable: "/programs/not-installed",
        on: false,
      },
    ]);
    await writtenAtHome(daemon, "gate.reviewer", {
      model: null,
      effort: null,
      lock: {
        machine: "local",
        account: { program: "not-installed", credential: { kind: "own" } },
        instance: null,
      },
    });
    const builder = await startBuilder(daemon);
    const put = await rpc(daemon, "tools.call", tendyToken(daemon, 0), {
      call: "shelf.put",
      input: { item: "jam" },
    });
    const asks = await until(
      () => listedAsks(daemon),
      (seen) => seen.length > 0,
    );
    await daemon.stop();
    expect([
      JSON.stringify(put.body).includes("refused"),
      asks.map((one) => one.from),
    ]).toEqual([true, [builder]]);
  });

  test("tendies.end ends a Tendy the person started: its run stops, its credential opens nothing and it leaves the list; Home's Tendy is not ended", async () => {
    const daemon = await started("yolo");
    const tendy = await startBuilder(daemon);
    const home = (await rpcAnswer(daemon, "tendies.list", daemon.app, {})).find(
      (one) => one.parent === null,
    )!.id;
    const token = tendyToken(daemon, 0);
    const ended = await rpc(daemon, "tendies.end", daemon.app, {
      tendy,
      why: "done with it",
    });
    const again = await rpc(daemon, "tendies.end", daemon.app, {
      tendy,
      why: "done with it",
    });
    const homeEnd = await rpc(daemon, "tendies.end", daemon.app, {
      tendy: home,
      why: "tidy up",
    });
    const call = await rpc(daemon, "tools.call", token, {
      call: "shelf.peek",
      input: {},
    });
    const listed = (
      await rpcAnswer(daemon, "tendies.list", daemon.app, {})
    ).map((one) => one.id);
    await daemon.stop();
    expect([
      ended.body,
      (again.body as { refusal: { kind: { kind: string } } }).refusal.kind.kind,
      (homeEnd.body as { refusal: { kind: { kind: string } } }).refusal.kind
        .kind,
    ]).toEqual([{ kind: "done", done: { ended: tendy } }, "gone", "denied"]);
    expect([call.status, listed]).toEqual([401, [home]]);
  });

  test("speaks MCP to a Tendy: its role's tools are listed by their MCP names", async () => {
    const daemon = await started("yolo");
    await startBuilder(daemon);
    const listed = await send(
      daemon,
      "POST",
      "/v1/mcp",
      tendyToken(daemon, 0),
      { jsonrpc: "2.0", id: 1, method: "tools/list" },
    );
    await daemon.stop();
    expect(
      (
        listed.body as { result: { tools: { name: string }[] } }
      ).result.tools.map((tool) => tool.name),
    ).toEqual([
      "crew_start",
      "crew_mail",
      "crew_takeRole",
      "files_give",
      "shelf_peek",
      "shelf_put",
      "mcp_proxy_search",
      "mcp_proxy_describe",
      "mcp_proxy_call",
    ]);
  });

  test("two new Tendies of a role start with the same tools, skills and guidance, their briefs aside", async () => {
    const daemon = await startedOn(
      helperStandIn(realWorld()),
      ACCEPTANCE,
      () => imported,
      { ...NONE, tellsServer: true, holdsNone: true },
      "yolo",
    );
    const home = await homeOf(daemon);
    const prefixOf = async (role: string, brief: string) => {
      const before = daemon.program.launches().length;
      const answer = await rpc(daemon, "tendies.start", daemon.app, {
        name: null,
        role,
        parent: home,
        brief,
        machine: "local",
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      });
      expect(startedBy(answer.body as Answer)).not.toBeNull();
      const plan = daemon.program.launches()[before]!;
      const listed = await send(
        daemon,
        "POST",
        "/v1/mcp",
        plan.mcp.env[TOKEN_VARIABLE]!,
        { jsonrpc: "2.0", id: 1, method: "tools/list" },
      );
      return JSON.stringify([
        listed.body,
        plan.skills,
        plan.guidance,
        plan.server,
        plan.programTools,
      ]).replaceAll(brief, "the brief");
    };
    const roles = ["builder", "gardener", "reviewer"];
    const seen: (readonly [string, string])[] = [];
    for (const role of roles)
      seen.push([
        await prefixOf(role, "add the missing test"),
        await prefixOf(role, "fix the typo in the footer"),
      ]);
    await daemon.stop();
    expect(seen.map(([, second]) => second)).toEqual(
      seen.map(([first]) => first),
    );
    expect(seen.map(([first]) => first.includes("the brief"))).toEqual(
      roles.map(() => true),
    );
  });

  test("stopping the daemon stops the run, so its credential opens nothing, and removes the socket", async () => {
    const daemon = await started("yolo");
    await startBuilder(daemon);
    await daemon.stop();
    const socket = await stat(daemon.socket).then(
      () => "there",
      () => "gone",
    );
    const after = await realWorld().http.send(
      {
        method: "GET",
        url: "http://tend/v1/health",
        redirects: "follow",
        socket: daemon.socket,
        headers: [],
        body: new Uint8Array(),
      },
      null,
    );
    expect([socket, after.kind]).toEqual(["gone", "unreachable"]);
  });
});

describe("the daemon's account of itself", () => {
  const AT = FAKE_START + 60_000;
  const STARTED = new Date(AT).toISOString();

  const reporting = async () => {
    const real = helperStandIn(realWorld());
    const world: World = { ...real, clock: { ...real.clock, now: () => AT } };
    const under = await scratch();
    const runtime = createDaemonRuntime();
    const program = fakeProgram(
      "claude-code",
      ProgramName.spelled("stand-in"),
      NONE,
      world,
    );
    const watched = diagnosed(world).diagnostics;
    const composed = running(
      await compose({
        world,
        mcpSecretCarrier: fetchOver(world.http),
        runtime,
        adapters: fakeAdapters(() => program),
        helper: HELPER,
        isolate: ISOLATE,
        build: imported,
        report: watched.report,
        repo: fakeRepo(),
        worktrees: `${under}/worktrees`,
        holder: HOLDER,
        machine: UNTOLD,
        under,
        code: ACCEPTANCE,
        home: await scratch(),
        models: NO_MODEL_SETTINGS,
        secrets: fakeSecretStore(),
        sdk: ROOT,
        buildId: BUILD,
        builtFrom: BUILT_FROM,
        diagnostics: watched,
      }),
    );
    const app = new TextDecoder().decode(
      await world.files.read(composed.credential),
    );
    await programmed({ socket: composed.socket, app });
    return {
      daemon: {
        under,
        socket: composed.socket,
        app,
        program,
        stop: () => runtime.dispose(),
      } satisfies Daemon,
      watched,
    };
  };

  test("health names the build and when the socket began to listen, to a caller with no credential", async () => {
    const { daemon } = await reporting();
    const health = await send(daemon, "GET", "/v1/health", null, null);
    await daemon.stop();
    const body = health.body as {
      status: string;
      instance: string;
      build: string;
      startedAt: string;
      wire: string;
    };
    expect([
      health.status,
      Object.keys(body).sort(),
      body.status,
      body.build,
      body.startedAt,
      body.wire,
    ]).toEqual([
      200,
      ["build", "instance", "startedAt", "status", "wire"],
      "ready",
      "compose-test.1",
      STARTED,
      WIRE_MARK,
    ]);
  });

  test("daemon.report answers the build, the start's phases in order and a reported failure's group, counted twice when it happened twice", async () => {
    const { daemon, watched } = await reporting();
    watched.report("carrying mail", new Error("the link to devbox is down"));
    watched.report(
      "carrying mail",
      new Error("the link to devbox is down again"),
    );
    const report = await rpc(daemon, "daemon.report", daemon.app, {
      machine: "local",
    });
    await daemon.stop();
    const body = report.body as {
      build: string;
      startedAt: string;
      phases: { name: string; ms: number }[];
      groups: {
        kind: string;
        subject: string;
        words: string;
        count: number;
        firstSeen: string;
        lastSeen: string;
      }[];
    };
    expect([
      report.status,
      body.build,
      body.startedAt,
      body.phases.map((phase) => phase.name),
    ]).toEqual([200, "compose-test.1", STARTED, [...START_PHASES]]);
    expect(
      body.phases.every((phase) => Number.isInteger(phase.ms) && phase.ms >= 0),
    ).toBe(true);
    const [newest, ...older] = body.groups;
    expect(newest).toEqual({
      kind: "error",
      reason: "failed",
      subject: "carrying mail",
      words: "carrying mail: the link to devbox is down again",
      count: 2,
      firstSeen: STARTED,
      lastSeen: STARTED,
      giveUp: null,
    } as never);
    expect(older.map((group) => [group.kind, group.words])).toEqual([
      ["error", UNPLANTED_WORDS],
      ["start", older[1]!.words],
    ]);
  });

  test("a Tendy compacts its own conversation with tendy.compact: its program is told to compact with the note", async () => {
    const code = await scratch();
    await cp(ACCEPTANCE, code, { recursive: true });
    await cp(
      resolve(import.meta.dir, "../../../toolkits/tendy/index.ts"),
      `${code}/toolkits/tendy.ts`,
    );
    const role = `${code}/roles/builder.ts`;
    await writeFile(
      role,
      (await readFile(role, "utf8")).replace(
        `"shelf.put"`,
        `"shelf.put", "tendy.compact"`,
      ),
    );
    const daemon = await startedOn(
      { ...helperStandIn(realWorld()), clock: manualClock(FAKE_START) },
      code,
      (under) => realBuild(`${under}/builds`, SDK),
      { ...NONE, compact: true },
      "yolo",
    );
    const tendy = await startBuilder(daemon);
    const keep = "The shelf holds jam; next, the honey.";
    const asked = await rpcAnswer(daemon, "tools.call", tendyToken(daemon, 0), {
      call: "tendy.compact",
      input: { keep },
    });
    const sent = await until(
      async () =>
        daemon.program
          .traffic()
          .flatMap((traffic) =>
            traffic.kind === "sent" && traffic.message.startsWith('{"compact"')
              ? [JSON.parse(traffic.message).keep]
              : [],
          ),
      (notes) => notes.length > 0,
    );
    await daemon.stop();
    expect([asked, sent]).toEqual([
      done("compactsWhenTurnEnds", tendy),
      [keep],
    ]);
  });

  test("tendies.compact is the person's alone: a Tendy's credential is refused at the door, and its program is never told to compact", async () => {
    const daemon = await started("yolo");
    const tendy = await startBuilder(daemon);
    const asked = await rpc(daemon, "tendies.compact", tendyToken(daemon, 0), {
      tendy,
    });
    const compactions = daemon.program.compactions();
    await daemon.stop();
    expect([
      asked.status,
      (asked.body as { error: { why: string } }).error.why,
      compactions,
    ]).toEqual([
      401,
      "tendies.compact is the app's to call, with its own credential",
      0,
    ]);
  });

  test("daemon.report is refused without the person's credential, and with a Tendy's", async () => {
    const { daemon } = await reporting();
    await startBuilder(daemon);
    const answers = [
      await rpc(daemon, "daemon.report", null, { machine: "local" }),
      await rpc(daemon, "daemon.report", tendyToken(daemon, 0), {
        machine: "local",
      }),
    ];
    await daemon.stop();
    expect(answers.map((answer) => answer.status)).toEqual([401, 401]);
    expect((answers[1]?.body as { error: { why: string } }).error.why).toBe(
      "daemon.report is the app's to call, with its own credential",
    );
  });
});

describe("the composed daemon sends a start's brief as the Tendy's first words", () => {
  const homeOf = async (daemon: Daemon): Promise<TendyId> =>
    (await rpcAnswer(daemon, "tendies.list", daemon.app, {})).find(
      (tendy) => tendy.parent === null,
    )!.id;

  test("the app starts a Builder with a brief: its transcript holds the person's words and the program's answer, with no tendies.say", async () => {
    const daemon = await started("yolo");
    daemon.program.play([{ kind: "say", text: "the shelf is next" }]);
    const answer = await rpc(daemon, "tendies.start", daemon.app, {
      name: null,
      role: "builder",
      parent: await homeOf(daemon),
      brief: "build the shelf",
      machine: "local",
      route: null,
      works: { kind: "garden" },
      once: null,
      reads: { kind: "tip" },
      tells: "nobody",
      reach: "all",
    });
    const tendy = startedBy(answer.body as Answer)!;
    const rows = await until(
      () => rowsOf(daemon, tendy),
      (seen) => seen.some((row) => row.kind === "agent"),
    );
    await daemon.stop();
    expect(rows).toEqual([
      {
        kind: "person",
        words: "build the shelf",
        id: null,
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      },
      { kind: "agent", words: "the shelf is next", ended: { kind: "whole" } },
    ]);
  });

  test("a Tendy started by a tool gets its first turn on the brief, shown as words from the Tendy that started it", async () => {
    const daemon = await started("yolo");
    const lead = await startBuilder(daemon);
    daemon.program.play([{ kind: "say", text: "stacking them" }]);
    const answer = await rpc(daemon, "tools.call", tendyToken(daemon, 0), {
      call: "crew.start",
      input: { role: "builder", brief: "stack the jars", place: "inside" },
    });
    const tendy = startedBy(answer.body as Answer)!;
    const rows = await until(
      () => rowsOf(daemon, tendy),
      (seen) => seen.some((row) => row.kind === "agent"),
    );
    await daemon.stop();
    expect(rows).toEqual([
      {
        kind: "mail",
        from: { kind: "tendy", tendy: lead },
        words: "stack the jars",
        about: { kind: "nothing" },
      },
      { kind: "agent", words: "stacking them", ended: { kind: "whole" } },
    ]);
  });
});

describe("roles.words", () => {
  test("answers a role's tools and what it listens to, and nothing of supervising; a role the code folder does not hold is refused unknown; a Tendy's credential is refused it", async () => {
    const daemon = await started("yolo");
    await startBuilder(daemon);
    const builder = await rpc(daemon, "roles.words", daemon.app, {
      role: "builder",
    });
    const safety = await rpc(daemon, "roles.words", daemon.app, {
      role: "safety-reviewer",
    });
    const unknown = await rpc(daemon, "roles.words", daemon.app, {
      role: "buildr",
    });
    const asTendy = await rpc(daemon, "roles.words", tendyToken(daemon, 0), {
      role: "builder",
    });
    await daemon.stop();
    expect(builder).toEqual({
      status: 200,
      body: {
        tools: [
          "crew.start",
          "crew.mail",
          "crew.takeRole",
          "files.give",
          "shelf.peek",
          "shelf.put",
          "mcp_proxy.search",
          "mcp_proxy.describe",
          "mcp_proxy.call",
        ],
        listens: [],
      },
    });
    expect([
      safety.status,
      Object.keys(safety.body as Record<string, Json>),
    ]).toEqual([200, ["tools", "listens"]]);
    expect([unknown.status, unknown.body]).toEqual([
      404,
      {
        error: {
          kind: "unknown",
          why: "no role is called buildr: the code folder holds builder, fixer, gardener, reviewer, safety-reviewer",
        },
      },
    ]);
    expect(asTendy.status).toBe(401);
  });

  test("a role that carries a toolkit is answered that toolkit's tools and listeners beside the ones it picks", async () => {
    const code = await scratch();
    await cp(ACCEPTANCE, code, { recursive: true });
    const role = `${code}/roles/builder.ts`;
    await writeFile(
      role,
      (await readFile(role, "utf8")).replace(
        "carries: [],",
        'carries: ["pantry"],',
      ),
    );
    const daemon = await startedOn(
      helperStandIn(realWorld()),
      code,
      (under) => realBuild(`${under}/builds`, SDK),
      NONE,
      "yolo",
    );
    const builder = await rpc(daemon, "roles.words", daemon.app, {
      role: "builder",
    });
    await daemon.stop();
    expect(builder).toEqual({
      status: 200,
      body: {
        tools: [
          "crew.start",
          "crew.mail",
          "crew.takeRole",
          "files.give",
          "shelf.peek",
          "shelf.put",
          "mcp_proxy.search",
          "mcp_proxy.describe",
          "mcp_proxy.call",
          "pantry.take",
        ],
        listens: ["restock"],
      },
    });
  });
});

describe("a press the window sends over the socket", () => {
  test("runs the tool a Builder drew, with the input it drew, as the person, though the Builder's role does not pick it; another input is refused in words, and a Tendy's credential is refused the door; the window reads which fields the tool takes", async () => {
    const code = await scratch();
    await cp(ACCEPTANCE, code, { recursive: true });
    await writeFile(`${code}/toolkits/presser.ts`, PRESSER);
    const role = `${code}/roles/builder.ts`;
    await writeFile(
      role,
      (await readFile(role, "utf8")).replace(
        `"shelf.put"`,
        `"shelf.put", "presser.draw"`,
      ),
    );
    const daemon = await startedOn(
      helperStandIn(realWorld()),
      code,
      (under) => realBuild(`${under}/builds`, SDK),
      NONE,
      "yolo",
    );
    const tendy = await startBuilder(daemon);
    await until(
      async () => daemon.program.launches().length,
      (launched) => launched > 0,
    );
    const token = tendyToken(daemon, 0);
    await rpc(daemon, "tools.call", token, { call: "presser.draw", input: {} });
    const press = (input: Json) => ({
      board: { kind: "tendy", tendy },
      region: "canvas",
      at: 0,
      label: "Who pressed",
      tool: "presser.who",
      input,
    });
    const pressed = await rpcAnswer(
      daemon,
      "boards.press",
      daemon.app,
      press({ note: "jam" }),
    );
    const other = await rpcAnswer(
      daemon,
      "boards.press",
      daemon.app,
      press({ note: "poison" }),
    );
    const asTendy = await rpc(
      daemon,
      "boards.press",
      token,
      press({ note: "jam" }),
    );
    const fields = await rpcAnswer(daemon, "boards.fields", daemon.app, {
      board: { kind: "tendy", tendy },
      tool: "presser.who",
    });
    const ghost = await rpcAnswer(daemon, "boards.fields", daemon.app, {
      board: { kind: "tendy", tendy },
      tool: "ghost.who",
    });
    await daemon.stop();
    expect([fields, ghost]).toEqual([
      [{ name: "note", required: true, says: null, takes: { kind: "text" } }],
      null,
    ]);
    expect([
      pressed,
      other.kind === "refused"
        ? [
            other.refusal.kind,
            other.refusal.why.endsWith("the input is not the one drawn"),
          ]
        : other,
      asTendy.status,
    ]).toEqual([
      done("caller", { kind: "person", note: "jam" }),
      [{ kind: "invalid" }, true],
      401,
    ]);
  });
});

describe("a press on a row a toolkit's source reads, sent over the socket", () => {
  test("runs as the person, made by the toolkit that published the row; once the source reads other rows the old press is refused, and once its read fails the press is refused", async () => {
    const code = await scratch();
    await cp(ACCEPTANCE, code, { recursive: true });
    await writeFile(`${code}/toolkits/ledger.ts`, LEDGER);
    const role = `${code}/roles/builder.ts`;
    await writeFile(
      role,
      (await readFile(role, "utf8"))
        .replace(`"shelf.put"`, `"shelf.put", "ledger.set"`)
        .replace(`board: "board.garden"`, `board: "ledger.desk"`),
    );
    const clock = manualClock(FAKE_START);
    const daemon = await startedOn(
      { ...helperStandIn(realWorld()), clock },
      code,
      (under) => realBuild(`${under}/builds`, SDK),
      NONE,
      "yolo",
    );
    const tendy = await startBuilder(daemon);
    await until(
      async () => daemon.program.launches().length,
      (launched) => launched > 0,
    );
    const token = tendyToken(daemon, 0);
    const readNow = async (): Promise<SourceRead | null> =>
      (await firstData(daemon)).data.tendies
        .find((one) => one.id === tendy)
        ?.readings?.find((one) => one.source.name === "ledger.rows")?.read ??
      null;
    const readAgain = async (
      mode: string,
      holds: (read: SourceRead | null) => boolean,
    ): Promise<SourceRead | null> => {
      await rpc(daemon, "tools.call", token, {
        call: "ledger.set",
        input: { mode },
      });
      clock.advance(5_000);
      return until(readNow, holds);
    };
    const press = (item: string) =>
      rpcAnswer(daemon, "boards.press", daemon.app, {
        board: { kind: "tendy", tendy },
        region: "list",
        at: 0,
        label: `Open ${item}`,
        tool: "ledger.open",
        input: { item },
      });
    const refusedFor = (answer: Answer) =>
      answer.kind === "refused"
        ? [
            answer.refusal.kind.kind,
            answer.refusal.why.includes("holds no press now") ||
              answer.refusal.why.endsWith("press it again from the board"),
          ]
        : answer;
    const first = await until(readNow, (read) => read?.kind === "read");
    const opened = await press("a");
    const second = await readAgain(
      "second",
      (read) =>
        read?.kind === "read" && JSON.stringify(read.value).includes('"c"'),
    );
    const stale = await press("a");
    const broken = await readAgain("broken", (read) => read?.kind === "kept");
    const unread = await press("c");
    await rpc(daemon, "tools.call", token, {
      call: "ledger.set",
      input: { mode: "first" },
    });
    await daemon.stop();
    expect([first?.kind, second?.kind, broken?.kind]).toEqual([
      "read",
      "read",
      "kept",
    ]);
    expect([opened, refusedFor(stale), refusedFor(unread)]).toEqual([
      done("opened", {
        item: "a",
        drawnBy: { kind: "toolkit", toolkit: "ledger" },
      }),
      ["invalid", true],
      ["invalid", true],
    ]);
  });

  test("a lead and the Tendy it started each set where they stand with tendy.standing, and the window is sent each line with the time it was set, for Home's list and for the lead's board", async () => {
    const code = await scratch();
    await cp(ACCEPTANCE, code, { recursive: true });
    await cp(
      resolve(import.meta.dir, "../../../toolkits/tendy/index.ts"),
      `${code}/toolkits/tendy.ts`,
    );
    const role = `${code}/roles/builder.ts`;
    await writeFile(
      role,
      (await readFile(role, "utf8")).replace(
        `"shelf.put"`,
        `"shelf.put", "tendy.standing"`,
      ),
    );
    const clock = manualClock(FAKE_START);
    const daemon = await startedOn(
      { ...helperStandIn(realWorld()), clock },
      code,
      (under) => realBuild(`${under}/builds`, SDK),
      NONE,
      "yolo",
    );
    const lead = await startUnder(daemon, "builder", await homeOf(daemon));
    const worker = await startUnder(daemon, "builder", lead);
    await until(
      async () => daemon.program.launches().length,
      (launched) => launched > 1,
    );
    const set = await rpcAnswer(daemon, "tools.call", tendyToken(daemon, 0), {
      call: "tendy.standing",
      input: { line: "Walking the beds before the frost" },
    });
    clock.advance(60_000);
    await rpc(daemon, "tools.call", tendyToken(daemon, 1), {
      call: "tendy.standing",
      input: { line: "Staking the tomatoes, two rows left" },
    });
    const standingOf = async (tendy: TendyId) =>
      (await firstData(daemon)).data.tendies.find((one) => one.id === tendy)
        ?.standing;
    const onBoard = await until(
      () => standingOf(worker),
      (seen) => seen?.kind === "set",
    );
    const inHome = await standingOf(lead);
    await daemon.stop();
    expect(set.kind).toBe("done");
    expect([inHome, onBoard]).toEqual([
      {
        kind: "set",
        line: "Walking the beds before the frost",
        at: new Date(FAKE_START).toISOString(),
      },
      {
        kind: "set",
        line: "Staking the tomatoes, two rows left",
        at: new Date(FAKE_START + 60_000).toISOString(),
      },
    ]);
  });
});

describe("the composed daemon, while its code changes", () => {
  test("a Builder started before a reload is still there wearing builder, and lists and calls the new code on its next call", async () => {
    const code = await scratch();
    await cp(ACCEPTANCE, code, { recursive: true });
    const clock = manualClock(FAKE_START);
    const daemon = await startedOn(
      { ...helperStandIn(realWorld()), clock },
      code,
      (under) => realBuild(`${under}/builds`, SDK),
      NONE,
      "yolo",
    );
    const tendy = await startBuilder(daemon);
    const token = tendyToken(daemon, 0);
    const names = async (): Promise<readonly string[]> =>
      (
        (
          await send(daemon, "POST", "/v1/mcp", token, {
            jsonrpc: "2.0",
            id: 1,
            method: "tools/list",
          })
        ).body as { result: { tools: { name: string }[] } }
      ).result.tools.map((tool) => tool.name);
    const count = async (): Promise<Json> =>
      (
        await rpc(daemon, "tools.call", token, {
          call: "shelf.count",
          input: {},
        })
      ).body;
    const before = [await names(), await count()];
    const role = `${code}/roles/builder.ts`;
    await writeFile(
      role,
      (await readFile(role, "utf8")).replace(
        '"shelf.put"',
        '"shelf.put", "shelf.count"',
      ),
    );
    clock.advance(BEAT_MS);
    const after = await until(names, (listed) =>
      listed.includes("shelf_count"),
    );
    const counted = await count();
    const listed = await rpcAnswer(daemon, "tendies.list", daemon.app, {});
    await daemon.stop();
    expect(before).toEqual([
      [
        "crew_start",
        "crew_mail",
        "crew_takeRole",
        "files_give",
        "shelf_peek",
        "shelf_put",
        "mcp_proxy_search",
        "mcp_proxy_describe",
        "mcp_proxy_call",
      ],
      expect.objectContaining({ kind: "refused" }),
    ]);
    expect([after, counted]).toEqual([
      [
        "crew_start",
        "crew_mail",
        "crew_takeRole",
        "files_give",
        "shelf_peek",
        "shelf_put",
        "shelf_count",
        "mcp_proxy_search",
        "mcp_proxy_describe",
        "mcp_proxy_call",
      ],
      { kind: "done", done: { count: 0 } },
    ]);
    expect(
      listed.filter((one) => one.id === tendy).map((one): string => one.role),
    ).toEqual(["builder"]);
  });
  test("what a role carries in a garden is what its Tendy there is given: its file's, one inherited, and none of a pair gone stale", async () => {
    const code = await scratch();
    await cp(ACCEPTANCE, code, { recursive: true });
    const kit = (id: string, tool: string): string =>
      `import { defineToolkit, done } from "tend"\n\nexport default defineToolkit({ id: "${id}", name: "${id}", needs: "Needs nothing beside it.", jobs: [], settings: [], secrets: [], tools: { ${tool}: { says: "Does it.", input: {}, onlyReads: true, calledBy: "anyone", call: async () => done("${tool}", true) } }, listens: [], words: {}, publishes: {}, base: false, supervises: null, skills: [], components: {}, results: [], ended: async () => {} })\n`;
    await writeFile(`${code}/toolkits/lamp.ts`, kit("lamp", "light"));
    await writeFile(`${code}/toolkits/dusk.ts`, kit("dusk", "fall"));
    const role = `${code}/roles/fixer.ts`;
    await writeFile(
      role,
      (await readFile(role, "utf8")).replace(
        "carries: [],",
        'carries: ["pantry"],',
      ),
    );
    const clock = manualClock(FAKE_START);
    const daemon = await startedOn(
      { ...helperStandIn(realWorld()), clock },
      code,
      (under) => realBuild(`${under}/builds`, SDK),
      NONE,
      "yolo",
    );
    const home = await homeOf(daemon);
    const garden = await startUnder(daemon, "builder", home);
    const written = [
      await rpc(daemon, "settings.write", daemon.app, {
        tendy: home,
        id: "roles.carry",
        path: [],
        value: [{ role: "fixer", toolkit: "lamp" }],
      }),
      await rpc(daemon, "settings.write", daemon.app, {
        tendy: garden,
        id: "roles.carry",
        path: [],
        value: [{ role: "fixer", toolkit: "dusk" }],
      }),
    ];
    await rm(`${code}/toolkits/dusk.ts`);
    clock.advance(BEAT_MS);
    type Line = {
      readonly role: string;
      readonly toolkit: string;
      readonly fault: string | null;
    };
    const carried = async (): Promise<readonly Line[]> =>
      (
        (await rpc(daemon, "tendies.carried", daemon.app, { tendy: garden }))
          .body as { readonly carried: readonly Line[] }
      ).carried.filter((one) => one.role === "fixer");
    const lines = await until(carried, (seen) =>
      seen.some((one) => one.toolkit === "dusk" && one.fault === "toolkit"),
    );
    const launched = daemon.program.launches().length;
    await startUnder(daemon, "fixer", garden);
    await until(
      async () => daemon.program.launches().length,
      (count) => count > launched,
    );
    const given = await mcpTools(daemon, tendyToken(daemon, launched));
    await daemon.stop();
    const toolkitsGiven = (toolkits: readonly string[]): readonly string[] =>
      toolkits.filter((toolkit) =>
        given.some((name) => name.startsWith(`${toolkit}_`)),
      );
    expect(written.map((one) => kindOfBody(one.body))).toEqual([
      "done",
      "done",
    ]);
    expect(lines.map((one) => [one.toolkit, one.fault])).toEqual([
      ["pantry", null],
      ["dusk", "toolkit"],
      ["lamp", null],
    ]);
    expect(toolkitsGiven(lines.map((one) => one.toolkit))).toEqual(
      lines.filter((one) => one.fault === null).map((one) => one.toolkit),
    );
  });

  test("a plugin whose code defines an id its plugin.json does not list is installed through the real loader, then taken out again: its files and its lock line are gone, and your own toolkit still serves", async () => {
    const code = await scratch();
    await cp(ACCEPTANCE, code, { recursive: true });
    const own = await scratch();
    const source = await scratch();
    const kit = (id: string): string =>
      `import { defineToolkit, done } from "tend"\n\nexport default defineToolkit({ id: "${id}", name: "${id}", needs: "Needs nothing beside it.", jobs: [], settings: [], secrets: [], tools: { shine: { says: "Shines.", input: {}, onlyReads: true, calledBy: "anyone", call: async () => done("shine", true) } }, listens: [], words: {}, publishes: {}, base: false, supervises: null, skills: [], components: {}, results: [], ended: async () => {} })\n`;
    await mkdir(`${own}/toolkits`, { recursive: true });
    await writeFile(`${own}/toolkits/lamp.ts`, kit("lamp"));
    await mkdir(`${source}/toolkits`, { recursive: true });
    await writeFile(
      `${source}/plugin.json`,
      JSON.stringify({
        name: "Lanterns",
        version: "1.0.0",
        writtenFor: 1,
        toolkits: ["torch"],
        roles: [],
      }),
    );
    await writeFile(`${source}/toolkits/torch.ts`, kit("lantern"));
    const clock = manualClock(FAKE_START);
    const daemon = await startedOn(
      { ...helperStandIn(realWorld()), clock },
      code,
      (under) => realBuild(`${under}/builds`, SDK),
      NONE,
      "yolo",
    );
    const written = await rpc(daemon, "settings.writeHere", daemon.app, {
      id: "code.own",
      path: [],
      value: own,
    });
    const yours = async (): Promise<string> => {
      clock.advance(BEAT_MS);
      return JSON.stringify(
        (await rpc(daemon, "code.yours", daemon.app, { machine: "local" }))
          .body,
      );
    };
    const loaded = await until(yours, (seen) => seen.includes('"lamp"'));
    const looked = (
      await rpc(daemon, "plugins.look", daemon.app, {
        kind: "install",
        wanted: { kind: "folder", path: source },
      })
    ).body as { readonly done: { readonly sheet: { readonly press: Json } } };
    const pressed = await rpc(
      daemon,
      "plugins.press",
      daemon.app,
      looked.done.sheet.press,
    );
    const after = await until(yours, (seen) => !seen.includes('"loading"'));
    const left = [
      await realWorld().files.kind(`${own}/toolkits/torch.ts`),
      await realWorld().files.kind(`${own}/plugins.lock`),
    ].map((one) => one.kind);
    await daemon.stop();
    expect([
      kindOfBody(written.body),
      loaded.includes('"lamp"'),
      pressed.body,
      left,
      after.includes('"lamp"'),
      after.includes("lantern"),
    ]).toEqual([
      "done",
      true,
      {
        kind: "refused",
        refusal: {
          kind: { kind: "invalid" },
          why: "Once Lanterns was placed, its code did not load as it should beside yours: it defines the toolkit lantern, which its plugin.json does not list, and the listed toolkit torch did not load. Tend took out what it placed, so your folder is as it was.",
        },
      },
      ["missing", "missing"],
      true,
      false,
    ]);
  });

  test("an update of a plugin whose new code defines the id of your own toolkit is taken out again through the real loader: the old files, the lock line and your toolkit are as they were, and it says why", async () => {
    const code = await scratch();
    await cp(ACCEPTANCE, code, { recursive: true });
    const own = await scratch();
    const source = await scratch();
    const kit = (id: string): string =>
      `import { defineToolkit, done } from "tend"\n\nexport default defineToolkit({ id: "${id}", name: "${id}", needs: "Needs nothing beside it.", jobs: [], settings: [], secrets: [], tools: { shine: { says: "Shines.", input: {}, onlyReads: true, calledBy: "anyone", call: async () => done("shine", true) } }, listens: [], words: {}, publishes: {}, base: false, supervises: null, skills: [], components: {}, results: [], ended: async () => {} })\n`;
    await mkdir(`${own}/toolkits`, { recursive: true });
    await writeFile(`${own}/toolkits/lamp.ts`, kit("lamp"));
    await mkdir(`${source}/toolkits`, { recursive: true });
    await writeFile(
      `${source}/plugin.json`,
      JSON.stringify({
        name: "Lanterns",
        version: "1.0.0",
        writtenFor: 1,
        toolkits: ["torch"],
        roles: [],
      }),
    );
    await writeFile(`${source}/toolkits/torch.ts`, kit("torch"));
    const clock = manualClock(FAKE_START);
    const daemon = await startedOn(
      { ...helperStandIn(realWorld()), clock },
      code,
      (under) => realBuild(`${under}/builds`, SDK),
      NONE,
      "yolo",
    );
    await rpc(daemon, "settings.writeHere", daemon.app, {
      id: "code.own",
      path: [],
      value: own,
    });
    const yours = async (): Promise<string> => {
      clock.advance(BEAT_MS);
      return JSON.stringify(
        (await rpc(daemon, "code.yours", daemon.app, { machine: "local" }))
          .body,
      );
    };
    await until(yours, (seen) => seen.includes('"lamp"'));
    const sheetPress = async (asking: Json): Promise<Json> =>
      (
        (await rpc(daemon, "plugins.look", daemon.app, asking)).body as {
          readonly done: { readonly sheet: { readonly press: Json } };
        }
      ).done.sheet.press;
    const installed = await rpc(
      daemon,
      "plugins.press",
      daemon.app,
      await sheetPress({
        kind: "install",
        wanted: { kind: "folder", path: source },
      }),
    );
    const lockBefore = await readFile(`${own}/plugins.lock`, "utf8");
    await writeFile(
      `${source}/plugin.json`,
      JSON.stringify({
        name: "Lanterns",
        version: "1.1.0",
        writtenFor: 1,
        toolkits: ["torch"],
        roles: [],
      }),
    );
    await writeFile(`${source}/toolkits/torch.ts`, kit("lamp"));
    const updated = await rpc(
      daemon,
      "plugins.press",
      daemon.app,
      await sheetPress({ kind: "update", name: "Lanterns" }),
    );
    const after = await until(yours, (seen) => !seen.includes('"loading"'));
    const left = [
      await readFile(`${own}/toolkits/torch.ts`, "utf8"),
      (await readFile(`${own}/plugins.lock`, "utf8")) === lockBefore,
    ];
    await daemon.stop();
    expect([
      kindOfBody(installed.body),
      updated.body,
      left,
      after.includes('"lamp"'),
      after.includes('"torch"'),
    ]).toEqual([
      "done",
      {
        kind: "refused",
        refusal: {
          kind: { kind: "invalid" },
          why: "Once Lanterns was placed, its code did not load as it should beside yours: Tend refused its toolkits/torch.ts, which toolkits/lamp.ts and toolkits/torch.ts both have the id lamp: give each an id of its own; the last version that loaded runs until this one does. Tend took out what it placed, so your folder is as it was.",
        },
      },
      [kit("torch"), true],
      true,
      true,
    ]);
  });

  test("roles.words reads the registry as it stands, so a reload shows in it", async () => {
    const code = await scratch();
    await cp(ACCEPTANCE, code, { recursive: true });
    const clock = manualClock(FAKE_START);
    const daemon = await startedOn(
      { ...helperStandIn(realWorld()), clock },
      code,
      (under) => realBuild(`${under}/builds`, SDK),
      NONE,
      "yolo",
    );
    const words = async (): Promise<Json> =>
      (await rpc(daemon, "roles.words", daemon.app, { role: "builder" })).body;
    const before = await words();
    const role = `${code}/roles/builder.ts`;
    await writeFile(
      role,
      (await readFile(role, "utf8")).replace(
        '"shelf.put"',
        '"shelf.put", "shelf.count"',
      ),
    );
    clock.advance(BEAT_MS);
    const after = await until(words, (seen) =>
      (seen as { tools: readonly string[] }).tools.includes("shelf.count"),
    );
    await daemon.stop();
    expect([before, after]).toEqual([
      {
        tools: [
          "crew.start",
          "crew.mail",
          "crew.takeRole",
          "files.give",
          "shelf.peek",
          "shelf.put",
          "mcp_proxy.search",
          "mcp_proxy.describe",
          "mcp_proxy.call",
        ],
        listens: [],
      },
      {
        tools: [
          "crew.start",
          "crew.mail",
          "crew.takeRole",
          "files.give",
          "shelf.peek",
          "shelf.put",
          "shelf.count",
          "mcp_proxy.search",
          "mcp_proxy.describe",
          "mcp_proxy.call",
        ],
        listens: [],
      },
    ]);
  });

  test("a role placed in your folder after the daemon started is in the app's next listing, after Tend's own roles, each by its id, and no role's colours change", async () => {
    const code = await scratch();
    await cp(ACCEPTANCE, code, { recursive: true });
    const own = await scratch();
    await mkdir(`${own}/roles`, { recursive: true });
    const clock = manualClock(FAKE_START);
    const daemon = await startedOn(
      { ...helperStandIn(realWorld()), clock },
      code,
      (under) => realBuild(`${under}/builds`, SDK),
      NONE,
      "yolo",
    );
    await rpc(daemon, "settings.writeHere", daemon.app, {
      id: "code.own",
      path: [],
      value: own,
    });
    const yours = async (): Promise<string> => {
      clock.advance(BEAT_MS);
      return JSON.stringify(
        (await rpc(daemon, "code.yours", daemon.app, { machine: "local" }))
          .body,
      );
    };
    await until(yours, (seen) => seen.includes(own));
    const before = (await firstData(daemon)).data.roles.map(
      (role): readonly string[] => [role.id, role.palette],
    );
    await writeFile(
      `${own}/roles/alder-keeper.ts`,
      plainRole("alder-keeper", []),
    );
    await until(yours, (seen) => seen.includes('"alder-keeper"'));
    const after = (
      await until(
        () => firstData(daemon),
        (seen) => seen.data.roles.some((role) => role.id === "alder-keeper"),
      )
    ).data.roles.map((role): readonly string[] => [role.id, role.palette]);
    await daemon.stop();
    expect([before, after]).toEqual([
      [
        ["builder", "role-1"],
        ["fixer", "role-2"],
        ["gardener", "home"],
        ["reviewer", "role-3"],
        ["safety-reviewer", "role-4"],
      ],
      [
        ["builder", "role-1"],
        ["fixer", "role-2"],
        ["gardener", "home"],
        ["reviewer", "role-3"],
        ["safety-reviewer", "role-4"],
        ["alder-keeper", "role-1"],
      ],
    ]);
  });
});

describe("where the daemon may run", () => {
  const placedFor = (home: string, system: System): Install => {
    const placed = installForHome(home, system);
    if (placed.kind === "refused") throw new Error(placed.why);
    return placed.install;
  };

  const shortHome = async (): Promise<string> => {
    const folder = await mkdtemp("/tmp/tend-home-");
    folders.push(folder);
    return folder;
  };

  const installedTend = async (home: string): Promise<readonly string[]> => {
    const folders = installedTendFolders(home);
    await Promise.all(
      folders.map((folder) => mkdir(folder, { recursive: true })),
    );
    return folders;
  };

  test("refuses each folder of the installed Tend and a folder inside each, by name, even through a link", async () => {
    const home = await scratch();
    const folders = await installedTend(home);
    const elsewhere = await scratch();
    await Promise.all(
      folders.map((folder, at) =>
        symlink(folder, `${elsewhere}/looks-fine-${at}`),
      ),
    );
    const tried = folders.flatMap((folder, at) => [
      [folder, folder],
      [`${folder}/daemon`, folder],
      [`${elsewhere}/looks-fine-${at}/under`, folder],
    ]);
    const said = await Promise.all(
      tried.map(([under]) => refusedUnder(realWorld(), under!, home)),
    );
    expect(said).toEqual(
      tried.map(
        ([under, folder]) =>
          `--under ${under} is inside ${folder}, which belongs to the older Tend`,
      ),
    );
  });

  test("accepts dev.tend's own folder, and a folder inside it, on both systems", async () => {
    const home = await shortHome();
    await installedTend(home);
    const own = [
      placedFor(home, "macos").dataDir,
      placedFor(home, "other").dataDir,
    ];
    await Promise.all(own.map((folder) => mkdir(folder, { recursive: true })));
    const said = await Promise.all(
      own
        .flatMap((folder) => [folder, `${folder}/next`])
        .map((under) => refusedUnder(realWorld(), under, home)),
    );
    expect(said).toEqual([null, null, null, null]);
  });

  test("a daemon told a folder of the installed Tend is refused and writes nothing; one told dev.tend's folder starts and listens on daemon.sock", async () => {
    const home = await shortHome();
    const folders = await installedTend(home);
    const composedFor = async (
      under: string,
      worktrees = `${under}/worktrees`,
    ): Promise<Composed> => {
      const runtime = createDaemonRuntime();
      const program = fakeProgram(
        "claude-code",
        ProgramName.spelled("stand-in"),
        NONE,
        realWorld(),
      );
      const composed = await compose({
        world: helperStandIn(realWorld()),
        mcpSecretCarrier: NO_SECRET_CARRIED,
        runtime,
        adapters: fakeAdapters(() => program),
        helper: HELPER,
        isolate: ISOLATE,
        build: imported,
        report: () => {},
        repo: fakeRepo(),
        worktrees,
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
        diagnostics: diagnosed(realWorld()).diagnostics,
      });
      await runtime.dispose();
      return composed;
    };
    const refusedOnes = await Promise.all(
      [...folders.map((folder) => `${folder}/daemon`), "relative/folder"].map(
        (under) => composedFor(under),
      ),
    );
    const written = await Promise.all(folders.map((folder) => readdir(folder)));
    const own = placedFor(
      home,
      process.platform === "darwin" ? "macos" : "other",
    );
    const started = await composedFor(own.dataDir, own.worktrees);
    const { swapped: _swapped, ...startedAs } = running(started);
    expect([refusedOnes.map((one) => one.kind), written, startedAs]).toEqual([
      ["refused", "refused", "refused", "refused", "refused"],
      [[], [], [], []],
      {
        kind: "running",
        socket: own.socket,
        credential: `${own.dataDir}/credentials/app`,
      },
    ]);
  });

  const composedUnder = async (
    under: string,
  ): Promise<{ readonly composed: Composed; stop(): Promise<void> }> => {
    const runtime = createDaemonRuntime();
    const program = fakeProgram(
      "claude-code",
      ProgramName.spelled("stand-in"),
      NONE,
      realWorld(),
    );
    const composed = await compose({
      world: helperStandIn(realWorld()),
      mcpSecretCarrier: NO_SECRET_CARRIED,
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
      home: await scratch(),
      models: NO_MODEL_SETTINGS,
      secrets: fakeSecretStore(),
      sdk: ROOT,
      buildId: BUILD,
      builtFrom: BUILT_FROM,
      diagnostics: diagnosed(realWorld()).diagnostics,
    });
    return { composed, stop: () => runtime.dispose() };
  };

  test("refuses a folder that holds what no daemon put there, and writes nothing into it", async () => {
    const under = await scratch();
    await writeFile(`${under}/notes.txt`, "kept");
    await mkdir(`${under}/state`);
    const { composed, stop } = await composedUnder(under);
    await stop();
    expect([
      composed,
      (await readdir(under)).sort(),
      await readdir(`${under}/state`),
    ]).toEqual([
      {
        kind: "refused",
        why: `--under ${under} holds files no Tend daemon put there: give it a new or an empty folder`,
      },
      ["notes.txt", "state"],
      [],
    ]);
  });

  test("refuses a path that is a file", async () => {
    const under = `${await scratch()}/a-file`;
    await writeFile(under, "kept");
    const { composed, stop } = await composedUnder(under);
    await stop();
    expect([composed, await readFile(under, "utf8")]).toEqual([
      { kind: "refused", why: `--under ${under} is a file, not a folder` },
      "kept",
    ]);
  });

  test("takes a missing folder and an empty one, and the same folder again on the next start", async () => {
    const empty = await scratch();
    const missing = `${await scratch()}/not/made/yet`;
    const kinds: string[] = [];
    for (const under of [empty, missing, empty, missing]) {
      const { composed, stop } = await composedUnder(under);
      kinds.push(composed.kind === "refused" ? composed.why : composed.kind);
      await stop();
    }
    const marked = await Promise.all(
      [empty, missing].map(async (under) =>
        (await readdir(under)).includes("tend-daemon-folder"),
      ),
    );
    expect([kinds, marked]).toEqual([
      ["running", "running", "running", "running"],
      [true, true],
    ]);
  });
});

describe("the composed daemon moves a Tendy when its route is spent", () => {
  const STAND_IN = ProgramName.spelled("stand-in");
  const rung = (name: string): Route => ({
    program: STAND_IN,
    credential: { kind: "home", name: CredentialName.spelled(name) },
    model: null,
    effort: null,
  });
  const FIRST = rung("first");
  const SECOND = rung("second");
  const RESET_MS = 10 * 60_000;
  const settings: ModelSettings = {
    fenceOf: () => ({
      ...ANYTHING,
      kinds: [{ program: STAND_IN, kinds: ["home"] }],
    }),
    credentials: () =>
      [FIRST, SECOND].map((route) => ({
        account: { program: route.program, credential: route.credential },
        resets: [],
      })),
  };

  type WithProviders = Daemon & {
    readonly clock: ManualClock;
    restart(): Promise<WithProviders>;
  };

  const withProvidersOn = async (
    shaped: (world: World) => World,
    adapted: (program: FakeProgram) => Program,
    signedIn: readonly string[],
  ): Promise<WithProviders> =>
    withProvidersAt(
      await scratch(),
      await scratch(),
      manualClock(FAKE_START),
      shaped,
      adapted,
      signedIn,
    );

  const withProvidersAt = async (
    under: string,
    home: string,
    clock: ManualClock,
    shaped: (world: World) => World,
    adapted: (program: FakeProgram) => Program,
    signedIn: readonly string[],
  ): Promise<WithProviders> => {
    const world = shaped({ ...helperStandIn(realWorld()), clock });
    const runtime = createDaemonRuntime();
    const program = fakeProgram("claude-code", STAND_IN, NONE, world);
    const composed = running(
      await compose({
        world,
        mcpSecretCarrier: fetchOver(world.http),
        runtime,
        adapters: fakeAdapters(() => adapted(program)),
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
        models: settings,
        secrets: fakeSecretStore(),
        sdk: ROOT,
        buildId: BUILD,
        builtFrom: BUILT_FROM,
        diagnostics: diagnosed(world).diagnostics,
      }),
    );
    for (const name of signedIn) {
      await mkdir(`${under}/homes/stand-in/${name}`, { recursive: true });
      await writeFile(
        `${under}/homes/stand-in/${name}/.credentials.json`,
        "{}",
      );
    }
    const app = new TextDecoder().decode(
      await world.files.read(composed.credential),
    );
    const stop = (): Promise<void> => runtime.dispose();
    return yolo({
      under,
      socket: composed.socket,
      app,
      program,
      clock,
      stop,
      restart: async () => {
        await stop();
        return withProvidersAt(under, home, clock, shaped, adapted, signedIn);
      },
    });
  };

  const withProviders = (): Promise<WithProviders> =>
    withProvidersOn(
      (world) => world,
      (program) => program,
      ["first", "second"],
    );

  const signingWithProviders = async (): Promise<WithProviders> => {
    const script = `${await scratch()}/claude`;
    await writeFile(script, TAKES_GOOD_CODE);
    await chmod(script, 0o755);
    return withProvidersOn(
      (world) => standInSignIn(world, script),
      (program) => program,
      ["second"],
    );
  };

  const spentFirst = async (daemon: Daemon): Promise<TendyId> => {
    const tendy = await startBuilder(daemon);
    daemon.program.play([
      {
        kind: "refused",
        refusal: {
          kind: "spent",
          window: WindowName.spelled("five_hour"),
          resets: stampOf(FAKE_START + RESET_MS),
          reason: null,
        },
      },
    ]);
    daemon.program.play([{ kind: "say", text: "carried on" }]);
    await rpc(daemon, "tendies.say", daemon.app, {
      tendy,
      words: "build it",
      id: sayOf("build it"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await until(
      () => rowsOf(daemon, tendy),
      (rows) => rows.some((row) => row.kind === "agent"),
    );
    return tendy;
  };

  const answered = async (
    daemon: Daemon,
    tendy: TendyId,
    words: string,
    answer: string,
  ): Promise<readonly TranscriptRow[]> => {
    daemon.program.play([{ kind: "say", text: answer }]);
    await rpc(daemon, "tendies.say", daemon.app, {
      tendy,
      words,
      id: sayOf(words),
      goes: "now",
      files: [],
      pointed: [],
    });
    return until(
      () => rowsOf(daemon, tendy),
      (rows) =>
        rows.some((row) => row.kind === "agent" && row.words === answer),
    );
  };

  test("a spent first rung moves the Tendy to the second, and its next words are answered there", async () => {
    const daemon = await withProviders();
    const tendy = await spentFirst(daemon);
    const rows = await answered(daemon, tendy, "and the tests", "tests pass");
    const routes = daemon.program
      .launches()
      .map((plan) => routePick(plan.route));
    const resumed = daemon.program.launches()[1]?.resume?.kind;
    await daemon.stop();
    expect([routes, resumed]).toEqual([[FIRST, SECOND], undefined]);
    expect(rows.slice(-2)).toEqual([
      {
        kind: "person",
        words: "and the tests",
        id: sayOf("and the tests"),
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      },
      { kind: "agent", words: "tests pass", ended: { kind: "whole" } },
    ]);
    expect(
      rows
        .filter((row) => row.kind === "switched")
        .map((row) => (row.kind === "switched" ? row.caveats.join(" ") : "")),
    ).toEqual([
      "Claude Code on the provider first's usage is used up, so this conversation moved to Claude Code on the provider second.",
    ]);
  });

  test("a move onto an account whose home holds no sign-in is refused at its launch: that account is marked signed out, the note says to sign in to it again, and the Tendy holds until its own account frees", async () => {
    const daemon = await withProvidersOn(
      (world) => world,
      (program) => program,
      ["first"],
    );
    await writtenAtHome(daemon, "models.autoResume", true);
    for (const name of ["first", "second"])
      await rpc(daemon, "accounts.add", daemon.app, {
        machine: "local",
        program: "stand-in",
        name,
      });
    const tendy = await startBuilder(daemon);
    daemon.program.play([
      {
        kind: "refused",
        refusal: {
          kind: "spent",
          window: WindowName.spelled("five_hour"),
          resets: stampOf(FAKE_START + RESET_MS),
          reason: null,
        },
      },
    ]);
    await rpc(daemon, "tendies.say", daemon.app, {
      tendy,
      words: "build it",
      id: sayOf("build it"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await until(
      () => linesOf(daemon),
      (lines) =>
        lines.some((one) => one.id === tendy && one.state.kind === "held"),
    );
    const holding =
      (await linesOf(daemon)).find((one) => one.id === tendy)?.state ?? null;
    const notes = await until(
      async () =>
        (await rowsOf(daemon, tendy)).flatMap((row) =>
          row.kind === "note" ? [row.words] : [],
        ),
      (rows) => rows.length >= 2,
    );
    const listed = (await accountsOn(daemon, "local")) as readonly {
      readonly accounts: readonly { readonly [key: string]: Json }[];
    }[];
    const second =
      listed
        .flatMap((program) => program.accounts)
        .find((account) => account.name === "second") ?? null;
    const routes = daemon.program
      .launches()
      .map((plan) => routePick(plan.route));
    await daemon.stop();
    expect([routes, holding]).toEqual([
      [FIRST],
      {
        kind: "held",
        until: { kind: "at", at: stampOf(FAKE_START + RESET_MS) },
      },
    ]);
    expect(second).toEqual({
      kind: "home",
      name: "second",
      home: `${daemon.under}/homes/stand-in/second`,
      state: "signedOut",
      spent: { window: "signed_out", until: null, reason: null },
    });
    expect(notes).toEqual([
      "Tend could not move this conversation to Claude Code on the provider second, so it stays where it was: sign in to the provider second again.",
      `No chosen provider can continue this turn. Claude Code on the provider first is limited until ${stampOf(FAKE_START + RESET_MS)}; Claude Code on the provider second is signed out. Tend asks again at ${stampOf(FAKE_START + RESET_MS)}.`,
    ]);
  });

  test("a Tendy whose turn is moved to the next rung reads as working, not idle, while that rung's program starts", async () => {
    const second = Promise.withResolvers<void>();
    const reached = Promise.withResolvers<void>();
    const daemon = await withProvidersOn(
      (world) => world,
      (program) => ({
        ...program,
        launch: async (plan, signal) => {
          if (program.launches().length === 1) {
            reached.resolve();
            await second.promise;
          }
          return program.launch(plan, signal);
        },
      }),
      ["first", "second"],
    );
    const tendy = await startBuilder(daemon);
    daemon.program.play([
      {
        kind: "refused",
        refusal: {
          kind: "spent",
          window: WindowName.spelled("five_hour"),
          resets: stampOf(FAKE_START + RESET_MS),
          reason: null,
        },
      },
    ]);
    daemon.program.play([{ kind: "say", text: "carried on" }]);
    await rpc(daemon, "tendies.say", daemon.app, {
      tendy,
      words: "build it",
      id: sayOf("build it"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await reached.promise;
    const moving =
      (await linesOf(daemon)).find((one) => one.id === tendy)?.state ?? null;
    second.resolve();
    await until(
      () => rowsOf(daemon, tendy),
      (rows) => rows.some((row) => row.kind === "agent"),
    );
    await daemon.stop();
    expect(moving?.kind).toBe("working");
  });

  test("tendies.hosting shows the spent limit where the Tendy moved, and none once the first rung frees", async () => {
    const daemon = await withProviders();
    const tendy = await spentFirst(daemon);
    const moved = (await rpc(daemon, "tendies.hosting", daemon.app, { tendy }))
      .body;
    daemon.clock.advance(RESET_MS);
    await until(
      () => rowsOf(daemon, tendy),
      (rows) =>
        rows.some((row) => row.kind === "switched" && row.why === "freed"),
    );
    const freed = (await rpc(daemon, "tendies.hosting", daemon.app, { tendy }))
      .body;
    await daemon.stop();
    expect([
      (moved as { limit: Json }).limit,
      (freed as { limit: Json }).limit,
    ]).toEqual([
      {
        kind: "spent",
        account: "first",
        limit: "five-hour window",
        frees: stampOf(FAKE_START + RESET_MS),
        reason: null,
        then: { kind: "moved", to: "Claude Code (the program's own choice)" },
      },
      null,
    ]);
  });

  test("a Tendy that moved climbs back when the first rung frees, and its next words are answered there", async () => {
    const daemon = await withProviders();
    const tendy = await spentFirst(daemon);
    daemon.clock.advance(RESET_MS);
    await until(
      () => rowsOf(daemon, tendy),
      (rows) =>
        rows.some((row) => row.kind === "switched" && row.why === "freed"),
    );
    const rows = await answered(
      daemon,
      tendy,
      "and the tests",
      "tests pass on first",
    );
    const routes = daemon.program
      .launches()
      .map((plan) => routePick(plan.route));
    await daemon.stop();
    expect(routes).toEqual([FIRST, SECOND, FIRST]);
    expect(
      rows
        .slice(-3)
        .map((row) => (row.kind === "switched" ? row.caveats.join(" ") : row)),
    ).toEqual([
      "Claude Code on the provider first is free again, so this conversation is back on Claude Code on the provider first.",
      {
        kind: "person",
        words: "and the tests",
        id: sayOf("and the tests"),
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      },
      { kind: "agent", words: "tests pass on first", ended: { kind: "whole" } },
    ]);
  });

  const exhaustProviders = async (daemon: WithProviders, tendy: TendyId) => {
    for (const [window, delay] of [
      ["five_hour", RESET_MS],
      ["budget", RESET_MS * 2],
    ] as const)
      daemon.program.play([
        {
          kind: "refused",
          refusal: {
            kind: "spent",
            window: WindowName.spelled(window),
            resets: stampOf(daemon.clock.now() + delay),
            reason: null,
          },
        },
      ]);
    await rpcAnswer(daemon, "tendies.say", daemon.app, {
      tendy,
      words: "finish the build",
      id: sayOf("finish the build"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await until(
      () => rowsOf(daemon, tendy),
      (rows) =>
        rows.some(
          (row) =>
            row.kind === "note" && row.words.includes("No chosen provider"),
        ),
    );
  };

  const remindersFor = async (daemon: Daemon, tendy: TendyId) =>
    (await rpcAnswer(daemon, "asks.list", daemon.app, {})).filter(
      (ask) => ask.from === tendy && ask.askedBy === "reminder",
    );

  test.each([
    "automatic",
    "accept",
    "accept after reset",
    "decline",
    "stop",
  ] as const)(
    "when every provider reaches its budget, the first one to recover can resume the turn once · %s",
    async (mode) => {
      const daemon = await withProviders();
      try {
        if (mode === "automatic")
          await writtenAtHome(daemon, "models.autoResume", true);
        const tendy = await startBuilder(daemon);
        await exhaustProviders(daemon, tendy);
        const cards = () => remindersFor(daemon, tendy);
        const sent = () =>
          daemon.program
            .deliveries()
            .filter((d) => d.text.endsWith("finish the build"));
        expect(sent()).toHaveLength(2);
        daemon.program.play([{ kind: "say", text: "finished" }]);
        if (mode === "automatic") expect(await cards()).toHaveLength(0);
        else {
          const open = await until(cards, (seen) => seen.length > 0);
          expect(open).toHaveLength(1);
          const ask = open[0]!;
          expect(questionsOf(ask)[0]?.options.map((o) => o.label)).toEqual([
            "Resume automatically",
            "Don’t retry",
          ]);
          if (mode === "accept after reset") {
            daemon.clock.advance(RESET_MS);
            await rpcAnswer(daemon, "tendies.list", daemon.app, {});
            expect(sent()).toHaveLength(2);
          }
          if (mode === "stop")
            await rpcAnswer(daemon, "tendies.stop", daemon.app, { tendy });
          else {
            const label =
              mode === "decline" ? "Don’t retry" : "Resume automatically";
            expect(
              await rpcAnswer(daemon, "asks.answer", daemon.app, {
                ask: ask.id,
                version: ask.version,
                replies: [{ kind: "picked", labels: [label], words: "" }],
              }),
            ).toMatchObject({ ask: ask.id, by: "person" });
          }
          await until(cards, (seen) => seen.length === 0);
        }
        if (mode !== "accept after reset") daemon.clock.advance(RESET_MS);
        const resume = mode !== "decline" && mode !== "stop";
        if (resume) {
          await until(
            () => rowsOf(daemon, tendy),
            (rows) =>
              rows.some(
                (row) => row.kind === "agent" && row.words === "finished",
              ),
          );
          expect(daemon.program.launches().at(-1)?.route.credential).toEqual(
            FIRST.credential,
          );
        }
        daemon.clock.advance(RESET_MS);
        await rpcAnswer(daemon, "tendies.list", daemon.app, {});
        expect(await cards()).toHaveLength(0);
        expect(sent()).toHaveLength(resume ? 3 : 2);
      } finally {
        await daemon.stop();
      }
    },
  );

  test.each(["automatic", "approved", "unanswered", "stopped"] as const)(
    "a budget wait across a daemon restart resumes only with consent · %s",
    async (mode) => {
      let daemon = await withProviders();
      try {
        if (mode === "automatic")
          await writtenAtHome(daemon, "models.autoResume", true);
        const tendy = await startBuilder(daemon);
        await exhaustProviders(daemon, tendy);
        if (mode !== "automatic") {
          const [ask] = await until(
            () => remindersFor(daemon, tendy),
            (cards) => cards.length === 1,
          );
          if (mode !== "unanswered")
            await rpcAnswer(daemon, "asks.answer", daemon.app, {
              ask: ask!.id,
              version: ask!.version,
              replies: [
                { kind: "picked", labels: ["Resume automatically"], words: "" },
              ],
            });
          if (mode === "stopped")
            await rpcAnswer(daemon, "tendies.stop", daemon.app, { tendy });
        }
        daemon = await daemon.restart();
        daemon.program.play([{ kind: "say", text: "finished" }]);
        await until(
          () => remindersFor(daemon, tendy),
          (cards) => cards.length === 0,
        );
        expect(daemon.program.deliveries()).toHaveLength(0);
        daemon.clock.advance(RESET_MS);
        const resume = mode === "approved" || mode === "automatic";
        if (resume) {
          await until(
            () => rowsOf(daemon, tendy),
            (rows) =>
              rows.some(
                (row) => row.kind === "agent" && row.words === "finished",
              ),
          );
          expect(daemon.program.launches().at(-1)?.route.credential).toEqual(
            FIRST.credential,
          );
        }
        daemon.clock.advance(RESET_MS);
        await linesOf(daemon);
        expect(daemon.program.deliveries()).toHaveLength(resume ? 1 : 0);
      } finally {
        await daemon.stop();
      }
    },
  );

  test.each([true, false])(
    "the nearest garden overrides Home's budget setting with %s",
    async (automatic) => {
      const daemon = await withProviders();
      try {
        await writtenAtHome(daemon, "models.autoResume", !automatic);
        const garden = await startBuilder(daemon);
        expect(
          (
            await rpcAnswer(daemon, "settings.write", daemon.app, {
              tendy: garden,
              id: "models.autoResume",
              path: [],
              value: automatic,
            })
          ).kind,
        ).toBe("done");
        const tendy = await startUnder(daemon, "builder", garden);
        await exhaustProviders(daemon, tendy);
        if (automatic) {
          expect(await remindersFor(daemon, tendy)).toHaveLength(0);
          daemon.clock.advance(RESET_MS);
          await until(
            async () => daemon.program.deliveries().length,
            (count) => count === 3,
          );
        } else {
          const [ask] = await until(
            () => remindersFor(daemon, tendy),
            (cards) => cards.length === 1,
          );
          expect(questionsOf(ask!)[0]?.options[0]?.label).toBe(
            "Resume automatically",
          );
          await rpcAnswer(daemon, "asks.dismiss", daemon.app, { ask: ask!.id });
          daemon.clock.advance(RESET_MS * 2);
          await linesOf(daemon);
          expect(daemon.program.deliveries()).toHaveLength(2);
        }
      } finally {
        await daemon.stop();
      }
    },
  );

  const oneLimited = async (daemon: WithProviders, temporary = false) => {
    const tendy = await startBuilder(daemon);
    if (temporary)
      expect(
        await rpcAnswer(daemon, "tendy.pick", daemon.app, {
          tendy,
          change: {
            kind: "select",
            program: "stand-in",
            account: "first",
            model: null,
            effort: null,
            duration: "turn",
          },
        }),
      ).toMatchObject({ kind: "done" });
    else
      daemon.program.play([
        { kind: "refused", refusal: { kind: "spend-limit" } },
      ]);
    daemon.program.play([
      {
        kind: "refused",
        refusal: temporary ? { kind: "spend-limit" } : { kind: "signed-out" },
      },
    ]);
    await rpcAnswer(daemon, "tendies.say", daemon.app, {
      tendy,
      words: "finish",
      id: sayOf("finish"),
      goes: "now",
      files: [],
      pointed: [],
    });
    const [ask] = await until(
      () => remindersFor(daemon, tendy),
      (cards) => cards.length > 0,
    );
    return { tendy, ask: ask! };
  };

  test("a budget refusal before a signed-out fallback still needs consent", async () => {
    const daemon = await withProviders();
    try {
      const { ask } = await oneLimited(daemon);
      expect(questionsOf(ask)[0]?.options[0]?.label).toBe(
        "Resume automatically",
      );
    } finally {
      await daemon.stop();
    }
  });

  test("declining a retry releases the one-turn provider lock", async () => {
    const daemon = await withProviders();
    try {
      const { ask, tendy } = await oneLimited(daemon, true);
      expect(
        await rpcAnswer(daemon, "tendy.options", daemon.app, {
          of: { kind: "tendy", tendy },
        }),
      ).toMatchObject({ done: { options: { temporary: true } } });
      await rpcAnswer(daemon, "asks.answer", daemon.app, {
        ask: ask.id,
        version: ask.version,
        replies: [{ kind: "picked", labels: ["Don’t retry"], words: "" }],
      });
      expect(
        await rpcAnswer(daemon, "tendy.options", daemon.app, {
          of: { kind: "tendy", tendy },
        }),
      ).toMatchObject({
        done: {
          options: {
            temporary: false,
            next: { credential: SECOND.credential },
          },
        },
      });
    } finally {
      await daemon.stop();
    }
  });

  test("the same approved turn keeps its consent and retry count across repeated restarts", async () => {
    let daemon = await withProviders();
    try {
      const { ask, tendy } = await oneLimited(daemon, true);
      await rpcAnswer(daemon, "asks.answer", daemon.app, {
        ask: ask.id,
        version: ask.version,
        replies: [
          { kind: "picked", labels: ["Resume automatically"], words: "" },
        ],
      });
      for (let attempt = 1; attempt <= 4; attempt++) {
        daemon = await daemon.restart();
        daemon.program.play([
          { kind: "refused", refusal: { kind: "spend-limit" } },
        ]);
        daemon.clock.advance(24 * 3_600_000);
        await until(
          () => rowsOf(daemon, tendy),
          (rows) =>
            rows.filter((row) => row.kind === "note").length >= attempt + 2,
        );
        expect(daemon.program.deliveries()).toHaveLength(1);
        expect(await remindersFor(daemon, tendy)).toHaveLength(0);
      }
      daemon = await daemon.restart();
      daemon.clock.advance(24 * 3_600_000);
      await linesOf(daemon);
      expect(daemon.program.deliveries()).toHaveLength(0);
    } finally {
      await daemon.stop();
    }
  });

  test.each([true, false])(
    "a snoozed garden waits until it wakes even when the provider resets first · automatic %s",
    async (automatic) => {
      const daemon = await withProviders();
      try {
        if (automatic) await writtenAtHome(daemon, "models.autoResume", true);
        const tendy = await startBuilder(daemon);
        await exhaustProviders(daemon, tendy);
        const [ask] = automatic
          ? []
          : await until(
              () => remindersFor(daemon, tendy),
              (cards) => cards.length === 1,
            );
        const snooze = (until: Json) =>
          rpcAnswer(daemon, "tendies.snooze", daemon.app, {
            of: tendy,
            until,
            why: "",
          });
        expect((await snooze({ kind: "preset", preset: "inAWeek" })).kind).toBe(
          "done",
        );
        daemon.program.play([{ kind: "say", text: "after waking" }]);
        daemon.clock.advance(RESET_MS * 2);
        if (ask) {
          await rpcAnswer(daemon, "asks.answer", daemon.app, {
            ask: ask.id,
            version: ask.version,
            replies: [
              { kind: "picked", labels: ["Resume automatically"], words: "" },
            ],
          });
        }
        await linesOf(daemon);
        expect(daemon.program.deliveries()).toHaveLength(2);
        expect((await snooze({ kind: "awake" })).kind).toBe("done");
        await until(
          async () => daemon.program.deliveries(),
          (sent) =>
            sent.some(
              (d) =>
                d.text.includes("awake again") &&
                d.text.endsWith("finish the build"),
            ),
        );
        expect(
          daemon.program
            .deliveries()
            .filter((d) => d.text.endsWith("finish the build")),
        ).toHaveLength(3);
      } finally {
        await daemon.stop();
      }
    },
  );

  test("a separate request refused while an approved turn waits needs its own consent", async () => {
    const daemon = await withProviders();
    try {
      const tendy = await startBuilder(daemon);
      await rpcAnswer(daemon, "tendies.pin", daemon.app, {
        tendy,
        on: { kind: "route", route: FIRST },
      });
      daemon.program.play([
        { kind: "refused", refusal: { kind: "spend-limit" } },
      ]);
      await rpcAnswer(daemon, "tendies.say", daemon.app, {
        tendy,
        words: "original",
        id: sayOf("original"),
        goes: "now",
        files: [],
        pointed: [],
      });
      const [ask] = await until(
        () => remindersFor(daemon, tendy),
        (cards) => cards.length === 1,
      );
      await rpcAnswer(daemon, "asks.answer", daemon.app, {
        ask: ask!.id,
        version: ask!.version,
        replies: [
          { kind: "picked", labels: ["Resume automatically"], words: "" },
        ],
      });
      daemon.program.play([
        { kind: "refused", refusal: { kind: "spend-limit" } },
      ]);
      const words = "another request";
      await rpcAnswer(daemon, "tendies.say", daemon.app, {
        tendy,
        words,
        id: sayOf(words),
        goes: "now",
        files: [],
        pointed: [],
      });
      daemon.clock.advance(3_600_000);
      const [next] = await until(
        () => remindersFor(daemon, tendy),
        (open) => open.length > 0,
      );
      expect(next!.id).not.toBe(ask!.id);
      expect(questionsOf(next!)[0]?.options[0]?.label).toBe(
        "Resume automatically",
      );
      daemon.program.play([{ kind: "say", text: "finished the original" }]);
      await rpcAnswer(daemon, "asks.answer", daemon.app, {
        ask: next!.id,
        version: next!.version,
        replies: [{ kind: "picked", labels: ["Don’t retry"], words: "" }],
      });
      daemon.clock.advance(3_600_000 * 2);
      await until(
        async () => daemon.program.deliveries().map((d) => d.text),
        (sent) => sent.length >= 3,
      );
      expect(daemon.program.deliveries().map((d) => d.text)).toEqual([
        "original",
        words,
        "original",
      ]);
      expect(
        daemon.program.deliveries().filter((d) => d.text.includes(words)),
      ).toHaveLength(1);
    } finally {
      await daemon.stop();
    }
  });

  test("Stop withdraws a budget retry even if the program was busy when it resumed", async () => {
    let attempts = 0;
    let busy = true;
    const daemon = await withProvidersOn(
      (world) => world,
      (program) => ({
        ...program,
        launch: async (plan, signal) => {
          const launched = await program.launch(plan, signal);
          if (launched.kind !== "running") return launched;
          return {
            ...launched,
            running: {
              ...launched.running,
              deliver: async (delivery) => {
                if (delivery.text.endsWith("finish") && ++attempts > 1 && busy)
                  return { kind: "busy" };
                return launched.running.deliver(delivery);
              },
            },
          };
        },
      }),
      ["first", "second"],
    );
    try {
      const { ask, tendy } = await oneLimited(daemon, true);
      await rpcAnswer(daemon, "asks.answer", daemon.app, {
        ask: ask.id,
        version: ask.version,
        replies: [
          { kind: "picked", labels: ["Resume automatically"], words: "" },
        ],
      });
      daemon.clock.advance(3_600_000);
      await until(
        async () => attempts,
        (count) => count > 1,
      );
      await rpcAnswer(daemon, "tendies.stop", daemon.app, { tendy });
      busy = false;
      await answered(daemon, tendy, "fresh", "new answer");
      expect(daemon.program.deliveries().map((d) => d.text)).toEqual([
        "finish",
        "fresh",
      ]);
    } finally {
      await daemon.stop();
    }
  });

  test("an approved spend limit with no reported reset uses increasing waits and the next turn asks again", async () => {
    const daemon = await withProviders();
    try {
      const tendy = await startBuilder(daemon);
      await rpcAnswer(daemon, "tendies.pin", daemon.app, {
        tendy,
        on: { kind: "route", route: FIRST },
      });
      const say = (words: string) =>
        rpcAnswer(daemon, "tendies.say", daemon.app, {
          tendy,
          words,
          id: sayOf(words),
          goes: "now",
          files: [],
          pointed: [],
        });
      const refuse = () =>
        daemon.program.play([
          { kind: "refused", refusal: { kind: "spend-limit" } },
        ]);
      refuse();
      refuse();
      daemon.program.play([{ kind: "say", text: "finished" }]);
      await say("do it");
      const cards = () => remindersFor(daemon, tendy);
      const [card] = await until(cards, (seen) => seen.length === 1);
      await rpcAnswer(daemon, "asks.answer", daemon.app, {
        ask: card!.id,
        version: card!.version,
        replies: [
          { kind: "picked", labels: ["Resume automatically"], words: "" },
        ],
      });
      const hour = 3_600_000;
      daemon.clock.advance(hour);
      await until(
        () => linesOf(daemon),
        (lines) =>
          daemon.program.deliveries().length === 2 &&
          lines.some((line) => line.id === tendy && line.state.kind === "held"),
      );
      expect(await cards()).toEqual([]);
      daemon.clock.advance(hour);
      await linesOf(daemon);
      expect(daemon.program.deliveries()).toHaveLength(2);
      daemon.clock.advance(hour);
      await until(
        () => rowsOf(daemon, tendy),
        (rows) => rows.some((row) => row.kind === "agent"),
      );
      expect(daemon.program.deliveries().map((d) => d.text)).toEqual([
        "do it",
        "do it",
        "do it",
      ]);
      refuse();
      await say("do more");
      const [another] = await until(cards, (seen) => seen.length === 1);
      expect(another!.id).not.toEqual(card!.id);
    } finally {
      await daemon.stop();
    }
  });

  test("a Tendy locked to one provider waits for it: spent there it holds, launches nothing new, and is asked again on the same rung at the reset", async () => {
    const daemon = await withProviders();
    await writtenAtHome(daemon, "models.autoResume", true);
    const tendy = await startBuilder(daemon);
    const pinned = await rpc(daemon, "tendies.pin", daemon.app, {
      tendy,
      on: { kind: "route", route: FIRST },
    });
    daemon.program.play([
      {
        kind: "refused",
        refusal: {
          kind: "spent",
          window: WindowName.spelled("five_hour"),
          resets: stampOf(FAKE_START + RESET_MS),
          reason: null,
        },
      },
    ]);
    await rpc(daemon, "tendies.say", daemon.app, {
      tendy,
      words: "build it",
      id: sayOf("build it"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await until(
      () => rowsOf(daemon, tendy),
      (rows) => rows.some((row) => row.kind === "person"),
    );
    await until(
      () => linesOf(daemon),
      (lines) =>
        lines.some((one) => one.id === tendy && one.state.kind === "held"),
    );
    const held = [
      daemon.program.launches().length,
      daemon.program.deliveries().length,
    ];
    const holding = (
      (await rpc(daemon, "tendies.hosting", daemon.app, { tendy })).body as {
        limit: Json;
      }
    ).limit;
    daemon.program.play([{ kind: "say", text: "after the reset" }]);
    daemon.clock.advance(RESET_MS);
    const rows = await until(
      () => rowsOf(daemon, tendy),
      (seen) => seen.some((row) => row.kind === "agent"),
    );
    const unpinned = await rpc(daemon, "tendies.unpin", daemon.app, { tendy });
    const routes = daemon.program
      .launches()
      .map((plan) => routePick(plan.route));
    await daemon.stop();
    expect([(pinned.body as { kind: string }).kind, held, routes]).toEqual([
      "done",
      [1, 1],
      [FIRST],
    ]);
    expect(holding).toEqual({
      kind: "spent",
      account: "first",
      limit: "five-hour window",
      frees: stampOf(FAKE_START + RESET_MS),
      reason: null,
      then: {
        kind: "held",
        until: { kind: "at", at: stampOf(FAKE_START + RESET_MS) },
      },
    });
    expect([
      rows.at(-1),
      daemon.program.deliveries().map((one) => one.text),
      unpinned.body,
    ]).toEqual([
      { kind: "agent", words: "after the reset", ended: { kind: "whole" } },
      ["build it", "build it"],
      { kind: "done", done: { unpinned: "provider", by: { kind: "person" } } },
    ]);
  });

  test("a Tendy held until its only account is signed in takes its turn once that account is signed in from Settings, and nobody speaks to it", async () => {
    const daemon = await signingWithProviders();
    const added = (
      await rpc(daemon, "accounts.add", daemon.app, {
        machine: "local",
        program: "stand-in",
        name: "first",
      })
    ).body;
    const tendy = await startBuilder(daemon);
    await rpc(daemon, "tendies.pin", daemon.app, {
      tendy,
      on: { kind: "route", route: FIRST },
    });
    daemon.program.play([{ kind: "refused", refusal: { kind: "signed-out" } }]);
    await rpc(daemon, "tendies.say", daemon.app, {
      tendy,
      words: "build it",
      id: sayOf("build it"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await until(
      () => linesOf(daemon),
      (lines) =>
        lines.some((one) => one.id === tendy && one.state.kind === "held"),
    );
    const holding =
      (await linesOf(daemon)).find((one) => one.id === tendy)?.state ?? null;
    daemon.program.play([{ kind: "say", text: "after the sign-in" }]);
    const begun = (
      await rpc(daemon, "accounts.signIn.begin", daemon.app, {
        machine: "local",
        program: "stand-in",
        account: { kind: "home", name: "first" },
      })
    ).body as { key: string };
    const done = (
      await rpc(daemon, "accounts.signIn.complete", daemon.app, {
        machine: "local",
        key: begun.key,
        code: "good-code",
      })
    ).body;
    const rows = await until(
      () => rowsOf(daemon, tendy),
      (seen) => seen.some((row) => row.kind === "agent"),
    );
    const routes = daemon.program
      .launches()
      .map((plan) => routePick(plan.route));
    await daemon.stop();
    expect([added, holding, done, routes]).toEqual([
      { kind: "done", done: { added: "first", program: "stand-in" } },
      { kind: "held", until: { kind: "signIn", account: "first" } },
      { step: 2, status: { kind: "signedIn" } },
      [FIRST],
    ]);
    expect([
      rows.at(-1),
      daemon.program.deliveries().map((one) => one.text),
    ]).toEqual([
      { kind: "agent", words: "after the sign-in", ended: { kind: "whole" } },
      ["build it", "build it"],
    ]);
  });

  const heldWithWords = async (daemon: WithProviders): Promise<TendyId> => {
    await rpc(daemon, "accounts.add", daemon.app, {
      machine: "local",
      program: "stand-in",
      name: "first",
    });
    const tendy = await startBuilder(daemon);
    await rpc(daemon, "tendies.pin", daemon.app, {
      tendy,
      on: { kind: "route", route: FIRST },
    });
    daemon.program.play([{ kind: "refused", refusal: { kind: "signed-out" } }]);
    await rpc(daemon, "tendies.say", daemon.app, {
      tendy,
      words: "build it",
      id: sayOf("build it"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await until(
      () => linesOf(daemon),
      (lines) =>
        lines.some((one) => one.id === tendy && one.state.kind === "held"),
    );
    await rpc(daemon, "tendies.say", daemon.app, {
      tendy,
      words: "and the tests",
      id: sayOf("and the tests"),
      goes: "now",
      files: [],
      pointed: [],
    });
    return tendy;
  };

  test("removing a locked account keeps the words held until an explicit reset", async () => {
    const daemon = await signingWithProviders();
    const tendy = await heldWithWords(daemon);
    daemon.program.play([{ kind: "say", text: "on it" }]);
    daemon.program.play([{ kind: "say", text: "built it" }]);
    const removed = (
      await rpc(daemon, "accounts.remove", daemon.app, {
        machine: "local",
        program: "stand-in",
        name: "first",
      })
    ).body;
    expect(daemon.program.deliveries().map((d) => d.text)).toEqual([
      "build it",
    ]);
    expect(
      (await rpcAnswer(daemon, "tendies.unpin", daemon.app, { tendy })).kind,
    ).toBe("done");
    const rows = await until(
      () => rowsOf(daemon, tendy),
      (seen) => seen.filter((row) => row.kind === "agent").length === 2,
    );
    await daemon.stop();
    expect([
      removed,
      daemon.program
        .deliveries()
        .map((one) =>
          one.text.split("----- End of the history from Tend -----\n\n").at(-1),
        ),
      rows.flatMap((row) => (row.kind === "agent" ? [row.words] : [])),
    ]).toEqual([
      { kind: "done", done: { removed: "first", program: "stand-in" } },
      ["build it", "and the tests", "build it"],
      ["on it", "built it"],
    ]);
  });

  test("words held for a sign-in across a restart of the daemon are held again for that sign-in at the start, and go out once on that account when it is signed in", async () => {
    const daemon = await signingWithProviders();
    const tendy = await heldWithWords(daemon);
    const restarted = await daemon.restart();
    restarted.program.play([{ kind: "say", text: "after the sign-in" }]);
    const lines = await until(
      () => linesOf(restarted),
      (seen) =>
        seen.some((one) => one.id === tendy && one.state.kind === "held"),
    );
    const holding = lines.find((one) => one.id === tendy)?.state ?? null;
    const begun = (
      await rpc(restarted, "accounts.signIn.begin", restarted.app, {
        machine: "local",
        program: "stand-in",
        account: { kind: "home", name: "first" },
      })
    ).body as { key: string };
    await rpc(restarted, "accounts.signIn.complete", restarted.app, {
      machine: "local",
      key: begun.key,
      code: "good-code",
    });
    const rows = await until(
      () => rowsOf(restarted, tendy),
      (seen) => seen.some((row) => row.kind === "agent"),
    );
    await restarted.stop();
    expect([
      holding,
      restarted.program.deliveries().map((one) => one.text),
      rows.at(-1),
    ]).toEqual([
      { kind: "held", until: { kind: "signIn", account: "first" } },
      ["and the tests"],
      { kind: "agent", words: "after the sign-in", ended: { kind: "whole" } },
    ]);
  });

  test("a Tendy the person stopped stays stopped at a start: of two whose words wait on a signed-out account, only the one not stopped is woken and held", async () => {
    const daemon = await signingWithProviders();
    const going = await heldWithWords(daemon);
    const goingToken = tendyToken(daemon, daemon.program.launches().length - 1);
    const stopped = await heldWithWords(daemon);
    await rpc(daemon, "tendies.stop", daemon.app, { tendy: stopped });
    const mailed = await rpcAnswer(daemon, "tools.call", goingToken, {
      call: "crew.mail",
      input: { to: stopped, body: "review my PR" },
    });
    const restarted = await daemon.restart();
    const lines = await until(
      () => linesOf(restarted),
      (seen) =>
        seen.some((one) => one.id === going && one.state.kind === "held"),
    );
    await restarted.stop();
    expect([
      mailed.kind,
      lines.find((one) => one.id === going)?.state,
      lines.find((one) => one.id === stopped)?.state.kind,
      restarted.program.launches().length,
      restarted.program.deliveries().length,
    ]).toEqual([
      "queued",
      { kind: "held", until: { kind: "signIn", account: "first" } },
      "idle",
      1,
      0,
    ]);
  });
});

describe("a start is pinned to nothing: the person chooses the programs and presets", () => {
  const unprogrammed = async (): Promise<Daemon> => {
    const under = await scratch();
    const world = helperStandIn(realWorld());
    const runtime = createDaemonRuntime();
    const program = fakeProgram(
      "claude-code",
      ProgramName.spelled("stand-in"),
      NONE,
      world,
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
        home: await scratch(),
        models: NO_MODEL_SETTINGS,
        secrets: fakeSecretStore(),
        sdk: ROOT,
        buildId: BUILD,
        builtFrom: BUILT_FROM,
        diagnostics: diagnosed(world).diagnostics,
      }),
    );
    const daemon: Daemon = {
      under,
      socket: composed.socket,
      app: new TextDecoder().decode(
        await world.files.read(composed.credential),
      ),
      program,
      stop: () => runtime.dispose(),
    };
    await homeStarted(daemon, "local");
    await chosen(daemon, await homeOf(daemon), "yolo");
    return daemon;
  };

  const write = async (
    daemon: Daemon,
    id: string,
    value: Json,
  ): Promise<readonly string[]> => {
    const body = (
      await rpc(daemon, "settings.write", daemon.app, {
        tendy: await homeOf(daemon),
        id,
        path: [],
        value,
      })
    ).body;
    return kindOfBody(body) === "done"
      ? ["done"]
      : [kindOfBody(body), whyOfBody(body)];
  };

  test("with nothing listed a start is refused in words that say what to choose, Home's Tendy rests and answers in them, and once both are written the start is accepted with no restart", async () => {
    const daemon = await unprogrammed();
    const home = await homeOf(daemon);
    const refused = (
      await rpc(daemon, "tendies.start", daemon.app, {
        name: null,
        role: "builder",
        parent: home,
        brief: "",
        machine: "local",
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      })
    ).body;
    const toHome = (
      await rpc(daemon, "tendies.say", daemon.app, {
        tendy: home,
        words: "hello",
        id: sayOf("hello"),
        goes: "now",
        files: [],
        pointed: [],
      })
    ).body;
    const hosting = (
      await rpc(daemon, "tendies.hosting", daemon.app, { tendy: home })
    ).body as { readonly alive: boolean; readonly runsOn: Json };
    const launchedBefore = daemon.program.launches().length;
    await programmed(daemon);
    const tendy = await startBuilder(daemon);
    const routes = daemon.program.launches().map((plan) => plan.route);
    await daemon.stop();
    expect([
      kindOfBody(refused),
      whyOfBody(refused),
      kindOfBody(toHome),
      whyOfBody(toHome),
      hosting.alive,
      hosting.runsOn,
      launchedBefore,
    ]).toEqual([
      "refused invalid",
      NO_PROGRAM_CHOSEN,
      "refused unreachable",
      NO_PROGRAM_CHOSEN,
      false,
      null,
      0,
    ]);
    expect([typeof tendy, routes]).toEqual([
      "string",
      [
        {
          program: ProgramName.spelled("stand-in"),
          credential: { kind: "own" },
          model: null,
          effort: null,
        },
      ],
    ]);
  });

  test("programs refuses where typed: a value that is not a list, an entry that does not read, an unknown kind naming the kinds there are, a path that is not absolute, two entries with one name, and a key no entry takes", async () => {
    const daemon = await unprogrammed();
    const entry = {
      name: "mine",
      kind: "claude-code",
      machine: "local",
      executable: "/bin/mine",
      on: true,
    };
    const answers = [
      await write(daemon, "programs", "claude"),
      await write(daemon, "programs", [{ ...entry, on: "yes" }]),
      await write(daemon, "programs", [{ ...entry, kind: "made-up" }]),
      await write(daemon, "programs", [{ ...entry, executable: "bin/mine" }]),
      await write(daemon, "programs", [entry, { ...entry, kind: "pi" }]),
      await write(daemon, "programs", [
        { ...entry, kind: "pi", passes: ["PATH"] },
      ]),
      await write(daemon, "programs", [
        entry,
        { ...entry, name: "theirs", machine: "devbox" },
      ]),
    ];
    await daemon.stop();
    expect(answers.map((one) => one.join(": "))).toEqual([
      "refused invalid: Programs cannot take that value: its list field cannot write it.",
      "refused invalid: Programs cannot take that value: item 1's Turned on: its toggle field cannot write it.",
      'refused invalid: Programs cannot take that value: program 1 is of the kind "made-up", and Tend has an adapter for claude-code, pi, opencode and antigravity only.',
      "refused invalid: Programs cannot take that value: item 1's Path: a program's path is named from the root, like /usr/local/bin/pi, and bin/mine does not start at /.",
      "refused invalid: Programs cannot take that value: two programs are named mine: give each its own name.",
      'refused invalid: Programs cannot take that value: program 1 does not read: value carries an unknown key "passes".',
      "done",
    ]);
  });

  test("the daemon refuses malformed defaults, duplicate scopes and obsolete order settings", async () => {
    const daemon = await unprogrammed();
    try {
      const preset = { role: null, model: "gpt-5.4", effort: null, lock: null };
      for (const value of [
        [preset, preset],
        [{ ...preset, model: null, effort: "high" }],
        "bad",
      ])
        expect((await write(daemon, "models.defaults", value))[0]).toBe(
          "refused invalid",
        );
      const subscriptionsFirst = [{ ...preset, model: null }];
      expect(
        (await write(daemon, "models.defaults", subscriptionsFirst))[0],
      ).toBe("done");
      expect((await write(daemon, "models.ladders", []))[0]).toBe(
        "refused invalid",
      );
    } finally {
      await daemon.stop();
    }
  });
});

describe("what may be picked is read from the daemon that would run the Tendy", () => {
  const OFFER = {
    id: ModelId.spelled("opus-x"),
    name: "Opus X",
    efforts: [Effort.spelled("high")],
    defaultEffort: Effort.spelled("high"),
    preferred: true,
    ...UNSAID,
  };
  const LISTED = { kind: "listed", models: [OFFER] } as const;
  const picksOf = async (daemon: Daemon, input: Json) =>
    await rpc(daemon, "tendies.picks", daemon.app, input);
  const picksIn = (seen: { readonly body: Json }): Pickable =>
    decoded(ANSWERS["tendies.picks"].answer, seen.body);
  const modelsOf = (picks: Pickable): readonly (readonly [string, Json])[] =>
    picks.entries.map((one) => [one.name, one.models?.listed?.models ?? null]);

  type CodeAt = {
    readonly folder: string;
    readonly build: (under: string) => Build;
  };
  const ACCEPTED: CodeAt = { folder: ACCEPTANCE, build: () => imported };
  const askingCode = async (): Promise<CodeAt> => {
    const folder = await scratch();
    await cp(ACCEPTANCE, folder, { recursive: true });
    const gardener = await readFile(`${folder}/roles/gardener.ts`, "utf8");
    await writeFile(
      `${folder}/roles/gardener.ts`,
      gardener.replace(`"pantry.take"`, `"pantry.take", "models.askAgain"`),
    );
    return { folder, build: (under) => realBuild(`${under}/builds`, SDK) };
  };

  const offered = async (
    models: ModelSettings,
    code: CodeAt,
  ): Promise<Daemon> => {
    const under = await scratch();
    const world = helperStandIn(realWorld());
    const runtime = createDaemonRuntime();
    const program = fakeProgram(
      "claude-code",
      ProgramName.spelled("stand-in"),
      NONE,
      world,
    );
    const composed = running(
      await compose({
        world,
        mcpSecretCarrier: fetchOver(world.http),
        runtime,
        adapters: fakeAdapters(() => program),
        helper: HELPER,
        isolate: ISOLATE,
        build: code.build(under),
        report: () => {},
        repo: fakeRepo(),
        worktrees: `${under}/worktrees`,
        holder: HOLDER,
        machine: UNTOLD,
        under,
        code: code.folder,
        home: await scratch(),
        models,
        secrets: fakeSecretStore(),
        sdk: ROOT,
        buildId: BUILD,
        builtFrom: BUILT_FROM,
        diagnostics: diagnosed(world).diagnostics,
      }),
    );
    const daemon: Daemon = {
      under,
      socket: composed.socket,
      app: new TextDecoder().decode(
        await world.files.read(composed.credential),
      ),
      program,
      stop: () => runtime.dispose(),
    };
    program.offer(LISTED);
    return yolo(daemon);
  };

  test("for a Tendy and for a start in its garden on this machine, it lists the garden's entries for this machine with what each last said it offers", async () => {
    const daemon = await offered(NO_MODEL_SETTINGS, ACCEPTED);
    const home = await homeOf(daemon);
    const tendy = await startBuilder(daemon);
    const forTendy = picksIn(
      await until(
        () => picksOf(daemon, { kind: "tendy", tendy }),
        (seen) => modelsOf(picksIn(seen))[0]?.[1] !== null,
      ),
    );
    const forStart = (
      await picksOf(daemon, {
        kind: "start",
        parent: home,
        role: "builder",
        machine: "local",
      })
    ).body;
    const refused = [
      await picksOf(daemon, { kind: "tendy", tendy: "t-nobody" }),
      await picksOf(daemon, {
        kind: "start",
        parent: home,
        role: "nobody",
        machine: "local",
      }),
    ];
    await daemon.stop();
    expect([
      forTendy.entries.map((one) => [one.name, one.kind, one.on]),
      modelsOf(forTendy),
    ]).toEqual([[["stand-in", "claude-code", true]], [["stand-in", [OFFER]]]]);
    expect(forStart).toEqual(forTendy);
    expect(
      refused.map((one) => [
        one.status,
        (one.body as { error: { kind: string } }).error.kind,
      ]),
    ).toEqual([
      [404, "unknown"],
      [404, "unknown"],
    ]);
  });

  test("for a garden's settings, with no role, it lists the garden's entries for the machine named; a garden read for another machine is refused here", async () => {
    const fenced: ModelSettings = {
      ...NO_MODEL_SETTINGS,
      fenceOf: () => ({ programs: [], kinds: [], denyProviders: [] }),
    };
    const daemon = await offered(fenced, ACCEPTED);
    const home = await homeOf(daemon);
    const forGarden = picksIn(
      await until(
        () =>
          picksOf(daemon, { kind: "garden", garden: home, machine: "local" }),
        (seen) => modelsOf(picksIn(seen))[0]?.[1] !== null,
      ),
    );
    const forStart = picksIn(
      await picksOf(daemon, {
        kind: "start",
        parent: home,
        role: "builder",
        machine: "local",
      }),
    );
    const elsewhere = await picksOf(daemon, {
      kind: "garden",
      garden: home,
      machine: "nowhere",
    });
    await daemon.stop();
    expect([
      forGarden.entries.map((one) => [one.name, one.kind, one.on]),
      modelsOf(forGarden),
    ]).toEqual([[["stand-in", "claude-code", true]], [["stand-in", [OFFER]]]]);
    expect(forStart.entries).toEqual(forGarden.entries);
    expect(elsewhere.status).not.toBe(200);
  });

  test("asked through Home, the read for a Tendy on devbox and for a start on devbox is answered by devbox, with devbox's entries; a program Home lists for devbox afterwards is asked for its models as soon as devbox reads the change", async () => {
    const pair = await linkedPair("yolo");
    const home = await homeOf(pair.home);
    const far = await startOn(pair.home, home, "devbox", "yolo");
    const forStart = {
      kind: "start",
      parent: home,
      role: "builder",
      machine: "devbox",
    };
    const before = picksIn(
      await until(
        () => picksOf(pair.home, forStart),
        (seen) =>
          seen.status !== 200 || picksIn(seen).entries[0]?.models !== null,
      ),
    );
    pair.far().program.offer(LISTED);
    const spare = {
      name: "spare",
      kind: "claude-code",
      machine: "devbox",
      executable: "/programs/spare",
      on: true,
    };
    const written = await rpc(pair.home, "settings.write", pair.home.app, {
      tendy: home,
      id: "programs",
      path: [],
      value: [...(STAND_IN_PROGRAMS as readonly Json[]), spare],
    });
    const after = picksIn(
      await until(
        () => picksOf(pair.home, forStart),
        (seen) =>
          modelsOf(picksIn(seen)).some(
            ([name, models]) => name === "spare" && models !== null,
          ),
      ),
    );
    const forTendy = (await picksOf(pair.home, { kind: "tendy", tendy: far }))
      .body;
    const onDevbox = (await picksOf(pair.far(), { kind: "tendy", tendy: far }))
      .body;
    const gardenOnDevbox = (
      await picksOf(pair.home, {
        kind: "garden",
        garden: home,
        machine: "devbox",
      })
    ).body;
    await pair.stop();
    expect([
      kindOfBody(written.body),
      before.entries.map((one) => one.name),
    ]).toEqual(["done", [ProgramName.spelled("stand-in-devbox")]]);
    expect(modelsOf(after)).toEqual([
      ["stand-in-devbox", [expect.objectContaining({ id: "default" })]],
      ["spare", [OFFER]],
    ]);
    expect([forTendy, onDevbox, gardenOnDevbox]).toEqual([after, after, after]);
  });

  test("a program is asked for its models again at once, by the page and by a Tendy alike, and the next read lists what it offers now; a program that cannot list them, and one the garden does not run here, are refused with why", async () => {
    const SMALL = { ...OFFER, id: ModelId.spelled("small-x"), name: "Small X" };
    const daemon = await offered(NO_MODEL_SETTINGS, await askingCode());
    const home = await homeOf(daemon);
    const tendy = await startUnder(daemon, "gardener", home);
    const forTendy = { kind: "tendy", tendy };
    const again = async (
      credential: string,
      procedure: "models.askAgain" | "tools.call",
      input: Json,
    ) => (await rpc(daemon, procedure, credential, input)).body;
    await until(
      () => picksOf(daemon, forTendy),
      (seen) => modelsOf(picksIn(seen))[0]?.[1] !== null,
    );
    daemon.program.offer({ kind: "listed", models: [SMALL] });
    const byPage = await again(daemon.app, "models.askAgain", {
      of: forTendy,
      program: "stand-in",
    });
    const afterPage = modelsOf(picksIn(await picksOf(daemon, forTendy)));
    daemon.program.offer({ kind: "listed", models: [OFFER, SMALL] });
    const byTendy = await again(tendyToken(daemon, 0), "tools.call", {
      call: "models.askAgain",
      input: { machine: "local", garden: home, program: "stand-in" },
    });
    const afterTendy = modelsOf(picksIn(await picksOf(daemon, forTendy)));
    daemon.program.offer({
      kind: "unavailable",
      why: "The program could not list its models.",
    });
    const silent = await again(daemon.app, "models.askAgain", {
      of: forTendy,
      program: "stand-in",
    });
    const kept = modelsOf(picksIn(await picksOf(daemon, forTendy)));
    const unknown = await again(daemon.app, "models.askAgain", {
      of: { kind: "garden", garden: home, machine: "local" },
      program: "nobody",
    });
    const elsewhere = await rpc(daemon, "models.askAgain", daemon.app, {
      of: { kind: "garden", garden: home, machine: "nowhere" },
      program: "stand-in",
    });
    await daemon.stop();
    expect([byPage, afterPage]).toEqual([
      done("models", ["small-x"]),
      [["stand-in", [SMALL]]],
    ]);
    expect([byTendy, afterTendy]).toEqual([
      done("models", ["opus-x", "small-x"]),
      [["stand-in", [OFFER, SMALL]]],
    ]);
    expect([silent, kept]).toEqual([
      refused("unreachable", "The program could not list its models."),
      [["stand-in", [OFFER, SMALL]]],
    ]);
    expect(unknown).toEqual(
      refused("invalid", "this machine runs no program nobody for this garden"),
    );
    expect(
      elsewhere.status === 200 && kindOfBody(elsewhere.body) === "done",
    ).toBe(false);
  });

  test("asked through Home for a program on devbox, devbox asks it again at once and Home's next read lists what it offers now", async () => {
    const pair = await linkedPair("yolo");
    const home = await homeOf(pair.home);
    const forStart = {
      kind: "start",
      parent: home,
      role: "builder",
      machine: "devbox",
    };
    const before = picksIn(
      await until(
        () => picksOf(pair.home, forStart),
        (seen) =>
          seen.status !== 200 || picksIn(seen).entries[0]?.models !== null,
      ),
    );
    pair.far().program.offer(LISTED);
    const again = (
      await rpc(pair.home, "models.askAgain", pair.home.app, {
        of: forStart,
        program: "stand-in-devbox",
      })
    ).body;
    const after = picksIn(await picksOf(pair.home, forStart));
    await pair.stop();
    expect([modelsOf(before), again, modelsOf(after)]).toEqual([
      [["stand-in-devbox", [expect.objectContaining({ id: "default" })]]],
      done("models", ["opus-x"]),
      [["stand-in-devbox", [OFFER]]],
    ]);
  });

  test("a start on an unavailable provider names the model as the program on this machine lists it, and says to tick it on the card of that program", async () => {
    const daemon = await offered(NO_MODEL_SETTINGS, ACCEPTED);
    const home = await homeOf(daemon);
    await until(
      () => picksOf(daemon, { kind: "garden", garden: home, machine: "local" }),
      (seen) => modelsOf(picksIn(seen))[0]?.[1] !== null,
    );
    const written = await rpc(daemon, "settings.write", daemon.app, {
      tendy: home,
      id: "models.defaults",
      path: [],
      value: [
        { role: "builder", model: "missing-4-6", effort: null, lock: null },
      ],
    });
    const start = await rpc(daemon, "tendies.start", daemon.app, {
      name: null,
      role: "builder",
      parent: home,
      brief: "",
      machine: "local",
      route: null,
      works: { kind: "garden" },
      once: null,
      reads: { kind: "tip" },
      tells: "nobody",
      reach: "all",
    });
    await daemon.stop();
    expect([
      kindOfBody(written.body),
      (start.body as { refusal: { why: string } }).refusal.why,
    ]).toEqual(["done", expect.stringContaining("missing-4-6")]);
  });
});

describe("appearance is a setting of the machine whose daemon the page talks to", () => {
  type Listed = readonly {
    readonly setting: { readonly id: string; readonly value: Json };
    readonly from: { readonly kind: string };
  }[];
  const appearanceIn = (body: unknown) =>
    (body as Listed)
      .filter((one) => one.setting.id === "appearance")
      .map((one) => [one.setting.value, one.from.kind]);

  test("it is System until chosen, is chosen among Light, Dark and System under This machine, and is never a garden's", async () => {
    const daemon = await posted(POST_TOOL);
    const home = await homeOf(daemon);
    const before = appearanceIn(
      (await rpc(daemon, "settings.listHere", daemon.app, {})).body,
    );
    const chose = await rpc(daemon, "settings.writeHere", daemon.app, {
      id: "appearance",
      path: [],
      value: "dark",
    });
    const odd = await rpc(daemon, "settings.writeHere", daemon.app, {
      id: "appearance",
      path: [],
      value: "sepia",
    });
    const inGarden = await rpc(daemon, "settings.write", daemon.app, {
      tendy: home,
      id: "appearance",
      path: [],
      value: "light",
    });
    const after = appearanceIn(
      (await rpc(daemon, "settings.listHere", daemon.app, {})).body,
    );
    const homeLists = appearanceIn(
      (await rpc(daemon, "settings.list", daemon.app, {})).body,
    );
    await daemon.stop();
    expect([
      before,
      kindOfBody(chose.body),
      kindOfBody(odd.body),
      kindOfBody(inGarden.body),
      after,
      homeLists,
    ]).toEqual([
      [["system", "default"]],
      "done",
      "refused invalid",
      "refused invalid",
      [["dark", "machine"]],
      [],
    ]);
  });

  test("the data stream carries this machine's appearance, and a held stream is sent the change when it is chosen, with no new request", async () => {
    const daemon = await posted(POST_TOOL);
    const stream = await dataLines(daemon);
    const next = async (): Promise<Json> =>
      JSON.parse(await stream.next()) as Json;
    const whole = (await next()) as {
      readonly data: {
        readonly appearances: Json;
        readonly machines: readonly {
          readonly kind: string;
          readonly machine: string;
        }[];
      };
    };
    const here = whole.data.machines.find(
      (one) => one.kind === "here",
    )!.machine;
    await rpc(daemon, "settings.writeHere", daemon.app, {
      id: "appearance",
      path: [],
      value: "dark",
    });
    const changed = (await next()) as {
      readonly parts: readonly { readonly part: string }[];
    };
    await stream.close();
    await daemon.stop();
    expect([
      whole.data.appearances,
      changed.parts.filter((one) => one.part === "appearances"),
    ]).toEqual([
      [{ machine: here, appearance: "system" }],
      [
        {
          part: "appearances",
          length: 1,
          items: [{ at: 0, item: { machine: here, appearance: "dark" } }],
        },
      ],
    ]);
  });
});

describe("Home's Tendy over other windows is a setting of the machine whose daemon the page talks to", () => {
  type Listed = readonly {
    readonly setting: { readonly id: string; readonly value: Json };
    readonly from: { readonly kind: string };
  }[];
  const overlayIn = (body: unknown) =>
    (body as Listed)
      .filter((one) => one.setting.id.startsWith("overlay."))
      .map((one) => [one.setting.id, one.setting.value, one.from.kind]);

  test("it is off with Control, Option and Space until changed, takes only on or off and a combination with a modifier that is not the Mac's own, and is never a garden's; watching and listening start off, with hey Tendy and 30 minutes, and refuse no wake words or a limit under a minute", async () => {
    const daemon = await posted(POST_TOOL);
    const home = await homeOf(daemon);
    const before = overlayIn(
      (await rpc(daemon, "settings.listHere", daemon.app, {})).body,
    );
    const written = await Promise.all([
      rpc(daemon, "settings.writeHere", daemon.app, {
        id: "overlay.on",
        path: [],
        value: "on",
      }),
      rpc(daemon, "settings.writeHere", daemon.app, {
        id: "overlay.keys",
        path: [],
        value: "Command+Shift+KeyK",
      }),
      rpc(daemon, "settings.writeHere", daemon.app, {
        id: "overlay.on",
        path: [],
        value: "yes",
      }),
      rpc(daemon, "settings.writeHere", daemon.app, {
        id: "overlay.keys",
        path: [],
        value: "Space",
      }),
      rpc(daemon, "settings.writeHere", daemon.app, {
        id: "overlay.keys",
        path: [],
        value: "Command+KeyQ",
      }),
      rpc(daemon, "settings.write", daemon.app, {
        tendy: home,
        id: "overlay.on",
        path: [],
        value: "on",
      }),
      rpc(daemon, "settings.writeHere", daemon.app, {
        id: "overlay.watch",
        path: [],
        value: true,
      }),
      rpc(daemon, "settings.writeHere", daemon.app, {
        id: "overlay.wakeWords",
        path: [],
        value: " , ",
      }),
      rpc(daemon, "settings.writeHere", daemon.app, {
        id: "overlay.watchFor",
        path: [],
        value: 1_000,
      }),
      rpc(daemon, "settings.writeHere", daemon.app, {
        id: "overlay.excluded",
        path: [],
        value: "com.1password.1password",
      }),
    ]);
    const after = overlayIn(
      (await rpc(daemon, "settings.listHere", daemon.app, {})).body,
    );
    await daemon.stop();
    const watching = (watch: boolean, excluded: string, from: string) => [
      ["overlay.watch", watch, watch ? "machine" : "default"],
      ["overlay.listen", false, "default"],
      ["overlay.wakeWords", "hey Tendy, Tendy", "default"],
      ["overlay.excluded", excluded, from],
      ["overlay.allowed", [], "default"],
      ["overlay.watchFor", 1_800_000, "default"],
    ];
    expect([before, written.map((one) => kindOfBody(one.body)), after]).toEqual(
      [
        [
          ["overlay.on", "off", "default"],
          ["overlay.keys", "Control+Option+Space", "default"],
          ...watching(false, "", "default"),
        ],
        [
          "done",
          "done",
          "refused invalid",
          "refused invalid",
          "refused invalid",
          "refused invalid",
          "done",
          "refused invalid",
          "refused invalid",
          "done",
        ],
        [
          ["overlay.on", "on", "machine"],
          ["overlay.keys", "Command+Shift+KeyK", "machine"],
          ...watching(true, "com.1password.1password", "machine"),
        ],
      ],
    );
  });
});

describe("the models the person picked lately are kept by the daemon the page talks to, and by no other", () => {
  const recentsOf = async (daemon: Daemon) =>
    (await rpc(daemon, "models.recents", daemon.app, {})).body;

  test("a pick is recorded and read back newest first, a repeat moved to the front; a Tendy may neither record nor read them", async () => {
    const under = await scratch();
    const daemon = await socketOf(await composedAs(UNTOLD, under, []), under);
    const before = await recentsOf(daemon);
    const said = [
      await rpc(daemon, "models.recent", daemon.app, {
        program: "stand-in",
        model: "opus-x",
      }),
      await rpc(daemon, "models.recent", daemon.app, {
        program: "stand-in",
        model: "haiku-x",
      }),
      await rpc(daemon, "models.recent", daemon.app, {
        program: "stand-in",
        model: "opus-x",
      }),
    ];
    const after = await recentsOf(daemon);
    const byTendy = [
      await rpc(daemon, "models.recent", null, {
        program: "stand-in",
        model: "sonnet-x",
      }),
      await rpc(daemon, "models.recents", null, {}),
    ];
    const still = await recentsOf(daemon);
    await daemon.stop();
    expect(before).toEqual([]);
    expect(said.map((one) => one.body)).toEqual([
      { kept: "stand-in opus-x" },
      { kept: "stand-in haiku-x" },
      { kept: "stand-in opus-x" },
    ]);
    expect(after).toEqual([
      { program: "stand-in", model: "opus-x" },
      { program: "stand-in", model: "haiku-x" },
    ]);
    expect(byTendy.map((one) => one.status === 200)).toEqual([false, false]);
    expect(still).toEqual(after);
  });

  test("a pick recorded on Home is not on devbox, and one recorded on devbox's own socket is not on Home", async () => {
    const pair = await linkedPair("yolo");
    await rpc(pair.home, "models.recent", pair.home.app, {
      program: "stand-in-devbox",
      model: "opus-x",
    });
    await rpc(pair.far(), "models.recent", pair.far().app, {
      program: "stand-in",
      model: "haiku-x",
    });
    const home = await recentsOf(pair.home);
    const far = await recentsOf(pair.far());
    await pair.stop();
    expect([home, far]).toEqual([
      [{ program: "stand-in-devbox", model: "opus-x" }],
      [{ program: "stand-in", model: "haiku-x" }],
    ]);
  });
});

describe("the composed daemon serves what a Tendy's conversation asks of it", () => {
  const STAND_IN = ProgramName.spelled("stand-in");
  const PLAIN: Route = {
    program: STAND_IN,
    credential: { kind: "home", name: CredentialName.spelled("first") },
    model: null,
    effort: null,
  };
  const MODELED: Route = {
    program: STAND_IN,
    credential: { kind: "home", name: CredentialName.spelled("work") },
    model: ModelId.spelled("opus-x"),
    effort: Effort.spelled("high"),
  };
  const modeled: ModelSettings = {
    fenceOf: () => ({
      ...ANYTHING,
      kinds: [{ program: STAND_IN, kinds: ["home"] }],
    }),
    credentials: () =>
      [PLAIN, MODELED].map((route) => ({
        account: { program: route.program, credential: route.credential },
        resets: [],
      })),
  };

  const onModels = async (settings: ModelSettings): Promise<Daemon> => {
    const under = await scratch();
    const world = {
      ...helperStandIn(realWorld()),
      clock: manualClock(FAKE_START),
    };
    const runtime = createDaemonRuntime();
    const program = fakeProgram("claude-code", STAND_IN, NONE, world);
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
        home: await scratch(),
        models: settings,
        secrets: fakeSecretStore(),
        sdk: ROOT,
        buildId: BUILD,
        builtFrom: BUILT_FROM,
        diagnostics: diagnosed(world).diagnostics,
      }),
    );
    for (const name of ["first", "work"]) {
      await mkdir(`${under}/homes/stand-in/${name}`, { recursive: true });
      await writeFile(
        `${under}/homes/stand-in/${name}/.credentials.json`,
        "{}",
      );
    }
    const app = new TextDecoder().decode(
      await world.files.read(composed.credential),
    );
    return yolo({
      under,
      socket: composed.socket,
      app,
      program,
      stop: () => runtime.dispose(),
    });
  };

  const stateOf = async (daemon: Daemon, tendy: TendyId): Promise<string> =>
    (
      (await rpc(daemon, "tendies.state", daemon.app, { tendy })).body as {
        kind: string;
      }
    ).kind;

  test("tendies.hosting names a Builder's role, its live run, its provider lock and the model and effort of the route it is on now; Home never launched skips the account the Builder found spent", async () => {
    const daemon = await onModels(modeled);
    const tendy = await startBuilder(daemon);
    const started = await rpc(daemon, "tendies.hosting", daemon.app, { tendy });
    daemon.program.play([
      {
        kind: "refused",
        refusal: {
          kind: "spent",
          window: WindowName.spelled("five_hour"),
          resets: stampOf(FAKE_START + 60_000),
          reason: null,
        },
      },
    ]);
    daemon.program.play([{ kind: "say", text: "carried on" }]);
    await rpc(daemon, "tendies.say", daemon.app, {
      tendy,
      words: "build it",
      id: sayOf("build it"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await until(
      () => rowsOf(daemon, tendy),
      (rows) => rows.some((row) => row.kind === "agent"),
    );
    await rpc(daemon, "tendies.pin", daemon.app, {
      tendy,
      on: { kind: "route", route: { ...MODELED, model: null, effort: null } },
    });
    const hosting = await rpc(daemon, "tendies.hosting", daemon.app, { tendy });
    const home = await rpc(daemon, "tendies.hosting", daemon.app, {
      tendy: await homeOf(daemon),
    });
    const homeName = await nameOn(daemon, await homeOf(daemon));
    const name = await nameOn(daemon, tendy);
    await daemon.stop();
    expect(started.body).toMatchObject({
      alive: true,
      pinned: null,
      runsOn: {
        credential: { kind: "home", name: "first" },
        model: null,
        effort: null,
      },
      programs: [
        { name: "stand-in", kind: "claude-code", shown: "Claude Code" },
        { name: "stand-in-devbox", kind: "claude-code", shown: "Claude Code" },
      ],
    });
    expect(hosting).toEqual({
      status: 200,
      body: {
        displayName: name,
        alive: true,
        role: "builder",
        pinned: {
          kind: "choice",
          model: null,
          effort: null,
          lock: {
            machine: "local",
            account: {
              program: MODELED.program,
              credential: MODELED.credential,
            },
            instance: null,
          },
        },
        steps: [
          {
            ...MODELED,
            model: null,
            modelShown: null,
            effort: null,
            state: "now",
            frees: null,
          },
        ],
        worktree: false,
        runsOn: {
          program: "stand-in",
          credential: { kind: "home", name: "work" },
          model: null,
          modelShown: null,
          effort: null,
        },
        programs: [
          { name: "stand-in", kind: "claude-code", shown: "Claude Code" },
          {
            name: "stand-in-devbox",
            kind: "claude-code",
            shown: "Claude Code",
          },
        ],
        can: { steer: false, compact: false },
        commands: [],
        widgets: [],
        continues: false,
        facts: [],
        limit: {
          kind: "spent",
          account: "first",
          limit: "five-hour window",
          frees: stampOf(FAKE_START + 60_000),
          reason: null,
          then: { kind: "moved", to: "Claude Code (the program's own choice)" },
        },
        usage: [],
      },
    });
    expect(home.body).toMatchObject({
      displayName: homeName,
      role: GARDENER,
      alive: false,
      runsOn: { ...MODELED, model: null, effort: null },
      programs: [
        { name: "stand-in", kind: "claude-code", shown: "Claude Code" },
        { name: "stand-in-devbox", kind: "claude-code", shown: "Claude Code" },
      ],
    });
  });

  test("tendies.hosting lists the garden's programs by name and kind as its programs setting keeps them now, for each of the three adapters", async () => {
    const daemon = await onModels(modeled);
    const tendy = await startBuilder(daemon);
    const home = await homeOf(daemon);
    const kept = (
      more: readonly { readonly name: string; readonly kind: string }[],
    ): Json => [
      ...(STAND_IN_PROGRAMS as readonly Json[]),
      ...more.map((one) => ({
        ...one,
        machine: "local",
        executable: "/programs/stand-in",
        on: false,
      })),
    ];
    await rpc(daemon, "settings.write", daemon.app, {
      tendy: home,
      id: "programs",
      path: [],
      value: kept([
        { name: "work-pi", kind: "pi" },
        { name: "work-opencode", kind: "opencode" },
      ]),
    });
    const three = (await rpc(daemon, "tendies.hosting", daemon.app, { tendy }))
      .body as { readonly programs: Json };
    await rpc(daemon, "settings.write", daemon.app, {
      tendy: home,
      id: "programs",
      path: [],
      value: kept([{ name: "work-pi", kind: "pi" }]),
    });
    const fewer = (await rpc(daemon, "tendies.hosting", daemon.app, { tendy }))
      .body as { readonly programs: Json };
    await daemon.stop();
    expect(three.programs).toEqual([
      { name: "stand-in", kind: "claude-code", shown: "Claude Code" },
      { name: "stand-in-devbox", kind: "claude-code", shown: "Claude Code" },
      { name: "work-pi", kind: "pi", shown: "Pi" },
      { name: "work-opencode", kind: "opencode", shown: "OpenCode" },
    ]);
    expect(fewer.programs).toEqual([
      { name: "stand-in", kind: "claude-code", shown: "Claude Code" },
      { name: "stand-in-devbox", kind: "claude-code", shown: "Claude Code" },
      { name: "work-pi", kind: "pi", shown: "Pi" },
    ]);
  });

  test("going back to an earlier message of a Tendy on devbox, asked through Home, is answered by devbox: its program there starts fresh with the history before the point, and Home reads the rows that stand and the draft", async () => {
    const pair = await linkedPair("yolo");
    const home = await homeOf(pair.home);
    const far = await startOn(pair.home, home, "devbox", "yolo");
    await listedOn(pair.home, far);
    for (const words of ["one", "two"]) {
      pair.far().program.play([{ kind: "say", text: `heard ${words}` }]);
      await rpc(pair.home, "tendies.say", pair.home.app, {
        tendy: far,
        words,
        id: sayOf(words),
        goes: "now",
        files: [],
        pointed: [],
      });
      await until(
        () => rowsOf(pair.home, far),
        (seen) =>
          seen.some(
            (row) => row.kind === "agent" && row.words === `heard ${words}`,
          ),
      );
    }
    const page = await rpcAnswer(
      pair.home,
      "tendies.transcript",
      pair.home.app,
      { tendy: far, at: null },
    );
    const second = page.rows.find(
      (one) => one.row.kind === "person" && one.row.words === "two",
    )!.n;
    await until(
      () =>
        rpcAnswer(pair.home, "tendies.state", pair.home.app, { tendy: far }),
      (state) => state.kind === "idle",
    );
    const back = (
      await rpc(pair.home, "tendies.goBack", pair.home.app, {
        tendy: far,
        row: second,
      })
    ).body;
    const launched = await until(
      async () => pair.far().program.launches(),
      (seen) => seen.length >= 2,
    );
    const rows = await rowsOf(pair.home, far);
    const draft = (
      await rpc(pair.home, "tendies.draft", pair.home.app, { tendy: far })
    ).body;
    pair.far().program.play([{ kind: "say", text: "heard other" }]);
    await rpc(pair.home, "tendies.say", pair.home.app, {
      tendy: far,
      words: "other",
      id: sayOf("other"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await until(
      () => rowsOf(pair.home, far),
      (seen) =>
        seen.some((row) => row.kind === "agent" && row.words === "heard other"),
    );
    const heard = pair.far().program.deliveries().at(-1)!.text;
    const homeLaunches = pair.home.program.launches().length;
    await pair.stop();
    expect([
      back,
      launched.length,
      launched[1]!.resume,
      draft,
      homeLaunches,
    ]).toEqual([
      { kind: "done", done: { wentBack: "two", replaced: "" } },
      2,
      null,
      "two",
      0,
    ]);
    expect(rows).toEqual([
      {
        kind: "person",
        words: "one",
        id: sayOf("one"),
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      },
      { kind: "agent", words: "heard one", ended: { kind: "whole" } },
      { kind: "wentBack", before: second },
    ]);
    expect([
      heard.includes(
        "Returned to an earlier message. Workspace files are unchanged.",
      ),
      heard.includes("The person: one"),
      heard.includes("The person: two"),
      heard.endsWith("other"),
    ]).toEqual([true, true, false, true]);
  });

  const CONTEXT = [
    { id: "context", label: "context", value: "1k / 200k (1%)", gauge: null },
  ];
  const COSTED = [
    { id: "context", label: "context", value: "2k / 200k (1%)", gauge: null },
    { id: "cost", label: "cost", value: "$0.04", gauge: null },
  ];

  const turned = async (
    daemon: Daemon,
    tendy: TendyId,
    told: ProgramEvent,
    words: string,
  ): Promise<Json> => {
    daemon.program.play([
      { kind: "tell", event: told },
      { kind: "say", text: `heard ${words}` },
    ]);
    await rpc(daemon, "tendies.say", daemon.app, {
      tendy,
      words,
      id: sayOf(words),
      goes: "now",
      files: [],
      pointed: [],
    });
    await until(
      () => rowsOf(daemon, tendy),
      (rows) =>
        rows.some(
          (row) => row.kind === "agent" && row.words === `heard ${words}`,
        ),
    );
    return (await rpc(daemon, "tendies.hosting", daemon.app, { tendy })).body;
  };

  test("tendies.hosting carries the program's last facts: read again they are the same, an empty set keeps them, a new set replaces them, and a start over clears them", async () => {
    const daemon = await onModels(modeled);
    const tendy = await startBuilder(daemon);
    const first = await turned(
      daemon,
      tendy,
      { kind: "facts", facts: CONTEXT },
      "one",
    );
    const again = (await rpc(daemon, "tendies.hosting", daemon.app, { tendy }))
      .body;
    const kept = await turned(
      daemon,
      tendy,
      { kind: "facts", facts: [] },
      "two",
    );
    const replaced = await turned(
      daemon,
      tendy,
      { kind: "facts", facts: COSTED },
      "three",
    );
    await rpc(daemon, "tendies.startOver", daemon.app, { tendy });
    const over = (await rpc(daemon, "tendies.hosting", daemon.app, { tendy }))
      .body;
    await daemon.stop();
    expect(
      [first, again, kept, replaced, over].map(
        (body) => (body as { facts: Json }).facts,
      ),
    ).toEqual([CONTEXT, CONTEXT, CONTEXT, COSTED, []]);
  });

  test("tendies.hosting carries each window's last usage reading for the account the Tendy runs on, kept past the next turn, the newest per window, and none without a reset time", async () => {
    const daemon = await onModels(modeled);
    const tendy = await startBuilder(daemon);
    const rested = async (told: ProgramEvent, words: string): Promise<Json> => {
      await turned(daemon, tendy, told, words);
      await until(
        () => stateOf(daemon, tendy),
        (state) => state === "idle",
      );
      return (await rpc(daemon, "tendies.hosting", daemon.app, { tendy })).body;
    };
    const weekly = (utilization: number): ProgramEvent => ({
      kind: "limit-warning",
      window: WindowName.spelled("seven_day"),
      utilization,
      resets: "2026-01-12T09:00:00.000Z",
    });
    const warned = await rested(weekly(0.42), "one");
    const kept = await rested({ kind: "facts", facts: [] }, "two");
    const newer = await rested(weekly(0.3), "three");
    const undated = await rested(
      {
        kind: "limit-warning",
        window: WindowName.spelled("five_hour"),
        utilization: 0.9,
        resets: null,
      },
      "four",
    );
    const home = await homeOf(daemon);
    const heard = async (): Promise<Json> => {
      const body = (
        await rpc(daemon, "tendies.hosting", daemon.app, { tendy: home })
      ).body as { runsOn: { credential: Json }; usage: Json };
      return [body.runsOn.credential, body.usage];
    };
    const sameAccount = await heard();
    await rpc(daemon, "tendies.pin", daemon.app, {
      tendy: home,
      on: { kind: "route", route: { ...MODELED, model: null, effort: null } },
    });
    const otherAccount = await heard();
    await daemon.stop();
    const read = (utilization: number) => ({
      window: "seven_day",
      utilization,
      resets: "2026-01-12T09:00:00.000Z",
    });
    expect([sameAccount, otherAccount]).toEqual([
      [PLAIN.credential, [read(0.3)]],
      [MODELED.credential, []],
    ]);
    expect(
      [warned, kept, newer, undated].map((body) => [
        (body as { limit: Json }).limit,
        (body as { usage: Json }).usage,
      ]),
    ).toEqual([
      [null, [read(0.42)]],
      [null, [read(0.42)]],
      [null, [read(0.3)]],
      [null, [read(0.3)]],
    ]);
  });

  test("tendies.hosting of a Tendy that is not on the roster, or that has ended, is refused in an error frame", async () => {
    const daemon = await started("yolo");
    const tendy = await startBuilder(daemon);
    await rpc(daemon, "tendies.end", daemon.app, { tendy, why: "done" });
    const answers = [
      await rpc(daemon, "tendies.hosting", daemon.app, { tendy: "t-nobody" }),
      await rpc(daemon, "tendies.hosting", daemon.app, { tendy }),
    ];
    await daemon.stop();
    expect(
      answers.map((one) => [
        one.status,
        (one.body as { error: { kind: string } }).error.kind,
      ]),
    ).toEqual([
      [404, "unknown"],
      [410, "gone"],
    ]);
  });

  test("tendies.stop stops a running turn: it answers stopping, the Tendy goes idle with the Stopped note, and mail sent while it is stopped waits for tendies.resume", async () => {
    const daemon = await started("yolo");
    const tendy = await startBuilder(daemon);
    const peer = await startBuilder(daemon);
    daemon.program.play([
      { kind: "say", text: "on it" },
      { kind: "agent", name: "helper" },
    ]);
    await rpc(daemon, "tendies.say", daemon.app, {
      tendy,
      words: "build it",
      id: sayOf("build it"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await until(
      () => rowsOf(daemon, tendy),
      (rows) => rows.some((row) => row.kind === "agent"),
    );
    const stopped = await rpc(daemon, "tendies.stop", daemon.app, { tendy });
    const idle = await until(
      () => stateOf(daemon, tendy),
      (state) => state === "idle",
    );
    const rows = await rowsOf(daemon, tendy);
    const mailed = await rpc(daemon, "tools.call", tendyToken(daemon, 1), {
      call: "crew.mail",
      input: { to: tendy, body: "the shelf is ready" },
    });
    const held = await rowsOf(daemon, tendy);
    daemon.program.play([{ kind: "say", text: "read it" }]);
    const resumed = await rpc(daemon, "tendies.resume", daemon.app, { tendy });
    const after = await until(
      () => rowsOf(daemon, tendy),
      (seen) =>
        seen.some((row) => row.kind === "agent" && row.words === "read it"),
    );
    await rpc(daemon, "tendies.end", daemon.app, { tendy: peer, why: "done" });
    const refused = [
      await rpc(daemon, "tendies.stop", daemon.app, { tendy: peer }),
      await rpc(daemon, "tendies.resume", daemon.app, { tendy: "t-nobody" }),
    ].map((one) => kindOfBody(one.body));
    await daemon.stop();
    expect([
      stopped.body,
      idle,
      rows.at(-1),
      kindOfBody(mailed.body),
      held,
    ]).toEqual([
      { kind: "stopped", withdrawn: [] },
      "idle",
      { kind: "note", words: "Stopped.", detail: null },
      "queued",
      rows,
    ]);
    expect(resumed.body).toEqual({ kind: "done", done: { resumed: tendy } });
    expect(after.at(-2)).toMatchObject({
      kind: "mail",
      words: "the shelf is ready",
    });
    expect(after.at(-1)).toEqual({
      kind: "agent",
      words: "read it",
      ended: { kind: "whole" },
    });
    expect(refused).toEqual(["refused gone", "refused unknown"]);
  });

  test("tendies.stop of an idle Tendy, or one never launched, has nothing stopping and nothing taken back", async () => {
    const daemon = await started("yolo");
    const tendy = await startBuilder(daemon);
    const answers = [
      await rpc(daemon, "tendies.stop", daemon.app, { tendy }),
      await rpc(daemon, "tendies.stop", daemon.app, {
        tendy: await homeOf(daemon),
      }),
    ].map((one) => one.body);
    await daemon.stop();
    expect(answers).toEqual([
      { kind: "stopped", withdrawn: [] },
      { kind: "stopped", withdrawn: [] },
    ]);
  });
});

describe("the composed daemon reads and serves settings", () => {
  test("a tool reads the setting chosen for its caller's garden: the default first, then what settings.write chose at Home; Home's listing shows it chosen, beside Tend's own gate.safety", async () => {
    const daemon = await posted(POST_TOOL);
    const home = await homeOf(daemon);
    await startUnder(daemon, "poster", home);
    const token = tendyToken(daemon, 0);
    const before = await rpc(daemon, "tools.call", token, {
      call: "post.colour",
      input: {},
    });
    const written = await rpc(daemon, "settings.write", daemon.app, {
      tendy: home,
      id: "post.colour",
      path: [],
      value: "blue",
    });
    const after = await rpc(daemon, "tools.call", token, {
      call: "post.colour",
      input: {},
    });
    const listed = await rpc(daemon, "settings.list", daemon.app, {});
    await daemon.stop();
    expect([before.body, written.body, after.body]).toEqual([
      { kind: "done", done: { colour: "grey" } },
      { kind: "done", done: { written: "post.colour" } },
      { kind: "done", done: { colour: "blue" } },
    ]);
    expect(listedOf(listed.body)).toEqual([
      ["gate.safety", "yolo", true],
      ["listeners", "on", false],
      ["repository", "", false],
      ["rebuildable.folders", [], false],
      ["rebuildable.freeUnder", 0, false],
      ...programmedAs(true),
      ["post.colour", "blue", true],
    ]);
  });

  test("settings.write at a garden other than Home writes there: that garden lists it chosen and Home's does not; a value the field cannot take, a Tendy off the roster and a Tendy's own credential are refused", async () => {
    const daemon = await posted(POST_TOOL);
    const home = await homeOf(daemon);
    const garden = await startUnder(daemon, "poster", home);
    const written = await rpc(daemon, "settings.write", daemon.app, {
      tendy: garden,
      id: "post.colour",
      path: [],
      value: "blue",
    });
    const there = await rpc(daemon, "tendies.settings", daemon.app, {
      tendy: garden,
    });
    const atHome = await rpc(daemon, "settings.list", daemon.app, {});
    const wrong = await rpc(daemon, "settings.write", daemon.app, {
      tendy: garden,
      id: "post.colour",
      path: [],
      value: "mauve",
    });
    const nobody = await rpc(daemon, "settings.write", daemon.app, {
      tendy: "t-nobody",
      id: "post.colour",
      path: [],
      value: "blue",
    });
    const nobodyListed = await rpc(daemon, "tendies.settings", daemon.app, {
      tendy: "t-nobody",
    });
    const asTendy = await rpc(daemon, "settings.write", tendyToken(daemon, 0), {
      tendy: garden,
      id: "post.colour",
      path: [],
      value: "blue",
    });
    await daemon.stop();
    expect(kindOfBody(written.body)).toBe("done");
    expect([listedOf(there.body), listedOf(atHome.body)]).toEqual([
      [
        ["gate.safety", "yolo", false],
        ["listeners", "on", false],
        ["repository", "", false],
        ["rebuildable.folders", [], false],
        ["rebuildable.freeUnder", 0, false],
        ...programmedAs(false),
        ["post.colour", "blue", true],
      ],
      [
        ["gate.safety", "yolo", true],
        ["listeners", "on", false],
        ["repository", "", false],
        ["rebuildable.folders", [], false],
        ["rebuildable.freeUnder", 0, false],
        ...programmedAs(true),
        ["post.colour", "grey", false],
      ],
    ]);
    expect([
      kindOfBody(wrong.body),
      kindOfBody(nobody.body),
      nobodyListed.body,
      asTendy.status,
    ]).toEqual(["refused invalid", "refused unknown", [], 401]);
  });

  test("a garden's listing says where each value comes from and carries its default, and a setting only Home holds is listed at Home alone", async () => {
    const daemon = await posted(POST_TOOL);
    const home = await homeOf(daemon);
    const garden = await startUnder(daemon, "poster", home);
    const inner = await startUnder(daemon, "poster", garden);
    await rpc(daemon, "settings.write", daemon.app, {
      tendy: home,
      id: "post.colour",
      path: [],
      value: "blue",
    });
    const fromHome = await rpc(daemon, "tendies.settings", daemon.app, {
      tendy: inner,
    });
    await rpc(daemon, "settings.write", daemon.app, {
      tendy: garden,
      id: "post.colour",
      path: [],
      value: "grey",
    });
    const fromGarden = await rpc(daemon, "tendies.settings", daemon.app, {
      tendy: inner,
    });
    const there = await rpc(daemon, "tendies.settings", daemon.app, {
      tendy: garden,
    });
    const atHome = await rpc(daemon, "settings.list", daemon.app, {});
    await daemon.stop();
    const colour = (body: Json) =>
      settingsIn(body).find((one) => one.setting.id === "post.colour");
    const ids = (body: Json): readonly string[] =>
      settingsIn(body).map((one) => one.setting.id);
    expect(
      [
        colour(fromHome.body),
        colour(fromGarden.body),
        colour(there.body),
        colour(atHome.body),
      ].map((one) => [
        one?.setting.value,
        one?.chosen,
        one?.from,
        one?.above,
        one?.default,
      ]),
    ).toEqual([
      [
        "blue",
        false,
        { kind: "chosen", at: home },
        { kind: "chosen", at: home },
        "grey",
      ],
      [
        "grey",
        false,
        { kind: "chosen", at: garden },
        { kind: "chosen", at: garden },
        "grey",
      ],
      [
        "grey",
        true,
        { kind: "chosen", at: garden },
        { kind: "chosen", at: home },
        "grey",
      ],
      ["blue", true, { kind: "chosen", at: home }, { kind: "default" }, "grey"],
    ]);
    expect([ids(there.body), ids(atHome.body)]).toEqual([
      [
        "gate.safety",
        "listeners",
        "repository",
        "rebuildable.folders",
        "rebuildable.freeUnder",
        "programs",
        "models.banned",
        "gate.reviewer",
        "models.defaults",
        "models.families",
        "models.matches",
        "models.spent",
        "models.autoResume",
        "roles.carry",
        "roles.board",
        "first-run",
        "snooze.role",
        "snooze.atOnce",
        "post.colour",
      ],
      [
        "gate.safety",
        "listeners",
        "repository",
        "rebuildable.folders",
        "rebuildable.freeUnder",
        "programs",
        "models.banned",
        "gate.reviewer",
        "models.defaults",
        "models.families",
        "models.matches",
        "models.spent",
        "models.autoResume",
        "roles.carry",
        "roles.board",
        "first-run",
        "snooze.role",
        "snooze.atOnce",
        "post.colour",
      ],
    ]);
  });

  test("what each role carries in a garden is answered to the app, each pair with the garden it was added in, and a Tendy's own credential is refused it", async () => {
    const daemon = await posted(POST_TOOL);
    const home = await homeOf(daemon);
    const garden = await startUnder(daemon, "poster", home);
    const written = await rpc(daemon, "settings.write", daemon.app, {
      tendy: home,
      id: "roles.carry",
      path: [],
      value: [{ role: "poster", toolkit: "post" }],
    });
    const there = await rpc(daemon, "tendies.carried", daemon.app, {
      tendy: garden,
    });
    const byTendy = await rpc(
      daemon,
      "tendies.carried",
      tendyToken(daemon, 0),
      { tendy: garden },
    );
    await daemon.stop();
    const body = there.body as {
      readonly carriable: readonly {
        readonly id: string;
        readonly from: string;
      }[];
      readonly carried: readonly Json[];
    };
    expect([
      kindOfBody(written.body),
      there.status,
      body.carriable.find((one) => one.id === "post")?.from,
    ]).toEqual(["done", 200, "tend"]);
    expect(body.carried).toContainEqual({
      role: "poster",
      toolkit: "post",
      name: "Post",
      from: { kind: "garden", at: home, also: [] },
      fault: null,
    });
    expect([
      byTendy.status,
      (byTendy.body as { readonly error: { readonly why: string } }).error.why,
    ]).toEqual([
      401,
      "tendies.carried is the app's to call, with its own credential",
    ]);
  });

  test("the board each role starts from in a garden is answered to the app, with the components it can pick and each pair with the garden it was kept in, and a Tendy's own credential is refused it", async () => {
    const daemon = await posted(POST_TOOL);
    const home = await homeOf(daemon);
    const garden = await startUnder(daemon, "poster", home);
    const written = await rpc(daemon, "settings.write", daemon.app, {
      tendy: home,
      id: "roles.board",
      path: [],
      value: [{ role: "poster", component: "board.blank" }],
    });
    const there = await rpc(daemon, "tendies.starts", daemon.app, {
      tendy: garden,
    });
    const byTendy = await rpc(daemon, "tendies.starts", tendyToken(daemon, 0), {
      tendy: garden,
    });
    await daemon.stop();
    const body = there.body as {
      readonly kits: readonly {
        readonly id: string;
        readonly from: string;
        readonly components: readonly string[];
      }[];
      readonly started: readonly Json[];
    };
    expect([
      kindOfBody(written.body),
      there.status,
      body.kits
        .find((one) => one.id === "board")
        ?.components.includes("board.blank"),
      body.kits.some((one) => one.id === "post"),
    ]).toEqual(["done", 200, true, false]);
    expect(body.started).toEqual([
      {
        role: "poster",
        component: "board.blank",
        from: { kind: "garden", at: home },
        skipped: [],
        kept: [{ component: "board.blank", at: home }],
      },
    ]);
    expect([
      byTendy.status,
      (byTendy.body as { readonly error: { readonly why: string } }).error.why,
    ]).toEqual([
      401,
      "tendies.starts is the app's to call, with its own credential",
    ]);
  });

  test("a Tendy that ends has its garden's choices forgotten in the same end", async () => {
    const daemon = await posted(POST_TOOL);
    const home = await homeOf(daemon);
    const garden = await startUnder(daemon, "poster", home);
    await rpc(daemon, "settings.write", daemon.app, {
      tendy: garden,
      id: "post.colour",
      path: [],
      value: "blue",
    });
    await rpc(daemon, "settings.write", daemon.app, {
      tendy: home,
      id: "post.colour",
      path: [],
      value: "blue",
    });
    const ended = await rpc(daemon, "tendies.end", daemon.app, {
      tendy: garden,
      why: "done",
    });
    await daemon.stop();
    const opened = await openWriter(
      realWorld(),
      `${daemon.under}/state`,
      "the compose test, reading",
    );
    if (opened.kind !== "opened") throw new Error(opened.kind);
    const parts = [
      opened.writer.doc().part(partKey(["settings", "gardens", garden])),
      opened.writer.doc().part(partKey(["settings", "home"])),
      opened.writer.doc().part(partKey(["settings", "machine"])),
    ];
    await opened.writer.close();
    expect([kindOfBody(ended.body), parts]).toEqual([
      "done",
      [
        null,
        {
          programs: STAND_IN_PROGRAMS,
          "gate.reviewer": { model: null, effort: null, lock: null },
          "post.colour": "blue",
        },
        { "gate.safety": "yolo" },
      ],
    ]);
  });

  test("code that declares Tend's own gate.safety refuses the daemon's start in the check's words, naming both", async () => {
    const code = await postCode(
      POST_TOOL.replace(
        'settings: [{ shownOn: "page", job: "gardens", id: "post.colour"',
        'settings: [{ shownOn: "page", job: "safety", id: "gate.safety", label: "Mine", default: "yolo", control: { kind: "text", trims: false }, refuses: refusesNothing, critical: null }, { shownOn: "page", job: "gardens", id: "post.colour"',
      )
        .replace('id: "post"', 'id: "gate"')
        .replace(/"post\./g, '"gate.'),
    );
    await writeFile(
      `${code}/roles/poster.ts`,
      POSTER.replace(/post\./g, "gate."),
    );
    const { runtime, composed } = await composedOn(code, []);
    await runtime.dispose();
    expect(composed).toEqual({
      kind: "refused",
      why: "Tend and the toolkit gate both declare gate.safety: one id has one declaration",
    });
  });

  test("a reload whose settings the check refuses keeps the settings it had, and reports the refusal", async () => {
    const daemon = await posted(POST_TOOL);
    await writeFile(
      `${daemon.code}/toolkits/gate.ts`,
      POST_TOOL.replace(
        'settings: [{ shownOn: "page", job: "gardens", id: "post.colour"',
        'settings: [{ shownOn: "page", job: "safety", id: "gate.safety", label: "Mine", default: "yolo", control: { kind: "text", trims: false }, refuses: refusesNothing, critical: null }, { shownOn: "page", job: "gardens", id: "post.colour"',
      )
        .replace('id: "post"', 'id: "gate"')
        .replace(/"post\./g, '"gate.'),
    );
    await writeFile(
      `${daemon.code}/roles/poster.ts`,
      POSTER.replace('"post.colour"]', '"post.colour", "gate.colour"]'),
    );
    daemon.clock.advance(BEAT_MS);
    const reports = await until(
      async () => daemon.reports,
      (seen) => seen.length > 0,
    );
    const listed = await rpc(daemon, "settings.list", daemon.app, {});
    await daemon.stop();
    expect([reports, listedOf(listed.body).map(([id]) => id)]).toEqual([
      [
        "the reloaded code's settings were refused, so the settings before it are kept",
      ],
      [
        "gate.safety",
        "listeners",
        "repository",
        "rebuildable.folders",
        "rebuildable.freeUnder",
        "programs",
        "models.banned",
        "gate.reviewer",
        "models.defaults",
        "models.families",
        "models.matches",
        "models.spent",
        "models.autoResume",
        "roles.carry",
        "roles.board",
        "first-run",
        "snooze.role",
        "snooze.atOnce",
        "post.colour",
      ],
    ]);
  });
});

describe("a secret is given through settings.secret", () => {
  test("the person keeps a declared secret, which a null never clears; the listing says given; no answer, report or state file ever holds its words", async () => {
    const tool = POST_TOOL.replace(
      "  secrets: [],",
      '  secrets: [{ id: "post.token", label: "Post sign-in" }],',
    );
    const daemon = await posted(tool);
    const home = await homeOf(daemon);
    const garden = await startUnder(daemon, "poster", home);
    const bodies: Json[] = [];
    const call = async (procedure: string, credential: string, input: Json) => {
      const answered = await rpc(daemon, procedure, credential, input);
      bodies.push(answered.body);
      return answered;
    };
    const token = async (procedure: string, input: Json) =>
      settingsIn((await call(procedure, daemon.app, input)).body).find(
        (one) => one.setting.id === "post.token",
      );
    const before = await token("settings.list", {});
    const kept = await call("settings.secret", daemon.app, {
      id: "post.token",
      value: WORDS,
    });
    const given = await token("settings.list", {});
    const inGarden = await token("tendies.settings", { tendy: garden });
    const notSecret = await call("settings.secret", daemon.app, {
      id: "post.colour",
      value: WORDS,
    });
    const undeclared = await call("settings.secret", daemon.app, {
      id: "post.nothing",
      value: WORDS,
    });
    const asTendy = await call("settings.secret", tendyToken(daemon, 0), {
      id: "post.token",
      value: WORDS,
    });
    const written = await call("settings.write", daemon.app, {
      tendy: home,
      id: "post.token",
      path: [],
      value: WORDS,
    });
    const stored = await filesUnder(daemon.under);
    const cleared = await call("settings.secret", daemon.app, {
      id: "post.token",
      value: null,
    });
    const after = await token("settings.list", {});
    await daemon.stop();
    expect([
      before?.chosen,
      before?.from,
      before?.default,
      before?.setting.value,
    ]).toEqual([false, { kind: "default" }, null, null]);
    expect(kept.body).toEqual({ kind: "done", done: { kept: "post.token" } });
    expect([
      given?.chosen,
      given?.from,
      given?.setting.value,
      inGarden,
    ]).toEqual([true, { kind: "chosen", at: home }, null, undefined]);
    expect([
      kindOfBody(notSecret.body),
      kindOfBody(undeclared.body),
      asTendy.status,
      kindOfBody(written.body),
    ]).toEqual(["refused invalid", "refused invalid", 401, "refused invalid"]);
    expect([cleared.status, after?.chosen, after?.from]).toEqual([
      400,
      true,
      { kind: "chosen", at: home },
    ]);
    expect([
      JSON.stringify(bodies).includes(WORDS),
      JSON.stringify(daemon.reports).includes(WORDS),
      stored.some((text) => text.includes(WORDS)),
    ]).toEqual([false, false, false]);
  });

  test("only the person removes a kept secret, by its id: a Tendy is refused, and once removed the listing says not given", async () => {
    const tool = POST_TOOL.replace(
      "  secrets: [],",
      '  secrets: [{ id: "post.token", label: "Post sign-in" }],',
    );
    const daemon = await posted(tool);
    const home = await homeOf(daemon);
    await startUnder(daemon, "poster", home);
    const token = async () =>
      settingsIn(
        (await rpc(daemon, "settings.list", daemon.app, {})).body,
      ).find((one) => one.setting.id === "post.token");
    await rpc(daemon, "settings.secret", daemon.app, {
      id: "post.token",
      value: WORDS,
    });
    const asTendy = await rpc(
      daemon,
      "settings.removeSecret",
      tendyToken(daemon, 0),
      { id: "post.token" },
    );
    const kept = await token();
    const removed = await rpc(daemon, "settings.removeSecret", daemon.app, {
      id: "post.token",
    });
    const after = await token();
    await daemon.stop();
    expect([asTendy.status, kept?.chosen, kept?.from]).toEqual([
      401,
      true,
      { kind: "chosen", at: home },
    ]);
    expect([removed.body, after?.chosen, after?.from]).toEqual([
      { kind: "done", done: { removed: "post.token" } },
      false,
      { kind: "default" },
    ]);
  });
});

describe("a tool reads a secret the person gave", () => {
  test("a toolkit's tool reads its own declared secret once settings.secret gave it, says not given before, and another tool reads it too; the words are in no other answer and no report", async () => {
    const code = await postCode(POST_TOOL);
    await writeFile(
      `${code}/toolkits/signed.ts`,
      readingTool(
        "signed",
        '[{ id: "signed.token", label: "Signed sign-in" }]',
      ),
    );
    await writeFile(
      `${code}/toolkits/borrower.ts`,
      readingTool("borrower", "[]"),
    );
    await writeFile(
      `${code}/roles/poster.ts`,
      POSTER.replace(
        '"post.colour"]',
        '"post.colour", "signed.read", "borrower.read"]',
      ),
    );
    const reports: string[] = [];
    const { under, world, runtime, program, composed } = await composedOn(
      code,
      reports,
    );
    const opened = running(composed);
    const daemon: Daemon = {
      under,
      socket: opened.socket,
      app: new TextDecoder().decode(await world.files.read(opened.credential)),
      program,
      stop: () => runtime.dispose(),
    };
    await programmed(daemon);
    const home = await homeOf(daemon);
    await startUnder(daemon, "poster", home);
    const tendy = tendyToken(daemon, 0);
    const read = async (call: string): Promise<Json> =>
      (await rpc(daemon, "tools.call", tendy, { call, input: {} })).body;
    const before = await read("signed.read");
    const others: Json[] = [
      (
        await rpc(daemon, "settings.secret", daemon.app, {
          id: "signed.token",
          value: WORDS,
        })
      ).body,
    ];
    const own = await read("signed.read");
    const borrowed = await read("borrower.read");
    others.push(
      await read("post.colour"),
      (await rpc(daemon, "settings.list", daemon.app, {})).body,
      (await rpc(daemon, "tendies.list", daemon.app, {})).body,
    );
    await daemon.stop();
    expect([before, own, borrowed]).toEqual([
      {
        kind: "refused",
        refusal: {
          kind: { kind: "invalid" },
          why: "signed.token is not given yet: give it in settings",
        },
      },
      { kind: "done", done: { token: WORDS } },
      { kind: "done", done: { token: WORDS } },
    ]);
    expect([
      JSON.stringify(others).includes(WORDS),
      JSON.stringify(reports).includes(WORDS),
    ]).toEqual([false, false]);
  });
});

describe("the gate reads Tend's own gate.safety", () => {
  test("gate.safety is read up the chain from the calling Tendy's own garden: yolo on a garden reaches the gardens under it, reviewing chosen under a yolo is judged, and yolo at Home reaches a garden that chose nothing", async () => {
    const daemon = await started("reviewing");
    const home = await homeOf(daemon);
    const outer = await startUnder(daemon, "builder", home);
    const inner = await startUnder(daemon, "builder", outer);
    await startUnder(daemon, "builder", home);
    const command = {
      tool: "Bash",
      input: { command: "bun test" },
      call: "command",
      subject: "bun test",
      cwd: daemon.under,
    };
    const judged = async (): Promise<readonly string[]> =>
      Promise.all(
        [0, 1, 2].map(
          async (at) =>
            (
              (await rpc(daemon, "gate.judge", tendyToken(daemon, at), command))
                .body as { kind: string }
            ).kind,
        ),
      );
    const write = async (tendy: TendyId, value: Safety): Promise<string> =>
      kindOfBody(
        (
          await rpc(daemon, "settings.write", daemon.app, {
            tendy,
            id: "gate.safety",
            path: [],
            value,
            ...(value === "yolo" ? { typed: "let every call through" } : {}),
          })
        ).body,
      );
    const before = await judged();
    const above = [await write(outer, "yolo"), await judged()];
    const own = [await write(inner, "reviewing"), await judged()];
    const atHome = [await write(home, "yolo"), await judged()];
    await daemon.stop();
    expect([before, above, own, atHome]).toEqual([
      ["refuse", "refuse", "refuse"],
      ["done", ["allow", "allow", "refuse"]],
      ["done", ["allow", "refuse", "refuse"]],
      ["done", ["allow", "refuse", "allow"]],
    ]);
  });

  test("only yolo turns judging off: the default, nothing at all and any other value read as reviewing", () => {
    expect([
      safetyOf({ value: "yolo", from: { kind: "default" } }),
      safetyOf({ value: "YOLO", from: { kind: "default" } }),
      safetyOf({ value: 1, from: { kind: "default" } }),
      safetyOf(null),
    ]).toEqual(["yolo", "reviewing", "reviewing", "reviewing"]);
    expect(GATE_SAFETY).toBe("gate.safety" as never);
  });
});

describe("the composed daemon carries mail", () => {
  test("a Tendy's mail reaches another's program as mail from it, and mail to an ended Tendy is gone, not unknown", async () => {
    const daemon = await posted(POST_TOOL);
    const home = await homeOf(daemon);
    const sender = await startUnder(daemon, "poster", home);
    const receiver = await startUnder(daemon, "builder", home);
    const token = tendyToken(daemon, 0);
    const poster = await nameOn(daemon, sender);
    const mailed = await rpc(daemon, "tools.call", token, {
      call: "post.send",
      input: { to: receiver, body: "the shelf is ready" },
    });
    const delivered = await until(
      async () => daemon.program.deliveries().map((one) => one.text),
      (texts) => texts.length > 0,
    );
    await rpc(daemon, "tendies.end", daemon.app, {
      tendy: receiver,
      why: "done",
    });
    const late = await rpc(daemon, "tools.call", token, {
      call: "post.send",
      input: { to: receiver, body: "still there?" },
    });
    await daemon.stop();
    expect([mailed.body, delivered]).toEqual([
      { kind: "done", done: { mailed: receiver } },
      [
        `Mail from ${poster}, another Tendy in Home; if you will not do what it asks, tell ${poster} so with \`messages.mail\`:\n\nthe shelf is ready`,
      ],
    ]);
    expect(kindOfBody(late.body)).toBe("refused gone");
  });
});

describe("a Tendy starts another inside its own garden or beside itself, through the daemon's socket, with the real Builder role", () => {
  test("a Builder starts one beside itself: Home's list and its data stream show both under one parent; the two list each other as peers and mail each other; the starter does not end it, and it stays", async () => {
    const daemon = await buildersAtHome();
    const own = tendyToken(daemon, 0);
    const beside = startedBy(await startAs(daemon, own, daemon.home))!;
    await launched(daemon, 2);
    const theirs = tendyToken(daemon, 1);
    const listed = await linesOf(daemon);
    const data = (await firstData(daemon)).data;
    const peers = [
      await peersSeen(daemon, own),
      await peersSeen(daemon, theirs),
    ];
    const [builderName, besideName] = [
      await nameOn(daemon, daemon.builder),
      await nameOn(daemon, beside),
    ];
    const mailed = [
      (
        await rpc(daemon, "tools.call", own, {
          call: "messages.mail",
          input: { to: besideName, body: "The first shelf is stocked." },
        })
      ).body,
      (
        await rpc(daemon, "tools.call", theirs, {
          call: "messages.mail",
          input: { to: builderName, body: "The second shelf is checked." },
        })
      ).body,
    ];
    const heard = await until(
      async () => daemon.program.deliveries().map((one) => one.text),
      (texts) =>
        ["The first shelf is stocked.", "The second shelf is checked."].every(
          (body) => texts.some((text) => text.endsWith(`\n\n${body}`)),
        ),
    );
    const ended = (
      await rpc(daemon, "tools.call", own, {
        call: "ends.end",
        input: { tendy: beside },
      })
    ).body;
    const left = await linesOf(daemon);
    const homeName = await nameOn(daemon, daemon.home);
    await daemon.stop();
    expect([
      listed.find((one) => one.id === daemon.builder)?.parent,
      listed.find((one) => one.id === beside)?.parent,
    ]).toEqual([daemon.home, daemon.home]);
    expect([
      data.tendies.find((one) => one.id === daemon.builder)?.parent,
      data.tendies.find((one) => one.id === beside)?.parent,
    ]).toEqual([daemon.home, daemon.home]);
    expect([
      peers[0]!.includes(beside),
      peers[1]!.includes(daemon.builder),
    ]).toEqual([true, true]);
    expect(mailed.map(kindOfBody)).toEqual(["done", "done"]);
    expect(heard).toEqual(
      expect.arrayContaining([
        `Mail from ${builderName}, another Tendy in Home; if you will not do what it asks, tell ${builderName} so with \`messages.mail\`:\n\nThe first shelf is stocked.`,
        `Mail from ${besideName}, another Tendy in Home; if you will not do what it asks, tell ${besideName} so with \`messages.mail\`:\n\nThe second shelf is checked.`,
      ]),
    );
    expect([
      kindOfBody(ended),
      whyOfBody(ended),
      left.some((one) => one.id === beside),
    ]).toEqual([
      "refused denied",
      `${besideName} may be ended by the person or by ${homeName}, the Tendy whose garden it grows in`,
      true,
    ]);
  });

  test("a model written under Banned models is refused to a Builder whose garden.start names it, nothing starts, and what may be picked names it banned; a value that is no list of models is refused where typed", async () => {
    const daemon = await buildersAtHome();
    const home = await homeOf(daemon);
    const setTo = async (value: Json): Promise<readonly string[]> => {
      const body = (
        await rpc(daemon, "settings.write", daemon.app, {
          tendy: home,
          id: "models.banned",
          path: [],
          value,
        })
      ).body;
      return kindOfBody(body) === "done"
        ? ["done"]
        : [kindOfBody(body), whyOfBody(body)];
    };
    const mistyped = await setTo([{ program: "pi" }]);
    const written = await setTo([{ model: "lamp-large" }]);
    const before = (await linesOf(daemon)).length;
    const answer = await rpcAnswer(
      daemon,
      "tools.call",
      tendyToken(daemon, 0),
      {
        call: "garden.start",
        input: {
          role: "builder",
          parent: daemon.builder,
          name: "Shelf two",
          brief: "Check the second shelf.",
          machine: null,
          route: {
            program: "stand-in",
            credential: { kind: "own" },
            model: "lamp-large",
            effort: null,
          },
          works: { kind: "garden" },
          once: null,
        },
      },
    );
    const after = (await linesOf(daemon)).length;
    const picks = decoded(
      ANSWERS["tendies.picks"].answer,
      (
        await rpc(daemon, "tendies.picks", daemon.app, {
          kind: "garden",
          garden: home,
          machine: "local",
        })
      ).body,
    );
    await daemon.stop();
    expect([mistyped, written, answer, after, picks.banned]).toEqual([
      [
        "refused invalid",
        "Banned models cannot take that value: item 1 is not one: each item names a model or pattern as { model } (banned everywhere) or { model, on } (banned on a program or provider).",
      ],
      ["done"],
      {
        kind: "refused",
        refusal: {
          kind: { kind: "denied" },
          why: "Picking lamp-large was refused: it is listed under Banned models. Pick another model.",
        },
      },
      before,
      ["lamp-large"],
    ]);
  });

  test("a Builder's garden.start named null is refused in words that say to name it, and nothing starts", async () => {
    const daemon = await buildersAtHome();
    const before = (await linesOf(daemon)).length;
    const answer = await rpcAnswer(
      daemon,
      "tools.call",
      tendyToken(daemon, 0),
      {
        call: "garden.start",
        input: {
          role: "builder",
          parent: daemon.builder,
          name: null,
          brief: "Check the second shelf.",
          machine: null,
          route: null,
          works: { kind: "garden" },
          once: null,
        },
      },
    );
    const after = (await linesOf(daemon)).length;
    await daemon.stop();
    expect([answer, after]).toEqual([
      {
        kind: "refused",
        refusal: { kind: { kind: "invalid" }, why: NAMED_BY_A_TENDY },
      },
      before,
    ]);
  });

  test("a Builder starts one inside its own garden: it stands under the Builder, as before, and the Builder ends it", async () => {
    const daemon = await buildersAtHome();
    const own = tendyToken(daemon, 0);
    const inside = startedBy(await startAs(daemon, own, daemon.builder))!;
    await launched(daemon, 2);
    const listed = await linesOf(daemon);
    const ended = (
      await rpc(daemon, "tools.call", own, {
        call: "ends.end",
        input: { tendy: inside },
      })
    ).body;
    const left = await until(
      () => linesOf(daemon),
      (lines) => !lines.some((one) => one.id === inside),
    );
    await daemon.stop();
    expect(listed.find((one) => one.id === inside)?.parent).toBe(
      daemon.builder,
    );
    expect([ended, left.some((one) => one.id === daemon.builder)]).toEqual([
      {
        kind: "done",
        done: {
          ended: inside,
          work: `${listed.find((one) => one.id === inside)?.name}'s folder is gone, and it held nothing that was not on a pushed branch.`,
        },
      },
      true,
    ]);
  });

  test("Home's Tendy asked to start one in a garden not its own is refused in words, and nothing starts", async () => {
    const daemon = await buildersAtHome();
    await rpc(daemon, "tendies.say", daemon.app, {
      tendy: daemon.home,
      words: "Start a Builder beside you.",
      id: sayOf("Start a Builder beside you."),
      goes: "now",
      files: [],
      pointed: [],
    });
    await launched(daemon, 2);
    const before = (await linesOf(daemon)).length;
    const answer = await startAs(daemon, tendyToken(daemon, 1), daemon.builder);
    const after = (await linesOf(daemon)).length;
    await daemon.stop();
    expect(answer).toEqual({
      kind: "refused",
      refusal: {
        kind: { kind: "denied" },
        why: `${HOME_STANDS_IN_NO_GARDEN}, under its own id ${daemon.home}; ${daemon.builder} is not it`,
      },
    });
    expect(after).toBe(before);
  });
});

describe("the composed daemon starts a supervisor's helper", () => {
  test("with nothing picked, a supervising toolkit starts its helper under the Tendy whose call it judges; the roster names the tool it helps; a Tendy and the person are refused the same start; the tool ends it; and ending the Tendy ends the helper under it", async () => {
    const code = await postCode(POST_TOOL);
    await writeFile(`${code}/toolkits/keep.ts`, KEEP_TOOL);
    await writeFile(`${code}/roles/aide.ts`, plainRole("aide", []));
    await writeFile(
      `${code}/roles/noter.ts`,
      plainRole("noter", ["keep.note", "crew.start"]),
    );
    const reports: string[] = [];
    const { world, runtime, program, composed, under } = await composedOn(
      code,
      reports,
    );
    const opened = running(composed);
    const app = new TextDecoder().decode(
      await world.files.read(opened.credential),
    );
    const daemon: Daemon = {
      under,
      socket: opened.socket,
      app,
      program,
      stop: () => runtime.dispose(),
    };
    await programmed(daemon);
    const home = await homeOf(daemon);
    await chosen(daemon, home, "reviewing");
    const lead = await startUnder(daemon, "noter", home);
    const token = tendyToken(daemon, 0);
    const note = async (act: string): Promise<string> => {
      const body = await rpcAnswer(daemon, "tools.call", token, {
        call: "keep.note",
        input: { act },
      });
      return doneWith(body, "checked", list(text))[0]!;
    };
    const startedHelper = JSON.parse(await note("start")) as Answer;
    const helper = startedBy(startedHelper);
    const looked = JSON.parse(await note("look")) as Json;
    const listed = (await linesOf(daemon)).find((one) => one.id === helper);
    const words =
      "aide is a helper keep starts for the Tendies it supervises, so a Tendy or the person never starts it";
    const byPerson = (
      await rpc(daemon, "tendies.start", daemon.app, {
        name: null,
        role: "aide",
        parent: home,
        brief: "",
        machine: "local",
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      })
    ).body;
    const leadSafety = async (value: Safety) =>
      rpc(daemon, "settings.write", daemon.app, {
        tendy: lead,
        id: "gate.safety",
        path: [],
        value,
        ...(value === "yolo" ? { typed: "let every call through" } : {}),
      });
    await leadSafety("yolo");
    const byTendy = (
      await rpc(daemon, "tools.call", token, {
        call: "crew.start",
        input: { role: "aide", brief: "Help keep.", place: "inside" },
      })
    ).body;
    await leadSafety("reviewing");
    const notAHelper = JSON.parse(await note("start-other")) as Answer;
    const ended = JSON.parse(await note("end")) as Json;
    const again = startedBy(JSON.parse(await note("start")) as Answer);
    const endedLead = (
      await rpc(daemon, "tendies.end", daemon.app, { tendy: lead, why: "done" })
    ).body;
    const left = (await linesOf(daemon)).map((one) => one.id);
    await daemon.stop();
    expect([
      helper !== null,
      looked,
      listed?.parent,
      listed?.role,
      listed?.helping,
    ]).toEqual([
      true,
      [{ role: "aide", parent: lead, helping: "keep" }],
      lead,
      "aide",
      "keep",
    ]);
    expect([byPerson, byTendy]).toEqual([
      { kind: "refused", refusal: { kind: { kind: "denied" }, why: words } },
      { kind: "refused", refusal: { kind: { kind: "denied" }, why: words } },
    ]);
    expect(notAHelper).toEqual({
      kind: "refused",
      refusal: {
        kind: { kind: "denied" },
        why: "keep starts only the helpers its supervises lists, and noter is not one: it lists aide",
      },
    });
    expect(ended).toEqual([{ kind: "done", done: { ended: helper } }]);
    expect([again !== null && again !== helper, endedLead, left]).toEqual([
      true,
      { kind: "done", done: { ended: lead } },
      [home],
    ]);
  });
});

describe("the composed daemon and the machines Home links", () => {
  test("Home told by --far links a machine at once when machines.linked names it, reads it connected, refuses a value the reader refuses without keeping it, and links it again at its next start", async () => {
    const under = await scratch();
    const far = farStandIn();
    const told: ThisMachine = {
      kind: "dialing",
      far: { kind: "told", far: FAR_COMMAND, reach: far.reach },
    };
    const reports: string[] = [];
    const made = await composedAs(told, under, reports);
    const first = await daemonOf(made, under);
    const written = await rpc(first, "settings.writeHere", first.app, {
      id: "machines.linked",
      path: [],
      value: { devbox: "devbox-host" },
    });
    const links = await leapedUntil(
      made.clock,
      async () => await rpcAnswer(first, "machines.links", first.app, {}),
      (seen) => seen[0]?.link.kind === "connected",
    );
    const bad = await rpc(first, "settings.writeHere", first.app, {
      id: "machines.linked",
      path: [],
      value: { local: "home-host" },
    });
    const listed = listedOf(
      (await rpc(first, "settings.listHere", first.app, {})).body,
    ).find(([id]) => id === "machines.linked");
    const reload = await rpc(first, "machines.press", first.app, {
      machine: "devbox",
      verb: "reload",
    });
    const reconnect = await rpc(first, "machines.press", first.app, {
      machine: "devbox",
      verb: "reconnect",
    });
    await first.stop();
    const second = await daemonOf(
      await composedAs(told, under, reports),
      under,
    );
    await second.stop();
    far.life.abort();
    expect([
      kindOfBody(written.body),
      links.map((one) => [one.machine, one.link.kind]),
    ]).toEqual(["done", [["devbox", "connected"]]]);
    expect([kindOfBody(bad.body), whyOfBody(bad.body), listed]).toEqual([
      "refused invalid",
      "machines.linked names local, which is this machine, the one you sit at: name each other machine by its own name",
      ["machines.linked", { devbox: "devbox-host" }, true],
    ]);
    expect([
      kindOfBody(reload.body),
      kindOfBody(reconnect.body),
      far.aliases,
      reports,
    ]).toEqual(["refused invalid", "done", ["devbox-host", "devbox-host"], []]);
  });

  test("a linked machine out of reach whose kept listing holds no Home lets a new Home start on its socket; one with nothing kept does not", async () => {
    const newHomeOn = async (daemon: Daemon): Promise<unknown> =>
      (await firstData(daemon)).data.machines[0];
    const linked = async (daemon: Daemon): Promise<void> =>
      void (await rpc(daemon, "settings.writeHere", daemon.app, {
        id: "machines.linked",
        path: [],
        value: { devbox: "devbox-host" },
      }));
    const outOfReach: ThisMachine = {
      kind: "dialing",
      far: { kind: "told", far: FAR_COMMAND, reach: () => fakePipe() },
    };
    const under = await scratch();
    const far = farStandIn();
    const made = await composedAs(
      {
        kind: "dialing",
        far: { kind: "told", far: FAR_COMMAND, reach: far.reach },
      },
      under,
      [],
    );
    const first = await socketOf(made, under);
    await linked(first);
    await leapedUntil(
      made.clock,
      () => newHomeOn(first),
      (seen) =>
        JSON.stringify(seen) ===
        JSON.stringify({
          kind: "here",
          machine: "local",
          newHome: { kind: "offered" },
          unreached: null,
        }),
    );
    await first.stop();
    far.life.abort();
    const kept = await socketOf(await composedAs(outOfReach, under, []), under);
    const trusted = await rpc(kept, "tendies.startHome", kept.app, {
      machine: "local",
    });
    await kept.stop();
    const bare = await scratch();
    const unknown = await socketOf(
      await composedAs(outOfReach, bare, []),
      bare,
    );
    await linked(unknown);
    const refusedHere = await rpc(unknown, "tendies.startHome", unknown.app, {
      machine: "local",
    });
    await unknown.stop();
    expect([kindOfBody(trusted.body), kindOfBody(refusedHere.body)]).toEqual([
      "done",
      "refused invalid",
    ]);
  });

  test("the machine you sit at answers a machine's sign-in itself, and refuses one for a machine it links none of, in words", async () => {
    const under = await scratch();
    const daemon = await daemonOf(await composedAs(UNTOLD, under, []), under);
    const begun = await rpc(daemon, "machines.signIn.begin", daemon.app, {
      machine: "devbox",
    });
    const status = await rpc(daemon, "machines.signIn.status", daemon.app, {
      machine: "devbox",
      key: "k-gone",
    });
    const underWay = await rpc(daemon, "machines.signIn.underWay", daemon.app, {
      machine: "devbox",
    });
    await daemon.stop();
    expect([readWhy(begun.body), readWhy(status.body), underWay.body]).toEqual([
      "This machine has no link to devbox.",
      "That sign-in has ended: press Start over for a new one.",
      null,
    ]);
  });

  test("Home started with neither --ships nor --far refuses a machines.linked naming a machine, keeps an empty one, and reports once at start a setting that already names one", async () => {
    const under = await scratch();
    const far = farStandIn();
    const untoldReports: string[] = [];
    const untold = await daemonOf(
      await composedAs(UNTOLD, under, untoldReports),
      under,
    );
    const named = await rpc(untold, "settings.writeHere", untold.app, {
      id: "machines.linked",
      path: [],
      value: { devbox: "devbox-host" },
    });
    const empty = await rpc(untold, "settings.writeHere", untold.app, {
      id: "machines.linked",
      path: [],
      value: {},
    });
    const links = await rpc(untold, "machines.links", untold.app, {});
    const { data } = await firstData(untold);
    await untold.stop();
    const told = await daemonOf(
      await composedAs(
        {
          kind: "dialing",
          far: { kind: "told", far: FAR_COMMAND, reach: far.reach },
        },
        under,
        [],
      ),
      under,
    );
    await rpc(told, "settings.writeHere", told.app, {
      id: "machines.linked",
      path: [],
      value: { devbox: "devbox-host" },
    });
    await told.stop();
    far.life.abort();
    const again = await daemonOf(
      await composedAs(UNTOLD, under, untoldReports),
      under,
    );
    await again.stop();
    expect([
      kindOfBody(named.body),
      whyOfBody(named.body),
      kindOfBody(empty.body),
      links.body,
    ]).toEqual([
      "refused invalid",
      "machines.linked names devbox, but this daemon was started with neither --ships nor --far, so it has nothing to put on another machine and links none",
      "done",
      [],
    ]);
    expect(data.machines).toEqual([
      {
        kind: "here",
        machine: "local",
        newHome: { kind: "runs", machine: "local" },
        unreached: null,
      },
    ]);
    expect(untoldReports).toEqual([
      "machines.linked as it stands is not followed: machines.linked names devbox, but this daemon was started with neither --ships nor --far, so it has nothing to put on another machine and links none",
    ]);
  });

  test("a daemon on a linked machine makes no root of its own and lists nothing before it hears from Home, links nothing, refuses presses as Home's to make, and serves no mail.collect over its link socket: mail is the table's", async () => {
    const under = await scratch();
    const credential = mintLinkCredential(realWorld());
    const daemon = await daemonOf(
      await composedAs(
        linkedAs(credential, () => {}),
        under,
        [],
      ),
      under,
    );
    const roster = (await rpc(daemon, "tendies.list", daemon.app, {})).body;
    const links = await rpc(daemon, "machines.links", daemon.app, {});
    const { data } = await firstData(daemon);
    const press = await rpc(daemon, "machines.press", daemon.app, {
      machine: "devbox",
      verb: "reconnect",
    });
    const life = new AbortController();
    const near = link(
      DEVBOX,
      socketPipe(installUnder(under).linkSocket, realWorld().sockets),
      credential,
      realWorld(),
      () => {},
      life.signal,
    );
    const collected = await near.request(
      "r-1",
      { kind: "tend" },
      "mail.collect",
      { done: [] },
      null,
    );
    const unknown = await near.request(
      "r-2",
      { kind: "tend" },
      "tendies.startHome",
      { machine: "devbox" },
      null,
    );
    life.abort();
    await daemon.stop();
    expect([roster, links.body, whyOfBody(press.body)]).toEqual([
      [],
      [],
      "devbox is not pressed here: links run from the machine you sit at, and this daemon is devbox's",
    ]);
    expect(data.machines).toEqual([
      {
        kind: "here",
        machine: "devbox",
        newHome: { kind: "waiting", machines: ["local"] },
        unreached: null,
      },
      {
        kind: "notConnected",
        machine: "local",
        lastConnected: null,
        reach: { kind: "trying" },
        redials: false,
      },
    ]);
    expect(
      collected.kind === "fault" ? collected.fault.reason : collected,
    ).toStartWith("this machine serves no mail.collect over its link");
    expect(unknown.kind === "fault" ? unknown.fault.reason : "").toContain(
      "tendies.startHome is the app's to call, with its own credential",
    );
  });

  test("a daemon on a linked machine still starting says over its link which build it runs and keeps the person's time zone told to it, and refuses every other call there until it has started", async () => {
    const under = await scratch();
    const credential = mintLinkCredential(realWorld());
    await startHeld(async ({ reached, letGo }) => {
      const starting = composedAs(
        linkedAs(credential, () => {}),
        under,
        [],
      );
      await reached;
      const life = new AbortController();
      const near = link(
        DEVBOX,
        socketPipe(installUnder(under).linkSocket, realWorld().sockets),
        credential,
        realWorld(),
        () => {},
        life.signal,
      );
      const asked = await near.request(
        "r-1",
        { kind: "tend" },
        FAR_BUILD,
        {},
        null,
      );
      const told = await near.request(
        "r-zone",
        { kind: "tend" },
        FAR_ZONE,
        "Asia/Tokyo",
        null,
      );
      const listed = await near.request(
        "r-2",
        { kind: "tend" },
        "tendies.list",
        {},
        null,
      );
      life.abort();
      letGo();
      const daemon = await daemonOf(await starting, under);
      const zone = await rpcAnswer(daemon, "stored.read", daemon.app, {
        key: PERSON_ZONE,
      });
      await daemon.stop();
      expect(zone).toEqual({ value: "Asia/Tokyo" });
      expect([
        asked.kind === "fault" ? asked.fault.reason : asked.value,
        told.kind === "fault" ? told.fault.reason : told.value,
        listed.kind === "fault" ? listed.fault.reason : listed.value,
      ]).toEqual([
        BUILD,
        "Asia/Tokyo",
        "tendies.list did not run: this machine's daemon has not finished starting, so it does not answer this over its link yet",
      ]);
    });
  });

  test("a daemon handed a credential takes its folder over from the daemon holding it, asking that one's process to stop; Home on a held folder is refused, naming the holder", async () => {
    const under = await scratch();
    const before = await composedAs(
      linkedAs(mintLinkCredential(realWorld()), () => {}),
      under,
      [],
    );
    running(before.composed);
    const home = await composedAs(UNTOLD, under, []);
    const asked: number[] = [];
    const after = await composedAs(
      linkedAs(mintLinkCredential(realWorld()), (pid) => {
        asked.push(pid);
        void before.runtime.dispose();
      }),
      under,
      [],
    );
    await after.runtime.dispose();
    await home.runtime.dispose();
    expect(home.composed).toEqual({
      kind: "refused",
      why: `${under}/state is held by the compose test: another daemon runs on this folder`,
    });
    expect([after.composed.kind, asked]).toEqual(["running", [1]]);
  });
});

describe("a daemon that starts again", () => {
  test("drops the parts naming no Tendy, with nothing asked of it, and keeps an archived Tendy's record and parts", async () => {
    const under = await scratch();
    const first = await daemonOf(await composedAs(UNTOLD, under, []), under);
    const tendy = await startBuilder(first);
    expect(
      kindOfBody(
        (
          await rpc(first, "tendies.end", first.app, {
            tendy,
            why: "done with it",
          })
        ).body,
      ),
    ).toBe("done");
    await first.stop();
    const record = partKey(["roster", "tendies", tendy]);
    const its = partKey(["descriptions", tendy]);
    const orphan = partKey([
      "descriptions",
      "t-0b5c9f6e-2d1a-4c3b-9e8f-7a6b5c4d3e2f",
    ]);
    const opened = await openWriter(
      realWorld(),
      `${under}/state`,
      "the compose test",
    );
    if (opened.kind !== "opened")
      throw new Error(`${under}/state did not open`);
    await opened.writer.commit(
      () =>
        new Map([
          [its, "kept"],
          [orphan, "kept"],
        ]),
    );
    await opened.writer.close();
    const again = await socketOf(
      await composedWith(
        ACCEPTANCE,
        () => imported,
        FAKE_REPO,
        UNTOLD,
        under,
        [],
        restingLeaps(),
      ),
      under,
    );
    const parts = await until(
      () => partsOf(again),
      (seen) => !seen.includes(orphan),
    );
    await again.stop();
    expect([record, its, orphan].map((part) => parts.includes(part))).toEqual([
      true,
      true,
      false,
    ]);
  });
});
