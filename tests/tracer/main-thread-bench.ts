#!/usr/bin/env bun
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, resolve } from "node:path";

import { lines } from "../../packages/programs/src/lines";
import {
  startedBy,
  type Answer,
  type TendyId,
  type TendyLine,
  SayId,
} from "../../packages/protocol/src/index";
import { installUnder } from "../../packages/world/src/install";
import { realWorld } from "../../packages/world/src/real";
import {
  CODE,
  DAEMON_ENV,
  MAIN,
  ORIGIN,
  programmed,
  sender,
  STAND_IN,
  standingIn,
} from "./daemon";

const TENDIES = Number(process.env.BENCH_TENDIES ?? 50);
const WORKING = Number(process.env.BENCH_WORKING ?? 20);
const GAP_MS = Number(process.env.BENCH_GAP_MS ?? 40);
const MEASURE_MS = Number(process.env.BENCH_MEASURE_MS ?? 60_000);
const ROUNDS = Number(process.env.BENCH_ROUNDS ?? 40);

const cpuSeconds = (pid: number): number => {
  const out = Bun.spawnSync(["ps", "-o", "time=", "-p", String(pid)])
    .stdout.toString()
    .trim();
  const [minutes, seconds] = out.split(":");
  return Number(minutes) * 60 + Number(seconds);
};

const drained = async (
  response: Response,
  count: { lines: number; bytes: number },
): Promise<void> => {
  if (response.body === null) return;
  for await (const line of lines(response.body)) {
    count.lines += 1;
    count.bytes += line.length;
  }
};

const main = async (): Promise<void> => {
  const root = await mkdtemp(`${tmpdir()}/tend-main-thread-`);
  const under = `${root}/u`;
  const socket = installUnder(under).socket;
  await writeFile(
    `${root}/claude-code`,
    `#!/bin/sh\nexec "${process.execPath}" "${STAND_IN}" "$@"\n`,
  );
  await chmod(`${root}/claude-code`, 0o755);
  const profiles = resolve(
    import.meta.dir,
    "../../.cache/main-thread-profiles",
  );
  await mkdir(profiles, { recursive: true });
  const profile = `${profiles}/${basename(root)}.md`;
  const daemon = Bun.spawn(
    [
      process.execPath,
      "--cpu-prof-md",
      `--cpu-prof-dir=${profiles}`,
      `--cpu-prof-name=${basename(profile)}`,
      MAIN,
      "--under",
      under,
      "--code",
      CODE,
      "--build",
      "tracer",
    ],
    { env: DAEMON_ENV, stdin: "ignore", stdout: "pipe", stderr: "pipe" },
  );
  const window = new AbortController();
  try {
    await scene(daemon, root, under, socket, profile, window);
  } finally {
    window.abort();
    daemon.kill("SIGTERM");
    await daemon.exited;
    await rm(root, { recursive: true });
  }
};

const scene = async (
  daemon: Bun.Subprocess<"ignore", "pipe", "pipe">,
  root: string,
  under: string,
  socket: string,
  profile: string,
  window: AbortController,
): Promise<void> => {
  const logged: string[] = [];
  void (async () => {
    for await (const line of lines(daemon.stderr)) logged.push(line);
  })();
  const first = await lines(daemon.stdout).next();
  if (first.done || !first.value.includes(socket))
    throw new Error(`the daemon did not start: ${first.value ?? "it ended"}`);
  const app = await readFile(`${under}/credentials/app`, "utf8");
  await programmed(socket, app, standingIn(`${root}/claude-code`, ["local"]));
  const send = sender(socket);
  const rpc = async (procedure: string, input: unknown): Promise<unknown> =>
    (await send("POST", `/v1/rpc/${procedure}`, app, input)).body;
  const home = ((await rpc("tendies.list", {})) as readonly TendyLine[]).find(
    (one) => one.parent === null,
  )!;
  await rpc("settings.write", {
    tendy: home.id,
    id: "gate.safety",
    path: [],
    value: "yolo",
  });
  const stream = { lines: 0, bytes: 0 };
  void drained(
    await fetch(`${ORIGIN}/v1/data/stream`, {
      unix: socket,
      headers: { authorization: `Bearer ${app}` },
      signal: window.signal,
    }),
    stream,
  ).catch(() => {});
  const tendies: TendyId[] = [];
  for (let at = 0; at < TENDIES; at += 1) {
    const answer = (await rpc("tendies.start", {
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
    })) as Answer;
    const id = startedBy(answer);
    if (id === null)
      throw new Error(`tendies.start refused: ${JSON.stringify(answer)}`);
    tendies.push(id);
  }
  const followed = { lines: 0, bytes: 0 };
  void drained(
    await fetch(`${ORIGIN}/v1/live`, {
      unix: socket,
      method: "POST",
      headers: {
        authorization: `Bearer ${app}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ tendy: tendies[0], since: null }),
      signal: window.signal,
    }),
    followed,
  ).catch(() => {});
  for (const [at, tendy] of tendies.slice(0, WORKING).entries()) {
    const said = await rpc("tendies.say", {
      tendy,
      words: `work ${ROUNDS} rounds, a word every ${GAP_MS} ms`,
      id: SayId.spelled(`bench-${at}`),
      goes: "now",
      files: [],
      pointed: [],
    });
    if (typeof said === "object" && said !== null && "error" in said)
      throw new Error(`tendies.say refused: ${JSON.stringify(said)}`);
  }
  await Bun.sleep(5_000);
  const cpuBefore = cpuSeconds(daemon.pid);
  const loggedBefore = logged.length;
  const streamBefore = { ...stream };
  const database = realWorld().databases.open(`${under}/state/state.db`);
  const revisionNow = (): number =>
    Number(
      database.rows({ sql: "select revision from document", parameters: [] })[0]
        ?.revision ?? 0,
    );
  const revisionBefore = revisionNow();
  await Bun.sleep(MEASURE_MS);
  const landings = revisionNow() - revisionBefore;
  database.close();
  const databaseBytes =
    (await stat(`${under}/state/state.db`)).size +
    ((await stat(`${under}/state/state.db-wal`).catch(() => null))?.size ?? 0);
  const cpuAfter = cpuSeconds(daemon.pid);
  const shelved = (await rpc("tendies.list", {})) as readonly TendyLine[];
  process.stdout.write(
    `${JSON.stringify(
      {
        tendies: shelved.length,
        working: WORKING,
        gapMs: GAP_MS,
        measuredMs: MEASURE_MS,
        processCpuShare: Number(
          ((cpuAfter - cpuBefore) / (MEASURE_MS / 1_000)).toFixed(3),
        ),
        stateLandings: landings,
        databaseBytes,
        streamLines: stream.lines - streamBefore.lines,
        streamBytes: stream.bytes - streamBefore.bytes,
        followedLines: followed.lines,
        profile,
        log: logged.slice(loggedBefore),
      },
      null,
      2,
    )}\n`,
  );
};

await main();
