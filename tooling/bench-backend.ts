import "./bun-version-guard";
import { cp, link, mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { cpus, tmpdir } from "node:os";
import { resolve } from "node:path";
import { LISTENING } from "../apps/helper/src/start";
import {
  builtRelease,
  daemonCompile,
  sdkDigest,
  hostTarget,
  planOf,
  PROGRAM,
  RUNTIME,
} from "../apps/pack/src/index";
import { packedHere } from "../apps/daemon/src/machines/placer";
import { relayCommand } from "../apps/daemon/src/phone/relay-here";
import { lines } from "../packages/programs/src/lines";
import { relayListeningIn } from "../packages/protocol/src/relay-here";
import { installUnder } from "../packages/world/src/install";
import { realWorld } from "../packages/world/src/real";
import { MAIN, sender } from "../tests/tracer/daemon";
import { checkReload, RELOAD_CHECK_MS } from "../tests/tracer/check-reload";
import { linkTrial } from "./bench-peer";
import { MIXED_ROLES, processTree, runAgents, WAVES } from "./bench-agents";
import { run as runProgram } from "./toolchain";
import { forward, FRAMES, FRAME_BYTES, WARM_FRAMES } from "./bench-relay";

const repo = resolve(import.meta.dir, "..");
const world = realWorld();
const PROFILE = process.argv[2] === "--profile";
const SAMPLES = PROFILE ? 1 : Number(process.argv[2] ?? 6);
const AGENTS = Number(process.argv[3] ?? 1);
const BOARDS = process.argv.includes("--boards");
const MIXED = BOARDS || process.argv.includes("--mixed");
const COLD = process.argv.includes("--cold");
const WARM_CALLS = 250;
const CALLS = 2000;
const MiB = 1024 ** 2;
const LIMIT_MS = 20_000;
export const build = async (root: string) => {
  const host = hostTarget(process.platform, process.arch);
  if (!host) throw new Error("Build on a supported desktop host");
  const planned = await planOf(world, {
    repo,
    out: root,
    bun: process.execPath,
    dirty: true,
    named: "by-source",
  });
  if (planned.kind === "refused") throw new Error(planned.why);
  const { plan } = planned;
  const packed = await builtRelease(world, {
    ...plan,
    compiles: plan.compiles.filter((c) => c.folder === host.folder),
  });
  if (packed.kind === "refused") throw new Error(packed.why);
  if (packed.failed.length) throw new Error(JSON.stringify(packed.failed));
  const portable = `${plan.at}/${host.folder}/${PROGRAM}`;
  const native = `${plan.at}/native/${PROGRAM}`;
  const code = `${plan.at}/code`;
  const runtime = `${plan.at}/native/${RUNTIME}`;
  await link(portable, runtime);
  const core = `${plan.at}/core/${PROGRAM}`;
  const sdk = await sdkDigest(world.files, code);
  if (sdk.kind === "refused") throw new Error(sdk.why);
  const command = daemonCompile(
    repo,
    process.execPath,
    plan.native.env,
    plan.build,
    sdk.digest,
    plan.commit,
    "native",
    core,
  );
  const compiled = Bun.spawnSync([command.program, ...command.args], {
    cwd: repo,
  });
  if (!compiled.success) throw new Error(compiled.stderr.toString());
  await link(portable, `${plan.at}/core/${RUNTIME}`);
  const portableArchive = packed.manifest.archives[0]!;
  const metadata = ({
    bytes,
    sha256,
  }: {
    bytes: Uint8Array;
    sha256: string;
  }) => ({ ...portableArchive, bytes: bytes.length, sha256 });
  const coreArchive = metadata(
    await packedHere(world.files, core, code, runtime),
  );
  const peer = await packedHere(world.files, native, code, runtime);
  const installed = `${root}/peer`;
  await mkdir(installed);
  const unpack = Bun.spawnSync(["tar", "-xzf", "-", "-C", installed], {
    stdin: peer.bytes,
  });
  if (!unpack.success) throw new Error(unpack.stderr.toString());
  console.log("Daemon executable MiB", {
    portable: Bun.file(portable).size / MiB,
    core: Bun.file(core).size / MiB,
    native: Bun.file(native).size / MiB,
  });
  console.log("Linked archive MiB", {
    portable: packed.manifest.archives[0]!.bytes / MiB,
    core: coreArchive.bytes / MiB,
    native: peer.bytes.length / MiB,
  });
  return {
    portable,
    core,
    native: `${installed}/${PROGRAM}`,
    runtime: `${installed}/${RUNTIME}`,
    installed,
    code,
    build: plan.build,
    archives: {
      portable: portableArchive,
      core: coreArchive,
      native: metadata(peer),
    },
  };
};
export type Build = Awaited<ReturnType<typeof build>>;
type Variant = "portable" | "core" | "native";
type Trial = {
  readyMs: number;
  perSecond: number;
  cpuMs: number;
  peakMiB: number;
  setupMs: number;
  boardMs: number;
  boardHealthMaxMs: number;
  setupHealthMaxMs: number;
  waveHealthMaxMs: number;
  p95Ms: number;
  processes: number;
  treeRssMiB: number;
};
const roleWords = async (under: string) => {
  const send = sender(installUnder(under).socket);
  const app = await readFile(`${under}/credentials/app`, "utf8");
  return async () => {
    const { status, body } = await send("POST", "/v1/rpc/roles.words", app, {
      role: "builder",
    });
    const tools = (body as { tools?: string[] }).tools;
    if (status !== 200 || !tools?.includes("branch.push"))
      throw new Error(JSON.stringify(body));
    return tools;
  };
};
type Service = "linked" | "relay" | "reload" | "agents";

const trial = async (
  root: string,
  b: Build,
  variant: Variant,
  service: Service,
): Promise<Trial> => {
  const home = await mkdtemp(`${root}/run-`);
  const under = `${home}/u`;
  const isRelay = service === "relay";
  const native = variant === "native";
  const source = native ? `${b.installed}/code` : b.code;
  const code = service === "reload" ? `${home}/code` : source;
  if (service === "reload") await cp(source, code, { recursive: true });
  const relay = relayCommand(native ? b.runtime : b.portable, code, 0, null);
  const cmd = isRelay
    ? [relay.program, ...relay.args]
    : [
        b[variant],
        "--under",
        under,
        "--code",
        code,
        ...(service === "agents"
          ? []
          : ["--machine", "bench", "--link-credential-on-input"]),
      ];
  return measure(
    home,
    service,
    cmd,
    isRelay ? Object.fromEntries(relay.env) : {},
  );
};

const measure = async (
  home: string,
  service: Service,
  cmd: string[],
  extra: Record<string, string>,
): Promise<Trial> => {
  const under = `${home}/u`;
  const isRelay = service === "relay";
  const env = {
    PATH: process.env.PATH,
    HOME: home,
    TMPDIR: tmpdir(),
    ...extra,
  };
  const credential = Buffer.from(
    crypto.getRandomValues(new Uint8Array(32)),
  ).toString("hex");
  const start = performance.now();
  const child = Bun.spawn(cmd, {
    cwd: home,
    env,
    stdin: isRelay ? "ignore" : Buffer.from(credential + "\n"),
    stdout: "pipe",
    stderr: "inherit",
  });
  const timer = setTimeout(
    () => child.kill("SIGKILL"),
    service === "agents"
      ? 120_000
      : service === "reload"
        ? LIMIT_MS + RELOAD_CHECK_MS
        : LIMIT_MS,
  );
  try {
    const first = await lines(child.stdout).next();
    const readyMs = performance.now() - start;
    if (first.done) throw new Error(`${service} exited before listening`);
    let perSecond = 0,
      setupMs = 0,
      boardMs = 0,
      boardHealthMaxMs = 0,
      setupHealthMaxMs = 0,
      waveHealthMaxMs = 0,
      p95Ms = 0;
    if (isRelay) {
      const url = relayListeningIn(first.value);
      if (!url) throw new Error(first.value);
      perSecond = await forward(url);
    } else if (service === "agents") {
      if (!first.value.includes(installUnder(under).socket))
        throw new Error(first.value);
      ({
        perSecond,
        setupMs,
        p95Ms,
        setupHealthMaxMs,
        waveHealthMaxMs,
        boardMs,
        boardHealthMaxMs,
      } = await runAgents(home, under, AGENTS, MIXED, BOARDS ? AGENTS : 0));
    } else {
      if (first.value !== LISTENING) throw new Error(first.value);
      const read = await roleWords(under);
      if (service === "reload") await checkReload(`${home}/code`, read);
      else {
        for (let i = 0; i < WARM_CALLS; i++) await read();
        const begin = performance.now();
        for (let i = 0; i < CALLS; i++) await read();
        perSecond = (CALLS * 1000) / (performance.now() - begin);
      }
    }
    const tree =
      service === "agents"
        ? processTree(child.pid)
        : { processes: 0, treeRssMiB: 0 };
    child.kill("SIGTERM");
    if ((await child.exited) !== 0)
      throw new Error(`${service} failed to exit cleanly`);
    const usage = child.resourceUsage()!;
    return {
      ...tree,
      readyMs,
      perSecond,
      setupMs,
      boardMs,
      boardHealthMaxMs,
      setupHealthMaxMs,
      waveHealthMaxMs,
      p95Ms,
      cpuMs: Number(usage.cpuTime.total) / 1000,
      peakMiB: usage.maxRSS / MiB,
    };
  } finally {
    clearTimeout(timer);
    if (child.exitCode === null) {
      child.kill("SIGTERM");
      const force = setTimeout(() => child.kill("SIGKILL"), 6000);
      await child.exited;
      clearTimeout(force);
    }
    await child.exited;
    await rm(home, { force: true, recursive: true });
  }
};
const median = (values: number[]) => {
  const sorted = values.sort((a, b) => a - b);
  return (
    (sorted[Math.floor(sorted.length / 2)]! +
      sorted[Math.floor((sorted.length - 1) / 2)]!) /
    2
  );
};
const run = async () => {
  if (!Number.isSafeInteger(SAMPLES) || SAMPLES < 1)
    throw new Error("Expected a positive number of rounds");
  if (!Number.isSafeInteger(AGENTS) || AGENTS < 1)
    throw new Error("Expected a positive agent count");
  const root = await mkdtemp(`${tmpdir()}/tb-`);
  try {
    if (PROFILE) {
      const profiles = resolve(repo, ".cache/tend/profiles");
      await mkdir(profiles, { recursive: true });
      const file = `agents-${AGENTS}-${Date.now()}.cpuprofile`;
      const home = await mkdtemp(`${root}/run-`);
      const result = await measure(
        home,
        "agents",
        [
          process.execPath,
          "--cpu-prof",
          `--cpu-prof-dir=${profiles}`,
          `--cpu-prof-name=${file}`,
          "--preload",
          resolve(import.meta.dir, "bench-loop.ts"),
          MAIN,
          "--under",
          `${home}/u`,
          "--code",
          repo,
          "--build",
          "tracer",
        ],
        {},
      );
      const path = resolve(profiles, file);
      if (!Bun.file(path).size) throw new Error("CPU profile missing");
      console.log("Source daemon profile", path, result);
      return;
    }
    const b = await build(root);
    // Release the large tar buffers before measuring child processes.
    Bun.gc(true);
    console.log({
      build: b.build,
      bun: Bun.version,
      cpu: cpus()[0]?.model,
      platform: process.platform,
      arch: process.arch,
      SAMPLES,
      WARM_CALLS,
      CALLS,
      FRAME_BYTES,
      WARM_FRAMES,
      FRAMES,
      AGENTS,
      WAVES,
      roles: MIXED ? MIXED_ROLES : ["agent"],
      boards: BOARDS ? AGENTS : 0,
      cold: COLD,
    });
    if (COLD) {
      const order: Variant[] = ["portable", "core", "native"];
      const rows: (Awaited<ReturnType<typeof linkTrial>> & {
        variant: Variant;
        round: number;
      })[] = [];
      for (let i = 0; i < SAMPLES; i++) {
        for (const variant of order) {
          const result = await linkTrial(
            b[variant],
            variant === "native" ? b.installed + "/code" : b.code,
            b.build,
            b.archives[variant],
            MIXED ? AGENTS : 0,
            BOARDS ? AGENTS : 0,
          );
          rows.push({ variant, round: i + 1, ...result });
          console.log("peer", JSON.stringify(rows.at(-1)));
        }
        order.push(order.shift()!);
        if ((i + 1) % 3 === 0) order.reverse();
      }
      console.table(
        order.map((variant) => {
          const trials = rows.filter((one) => one.variant === variant);
          return {
            variant,
            ...Object.fromEntries(
              (
                [
                  "coldMs",
                  "coldHealthMaxMs",
                  "warmMs",
                  "warmHealthMaxMs",
                  "homePeakMiB",
                ] as const
              ).map((key) => [key, median(trials.map((t) => t[key]))]),
            ),
          };
        }),
      );
      return;
    }
    for (const variant of ["portable", "native"] as const) {
      await trial(root, b, variant, "reload");
      console.log(`Role and toolkit reload passed (${variant})`);
    }
    const services: Service[] = MIXED
      ? ["agents"]
      : ["linked", "relay", "agents"];
    for (const service of services) {
      const variants: Variant[] =
        service === "relay"
          ? ["portable", "native"]
          : ["portable", "core", "native"];
      const samples: Record<Variant, Trial[]> = {
        portable: [],
        core: [],
        native: [],
      };
      for (
        let round = service === "agents" ? 0 : -1;
        round < SAMPLES;
        round++
      ) {
        for (const variant of variants) {
          const trialData = await trial(root, b, variant, service);
          if (round >= 0) {
            samples[variant].push(trialData);
            if (service === "agents")
              console.log(round + 1, variant, JSON.stringify(trialData));
          }
        }
        if (round >= 0) {
          variants.push(variants.shift()!);
          // Run all six orders so no daemon always follows the same build.
          if (variants.length === 3 && (round + 1) % 3 === 0)
            variants.reverse();
        }
      }
      console.log(service, JSON.stringify(samples));
      const metrics = Object.keys(samples.native[0]!) as (keyof Trial)[];
      console.table(
        metrics
          .filter((metric) => samples.native[0]![metric] > 0)
          .map((metric) => {
            const value = (variant: Variant) =>
              median(samples[variant].map((item) => item[metric]));
            const portable = value("portable");
            const native = value("native");
            return {
              metric,
              portable,
              ...(service === "relay" ? {} : { core: value("core") }),
              native,
              vsPortablePct: 100 * (native / portable - 1),
              ...(service === "relay"
                ? {}
                : { vsCorePct: 100 * (native / value("core") - 1) }),
            };
          }),
      );
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
};
if (import.meta.main) {
  // bench-cross.ts imports this file, so it cannot be imported from here.
  if (process.argv[2] === "cross")
    process.exitCode = await runProgram([
      ...[process.execPath, "tooling/bench-cross.ts"],
      ...process.argv.slice(3),
    ]);
  else await run();
}
