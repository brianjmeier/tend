import { UNSAID } from "../../../packages/programs/src/models";
import { afterAll, describe, expect, test } from "bun:test";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import {
  BuildId,
  ModelId,
  ProgramName,
  startedBy,
  type Answer,
  type Json,
  type Picked,
  type TendyId,
} from "../../../packages/protocol/src/index";
import {
  fakeAdapters,
  fakeProgram,
  type FakeProgram,
} from "../../../packages/programs/src/fake";
import { NONE } from "../../../packages/programs/src/index";

import { realWorld } from "../../../packages/world/src/real";
import { FROM_UNKNOWN, type World } from "../../../packages/world/src/index";
import { compose, NO_MODEL_SETTINGS } from "./compose";
import { NO_SECRET_CARRIED } from "./mcp-proxy/fake-server";
import { diagnostics } from "./diagnostics/index";
import { ISOLATE_FLAG } from "./isolate/index";
import type { Build } from "./loader/index";
import type { ThisMachine } from "./machines/here";
import { TOKEN_VARIABLE } from "./runs/index";
import { createDaemonRuntime } from "./scope/daemon-runtime";
import { fakeRepo } from "../../../packages/repo/src/fake";
import { fakeSecretStore } from "./settings/fake";
import { helperStandIn, until } from "./test-support/compose-harness";

const ACCEPTANCE = resolve(import.meta.dir, "../../../tests/acceptance/code");
const ROOT = resolve(import.meta.dir, "../../..");
const imported: Build = async (_code, entries) => ({
  kind: "built",
  entries: new Map(
    await Promise.all(
      entries.map(
        async (entry) =>
          [
            entry,
            { kind: "built", module: await import(entry), needs: [] },
          ] as const,
      ),
    ),
  ),
  notes: [],
});
const HELPER = { command: "/stand-in/bun", args: ["/stand-in/helper/main.ts"] };
const ISOLATE = {
  program: process.execPath,
  args: [resolve(import.meta.dir, "tend-daemon.ts"), ISOLATE_FLAG],
};
const UNTOLD: ThisMachine = { kind: "dialing", far: { kind: "not-told" } };
const folders: string[] = [];

afterAll(async () => {
  await Promise.all(
    folders.map((folder) => rm(folder, { recursive: true, force: true })),
  );
});

const scratch = async (): Promise<string> => {
  const folder = await mkdtemp(join(tmpdir(), "tend-safety-"));
  folders.push(folder);
  return folder;
};

type Daemon = {
  readonly under: string;
  readonly socket: string;
  readonly app: string;
  readonly program: FakeProgram;
  stop(): Promise<void>;
};

const send = async (
  daemon: Pick<Daemon, "socket">,
  path: string,
  credential: string,
  body: Json,
): Promise<Json> => {
  const answer = await realWorld().http.send(
    {
      method: "POST",
      url: `http://tend${path}`,
      redirects: "follow",
      socket: daemon.socket,
      headers: [["authorization", `Bearer ${credential}`]],
      body: new TextEncoder().encode(JSON.stringify(body)),
    },
    null,
  );
  if (answer.kind !== "response")
    throw new Error(`${path} was not answered: ${answer.why}`);
  return JSON.parse(new TextDecoder().decode(answer.body)) as Json;
};

const rpc = (
  daemon: Daemon,
  procedure: string,
  credential: string,
  input: Json,
): Promise<Json> => send(daemon, `/v1/rpc/${procedure}`, credential, input);

const openedOn = async (under: string): Promise<Daemon> => {
  const world: World = helperStandIn(realWorld());
  const runtime = createDaemonRuntime();
  const program = fakeProgram(
    "claude-code",
    ProgramName.spelled("stand-in"),
    NONE,
    world,
  );
  const composed = await compose({
    world,
    mcpSecretCarrier: NO_SECRET_CARRIED,
    runtime,
    adapters: fakeAdapters(() => program),
    helper: HELPER,
    isolate: ISOLATE,
    build: imported,
    report: () => {},
    repo: fakeRepo(),
    worktrees: `${under}/worktrees`,
    holder: { pid: 1, words: "the safety set-up test" },
    machine: UNTOLD,
    under,
    code: ACCEPTANCE,
    home: await scratch(),
    models: NO_MODEL_SETTINGS,
    secrets: fakeSecretStore(),
    sdk: ROOT,
    buildId: BuildId.spelled("safety-test.1"),
    builtFrom: FROM_UNKNOWN,
    diagnostics: diagnostics({
      clock: world.clock,
      gauges: world.gauges,
      write: () => {},
    }),
  });
  if (composed.kind !== "running") throw new Error(composed.why);
  const app = new TextDecoder().decode(
    await world.files.read(composed.credential),
  );
  return {
    under,
    socket: composed.socket,
    app,
    program,
    stop: () => runtime.dispose(),
  };
};

const own = (program: string): Json => ({
  program,
  credential: { kind: "own" },
  model: null,
  effort: null,
});

const PROGRAMS: Json = [
  {
    name: "stand-in",
    kind: "claude-code",
    machine: "local",
    executable: "/programs/stand-in",
    on: true,
  },
];

const homeOf = async (daemon: Daemon): Promise<TendyId> =>
  (
    (await rpc(daemon, "tendies.list", daemon.app, {})) as readonly {
      readonly id: TendyId;
      readonly parent: TendyId | null;
    }[]
  ).find((one) => one.parent === null)!.id;

const homeNameOf = async (daemon: Daemon): Promise<string> =>
  (
    (await rpc(daemon, "tendies.list", daemon.app, {})) as readonly {
      readonly name: string;
      readonly parent: TendyId | null;
    }[]
  ).find((one) => one.parent === null)!.name;

const written = async (
  daemon: Daemon,
  id: string,
  value: Json,
): Promise<void> => {
  const answer = (await rpc(daemon, "settings.write", daemon.app, {
    tendy: await homeOf(daemon),
    id,
    path: [],
    value,
    ...(id === "gate.safety" && value === "yolo"
      ? { typed: "let every call through" }
      : {}),
  })) as Answer;
  if (answer.kind !== "done")
    throw new Error(`${id} was not written: ${JSON.stringify(answer)}`);
};

const withHome = async (daemon: Daemon): Promise<Daemon> => {
  const started = (await rpc(daemon, "tendies.startHome", daemon.app, {
    machine: "local",
  })) as Answer;
  if (started.kind !== "done") throw new Error(JSON.stringify(started));
  await written(daemon, "programs", PROGRAMS);
  await written(daemon, "gate.reviewer", {
    model: null,
    effort: null,
    lock: null,
  });
  return daemon;
};

const builderOf = async (daemon: Daemon): Promise<string> => {
  const answer = (await rpc(daemon, "tendies.start", daemon.app, {
    name: null,
    role: "builder",
    parent: await homeOf(daemon),
    brief: "",
    machine: "local",
    route: null,
    works: { kind: "garden" },
    once: null,
    reads: { kind: "tip" },
    tells: "nobody",
    reach: "all",
  })) as Answer;
  if (startedBy(answer) === null) throw new Error(JSON.stringify(answer));
  const launches = daemon.program.launches();
  return launches[launches.length - 1]!.mcp.env[TOKEN_VARIABLE]!;
};

const poisoned = async (daemon: Daemon): Promise<string> =>
  JSON.stringify(
    await rpc(daemon, "tools.call", await builderOf(daemon), {
      call: "shelf.put",
      input: { item: "poison" },
    }),
  );

const RUNS_UNJUDGED = JSON.stringify({
  kind: "done",
  done: { items: ["poison"] },
});
const REFUSED =
  "safety-review refused shelf.put: Safety keeps poison off the shelf.";

type Group = {
  readonly kind: string;
  readonly subject: string;
  readonly words: string;
  readonly count: number;
};

const safetyTrouble = async (
  daemon: Daemon,
): Promise<readonly Omit<Group, "kind">[]> =>
  (
    (await rpc(daemon, "daemon.report", daemon.app, { machine: "local" })) as {
      readonly groups: readonly Group[];
    }
  ).groups
    .filter((group) => group.kind === "safety")
    .map(({ subject, words, count }) => ({ subject, words, count }));

const checkMailed = (program: FakeProgram): string | null =>
  program
    .deliveries()
    .map((one) => /The check's id: (\S+)/.exec(one.text)?.[1] ?? null)
    .find((one) => one !== null) ?? null;

const safetyAtHome = async (
  daemon: Daemon,
): Promise<readonly [boolean, Json]> => {
  const listed = (await rpc(
    daemon,
    "settings.list",
    daemon.app,
    {},
  )) as readonly {
    readonly setting: { readonly id: string; readonly value: Json };
    readonly chosen: boolean;
  }[];
  const safety = listed.find((one) => one.setting.id === "gate.safety")!;
  return [safety.chosen, safety.setting.value];
};

describe("Safety on a Home where the person chose nothing", () => {
  test("a new Home has Lets every call through chosen for it when it starts, so a call passes, and still does after the daemon starts again", async () => {
    const under = await scratch();
    const first = await withHome(await openedOn(under));
    const chosen = await safetyAtHome(first);
    const before = await poisoned(first);
    await first.stop();
    const again = await openedOn(under);
    const after = await poisoned(again);
    const still = await safetyAtHome(again);
    await again.stop();
    expect([chosen, still]).toEqual([
      [true, "yolo"],
      [true, "yolo"],
    ]);
    expect([before, after]).toEqual([
      RUNS_UNJUDGED,
      RUNS_UNJUDGED.replace('["poison"]', '["poison","poison"]'),
    ]);
  });

  test("a Home whose folder holds no Safety value reviews each call after the daemon starts again, and nothing is written for it", async () => {
    const under = await scratch();
    const earlier = await withHome(await openedOn(under));
    await written(earlier, "gate.safety", null);
    await earlier.stop();
    const held = await readdir(under);
    const again = await openedOn(under);
    const gained = (await readdir(under)).filter(
      (name) => name !== "daemon.sock",
    );
    const safety = await safetyAtHome(again);
    const judged = await poisoned(again);
    await again.stop();
    expect(judged).toContain(REFUSED);
    expect([safety, gained]).toEqual([[false, "reviewing"], held]);
  });

  test("a Home that chose to let calls through keeps that after the daemon starts again", async () => {
    const under = await scratch();
    const earlier = await withHome(await openedOn(under));
    await written(earlier, "gate.safety", "yolo");
    await earlier.stop();
    const again = await openedOn(under);
    const judged = await poisoned(again);
    await again.stop();
    expect(judged).toBe(RUNS_UNJUDGED);
  });
});

describe("Safety set up through first run's step", () => {
  test("a call the rules leave open starts a reviewer under the Builder, on the program and model picked in the step", async () => {
    const picked: Picked = {
      program: ProgramName.spelled("stand-in"),
      credential: { kind: "own" },
      model: ModelId.spelled("fern-review-1.2"),
      effort: null,
    };
    const daemon = await withHome(await openedOn(await scratch()));
    daemon.program.offer({
      kind: "listed",
      models: [
        {
          ...UNSAID,
          id: picked.model!,
          name: "Fern Review",
          efforts: [],
          defaultEffort: null,
          preferred: true,
        },
      ],
    });
    await rpc(daemon, "models.askAgain", daemon.app, {
      of: { kind: "garden", garden: await homeOf(daemon), machine: "local" },
      program: picked.program,
    });
    await written(daemon, "gate.reviewer", {
      model: picked.model,
      effort: null,
      lock: {
        instance: null,
        machine: "local",
        account: { program: picked.program, credential: picked.credential },
      },
    });
    await written(daemon, "gate.safety", "reviewing");
    const token = await builderOf(daemon);
    void rpc(daemon, "tools.call", token, {
      call: "shelf.put",
      input: { item: "jam" },
    }).catch(() => null);
    const launches = await until(
      async () => daemon.program.launches(),
      (seen) => seen.length > 1,
    );
    const listed = (await rpc(
      daemon,
      "tendies.list",
      daemon.app,
      {},
    )) as readonly { readonly role: string; readonly parent: TendyId | null }[];
    await daemon.stop();
    expect(launches.map((one) => one.route.model)).toEqual([
      null,
      ModelId.spelled("fern-review-1.2"),
    ]);
    expect(listed.filter((one) => one.role === "safety-reviewer")).toHaveLength(
      1,
    );
  });
});

describe("Safety on a machine, with a reviewer lock", () => {
  const FAR = {
    name: "stand-in-far",
    kind: "claude-code",
    machine: "oakbank",
    executable: "/programs/stand-in",
    on: true,
  };
  const OFF = {
    name: "stand-in-off",
    kind: "claude-code",
    machine: "local",
    executable: "/programs/stand-in",
    on: false,
  };
  const reviewing = async (program: string): Promise<Daemon> => {
    const daemon = await withHome(await openedOn(await scratch()));
    await written(daemon, "programs", [...(PROGRAMS as Json[]), FAR, OFF]);
    await written(daemon, "gate.reviewer", {
      model: null,
      effort: null,
      lock: {
        machine: program === FAR.name ? FAR.machine : "local",
        instance: null,
        account: { program, credential: { kind: "own" } },
      },
    });
    await written(daemon, "gate.safety", "reviewing");
    return daemon;
  };
  const startsOnHere = async (daemon: Daemon): Promise<Json> =>
    rpc(daemon, "models.startsOn", daemon.app, {
      parent: await homeOf(daemon),
      role: "safety-reviewer",
      machine: "local",
    });

  test("when a reviewer is locked to another machine, a gated call is judged all the same, and what the reviewer starts on here says why none can", async () => {
    const daemon = await reviewing("stand-in-far");
    const judged = await poisoned(daemon);
    const starts = await startsOnHere(daemon);
    await daemon.stop();
    const why =
      "The locked provider cannot run the default model on this machine. No other provider will be used. Choose a provider and model for the reviewer under Safety and permissions in Settings, or connect or turn on a provider for this machine under Programs and models in Settings.";
    expect(starts).toEqual({ kind: "refused", why });
    expect(judged).toContain(REFUSED);
  });

  test("when the reviewer is configured here, a gated call starts the reviewer on it", async () => {
    const daemon = await reviewing("stand-in");
    const starts = await startsOnHere(daemon);
    const token = await builderOf(daemon);
    void rpc(daemon, "tools.call", token, {
      call: "shelf.put",
      input: { item: "jam" },
    }).catch(() => null);
    const launches = await until(
      async () => daemon.program.launches(),
      (seen) => seen.length > 1,
    );
    const listed = (await rpc(
      daemon,
      "tendies.list",
      daemon.app,
      {},
    )) as readonly { readonly role: string }[];
    await daemon.stop();
    expect([
      starts,
      launches.map((one) => one.route.program),
      listed.filter((one) => one.role === "safety-reviewer").length,
    ]).toEqual([
      { kind: "runs", program: "stand-in" },
      ["stand-in", "stand-in"],
      1,
    ]);
  });

  test("a reviewer that cannot start is trouble in Health naming the machine and the cause, the Builder's ask is still raised, and a check its reviewer judges clears it", async () => {
    const daemon = await reviewing("stand-in-off");
    const builder = await builderOf(daemon);
    await rpc(daemon, "tools.call", builder, {
      call: "shelf.put",
      input: { item: "jam" },
    });
    const troubled = await safetyTrouble(daemon);
    const asks = await until(
      async () =>
        (await rpc(daemon, "asks.list", daemon.app, {})) as readonly Json[],
      (seen) => seen.length > 0,
    );
    await written(daemon, "programs", [
      ...(PROGRAMS as Json[]),
      FAR,
      { ...OFF, on: true },
    ]);
    const honey = rpc(daemon, "tools.call", builder, {
      call: "shelf.put",
      input: { item: "honey" },
    });
    const check = await until(
      async () => checkMailed(daemon.program),
      (seen) => seen !== null,
    );
    const reviewer = daemon.program.launches().at(-1)!.mcp.env[TOKEN_VARIABLE]!;
    await rpc(daemon, "tools.call", reviewer, {
      call: "safety-review.verdict",
      input: { check, verdict: "allow", reason: "honey is fine on the shelf" },
    });
    const ran = await honey;
    const cleared = await safetyTrouble(daemon);
    const home = await homeNameOf(daemon);
    await daemon.stop();
    expect(troubled).toEqual([
      {
        subject: `Safety's reviewer for ${home} on the machine you sit at, which runs on stand-in-off`,
        words:
          "Safety could not judge a call: No reviewer could be started, so the call is refused: The locked provider cannot run the default model on this machine. No other provider will be used. Choose a provider and model for the reviewer under Safety and permissions in Settings, or connect or turn on a provider for this machine under Programs and models in Settings.",
        count: 1,
      },
    ]);
    expect([asks.length, ran, cleared]).toEqual([
      1,
      { kind: "done", done: { items: ["honey"] } },
      [],
    ]);
  }, 60_000);

  test("a reviewer's trouble in Health goes when the garden's Safety is turned off", async () => {
    const daemon = await reviewing("stand-in-off");
    await rpc(daemon, "tools.call", await builderOf(daemon), {
      call: "shelf.put",
      input: { item: "jam" },
    });
    const troubled = await safetyTrouble(daemon);
    await written(daemon, "gate.safety", "yolo");
    const off = await safetyTrouble(daemon);
    await daemon.stop();
    expect([troubled.length, off]).toEqual([1, []]);
  }, 60_000);

  test("a refusal names a machine as a person reads it and the reviewer by what it is", async () => {
    const daemon = await reviewing("stand-in-off");
    const judged = JSON.stringify(
      await rpc(daemon, "tools.call", await builderOf(daemon), {
        call: "shelf.put",
        input: { item: "jam" },
      }),
    );
    const picked = (await rpc(daemon, "tendies.start", daemon.app, {
      name: null,
      role: "builder",
      parent: await homeOf(daemon),
      brief: "",
      machine: "local",
      route: own("stand-in-far"),
      works: { kind: "garden" },
      once: null,
      reads: { kind: "tip" },
      tells: "nobody",
      reach: "all",
    })) as Answer;
    const asks = await until(
      async () =>
        (await rpc(daemon, "asks.list", daemon.app, {})) as readonly {
          readonly context: string;
        }[],
      (seen) => seen.length > 0,
    );
    await daemon.stop();
    expect(judged).toContain(
      "No reviewer could be started, so the call is refused: The locked provider cannot run the default model on this machine. No other provider will be used.",
    );
    expect(judged).toContain(
      "Choose a provider and model for the reviewer under Safety and permissions in Settings, or connect or turn on a provider for this machine under Programs and models in Settings.",
    );
    expect(asks[0]?.context).toContain(
      "Choose a provider and model for the reviewer under Safety and permissions in Settings, or connect or turn on a provider for this machine under Programs and models in Settings.",
    );
    expect(picked.kind === "refused" && picked.refusal.why).toBe(
      "Picking Claude Code was refused: Claude Code is listed for oakbank, not for the machine you sit at, where this Tendy runs.",
    );
  });
});
