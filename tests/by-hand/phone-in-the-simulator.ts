import { spawn } from "node:child_process";
import { closeSync, openSync } from "node:fs";
import {
  chmod,
  mkdir,
  readdir,
  readFile,
  stat,
  writeFile,
} from "node:fs/promises";
import { dirname, resolve } from "node:path";

import {
  startedBy,
  type Answer,
  type Call,
  type TendyLine,
  type TranscriptPage,
} from "../../packages/protocol/src/index";
import { PROGRAM, programmed, sender, standingIn } from "../tracer/daemon";

const USAGE = `usage: bun tests/by-hand/phone-in-the-simulator.ts <verb> <scratch folder>
  up           start a daemon and the relay under the empty scratch folder, Home and a Builder on the stand-in, the phone on; print a pairing link
  pair         print a new pairing link
  read         print the Tendies, the Builder's last words and the open asks
  say <words>  send words to the Builder from the Mac's side, as the Mac's page would
  relay-stop   stop the relay
  relay-start  start the relay again
  down         stop the daemon and the relay`;

const ROOT = resolve(import.meta.dir, "../..");
const PORT = 8787;
const RELAY = `http://127.0.0.1:${PORT}`;
const BUILDER_BRIEF = "keep the shelf";
const WAIT_MS = 30_000;
const STEP_MS = 250;
const STAND_IN_FILES = [
  "token",
  "token.writing",
  "pid",
  "args",
  "conversations",
  "prompts-seen",
];

const GIT_ENV = {
  PATH: "/usr/bin:/bin",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_AUTHOR_NAME: "Bench",
  GIT_AUTHOR_EMAIL: "bench@example.invalid",
  GIT_COMMITTER_NAME: "Bench",
  GIT_COMMITTER_EMAIL: "bench@example.invalid",
};

type Pieces = {
  readonly scratch: string;
  readonly under: string;
  readonly socket: string;
};

const piecesOf = (scratch: string): Pieces => ({
  scratch,
  under: `${scratch}/u`,
  socket: `${scratch}/u/daemon.sock`,
});

const fail = (why: string): never => {
  process.stderr.write(`${why}\n`);
  process.exit(1);
};

const exists = (path: string): Promise<boolean> =>
  stat(path).then(
    () => true,
    () => false,
  );

const until = async <T>(
  what: string,
  look: () => Promise<T | null>,
): Promise<T> => {
  const ends = performance.now() + WAIT_MS;
  while (performance.now() < ends) {
    const seen = await look();
    if (seen !== null) return seen;
    await Bun.sleep(STEP_MS);
  }
  return fail(`${what} did not come within ${WAIT_MS / 1000} seconds`);
};

const git = async (args: readonly string[], cwd: string): Promise<void> => {
  const child = Bun.spawn(
    ["/usr/bin/git", "-c", "core.hooksPath=/dev/null", ...args],
    { cwd, env: GIT_ENV, stdin: "ignore", stdout: "ignore", stderr: "pipe" },
  );
  const [err, code] = await Promise.all([
    new Response(child.stderr).text(),
    child.exited,
  ]);
  if (code !== 0) fail(`git ${args.join(" ")} failed: ${err}`);
};

const seededRemote = async (scratch: string): Promise<string> => {
  const bare = `${scratch}/remote.git`;
  const seed = `${scratch}/seed`;
  await git(
    ["init", "--quiet", "--bare", "--initial-branch=main", "--", bare],
    scratch,
  );
  await git(["init", "--quiet", "--initial-branch=main", "--", seed], scratch);
  await writeFile(`${seed}/.gitignore`, `${STAND_IN_FILES.join("\n")}\n`);
  await git(["add", ".gitignore"], seed);
  await git(["commit", "--quiet", "-m", "first"], seed);
  await git(["push", "--quiet", bare, "main"], seed);
  return `file://${bare}`;
};

const detached = async (
  scratch: string,
  name: string,
  args: readonly string[],
  env: Readonly<Record<string, string>>,
): Promise<void> => {
  const log = openSync(`${scratch}/${name}.log`, "a");
  const child = spawn(process.execPath, args, {
    cwd: ROOT,
    env,
    detached: true,
    stdio: ["ignore", log, log],
  });
  closeSync(log);
  if (child.pid === undefined)
    fail(`the ${name} did not start: see ${scratch}/${name}.log`);
  child.unref();
  await writeFile(`${scratch}/${name}.pid`, `${child.pid}`);
};

const relayStarted = async (scratch: string): Promise<void> => {
  await detached(
    scratch,
    "relay",
    ["apps/relay/src/main.ts", "--port", `${PORT}`],
    { PATH: "/usr/bin:/bin" },
  );
  await until("the relay's health", () =>
    fetch(`${RELAY}/`).then(
      () => true,
      () => null,
    ),
  );
};

const stoppedBy = async (scratch: string, name: string): Promise<string> => {
  const file = `${scratch}/${name}.pid`;
  if (!(await exists(file))) return `the ${name} was not started here`;
  const pid = Number(await readFile(file, "utf8"));
  const alive = (): boolean => {
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  };
  if (alive()) process.kill(pid, "SIGTERM");
  await until(`the ${name}'s end`, async () => (alive() ? null : true));
  await Bun.write(file, "");
  await Bun.file(file).delete();
  return `the ${name} stopped`;
};

const rpcOf = async (pieces: Pieces) => {
  const send = sender(pieces.socket);
  const app = (
    await readFile(`${pieces.under}/credentials/app`, "utf8")
  ).trim();
  const sent = (procedure: string, input: unknown) =>
    send("POST", `/v1/rpc/${procedure}`, app, input);
  const rpc = async <T>(procedure: string, input: unknown): Promise<T> => {
    const answer = await sent(procedure, input);
    if (answer.status !== 200)
      fail(
        `${procedure} answered ${answer.status}: ${JSON.stringify(answer.body)}`,
      );
    return answer.body as T;
  };
  return Object.assign(rpc, { sent });
};

type Rpc = Awaited<ReturnType<typeof rpcOf>>;

const done = (procedure: string, answer: Answer): void => {
  if (answer.kind !== "done")
    fail(`${procedure} was refused: ${JSON.stringify(answer)}`);
};

type Pairing = {
  readonly code: string;
  readonly ends: string;
  readonly link: string;
};

const linkOf = async (rpc: Rpc): Promise<string | null> => {
  const answer = await rpc.sent("phone.pair", { machine: "local" });
  if (answer.status !== 200) return null;
  const pairing = answer.body as Pairing;
  return `${pairing.link}\n(code ${pairing.code}, good until ${pairing.ends})`;
};

const agentWords = async (
  rpc: Rpc,
  tendy: string,
): Promise<readonly string[]> =>
  (
    await rpc<TranscriptPage>("tendies.transcript", { tendy, at: null })
  ).rows.flatMap(({ row }) => (row.kind === "agent" ? [row.words] : []));

const up = async (pieces: Pieces): Promise<void> => {
  const { scratch, under, socket } = pieces;
  if (!(await exists(scratch)))
    fail(`${scratch} is not there: make it first, for example with mktemp -d`);
  if ((await readdir(scratch)).length > 0)
    fail(`${scratch} is not empty: give an empty scratch folder`);
  const home = `${scratch}/home`;
  await mkdir(home);
  await mkdir(under);
  const program = `${scratch}/program`;
  await writeFile(program, PROGRAM);
  await chmod(program, 0o755);
  const remote = await seededRemote(scratch);
  const bunPath = `${dirname(process.execPath)}:/usr/bin:/bin`;
  await detached(
    scratch,
    "daemon",
    [
      "apps/daemon/src/tend-daemon.ts",
      "--under",
      under,
      "--code",
      ROOT,
      "--build",
      "demo",
    ],
    { PATH: bunPath, HOME: home },
  );
  await until("the daemon's socket", async () =>
    (await exists(socket)) && (await exists(`${under}/credentials/app`))
      ? true
      : null,
  );
  await relayStarted(scratch);
  const app = (await readFile(`${under}/credentials/app`, "utf8")).trim();
  await programmed(socket, app, standingIn(program, ["local"]));
  const rpc = await rpcOf(pieces);
  const homeLine = (await rpc<readonly TendyLine[]>("tendies.list", {})).find(
    (one) => one.parent === null,
  );
  if (homeLine === undefined)
    return fail("Home was started, and tendies.list shows no Tendy in Home");
  done(
    "repository",
    await rpc<Answer>("settings.write", {
      tendy: homeLine.id,
      id: "repository",
      path: [],
      value: remote,
    }),
  );
  done(
    "safety-rules.rules",
    await rpc<Answer>("settings.write", {
      tendy: homeLine.id,
      id: "safety-rules.rules",
      path: [],
      value: [{ tend: { tend: { allow: ["messages.ask *"] } } }],
    }),
  );
  const builder = startedBy(
    await rpc<Answer>("tendies.start", {
      name: null,
      role: "builder",
      parent: homeLine.id,
      brief: BUILDER_BRIEF,
      machine: "local",
      route: null,
      works: { kind: "garden" },
      once: null,
      reads: { kind: "tip" },
      tells: "nobody",
      reach: "all",
    }),
  );
  if (builder === null) return fail("the Builder did not start");
  await until("the Builder's first words", async () =>
    (await agentWords(rpc, builder)).length > 0 ? true : null,
  );
  done(
    "phone.relay",
    await rpc<Answer>("settings.writeHere", {
      id: "phone.relay",
      path: [],
      value: RELAY,
    }),
  );
  done(
    "phone.on",
    await rpc<Answer>("settings.writeHere", {
      id: "phone.on",
      path: [],
      value: "on",
    }),
  );
  const link = await until(
    "a pairing link (phone.pair refuses until the phone has dialled the relay)",
    () => linkOf(rpc),
  );
  process.stdout.write(
    `daemon: ${socket}\nrelay: ${RELAY}\nHome: ${homeLine.id}\nBuilder: ${builder}\npairing link:\n${link}\n`,
  );
};

const read = async (pieces: Pieces): Promise<void> => {
  const rpc = await rpcOf(pieces);
  const tendies = await rpc<readonly TendyLine[]>("tendies.list", {});
  const lines = tendies.map(
    (one) =>
      `- ${one.name} (${one.role}, ${one.state.kind})${one.parent === null ? ", Home" : ""}`,
  );
  const builder = tendies.find((one) => one.role === "builder");
  const page =
    builder === undefined
      ? null
      : await rpc<TranscriptPage>("tendies.transcript", {
          tendy: builder.id,
          at: null,
        });
  const said = (page?.rows ?? [])
    .slice(-6)
    .map(
      ({ row }) =>
        `  ${row.kind}: ${"words" in row ? JSON.stringify(row.words) : JSON.stringify(row)}`,
    );
  const asks = await rpc<readonly Call[]>("asks.list", {});
  const devices = await rpc<readonly unknown[]>("phone.devices", {
    machine: "local",
  });
  process.stdout.write(
    `Tendies:\n${lines.join("\n")}\n${builder?.name ?? "No Builder"}'s last rows:\n${said.join("\n")}\nasks:\n${JSON.stringify(asks, null, 1)}\nphones:\n${JSON.stringify(devices, null, 1)}\n`,
  );
};

const said = async (pieces: Pieces, words: string): Promise<void> => {
  const rpc = await rpcOf(pieces);
  const builder = (await rpc<readonly TendyLine[]>("tendies.list", {})).find(
    (one) => one.role === "builder",
  );
  if (builder === undefined) return fail("there is no Builder: run up first");
  done(
    "tendies.say",
    await rpc<Answer>("tendies.say", {
      tendy: builder.id,
      words,
      id: `by-hand-${performance.now()}`,
      goes: "now",
      files: [],
      pointed: [],
    }),
  );
  process.stdout.write(`${builder.name} was sent: ${words}\n`);
};

const [verb, scratchGiven, ...rest] = process.argv.slice(2);
const takes = verb === "say" ? 1 : 0;
if (scratchGiven === undefined || rest.length !== takes) fail(USAGE);
const pieces = piecesOf(resolve(scratchGiven!));

if (verb === "up") await up(pieces);
else if (verb === "pair")
  process.stdout.write(
    `${(await linkOf(await rpcOf(pieces))) ?? "phone.pair refused: is the phone on and the relay up?"}\n`,
  );
else if (verb === "read") await read(pieces);
else if (verb === "say") await said(pieces, rest[0]!);
else if (verb === "relay-stop")
  process.stdout.write(`${await stoppedBy(pieces.scratch, "relay")}\n`);
else if (verb === "relay-start") {
  await relayStarted(pieces.scratch);
  process.stdout.write(`the relay listens on ${RELAY}\n`);
} else if (verb === "down")
  process.stdout.write(
    `${await stoppedBy(pieces.scratch, "relay")}\n${await stoppedBy(pieces.scratch, "daemon")}\n`,
  );
else fail(USAGE);
