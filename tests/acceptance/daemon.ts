import { fileURLToPath } from "node:url";
import { gzipDeterministic, tarOf, untarGz } from "../../apps/pack/src/archive";
import { compose, NO_MODEL_SETTINGS } from "../../apps/daemon/src/compose";
import { NO_SECRET_CARRIED } from "../../apps/daemon/src/mcp-proxy/fake-server";
import {
  handedLinkCredential,
  type LinkCredential,
} from "../../apps/daemon/src/link/index";
import type { ThisMachine } from "../../apps/daemon/src/machines/here";
import { OWN_FLAG } from "../../apps/daemon/src/machines/own";
import {
  ASK,
  HANDED as POINTER,
  HELD,
  PLACE,
  PLACE_OWN,
  SWEEP,
  UNPLACE_OWN,
  type Ships,
} from "../../apps/daemon/src/machines/placer";
import { TOKEN_VARIABLE } from "../../apps/daemon/src/runs/index";
import { diagnostics } from "../../apps/daemon/src/diagnostics/index";
import { createDaemonRuntime } from "../../apps/daemon/src/scope/daemon-runtime";
import { fakeSecretStore } from "../../apps/daemon/src/settings/fake";
import type { FarEnd, FarEnds } from "../../packages/pipe/src/index";
import {
  BuildId,
  pairOfChain,
  samePicked,
  DIALING_MACHINE,
  LadderName,
  ProgramName,
  REST,
  SettingId,
  type PickedCredential,
  type RouteOf,
  type Hand,
  type TendyId,
  type TendyLine,
} from "../../packages/protocol/src/index";
import {
  fakeAdapters,
  type FakeProgram,
} from "../../packages/programs/src/fake";
import type { Data } from "../../packages/view/src/index";
import type { Install } from "../../packages/world/src/install";
import {
  folderOf,
  FROM_UNKNOWN,
  type Files,
  type Output,
  type Serve,
  type Sockets,
  type World,
} from "../../packages/world/src/index";
import { filesBuild } from "./build";
import { Daemons, PROGRAM } from "./harness";
import type { Code, Daemon, Fakes, Harness } from "./harness";
import { DRIVEN_MS, driven, PERSON } from "./steps";
import { installUnder } from "../../packages/world/src/install";
import { readState } from "../../apps/daemon/src/state/index";

const HELPER = { command: "/acceptance/helper", args: [] };
const ISOLATE = {
  program: "/acceptance/bun",
  args: ["/acceptance/daemon/main.ts", "--tend-isolate"],
};
const HOLDER = { pid: 1, words: "the acceptance run" };
const HOME_FOLDER = "/home/person";
const DATA_STREAM = "/v1/data/stream";
const HANDED = /<<'TEND'\n([0-9a-f]+)\n/;
const BUILD = BuildId.spelled("acceptance");
const SHIPS_FOLDER = "/ships";
const ARCHIVE = gzipDeterministic(
  tarOf([
    {
      kind: "file",
      path: "./tend-daemon",
      mode: 0o755,
      bytes: new TextEncoder().encode("the acceptance build"),
    },
  ]),
);
const QUOTED = /'((?:[^']|'"'"')*)'/g;

const sha256 = (bytes: Uint8Array): string =>
  new Bun.CryptoHasher("sha256").update(bytes).digest("hex");

const SHIPS: Ships = {
  folder: SHIPS_FOLDER,
  build: BUILD,
  archives: [
    {
      system: "linux-x64",
      path: "linux-x64.tar.gz",
      bytes: ARCHIVE.length,
      sha256: sha256(ARCHIVE),
    },
  ],
  from: null,
};

const quotedWords = (line: string): readonly string[] =>
  [...line.matchAll(QUOTED)].map((match) =>
    (match[1] ?? "").replaceAll(`'"'"'`, "'"),
  );

const packing = (world: World): World => world;

const unpacked = async (
  files: Files,
  folder: string,
  archive: Uint8Array,
  sha: string,
): Promise<void> => {
  await files.remove(folder);
  for (const entry of untarGz(archive)) {
    const at = `${folder}/${entry.path}`;
    await files.createDirAll(folderOf(at));
    await files.writeAtomic(at, entry.bytes);
  }
  await files.writeAtomic(
    `${folder}/placed`,
    new TextEncoder().encode(`${sha}\n`),
  );
};

type Kept = { serve: Serve | null };

const keepingServe = (world: World, socket: string, kept: Kept): World => ({
  ...world,
  sockets: {
    ...world.sockets,
    listen: (at, serve) => {
      if (at === socket) kept.serve = serve;
      return world.sockets.listen(at, serve);
    },
  },
});

const bearer = (credential: string): readonly [string, string] => [
  "authorization",
  `Bearer ${credential}`,
];

const tokenOf = (
  program: FakeProgram,
  under: string,
  tendy: TendyId,
): string | null =>
  program
    .launches()
    .filter((plan) => plan.cwd.endsWith(`${under}/work/${tendy}`))
    .at(-1)?.mcp.env[TOKEN_VARIABLE] ?? null;

const errorWords = (text: string): string => {
  try {
    const read = JSON.parse(text) as {
      readonly error?: { readonly why?: string };
    };
    return read.error?.why ?? text;
  } catch {
    return text;
  }
};

type Composed = {
  readonly app: Serve;
  readonly daemon: Daemon;
  readonly under: string;
};

const composedOn = async (
  world: World,
  install: Install,
  fakes: Fakes,
  code: Code,
  machine: ThisMachine,
): Promise<Composed> => {
  const under = install.dataDir;
  const kept: Kept = { serve: null };
  const runtime = createDaemonRuntime();
  const composed = await compose({
    mcpSecretCarrier: NO_SECRET_CARRIED,
    world: keepingServe(world, installUnder(under).socket, kept),
    runtime,
    adapters: fakeAdapters(() => fakes.program),
    helper: HELPER,
    isolate: ISOLATE,
    build: filesBuild(world.files),
    report: () => {},
    repo: fakes.repo,
    worktrees: install.worktrees,
    holder: HOLDER,
    machine,
    under,
    code: code.folder,
    sdk: fileURLToPath(new URL("../..", import.meta.url)).replace(/\/$/, ""),
    home: HOME_FOLDER,
    models: NO_MODEL_SETTINGS,
    secrets: fakeSecretStore(),
    buildId: BUILD,
    builtFrom: FROM_UNKNOWN,
    diagnostics: diagnostics({
      clock: world.clock,
      gauges: world.gauges,
      write: () => {},
    }),
  });
  if (composed.kind !== "running") {
    await runtime.dispose();
    throw new Error(
      `the daemon on ${fakes.machine} did not start: ${composed.why}`,
    );
  }
  const app = new TextDecoder().decode(
    await world.files.read(composed.credential),
  );

  const credentialOf = (as: Hand): string => {
    if (as.kind === "person") return app;
    if (as.kind === "tendy") {
      const token = tokenOf(fakes.program, under, as.tendy);
      if (token === null)
        throw new Error(
          `the Tendy ${as.tendy} has no run, so it holds no credential to call with: ${fakes.machine}'s program never launched it`,
        );
      return token;
    }
    throw new Error(
      `nothing serves the ${as.kind} hand: the daemon's callers are the person and its Tendies`,
    );
  };

  const serve = kept.serve;
  if (serve === null) {
    await runtime.dispose();
    throw new Error(
      `the daemon on ${fakes.machine} never listened on its socket`,
    );
  }
  const daemon: Daemon = {
    call: async (name, input, as) => {
      const answer = await world.http.send(
        {
          method: "POST",
          url: `http://tend/v1/rpc/${name}`,
          redirects: "follow",
          socket: composed.socket,
          headers: [
            bearer(credentialOf(as)),
            ["content-type", "application/json"],
          ],
          body: new TextEncoder().encode(JSON.stringify(input)),
        },
        null,
      );
      if (answer.kind !== "response")
        throw new Error(
          `${name} was not answered on ${fakes.machine}: ${answer.why}`,
        );
      const text = new TextDecoder().decode(answer.body);
      if (answer.status === 401 && as.kind === "tendy")
        throw new Error(
          `${name}: the Tendy ${as.tendy} has no live run, so its last run's credential is not held (${errorWords(text)})`,
        );
      if (answer.status !== 200)
        throw new Error(
          `${name} answered ${answer.status}: ${errorWords(text)}`,
        );
      return JSON.parse(text);
    },
    data: async () => {
      const served = await serve({
        method: "GET",
        path: DATA_STREAM,
        headers: [bearer(app)],
        body: new Uint8Array(),
        signal: new AbortController().signal,
      });
      if (served.kind !== "lines")
        throw new Error(
          `the data stream answered ${served.status}: ${errorWords(new TextDecoder().decode(served.body))}`,
        );
      const lines = served.lines[Symbol.asyncIterator]();
      const first = await lines.next();
      await lines.return?.();
      if (first.done === true)
        throw new Error("the data stream ended before its first line");
      return (
        JSON.parse(new TextDecoder().decode(first.value)) as {
          readonly data: Data;
        }
      ).data;
    },
    parts: async () => {
      const state = await readState(world, `${under}/state`);
      return state === null ? [] : [...state.values.keys()].sort();
    },
    stop: () => runtime.dispose(),
  };
  return {
    daemon,
    under,
    app: (request) =>
      serve({ ...request, headers: [...request.headers, bearer(app)] }),
  };
};

const pumped = async (
  from: ReadableStream<Uint8Array>,
  write: (bytes: Uint8Array) => Promise<boolean>,
  end: () => Promise<void>,
): Promise<void> => {
  try {
    for await (const bytes of from) {
      if (!(await write(bytes))) break;
    }
  } finally {
    await end();
  }
};

const joined = async (
  end: FarEnd,
  sockets: Sockets,
  socket: string,
): Promise<void> => {
  const dialed = await sockets.dial(socket);
  if (dialed.kind !== "dialed") {
    await end.channel.outgoing.close();
    return;
  }
  const { wire } = dialed;
  await wire.write(new TextEncoder().encode(`${end.lane}\n`));
  await Promise.all([
    pumped(
      end.channel.incoming,
      (bytes) => wire.write(bytes),
      () => wire.end(),
    ),
    pumped(
      wire.incoming,
      async (bytes) => (await end.channel.outgoing.send(bytes)).kind === "sent",
      () => end.channel.outgoing.close(),
    ),
  ]);
};

const bridged = async (
  ends: FarEnds,
  sockets: Sockets,
  socket: string,
  life: AbortSignal,
): Promise<void> => {
  const reader = ends.getReader();
  life.addEventListener("abort", () => void reader.cancel(), { once: true });
  let next = await reader.read();
  while (!next.done) {
    void joined(next.value, sockets, socket);
    next = await reader.read();
  }
};

const SHELL_DONE: Output = {
  exit: { kind: "code", code: 0 },
  stdout: new Uint8Array(),
  stderr: new Uint8Array(),
};

const shellSaid = (stdout: string): Output => ({
  ...SHELL_DONE,
  stdout: new TextEncoder().encode(stdout),
});

const shellRefused = (why: string): Output => ({
  exit: { kind: "code", code: 1 },
  stdout: new Uint8Array(),
  stderr: new TextEncoder().encode(why),
});

type Far =
  | { readonly kind: "not-started" }
  | { readonly kind: "starting"; readonly started: Promise<Composed> };

const farDaemon = (
  world: World,
  install: Install,
  fakes: Fakes,
  code: Code,
): Daemon => {
  const life = new AbortController();
  let far: Far = { kind: "not-started" };
  const marks = new Map<string, string>();
  let unpacking: Promise<void> = Promise.resolve();
  const startOn = (
    credential: LinkCredential,
    own: string | null,
  ): Promise<Composed> =>
    unpacking
      .then(() =>
        composedOn(world, install, fakes, code, {
          kind: "linked",
          machine: fakes.machine,
          credential,
          askToStop: () => {},
          own,
        }),
      )
      .then((composed) => {
        void bridged(
          fakes.pipe.serve(fakes.machine),
          world.sockets,
          installUnder(composed.under).linkSocket,
          life.signal,
        );
        return composed;
      });
  const placing = (words: readonly string[]): Output => {
    const [archive = "", wanted = "", folder = ""] = words;
    const handed = fakes.pipe.landed(fakes.machine).get(archive);
    if (handed === undefined || sha256(handed) !== wanted)
      return shellRefused(
        `the archive handed to ${archive} is not the one with sha256 ${wanted}`,
      );
    for (const marker of [...marks.keys()])
      if (marker.startsWith(`${folder}/`)) marks.delete(marker);
    marks.set(`${folder}/placed`, wanted);
    unpacking = unpacking.then(() =>
      unpacked(world.files, folder, handed, wanted),
    );
    return SHELL_DONE;
  };
  let minted = 0;
  const placingOwn = (words: readonly string[]): Output => {
    const [archive = "", wanted = "", folder = "", from = ""] = words;
    const handed = fakes.pipe.landed(fakes.machine).get(archive);
    if (handed === undefined || sha256(handed) !== wanted)
      return shellRefused(
        `the archive handed to ${archive} is not the one with sha256 ${wanted}`,
      );
    const pointer = `${folder}/${POINTER}`;
    const current = `${folder}/${(marks.get(pointer) ?? "").split("\n")[0] ?? ""}`;
    minted += 1;
    const name = `H${String(minted).padStart(9, "0")}`;
    const line = `${name}\n${wanted}\n${from}\n`;
    marks.set(pointer, line);
    unpacking = unpacking.then(async () => {
      for (const path of await world.files.list(folder).catch(() => []))
        if (
          path !== current &&
          (await world.files.kind(path)).kind === "folder"
        )
          await world.files.remove(path);
      await unpacked(world.files, `${folder}/${name}`, handed, wanted);
      await world.files.writeAtomic(pointer, new TextEncoder().encode(line));
    });
    return SHELL_DONE;
  };
  const unplacing = (folder: string): Output => {
    marks.delete(`${folder}/${POINTER}`);
    unpacking = unpacking.then(async () => {
      await world.files.remove(`${folder}/${POINTER}`);
      await world.files.remove(folder);
    });
    return SHELL_DONE;
  };
  fakes.pipe.shell(fakes.machine, (bytes) => {
    const script = new TextDecoder().decode(bytes);
    if (script === ASK) return shellSaid(`${HOME_FOLDER}\nLinux x86_64\n`);
    const first = script.slice(0, script.indexOf("\n"));
    const body = script.slice(script.indexOf("\n") + 1);
    const words = first.startsWith("set -- ") ? quotedWords(first) : [];
    if (body === HELD)
      return shellSaid(
        marks.has(`${folderOf(words[0] ?? "")}/placed`)
          ? `${marks.get(words[1] ?? "") ?? ""}\n`
          : "",
      );
    if (body === PLACE) return placing(words);
    if (body === SWEEP) return SHELL_DONE;
    if (body === PLACE_OWN) return placingOwn(words);
    if (body === UNPLACE_OWN) return unplacing(words[0] ?? "");
    const handed = handedLinkCredential(HANDED.exec(script)?.[1] ?? "");
    if (handed === null)
      return shellRefused(
        `the start script handed ${fakes.machine} no link credential on its input`,
      );
    const started = quotedWords(first);
    const at = started.indexOf(OWN_FLAG);
    if (far.kind === "not-started")
      far = {
        kind: "starting",
        started: startOn(handed, at < 0 ? null : (started[at + 1] ?? null)),
      };
    return SHELL_DONE;
  });
  const started = (): Promise<Daemon> => {
    if (far.kind === "not-started")
      throw new Error(
        `${fakes.machine}'s daemon was never started: Home never ran its start over the pipe`,
      );
    return far.started.then((composed) => composed.daemon);
  };
  return {
    call: async (name, input, as) => (await started()).call(name, input, as),
    data: async () => (await started()).data(),
    parts: async () => (await started()).parts(),
    stop: async () => {
      life.abort();
      if (far.kind === "starting") await (await far.started).daemon.stop();
    },
  };
};

const linkedFrom = async (home: Daemon, fakes: Fakes): Promise<void> => {
  const linked = await home.call(
    "settings.writeHere",
    {
      id: SettingId.spelled("machines.linked"),
      path: [],
      value: Object.fromEntries(
        fakes.reaches.map((machine) => [machine, String(machine)]),
      ),
    },
    PERSON,
  );
  if (linked.kind !== "done")
    throw new Error(
      `Home refused machines.linked: ${linked.kind === "refused" ? linked.refusal.why : linked.kind}`,
    );
  const notConnected = (
    links: readonly {
      readonly machine: string;
      readonly link: { readonly kind: string };
    }[],
  ): readonly string[] =>
    fakes.reaches
      .filter(
        (machine) =>
          links.find((one) => one.machine === machine)?.link.kind !==
          "connected",
      )
      .map(String);
  const links = await driven(
    fakes.clock,
    () => home.call("machines.links", {}, PERSON),
    (now) => notConnected(now).length === 0,
  );
  const waiting = notConnected(links);
  if (waiting.length > 0)
    throw new Error(
      `Home's link to ${waiting.join(", ")} was not connected after ${DRIVEN_MS / 1000} s on the clock: it waited for the daemon there to start and answer on its link socket`,
    );
};

const ownNamed = async (home: Daemon, fakes: Fakes): Promise<void> => {
  if (fakes.own.length === 0) return;
  const written = await home.call(
    "settings.writeHere",
    { id: SettingId.spelled("code.own"), path: [], value: fakes.own[0] ?? "" },
    PERSON,
  );
  if (written.kind !== "done")
    throw new Error(
      `Home refused code.own: ${written.kind === "refused" ? written.refusal.why : written.kind}`,
    );
};

const programNamed = (machine: string): string =>
  machine === DIALING_MACHINE ? String(PROGRAM) : `${PROGRAM}-${machine}`;

const homeStarted = async (home: Daemon): Promise<TendyLine> => {
  const kept = (await home.call("tendies.list", {}, PERSON)).find(
    (tendy) => tendy.parent === null,
  );
  if (kept !== undefined) return kept;
  const started = await home.call(
    "tendies.startHome",
    { machine: DIALING_MACHINE },
    PERSON,
  );
  if (started.kind !== "done")
    throw new Error(
      `Home was not started: ${started.kind === "refused" ? started.refusal.why : started.kind}`,
    );
  const gardener = (await home.call("tendies.list", {}, PERSON)).find(
    (tendy) => tendy.parent === null,
  );
  if (gardener === undefined)
    throw new Error(
      "Home was started, and tendies.list shows no Tendy in Home",
    );
  const reviewing = await home.call(
    "settings.write",
    {
      tendy: gardener.id,
      id: SettingId.spelled("gate.safety"),
      path: [],
      value: "reviewing",
    },
    PERSON,
  );
  if (reviewing.kind !== "done")
    throw new Error(
      `Home refused gate.safety: ${reviewing.kind === "refused" ? reviewing.refusal.why : reviewing.kind}`,
    );
  return gardener;
};

const programmed = async (home: Daemon, fakes: Fakes): Promise<void> => {
  const gardener = await homeStarted(home);
  const machines = [DIALING_MACHINE, ...fakes.reaches.map(String)];
  const programs = machines.map((machine) => ({
    name: programNamed(machine),
    kind: "claude-code",
    machine,
    executable: `/acceptance/programs/${programNamed(machine)}`,
    on: true,
  }));
  const rungs = machines.map((machine): RouteOf<PickedCredential> => ({
    program: ProgramName.spelled(programNamed(machine)),
    credential: { kind: "own" },
    model: null,
    effort: null,
  }));
  const ladders = pairOfChain(
    LadderName.spelled("acceptance"),
    rungs,
    [REST],
    samePicked,
  );
  for (const [id, value] of [
    ["programs", programs],
    ["models.ladders", ladders],
  ] as const) {
    const written = await home.call(
      "settings.write",
      { tendy: gardener.id, id: SettingId.spelled(id), path: [], value },
      PERSON,
    );
    if (written.kind !== "done")
      throw new Error(
        `Home refused ${id}: ${written.kind === "refused" ? written.refusal.why : written.kind}`,
      );
  }
};

const single = async (
  world: World,
  install: Install,
  fakes: Fakes,
  code: Code,
): Promise<Composed> => {
  const home = await composedOn(world, install, fakes, code, {
    kind: "dialing",
    far: { kind: "not-told" },
  });
  try {
    await programmed(home.daemon, fakes);
    return home;
  } catch (error) {
    await home.daemon.stop();
    throw error;
  }
};

export const appDaemon = async () => {
  let app!: Serve;
  const daemons = await Daemons.one({
    compose: async (world, install, fakes, code) => {
      const home = await single(world, install, fakes, code);
      app = home.app;
      return home.daemon;
    },
  });
  return { app, daemons };
};

const homeOf = async (
  world: World,
  install: Install,
  fakes: Fakes,
  code: Code,
): Promise<Daemon> => {
  if (fakes.reaches.length === 0)
    return (await single(world, install, fakes, code)).daemon;
  await world.files.createDirAll(SHIPS_FOLDER);
  await world.files.writeAtomic(`${SHIPS_FOLDER}/linux-x64.tar.gz`, ARCHIVE);
  const { daemon } = await composedOn(packing(world), install, fakes, code, {
    kind: "dialing",
    far: {
      kind: "ships",
      ships: SHIPS,
      shell: () => fakes.pipe,
      lanes: () => () => fakes.pipe,
      local: null,
      cache: null,
      fetchArchive: null,
    },
  });
  try {
    await programmed(daemon, fakes);
    await ownNamed(daemon, fakes);
    await linkedFrom(daemon, fakes);
  } catch (error) {
    await daemon.stop();
    throw error;
  }
  return daemon;
};

export const composedHarness: Harness = {
  compose: async (world, install, fakes, code) => {
    if (fakes.machine === DIALING_MACHINE)
      return homeOf(world, install, fakes, code);
    if (fakes.reaches.length > 0)
      throw new Error(
        `${fakes.machine} reaches ${fakes.reaches.join(", ")}, but only Home links other machines`,
      );
    return farDaemon(world, install, fakes, code);
  },
};
