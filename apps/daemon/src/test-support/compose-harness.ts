import { fakeSsh, type FakeSsh } from "../../../../toolkits/tunnels/fixtures";
import { SW_VERS } from "../overlay/captures";
import { ISOLATE_FLAG, type IsolateCommand } from "../isolate/index";
import { mkdtempSync, rmSync } from "node:fs";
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
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  type Call,
  questionsOf,
  BuildId,
  isRecord,
  keptFallbacksOf,
  pickedCredential,
  ModelId,
  ProgramName,
  startedBy,
  TendyId,
  type Answer,
  type Hand,
  type Json,
  type ListedSetting,
  type TendyLine,
  type TranscriptRow,
  SayId,
  SEGMENT_BYTES,
  type WholeSegment,
  PROCEDURES,
  type AnswerOf,
  type Decoder,
  type Download,
  type ProcedureName,
  list,
  answer as answerCodec,
  listedSetting,
} from "../../../../packages/protocol/src/index";
import { decoded } from "../../../../packages/protocol/test-support/decoded";
import {
  fakeAdapters,
  fakeProgram,
  type FakeProgram,
} from "../../../../packages/programs/src/fake";
import { done, refused } from "../../../../packages/tend/src/answers";
import * as tendSdk from "../../../../packages/tend/src/index";
import type { GatedCall, Told } from "../../../../packages/tend/src/ports";
import {
  Effort,
  NONE,
  type Capabilities,
} from "../../../../packages/programs/src/index";
import { UNSAID } from "../../../../packages/programs/src/models";
import { fakePipe } from "../../../../packages/pipe/src/fake";
import type { Channel, Pipe } from "../../../../packages/pipe/src/index";
import { fakeRepo } from "../../../../packages/repo/src/fake";
import {
  parseRemote,
  type Remote,
  type Repo,
} from "../../../../packages/repo/src/index";
import { GITHUB } from "../../../../packages/world/src/github";
import { gitRepo } from "../../../../packages/repo/src/real";
import type { Data } from "../../../../packages/view/src/index";
import { type Line } from "../../../../packages/client/src/index";
import {
  FAKE_START,
  manualClock,
  resting,
  type ManualClock,
  type Resting,
} from "../../../../packages/world/src/fake";
import {
  parseBranch,
  parseCommitId,
  type Branch,
  type BuiltFrom,
  type Command,
  type HttpAnswer,
  type HttpRequest,
  type MachineId,
  type Clock,
  type Cryptography,
  type Lines,
  type Output,
  type Sockets,
  type World,
} from "../../../../packages/world/src/index";
import { installUnder } from "../../../../packages/world/src/install";
import { realWorld } from "../../../../packages/world/src/real";
import { compose, NO_MODEL_SETTINGS, type Composed } from "../compose";
import type { Safety } from "../gate/index";
import { type Build } from "../loader/index";
import {
  farLink,
  handedLinkCredential,
  linkServing,
  type Link,
  type LinkCredential,
  type ListedAt,
} from "../link/index";
import type { ThisMachine } from "../machines/here";
import {
  FAR_LISTED,
  farListing,
  LISTED_WAIT_MS,
  RESTS_AT_MOST_MS,
  type FarListing,
} from "../machines/listings";
import { keptListings } from "../machines/kept-listings";
import { ASKS_FIRST } from "../machines/asks-first";
import { ASK_AGAIN_MS } from "../machines/waiting";
import { cachedRealBuild } from "../test-support/cached-build";
import { pointsAt } from "../loader/sdk";
import { sealedClient, type SealedClient } from "../phone/test-support/phone";
import { TOKEN_VARIABLE } from "../runs/index";
import { readState, type Doc, type PartKey } from "../state/index";
import { diagnostics, type Diagnostics } from "../diagnostics/index";
import {
  createDaemonRuntime,
  type DaemonRuntime,
} from "../scope/daemon-runtime";
import { serially } from "../scope/serial";
import { fakeSecretStore } from "../settings/fake";
import type { SecretStore } from "../settings/index";
import { fetchOver } from "../mcp-proxy/index";
import {
  fakeOAuthMcpServer,
  type FakeClients,
  type FakeOAuthMcpServer,
  type FakeTool,
} from "../mcp-proxy/fake-server";
import { worktrees } from "../worktrees/index";
import { FAR_HOME, FAR_HOME_BACK, FAR_HOME_COPY } from "../tendies/home-move";

export const BOARD_KIT = resolve(import.meta.dir, "../../../../toolkits/board");
// The app carries this package beside the toolkits that import it.
const carriesLeasehold = async (code: string): Promise<void> => {
  await mkdir(`${code}/node_modules`, { recursive: true });
  await symlink(
    resolve(import.meta.dir, "../../../../node_modules/leasehold"),
    `${code}/node_modules/leasehold`,
  );
};

export const DATABASES_KIT = resolve(
  import.meta.dir,
  "../../../../toolkits/databases",
);
export const REFUSED_LISTED = `import { defineToolkit } from "tend"

export default defineToolkit({
  id: "safety-rules",
  name: "Safety rules",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {},
  listens: [],
  words: {}, publishes: { refused: { shape: "list", every: 60_000, params: [], read: async () => ({ from: "Safety", items: [] }) } },
  base: false,
  supervises: null,
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
})
`;
export const boardBeside = async (code: string): Promise<void> => {
  await rm(`${code}/toolkits/board.ts`, { force: true });
  await cp(BOARD_KIT, `${code}/toolkits/board`, {
    recursive: true,
    filter: (from) => !from.endsWith(".test.ts"),
  });
  await carriesLeasehold(code);
  await cp(DATABASES_KIT, `${code}/toolkits/databases`, {
    recursive: true,
    filter: (from) => !from.endsWith(".test.ts") && !from.endsWith("/check.ts"),
  });
  await writeFile(`${code}/toolkits/safety-rules.ts`, REFUSED_LISTED);
};
export const sayOf = (words: string): SayId =>
  SayId.spelled(
    `say-${words.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "")}`,
  );
export const ACCEPTANCE = resolve(
  import.meta.dir,
  "../../../../tests/acceptance/code",
);
export const ROOT = resolve(import.meta.dir, "../../../..");
export const SDK = {
  modules: { tend: tendSdk },
  point: pointsAt(realWorld().files, { kind: "tree", root: ROOT }),
};
export const cachedBuild = cachedRealBuild(SDK);
export const realBuild = (outdir: string, _sdk: typeof SDK): Build =>
  cachedBuild(outdir);
export const imported: Build = async (_code, entries) => ({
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
export const HELPER = {
  command: "/stand-in/bun",
  args: ["/stand-in/helper/main.ts"],
};
export const ISOLATE: IsolateCommand = {
  program: process.execPath,
  args: [resolve(import.meta.dir, "../tend-daemon.ts"), ISOLATE_FLAG],
};
export const MODEL_ARGUMENTS: Readonly<Record<string, Json>> = {
  tendy_listen: {
    id: "quiet",
    every: 60000,
    when: "async () => null",
    then: "async () => null",
  },
  shelf_put: { item: "jam" },
  tendy_takeRole: { role: "fixer" },
  garden_leaveResult: {
    outcome: "approved",
    words: "The shelf holds; the jam lid is tight.",
  },
};
export const folders: string[] = [];
export const HOLDER = { pid: 1, words: "the compose test" };
export const UNTOLD: ThisMachine = {
  kind: "dialing",
  far: { kind: "not-told" },
};
export const BUILD = BuildId.spelled("compose-test.1");
export const MADE_FROM = "5e7a9c1b3d5f70829a4b6c8d0e2f4a6b8c0d2e4f";
export const BUILT_FROM = ((): BuiltFrom => {
  const commit = parseCommitId(MADE_FROM);
  if (typeof commit !== "string") throw new Error("the commit is no commit");
  return { kind: "commit", commit };
})();
export const diagnosed = (world: Pick<World, "clock" | "gauges">) => {
  const lines: string[] = [];
  return {
    lines,
    diagnostics: diagnostics({
      clock: world.clock,
      gauges: world.gauges,
      write: (line) => {
        lines.push(line);
      },
    }),
  };
};
export const scratch = async (): Promise<string> => {
  const folder = await mkdtemp(join(tmpdir(), "tend-daemon-"));
  folders.push(folder);
  return folder;
};
const sharedFolders: string[] = [];
let sharedCleanup = false;
const ensureSharedCleanup = (): void => {
  if (sharedCleanup) return;
  sharedCleanup = true;
  process.on("exit", () => {
    for (const folder of sharedFolders)
      rmSync(folder, { recursive: true, force: true });
  });
};
export const processScratch = async (
  prefix = "tend-shared-",
): Promise<string> => {
  ensureSharedCleanup();
  const folder = await mkdtemp(join(tmpdir(), prefix));
  sharedFolders.push(folder);
  return folder;
};
const codeCache = new Map<string, Promise<string>>();
export const cachedCode = (
  key: string,
  build: (folder: string) => Promise<void>,
): Promise<string> => {
  const existing = codeCache.get(key);
  if (existing !== undefined) return existing;
  const pending = (async () => {
    const folder = await processScratch("tend-code-");
    await build(folder);
    cachedBuild.markImmutable(folder);
    return folder;
  })();
  codeCache.set(key, pending);
  return pending;
};
const templateCache = new Map<string, Promise<string>>();
export const cachedTemplate = (
  key: string,
  build: (folder: string) => Promise<void>,
): Promise<string> => {
  const existing = templateCache.get(key);
  if (existing !== undefined) return existing;
  const pending = (async () => {
    const folder = await processScratch("tend-tpl-");
    await build(folder);
    return folder;
  })();
  templateCache.set(key, pending);
  return pending;
};
export const ended = (code: number): Output => ({
  exit: { kind: "code", code },
  stdout: new Uint8Array(),
  stderr: new Uint8Array(),
});
const NO_SW_VERS: Output = {
  exit: { kind: "not-started", why: `no program at ${SW_VERS}` },
  stdout: new Uint8Array(),
  stderr: new Uint8Array(),
};
/** A home with nothing in it, so what a person set up on this machine never reaches a test. */
const emptyHome = (): string => {
  const home = mkdtempSync(join(tmpdir(), "tend-home-"));
  folders.push(home);
  return home;
};

export const helperStandIn = (real: World): World => {
  const run = async (
    cmd: Command,
    signal: AbortSignal | null,
  ): Promise<Output> => {
    if (cmd.program === SW_VERS) return NO_SW_VERS;
    if (
      cmd.program === "gh" ||
      (cmd.program === "git" && cmd.args[0] === "credential")
    )
      return ended(1);
    if (cmd.program !== HELPER.command) return real.processes.run(cmd, signal);
    const socket = cmd.args[cmd.args.indexOf("--socket") + 1]!;
    const token = cmd.env.find(([name]) => name === TOKEN_VARIABLE)?.[1] ?? "";
    const message = JSON.parse(new TextDecoder().decode(cmd.stdin)) as {
      params: { name: string; arguments: Json };
    };
    const sent = {
      ...message,
      params: {
        ...message.params,
        arguments:
          MODEL_ARGUMENTS[message.params.name] ?? message.params.arguments,
      },
    };
    const answer = await real.http.send(
      {
        method: "POST",
        url: "http://tend/v1/mcp",
        socket,
        redirects: "follow",
        headers: [
          ["authorization", `Bearer ${token}`],
          ["content-type", "application/json"],
        ],
        body: new TextEncoder().encode(JSON.stringify(sent)),
      },
      signal,
    );
    if (answer.kind !== "response" || answer.status !== 200) return ended(2);
    const reply = JSON.parse(new TextDecoder().decode(answer.body)) as {
      result: { isError: boolean };
    };
    return ended(reply.result.isError ? 1 : 0);
  };
  const home = emptyHome();
  const env = {
    ...real.env,
    var: (name: string) =>
      name === "HOME"
        ? home
        : name === "CLAUDE_CONFIG_DIR"
          ? null
          : real.env.var(name),
  };
  return { ...real, env, processes: { ...real.processes, run } };
};
export type Daemon = {
  readonly under: string;
  readonly socket: string;
  readonly app: string;
  readonly program: FakeProgram;
  stop(): Promise<void>;
};
export const ownRung = (program: string): Json => ({
  program,
  credential: { kind: "own" },
  model: null,
  effort: null,
});
export const STAND_IN_PROGRAMS: Json = [
  {
    name: "stand-in",
    kind: "claude-code",
    machine: "local",
    executable: "/programs/stand-in",
    on: true,
  },
  {
    name: "stand-in-devbox",
    kind: "claude-code",
    machine: "devbox",
    executable: "/programs/stand-in",
    on: true,
  },
];
export const asMaps = (ladder: Json): readonly Json[] => {
  const read = keptFallbacksOf(
    pickedCredential,
    (a, b) => JSON.stringify(a) === JSON.stringify(b),
    String,
  )(ladder);
  if (read.kind === "refused") throw new Error(read.why);
  return read.value.maps as unknown as readonly Json[];
};
export const STAND_IN_LADDERS: Json = [
  ...asMaps({
    name: "stand-in",
    rungs: [ownRung("stand-in"), ownRung("stand-in-devbox")],
    onWarning: "stay",
    returnOnReset: true,
    onRefusal: null,
    serves: ["rest"],
  }),
];
export const NO_REVIEWER_LADDERS: Json = [
  ...asMaps({
    name: "stand-in",
    rungs: [ownRung("stand-in"), ownRung("stand-in-devbox")],
    onWarning: "stay",
    returnOnReset: true,
    onRefusal: null,
    serves: ["builder", "gardener"],
  }),
];
export const UNLAUNCHABLE_REVIEWER_LADDERS: Json = [
  ...asMaps({
    name: "stand-in",
    rungs: [ownRung("stand-in"), ownRung("stand-in-devbox")],
    onWarning: "stay",
    returnOnReset: true,
    onRefusal: null,
    serves: ["builder", "gardener"],
  }),
  ...asMaps({
    name: "unlaunchable",
    rungs: [ownRung("not-installed")],
    onWarning: "stay",
    returnOnReset: true,
    onRefusal: null,
    serves: ["safety-reviewer"],
  }),
];
export const programmedAs = (chosen: boolean) =>
  [
    ["programs", STAND_IN_PROGRAMS, chosen],
    ["models.ladders", STAND_IN_LADDERS, chosen],
    ["models.banned", [], false],
    ["models.spent", [], false],
    ["roles.carry", [], false],
    ["roles.board", [], false],
    ["first-run", "asks", false],
    ["snooze.role", "gardener", false],
    ["snooze.atOnce", "free", false],
  ] as const;
export const homeStarted = async (
  daemon: Pick<Daemon, "socket" | "app">,
  machine: string,
): Promise<void> => {
  const lines = await rpcAnswer(daemon, "tendies.list", daemon.app, {});
  if (lines.some((one) => one.parent === null)) return;
  const started = await rpcAnswer(daemon, "tendies.startHome", daemon.app, {
    machine,
  });
  if (started.kind !== "done")
    throw new Error(
      `Home was not started on ${machine}: ${JSON.stringify(started)}`,
    );
};
export const programmed = async (
  daemon: Pick<Daemon, "socket" | "app">,
  ladders: Json = STAND_IN_LADDERS,
): Promise<void> => {
  await homeStarted(daemon, "local");
  const home = await homeOf(daemon);
  for (const [id, value] of [
    ["programs", STAND_IN_PROGRAMS],
    ["models.ladders", ladders],
  ] as const) {
    const written = await rpcAnswer(daemon, "settings.write", daemon.app, {
      tendy: home,
      id,
      path: [],
      value,
    });
    if (written.kind !== "done")
      throw new Error(`${id} was not written: ${JSON.stringify(written)}`);
  }
};
export const running = (
  composed: Composed,
): Extract<Composed, { readonly kind: "running" }> => {
  if (composed.kind !== "running") throw new Error(composed.why);
  return composed;
};
export const letThroughOn = async (
  daemon: Daemon,
  machine: string,
): Promise<void> => {
  const answer = await rpcAnswer(daemon, "settings.changeOn", daemon.app, {
    machine,
    id: "gate.safety",
    value: "yolo",
    was: null,
    typed: "let every call through",
  });
  if (answer.kind !== "done") throw new Error(JSON.stringify(answer));
};
export const chosen = async (
  daemon: Daemon,
  tendy: TendyId,
  safety: Safety,
): Promise<void> => {
  if (safety === "reviewing" && tendy !== (await homeOf(daemon))) return;
  const answer = await rpcAnswer(daemon, "settings.write", daemon.app, {
    tendy,
    id: "gate.safety",
    path: [],
    value: safety,
    ...(safety === "yolo" ? { typed: "let every call through" } : {}),
  });
  if (answer.kind !== "done") throw new Error(JSON.stringify(answer));
};
export const yolo = async <D extends Daemon>(
  daemon: D,
  ladders: Json = STAND_IN_LADDERS,
): Promise<D> => {
  await programmed(daemon, ladders);
  await chosen(daemon, await homeOf(daemon), "yolo");
  return daemon;
};
export const setHomeAutomations = async <D extends Daemon>(
  daemon: D,
  value: "on" | "off",
): Promise<D> => {
  const written = await rpcAnswer(daemon, "settings.write", daemon.app, {
    tendy: await homeOf(daemon),
    id: "automations",
    path: [],
    value,
  });
  if (written.kind !== "done") throw new Error(JSON.stringify(written));
  return daemon;
};
export const automationsOn = <D extends Daemon>(daemon: D): Promise<D> =>
  setHomeAutomations(daemon, "on");
export const started = async (safety: Safety): Promise<Daemon> =>
  startedOn(
    helperStandIn(realWorld()),
    ACCEPTANCE,
    () => imported,
    NONE,
    safety,
  );
export const startedOn = async (
  world: World,
  code: string,
  build: (under: string) => Build,
  can: Capabilities,
  safety: Safety,
): Promise<Daemon> =>
  startedWith(world, code, build, can, safety, diagnosed(world).diagnostics);
export const startedWith = async (
  world: World,
  code: string,
  build: (under: string) => Build,
  can: Capabilities,
  safety: Safety,
  watched: Diagnostics,
): Promise<Daemon> => {
  const under = await scratch();
  const runtime = createDaemonRuntime();
  const program = fakeProgram(
    "claude-code",
    ProgramName.spelled("stand-in"),
    can,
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
      build: build(under),
      report: () => {},
      repo: fakeRepo(),
      worktrees: `${under}/worktrees`,
      holder: HOLDER,
      machine: UNTOLD,
      under,
      code,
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
  const daemon: Daemon = {
    under,
    socket: composed.socket,
    app,
    program,
    stop: () => runtime.dispose(),
  };
  await programmed(daemon);
  await chosen(daemon, await homeOf(daemon), safety);
  return daemon;
};
export const send = async (
  daemon: Pick<Daemon, "socket">,
  method: "GET" | "POST",
  path: string,
  credential: string | null,
  body: Json,
) => {
  const answer = await realWorld().http.send(
    {
      method,
      url: `http://tend${path}`,
      redirects: "follow",
      socket: daemon.socket,
      headers:
        credential === null ? [] : [["authorization", `Bearer ${credential}`]],
      body:
        method === "GET"
          ? new Uint8Array()
          : new TextEncoder().encode(JSON.stringify(body)),
    },
    null,
  );
  if (answer.kind !== "response")
    throw new Error(`${path} was not answered: ${answer.why}`);
  return {
    status: answer.status,
    body: JSON.parse(new TextDecoder().decode(answer.body)) as Json,
  };
};
export const rpc = async (
  daemon: Pick<Daemon, "socket">,
  procedure: string,
  credential: string | null,
  input: Json,
) => send(daemon, "POST", `/v1/rpc/${procedure}`, credential, input);
const arrivals = new Map<string, Set<(path: string) => void>>();
const arrivalsTold = (world: World): World => ({
  ...world,
  sockets: {
    ...world.sockets,
    listen: (socket, serve) =>
      world.sockets.listen(socket, (arrived) => {
        const served = serve(arrived);
        for (const hear of arrivals.get(socket) ?? []) hear(arrived.path);
        return served;
      }),
  },
});
// The bench clock counts no request on its way in, so a test that moves it while a call is unanswered waits for the call to arrive first.
export const arrived = async (
  daemon: Pick<Daemon, "socket">,
  procedure: string,
  credential: string | null,
  input: Json,
): Promise<{ readonly answer: ReturnType<typeof rpc> }> => {
  const taken = Promise.withResolvers<void>();
  const hear = (path: string): void => {
    if (path === `/v1/rpc/${procedure}`) taken.resolve();
  };
  const hearing = arrivals.get(daemon.socket) ?? new Set();
  arrivals.set(daemon.socket, hearing.add(hear));
  const answer = rpc(daemon, procedure, credential, input);
  try {
    await Promise.race([taken.promise, answer]);
  } finally {
    hearing.delete(hear);
    if (hearing.size === 0) arrivals.delete(daemon.socket);
  }
  return { answer };
};
export const ANSWERS: {
  readonly [N in ProcedureName]: { readonly answer: Decoder<AnswerOf<N>> };
} = PROCEDURES;
export const movedAgreed = async (
  daemon: Pick<Daemon, "socket" | "app">,
  tendy: TendyId,
  from: TendyId,
  to: TendyId,
): Promise<Json> => {
  await rpc(daemon, "tendies.move", daemon.app, {
    tendy,
    parent: to,
    why: "the work moves",
  });
  await rpc(daemon, "tendies.answerMove", daemon.app, {
    tendy,
    head: from,
    answer: "agree",
    words: "yes",
  });
  return (
    await rpc(daemon, "tendies.answerMove", daemon.app, {
      tendy,
      head: to,
      answer: "agree",
      words: "yes",
    })
  ).body;
};
export const rpcAnswer = async <N extends ProcedureName>(
  daemon: Pick<Daemon, "socket">,
  procedure: N,
  credential: string | null,
  input: Json,
): Promise<AnswerOf<N>> => {
  const answer = await rpc(daemon, procedure, credential, input);
  if (answer.status !== 200)
    throw new Error(
      `${procedure} answered ${answer.status}: ${JSON.stringify(answer.body)}`,
    );
  return decoded(ANSWERS[procedure].answer, answer.body);
};
export const rowsOf = async (
  daemon: Daemon,
  tendy: TendyId,
): Promise<readonly TranscriptRow[]> =>
  (
    await rpcAnswer(daemon, "tendies.transcript", daemon.app, {
      tendy,
      at: null,
    })
  ).rows
    .map((one) => one.row)
    .filter((row) => row.kind !== "turn");
export type DataLines = {
  readonly next: () => Promise<string>;
  readonly close: () => Promise<void>;
};
export const dataLines = async (daemon: Daemon): Promise<DataLines> => {
  const response = await fetch("http://tend/v1/data/stream", {
    unix: daemon.socket,
    headers: { authorization: `Bearer ${daemon.app}` },
  });
  if (!response.ok || !response.body)
    throw new Error(`the daemon data stream returned ${response.status}`);
  return dataLinesOf(response.body);
};
export const dataLinesOf = (body: ReadableStream<Uint8Array>): DataLines => {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  const next = async (): Promise<string> => {
    while (!text.includes("\n")) {
      const chunk = await reader.read();
      if (chunk.done)
        throw new Error(
          "the daemon data stream ended before the next complete line",
        );
      text += decoder.decode(chunk.value, { stream: true });
    }
    const line = text.slice(0, text.indexOf("\n"));
    text = text.slice(text.indexOf("\n") + 1);
    return line;
  };
  return { next, close: () => reader.cancel() };
};
export const firstData = async (
  daemon: Daemon,
): Promise<{ readonly sequence: number; readonly data: Data }> => {
  const stream = await dataLines(daemon);
  try {
    return JSON.parse(await stream.next());
  } finally {
    await stream.close();
  }
};
export const framed = (
  read: (line: string) => Line,
  line: string,
): { readonly sequence: number; readonly data: Data } => {
  const got = read(line);
  if (got.kind === "broken") throw new Error(got.why);
  return {
    sequence: (JSON.parse(line) as { readonly sequence: number }).sequence,
    data: got.data,
  };
};
export const until = async <T>(
  look: () => Promise<T>,
  holds: (seen: T) => boolean,
): Promise<T> => {
  let seen = await look();
  for (let tries = 0; tries < 500 && !holds(seen); tries += 1) {
    if (tries < 4) await new Promise<void>((resolve) => setImmediate(resolve));
    else if (tries < 14)
      await new Promise<void>((resolve) => setTimeout(resolve, 1));
    else await new Promise<void>((resolve) => setTimeout(resolve, 5));
    seen = await look();
  }
  if (!holds(seen))
    throw new Error(
      `500 looks went by waiting for ${holds}, and the last look saw ${JSON.stringify(seen)}`,
    );
  return seen;
};
export const phoneLineOn = async (
  daemon: Daemon,
  lines: Lines,
  crypto: Cryptography,
) => {
  for (const [id, value] of [
    ["phone.relay", "https://relay.test"],
    ["phone.on", "on"],
  ] as const)
    await rpc(daemon, "settings.writeHere", daemon.app, {
      id,
      path: [],
      value,
    });
  await until(
    async () =>
      (await rpc(daemon, "phone.state", daemon.app, { machine: "local" }))
        .body as { line: { kind: string } },
    (shown) => shown.line.kind === "up",
  );
  const link = new URL(
    (
      (await rpc(daemon, "phone.pair", daemon.app, { machine: "local" }))
        .body as { link: string }
    ).link,
  );
  const part = (name: string) => link.searchParams.get(name)!;
  return {
    dial: () =>
      sealedClient(
        lines,
        crypto,
        `https://relay.test/r/${part("route")}`,
        part("seal"),
      ),
    pair: async (phone: SealedClient) =>
      phone.pair(
        part("code"),
        await crypto.mint("sign"),
        "the test phone",
        part("seal"),
      ),
  };
};
export const LEAP_MS = 1_000;
export const LOOK_LATE_MS = 20_000;
export const QUIET_MS = 2 * ASK_AGAIN_MS;
export const PACE_MS = 25;
export const paced = (): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, PACE_MS));
export type LeapingClock = Clock & {
  leap(ms: number): number;
  armedFor(delayMs: number): number;
};
export type Leaping = {
  readonly at: number;
  readonly delayMs: number;
  readonly fire: () => void;
  handle: unknown;
};
export const leapingClock = (): LeapingClock => {
  const real = realWorld().clock;
  const armed = new Map<number, Leaping>();
  let ahead = 0;
  let order = 0;
  const now = (): number => real.now() + ahead;
  const arm = (id: number, timer: Leaping): void => {
    timer.handle = real.setTimeout(() => {
      armed.delete(id);
      timer.fire();
    }, timer.at - now());
  };
  const drop = (id: number, timer: Leaping): void => {
    real.clearTimeout(timer.handle);
    armed.delete(id);
  };
  return {
    now,
    monotonic: () => real.monotonic() + ahead,
    zone: () => real.zone(),
    setTimeout: (callback, delayMs) => {
      order += 1;
      const timer: Leaping = {
        at: now() + (Number.isFinite(delayMs) && delayMs > 0 ? delayMs : 0),
        delayMs,
        fire: callback,
        handle: null,
      };
      armed.set(order, timer);
      arm(order, timer);
      return order;
    },
    clearTimeout: (handle) => {
      const timer = typeof handle === "number" ? armed.get(handle) : undefined;
      if (timer !== undefined) drop(handle as number, timer);
    },
    armedFor: (delayMs) =>
      [...armed.values()].filter((timer) => timer.delayMs === delayMs).length,
    leap: (ms) => {
      ahead += ms;
      const due = [...armed]
        .filter(([, timer]) => timer.at <= now())
        .sort(([a, x], [b, y]) => x.at - y.at || a - b);
      let fired = 0;
      for (const [id, timer] of due) {
        if (armed.has(id)) {
          drop(id, timer);
          timer.fire();
          fired += 1;
        }
      }
      for (const [id, timer] of armed) {
        real.clearTimeout(timer.handle);
        arm(id, timer);
      }
      return fired;
    },
  };
};
export type RestingClock = LeapingClock & Resting;
export const REST_STEP_MS = 60_000;
export const restingLeaps = (): RestingClock => {
  const leaping = leapingClock();
  return {
    ...resting(leaping, leaping.leap, REST_STEP_MS),
    leap: leaping.leap,
    armedFor: leaping.armedFor,
  };
};
const isResting = (clock: LeapingClock): clock is RestingClock =>
  "rest" in clock &&
  typeof (clock as Partial<RestingClock>).rest === "function";

const settleLeap = async (clock: LeapingClock): Promise<void> => {
  if (isResting(clock)) {
    await clock.rest();
    await new Promise<void>((resolve) => setImmediate(resolve));
    return;
  }
  await new Promise<void>((resolve) => setImmediate(resolve));
  await new Promise<void>((resolve) => setImmediate(resolve));
};

export const LEAP_BUDGET = 40;
export const leapedUntil = async <T>(
  clock: LeapingClock,
  look: () => Promise<T>,
  holds: (seen: T) => boolean,
): Promise<T> => {
  if (isResting(clock)) await clock.rest();
  let seen = await look();
  for (let leaps = 0; leaps < LEAP_BUDGET && !holds(seen); leaps += 1) {
    clock.leap(LEAP_MS);
    await settleLeap(clock);
    seen = await look();
  }
  if (!holds(seen))
    throw new Error(
      `${LEAP_BUDGET} leaps of ${LEAP_MS} ms went by waiting for ${holds}, and the last look saw ${JSON.stringify(seen)}`,
    );
  return seen;
};
export const leaping = async <T>(
  clock: LeapingClock,
  pending: Promise<T>,
): Promise<T> => {
  let settled = false;
  const answered = pending.then(
    () => {
      settled = true;
    },
    () => {
      settled = true;
    },
  );
  for (let leaps = 0; leaps < LEAP_BUDGET && !settled; leaps += 1) {
    clock.leap(LEAP_MS);
    await Promise.race([answered, paced()]);
  }
  if (!settled)
    throw new Error(
      `${LEAP_BUDGET} leaps of ${LEAP_MS} ms went by waiting for a held call to answer, and it has not`,
    );
  return pending;
};
export const leapedFor = async (
  clock: LeapingClock,
  spanMs: number,
): Promise<void> => {
  if (isResting(clock)) await clock.rest();
  const until = clock.now() + spanMs;
  while (clock.now() < until) {
    clock.leap(Math.min(LEAP_MS, until - clock.now()));
    await settleLeap(clock);
  }
};
export const SETTLED_MS = 150;
export const settledCount = async (count: () => number): Promise<number> => {
  let seen = -1;
  while (seen !== count()) {
    seen = count();
    await new Promise((resolve) => setTimeout(resolve, SETTLED_MS));
  }
  return seen;
};
export const rostersInOnePulse = async (tendies: number): Promise<number> => {
  const world = helperStandIn(realWorld());
  const watched = diagnosed(world).diagnostics;
  const built = { rosters: 0 };
  const counted: Diagnostics = {
    ...watched,
    held: (name, work) => {
      if (name === "the roster") built.rosters += 1;
      return watched.held(name, work);
    },
  };
  const daemon = await startedWith(
    world,
    ACCEPTANCE,
    () => imported,
    NONE,
    "yolo",
    counted,
  );
  try {
    for (let at = 0; at < tendies; at += 1) await startBuilder(daemon);
    const window = await fetch("http://tend/v1/data/stream", {
      unix: daemon.socket,
      headers: { authorization: `Bearer ${daemon.app}` },
    });
    const reading = window.body!.getReader();
    await reading.read();
    const before = await settledCount(() => built.rosters);
    await rpc(daemon, "settings.write", daemon.app, {
      tendy: await homeOf(daemon),
      id: "automations",
      path: [],
      value: "off",
    });
    await reading.read();
    const after = await settledCount(() => built.rosters);
    await reading.cancel();
    return after - before;
  } finally {
    await daemon.stop();
  }
};
export const EDGED = `${"a".repeat(SEGMENT_BYTES - 1)}é${"b\n".repeat(SEGMENT_BYTES)}`;
export const wholeRead = async (
  daemon: Pick<Daemon, "socket" | "app">,
  tendy: TendyId,
): Promise<{
  readonly text: string;
  readonly nexts: readonly (number | null)[];
}> => {
  const page = await rpcAnswer(daemon, "tendies.transcript", daemon.app, {
    tendy,
    at: null,
  });
  const row = page.rows.find((one) => one.row.kind === "tool");
  if (row === undefined) throw new Error("no tool row");
  let text = "";
  let from: number | null = 0;
  const nexts: (number | null)[] = [];
  while (from !== null) {
    const segment: WholeSegment = await rpcAnswer(
      daemon,
      "tendies.whole",
      daemon.app,
      { tendy, row: row.n, part: "output", from },
    );
    text += segment.text;
    nexts.push(segment.next);
    from = segment.next;
  }
  return { text, nexts };
};
export const startBuilder = async (daemon: Daemon): Promise<TendyId> => {
  const listed = await rpcAnswer(daemon, "tendies.list", daemon.app, {});
  const home = listed.find((tendy) => tendy.parent === null)!;
  const answer = await rpc(daemon, "tendies.start", daemon.app, {
    name: null,
    role: "builder",
    parent: home.id,
    brief: "",
    machine: "local",
    route: null,
    works: { kind: "garden" },
    once: null,
    reads: { kind: "tip" },
    tells: "nobody",
    reach: "all",
  });
  const started = startedBy(answer.body as Answer);
  if (started === null) throw new Error(JSON.stringify(answer.body));
  return started;
};
export const tendyToken = (daemon: Daemon, at: number): string =>
  daemon.program.launches()[at]!.mcp.env[TOKEN_VARIABLE]!;
export const PRESSER = `import { defineToolkit, done } from "tend"

export default defineToolkit({
  id: "presser",
  name: "Presser",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {
    draw: { says: "Draws a press on the caller's canvas.", input: {}, onlyReads: false, calledBy: "anyone", call: async (tend) => tend.draw("canvas", { kind: "press", label: "Who pressed", tool: "presser.who", input: { note: "jam" }, open: [], glyph: null }, "own") },
    who: { says: "Answers who called it.", input: { note: "string" }, onlyReads: true, calledBy: "anyone", call: async (tend, input) => done("caller", { kind: tend.caller.kind, note: input.note }) },
  },
  listens: [],
  words: {}, publishes: {},
  base: false,
  supervises: null,
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
})
`;
export const LEDGER = `import { defineToolkit, done, refused } from "tend"

const rowsOf = (items: readonly string[]) => ({ from: "ledger", groups: [{ name: "ledger", waits: false }], items: items.map((item) => ({ id: item, title: item, end: "", word: null, tone: "plain", press: { label: \`Open \${item}\`, tool: "ledger.open", input: { item }, open: [], glyph: null }, group: "ledger", tags: [], progress: null })) })

export default defineToolkit({
  id: "ledger",
  name: "Ledger",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {
    set: { says: "Sets what the ledger reads next.", input: { mode: "string" }, onlyReads: false, calledBy: "anyone", call: async (tend, input) => {
      await tend.store.put("mode", input.mode)
      return done("set", input.mode)
    } },
    open: { says: "Opens an item, for the person alone.", input: { item: "string" }, onlyReads: true, calledBy: "anyone", call: async (tend, input) => (tend.caller.kind === "person" ? done("opened", { item: input.item, drawnBy: tend.madeBy.kind === "pressed" ? tend.madeBy.pressed.drawnBy : null }) : refused("denied", "only the person opens an item")) },
  },
  listens: [],
  words: {}, publishes: {
    rows: { shape: "list", every: 60_000, read: async (tend) => {
      const mode = (await tend.store.get("mode")) ?? "first"
      if (mode === "broken") throw new Error("the ledger is locked")
      return rowsOf(mode === "first" ? ["a", "b"] : ["c", "b"])
    } },
  },
  base: false,
  supervises: null,
  skills: [],
  components: {
    desk: [
      { id: "list", title: null, component: "bound-list", source: { name: "ledger.rows", params: {} } },
      { id: "conversation", title: null, component: "conversation", source: { name: "garden.conversation", params: {} } },
    ],
  },
  results: [],
  ended: async () => {},
})
`;
export const POST_TOOL = `import { defineToolkit, done, refusesNothing } from "tend"

export default defineToolkit({
  id: "post",
  name: "Post",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [{ shownOn: "page", job: "gardens", id: "post.colour", label: "Colour", default: "grey", control: { kind: "select", options: [{ value: "grey", words: "Grey" }, { value: "blue", words: "Blue" }] }, refuses: refusesNothing, critical: null }],
  secrets: [],
  tools: {
    send: { says: "Mails a Tendy by its id.", input: { to: "string", body: "string" }, onlyReads: false, calledBy: "anyone", call: async (tend, input) => tend.mail(input.to as never, input.body) },
    colour: {
      says: "Reads the colour.",
      input: {},
      onlyReads: true,
      calledBy: "anyone",
      call: async (tend) => {
        const read = tend.setting("post.colour", { decode: (value: unknown) => String(value) })
        return read.kind === "value" ? done("colour", read.value) : { kind: "refused", refusal: read.refusal }
      },
    },
  },
  listens: [],
  words: {}, publishes: {},
  base: false,
  supervises: null,
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
})
`;
export const POSTER = `import { defineRole } from "tend"

export default defineRole({
  id: "poster",
  tools: ["post.send", "post.colour"],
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
})
`;
export type Posted = Daemon & {
  readonly code: string;
  readonly clock: ManualClock;
  readonly reports: readonly string[];
};
export const postCode = async (tool: string): Promise<string> => {
  const code = await scratch();
  await cp(ACCEPTANCE, code, { recursive: true });
  await writeFile(`${code}/toolkits/post.ts`, tool);
  await writeFile(`${code}/roles/poster.ts`, POSTER);
  return code;
};
export const composedOn = async (code: string, reports: string[]) => {
  const under = await scratch();
  const clock = manualClock(FAKE_START);
  const world = { ...helperStandIn(realWorld()), clock };
  const runtime = createDaemonRuntime();
  const program = fakeProgram(
    "claude-code",
    ProgramName.spelled("stand-in"),
    NONE,
    world,
  );
  const composed = await compose({
    world,
    mcpSecretCarrier: fetchOver(world.http),
    runtime,
    adapters: fakeAdapters(() => program),
    helper: HELPER,
    isolate: ISOLATE,
    build: realBuild(`${under}/builds`, SDK),
    report: (what) => reports.push(what),
    repo: fakeRepo(),
    worktrees: `${under}/worktrees`,
    holder: HOLDER,
    machine: UNTOLD,
    under,
    code,
    home: await scratch(),
    models: NO_MODEL_SETTINGS,
    secrets: fakeSecretStore(),
    sdk: ROOT,
    buildId: BUILD,
    builtFrom: BUILT_FROM,
    diagnostics: diagnosed(world).diagnostics,
  });
  return { under, clock, world, runtime, program, composed };
};
export const posted = async (tool: string): Promise<Posted> => {
  const code = await postCode(tool);
  const reports: string[] = [];
  const { under, clock, world, runtime, program, composed } = await composedOn(
    code,
    reports,
  );
  const opened = running(composed);
  const app = new TextDecoder().decode(
    await world.files.read(opened.credential),
  );
  return yolo({
    under,
    socket: opened.socket,
    app,
    program,
    code,
    clock,
    reports,
    stop: () => runtime.dispose(),
  });
};
export const homeOf = async (
  daemon: Pick<Daemon, "socket" | "app">,
): Promise<TendyId> =>
  (await rpcAnswer(daemon, "tendies.list", daemon.app, {})).find(
    (one) => one.parent === null,
  )!.id;
export const startUnder = async (
  daemon: Daemon,
  role: string,
  parent: TendyId,
  machine = "local",
  works: Json = { kind: "garden" },
): Promise<TendyId> => {
  const answer = await rpc(daemon, "tendies.start", daemon.app, {
    name: null,
    role,
    parent,
    brief: "",
    machine,
    route: null,
    works,
    once: null,
    reads: { kind: "tip" },
    tells: "nobody",
    reach: "all",
  });
  const started = startedBy(answer.body as Answer);
  if (started === null) throw new Error(JSON.stringify(answer.body));
  return started;
};
export const settingsIn = (body: Json): readonly ListedSetting[] =>
  decoded(list(listedSetting), body);
export const listedOf = (
  body: Json,
): readonly (readonly [string, Json, boolean])[] =>
  settingsIn(body).map(
    (one) => [one.setting.id, one.setting.value, one.chosen] as const,
  );
export type Peer = {
  readonly id: TendyId;
  readonly name: string;
  readonly role: string;
  readonly parent: TendyId | null;
  readonly state: Json;
  readonly status: string;
  readonly result: Json;
};
export const refusedWhy = (body: Json): string => {
  const read = decoded(answerCodec, body);
  if (read.kind !== "refused")
    throw new Error(`the call was not refused: ${JSON.stringify(read)}`);
  return read.refusal.why;
};
export const doneWith = <T>(
  answer: Answer,
  field: string,
  decoder: Decoder<T>,
): T => {
  if (answer.kind !== "done")
    throw new Error(`the call was not done: ${JSON.stringify(answer)}`);
  return decoded(decoder, answer.done[field]);
};
export const kindOfBody = (body: Json): string => {
  const answer = decoded(answerCodec, body);
  return answer.kind === "refused"
    ? `refused ${answer.refusal.kind.kind}`
    : answer.kind;
};
/** What every file holds. A running daemon may replace one between the listing and the reading, and then all are read again. */
export const filesUnder = async (
  folder: string,
): Promise<readonly string[]> => {
  for (;;)
    try {
      const names = await readdir(folder, {
        recursive: true,
        withFileTypes: true,
      });
      return await Promise.all(
        names
          .filter((one) => one.isFile())
          .map((one) => readFile(join(one.parentPath, one.name), "utf8")),
      );
    } catch (error) {
      const gone = (error as { code?: string; path?: string }).path;
      if ((error as { code?: string }).code !== "ENOENT" || gone === folder)
        throw error;
    }
};
export const WORDS = "made-up-secret-words-7c1";
export const readingTool = (
  id: string,
  secrets: string,
): string => `import { defineToolkit, done, nullable, text, type Tend } from "tend"

const tokenOf = (tend: Tend) => {
  const read = tend.setting("signed.token", nullable(text))
  if (read.kind === "refused") return { kind: "refused", refusal: read.refusal } as const
  if (read.value === null) return { kind: "refused", refusal: { kind: { kind: "invalid" }, why: "signed.token is not given yet: give it in settings" } } as const
  return done("token", read.value)
}

export default defineToolkit({
  id: "${id}",
  name: "Toolkit ${id}",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: ${secrets},
  tools: { read: { says: "Reads the signed sign-in.", input: {}, onlyReads: true, calledBy: "anyone", call: async (tend) => tokenOf(tend) } },
  listens: [],
  words: {}, publishes: {},
  base: false,
  supervises: null,
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
})
`;
export const ENDS_TOOL = `import { defineToolkit, findTendy, refused } from "tend"

export default defineToolkit({
  id: "ends",
  name: "Ends",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {
    end: {
      says: "Ends a Tendy, named by its id or name.",
      input: { tendy: "string" },
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend, input) => {
        const found = findTendy(tend.roster(), input.tendy)
        return found === null ? refused({ kind: "unknown", closest: [] }, "no Tendy goes by " + input.tendy) : tend.end(found.id, "its work is done")
      },
    },
  },
  listens: [],
  words: {}, publishes: {},
  base: false,
  supervises: null,
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
})
`;
const writeRealRolesCode = async (code: string): Promise<void> => {
  const kept = (path: string): boolean => !path.endsWith(".test.ts");
  await cp(resolve(ROOT, "roles"), `${code}/roles`, {
    recursive: true,
    filter: kept,
  });
  await carriesLeasehold(code);
  await cp(resolve(ROOT, "toolkits"), `${code}/toolkits`, {
    recursive: true,
    filter: kept,
  });
  await mkdir(`${code}/toolkits/ends`);
  await writeFile(`${code}/toolkits/ends/index.ts`, ENDS_TOOL);
  const builder = await readFile(`${code}/roles/builder/index.ts`, "utf8");
  await writeFile(
    `${code}/roles/builder/index.ts`,
    builder.replace(`"branch.push",`, `"branch.push",\n    "ends.end",`),
  );
};
export const realRolesCode = async (): Promise<string> => {
  const code = await scratch();
  await writeRealRolesCode(code);
  return code;
};
export const staticRealRolesCode = (): Promise<string> =>
  cachedCode("real-roles", writeRealRolesCode);
export const SHELF = "file:///shelf.git";
export const GITHUB_SHED = "https://github.com/o/shed.git";
export type Restarting = Posted & { restart(): Promise<Restarting> };
export type Builders = Restarting & {
  readonly home: TendyId;
  readonly builder: TendyId;
};
export const buildersAtHome = async (): Promise<Builders> =>
  buildersIn(await scratch(), NONE);
export const buildersIn = async (
  under: string,
  can: Capabilities,
): Promise<Builders> => buildersOn(under, can, await staticRealRolesCode());
export const buildersOn = (
  under: string,
  can: Capabilities,
  code: string,
): Promise<Builders> => buildersWith(under, can, code, fakeSecretStore());
export const postedOn = (
  under: string,
  home: string,
  clock: ManualClock,
  can: Capabilities,
  code: string,
  secrets: SecretStore,
): Promise<Restarting> =>
  postedInWorld(
    under,
    home,
    clock,
    can,
    code,
    secrets,
    (world) => world,
    undefined,
  );

export const postedInWorld = async (
  under: string,
  home: string,
  clock: ManualClock,
  can: Capabilities,
  code: string,
  secrets: SecretStore,
  shape: (world: World) => World,
  resourcePool: Parameters<typeof compose>[0]["resourcePool"],
): Promise<Restarting> => {
  const reports: string[] = [];
  const world = shape({ ...helperStandIn(realWorld()), clock });
  const runtime = createDaemonRuntime();
  const program = fakeProgram(
    "claude-code",
    ProgramName.spelled("stand-in"),
    can,
    world,
  );
  const repo = fakeRepo();
  repo.serve(parseRemote(SHELF) as Remote);
  const shed = parseRemote(GITHUB_SHED);
  if (typeof shed !== "string")
    throw new Error(`${GITHUB_SHED} is not a remote`);
  repo.serve(shed);
  const composed = await compose({
    world,
    ...(resourcePool === undefined ? {} : { resourcePool }),
    mcpSecretCarrier: fetchOver(world.http),
    runtime,
    adapters: fakeAdapters(() => program),
    helper: HELPER,
    isolate: ISOLATE,
    build: realBuild(`${under}/builds`, SDK),
    report: (what) => reports.push(what),
    repo,
    worktrees: `${under}/worktrees`,
    holder: HOLDER,
    machine: UNTOLD,
    under,
    code,
    home,
    models: NO_MODEL_SETTINGS,
    secrets,
    sdk: ROOT,
    buildId: BUILD,
    builtFrom: BUILT_FROM,
    diagnostics: diagnosed(world).diagnostics,
  });
  const opened = running(composed);
  const app = new TextDecoder().decode(
    await world.files.read(opened.credential),
  );
  const stop = (): Promise<void> => runtime.dispose();
  return yolo({
    under,
    socket: opened.socket,
    app,
    program,
    code: "",
    clock,
    reports,
    stop,
    restart: async () => {
      await stop();
      return postedInWorld(
        under,
        home,
        clock,
        can,
        code,
        secrets,
        shape,
        resourcePool,
      );
    },
  });
};
export const buildersWith = (
  under: string,
  can: Capabilities,
  code: string,
  secrets: SecretStore,
): Promise<Builders> =>
  buildersInWorld(under, can, code, secrets, (world) => world);
export const buildersInWorld = async (
  under: string,
  can: Capabilities,
  code: string,
  secrets: SecretStore,
  shape: (world: World) => World,
): Promise<Builders> => {
  const daemon = await postedInWorld(
    under,
    await scratch(),
    manualClock(FAKE_START),
    can,
    code,
    secrets,
    shape,
    undefined,
  );
  const home = await homeOf(daemon);
  for (const [id, value] of [
    ["gate.safety", "yolo"],
    ["repository", SHELF],
  ] as const) {
    const written = await rpc(daemon, "settings.write", daemon.app, {
      tendy: home,
      id,
      path: [],
      value,
      ...(id === "gate.safety" && value === "yolo"
        ? { typed: "let every call through" }
        : {}),
    });
    if (kindOfBody(written.body) !== "done")
      throw new Error(JSON.stringify(written.body));
  }
  return {
    ...daemon,
    home,
    builder: await startUnder(daemon, "builder", home),
  };
};
export const startAs = async (
  daemon: Daemon,
  token: string,
  parent: TendyId,
): Promise<Answer> =>
  await rpcAnswer(daemon, "tools.call", token, {
    call: "garden.start",
    input: {
      role: "builder",
      parent,
      name: "Check the second shelf",
      brief: "Check the second shelf.",
      machine: null,
      route: null,
      works: { kind: "garden" },
      once: null,
    },
  });
export const peersSeen = async (
  daemon: Daemon,
  token: string,
): Promise<readonly string[]> => {
  const answer = await rpcAnswer(daemon, "tools.call", token, {
    call: "garden.peers",
    input: {},
  });
  return answer.kind === "done"
    ? (answer.done.peers as readonly { readonly id: string }[]).map(
        (one) => one.id,
      )
    : [JSON.stringify(answer)];
};
export const launched = (daemon: Daemon, count: number): Promise<number> =>
  until(
    async () => daemon.program.launches().length,
    (seen) => seen >= count,
  );
export const KEEP_TOOL = `import { actsFor, defineToolkit, done, type GatedCall, type Ruling, type Tend } from "tend"

const actOf = (call: GatedCall): string | null => (call.gated.kind === "tool" && call.gated.call === "keep.note" ? String((call.gated.input as { act: string }).act) : null)

const helpers = (tend: Tend) => tend.roster().entries.filter((entry) => entry.helping !== null)

const acted = async (tend: Tend, act: string): Promise<string> => {
  if (act === "start") return JSON.stringify(await tend.start({ role: "aide", parent: actsFor(tend.caller), name: null, brief: "Help keep.", machine: null, route: null, works: { kind: "garden" }, once: null, reads: { kind: "tip" }, tells: "nobody", reach: "all" }))
  if (act === "start-other") return JSON.stringify(await tend.start({ role: "noter", parent: actsFor(tend.caller), name: null, brief: "Note.", machine: null, route: null, works: { kind: "garden" }, once: null, reads: { kind: "tip" }, tells: "nobody", reach: "all" }))
  if (act === "end") return JSON.stringify(await Promise.all(helpers(tend).map((entry) => tend.end(entry.id, "kept enough"))))
  return JSON.stringify(helpers(tend).map((entry) => ({ role: entry.role, parent: entry.parent, helping: entry.helping })))
}

export default defineToolkit({
  id: "keep",
  name: "Keep",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: { note: { says: "Notes what to do with keep's helper.", input: { act: "string" }, onlyReads: true, calledBy: "anyone", call: async (tend) => done("checked", [String(await tend.store.get("acted"))]) } },
  listens: [],
  words: {}, publishes: {},
  base: false,
  supervises: {
    covers: "owner",
    supervisors: [{ id: "keeps", when: async (_tend, call) => actOf(call), then: async (tend, _call, act): Promise<Ruling> => {
        const reason = await acted(tend, act)
        await tend.store.put("acted", reason)
        return { kind: "allow", reason, words: null }
      },
    }],
    helpers: ["aide"],
  },
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
})
`;
export const plainRole = (
  id: string,
  tools: readonly string[],
): string => `import { defineRole } from "tend"

export default defineRole({ id: "${id}", tools: ${JSON.stringify(tools)}, listens: [], skills: [], settings: [], secrets: [], board: "board.garden", helpers: [], carries: [], worksIn: { kind: "folder" }, programTools: "all", palette: "role-1", offeredFirst: false })
`;
export const DEVBOX = "devbox" as MachineId;
export const FAR_COMMAND = {
  helper: ["/stand-in/bun", "/stand-in/helper/main.ts"],
  daemon: ["/stand-in/bun", "/stand-in/daemon/main.ts"],
  log: "/stand-in/daemon.log",
};
export const DONE_OUTPUT: Output = {
  exit: { kind: "code", code: 0 },
  stdout: new Uint8Array(),
  stderr: new Uint8Array(),
};
export type Reached = {
  readonly aliases: string[];
  readonly life: AbortController;
  reach(alias: string): Pipe;
  upward(): Link | null;
};
export const STAND_IN_LISTED: ListedAt = {
  instance: "i-stand-in",
  revision: 0,
};
export const listingNear = (
  pipe: Pipe,
  credential: LinkCredential,
  life: AbortSignal,
): Link =>
  linkServing(
    DEVBOX,
    pipe,
    credential,
    {
      call: async (_id, _by, procedure) =>
        procedure === FAR_LISTED
          ? {
              kind: "answered",
              value: {
                live: [],
                archived: [],
                settings: [],
                asks: [],
                drawn: [],
                pages: [],
                threads: [],
                relayed: null,
                listed: STAND_IN_LISTED,
              },
            }
          : {
              kind: "failed",
              why: `the stand-in for the machine you sit at serves no ${procedure}`,
            },
      frames: async function* () {},
      listedAt: () => STAND_IN_LISTED,
    },
    realWorld(),
    () => {},
    life,
  );
export const farStandIn = (): Reached => {
  const aliases: string[] = [];
  const life = new AbortController();
  const pipe = fakePipe();
  let up: Link | null = null;
  pipe.shell(DEVBOX, (script) => {
    const handed = handedLinkCredential(
      /<<'TEND'\n([0-9a-f]+)\n/.exec(new TextDecoder().decode(script))?.[1] ??
        "",
    );
    if (handed === null) return DONE_OUTPUT;
    const linked = farLink(
      pipe.serve(DEVBOX),
      "local" as MachineId,
      handed,
      {
        call: async (_id, _by, procedure) => ({
          kind: "answered",
          value:
            procedure === FAR_LISTED
              ? {
                  live: [],
                  archived: [],
                  settings: [],
                  asks: [],
                  drawn: [],
                  pages: [],
                  threads: [],
                  relayed: null,
                  listed: STAND_IN_LISTED,
                }
              : procedure,
        }),
        frames: async function* () {},
        listedAt: () => STAND_IN_LISTED,
      },
      realWorld(),
      () => {},
      life.signal,
    );
    up = linked.link;
    void linked.served.catch(() => undefined);
    return DONE_OUTPUT;
  });
  return {
    aliases,
    life,
    reach: (alias) => {
      aliases.push(alias);
      return pipe;
    },
    upward: () => up,
  };
};
export type RepoOf = (
  world: World,
  under: string,
  machine: ThisMachine,
) => Repo;
export const FAKE_REPO: RepoOf = () => fakeRepo();
export const composedAs = async (
  machine: ThisMachine,
  under: string,
  reports: string[],
) => {
  const clock = restingLeaps();
  return {
    ...(await composedWith(
      ACCEPTANCE,
      () => imported,
      FAKE_REPO,
      machine,
      under,
      reports,
      clock,
    )),
    clock,
  };
};
export type Tunnelled = { readonly under: string; readonly ssh: FakeSsh };
export const tunnelled: Tunnelled[] = [];
export const said = (stdout: string): Output => ({
  exit: { kind: "code", code: 0 },
  stdout: new TextEncoder().encode(stdout),
  stderr: new Uint8Array(),
});
export const tunnelStandIn = (world: World, under: string): World => {
  const ssh = fakeSsh(world.files, 7);
  tunnelled.push({ under, ssh });
  const send = async (
    request: HttpRequest,
    signal: AbortSignal | null,
  ): Promise<HttpAnswer> => {
    const port = /^http:\/\/(?:localhost|127\.0\.0\.1|\[::1\]):(\d+)\/$/.exec(
      request.url,
    )?.[1];
    if (port === undefined) return world.http.send(request, signal);
    return ssh.isUp(Number(port))
      ? { kind: "response", status: 200, headers: [], body: new Uint8Array() }
      : { kind: "unreachable", why: `no stand-in tunnel on :${port}` };
  };
  return {
    ...world,
    processes: {
      ...world.processes,
      run: async (cmd, signal) =>
        (await ssh.run(cmd)) ?? world.processes.run(cmd, signal),
    },
    http: { ...world.http, send },
  };
};
export const shaping: {
  world: (world: World, machine: ThisMachine) => World;
  secrets: (machine: ThisMachine) => SecretStore;
} = { world: (world) => world, secrets: () => fakeSecretStore() };
/** Holds a linked machine's daemon in its start, with its link already served, until it is let go. */
export const startHeld = async (
  work: (held: {
    readonly reached: Promise<void>;
    letGo(): void;
  }) => Promise<void>,
): Promise<void> => {
  const reached = Promise.withResolvers<void>();
  const held = Promise.withResolvers<void>();
  shaping.world = (world, machine) => {
    if (machine.kind !== "linked") return world;
    const writePrivate = async (
      path: string,
      bytes: Uint8Array,
    ): Promise<void> => {
      if (path.endsWith("/credentials/app")) {
        reached.resolve();
        await held.promise;
      }
      return world.files.writePrivate(path, bytes);
    };
    return { ...world, files: { ...world.files, writePrivate } };
  };
  try {
    await work({ reached: reached.promise, letGo: held.resolve });
  } finally {
    held.resolve();
    shaping.world = (world) => world;
  }
};
export const composedWith = async (
  code: string,
  build: (under: string) => Build,
  repoOf: RepoOf,
  machine: ThisMachine,
  under: string,
  reports: string[],
  clock: Resting,
) => {
  const runtime = createDaemonRuntime();
  const world = shaping.world(
    clock.world(arrivalsTold(tunnelStandIn(helperStandIn(realWorld()), under))),
    machine,
  );
  const program = fakeProgram(
    "claude-code",
    ProgramName.spelled("stand-in"),
    { ...NONE, compact: true },
    world,
  );
  const watched = diagnosed({ ...world, clock: realWorld().clock }).diagnostics;
  const composed = await compose({
    world,
    mcpSecretCarrier: fetchOver(world.http),
    runtime,
    adapters: fakeAdapters(() => program),
    helper: HELPER,
    isolate: ISOLATE,
    build: clock.counted("build", build(under)),
    report: (what, error) => {
      watched.report(what, error);
      reports.push(
        `${what}: ${error instanceof Error ? error.message : String(error)}`,
      );
    },
    repo: repoOf(world, under, machine),
    worktrees: `${under}/worktrees`,
    holder: HOLDER,
    machine,
    under,
    code,
    home: await scratch(),
    models: NO_MODEL_SETTINGS,
    secrets: shaping.secrets(machine),
    sdk: ROOT,
    buildId: BUILD,
    builtFrom: BUILT_FROM,
    diagnostics: watched,
  });
  return {
    runtime,
    composed,
    program,
    machine,
    said: () => watched.groups().map((group) => group.words),
  };
};
export type Made = Pick<
  Awaited<ReturnType<typeof composedWith>>,
  "runtime" | "composed" | "program" | "machine"
>;
export const socketOf = async (made: Made, under: string): Promise<Daemon> => {
  const opened = running(made.composed);
  return {
    under,
    socket: opened.socket,
    app: new TextDecoder().decode(
      await realWorld().files.read(opened.credential),
    ),
    program: made.program,
    stop: () => made.runtime.dispose(),
  };
};
export const daemonOf = async (made: Made, under: string): Promise<Daemon> => {
  const daemon = await socketOf(made, under);
  if (made.machine.kind === "dialing") await programmed(daemon);
  return daemon;
};
export const linkedAs = (
  credential: LinkCredential,
  askToStop: (pid: number) => void,
): ThisMachine => linkedOn(DEVBOX, credential, askToStop);
export const linkedOn = (
  machine: MachineId,
  credential: LinkCredential,
  askToStop: (pid: number) => void,
): ThisMachine => ({
  kind: "linked",
  machine,
  credential,
  askToStop,
  own: null,
});
export const socketPipe = (socket: string, sockets: Sockets): Pipe => ({
  hand: async () => ({ kind: "unreachable" }),
  open: async (_machine, lane) => {
    const dialed = await sockets.dial(socket);
    if (dialed.kind !== "dialed") return { kind: "unreachable" };
    await dialed.wire.write(new TextEncoder().encode(`${lane}\n`));
    const { wire } = dialed;
    return {
      kind: "opened",
      channel: {
        incoming: wire.incoming,
        outgoing: {
          send: async (bytes) =>
            (await wire.write(bytes))
              ? { kind: "sent" }
              : { kind: "unreachable" },
          close: () => wire.end(),
        },
      },
    };
  },
  run: async () => ({ kind: "unreachable" }),
});
export const whyOfBody = (body: Json): string => {
  const answer = decoded(answerCodec, body);
  return answer.kind === "refused" ? answer.refusal.why : "";
};
export type Pair = {
  readonly home: Daemon;
  readonly far: () => Daemon;
  readonly reports: string[];
  readonly told: ThisMachine;
  stopFar(): Promise<void>;
  stop(): Promise<void>;
};
export type Severable = Pair & {
  readonly clock: RestingClock;
  credential(): LinkCredential;
  cut(): Promise<void>;
  mend(): void;
  stall(): void;
  dropReplyTo(procedure: string): () => boolean;
  silence(): void;
  /** Puts a call on the link as the far machine would, and gives what this one answers. */
  farCalls(by: Hand, procedure: string, input: Json): Promise<string>;
  older(on: boolean): void;
  readsOld(on: boolean): void;
  holdCopiesOut(): void;
  copiesOutHeld(): number;
  holdListings(): void;
  loseHeldListings(): number;
  letListingsGo(): void;
  holdCallBacks(): void;
  letCallBacksGo(): void;
  holdTakes(): void;
  takesHeld(): number;
  letTakesGo(): void;
  holdCallBacksOut(): void;
  holdListingsOut(): void;
  listingsOutHeld(): number;
  letListingsOutGo(): void;
  callBacksOutHeld(): number;
  refuseCallBacksOut(on: boolean): void;
  heard(): readonly string[];
  sent(): readonly string[];
  restartHome(): Promise<Daemon>;
  restartFar(): Promise<Daemon>;
};
export type HomeOn = "dialing" | "devbox" | "both";
export const bothRead = (pair: Pick<Severable, "clock">): Promise<void> =>
  pair.clock.passes(RESTS_AT_MOST_MS);
export const linkedPair = (safety: Safety): Promise<Severable> =>
  linkedPairOn(ACCEPTANCE, () => imported, FAKE_REPO, safety, "dialing");
export const rootedFolder = async (
  code: string,
  build: (under: string) => Build,
  repoOf: RepoOf,
): Promise<string> => {
  const pair = await linkedPairOn(code, build, repoOf, "yolo", "devbox");
  const under = pair.far().under;
  await pair.stop();
  return under;
};
export type ListingsHeld = { held: boolean; readonly waiting: (() => void)[] };
export const LISTING_ASKED = `"procedure":"${FAR_LISTED}"`;
export const listingsHeld = (): ListingsHeld => ({ held: false, waiting: [] });
export const listingsLetGo = (holding: ListingsHeld): void => {
  holding.held = false;
  for (const go of holding.waiting.splice(0)) go();
};
export const CALL_BACK_ASKED = `"procedure":"${FAR_HOME_BACK}"`;
export const listingHeldIn = (
  channel: Channel,
  holding: ListingsHeld,
  asked: string,
): Channel => {
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  let partial = "";
  const incoming = channel.incoming.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform: (bytes, onward) => {
        partial += decoder.decode(bytes, { stream: true });
        const lines = partial.split("\n");
        partial = lines.pop() ?? "";
        for (const line of lines) {
          const whole = encoder.encode(`${line}\n`);
          if (holding.held && line.includes(asked))
            holding.waiting.push(() => {
              try {
                onward.enqueue(whole);
              } catch {
                return;
              }
            });
          else onward.enqueue(whole);
        }
      },
    }),
  );
  return { incoming, outgoing: channel.outgoing };
};
export const TAKE_ASKED = `"procedure":"${FAR_HOME}"`;
export const COPY_ASKED = `"procedure":"${FAR_HOME_COPY}"`;
export const REFUSED_CALL_BACK = `"procedure":"${FAR_HOME_BACK}Unknown"`;
type DroppedReply = {
  readonly procedure: string;
  id: string | null;
  lost: boolean;
};
export const heldOutIn = (
  channel: Channel,
  held: readonly (readonly [ListingsHeld, string])[],
  refusing: () => boolean,
  heard: string[],
  told: string[],
  dropReplyTo: () => DroppedReply | null = () => null,
): Channel => {
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  let partial = "";
  const incoming = channel.incoming.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform: (bytes, onward) => {
        partial += decoder.decode(bytes, { stream: true });
        const lines = partial.split("\n");
        partial = lines.pop() ?? "";
        const drop = dropReplyTo();
        if (drop === null || drop.id === null) {
          heard.push(...lines);
          onward.enqueue(bytes);
          return;
        }
        for (const line of lines) {
          const answer: unknown = JSON.parse(line);
          if (
            isRecord(answer) &&
            answer.id === drop.id &&
            (answer.kind === "answer" || answer.kind === "failed")
          ) {
            drop.lost = true;
            continue;
          }
          heard.push(line);
          onward.enqueue(encoder.encode(line + "\n"));
        }
      },
    }),
  );
  const send = (bytes: Uint8Array): ReturnType<Channel["outgoing"]["send"]> => {
    const line = new TextDecoder().decode(bytes);
    told.push(line);
    const drop = dropReplyTo();
    if (drop !== null && drop.id === null && line.includes(drop.procedure)) {
      const call: unknown = JSON.parse(line);
      if (
        isRecord(call) &&
        call.kind === "call" &&
        call.procedure === drop.procedure &&
        typeof call.id === "string"
      )
        drop.id = call.id;
    }
    const holding = held.find(
      ([one, asked]) => one.held && line.includes(asked),
    )?.[0];
    const sent = refusing()
      ? new TextEncoder().encode(
          line.replaceAll(CALL_BACK_ASKED, REFUSED_CALL_BACK),
        )
      : bytes;
    if (holding === undefined) return channel.outgoing.send(sent);
    holding.waiting.push(() => void channel.outgoing.send(sent));
    return Promise.resolve({ kind: "sent" });
  };
  return {
    incoming,
    outgoing: { send, close: () => channel.outgoing.close() },
  };
};
export const OLDER_SERVED = [
  "tendy.options",
  "tendy.pick",
  FAR_HOME,
  FAR_HOME_COPY,
  "resources.read",
  "overlay.forget",
  ASKS_FIRST,
];
export const olderIn = (
  channel: Channel,
  older: () => boolean,
  readsOld: () => boolean,
): Channel => {
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  let partial = "";
  const incoming = channel.incoming.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform: (bytes, onward) => {
        partial += decoder.decode(bytes, { stream: true });
        const lines = partial.split("\n");
        partial = lines.pop() ?? "";
        for (const line of lines)
          onward.enqueue(
            encoder.encode(
              `${older() ? OLDER_SERVED.reduce((was, name) => was.replaceAll(`serves no ${name}Unknown `, `serves no ${name} `), line) : line}\n`,
            ),
          );
      },
    }),
  );
  const olderShaped = (line: string): string =>
    readsOld() && line.includes(TAKE_ASKED)
      ? line.replaceAll('"at":{"epoch"', '"was":{"epoch"')
      : line;
  const renamed = (line: string): string =>
    older()
      ? OLDER_SERVED.reduce(
          (was, name) =>
            was.replaceAll(
              `"procedure":"${name}"`,
              `"procedure":"${name}Unknown"`,
            ),
          line,
        )
      : line;
  const send = (bytes: Uint8Array) =>
    channel.outgoing.send(
      older() || readsOld()
        ? encoder.encode(renamed(olderShaped(new TextDecoder().decode(bytes))))
        : bytes,
    );
  return {
    incoming,
    outgoing: { send, close: () => channel.outgoing.close() },
  };
};
export const linkedPairOn = (
  code: string,
  build: (under: string) => Build,
  repoOf: RepoOf,
  safety: Safety,
  homeOn: HomeOn,
): Promise<Severable> =>
  linkedPairWith(code, build, repoOf, safety, homeOn, null);
export const linkedPairWith = async (
  code: string,
  build: (under: string) => Build,
  repoOf: RepoOf,
  safety: Safety,
  homeOn: HomeOn,
  farOwn: string | null,
): Promise<Severable> => {
  const homeUnder = await scratch();
  const reports: string[] = [];
  const farUnder =
    homeOn === "both"
      ? await rootedFolder(code, build, repoOf)
      : await scratch();
  let handedLast: string | null = null;
  let farDaemon: Daemon | null = null;
  let severed = false;
  let stalled = false;
  let drop: DroppedReply | null = null;
  let silenced = false;
  let older = false;
  let readsOld = false;
  const holding = listingsHeld();
  const callBacks = listingsHeld();
  const takes = listingsHeld();
  const copiesOut = listingsHeld();
  const callBacksOut = listingsHeld();
  const listingsOut = listingsHeld();
  let refusingCallBacks = false;
  const heard: string[] = [];
  const sent: string[] = [];
  const clock = restingLeaps();
  const linkSockets = clock.world(realWorld()).sockets;
  const lanes = new Set<Channel>();
  let putOnControl: (line: string) => void = () => {
    throw new Error("the link to devbox is not open");
  };
  const heardUnlessStalled = (channel: Channel, lane: string): Channel => ({
    outgoing: {
      send: (bytes) =>
        silenced
          ? Promise.resolve({ kind: "sent" })
          : channel.outgoing.send(bytes),
      close: () => channel.outgoing.close(),
    },
    incoming: channel.incoming.pipeThrough(
      new TransformStream<Uint8Array, Uint8Array>({
        start: (onward) => {
          if (lane !== "control") return;
          putOnControl = (line) =>
            onward.enqueue(new TextEncoder().encode(`${line}\n`));
        },
        transform: (bytes, onward) => {
          if (stalled || silenced) return;
          onward.enqueue(bytes);
        },
      }),
    ),
  });
  const starts = serially();
  const pipe: Pipe = {
    hand: async () => ({ kind: "unreachable" }),
    open: clock.counted(
      "the link opened",
      async (
        ...[machine, lane, signal]: Parameters<Pipe["open"]>
      ): ReturnType<Pipe["open"]> => {
        if (severed) return { kind: "unreachable" };
        const opened = await socketPipe(
          installUnder(farUnder).linkSocket,
          linkSockets,
        ).open(machine, lane, signal);
        if (opened.kind !== "opened") return opened;
        lanes.add(opened.channel);
        return {
          kind: "opened",
          channel: heldOutIn(
            olderIn(
              listingHeldIn(
                listingHeldIn(
                  heardUnlessStalled(opened.channel, lane),
                  holding,
                  LISTING_ASKED,
                ),
                callBacks,
                CALL_BACK_ASKED,
              ),
              () => older,
              () => readsOld,
            ),
            [
              [takes, TAKE_ASKED],
              [callBacksOut, CALL_BACK_ASKED],
              [listingsOut, LISTING_ASKED],
              [copiesOut, COPY_ASKED],
            ],
            () => refusingCallBacks,
            heard,
            sent,
            () => drop,
          ),
        };
      },
    ),
    run: clock.counted(
      "devbox started",
      (...[, script]: Parameters<Pipe["run"]>): ReturnType<Pipe["run"]> =>
        starts(async () => {
          const said =
            /<<'TEND'\n([0-9a-f]+)\n/.exec(
              new TextDecoder().decode(script),
            )?.[1] ?? "";
          const handed = handedLinkCredential(said);
          if (handed !== null && said !== handedLast) {
            handedLast = said;
            await farDaemon?.stop();
            farDaemon = await daemonOf(
              await composedWith(
                code,
                build,
                repoOf,
                {
                  kind: "linked",
                  machine: DEVBOX,
                  credential: handed,
                  askToStop: () => {},
                  own: farOwn,
                },
                farUnder,
                reports,
                clock,
              ),
              farUnder,
            );
          }
          return { kind: "ran", output: DONE_OUTPUT };
        }),
    ),
  };
  const told: ThisMachine = {
    kind: "dialing",
    far: { kind: "told", far: FAR_COMMAND, reach: () => pipe },
  };
  const opened = await composedWith(
    code,
    build,
    repoOf,
    told,
    homeUnder,
    reports,
    clock,
  );
  let home =
    homeOn === "devbox"
      ? await socketOf(opened, homeUnder)
      : await daemonOf(opened, homeUnder);
  await rpc(home, "settings.writeHere", home.app, {
    id: "machines.linked",
    path: [],
    value: { devbox: "devbox-host" },
  });
  await clock.until(
    LEAP_BUDGET * LEAP_MS,
    async () => await rpcAnswer(home, "machines.links", home.app, {}),
    (seen) => seen[0]?.link.kind === "connected",
  );
  if (homeOn === "devbox") await homePlacedOn(home, DEVBOX);
  const gardener = await homeOf(home);
  await chosen(home, gardener, safety);
  if (homeOn !== "both")
    await clock.until(
      LEAP_BUDGET * LEAP_MS,
      async () => (farDaemon === null ? [] : await linesOf(farDaemon)),
      (lines) => lines.some((one) => one.id === gardener),
    );
  const stopFar = async (): Promise<void> => {
    await starts.drain();
    await farDaemon?.stop();
  };
  return {
    clock,
    home,
    far: () => {
      if (farDaemon === null) throw new Error("devbox was never started");
      return farDaemon;
    },
    reports,
    told,
    stopFar,
    stop: async () => {
      await home.stop();
      await stopFar();
    },
    credential: () => {
      const handed = handedLinkCredential(handedLast ?? "");
      if (handed === null)
        throw new Error("devbox was never handed a credential");
      return handed;
    },
    cut: async () => {
      severed = true;
      await Promise.all(
        [...lanes].map((lane) => lane.outgoing.close().catch(() => undefined)),
      );
      lanes.clear();
    },
    mend: () => {
      severed = false;
      stalled = false;
      drop = null;
      silenced = false;
    },
    stall: () => {
      stalled = true;
    },
    dropReplyTo: (procedure) => {
      const reply: DroppedReply = { procedure, id: null, lost: false };
      drop = reply;
      return () => reply.lost;
    },
    silence: () => {
      silenced = true;
    },
    farCalls: async (by, procedure, input) => {
      const id = `far-${procedure}`;
      const listed = heard
        .filter((line) => line.includes('"kind":"call"'))
        .map((line) => JSON.parse(line).listed)
        .at(-1);
      putOnControl(
        JSON.stringify({ kind: "call", id, procedure, input, by, listed }),
      );
      const answers = await until(
        async () => sent.filter((line) => line.includes(`"id":"${id}"`)),
        (lines) => lines.length > 0,
      );
      return answers[0]!;
    },
    readsOld: (on) => {
      readsOld = on;
    },
    holdCopiesOut: () => {
      copiesOut.held = true;
    },
    copiesOutHeld: () => copiesOut.waiting.length,
    older: (on) => {
      older = on;
    },
    holdListings: () => {
      holding.held = true;
    },
    loseHeldListings: () => {
      if (holding.waiting.length === 0) return 0;
      holding.held = false;
      return holding.waiting.splice(0).length;
    },
    letListingsGo: () => listingsLetGo(holding),
    holdCallBacks: () => {
      callBacks.held = true;
    },
    letCallBacksGo: () => listingsLetGo(callBacks),
    holdTakes: () => {
      takes.held = true;
    },
    takesHeld: () => takes.waiting.length,
    letTakesGo: () => listingsLetGo(takes),
    holdCallBacksOut: () => {
      callBacksOut.held = true;
    },
    callBacksOutHeld: () => callBacksOut.waiting.length,
    holdListingsOut: () => {
      listingsOut.held = true;
    },
    listingsOutHeld: () => listingsOut.waiting.length,
    letListingsOutGo: () => listingsLetGo(listingsOut),
    refuseCallBacksOut: (on) => {
      refusingCallBacks = on;
    },
    heard: () => heard,
    sent: () => sent,
    restartHome: async () => {
      await home.stop();
      home = await socketOf(
        await composedWith(
          code,
          build,
          repoOf,
          told,
          homeUnder,
          reports,
          clock,
        ),
        homeUnder,
      );
      return home;
    },
    restartFar: async () => {
      const handed = handedLinkCredential(handedLast ?? "");
      if (handed === null)
        throw new Error("devbox was never handed a credential");
      await farDaemon?.stop();
      farDaemon = await daemonOf(
        await composedWith(
          code,
          build,
          repoOf,
          {
            kind: "linked",
            machine: DEVBOX,
            credential: handed,
            askToStop: () => {},
            own: farOwn,
          },
          farUnder,
          reports,
          clock,
        ),
        farUnder,
      );
      return farDaemon;
    },
  };
};
export const linesOf = async (daemon: Daemon): Promise<readonly TendyLine[]> =>
  await rpcAnswer(daemon, "tendies.list", daemon.app, {});
export const homePlacedOn = async (
  daemon: Daemon,
  machine: string,
): Promise<void> => {
  const started = await until(
    () => rpcAnswer(daemon, "tendies.startHome", daemon.app, { machine }),
    (answer) => answer.kind === "done",
  );
  if (started.kind !== "done")
    throw new Error(
      `Home was not started on ${machine}: ${JSON.stringify(started)}`,
    );
  await until(
    () => linesOf(daemon),
    (lines) => lines.some((one) => one.parent === null),
  );
  await programmed(daemon);
};
export const nameOn = async (daemon: Daemon, tendy: TendyId): Promise<string> =>
  (await linesOf(daemon)).find((one) => one.id === tendy)!.name;
export const startOn = async (
  daemon: Daemon,
  parent: TendyId,
  machine: string,
  safety: Safety,
): Promise<TendyId> => {
  const answer = await rpcAnswer(daemon, "tendies.start", daemon.app, {
    name: null,
    role: "builder",
    parent,
    brief: "",
    machine,
    route: null,
    works: { kind: "garden" },
    once: null,
    reads: { kind: "tip" },
    tells: "nobody",
    reach: "all",
  });
  const started = startedBy(answer);
  if (started === null) throw new Error(JSON.stringify(answer));
  if (machine === "local") return started;
  await until(
    () => linesOf(daemon),
    (lines) => lines.some((one) => one.id === started),
  );
  await chosen(daemon, started, safety);
  return started;
};
export const listedOn = (
  daemon: Daemon,
  tendy: TendyId,
): Promise<readonly TendyLine[]> =>
  until(
    () => linesOf(daemon),
    (lines) => lines.some((one) => one.id === tendy),
  );
export const LEAVE_TOOL = `import { defineToolkit } from "tend"

export default defineToolkit({
  id: "leave",
  name: "Leave",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {
    result: { says: "Leaves the caller's result.", input: {}, onlyReads: false, calledBy: "anyone", call: async (tend) => tend.leaveResult("landed", "The shelf holds.") },
    name: { says: "Proposes a name for the caller's garden.", input: {}, onlyReads: false, calledBy: "anyone", call: async (tend) => tend.proposeName("jam shelf") },
    stand: { says: "Says where the caller's work stands.", input: {}, onlyReads: false, calledBy: "anyone", call: async (tend) => tend.stand("Tests pass; the pull request is open.") },
  },
  listens: [],
  words: {}, publishes: {},
  base: false,
  supervises: null,
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
})
`;
export const stateValuesOf = async (
  daemon: Daemon,
): Promise<ReadonlyMap<string, Json>> => {
  const state = await until(
    () => readState(realWorld(), join(daemon.under, "state")),
    (read) => read !== null,
  );
  return state?.values ?? new Map();
};
export const keptListingOf = async (
  daemon: Daemon,
  machine: string,
): Promise<FarListing | null> => {
  const values = await stateValuesOf(daemon);
  const doc: Doc = {
    revision: 0,
    part: (key) => values.get(key as string) ?? null,
    keys: () => [...values.keys()] as PartKey[],
  };
  const kept = keptListings(
    { doc: () => doc, commit: async () => doc },
    farListing,
    (what, error) => {
      throw new Error(what, { cause: error });
    },
  );
  return kept.last().get(machine as MachineId) ?? null;
};
export const partsOf = async (daemon: Daemon): Promise<readonly string[]> => [
  ...(await stateValuesOf(daemon)).keys(),
];
export const farBuilder = async (
  pair: Pair,
  safety: Safety,
): Promise<{
  readonly home: TendyId;
  readonly far: TendyId;
  readonly token: string;
}> => {
  const home = await homeOf(pair.home);
  const far = await startOn(pair.home, home, "devbox", safety);
  await listedOn(pair.home, far);
  return { home, far, token: tendyToken(pair.far(), 0) };
};
/** A Tendy asks to put jam on the shelf, and Safety refuses it: what the Tendy hears, and the card about it once the daemon given last shows it. */
export const jamRefused = async (
  daemon: Daemon,
  tendy: TendyId,
  shownAt: Daemon,
): Promise<{ readonly refused: Json; readonly card: Call }> => {
  const jam = rpc(daemon, "tools.call", tendyToken(daemon, 0), {
    call: "shelf.put",
    input: { item: "jam" },
  });
  const mailed = await until(
    async () =>
      daemon.program
        .deliveries()
        .map((one) => one.text)
        .filter((text) => RULES_CHECK.test(text)),
    (seen) => seen.length > 0,
  );
  await rpc(daemon, "tools.call", tendyToken(daemon, 1), {
    call: "safety-rules.verdict",
    input: {
      check: RULES_CHECK.exec(mailed[0] ?? "")?.[1] ?? "",
      verdict: "refuse",
      reason: "Jam waits for the person.",
      words: [],
      presses: [],
    },
  });
  const refused = (await jam).body;
  const { data } = await until(
    () => firstData(shownAt),
    (seen) => seen.data.asks.some((one) => one.from === tendy),
  );
  return { refused, card: data.asks.find((one) => one.from === tendy)! };
};
export const COMMAND = {
  tool: "Bash",
  input: { command: "bun test" },
  call: "command",
  subject: "bun test",
  cwd: "/work",
};
export const REACH_TOOL = `import { actsFor, defineToolkit, done } from "tend"

export default defineToolkit({
  id: "reach",
  name: "Reach",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {
    told: {
      says: "Reads what a Tendy was told.",
      input: { tendy: "string" },
      onlyReads: true,
      calledBy: "anyone",
      call: async (tend, input) => {
        const read = await tend.told(input.tendy as never)
        return read.kind === "told" ? done("told", read.told) : { kind: "refused", refusal: read.refusal }
      },
    },
    end: { says: "Ends a Tendy.", input: { tendy: "string" }, onlyReads: false, calledBy: "anyone", call: async (tend, input) => tend.end(input.tendy as never, "done") },
    once: { says: "Starts a Tendy once for a key, in the place named.", input: { key: "string", role: "string", brief: "string", place: "string" }, onlyReads: false, calledBy: "anyone", call: async (tend, input) => tend.start({ role: input.role, parent: input.place === "beside" ? tend.caller.garden : actsFor(tend.caller), name: null, brief: input.brief, machine: null, route: null, works: { kind: "garden" }, once: input.key, reads: { kind: "tip" }, tells: "nobody", reach: "all" }) },
    draw: { says: "Draws on the caller's canvas.", input: {}, onlyReads: false, calledBy: "anyone", call: async (tend) => tend.draw("canvas", { kind: "prose", markdown: "plan" }, "own") },
    page: { says: "Pages into the caller's canvas.", input: {}, onlyReads: false, calledBy: "anyone", call: async (tend) => tend.page("canvas", "plan", { kind: "markdown", markdown: "plan" }) },
    propose: { says: "Proposes taking the caller's asks off its board.", input: {}, onlyReads: false, calledBy: "anyone", call: async (tend) => tend.propose({ kind: "remove", region: "asks" }) },
    name: { says: "Proposes a name for the caller's garden.", input: {}, onlyReads: false, calledBy: "anyone", call: async (tend) => tend.proposeName("jam shelf") },
    roster: { says: "The roster as the caller sees it.", input: {}, onlyReads: true, calledBy: "anyone", call: async (tend) => done("roster", tend.roster().entries.map((one) => ({ id: one.id, name: one.name, parent: one.parent, machine: one.machine }))) },
  },
  listens: [],
  words: {}, publishes: {},
  base: false,
  supervises: null,
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
})
`;
export const reachCode = async (): Promise<string> => {
  const code = await scratch();
  await cp(ACCEPTANCE, code, { recursive: true });
  await writeFile(`${code}/toolkits/reach.ts`, REACH_TOOL);
  const builder = await readFile(`${code}/roles/builder.ts`, "utf8");
  await writeFile(
    `${code}/roles/builder.ts`,
    builder.replace(
      `"shelf.put"`,
      `"shelf.put", "reach.told", "reach.end", "reach.once", "reach.draw", "reach.page", "reach.propose", "reach.roster", "reach.name"`,
    ),
  );
  return code;
};
export const briefedOn = async (
  pair: Pair,
  parent: TendyId,
  brief: string,
): Promise<TendyId> => {
  const answer = await rpcAnswer(pair.home, "tendies.start", pair.home.app, {
    name: null,
    role: "builder",
    parent,
    brief,
    machine: "devbox",
    route: null,
    works: { kind: "garden" },
    once: null,
    reads: { kind: "tip" },
    tells: "nobody",
    reach: "all",
  });
  const started = startedBy(answer);
  if (started === null) throw new Error(JSON.stringify(answer));
  await listedOn(pair.home, started);
  return started;
};
export const reviewedCode = async (): Promise<string> => {
  const code = await scratch();
  await cp(ACCEPTANCE, code, { recursive: true });
  const review = await readFile(`${code}/toolkits/safety-review.ts`, "utf8");
  await writeFile(
    `${code}/toolkits/safety-review.ts`,
    review.replace(
      "checkWords(input.check, input.call, input.input)",
      '`${checkWords(input.check, input.call, input.input)}\\nIts brief: ${await tend.told(tend.caller.owner).then((told) => (told.kind === "told" ? told.told.brief : told.refusal.why))}`',
    ),
  );
  return code;
};
export const CHECK_LINE = /The check's id: (\S+)/;
export const checkOn = async (
  pair: Pair,
  at: number,
): Promise<{ readonly check: string; readonly text: string }> => {
  const mailed = await until(
    async () =>
      pair
        .far()
        .program.deliveries()
        .map((one) => one.text)
        .filter((text) => CHECK_LINE.test(text)),
    (seen) => seen.length > at,
  );
  const text = mailed[at] ?? "";
  return { check: CHECK_LINE.exec(text)?.[1] ?? "", text };
};
export type Judged = {
  readonly reviewer: TendyLine;
  readonly briefed: readonly boolean[];
  readonly heard: readonly Json[];
};
export const judgedTwice = async (
  pair: Pair,
  reviewerAt: number,
): Promise<Judged> => {
  const token = tendyToken(pair.far(), 0);
  const jam = rpc(pair.far(), "tools.call", token, {
    call: "shelf.put",
    input: { item: "jam" },
  });
  const first = await checkOn(pair, 0);
  const reviewer = (await linesOf(pair.far())).find(
    (one) => String(one.role) === "safety-reviewer",
  )!;
  const reviewerToken = tendyToken(pair.far(), reviewerAt);
  await rpc(pair.far(), "tools.call", reviewerToken, {
    call: "safety-review.verdict",
    input: {
      check: first.check,
      verdict: "allow",
      reason: "Jam belongs on the shelf.",
    },
  });
  const allowed = (await jam).body;
  const pickles = rpc(pair.far(), "tools.call", token, {
    call: "shelf.put",
    input: { item: "pickles" },
  });
  const second = await checkOn(pair, 1);
  await rpc(pair.far(), "tools.call", reviewerToken, {
    call: "safety-review.verdict",
    input: {
      check: second.check,
      verdict: "refuse",
      reason: "Pickles go in the pantry.",
    },
  });
  const refusedOne = (await pickles).body;
  return {
    reviewer,
    briefed: [first, second].map((check) =>
      check.text.includes("Its brief: Stock the devbox shelf."),
    ),
    heard: [allowed as Json, whyOfBody(refusedOne).split("\n")[0]!],
  };
};
export const rulesCode = async (): Promise<string> => {
  const code = await scratch();
  await cp(ACCEPTANCE, code, { recursive: true });
  await rm(`${code}/toolkits/safety-review.ts`);
  await writeFile(
    `${code}/toolkits/safety-rules.ts`,
    `export { default } from "${ROOT}/toolkits/safety-rules/index"\n`,
  );
  await writeFile(
    `${code}/roles/safety-reviewer.ts`,
    `export { default } from "${ROOT}/roles/safety-reviewer/index"\n`,
  );
  return code;
};
export const RULES_CHECK = /The check's id:\n`+\n(\S+)\n/;
export const STOPPED_ANSWERING =
  "Home's machine stopped answering, so Always allow may not have been kept. Allow once still lets this call run.";
export const rootOf = (lines: readonly TendyLine[]): TendyId =>
  lines.find((one) => one.parent === null)!.id;
export const linkKind = async (daemon: Daemon): Promise<string> =>
  (await rpcAnswer(daemon, "machines.links", daemon.app, {}))[0]?.link.kind ??
  "none";
export const cutOff = async (pair: Severable): Promise<void> => {
  await pair.cut();
  await until(
    () => linkKind(pair.home),
    (kind) => kind !== "connected",
  );
};
export const DIED = "the daemon died before it wrote the answer";
export const appliedUnwritten = async <T>(
  work: () => Promise<T>,
): Promise<T> => {
  shaping.world = (world, machine) => {
    if (machine.kind !== "linked") return world;
    const writeAtomic = async (
      path: string,
      bytes: Uint8Array,
    ): Promise<void> => {
      if (
        path.includes("/applied/") &&
        new TextDecoder().decode(bytes).includes(`"answered"`)
      )
        throw new Error(DIED);
      return world.files.writeAtomic(path, bytes);
    };
    return { ...world, files: { ...world.files, writeAtomic } };
  };
  try {
    return await work();
  } finally {
    shaping.world = (world) => world;
  }
};
export const unkeptOnDevbox = (reports: readonly string[]): readonly string[] =>
  reports.filter((line) => line.includes("could not keep that it was"));
export const reachPair = (): Promise<Severable> =>
  cachedCode("reach", async (code) => {
    await cp(ACCEPTANCE, code, { recursive: true });
    await writeFile(`${code}/toolkits/reach.ts`, REACH_TOOL);
    const builder = await readFile(`${code}/roles/builder.ts`, "utf8");
    await writeFile(
      `${code}/roles/builder.ts`,
      builder.replace(
        `"shelf.put"`,
        `"shelf.put", "reach.told", "reach.end", "reach.once", "reach.draw", "reach.page", "reach.propose", "reach.roster", "reach.name"`,
      ),
    );
  }).then((code) =>
    linkedPairOn(
      code,
      (under) => realBuild(`${under}/builds`, SDK),
      FAKE_REPO,
      "yolo",
      "dialing",
    ),
  );
export const startedIn = async (
  pair: Pair,
  token: string,
  key: string,
  brief: string,
  place: string,
): Promise<Answer> =>
  await rpcAnswer(pair.far(), "tools.call", token, {
    call: "reach.once",
    input: { key, role: "builder", brief, place },
  });
export const startedUnder = (
  pair: Pair,
  token: string,
  key: string,
  brief: string,
): Promise<Answer> => startedIn(pair, token, key, brief, "inside");
export const KEEPER = `import { defineRole } from "tend"

export default defineRole({
  id: "keeper",
  tools: ["branch.push", "branch.squash"],
  listens: [],
  skills: [],
  settings: [],
  secrets: [],
  board: "board.garden",
  helpers: [],
  carries: [],
  worksIn: { kind: "worktree" },
  programTools: "all",
  palette: "role-1",
  offeredFirst: false,
})
`;
export const READER = KEEPER.replace('id: "keeper"', 'id: "reader"')
  .replace('tools: ["branch.push", "branch.squash"]', "tools: []")
  .replace('worksIn: { kind: "worktree" }', 'worksIn: { kind: "reading" }');
const BASE_PATH =
  process.env.PATH ?? "/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin";
const GIT_EXEC_PATH = Bun.spawnSync(["git", "--exec-path"], {
  env: { PATH: BASE_PATH },
  stdout: "pipe",
  stderr: "ignore",
})
  .stdout.toString()
  .trim();
export const GIT_PATH =
  GIT_EXEC_PATH === "" ? BASE_PATH : `${GIT_EXEC_PATH}:${BASE_PATH}`;
export const GIT_BIN =
  GIT_EXEC_PATH === "" ? "git" : join(GIT_EXEC_PATH, "git");
export const GIT_ENV: readonly (readonly [string, string])[] = [
  ["PATH", GIT_PATH],
  ["GIT_CONFIG_NOSYSTEM", "1"],
  ["GIT_CONFIG_GLOBAL", "/dev/null"],
  ["GIT_AUTHOR_NAME", "Bench"],
  ["GIT_AUTHOR_EMAIL", "bench@example.invalid"],
  ["GIT_COMMITTER_NAME", "Bench"],
  ["GIT_COMMITTER_EMAIL", "bench@example.invalid"],
];
export const git = async (
  args: readonly string[],
  cwd: string,
): Promise<string> => {
  const output = await realWorld().processes.run(
    {
      program: GIT_BIN,
      args: [
        "-c",
        "core.hooksPath=/dev/null",
        "-c",
        "core.fsmonitor=false",
        ...args,
      ],
      cwd,
      env: GIT_ENV,
      stdin: new Uint8Array(),
    },
    null,
  );
  if (output.exit.kind !== "code" || output.exit.code !== 0)
    throw new Error(
      `git ${args.join(" ")} failed: ${new TextDecoder().decode(output.stderr)}`,
    );
  return new TextDecoder().decode(output.stdout).trim();
};
export const bareRemote = async (
  folder: string,
  name: string,
): Promise<string> => {
  const template = await cachedTemplate(`bare:${name}`, async (tpl) => {
    const bare = join(tpl, name);
    await git(
      ["init", "--quiet", "--bare", "--initial-branch=main", "--", bare],
      tpl,
    );
    const seed = join(tpl, "seed");
    await git(["init", "--quiet", "--initial-branch=main", "--", seed], tpl);
    await writeFile(join(seed, "README"), "the shelf\n");
    await git(["add", "README"], seed);
    await git(["commit", "--quiet", "-m", "first"], seed);
    await git(["push", "--quiet", bare, "main"], seed);
  });
  await cp(template, folder, { recursive: true });
  return join(folder, name);
};
export type Kept = Daemon & {
  readonly remote: string;
  readonly bare: string;
  readonly root: string;
};
export const keeperDaemon = (orphan: TendyId | null): Promise<Kept> =>
  keeperDaemonOver(orphan, (repo) => repo, KEEPER, "remote.git");
export const LANDING = `import { defineToolkit } from "tend"

export default defineToolkit({
  id: "landing",
  name: "Landing",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {
    land: { says: "Lands your worktree's head on the default branch, as a fast-forward.", input: {}, onlyReads: false, calledBy: "anyone", call: async (tend) => tend.land() },
  },
  listens: [],
  words: {}, publishes: {},
  base: false,
  supervises: null,
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
})
`;
export const LANDER = KEEPER.replace(
  'tools: ["branch.push", "branch.squash"]',
  'tools: ["branch.push", "branch.squash", "landing.land"]',
);
export const keeperDaemonOver = async (
  orphan: TendyId | null,
  over: (repo: Repo) => Repo,
  keeper: string,
  bareName: string,
): Promise<Kept> => {
  const code = await cachedCode(`keeper-daemon:${keeper}`, async (dir) => {
    await cp(ACCEPTANCE, dir, { recursive: true });
    await writeFile(
      `${dir}/toolkits/branch.ts`,
      await readFile(
        resolve(import.meta.dir, "../../../../toolkits/branch/index.ts"),
        "utf8",
      ),
    );
    await writeFile(`${dir}/toolkits/landing.ts`, LANDING);
    await writeFile(`${dir}/roles/keeper.ts`, keeper);
    await writeFile(`${dir}/roles/reader.ts`, READER);
    await cp(GARDEN_TOOL, `${dir}/toolkits/garden`, { recursive: true });
  });
  const folder = await scratch();
  const bare = await bareRemote(folder, bareName);
  const remote = `file://${bare}`;
  const under = await scratch();
  const world = helperStandIn(realWorld());
  const repo = over(
    gitRepo(
      world,
      `${under}/repos`,
      () => [["PATH", GIT_PATH]],
      GITHUB,
      "the bench machine",
    ),
  );
  const root = `${under}/worktrees`;
  if (orphan !== null) {
    await writeFile(`${under}/tend-daemon-folder`, "");
    const left = worktrees(
      gitRepo(
        world,
        `${under}/repos`,
        () => [["PATH", GIT_PATH]],
        GITHUB,
        "the bench machine",
      ),
      world.files,
      root,
      { bytes: 100_000_000, entries: 1_000_000 },
    );
    if ("kind" in left) throw new Error(left.why);
    const out = await left.checkout(
      orphan,
      {
        remote: parseRemote(remote) as Remote,
        branch: parseBranch(orphan) as Branch,
        from: "kept-or-default",
      },
      null,
    );
    if (out.kind !== "checked-out") throw new Error(JSON.stringify(out));
  }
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
      build: realBuild(`${under}/builds`, SDK),
      report: () => {},
      repo,
      worktrees: root,
      holder: HOLDER,
      machine: UNTOLD,
      under,
      code,
      home: await scratch(),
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
  return yolo({
    under,
    socket: composed.socket,
    app,
    program,
    remote,
    bare,
    root,
    stop: () => runtime.dispose(),
  });
};
export const shedCode = (): Promise<string> => realRolesCode();
export type Shed = {
  readonly daemon: Builders;
  readonly call: (name: string, input: Json) => Promise<Answer>;
  readonly shed: TendyId;
};
export const SHED = "Shed reviews";
export const shedSet = (garden: TendyId): Json => ({
  garden,
  changes: [
    {
      id: "roles.carry",
      value: [
        { role: "gardener", toolkit: "reviewers" },
        { role: "gardener", toolkit: "github" },
      ],
      was: null,
    },
    {
      id: "roles.board",
      value: [{ role: "gardener", component: "reviewers.desk" }],
      was: null,
    },
    { id: "automations", value: "on", was: null },
    { id: "reviewers.autoReviewFor", value: "o/r", was: null },
  ],
});
export const SHED_IDS: readonly string[] = [
  "roles.carry",
  "roles.board",
  "automations",
  "reviewers.autoReviewFor",
];
export const SHED_CARD = [
  "Change 4 settings in Shed reviews",
  "Each role's toolkits here: Added Gardener · Toolkit: Reviewers; Added Gardener · Toolkit: GitHub",
  "The board each role starts from here: Added Gardener · Board starts from: Reviewers desk",
  "Automations: Off → On",
  "Automatic reviews: `off` → `o/r`",
];
export const SHED_ROWS = (garden: TendyId): Json => ({
  kind: "garden",
  garden,
  rows: [
    {
      kind: "setting",
      id: "roles.carry",
      value: [
        { role: "gardener", toolkit: "reviewers" },
        { role: "gardener", toolkit: "github" },
      ],
      now: "none",
      says: {
        label: "Each role's toolkits here",
        to: "Gardener: Reviewers, GitHub",
        effect:
          "Added Gardener · Toolkit: Reviewers\nAdded Gardener · Toolkit: GitHub",
        critical: {
          why: "it gives a role tools, listeners that run on a clock and sometimes a supervisor over its calls",
          runs: "never",
        },
      },
    },
    {
      kind: "setting",
      id: "roles.board",
      value: [{ role: "gardener", component: "reviewers.desk" }],
      now: "none",
      says: {
        label: "The board each role starts from here",
        to: "Gardener: Reviewers desk",
        effect: "Added Gardener · Board starts from: Reviewers desk",
        critical: null,
      },
    },
    {
      kind: "setting",
      id: "automations",
      value: "on",
      now: "Off",
      says: {
        label: "Automations",
        to: "On",
        effect: null,
        critical: {
          why: "it starts work on a clock and hands pull requests on to be fixed",
          runs: "never",
        },
      },
    },
    {
      kind: "setting",
      id: "reviewers.autoReviewFor",
      value: "o/r",
      now: "`off`",
      says: {
        label: "Automatic reviews",
        to: "o/r",
        effect: null,
        critical: {
          why: "it posts reviews of pull requests in your name. Each repository needs your yes, also where automatic reviews were on before Tend was updated",
          runs: "never",
        },
      },
    },
  ],
});
export const SETTINGS_PROPOSED =
  "Nothing is written yet: the set waits as one question on your proposals card, drawn as the settings' own rows, where the person may change any of them and then picks Save to write the set as they left it, or Drop. Their answer reaches you as a letter that says, for each setting they changed, what you proposed and what they set, and nothing is written when a value moved since.";
export const GUARDIANS = "reviewers.guardians";
export const GUARDIANS_LABEL =
  "Guardians: a Tendy that changes the same files reviews a pull request in its own garden";
export const homeTendyIn = (): Promise<Shed> =>
  homeTendyWith(fakeSecretStore());
export type HomeCaller = {
  readonly daemon: Builders;
  readonly call: (name: string, input: Json) => Promise<Answer>;
};
export const callerIn = async (
  daemon: Daemon,
  tendy: TendyId,
): Promise<HomeCaller["call"]> => {
  daemon.program.play([{ kind: "say", text: "hello" }]);
  await rpc(daemon, "tendies.say", daemon.app, {
    tendy,
    words: "hello",
    id: sayOf("hello"),
    goes: "now",
    files: [],
    pointed: [],
  });
  await until(
    () => rowsOf(daemon, tendy),
    (rows) => rows.some((row) => row.kind === "agent"),
  );
  const token = tendyToken(daemon, daemon.program.launches().length - 1);
  return (name, input) =>
    rpcAnswer(daemon, "tools.call", token, { call: name, input });
};
export type HeldAtHome = {
  readonly settings: readonly string[];
  readonly picks: readonly string[];
};
const PICKS = /^roles\.(.+)\.(models|accounts)$/;
export const heldAtHome = async (
  call: HomeCaller["call"],
  listed: readonly ListedSetting[],
): Promise<HeldAtHome> => {
  const read = await call("settings.read", { garden: "home", find: null });
  if (read.kind !== "done") throw new Error(JSON.stringify(read));
  const ids = (
    read.done.sections as readonly {
      readonly items: readonly { readonly id: string }[];
    }[]
  ).flatMap((one) => one.items.map((item) => item.id));
  const settings = new Set(listed.map((one) => String(one.setting.id)));
  return {
    settings: ids.filter((id) => !PICKS.test(id) && settings.has(id)).sort(),
    picks: [...new Set(ids.flatMap((id) => PICKS.exec(id)?.[1] ?? []))].sort(),
  };
};
export const homeCallerOn = async (
  code: string,
  secrets: SecretStore,
): Promise<HomeCaller> => {
  const daemon = await buildersWith(await scratch(), NONE, code, secrets);
  return { daemon, call: await callerIn(daemon, daemon.home) };
};
export const ownNotes = async (): Promise<string> => {
  const own = await scratch();
  await cp(resolve(ROOT, "tests/own/toolkits/notes"), `${own}/toolkits/notes`, {
    recursive: true,
    filter: (path) => !path.endsWith(".test.ts"),
  });
  return own;
};
export const homeTendyWith = async (secrets: SecretStore): Promise<Shed> => {
  const code = await staticRealRolesCode();
  const { daemon, call } = await homeCallerOn(code, secrets);
  // The Shed proposal turns on Automations in a garden that inherits Off.
  await setHomeAutomations(daemon, "off");
  const shed = startedBy(
    await call("garden.start", {
      role: "gardener",
      parent: daemon.home,
      name: SHED,
      brief: "Review the pull requests of o/shed.",
      machine: null,
      route: null,
      works: { kind: "garden" },
      once: null,
    }),
  );
  if (shed === null) throw new Error("Shed reviews was not started");
  return { daemon, call, shed };
};
export const homeTendyCarrying = async (carried: {
  readonly role: string;
  readonly toolkit: string;
}): Promise<Shed> => {
  const shed = await homeTendyIn();
  const written = await rpc(shed.daemon, "settings.write", shed.daemon.app, {
    tendy: shed.daemon.home,
    id: "roles.carry",
    path: [],
    value: [carried],
  });
  if (written.status !== 200)
    throw new Error(`Home did not take ${JSON.stringify(carried)}`);
  return shed;
};
export const shedChosen = async (
  daemon: Daemon,
  garden: TendyId,
): Promise<readonly (readonly [string, Json, boolean])[]> =>
  listedOf(
    (await rpcAnswer(daemon, "tendies.settings", daemon.app, {
      tendy: garden,
    })) as unknown as Json,
  ).filter(([id]) => SHED_IDS.includes(id));
export type CardPress = { readonly label: string };
export type Card = {
  readonly words: readonly string[];
  readonly presses: readonly CardPress[];
};
export const proposalsOf = async (
  daemon: Daemon,
  tendy: TendyId,
): Promise<Call | null> =>
  (await firstData(daemon)).data.asks.find(
    (one) => one.from === tendy && one.askedBy === "proposal",
  ) ?? null;
export const endedCardOf = async (
  daemon: Daemon,
  tendy: TendyId,
): Promise<Call | null> =>
  (await firstData(daemon)).data.asks.find(
    (one) => one.from === tendy && one.key === "ended-tendies",
  ) ?? null;
export const settingsCard = async (
  daemon: Daemon,
  tendy: TendyId,
): Promise<Card> => {
  const proposals = await proposalsOf(daemon, tendy);
  const question = (proposals === null ? [] : questionsOf(proposals)).find(
    (one) => one.question.startsWith("Change "),
  );
  if (question === undefined) return { words: [], presses: [] };
  return {
    words: question.question.split("\n"),
    presses: question.options.map((one) => ({ label: one.label })),
  };
};
export type Edit = { readonly id: string; readonly value: Json };
export const answerEdited = async (
  daemon: Daemon,
  tendy: TendyId,
  labels: readonly string[],
  edits: readonly Edit[],
): Promise<Answer> => {
  const ask = await proposalsOf(daemon, tendy);
  if (ask === null) return refused("gone", "no proposals wait");
  const replyOf = (label: string, at: number): Json =>
    questionsOf(ask)[at]?.settings === null || edits.length === 0
      ? { kind: "picked", labels: [label], words: "" }
      : { kind: "edited", labels: [label], words: "", edits };
  const answered = await rpc(daemon, "asks.answer", daemon.app, {
    ask: ask.id,
    version: ask.version,
    replies: labels.map(replyOf),
  });
  return answered.status === 200
    ? done("answered", ask.id)
    : refused(
        "invalid",
        (answered.body as { readonly error: { readonly why: string } }).error
          .why,
      );
};
export const answerCard = (
  daemon: Daemon,
  tendy: TendyId,
  labels: readonly string[],
): Promise<Answer> => answerEdited(daemon, tendy, labels, []);
export const guardiansOf = async (
  daemon: Daemon,
  garden: TendyId,
): Promise<readonly [Json, boolean] | null> => {
  const found = listedOf(
    (await rpcAnswer(daemon, "tendies.settings", daemon.app, {
      tendy: garden,
    })) as unknown as Json,
  ).find(([id]) => id === GUARDIANS);
  return found === undefined ? null : [found[1], found[2]];
};
export const pressCard = (
  daemon: Daemon,
  tendy: TendyId,
  press: CardPress,
): Promise<Answer> => answerCard(daemon, tendy, [press.label]);
export const restatedCard = (
  daemon: Daemon,
  tendy: TendyId,
  was: Card,
): Promise<Card> =>
  until(
    () => settingsCard(daemon, tendy),
    (card) => JSON.stringify(card) !== JSON.stringify(was),
  );
export const toldOf = async (
  daemon: Daemon,
  tendy: TendyId,
  words: string,
): Promise<string> =>
  JSON.stringify(
    await until(
      () => rowsOf(daemon, tendy),
      (rows) => JSON.stringify(rows).includes(words),
    ),
  );
export const LAMP_SMALL = {
  id: ModelId.spelled("lamp-small"),
  name: "Lamp small",
  efforts: [Effort.spelled("low"), Effort.spelled("high")],
  defaultEffort: Effort.spelled("low"),
  preferred: false,
  ...UNSAID,
};
export const LAMP_TINY = {
  id: ModelId.spelled("lamp-tiny"),
  name: "Lamp tiny",
  efforts: [Effort.spelled("low")],
  defaultEffort: Effort.spelled("low"),
  preferred: false,
  ...UNSAID,
};
export const LAMP_LARGE = {
  id: ModelId.spelled("lamp-large"),
  name: "Lamp large",
  efforts: [Effort.spelled("high")],
  defaultEffort: Effort.spelled("high"),
  preferred: true,
  ...UNSAID,
};
export const LAMP_PROGRAMS: Json = [
  ...(STAND_IN_PROGRAMS as readonly Json[]),
  {
    name: "lamp",
    kind: "claude-code",
    machine: "local",
    executable: "/programs/lamp",
    on: true,
  },
  {
    name: "wick",
    kind: "claude-code",
    machine: "local",
    executable: "/programs/wick",
    on: true,
  },
  {
    name: "taper",
    kind: "claude-code",
    machine: "local",
    executable: "/programs/taper",
    on: true,
  },
];
export const lampCard = (id: string, credential: Json): Json => ({
  id,
  program: "lamp",
  credential,
  serves: [
    { kind: "model", model: "lamp-small" },
    { kind: "model", model: "lamp-large" },
  ],
  restore: true,
  at: { x: 0, y: 0 },
});
export const LAMP_LADDERS: Json = [
  ...(STAND_IN_LADDERS as readonly Json[]),
  {
    kind: "accounts",
    name: "Lamp",
    applies: { kind: "roles", roles: ["builder"] },
    start: "own",
    cards: [lampCard("own", { kind: "own" })],
    lines: [],
  },
  {
    kind: "models",
    name: "Lamp",
    applies: { kind: "roles", roles: ["builder", "fixer"] },
    start: "large",
    cards: [
      {
        id: "large",
        target: { kind: "model", model: "lamp-large" },
        effort: null,
        at: { x: 0, y: 0 },
      },
    ],
    lines: [],
  },
];
export type RoleRun = {
  readonly role: string;
  readonly models: {
    readonly id: string;
    readonly now: Json;
    readonly words: string;
    readonly from: string | null;
  };
  readonly accounts: {
    readonly id: string;
    readonly now: Json;
    readonly words: string;
    readonly from: string | null;
  };
};
export type OfferedProgram = {
  readonly program: string;
  readonly models: readonly { readonly id: string }[];
};
export type RolesRead = {
  readonly runs: readonly RoleRun[];
  readonly machines: readonly (
    | { readonly machine: string; readonly programs: readonly OfferedProgram[] }
    | { readonly machine: string; readonly unanswered: string }
  )[];
};
export const rolesRead = (answer: Answer): RolesRead => {
  const read =
    answer.kind === "done"
      ? (answer.done as unknown as Partial<RolesRead>)
      : {};
  return { runs: read.runs ?? [], machines: read.machines ?? [] };
};
export const runOf = (read: RolesRead, role: string): RoleRun | undefined =>
  read.runs.find((one) => one.role === role);
export const lampListed = (read: RolesRead): boolean =>
  read.machines.some(
    (one) =>
      "programs" in one &&
      one.programs.some(
        (program) => program.program === "lamp" && program.models.length > 0,
      ),
  );
export const servingOnly = (
  id: string,
  program: string,
  serves: readonly Json[],
): Json => ({
  id,
  program,
  credential: { kind: "own" },
  serves,
  restore: true,
  at: { x: 0, y: 0 },
});
export const SMALL_TARGET: Json = { kind: "model", model: "lamp-small" };
export const LARGE_TARGET: Json = { kind: "model", model: "lamp-large" };
export const threeAccounts = (wickServes: readonly Json[]): Json => [
  ...(STAND_IN_LADDERS as readonly Json[]),
  {
    kind: "accounts",
    name: "Lamp",
    applies: { kind: "roles", roles: ["builder"] },
    start: "a1",
    cards: [
      servingOnly("a1", "lamp", [SMALL_TARGET, LARGE_TARGET]),
      servingOnly("a2", "wick", wickServes),
      servingOnly("a3", "taper", [SMALL_TARGET]),
    ],
    lines: [
      { from: "a1", on: "any-refusal", to: "a2" },
      { from: "a2", on: "any-refusal", to: "a3" },
    ],
  },
  {
    kind: "models",
    name: "Lamp",
    applies: { kind: "roles", roles: ["builder"] },
    start: "large",
    cards: [
      { id: "large", target: LARGE_TARGET, effort: null, at: { x: 0, y: 0 } },
    ],
    lines: [],
  },
];
export const THREE_ACCOUNTS = threeAccounts([LARGE_TARGET]);
export const SMALL_NOW: Json = [{ model: "lamp-small", effort: null }];
export const OWN = "The machine's own sign-in";
export const lampShed = (): Promise<Shed> => lampShedOn(LAMP_LADDERS);
export const lampShedOn = async (ladders: Json): Promise<Shed> => {
  const shed = await homeTendyIn();
  for (const _ of [1, 2, 3, 4])
    shed.daemon.program.offer({
      kind: "listed",
      models: [LAMP_SMALL, LAMP_LARGE],
    });
  for (const [id, value] of [
    ["programs", LAMP_PROGRAMS],
    ["models.ladders", ladders],
  ] as const) {
    const written = await rpcAnswer(
      shed.daemon,
      "settings.write",
      shed.daemon.app,
      { tendy: shed.daemon.home, id, path: [], value },
    );
    if (written.kind !== "done")
      throw new Error(`${id} was not written: ${JSON.stringify(written)}`);
  }
  return shed;
};
export const readRoles = async (shed: Shed): Promise<RolesRead> =>
  rolesRead(
    await until(
      () => shed.call("settings.read", { garden: shed.shed, find: "models" }),
      (seen) => lampListed(rolesRead(seen)),
    ),
  );
export const SMALL_SET = (garden: TendyId, was: Json): Json => ({
  garden,
  changes: [
    {
      id: "roles.builder.models",
      value: [{ model: "lamp-small", effort: "high" }],
      was,
    },
  ],
});
export const LARGE_NOW: Json = [{ model: "lamp-large", effort: null }];
export const WORK = "file:///work/orchard.git";
export const holding =
  (onHome: boolean, onFar: boolean): RepoOf =>
  (_world, _under, machine) => {
    const repo = fakeRepo();
    if (machine.kind === "linked" ? onFar : onHome) {
      repo.serve(parseRemote(WORK) as Remote);
      void repo.ensure(parseRemote(WORK) as Remote, "latest", null);
    }
    return repo;
  };
export const SAT_AT = "the machine you sit at";
export const farGardenCode = async (): Promise<string> => {
  const code = await scratch();
  await cp(ACCEPTANCE, code, { recursive: true });
  await cp(GARDEN_TOOL, `${code}/toolkits/garden`, { recursive: true });
  await writeFile(
    `${code}/roles/keeper.ts`,
    KEEPER.replace('tools: ["branch.push", "branch.squash"]', "tools: []"),
  );
  return code;
};
export type HomeTendy = {
  readonly pair: Severable;
  readonly home: TendyId;
  readonly call: (name: string, input: Json) => Promise<Answer>;
};
export const homeTendyOn = async (repos: RepoOf): Promise<HomeTendy> =>
  homeTendyOver(
    await cachedCode("far-garden", async (dir) => {
      await cp(ACCEPTANCE, dir, { recursive: true });
      await cp(GARDEN_TOOL, `${dir}/toolkits/garden`, { recursive: true });
      await writeFile(
        `${dir}/roles/keeper.ts`,
        KEEPER.replace('tools: ["branch.push", "branch.squash"]', "tools: []"),
      );
    }),
    repos,
  );
export const homeTendyOver = async (
  code: string,
  repos: RepoOf,
): Promise<HomeTendy> => {
  const pair = await linkedPairOn(
    code,
    (under) => realBuild(`${under}/builds`, SDK),
    repos,
    "yolo",
    "dialing",
  );
  const home = await homeOf(pair.home);
  pair.home.program.play([{ kind: "say", text: "hello" }]);
  await rpc(pair.home, "tendies.say", pair.home.app, {
    tendy: home,
    words: "hello",
    id: sayOf("hello"),
    goes: "now",
    files: [],
    pointed: [],
  });
  await until(
    () => rowsOf(pair.home, home),
    (rows) => rows.some((row) => row.kind === "agent"),
  );
  const token = tendyToken(pair.home, pair.home.program.launches().length - 1);
  return {
    pair,
    home,
    call: (name, input) =>
      rpcAnswer(pair.home, "tools.call", token, { call: name, input }),
  };
};
export const ONE_OFF = "One-off tickets";
export const oneOffStart = (home: TendyId, machine: string | null): Json => ({
  role: "gardener",
  parent: home,
  name: ONE_OFF,
  brief:
    '"a garden for one-off tickets, on the other machine, on the work repository"',
  machine,
  route: null,
  works: { kind: "garden" },
  once: null,
});
export const missing = (path: string): Promise<boolean> =>
  stat(path).then(
    () => false,
    () => true,
  );
export const keeperCode = async (): Promise<string> => {
  const code = await scratch();
  await cp(ACCEPTANCE, code, { recursive: true });
  await writeFile(
    `${code}/toolkits/branch.ts`,
    await readFile(
      resolve(import.meta.dir, "../../../../toolkits/branch/index.ts"),
      "utf8",
    ),
  );
  await writeFile(`${code}/roles/keeper.ts`, KEEPER);
  return code;
};
export const GIT_REPOS: RepoOf = (world, under) =>
  gitRepo(
    world,
    `${under}/repos`,
    () => [["PATH", GIT_PATH]],
    GITHUB,
    "the bench machine",
  );
export const keeperPair = async (): Promise<Severable> =>
  linkedPairOn(
    await cachedCode("keeper", async (dir) => {
      await cp(ACCEPTANCE, dir, { recursive: true });
      await writeFile(
        `${dir}/toolkits/branch.ts`,
        await readFile(
          resolve(import.meta.dir, "../../../../toolkits/branch/index.ts"),
          "utf8",
        ),
      );
      await writeFile(`${dir}/roles/keeper.ts`, KEEPER);
    }),
    (under) => realBuild(`${under}/builds`, SDK),
    GIT_REPOS,
    "yolo",
    "dialing",
  );
export const startKeeper = async (
  pair: Pair,
  parent: TendyId,
): Promise<Answer> =>
  await rpcAnswer(pair.home, "tendies.start", pair.home.app, {
    name: null,
    role: "keeper",
    parent,
    brief: "",
    machine: "devbox",
    route: null,
    works: { kind: "garden" },
    once: null,
    reads: { kind: "tip" },
    tells: "nobody",
    reach: "all",
  });
export const startedOnceRead = (pair: Pair, parent: TendyId): Promise<Answer> =>
  until(
    () => startKeeper(pair, parent),
    (answer) => answer.kind === "done",
  );
export const clonesIn = async (under: string): Promise<number> =>
  (await readdir(`${under}/repos`).catch(() => [])).filter((name) =>
    name.endsWith(".git"),
  ).length;
export const MESSAGES = resolve(
  import.meta.dir,
  "../../../../toolkits/messages/index.ts",
);
export const ASKER = `import { defineRole } from "tend"

export default defineRole({
  id: "asker",
  tools: ["messages.ask", "messages.withdraw", "messages.mail"],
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
})
`;
export const QUESTION = {
  question: "Ship the shelf tonight?",
  options: [
    { label: "Yes", consequence: "it ships tonight", lean: true, whole: null },
    {
      label: "No",
      consequence: "it waits for morning",
      lean: false,
      whole: null,
    },
  ],
};
export type Asking = Daemon & { restart(): Promise<Asking> };
export const askingOn = async (
  code: string,
  under: string,
): Promise<Asking> => {
  const world = {
    ...helperStandIn(realWorld()),
    clock: manualClock(FAKE_START),
  };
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
      build: realBuild(`${under}/builds`, SDK),
      report: () => {},
      repo: fakeRepo(),
      worktrees: `${under}/worktrees`,
      holder: HOLDER,
      machine: UNTOLD,
      under,
      code,
      home: await scratch(),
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
  const stop = () => runtime.dispose();
  return yolo({
    under,
    socket: composed.socket,
    app,
    program,
    stop,
    restart: async () => {
      await stop();
      return askingOn(code, under);
    },
  });
};
export const asking = async (): Promise<Asking> => {
  const code = await cachedCode("asking", async (dir) => {
    await cp(ACCEPTANCE, dir, { recursive: true });
    await cp(MESSAGES, `${dir}/toolkits/messages.ts`);
    await writeFile(`${dir}/roles/asker.ts`, ASKER);
  });
  return askingOn(code, await scratch());
};
export let shelfAsks = 0;
export const shelfAsk = (): Json => ({
  argument: { kind: "none" },
  key: `shelf-${(shelfAsks += 1)}`,
  holdsUp: "the shelf going out",
  answerWithinMinutes: 60,
  context: "shipping the shelf",
  questions: [QUESTION],
  wait: { kind: "blocks" },
});
export const raiseAsk = async (
  daemon: Daemon,
  token: string,
): Promise<{ readonly body: Json; readonly id: string }> => {
  const body = (
    await rpc(daemon, "tools.call", token, {
      call: "messages.ask",
      input: shelfAsk(),
    })
  ).body;
  const answer = decoded(answerCodec, body);
  return {
    body,
    id:
      answer.kind === "queued" && answer.condition.on.kind === "asks"
        ? answer.condition.on.asks[0]!
        : "",
  };
};
export const listedAsks = async (
  daemon: Daemon,
): Promise<readonly { readonly id: string; readonly from: string }[]> =>
  await rpcAnswer(daemon, "asks.list", daemon.app, {});
export const mailRows = async (
  daemon: Daemon,
  tendy: TendyId,
): Promise<readonly TranscriptRow[]> =>
  (await rowsOf(daemon, tendy)).filter((row) => row.kind === "mail");
export const errorOf = (
  body: Json,
): { readonly kind: string; readonly why: string } =>
  (body as { readonly error: { readonly kind: string; readonly why: string } })
    .error;
export const settleFor = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));
export const TENDY_TOOL = resolve(
  import.meta.dir,
  "../../../../toolkits/tendy/index.ts",
);
export const GARDEN_TOOL = resolve(
  import.meta.dir,
  "../../../../toolkits/garden",
);
export const GITHUB_GRAPHQL = "https://api.github.com/graphql";
export const PR_LINK = "https://github.com/acme/shelf/pull/7";
export const GITHUB_CHECK_RUNS =
  "https://api.github.com/repos/acme/shelf/commits/";
export const PR_HEAD = "a".repeat(40);
export const GITHUB_PULLS = "https://api.github.com/repos/acme/shelf/pulls";
export const PUSHED = ["robin/shelf", "main"];
export type Opened = {
  readonly authorization: string | null;
  readonly sent: { readonly head: string; readonly [field: string]: Json };
};
export type GitHubStandIn = {
  shown: Json;
  readonly asked: Json[];
  readonly listed: Json[];
  readonly opened: Opened[];
  readonly tips: Map<string, string>;
  readonly merged: Json[];
};
export const githubAnswer = (
  body: Json,
): Awaited<ReturnType<World["http"]["send"]>> => ({
  kind: "response",
  status: 200,
  headers: [],
  body: new TextEncoder().encode(JSON.stringify(body)),
});
export const RATE = {
  cost: 1,
  remaining: 3999,
  resetAt: "2026-01-05T10:00:00Z",
};
const openOn = (github: GitHubStandIn, head: string): Json =>
  github.opened
    .filter((one) => one.sent.head === head)
    .map(() => ({ number: 7, url: PR_LINK, isCrossRepository: false }));
export const lookFor = (
  github: GitHubStandIn,
  variables: {
    readonly head: string;
    readonly headRef: string;
    readonly baseRef: string;
  },
): Json => {
  const known = (ref: string): Json =>
    [...PUSHED, ...github.tips.keys()].some(
      (branch) => `refs/heads/${branch}` === ref,
    )
      ? { name: ref.slice("refs/heads/".length) }
      : null;
  return {
    rateLimit: RATE,
    repository: {
      head: known(variables.headRef),
      base: known(variables.baseRef),
      pullRequests: { nodes: openOn(github, variables.head) },
    },
  };
};
const handedInLook = (
  github: GitHubStandIn,
  variables: { readonly head: string },
): Json => {
  const tip = github.tips.get(variables.head);
  return {
    rateLimit: RATE,
    repository: {
      defaultBranchRef: { name: "main" },
      branch: tip === undefined ? null : { target: { oid: tip } },
      pullRequests: { nodes: openOn(github, variables.head) },
    },
  };
};
const searched = (github: GitHubStandIn): Json => {
  const nodes = github.opened.map((one) => ({
    number: 7,
    title: one.sent["title"] ?? "",
    url: PR_LINK,
    author: { login: "tend-agent" },
    isDraft: true,
    headRefName: one.sent.head,
    baseRefName: one.sent["base"] ?? "main",
    headRefOid: github.tips.get(one.sent.head) ?? PR_HEAD,
    updatedAt: "2026-01-04T00:00:00Z",
    labels: { nodes: [] },
  }));
  return { rateLimit: RATE, search: { issueCount: nodes.length, nodes } };
};
export const githubStandIn = (world: World, github: GitHubStandIn): World => ({
  ...world,
  processes: {
    ...world.processes,
    run: (cmd, signal) =>
      cmd.program === "gh" && cmd.args[0] === "auth"
        ? Promise.resolve({
            exit: { kind: "code", code: 0 },
            stdout: new TextEncoder().encode("made-up-github-token\n"),
            stderr: new Uint8Array(),
          })
        : world.processes.run(cmd, signal),
  },
  http: {
    ...world.http,
    send: async (request, signal) => {
      if (
        request.url.startsWith(GITHUB_CHECK_RUNS) &&
        request.url.includes("/check-runs?")
      )
        return githubAnswer({ total_count: 0, check_runs: [] });
      if (request.socket !== null) return world.http.send(request, signal);
      if (request.method === "POST" && request.url === GITHUB_PULLS) {
        github.opened.push({
          authorization:
            request.headers.find(([name]) => name === "authorization")?.[1] ??
            null,
          sent: JSON.parse(
            new TextDecoder().decode(request.body),
          ) as Opened["sent"],
        });
        return githubAnswer({
          number: 7,
          html_url: PR_LINK,
          head: { sha: PR_HEAD },
        });
      }
      if (
        request.method === "POST" &&
        request.url === `${GITHUB_PULLS}/7/reviews`
      )
        return githubAnswer({
          id: 40,
          html_url: `${PR_LINK}#pullrequestreview-40`,
        });
      if (
        request.method === "PUT" &&
        request.url === `${GITHUB_PULLS}/7/merge`
      ) {
        github.merged.push(
          JSON.parse(new TextDecoder().decode(request.body)) as Json,
        );
        return githubAnswer({
          sha: "d".repeat(40),
          merged: true,
          message: "Pull Request successfully merged",
        });
      }
      if (request.url !== GITHUB_GRAPHQL)
        throw new Error(
          `the composed tests reach no network: ${request.method} ${request.url} has no stand-in`,
        );
      const asked = JSON.parse(new TextDecoder().decode(request.body)) as {
        readonly query: string;
        readonly variables: Json;
      };
      if (asked.query.includes("search(query:"))
        return githubAnswer({ data: searched(github) });
      if (asked.query.includes("branch: ref(qualifiedName:"))
        return githubAnswer({
          data: handedInLook(
            github,
            asked.variables as { readonly head: string },
          ),
        });
      if (asked.query.includes("pullRequests(headRefName:"))
        return githubAnswer({
          data: lookFor(
            github,
            asked.variables as {
              readonly head: string;
              readonly headRef: string;
              readonly baseRef: string;
            },
          ),
        });
      if (asked.query.includes("pullRequests(states: OPEN")) {
        github.listed.push(asked.variables);
        return githubAnswer({
          data: {
            rateLimit: RATE,
            repository: {
              pullRequests: {
                pageInfo: { hasNextPage: false, endCursor: null },
                nodes: [],
              },
            },
          },
        });
      }
      github.asked.push(asked.variables);
      const data = {
        rateLimit: RATE,
        viewer: { login: "tend-agent" },
        repository: {
          defaultBranchRef: { name: "main" },
          pullRequest: github.shown,
        },
      };
      return githubAnswer({ data });
    },
  },
});
export const byAna = { __typename: "User", login: "ana" };
export const APPROVAL: Json = {
  id: "R1",
  author: byAna,
  authorAssociation: "MEMBER",
  state: "APPROVED",
  body: "",
  commit: { oid: PR_HEAD },
};
export const THREAD: Json = {
  id: "T1",
  isResolved: false,
  comments: {
    totalCount: 1,
    nodes: [
      {
        author: byAna,
        body: "why a loop?",
        pullRequestReview: { state: "COMMENTED" },
      },
    ],
  },
  latest: { nodes: [{ author: byAna }] },
};
// Where the default branch of a remote that fakeRepo serves stands at first.
const PR_BASE = fakeRepo().serve(parseRemote(WORK) as Remote);
export const shownPull = (
  ci: "SUCCESS" | "FAILURE",
  reviews: readonly Json[],
  threads: readonly Json[],
): Json => ({
  number: 7,
  title: "Teach the shelf to hold jars",
  url: PR_LINK,
  author: { __typename: "User", login: "robin" },
  authorAssociation: "MEMBER",
  isCrossRepository: false,
  headRefOid: PR_HEAD,
  headRefName: "robin/shelf",
  baseRefName: "main",
  baseRefOid: PR_BASE,
  state: "OPEN",
  isDraft: false,
  mergeable: "MERGEABLE",
  mergeQueueEntry: null,
  autoMergeRequest: null,
  commits: { nodes: [{ commit: { statusCheckRollup: { state: ci } } }] },
  reviewRequests: { nodes: [] },
  reviews: {
    pageInfo: { hasPreviousPage: false, startCursor: null },
    nodes: reviews,
  },
  drafts: { pageInfo: { hasPreviousPage: false }, nodes: [] },
  timelineItems: {
    pageInfo: { hasPreviousPage: false, startCursor: null },
    nodes: [],
  },
  comments: { nodes: [] },
  files: {
    pageInfo: { hasNextPage: false },
    nodes: [{ path: "src/shelf.ts", changeType: "MODIFIED" }],
  },
  reviewThreads: { nodes: threads },
});
export const LOOKER = `import { defineRole } from "tend"

export default defineRole({
  id: "looker",
  tools: [],
  listens: [{ id: "slow-look", every: 60_000, when: async (tend) => { (tend.world.clock as unknown as { hold(ms: number): void }).hold(1_500); return false }, then: async () => ({ kind: "settled" }) }],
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
})
`;
export const START_LINE =
  /^started in \d+ ms: the folder \d+ ms, the state document \d+ ms, the code \d+ ms, the Tendies \d+ ms, the modules \d+ ms, the socket \d+ ms, the revive \d+ ms$/;
export type Diagnosed = ReturnType<typeof diagnosed>;
export const composedBy = async (
  world: World,
  runtime: DaemonRuntime,
  under: string,
  code: string,
  build: Build,
  watched: Diagnosed["diagnostics"],
): Promise<Composed> =>
  compose({
    world,
    mcpSecretCarrier: fetchOver(world.http),
    runtime,
    adapters: fakeAdapters(() =>
      fakeProgram("claude-code", ProgramName.spelled("stand-in"), NONE, world),
    ),
    helper: HELPER,
    isolate: ISOLATE,
    build,
    report: () => {},
    repo: fakeRepo(),
    worktrees: `${under}/worktrees`,
    holder: HOLDER,
    machine: UNTOLD,
    under,
    code,
    home: await scratch(),
    models: NO_MODEL_SETTINGS,
    secrets: fakeSecretStore(),
    sdk: ROOT,
    buildId: BUILD,
    builtFrom: BUILT_FROM,
    diagnostics: watched,
  });
export const uploadOver = async (
  daemon: Pick<Daemon, "socket" | "app">,
  tendy: TendyId,
  name: string,
  mimeType: string,
  pieces: readonly Uint8Array[],
): Promise<{
  readonly id: string;
  readonly name: string;
  readonly mimeType: string;
  readonly sizeBytes: number;
}> => {
  const sizeBytes = pieces.reduce(
    (total, piece) => total + piece.byteLength,
    0,
  );
  const upload = crypto.randomUUID();
  const begun = (
    await rpc(daemon, "files.begin", daemon.app, {
      tendy,
      upload,
      name,
      mimeType,
      sizeBytes,
    })
  ).body as { kind: string };
  if (begun.kind !== "begun") throw new Error(JSON.stringify(begun));
  let offset = 0;
  for (const piece of pieces) {
    const appended = (
      await rpc(daemon, "files.append", daemon.app, {
        tendy,
        upload,
        offset,
        data: Buffer.from(piece).toString("base64"),
      })
    ).body as { kind: string; received: number };
    if (appended.kind !== "appended") throw new Error(JSON.stringify(appended));
    offset = appended.received;
  }
  const done = (
    await rpc(daemon, "files.complete", daemon.app, {
      tendy,
      upload,
    })
  ).body as {
    kind: string;
    file: { id: string; name: string; mimeType: string; sizeBytes: number };
  };
  if (done.kind !== "kept") throw new Error(JSON.stringify(done));
  return done.file;
};
export const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
export const BOX2 = "box2" as MachineId;
export const DIALING_HOME = "local" as MachineId;
export const THREE_PROGRAMS: Json = [
  ...(STAND_IN_PROGRAMS as readonly Json[]),
  {
    name: "stand-in-box2",
    kind: "claude-code",
    machine: "box2",
    executable: "/programs/stand-in",
    on: true,
  },
];
export const THREE_LADDERS: Json = [
  ...asMaps({
    name: "stand-in",
    rungs: [
      ownRung("stand-in"),
      ownRung("stand-in-devbox"),
      ownRung("stand-in-box2"),
    ],
    onWarning: "stay",
    returnOnReset: true,
    onRefusal: null,
    serves: ["rest"],
  }),
];
export type Three = {
  readonly clock: RestingClock;
  home(): Daemon;
  far(machine: MachineId): Daemon;
  readonly reports: string[];
  holdListings(): void;
  letListingsGo(): void;
  holdCallBacksFrom(machine: MachineId): void;
  letCallBacksFromGo(machine: MachineId): void;
  holdListingsTo(machine: MachineId): void;
  letListingsToGo(machine: MachineId): void;
  stall(machine: MachineId): void;
  mend(machine: MachineId): void;
  restartHome(): Promise<Daemon>;
  restartFar(machine: MachineId): Promise<Daemon>;
  stop(): Promise<void>;
};
export const writtenAtHome = async (
  daemon: Daemon,
  id: string,
  value: Json,
): Promise<void> => {
  const written = await rpcAnswer(daemon, "settings.write", daemon.app, {
    tendy: await homeOf(daemon),
    id,
    path: [],
    value,
    ...(id === "gate.safety" && value === "yolo"
      ? { typed: "let every call through" }
      : {}),
  });
  if (written.kind !== "done")
    throw new Error(`${id} was not written: ${JSON.stringify(written)}`);
};
export const linkedThree = async (
  code: string,
  build: (under: string) => Build,
): Promise<Three> => {
  const reports: string[] = [];
  const homeUnder = await scratch();
  const unders = new Map<MachineId, string>([
    [DEVBOX, await scratch()],
    [BOX2, await scratch()],
  ]);
  const daemons = new Map<MachineId, Daemon>();
  const handed = new Map<MachineId, string>();
  const holding = listingsHeld();
  const callBacks = new Map<MachineId, ListingsHeld>([
    [DEVBOX, listingsHeld()],
    [BOX2, listingsHeld()],
  ]);
  const listingsOut = new Map<MachineId, ListingsHeld>([
    [DEVBOX, listingsHeld()],
    [BOX2, listingsHeld()],
  ]);
  const heldOn = (
    held: ReadonlyMap<MachineId, ListingsHeld>,
    machine: MachineId,
  ): ListingsHeld => {
    const one = held.get(machine);
    if (one === undefined)
      throw new Error(`the bench has no machine ${machine}`);
    return one;
  };
  const stalled = new Set<string>();
  const clock = restingLeaps();
  const linkSockets = clock.world(realWorld()).sockets;
  const quietWhileStalled = (machine: string, channel: Channel): Channel => ({
    outgoing: channel.outgoing,
    incoming: channel.incoming.pipeThrough(
      new TransformStream<Uint8Array, Uint8Array>({
        transform: (bytes, onward) => {
          if (!stalled.has(machine)) onward.enqueue(bytes);
        },
      }),
    ),
  });
  const underOf = (machine: MachineId): string => {
    const under = unders.get(machine);
    if (under === undefined)
      throw new Error(`the bench has no machine ${machine}`);
    return under;
  };
  const farUp = async (
    machine: MachineId,
    credential: LinkCredential,
  ): Promise<Daemon> => {
    await daemons.get(machine)?.stop();
    const under = underOf(machine);
    const daemon = await socketOf(
      await composedWith(
        code,
        build,
        FAKE_REPO,
        linkedOn(machine, credential, () => {}),
        under,
        reports,
        clock,
      ),
      under,
    );
    daemons.set(machine, daemon);
    return daemon;
  };
  const pipe: Pipe = {
    hand: async () => ({ kind: "unreachable" }),
    open: clock.counted(
      "the link opened",
      async (
        ...[machine, lane, signal]: Parameters<Pipe["open"]>
      ): ReturnType<Pipe["open"]> => {
        const opened = await socketPipe(
          installUnder(underOf(machine)).linkSocket,
          linkSockets,
        ).open(machine, lane, signal);
        return opened.kind === "opened"
          ? {
              kind: "opened",
              channel: heldOutIn(
                listingHeldIn(
                  listingHeldIn(
                    quietWhileStalled(machine, opened.channel),
                    holding,
                    LISTING_ASKED,
                  ),
                  heldOn(callBacks, machine),
                  CALL_BACK_ASKED,
                ),
                [[heldOn(listingsOut, machine), LISTING_ASKED]],
                () => false,
                [],
                [],
              ),
            }
          : opened;
      },
    ),
    run: clock.counted(
      "far started",
      async (
        ...[machine, script]: Parameters<Pipe["run"]>
      ): ReturnType<Pipe["run"]> => {
        const said =
          /<<'TEND'\n([0-9a-f]+)\n/.exec(
            new TextDecoder().decode(script),
          )?.[1] ?? "";
        const credential = handedLinkCredential(said);
        if (credential !== null && handed.get(machine) !== said) {
          handed.set(machine, said);
          await farUp(machine, credential);
        }
        return { kind: "ran", output: DONE_OUTPUT };
      },
    ),
  };
  const told: ThisMachine = {
    kind: "dialing",
    far: { kind: "told", far: FAR_COMMAND, reach: () => pipe },
  };
  let home = await socketOf(
    await composedWith(code, build, FAKE_REPO, told, homeUnder, reports, clock),
    homeUnder,
  );
  const bothConnected = async (): Promise<unknown> => {
    await until(
      async () => daemons.size,
      (size) => size === 2,
    );
    return leapedUntil(
      clock,
      async () => await rpcAnswer(home, "machines.links", home.app, {}),
      (seen) =>
        seen.length === 2 && seen.every((one) => one.link.kind === "connected"),
    );
  };
  await rpc(home, "settings.writeHere", home.app, {
    id: "machines.linked",
    path: [],
    value: { devbox: "devbox-host", box2: "box2-host" },
  });
  await bothConnected();
  const far = (machine: MachineId): Daemon => {
    const daemon = daemons.get(machine);
    if (daemon === undefined) throw new Error(`${machine} was never started`);
    return daemon;
  };
  return {
    clock,
    home: () => home,
    far,
    reports,
    holdListings: () => {
      holding.held = true;
    },
    letListingsGo: () => listingsLetGo(holding),
    holdCallBacksFrom: (machine) => {
      heldOn(callBacks, machine).held = true;
    },
    letCallBacksFromGo: (machine) => listingsLetGo(heldOn(callBacks, machine)),
    holdListingsTo: (machine) => {
      heldOn(listingsOut, machine).held = true;
    },
    letListingsToGo: (machine) => listingsLetGo(heldOn(listingsOut, machine)),
    stall: (machine) => {
      stalled.add(machine);
    },
    mend: (machine) => {
      stalled.delete(machine);
    },
    restartHome: async () => {
      await home.stop();
      home = await socketOf(
        await composedWith(
          code,
          build,
          FAKE_REPO,
          told,
          homeUnder,
          reports,
          clock,
        ),
        homeUnder,
      );
      await bothConnected();
      return home;
    },
    restartFar: async (machine) => {
      const credential = handedLinkCredential(handed.get(machine) ?? "");
      if (credential === null)
        throw new Error(`${machine} was never handed a credential`);
      return farUp(machine, credential);
    },
    stop: async () => {
      await home.stop();
      for (const daemon of daemons.values()) await daemon.stop();
    },
  };
};
export const linkedThreeOn = async (
  code: string,
  build: (under: string) => Build,
  homeOn: MachineId,
): Promise<Three> => {
  const three = await linkedThree(code, build);
  await homePlacedOn(three.home(), homeOn);
  for (const [id, value] of [
    ["programs", THREE_PROGRAMS],
    ["models.ladders", THREE_LADDERS],
    ["gate.safety", "yolo"],
  ] as const)
    await writtenAtHome(three.home(), id, value);
  return three;
};
export const ROOTED = (machine: string): string =>
  `Home already runs on ${machine}. To have it run on another machine, press Move Home here on that machine's row in Settings, under Machines.`;
export const startedThere = async (
  daemon: Daemon,
  parent: TendyId,
  machine: string,
): Promise<Answer> =>
  await rpcAnswer(daemon, "tendies.start", daemon.app, {
    name: null,
    role: "builder",
    parent,
    brief: "",
    machine,
    route: null,
    works: { kind: "garden" },
    once: null,
    reads: { kind: "tip" },
    tells: "nobody",
    reach: "all",
  });
export const treeOn = async (daemon: Daemon): Promise<readonly string[]> =>
  (await firstData(daemon)).data.tendies
    .map((one) => `${one.id} ${one.parent ?? "-"} ${one.machine}`)
    .sort();
export const SECRET_TOOL = `import { defineToolkit, done } from "tend"

export default defineToolkit({
  id: "vault",
  name: "Vault",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [{ id: "vault.key", label: "Vault key" }],
  tools: { peek: { says: "Says whether the vault's key is given.", input: {}, onlyReads: true, calledBy: "anyone", call: async () => done("peeked", null) } },
  listens: [],
  words: {}, publishes: {},
  base: false,
  supervises: null,
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
})
`;
export const vaultCode = async (): Promise<string> => {
  const code = await scratch();
  await cp(ACCEPTANCE, code, { recursive: true });
  await writeFile(`${code}/toolkits/vault.ts`, SECRET_TOOL);
  const gardener = await readFile(`${code}/roles/gardener.ts`, "utf8");
  await writeFile(
    `${code}/roles/gardener.ts`,
    gardener.replace(`"pantry.take"`, `"pantry.take", "vault.peek"`),
  );
  return code;
};
export const BUILT_THREE = (under: string): Build =>
  realBuild(`${under}/builds`, SDK);
export const stateText = async (daemon: Daemon): Promise<string> => {
  const files = await readdir(join(daemon.under, "state"), {
    recursive: true,
    withFileTypes: true,
  });
  return (
    await Promise.all(
      files
        .filter((one) => one.isFile())
        .map((one) => readFile(join(one.parentPath, one.name), "utf8")),
    )
  ).join("\n");
};
export const ONLY_HERE_PROGRAMS: Json = [
  (STAND_IN_PROGRAMS as readonly Json[])[0]!,
];
export const ONLY_HERE_LADDERS: Json = [
  ...asMaps({
    name: "stand-in",
    rungs: [ownRung("stand-in")],
    onWarning: "stay",
    returnOnReset: true,
    onRefusal: null,
    serves: ["rest"],
  }),
];
export const stillWaiting = async <T>(
  clock: LeapingClock,
  asked: readonly Promise<T>[],
): Promise<readonly (T | "waiting")[]> => {
  const settled = asked.map(() => false);
  asked.forEach(
    (one, at) =>
      void one.then(
        () => {
          settled[at] = true;
        },
        () => {
          settled[at] = true;
        },
      ),
  );
  await leapedFor(clock, LISTED_WAIT_MS - LEAP_MS);
  return Promise.all(asked.map((one, at) => (settled[at] ? one : "waiting")));
};
export const startAsked = (
  daemon: Daemon,
  parent: TendyId,
  machine: string,
): Promise<Answer> => startedThere(daemon, parent, machine);
export const UNREAD = (here: string, from: string): string =>
  `${here} refused it: ${here} had not yet read what ${from} changed before this was sent, so nothing was done: send it again`;
export const programsOn = async (daemon: Daemon): Promise<Json> =>
  listedOf((await rpc(daemon, "settings.list", daemon.app, {})).body).find(
    ([id]) => id === "programs",
  )?.[1] ?? null;
export const downloadsOn = (daemon: Daemon): Promise<readonly Download[]> =>
  rpcAnswer(daemon, "downloads.list", daemon.app, {});
export const pathOf = (download: Download): string => {
  if (download.kind !== "done")
    throw new Error(`the download has not landed: ${JSON.stringify(download)}`);
  return download.path;
};
export const whyOfError = (body: Json): string =>
  (body as { readonly error: { readonly why: string } }).error.why;
export const lastToken = (daemon: Daemon): string =>
  daemon.program.launches().at(-1)!.mcp.env[TOKEN_VARIABLE]!;
export const gaveFrom = async (
  daemon: Daemon,
  token: string,
  path: string,
  label: string,
): Promise<Answer> =>
  await rpcAnswer(daemon, "tools.call", token, {
    call: "files.give",
    input: { path, label },
  });
export const NOTES_ORIGIN = "https://notes.example";
export const RUN_QUERY: FakeTool = {
  name: "run_query",
  description: "Run a query over a dataset.",
  inputSchema: {
    type: "object",
    properties: { dataset: { type: "string" } },
    required: ["dataset"],
  },
  answer: (args) => ({
    content: [{ type: "text", text: `rows of ${String(args.dataset)}` }],
    isError: false,
  }),
};
export const LIST_BOARDS: FakeTool = {
  name: "list_boards",
  description: "List the team's boards.",
  inputSchema: { type: "object", properties: {}, required: [] },
  answer: () => ({
    content: [{ type: "text", text: "no boards" }],
    isError: false,
  }),
};
export const roleOf = (id: string, tools: readonly string[]): string =>
  POSTER.replace('id: "poster"', `id: "${id}"`).replace(
    'tools: ["post.send", "post.colour"]',
    `tools: ${JSON.stringify(tools)}`,
  );
export const PROXY_GATEKEEPER = `import { defineToolkit, done, type Gated, type GatedCall, type Ruling, type Tend } from "tend"

type Called = Extract<Gated, { readonly kind: "tool" }>

const mcpProxyCall = async (_tend: Tend, call: GatedCall): Promise<Called | null> => (call.gated.kind === "tool" && call.gated.call === "mcp_proxy.call" ? call.gated : null)

const judge = async (_tend: Tend, call: GatedCall, gated: Called): Promise<Ruling> => {
  const who = call.caller.kind === "tendy" ? call.caller.who.tendy : call.caller.kind
  const input = gated.input
  const target = typeof input === "object" && input !== null && !Array.isArray(input) ? String(input.target) : "nothing"
  return { kind: "refuse", reason: \`the gatekeeper keeps \${who} from \${target}\` }
}

export default defineToolkit({
  id: "gatekeeper",
  name: "Gatekeeper",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: { lets: { says: "What the gatekeeper lets in.", input: {}, onlyReads: true, calledBy: "anyone", call: async () => done("lets", "no MCP call") } },
  listens: [],
  words: {}, publishes: {},
  base: false,
  supervises: { covers: "owner", supervisors: [{ id: "mcpProxy-calls", when: mcpProxyCall, then: judge }], helpers: [] },
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
})
`;
export const keptSecrets = () => {
  const kept = new Map<string, string>();
  const store: SecretStore = {
    read: async (id) => kept.get(id) ?? null,
    keep: async (id, value) => {
      kept.set(id, value);
    },
    remove: async (id) => {
      kept.delete(id);
    },
  };
  return { kept, store };
};
export const servedBy = (
  remote: FakeOAuthMcpServer,
  real: World["http"],
): World["http"] => ({
  ...real,
  send: async (request, signal) => {
    if (!request.url.startsWith(NOTES_ORIGIN))
      return real.send(request, signal);
    const response = await remote.serve(
      new Request(request.url, {
        method: request.method,
        headers: request.headers.map(([name, value]): [string, string] => [
          name,
          value,
        ]),
        body: request.method === "GET" ? null : new Uint8Array(request.body),
      }),
    );
    return {
      kind: "response",
      status: response.status,
      headers: [...response.headers.entries()],
      body: new Uint8Array(await response.arrayBuffer()),
    };
  },
});
export type Proxying = Daemon & {
  readonly profile: string;
  readonly clock: ManualClock;
  readonly remote: FakeOAuthMcpServer;
  readonly kept: Map<string, string>;
  readonly reports: readonly string[];
};
export const proxyingDaemon = async (
  safety: Safety,
  clients: FakeClients,
): Promise<Proxying> => {
  const code = await cachedCode(`proxying:${safety}`, async (dir) => {
    await cp(ACCEPTANCE, dir, { recursive: true });
    await writeFile(`${dir}/roles/prober.ts`, roleOf("prober", []));
    if (safety === "reviewing") {
      await rm(`${dir}/toolkits/safety-review.ts`);
      await rm(`${dir}/roles/safety-reviewer.ts`);
      await writeFile(`${dir}/toolkits/gatekeeper.ts`, PROXY_GATEKEEPER);
    }
  });
  const remote = fakeOAuthMcpServer({
    origin: NOTES_ORIGIN,
    tools: [RUN_QUERY, LIST_BOARDS],
    paging: { kind: "one page" },
    clients,
  });
  const secrets = keptSecrets();
  const reports: string[] = [];
  const under = await scratch();
  const real = helperStandIn(realWorld());
  const clock = manualClock(FAKE_START);
  const profile = await scratch();
  const vars = { HOME: profile, CLAUDE_CONFIG_DIR: profile };
  const world: World = {
    ...real,
    clock,
    http: servedBy(remote, real.http),
    env: {
      vars: () => vars,
      var: (name) => vars[name as keyof typeof vars] ?? null,
    },
  };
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
      build: realBuild(`${under}/builds`, SDK),
      report: (what) => reports.push(what),
      repo: fakeRepo(),
      worktrees: `${under}/worktrees`,
      holder: HOLDER,
      machine: UNTOLD,
      under,
      code,
      home: await scratch(),
      models: NO_MODEL_SETTINGS,
      secrets: secrets.store,
      sdk: ROOT,
      buildId: BUILD,
      builtFrom: BUILT_FROM,
      diagnostics: diagnosed(world).diagnostics,
    }),
  );
  const app = new TextDecoder().decode(
    await world.files.read(composed.credential),
  );
  const daemon: Proxying = {
    profile,
    clock,
    under,
    socket: composed.socket,
    app,
    program,
    remote,
    kept: secrets.kept,
    reports,
    stop: () => runtime.dispose(),
  };
  await programmed(daemon);
  await chosen(daemon, await homeOf(daemon), safety);
  return daemon;
};
export const NOTES_SERVER = (pinned: readonly string[]): Json => ({
  name: "notes",
  url: `${NOTES_ORIGIN}/mcp`,
  pinned: [...pinned],
  signIn: { kind: "registers" },
});
export const serversWritten = async (
  daemon: Proxying,
  value: Json,
): Promise<Json> =>
  (
    await rpc(daemon, "settings.writeHere", daemon.app, {
      id: "mcpProxy.servers",
      path: [],
      value,
    })
  ).body;
export const mcpProxyRows = async (daemon: Proxying): Promise<Json> =>
  (await rpc(daemon, "mcpProxy.list", daemon.app, { machine: "local" })).body;
export const signedIn = async (daemon: Proxying): Promise<Json> => {
  const begun = (
    await rpc(daemon, "mcpProxy.signIn.begin", daemon.app, {
      machine: "local",
      server: "notes",
      start: "join",
    })
  ).body as { key: string; url: string };
  return (
    await rpc(daemon, "mcpProxy.signIn.complete", daemon.app, {
      machine: "local",
      key: begun.key,
      landing: daemon.remote.approve(begun.url),
    })
  ).body;
};
export const mcpTools = async (
  daemon: Daemon,
  token: string,
): Promise<readonly string[]> =>
  (
    (
      await send(daemon, "POST", "/v1/mcp", token, {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/list",
      })
    ).body as { result: { tools: { name: string }[] } }
  ).result.tools.map((tool) => tool.name);
export const SIGNED_OUT =
  'The MCP server "notes" is signed out on local: sign in under MCP servers in local\'s settings.';
export const REGISTERED: FakeClients = { kind: "registered" };
export const CHAT_SECRET = "test-secret-not-real";
export const CHAT_CALLBACK = "http://127.0.0.1:7911/chat/landed";
export const GIVEN: FakeClients = {
  kind: "given",
  clientId: "chat-client-1",
  secret: CHAT_SECRET,
  callback: CHAT_CALLBACK,
};
export const CHAT_SERVER = (callback: string): Json => ({
  name: "chat",
  url: `${NOTES_ORIGIN}/mcp`,
  pinned: [],
  signIn: { kind: "brought", clientId: "chat-client-1", callback },
});
export const chatSignIn = async (
  daemon: Daemon,
  remote: FakeOAuthMcpServer,
  machine: string,
): Promise<Json> => {
  const begun = (
    await rpc(daemon, "mcpProxy.signIn.begin", daemon.app, {
      machine,
      server: "chat",
      start: "join",
    })
  ).body as { key: string; url: string };
  return (
    await rpc(daemon, "mcpProxy.signIn.complete", daemon.app, {
      machine,
      key: begun.key,
      landing: remote.approve(begun.url),
    })
  ).body;
};
export const secretOfRows = (body: Json): readonly string[] =>
  (body as readonly { readonly secret: { readonly kind: string } }[]).map(
    (row) => row.secret.kind,
  );
export const kindOf = (machine: ThisMachine): string =>
  machine.kind === "linked" ? "devbox" : "home";
export const accountsPair = async (
  clients: FakeClients,
): Promise<{
  readonly pair: Severable;
  readonly kept: ReadonlyMap<string, Map<string, string>>;
  readonly remote: FakeOAuthMcpServer;
  readonly people: string;
}> => {
  const people = await scratch();
  const remote = fakeOAuthMcpServer({
    origin: NOTES_ORIGIN,
    tools: [RUN_QUERY],
    paging: { kind: "one page" },
    clients,
  });
  const kept = new Map<string, Map<string, string>>();
  shaping.world = (world, machine) => {
    const person = `${people}/${kindOf(machine)}`;
    const vars = {
      ...world.env.vars(),
      HOME: person,
      CLAUDE_CONFIG_DIR: `${person}/.claude`,
    };
    return {
      ...world,
      env: {
        vars: () => vars,
        var: (name: string) => vars[name as keyof typeof vars] ?? null,
      },
      http: servedBy(remote, world.http),
    };
  };
  shaping.secrets = (machine) => {
    const secrets = keptSecrets();
    kept.set(kindOf(machine), secrets.kept);
    return secrets.store;
  };
  try {
    return { pair: await linkedPair("yolo"), kept, remote, people };
  } finally {
    shaping.world = (world) => world;
    shaping.secrets = () => fakeSecretStore();
  }
};
export const accountsOn = async (
  daemon: Daemon,
  machine: string,
): Promise<Json> =>
  (await rpc(daemon, "accounts.list", daemon.app, { machine })).body;
export const SIGN_IN_PAGE =
  "https://sign-in.example.test/oauth/authorize?code=true&state=abc";
export const signingIn = (then: string): string => `#!/bin/sh
[ "$1 $2" = "auth login" ] || { echo "unexpected: $*"; exit 64; }
/usr/bin/printf 'Opening browser to sign in\\n\\033[1mBrowser did not open? Use the url below to sign in:\\033[0m\\n${SIGN_IN_PAGE}\\n\\nPaste code here if prompted > '
${then}
`;
export const TAKES_GOOD_CODE = signingIn(`IFS= read -r code
if [ "$code" = "good-code" ]; then echo '{}' > "$CLAUDE_CONFIG_DIR/.credentials.json"; echo "Login successful."; exit 0; fi
echo "OAuth error: Invalid code $code for ${SIGN_IN_PAGE}"
exec sleep 30`);
export const SILENT_AFTER_CODE = signingIn(`IFS= read -r code
exec sleep 30`);
export const GONE_AFTER_CODE = signingIn(`IFS= read -r code
kill -9 $$`);
export const PID_THEN_CODE =
  signingIn(`echo $$ > "$CLAUDE_CONFIG_DIR/sign-in.pid"
IFS= read -r code
exec sleep 30`);
export const PAGE_IN_TWO_WRITES = `#!/bin/sh
printf 'Browser did not open? Use the url below to sign in:\\n'
printf 'https://sign-in.example.test/oauth/auth'
sleep 0.05
printf 'orize?code=true&state=abc\\nPaste code here if prompted > '
exec sleep 30
`;
export const LOOPBACK_FIRST = `#!/bin/sh
printf 'Opening https://sign-in.example.test/oauth/authorize?redirect_uri=http%%3A%%2F%%2Flocalhost%%3A54545%%2Fcallback\\n'
sleep 0.05
printf 'Browser did not open? Use the url below to sign in:\\n${SIGN_IN_PAGE}\\n'
exec sleep 30
`;
export const LOOPBACK_ONLY = `#!/bin/sh
printf 'Listening on http://127.0.0.1:54545/callback\\nOpen http://localhost:54545/start in a browser on this machine.\\n'
exec sleep 30
`;
export const SAYS_SECRETS = signingIn(`IFS= read -r code
part=\${code%%#*}
echo "Trying $part now"
echo "Using sk-ant-oat01-AbCdEfGhIjKlMnOpQrStUvWxYz0123456789 for the account"
echo "Sent token=s3cr3t&key=k3y with Bearer abc.def"
echo "Writing $CLAUDE_CONFIG_DIR/.credentials.json"
echo "OAuth error: Invalid code $code"
exec sleep 30`);
export const OFFERS_NO_PAGE = `#!/bin/sh
printf 'Choose a sign-in method:\\n1. A subscription account\\n'
: > "$CLAUDE_CONFIG_DIR/printed"
exec sleep 30
`;
export const ENDS_ALONE = `#!/bin/sh
printf '${SIGN_IN_PAGE}\\n'
exit 3
`;
export const standInSignIn = (world: World, program: string): World => {
  const pipe: World["processes"]["pipe"] = (cmd) =>
    world.processes.pipe({
      ...cmd,
      program: cmd.program === "/programs/stand-in" ? program : cmd.program,
      args: cmd.args.map((arg) =>
        arg === "/programs/stand-in" ? program : arg,
      ),
    });
  const isProgram: World["files"]["isProgram"] = (path) =>
    path === "/programs/stand-in"
      ? Promise.resolve(true)
      : world.files.isProgram(path);
  return {
    ...world,
    processes: { ...world.processes, pipe },
    files: { ...world.files, isProgram },
  };
};
let signInLauncherPromise: Promise<string> | null = null;
const signInLauncher = (): Promise<string> => {
  if (signInLauncherPromise === null) {
    signInLauncherPromise = (async () => {
      const folder = await processScratch("tend-signin-");
      const launcher = `${folder}/claude`;
      await writeFile(launcher, `#!/bin/sh\n. "$TEND_SIGNIN_SCRIPT"\n`);
      await chmod(launcher, 0o755);
      return launcher;
    })();
  }
  return signInLauncherPromise;
};
export const signInPair = async (script: string) => {
  const folder = await scratch();
  const scriptPath = `${folder}/script.sh`;
  await writeFile(scriptPath, script);
  const program = await signInLauncher();
  const people = await scratch();
  shaping.world = (world, machine) => {
    const person = `${people}/${kindOf(machine)}`;
    const vars = {
      ...world.env.vars(),
      HOME: person,
      CLAUDE_CONFIG_DIR: `${person}/.claude`,
      TEND_SIGNIN_SCRIPT: scriptPath,
    };
    return standInSignIn(
      {
        ...world,
        env: {
          vars: () => vars,
          var: (name: string) => vars[name as keyof typeof vars] ?? null,
        },
      },
      program,
    );
  };
  try {
    await mkdir(`${people}/home/.claude`, { recursive: true });
    await mkdir(`${people}/devbox/.claude`, { recursive: true });
    return { pair: await linkedPair("yolo"), people };
  } finally {
    shaping.world = (world) => world;
  }
};
export const signInOf = async (
  daemon: Daemon,
  procedure: string,
  input: Json,
): Promise<Json> =>
  (await rpc(daemon, `accounts.signIn.${procedure}`, daemon.app, input)).body;
export const ENDED = "That sign-in has ended: press Start over for a new one.";
export const readWhy = (body: Json): string => {
  const error = isRecord(body) ? body.error : null;
  return isRecord(error) && typeof error.why === "string"
    ? error.why
    : JSON.stringify(body);
};
export const shellEnv = (
  home: string,
  machine: string,
  shell: string | null,
) => {
  const vars: Readonly<Record<string, string>> = {
    PATH: process.env.PATH ?? "/usr/bin:/bin",
    HOME: home,
    ENV: "/dev/null",
    TERM: "dumb",
    TEND_ONLY_ON: machine,
    ...(shell === null ? {} : { SHELL: shell }),
  };
  return { vars: () => vars, var: (name: string) => vars[name] ?? null };
};
export const shelledWorlds = async (shell: string | null): Promise<void> => {
  const home = await scratch();
  shaping.world = (world, machine) => ({
    ...world,
    env: shellEnv(home, machine.kind === "linked" ? "devbox" : "local", shell),
  });
};
export const unshaped = (): void => {
  shaping.world = (world) => world;
};
export const shelledDaemon = async (shell: string | null): Promise<Daemon> => {
  await shelledWorlds(shell);
  try {
    const under = await scratch();
    return await daemonOf(await composedAs(UNTOLD, under, []), under);
  } finally {
    unshaped();
  }
};
export const typedBytes = (text: string): string =>
  Buffer.from(text).toString("base64");
export const terminalOpen = (daemon: Daemon, tendy: TendyId, lease: string) =>
  rpc(daemon, "terminals.open", daemon.app, {
    tendy,
    lease,
    rows: 24,
    cols: 80,
  });
export const typedInto = (
  daemon: Daemon,
  tendy: TendyId,
  lease: string,
  text: string,
) =>
  rpc(daemon, "terminals.write", daemon.app, {
    tendy,
    lease,
    bytes: typedBytes(text),
  });
export const screenUntil = async (
  daemon: Daemon,
  tendy: TendyId,
  lease: string,
  holds: (text: string) => boolean,
): Promise<string> => {
  let text = "";
  while (!holds(text)) {
    const read = await rpc(daemon, "terminals.read", daemon.app, {
      tendy,
      lease,
    });
    const body = read.body as {
      readonly kind: string;
      readonly chunks: readonly string[];
    };
    if (read.status !== 200 || body.kind !== "output")
      throw new Error(
        `the terminal ended before it showed what was looked for: ${JSON.stringify(read.body)} after ${JSON.stringify(text)}`,
      );
    text += body.chunks
      .map((chunk) => Buffer.from(chunk, "base64").toString())
      .join("");
  }
  return text;
};
export const isAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
export const goneAfter = async (pid: number): Promise<boolean> => {
  for (let tries = 0; tries < 400 && isAlive(pid); tries += 1)
    await new Promise((resolve) => setTimeout(resolve, 10));
  return !isAlive(pid);
};
export const SHOWN = /PID:(\d+) PWD:(\S+) ONLY:(\S+) TERM:(\S+) SUM:5/;
export const shownBy = async (
  daemon: Daemon,
  tendy: TendyId,
  lease: string,
) => {
  await typedInto(
    daemon,
    tendy,
    lease,
    "echo PID:$$ PWD:$(pwd -P) ONLY:$TEND_ONLY_ON TERM:$TERM SUM:$((2+3))\n",
  );
  const [, pid, pwd, only, term] = SHOWN.exec(
    await screenUntil(daemon, tendy, lease, (text) => SHOWN.test(text)),
  )!;
  return { pid: Number(pid), pwd, only, term };
};
export const UNAVAILABLE_BODY = {
  error: { kind: "invalid", why: "The terminal is unavailable." },
};
export const SDK_STARTS = `import { actsFor, defineToolkit } from "tend"

export default defineToolkit({
  id: "sdk",
  name: "Sdk",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {
    start: { says: "Starts a Builder through tend.start.", input: {}, onlyReads: false, calledBy: "anyone", call: async (tend) => tend.start({ role: "builder", parent: actsFor(tend.caller), name: null, brief: "Sweep the floor.", machine: null, route: null, works: { kind: "garden" }, once: null, reads: { kind: "tip" }, tells: "nobody", reach: "all" }) },
    startOnce: { says: "Starts a Builder once by key through tend.start.", input: {}, onlyReads: false, calledBy: "anyone", call: async (tend) => tend.start({ role: "builder", parent: actsFor(tend.caller), name: null, brief: "Sweep the floor.", machine: null, route: null, works: { kind: "garden" }, once: "floor", reads: { kind: "tip" }, tells: "nobody", reach: "all" }) },
  },
  listens: [],
  words: {}, publishes: {},
  base: false,
  supervises: null,
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
})
`;
export const ONCE_TAKEN =
  "the key shelf already stands for another start: give this start a key of its own, or ask again with the same role, parent, name, brief, machine, route, reading and folder";
export const SHELF_BRIEF = '"Check the second shelf." Count what stands on it.';
export { NAMED } from "./names";
export const oneStart = (
  parent: TendyId,
  name: string | null,
  once: string | null,
  machine: string | null,
): Json => ({
  role: "builder",
  parent,
  name,
  brief: SHELF_BRIEF,
  machine,
  route: null,
  works: { kind: "garden" },
  once,
});
export const formOf = (input: Json): Json => ({
  ...(input as Record<string, Json>),
  reads: { kind: "tip" },
  tells: "nobody",
  reach: "all",
});
export const mcpCalled = async (
  daemon: Pick<Daemon, "socket">,
  token: string,
  name: string,
  input: Json,
): Promise<Answer> => {
  const reply = (
    await send(daemon, "POST", "/v1/mcp", token, {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name, arguments: input },
    })
  ).body as { readonly result: { readonly structuredContent: Answer } };
  return reply.result.structuredContent;
};
export type ListedTool = {
  readonly name: string;
  readonly inputSchema: {
    readonly properties: Readonly<Record<string, Json>>;
    readonly required: readonly string[];
  };
};
export const mcpListed = async (
  daemon: Pick<Daemon, "socket">,
  token: string,
): Promise<readonly ListedTool[]> =>
  (
    (
      await send(daemon, "POST", "/v1/mcp", token, {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/list",
      })
    ).body as { readonly result: { readonly tools: readonly ListedTool[] } }
  ).result.tools;
export const shapeOf = (
  lines: readonly TendyLine[],
  tendy: TendyId | null,
): Json => {
  const line = lines.find((one) => one.id === tendy);
  return line === undefined
    ? null
    : [line.name, line.role, line.parent, line.machine, line.helping];
};
export const gardenCode = async (): Promise<string> => {
  const code = await reachCode();
  await cp(resolve(ROOT, "toolkits/garden"), `${code}/toolkits/garden`, {
    recursive: true,
    filter: (path) => !path.endsWith(".test.ts"),
  });
  return code;
};
export const AROUND_TOOL = `import { defineToolkit, done, refused, type Json } from "tend"

export default defineToolkit({
  id: "reach",
  name: "Reach",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {
    around: {
      says: "Tries to start a Tendy without garden.start.",
      input: { parent: "string" },
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend, input) => {
        const way = (tend as unknown as Readonly<Record<string, unknown>>).procedure
        if (typeof way !== "function") return refused("denied", "no way around garden.start")
        return done("reached", (await way("tendies.start", { role: "builder", parent: input.parent, name: null, brief: "Sweep the floor.", machine: null, route: null, works: { kind: "garden" }, once: null, reads: { kind: "tip" }, tells: "nobody", reach: "all" })) as Json)
      },
    },
  },
  listens: [],
  words: {}, publishes: {},
  base: false,
  supervises: null,
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
})
`;
export const START_DRAWER = `import { defineToolkit } from "tend"

export default defineToolkit({
  id: "drawer",
  name: "Drawer",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {
    draw: {
      says: "Draws a press that starts a Builder with the brief given.",
      input: { label: "string", parent: "string", brief: "string" },
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend, input) => tend.draw("canvas", { kind: "press", label: input.label, tool: "garden.start", input: { role: "builder", parent: input.parent, name: input.label, brief: input.brief, machine: null, route: null, works: { kind: "garden" }, once: null }, open: [], glyph: null }, "own"),
    },
    away: {
      says: "Draws a press that starts a Builder on the machine named.",
      input: { label: "string", parent: "string", brief: "string", machine: "string" },
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend, input) => tend.draw("canvas", { kind: "press", label: input.label, tool: "garden.start", input: { role: "builder", parent: input.parent, name: input.label, brief: input.brief, machine: input.machine, route: null, works: { kind: "garden" }, once: null }, open: [], glyph: null }, "own"),
    },
  },
  listens: [],
  words: {}, publishes: {},
  base: false,
  supervises: null,
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
})
`;
export const OWN_STARTS = `import { defineToolkit, type Json } from "tend"

export default defineToolkit({
  id: "own",
  name: "Own",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {
    start: { says: "Starts a Tendy from the toolkit's own code.", input: { asked: "string" }, onlyReads: false, calledBy: "anyone", call: async (tend, input) => tend.start(JSON.parse(input.asked) as never) },
  },
  listens: [],
  words: {}, publishes: {},
  base: false,
  supervises: null,
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
})
`;
export const ASKING_TOOL = `import { defineToolkit, done, refused, stampOf } from "tend"

const question = { question: "Which shelf?", options: [{ label: "Top", consequence: "the top shelf", lean: false, whole: null }, { label: "Low", consequence: "the low shelf", lean: false, whole: null }], several: false, ownWords: "none" }

export default defineToolkit({
  id: "asking",
  name: "Asking",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {
    raise: {
      says: "Asks the person which shelf, under a key.",
      input: { key: "string" },
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend, input) => tend.ask({ key: input.key, holdsUp: "the shelf", context: "Which shelf?", questions: [question], wait: { kind: "assumption", assumption: "the top shelf" }, answerBy: stampOf(tend.world.clock.now() + 3_600_000), argument: { kind: "none" }, field: { kind: "choice" } }),
    },
    open: {
      says: "Reads the open asks.",
      input: {},
      onlyReads: true,
      calledBy: "anyone",
      call: async (tend) => {
        const read = tend.openAsks()
        return read.kind === "asks" ? done("open", read.asks.map((one) => ({ key: one.key, ask: one.ask }))) : refused("denied", read.why)
      },
    },
  },
  listens: [],
  words: {}, publishes: {},
  base: false,
  supervises: null,
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
})
`;
export const PICKER = ASKER.replace(
  `"messages.mail"]`,
  `"messages.mail", "reach.told"]`,
);
export const picking = async (): Promise<Asking> => {
  const code = await cachedCode("picking", async (dir) => {
    await cp(ACCEPTANCE, dir, { recursive: true });
    await cp(MESSAGES, `${dir}/toolkits/messages.ts`);
    await writeFile(`${dir}/toolkits/reach.ts`, REACH_TOOL);
    await writeFile(`${dir}/roles/asker.ts`, PICKER);
  });
  return askingOn(code, await scratch());
};
export const FIVE = {
  question: "Start these five project gardens, with these words?",
  options: [
    {
      label: "Yes, start all five",
      consequence: "the five gardens start",
      lean: true,
      whole: null,
    },
    {
      label: "Change first",
      consequence: "nothing starts yet",
      lean: false,
      whole: null,
    },
  ],
};
export const WHEN = {
  question: "Start them tonight?",
  options: [
    {
      label: "Tonight",
      consequence: "they start at once",
      lean: true,
      whole: null,
    },
    {
      label: "Tomorrow",
      consequence: "they wait for morning",
      lean: false,
      whole: null,
    },
  ],
};
export const raiseOf = async (
  daemon: Daemon,
  token: string,
  questions: readonly Json[],
): Promise<string> => {
  const body = (
    await rpc(daemon, "tools.call", token, {
      call: "messages.ask",
      input: {
        ...(shelfAsk() as Record<string, Json>),
        questions: [...questions],
      },
    })
  ).body;
  const answer = decoded(answerCodec, body);
  return answer.kind === "queued" && answer.condition.on.kind === "asks"
    ? answer.condition.on.asks[0]!
    : "";
};
export const toldOn = async (
  daemon: Daemon,
  token: string,
  tendy: TendyId,
): Promise<Told> =>
  (
    (
      await rpc(daemon, "tools.call", token, {
        call: "reach.told",
        input: { tendy },
      })
    ).body as { readonly done: { readonly told: Told } }
  ).done.told;
export const personRows = async (
  daemon: Daemon,
  tendy: TendyId,
): Promise<readonly Json[]> =>
  (await rowsOf(daemon, tendy)).flatMap((row): Json[] => {
    if (row.kind === "answer")
      return [
        {
          answer: row.picks.map((pick) => ({
            words: pick.line,
            how: pick.how as Json,
          })),
        },
      ];
    return row.kind === "person"
      ? [{ words: row.words, how: row.how as Json }]
      : [];
  });
export const START_FIVE: GatedCall = {
  check: "check-five" as never,
  caller: {
    kind: "tendy",
    who: { kind: "tendy", tendy: "t-asker" as TendyId },
    role: "asker" as never,
    garden: "t-asker" as TendyId,
  },
  gated: {
    kind: "tool",
    call: "garden.start" as never,
    input: { name: "five gardens" },
    onlyReads: false,
  },
  at: new Date(FAKE_START).toISOString() as never,
  madeBy: { kind: "caller" },
};
export const FIVE_WORDS =
  "Kitchen: cupboards, worktop and lights.\nShed: shelves and a bench.\nAttic: insulation.\nGarage: a door that closes.\nCellar: keep it dry.";
export const pageAsking = async (): Promise<Asking> => {
  const code = await cachedCode("page-asking", async (dir) => {
    await cp(ACCEPTANCE, dir, { recursive: true });
    await writeFile(`${dir}/toolkits/reach.ts`, REACH_TOOL);
    const builder = await readFile(`${dir}/roles/builder.ts`, "utf8");
    await writeFile(
      `${dir}/roles/builder.ts`,
      builder.replace(
        `"shelf.put"`,
        `"shelf.put", "reach.told", "reach.end", "reach.once", "reach.draw", "reach.page", "reach.propose", "reach.roster", "reach.name", "board.page", "messages.ask"`,
      ),
    );
    await boardBeside(dir);
    await cp(MESSAGES, `${dir}/toolkits/messages.ts`);
  });
  return askingOn(code, await scratch());
};
export const fenced = (header: string, piece: string): string =>
  `${header}\n\`\`\`\`\n${piece}\n\`\`\`\``;
export const pagePicked = async (
  draw: (tool: (call: string, input: Json) => Promise<Answer>) => Promise<void>,
  redraw: (
    tool: (call: string, input: Json) => Promise<Answer>,
  ) => Promise<void>,
): Promise<Json> => {
  const daemon = await pageAsking();
  const tendy = await startUnder(daemon, "builder", await homeOf(daemon));
  const token = tendyToken(daemon, 0);
  const tool = async (call: string, input: Json): Promise<Answer> =>
    await rpcAnswer(daemon, "tools.call", token, { call, input });
  await draw(tool);
  const asked = await tool("messages.ask", {
    ...(shelfAsk() as Record<string, Json>),
    argument: { kind: "page", region: "canvas" },
    questions: [FIVE],
  });
  const ask =
    asked.kind === "queued" && asked.condition.on.kind === "asks"
      ? asked.condition.on.asks[0]!
      : JSON.stringify(asked);
  await redraw(tool);
  await rpc(daemon, "asks.answer", daemon.app, {
    ask,
    version: 1,
    replies: [{ kind: "picked", labels: ["Yes, start all five"], words: "" }],
  });
  const told = await toldOn(daemon, token, tendy);
  await daemon.stop();
  return (
    (told.said[0]?.how as { readonly page: Json } | undefined)?.page ?? null
  );
};

export const cleanupScratch = async (): Promise<void> => {
  await Promise.all(
    folders
      .splice(0)
      .map((folder) => rm(folder, { recursive: true, force: true })),
  );
};
