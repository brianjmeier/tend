import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { standInSsh } from "../packages/pipe/src/stand-in-ssh";
import { lines } from "../packages/programs/src/lines";
import {
  HEALTH_PATH,
  type Answer,
  type MachineLink,
} from "../packages/protocol/src/index";
import { installUnder, programPlace } from "../packages/world/src/install";
import { homeStarted, sender } from "../tests/tracer/daemon";
import { runAgents } from "./bench-agents";
import { type Archive } from "../apps/pack/src/index";

// Only target the two peer daemons this trial installed in its private homes.
const peers = (programs: string[]) => {
  const ps = Bun.spawnSync(["ps", "-ax", "-o", "pid=,command="]);
  if (!ps.success) throw new Error("Cannot check peer processes");
  return ps.stdout
    .toString()
    .split("\n")
    .flatMap((line) => {
      const match = /^\s*(\d+)\s+(.*)$/.exec(line);
      return match &&
        programs.some((program) => match[2]!.startsWith(program + " --under "))
        ? [Number(match[1])]
        : [];
    });
};

export const linkTrial = async (
  program: string,
  code: string,
  build: string,
  archive: Archive,
  count = 0,
  boards = 0,
) => {
  const root = await realpath(await mkdtemp("/tmp/tend-peer-"));
  const under = root + "/u",
    bin = root + "/bin",
    ships = root + "/ships";
  const names = ["coldbox", "warmbox"];
  const programs = names.map(
    (name) => programPlace(root + "/" + name, build).program,
  );
  const cached = `${under}/ships/local/${archive.path}`;
  await Promise.all(
    [bin, ships, root + "/near", ...names.map((n) => root + "/" + n)].map(
      (path) => mkdir(path),
    ),
  );
  await writeFile(
    ships + "/manifest.json",
    JSON.stringify({ build, files: [], archives: [archive], from: null }),
  );
  await writeFile(
    bin + "/ssh",
    standInSsh(
      Object.fromEntries(
        names.map((name) => [
          name + ".invalid",
          `HOME='${root}/${name}' exec /bin/sh -c "$command"`,
        ]),
      ),
    ),
    { mode: 0o700 },
  );
  const daemon = Bun.spawn(
    [program, "--under", under, "--code", code, "--ships", ships],
    {
      env: {
        PATH: bin + ":" + (process.env.PATH ?? "/usr/bin:/bin"),
        HOME: root + "/near",
        TMPDIR: root,
      },
      cwd: root,
      stdin: "ignore",
      stdout: "pipe",
      stderr: "inherit",
    },
  );
  try {
    const socket = installUnder(under).socket;
    const ready = await lines(daemon.stdout).next();
    if (ready.done || !ready.value.includes(socket))
      throw new Error("Home did not start");
    const app = await readFile(under + "/credentials/app", "utf8");
    await homeStarted(socket, app, "local");
    const send = sender(socket);
    const hosts: Record<string, string> = {};
    const link = async (name: string) => {
      hosts[name] = name + ".invalid";
      const start = performance.now();
      let slowest = 0,
        probing = true;
      const probe = async () => {
        while (probing) {
          const t = performance.now();
          if ((await send("GET", HEALTH_PATH, null, null)).status !== 200)
            throw new Error("Home stopped responding");
          slowest = Math.max(slowest, performance.now() - t);
          await Bun.sleep(20);
        }
      };
      const checks = probe().catch((error: unknown) => ({ error }));
      let ms: number;
      try {
        const answer = (
          await send("POST", "/v1/rpc/settings.writeHere", app, {
            id: "machines.linked",
            path: [],
            value: { ...hosts },
          })
        ).body as Answer;
        if (answer.kind !== "done") throw new Error(JSON.stringify(answer));
        for (;;) {
          const current = (
            await send("POST", "/v1/rpc/machines.links", app, {})
          ).body as MachineLink[];
          const peer = current.find((one) => one.machine === name);
          ms = performance.now() - start;
          if (
            peer?.start.kind === "steady" &&
            peer.build === build &&
            peer.link.kind === "connected"
          )
            break;
          if (ms > 60000)
            throw new Error(`Failed to link ${name}: ${JSON.stringify(peer)}`);
          await Bun.sleep(20);
        }
      } finally {
        probing = false;
        await checks;
      }
      const failed = await checks;
      if (failed) throw failed.error;
      const placed = programPlace(root + "/" + name, build);
      if (
        (await readFile(placed.folder + "/placed", "utf8")).trim() !==
        archive.sha256
      )
        throw new Error("Unexpected peer archive");
      return { ms, slowest };
    };
    // A loaded trial starts the cold link concurrently with the first
    // measured wave and keeps all agents alive for the cache-hit check.
    const waves = Promise.withResolvers<void>();
    const load = count
      ? runAgents(root + "/near", under, count, true, boards, () =>
          waves.resolve(),
        )
      : null;
    const [cold, agents] = await Promise.all([
      load ? waves.promise.then(() => link(names[0]!)) : link(names[0]!),
      load,
    ]);
    const first = await stat(cached);
    const warm = await link(names[1]!);
    const next = await stat(cached);
    if (
      first.ino !== next.ino ||
      first.mtimeMs !== next.mtimeMs ||
      next.size !== archive.bytes
    )
      throw new Error("Peer archive was not reused");
    daemon.kill("SIGTERM");
    await daemon.exited;
    return {
      ...(agents
        ? { agents: count, perSecond: agents.perSecond, p95Ms: agents.p95Ms }
        : {}),
      coldMs: cold.ms,
      coldHealthMaxMs: cold.slowest,
      warmMs: warm.ms,
      warmHealthMaxMs: warm.slowest,
      homePeakMiB: daemon.resourceUsage()!.maxRSS / 1024 ** 2,
    };
  } finally {
    if (daemon.exitCode === null) daemon.kill("SIGTERM");
    await daemon.exited;
    for (const pid of peers(programs)) process.kill(pid, "SIGTERM");
    for (let attempt = 0; attempt < 100 && peers(programs).length; attempt++)
      await Bun.sleep(50);
    for (const pid of peers(programs)) process.kill(pid, "SIGKILL");
    await rm(root, { recursive: true, force: true });
  }
};
