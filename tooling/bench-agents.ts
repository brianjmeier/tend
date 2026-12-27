import { dataReader } from "../packages/client/src/index";
import { lines } from "../packages/programs/src/lines";
import { readFile, writeFile } from "node:fs/promises";
import {
  HEALTH_PATH,
  startedBy,
  type Answer,
  type TendyLine,
  type TranscriptPage,
} from "../packages/protocol/src/index";
import { installUnder } from "../packages/world/src/install";
import {
  ORIGIN,
  homeStarted,
  programmed,
  PROGRAM,
  sender,
  standingIn,
} from "../tests/tracer/daemon";

export const WAVES = 4;

// A snapshot including the stand-ins and MCP helpers. RSS counts shared
// pages once per process, so this is not the system memory footprint.
export const processTree = (root: number) => {
  const ps = Bun.spawnSync(["ps", "-A", "-o", "pid=,ppid=,rss="]);
  if (!ps.success) throw new Error(ps.stderr.toString());
  const tree = new Set([root]);
  const rows = ps.stdout
    .toString()
    .trim()
    .split("\n")
    .map((line) => line.trim().split(/\s+/).map(Number));
  let size = 0;
  while (size !== tree.size) {
    size = tree.size;
    for (const [pid, parent] of rows) if (tree.has(parent!)) tree.add(pid!);
  }
  const rss = rows.reduce(
    (sum, [pid, , kb]) => (tree.has(pid!) ? sum + kb! : sum),
    0,
  );
  return { processes: tree.size, treeRssMiB: rss / 1024 };
};

export const MIXED_ROLES = ["agent", "reader", "reviewer"] as const;
export const runAgents = async (
  home: string,
  under: string,
  count: number,
  mixed = false,
  boards = 0,
  onWaves?: () => void,
  keepRunning?: () => boolean,
  observations?: {
    // A confined client cannot signal its grandchildren. Let an external
    // process observer validate both snapshots instead.
    readonly checkProcesses: (
      phase: "begin" | "end",
      pids: readonly number[],
    ) => Promise<void>;
    readonly latencies: (elapsed: readonly number[]) => void;
  },
) => {
  const program = `${home}/stand-in`;
  await writeFile(program, PROGRAM, { mode: 0o700 });
  const socket = installUnder(under).socket;
  const app = await readFile(`${under}/credentials/app`, "utf8");
  await programmed(socket, app, standingIn(program, ["local"]));
  const parent = await homeStarted(socket, app, "local");
  const send = sender(socket);
  const rpc = async (name: string, body: unknown) => {
    const result = await send("POST", `/v1/rpc/${name}`, app, body);
    if (result.status !== 200 || (result.body as Answer).kind === "refused")
      throw new Error(`${name}: ${JSON.stringify(result.body)}`);
    return result.body;
  };
  if (mixed) {
    const value = [
      { role: "builder", toolkit: "tunnels" },
      { role: "agent", toolkit: "reading" },
      { role: "reader", toolkit: "github" },
      { role: "reviewer", toolkit: "reading" },
    ];
    const chosen = (await rpc("settings.write", {
      tendy: parent.id,
      id: "roles.carry",
      path: [],
      value,
    })) as Answer;
    if (chosen.kind !== "done") throw new Error(JSON.stringify(chosen));
  }
  // Time one independent, cheap request at a time. A long main-thread
  // pause otherwise disappears into averages over hundreds of replies.
  let phase: "setup" | "boards" | "waves" = "setup";
  let boardMs = 0,
    boardHealthMaxMs = 0;
  let measuring = true;
  let setupHealthMaxMs = 0;
  let waveHealthMaxMs = 0;
  const check = async () => {
    while (measuring) {
      const during = phase;
      const sent = performance.now();
      const result = await send("GET", HEALTH_PATH, null, null);
      const ms = performance.now() - sent;
      if (result.status !== 200) throw new Error("Daemon health check failed");
      if (during === "boards")
        boardHealthMaxMs = Math.max(boardHealthMaxMs, ms);
      else if (during === "setup")
        setupHealthMaxMs = Math.max(setupHealthMaxMs, ms);
      else waveHealthMaxMs = Math.max(waveHealthMaxMs, ms);
      await Bun.sleep(20);
    }
  };
  const checks = check().then(
    () => null,
    (error: unknown) => ({ error }),
  );
  try {
    const start = performance.now();
    const agents = await Promise.all(
      Array.from({ length: count }, async (_, i) => {
        const answer = await rpc("tendies.start", {
          name: `Bench ${i + 1}`,
          role: mixed ? MIXED_ROLES[i % MIXED_ROLES.length] : "agent",
          parent: parent.id,
          brief: "",
          machine: "local",
          route: null,
          works: { kind: "garden" },
          once: null,
          reads: { kind: "tip" },
          tells: "nobody",
          reach: "all",
        });
        const id = startedBy(answer as Answer);
        if (!id) throw new Error(JSON.stringify(answer));
        return id;
      }),
    );
    const workOf = (id: string, i: number) =>
      `${under}/${mixed && MIXED_ROLES[i % MIXED_ROLES.length] === "reviewer" ? "worktrees" : "work"}/${id}`;
    const pids = async () => {
      const ids = await Promise.all(
        agents.map(async (id, i) =>
          Number(await readFile(`${workOf(id, i)}/pid`, "utf8")),
        ),
      );
      if (new Set(ids).size !== count)
        throw new Error("Expected one live process per agent");
      if (!observations) for (const pid of ids) process.kill(pid, 0);
      return ids;
    };
    const roster = async () => (await rpc("tendies.list", {})) as TendyLine[];
    const members = await roster();
    const initial = new Map(members.map((t) => [t.id, t.turns]));
    if (
      mixed &&
      agents.some(
        (id, i) =>
          members.find((t) => t.id === id)?.role !==
          MIXED_ROLES[i % MIXED_ROLES.length],
      )
    )
      throw new Error("Unexpected role assignment");
    const starts: number[] = [];

    const burst = async (wave: number) => {
      const pending = new Set(agents);
      starts[wave] = Date.now();
      const start = performance.now();
      await Promise.all(
        agents.map((tendy, i) =>
          rpc("tendies.say", {
            tendy,
            words: `tick-${wave}-${i}`,
            id: `say-${wave}-${i}`,
            goes: "now",
            files: [],
            pointed: [],
          }),
        ),
      );
      while (pending.size > 0) {
        const listed = await roster();
        const elapsed = performance.now() - start;
        for (const agent of listed) {
          if (!pending.has(agent.id)) continue;
          if (agent.state.kind === "missed")
            throw new Error(agent.state.failure);
          if (agent.turns === initial.get(agent.id)! + wave + 1) {
            pending.delete(agent.id);
          }
        }
        if (elapsed > 45000)
          throw new Error(
            `Still waiting for ${pending.size} turns in wave ${wave}: ${JSON.stringify(listed.find((item) => pending.has(item.id)))}`,
          );
        if (pending.size > 0) await Bun.sleep(count > 10 ? 10 : 1);
      }
    };
    await burst(0);
    const before = await pids();
    const setupMs = performance.now() - start;
    if (boards) {
      phase = "boards";
      const preparing = performance.now();
      await rpc("settings.write", {
        tendy: parent.id,
        id: "safety-rules.rules",
        path: [],
        value: [{ tend: { tend: { allow: ["board.describe *"] } } }],
      });
      if (boards !== agents.length)
        throw new Error("One distinct board per agent required");
      await Promise.all(
        agents.map(async (id, i) => {
          const token = await readFile(`${workOf(id, i)}/token`, "utf8");
          const answer = await send("POST", "/v1/rpc/tools.call", token, {
            call: "board.describe",
            input: {
              statements: `root = Stack("stack", [Title("Benchmark garden ${i + 1}")])`,
            },
          });
          if ((answer.body as Answer).kind !== "done")
            throw new Error(
              "Board write failed: " + JSON.stringify(answer.body),
            );
        }),
      );
      boardMs = performance.now() - preparing;
    }
    const latencies: number[] = [];
    if (observations) await observations.checkProcesses("begin", before);
    phase = "waves";
    onWaves?.();
    const begin = performance.now();
    let waves = 0;
    do {
      await burst(++waves);
    } while (waves < WAVES || keepRunning?.());
    const perSecond = (count * waves * 1000) / (performance.now() - begin);
    measuring = false;
    if (observations) await observations.checkProcesses("end", before);
    const failure = await checks;
    if (failure) throw failure.error;
    if ((await pids()).some((p, i) => p !== before[i]))
      throw new Error("Agent restarted");
    await Promise.all(
      agents.map(async (tendy, i) => {
        let page = (await rpc("tendies.transcript", {
          tendy,
          at: null,
        })) as TranscriptPage;
        const rows = [...page.rows];
        while (page.older !== null) {
          page = (await rpc("tendies.transcript", {
            tendy,
            at: page.older,
          })) as TranscriptPage;
          rows.unshift(...page.rows);
        }
        for (let wave = 0; wave <= waves; wave++) {
          const reply = rows.find(
            ({ row }) =>
              row.kind === "agent" &&
              row.words === `I heard: tick-${wave}-${i}` &&
              row.ended.kind === "whole",
          );
          const end =
            reply &&
            rows.find(
              ({ n, row }) =>
                n > reply.n && row.kind === "turn" && row.edge === "ended",
            );
          if (!end)
            throw new Error(
              `Missing reply or turn end for ${wave}-${i} from ${tendy}`,
            );
          // The roster poll gates the next wave. Measure each completion
          // from its own daemon timestamp, not the shared polling time.
          const elapsed = Date.parse(end.at) - starts[wave]!;
          if (!Number.isFinite(elapsed) || elapsed < 0)
            throw new Error("Invalid turn timestamp");
          if (wave > 0) latencies.push(elapsed);
        }
      }),
    );
    // Validate actual inheritance and board contents outside the timed loop.
    if (mixed || boards) {
      const stop = new AbortController();
      try {
        const response = await fetch(ORIGIN + "/v1/data/stream", {
          unix: socket,
          headers: { authorization: "Bearer " + app },
          signal: stop.signal,
        });
        if (!response.ok || !response.body)
          throw new Error("Missing data stream");
        const first = await lines(response.body).next();
        if (first.done) throw new Error("Missing snapshot");
        const read = dataReader()(first.value);
        if (read.kind === "broken") throw new Error(read.why);
        const live = new Map(read.data.tendies.map((t) => [t.id, t]));
        const texts = new Map(
          read.data.descriptions.map((d) => [d.tendy, d.text]),
        );
        for (const [i, id] of agents.entries()) {
          const entry = live.get(id);
          const expected = entry?.role === "reader" ? "github" : "reading";
          if (
            mixed &&
            !entry?.holds?.toolkits.some(
              (t) =>
                t.toolkit === expected &&
                t.from.some((f) => f.kind === "garden" && f.at === parent.id),
            )
          )
            throw new Error("Missing inherited toolkit for " + entry?.role);
          if (boards && !texts.get(id)?.includes(`"Benchmark garden ${i + 1}"`))
            throw new Error("Missing board for " + id);
        }
      } finally {
        stop.abort();
      }
    }
    latencies.sort((a, b) => a - b);
    observations?.latencies(latencies);
    return {
      waves,
      setupMs,
      boardMs,
      boardHealthMaxMs,
      setupHealthMaxMs,
      waveHealthMaxMs,
      perSecond,
      p95Ms: latencies[Math.ceil(latencies.length * 0.95) - 1]!,
    };
  } finally {
    measuring = false;
    await checks;
  }
};
