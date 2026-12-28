import { afterAll, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import {
  BuildId,
  keptFallbacksOf,
  pickedCredential,
  ProgramName,
  startedBy,
  type Answer,
  type Json,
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
import { FROM_UNKNOWN, type World } from "../../../packages/world/src/index";
import { compose, NO_MODEL_SETTINGS } from "./compose";
import { NO_SECRET_CARRIED } from "./mcp-proxy/fake-server";
import { diagnostics } from "./diagnostics/index";
import { ISOLATE_FLAG } from "./isolate/index";
import type { Build } from "./loader/index";
import type { ThisMachine } from "./machines/here";
import { TOKEN_VARIABLE } from "./runs/index";
import { createDaemonRuntime } from "./scope/daemon-runtime";
import { fakeSecretStore } from "./settings/fake";
import { helperStandIn } from "./test-support/compose-harness";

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
  const folder = await mkdtemp(join(tmpdir(), "tend-stored-"));
  folders.push(folder);
  return folder;
};

type Daemon = {
  readonly socket: string;
  readonly app: string;
  readonly program: FakeProgram;
  stop(): Promise<void>;
};

type Sent = { readonly status: number; readonly body: Json };

const sent = async (
  daemon: Daemon,
  procedure: string,
  credential: string,
  input: Json,
): Promise<Sent> => {
  const answer = await realWorld().http.send(
    {
      method: "POST",
      url: `http://tend/v1/rpc/${procedure}`,
      redirects: "follow",
      socket: daemon.socket,
      headers: [["authorization", `Bearer ${credential}`]],
      body: new TextEncoder().encode(JSON.stringify(input)),
    },
    null,
  );
  if (answer.kind !== "response")
    throw new Error(`${procedure} was not answered: ${answer.why}`);
  return {
    status: answer.status,
    body: JSON.parse(new TextDecoder().decode(answer.body)) as Json,
  };
};

const rpc = async (
  daemon: Daemon,
  procedure: string,
  input: Json,
): Promise<Json> => (await sent(daemon, procedure, daemon.app, input)).body;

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
    holder: { pid: 1, words: "the stored facts test" },
    machine: UNTOLD,
    under,
    code: ACCEPTANCE,
    home: await scratch(),
    models: NO_MODEL_SETTINGS,
    secrets: fakeSecretStore(),
    sdk: ROOT,
    buildId: BuildId.spelled("stored-test.1"),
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
    socket: composed.socket,
    app,
    program,
    stop: () => runtime.dispose(),
  };
};

const PROGRAMS: Json = [
  {
    name: "stand-in",
    kind: "claude-code",
    machine: "local",
    executable: "/programs/stand-in",
    on: true,
  },
];

const ladderMaps = (): Json => {
  const read = keptFallbacksOf(
    pickedCredential,
    (a, b) => JSON.stringify(a) === JSON.stringify(b),
    String,
  )({
    name: "stand-in",
    rungs: [
      {
        program: "stand-in",
        credential: { kind: "own" },
        model: null,
        effort: null,
      },
    ],
    onWarning: "stay",
    returnOnReset: true,
    onRefusal: null,
    serves: ["rest"],
  });
  if (read.kind === "refused") throw new Error(read.why);
  return read.value.maps;
};

const chosen = async (
  daemon: Daemon,
  id: string,
  value: Json,
): Promise<void> => {
  const written = (await rpc(daemon, "settings.write", {
    tendy: await homeOf(daemon),
    id,
    path: [],
    value,
  })) as Answer;
  if (written.kind !== "done") throw new Error(JSON.stringify(written));
};

const homeOf = async (daemon: Daemon): Promise<TendyId> =>
  (
    (await rpc(daemon, "tendies.list", {})) as readonly {
      readonly id: TendyId;
      readonly parent: TendyId | null;
    }[]
  ).find((one) => one.parent === null)!.id;

const tendyToken = async (daemon: Daemon): Promise<string> => {
  const started = (await rpc(daemon, "tendies.startHome", {
    machine: "local",
  })) as Answer;
  if (started.kind !== "done") throw new Error(JSON.stringify(started));
  await chosen(daemon, "programs", PROGRAMS);
  await chosen(daemon, "models.ladders", ladderMaps());
  const builder = (await rpc(daemon, "tendies.start", {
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
  if (startedBy(builder) === null) throw new Error(JSON.stringify(builder));
  return daemon.program.launches().at(-1)!.mcp.env[TOKEN_VARIABLE]!;
};

const SEEN: Json = { cards: ["first card", "second card"] };

const refusalOf = (answer: Json): string =>
  (answer as { readonly refusal: { readonly why: string } }).refusal.why;

describe("the daemon stores small facts for the person under a name", () => {
  test("a fact stored from one connection is read from another, and a write of nothing removes it", async () => {
    const daemon = await openedOn(await scratch());
    const unread = await rpc(daemon, "stored.read", { key: "seen" });
    const stored = await rpc(daemon, "stored.write", {
      key: "seen",
      value: SEEN,
    });
    const read = await rpc(daemon, "stored.read", { key: "seen" });
    const removed = await rpc(daemon, "stored.write", {
      key: "seen",
      value: null,
    });
    const gone = await rpc(daemon, "stored.read", { key: "seen" });
    await daemon.stop();
    expect([unread, read, gone]).toEqual([
      { value: null },
      { value: SEEN },
      { value: null },
    ]);
    expect([stored, removed]).toEqual([
      { kind: "done", done: { stored: "seen" } },
      { kind: "done", done: { removed: "seen" } },
    ]);
  });

  test("a follower hears another connection's write without asking again, and what it has not heard yet at once", async () => {
    const daemon = await openedOn(await scratch());
    const following = rpc(daemon, "stored.next", {
      follower: "window one",
      held: [{ key: "folded", heard: { kind: "heard", value: null } }],
    });
    await rpc(daemon, "stored.write", { key: "folded", value: true });
    const heard = await following;
    const already = await rpc(daemon, "stored.next", {
      follower: "window one",
      held: [
        { key: "seen", heard: { kind: "heard", value: null } },
        { key: "folded", heard: { kind: "nothing" } },
      ],
    });
    await daemon.stop();
    expect([heard, already]).toEqual([
      { kind: "changed", key: "folded", value: true },
      { kind: "changed", key: "folded", value: true },
    ]);
  });

  test("a newer wait from the same follower ends its older one at once, and another follower's wait stays open", async () => {
    const daemon = await openedOn(await scratch());
    const older = rpc(daemon, "stored.next", {
      follower: "window one",
      held: [{ key: "folded", heard: { kind: "heard", value: null } }],
    });
    const other = rpc(daemon, "stored.next", {
      follower: "window two",
      held: [{ key: "folded", heard: { kind: "heard", value: null } }],
    });
    const newer = rpc(daemon, "stored.next", {
      follower: "window one",
      held: [
        { key: "folded", heard: { kind: "heard", value: null } },
        { key: "seen", heard: { kind: "heard", value: null } },
      ],
    });
    const replaced = await older;
    await rpc(daemon, "stored.write", { key: "seen", value: SEEN });
    await rpc(daemon, "stored.write", { key: "folded", value: true });
    const answered = await Promise.all([newer, other]);
    const freed = await rpc(daemon, "stored.next", {
      follower: "window one",
      held: [],
    });
    await daemon.stop();
    expect([replaced, ...answered, freed]).toEqual([
      { kind: "replaced" },
      { kind: "changed", key: "seen", value: SEEN },
      { kind: "changed", key: "folded", value: true },
      { kind: "unchanged" },
    ]);
  });

  test("a wait cut by the daemon starting again, asked again, answers with what is kept", async () => {
    const under = await scratch();
    const first = await openedOn(under);
    await rpc(first, "stored.write", { key: "folded", value: false });
    const cut = rpc(first, "stored.next", {
      follower: "window one",
      held: [{ key: "folded", heard: { kind: "heard", value: false } }],
    }).catch(() => null);
    await first.stop();
    const again = await openedOn(under);
    await rpc(again, "stored.write", { key: "folded", value: true });
    const asked = await rpc(again, "stored.next", {
      follower: "window one",
      held: [{ key: "folded", heard: { kind: "heard", value: false } }],
    });
    await cut;
    await again.stop();
    expect(asked).toEqual({ kind: "changed", key: "folded", value: true });
  });

  test("a wait past its bounds is refused with the reason", async () => {
    const daemon = await openedOn(await scratch());
    const many = Array.from({ length: 65 }, (_, one) => ({
      key: `fact ${one}`,
      heard: { kind: "nothing" },
    }));
    const tried = await Promise.all([
      sent(daemon, "stored.next", daemon.app, { follower: "", held: [] }),
      sent(daemon, "stored.next", daemon.app, {
        follower: "w".repeat(201),
        held: [],
      }),
      sent(daemon, "stored.next", daemon.app, {
        follower: "window one",
        held: many,
      }),
      sent(daemon, "stored.next", daemon.app, {
        follower: "window one",
        held: [{ key: "", heard: { kind: "nothing" } }],
      }),
    ]);
    await daemon.stop();
    expect(
      tried.map(
        (one) =>
          (one.body as { readonly error: { readonly why: string } }).error.why,
      ),
    ).toEqual([
      "A follower needs a name, and this one has none.",
      "A follower's name is at most 200 bytes, and this one is 201 bytes.",
      "One wait follows at most 64 facts, and this one follows 65.",
      "A stored fact needs a name, and this one has none.",
    ]);
  });

  test("a fact over the bound is refused with the reason, and nothing is stored", async () => {
    const daemon = await openedOn(await scratch());
    const large = await rpc(daemon, "stored.write", {
      key: "large",
      value: "x".repeat(16 * 1024),
    });
    const unnamed = await rpc(daemon, "stored.write", { key: "", value: true });
    const long = await rpc(daemon, "stored.write", {
      key: "n".repeat(201),
      value: true,
    });
    const read = await rpc(daemon, "stored.read", { key: "large" });
    await daemon.stop();
    expect([refusalOf(large), refusalOf(unnamed), refusalOf(long)]).toEqual([
      "A stored fact holds at most 16384 bytes, and this one is 16386 bytes: store less under one name.",
      "A stored fact needs a name, and this one has none.",
      "A stored fact's name is at most 200 bytes, and this one is 201 bytes.",
    ]);
    expect(read).toEqual({ value: null });
  });

  test("past the bound on how many facts there are, a new name is refused and a stored one still changes", async () => {
    const daemon = await openedOn(await scratch());
    for (let one = 0; one < 256; one += 1)
      await rpc(daemon, "stored.write", { key: `fact ${one}`, value: one });
    const another = await rpc(daemon, "stored.write", {
      key: "one more",
      value: true,
    });
    const changed = await rpc(daemon, "stored.write", {
      key: "fact 7",
      value: "seven",
    });
    await daemon.stop();
    expect(refusalOf(another)).toBe(
      "Tend stores at most 256 facts, and all 256 are taken: remove one before storing another under a new name.",
    );
    expect(changed).toEqual({ kind: "done", done: { stored: "fact 7" } });
  });

  test("facts survive the daemon starting again", async () => {
    const under = await scratch();
    const first = await openedOn(under);
    await rpc(first, "stored.write", { key: "seen", value: SEEN });
    await first.stop();
    const again = await openedOn(under);
    const read = await rpc(again, "stored.read", { key: "seen" });
    await again.stop();
    expect(read).toEqual({ value: SEEN });
  });

  test("a Tendy, by the credential its run was given, reaches none of it", async () => {
    const daemon = await openedOn(await scratch());
    const token = await tendyToken(daemon);
    const tried = await Promise.all(
      ["stored.read", "stored.write", "stored.next"].map((procedure) =>
        sent(
          daemon,
          procedure,
          token,
          procedure === "stored.next"
            ? { follower: "window one", held: [] }
            : { key: "seen", value: true },
        ),
      ),
    );
    await daemon.stop();
    expect(tried.map((one) => one.status)).toEqual([401, 401, 401]);
    expect(
      tried.map(
        (one) =>
          (one.body as { readonly error: { readonly why: string } }).error.why,
      ),
    ).toEqual([
      "stored.read is the app's to call, with its own credential",
      "stored.write is the app's to call, with its own credential",
      "stored.next is the app's to call, with its own credential",
    ]);
  });
});
