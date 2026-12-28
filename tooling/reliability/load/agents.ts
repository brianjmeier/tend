import { dataReader } from "../../../packages/client/src/index";
import { lines } from "../../../packages/programs/src/lines";
import { readFile, writeFile } from "node:fs/promises";
import {
  HEALTH_PATH,
  startedBy,
  type Answer,
  type TendyLine,
  type TranscriptPage,
} from "../../../packages/protocol/src/index";
import { installUnder } from "../../../packages/world/src/install";
import {
  ORIGIN,
  homeStarted,
  programmed,
  PROGRAM,
  sender,
  standingIn,
} from "../../../tests/tracer/daemon";

export const WAVES = 4;

export const runAgents = async (
  home: string,
  under: string,
  count: number,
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
  // Time one independent, cheap request at a time. A long main-thread
  // pause otherwise disappears into averages over hundreds of replies.
  let phase: "setup" | "boards" | "waves" = "setup";
  let boardHealthMaxMs = 0;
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
          role: "agent",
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
    const workOf = (id: string) => `${under}/work/${id}`;
    const pids = async () => {
      const ids = await Promise.all(
        agents.map(async (id) =>
          Number(await readFile(`${workOf(id)}/pid`, "utf8")),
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
    phase = "boards";
    const preparing = performance.now();
    await rpc("settings.write", {
      tendy: parent.id,
      id: "safety-rules.rules",
      path: [],
      value: [{ tend: { tend: { allow: ["board.describe *"] } } }],
    });
    await Promise.all(
      agents.map(async (id, i) => {
        const token = await readFile(`${workOf(id)}/token`, "utf8");
        const answer = await send("POST", "/v1/rpc/tools.call", token, {
          call: "board.describe",
          input: {
            statements: `root = Stack("stack", [Title("Benchmark garden ${i + 1}")])`,
          },
        });
        if ((answer.body as Answer).kind !== "done")
          throw new Error("Board write failed: " + JSON.stringify(answer.body));
      }),
    );
    const boardMs = performance.now() - preparing;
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
    // Validate the board contents outside the timed loop.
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
      const texts = new Map(
        read.data.descriptions.map((d) => [d.tendy, d.text]),
      );
      for (const [i, id] of agents.entries()) {
        if (!texts.get(id)?.includes(`"Benchmark garden ${i + 1}"`))
          throw new Error("Missing board for " + id);
      }
    } finally {
      stop.abort();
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
