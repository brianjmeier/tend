import {
  command,
  mintGroupId,
  MINUTE,
  sleep,
  spawnFaultWords,
  struct,
  text,
  whole,
  type Command,
  type DriverContext,
  type ResourceDriver,
} from "tend";
import {
  MIB,
  memoryMbFrom,
  readRssBytes,
  scopedCommand,
} from "./process-memory";

export type ServerSpec = { readonly name: string };

export type ServerConnect = {
  readonly name: string;
  readonly port: number;
  readonly url: string;
};

export type ServerBuilt = {
  readonly pgid: number;
  readonly boot: number;
  readonly port: number;
  readonly pidFile: string;
};

export const SERVER_COMMAND = "servers.command";
export const SERVER_READY_PATH = "servers.readyPath";
export const SERVER_MEMORY = "servers.maxMemoryMb";
export const SERVER_BLOCKS = 32;
const BASE_PORT = 14_000;
const READY_WAIT_MS = 30_000;
const POLL_MS = 250;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const specDecoder = struct<ServerSpec>({ name: text });
const connectDecoder = struct<ServerConnect>({
  name: text,
  port: whole,
  url: text,
});
const builtDecoder = struct<ServerBuilt>({
  pgid: whole,
  boot: whole,
  port: whole,
  pidFile: text,
});

const settingText = (ctx: DriverContext, id: string): string => {
  const setting = ctx.tend.setting(id, text);
  return setting.kind === "value" ? setting.value.trim() : "";
};

const httpReady = async (ctx: DriverContext, url: string): Promise<boolean> => {
  const answer = await ctx.world.http
    .send(
      {
        method: "GET",
        url,
        socket: null,
        headers: [],
        body: new Uint8Array(),
        redirects: "follow",
      },
      ctx.signal,
    )
    .catch(() => null);
  return answer !== null && answer.kind === "response" && answer.status < 500;
};

const launchAndWait = async (
  ctx: DriverContext,
  cmd: Command,
  pidFile: string,
  checkUrl: string,
  port: number,
): Promise<
  | { readonly kind: "ready"; readonly pgid: number; readonly boot: number }
  | { readonly kind: "exited"; readonly why: string }
  | { readonly kind: "failed"; readonly why: string }
> => {
  const spawned = await ctx.world.processes.group(cmd);
  if (spawned.kind !== "started")
    return { kind: "failed", why: spawnFaultWords(spawned) };

  const group = spawned.group;
  await ctx.world.files.writeAtomic(
    pidFile,
    encoder.encode(`${group.id.pgid}@${group.id.boot}`),
  );

  let exited = false;
  void group.wait().then(() => {
    exited = true;
  });

  const deadline = ctx.world.clock.now() + READY_WAIT_MS;
  await Promise.resolve();
  while (!ctx.signal.aborted && !exited && ctx.world.clock.now() <= deadline) {
    if ((await httpReady(ctx, checkUrl)) && !exited) {
      return { kind: "ready", pgid: group.id.pgid, boot: group.id.boot };
    }
    if (exited) break;
    await sleep(ctx.world.clock, POLL_MS, ctx.signal).catch(() => undefined);
  }

  await group.kill().catch(() => undefined);
  await ctx.world.files.remove(pidFile).catch(() => undefined);
  if (exited)
    return {
      kind: "exited",
      why: `server on port ${port} exited before becoming ready`,
    };
  return {
    kind: "failed",
    why: `server did not answer on ${checkUrl} within ${READY_WAIT_MS / 1000} s`,
  };
};

export const serverDriver: ResourceDriver<
  ServerSpec,
  ServerConnect,
  ServerBuilt
> = {
  label: { singular: "server", plural: "servers", group: "Servers" },
  blocks: SERVER_BLOCKS,
  idlePolicy: "release",
  defaultMaxRunning: 4,
  defaultIdleLimitMs: 30 * MINUTE,
  sweepGraceMs: 2 * MINUTE,
  specDecoder,
  connectDecoder,
  builtDecoder,

  inspect: async (ctx, entry, spec) => {
    const cmd = settingText(ctx, SERVER_COMMAND);
    if (cmd === "") {
      return {
        kind: "refused",
        why: `${SERVER_COMMAND} is not set: configure the start command (e.g. "bun run dev --port {{port}}") in settings`,
      };
    }
    if (entry?.worktree === null || entry?.worktree === undefined) {
      return {
        kind: "refused",
        why: "a dev server runs in the Tendy's worktree, and this Tendy has no worktree on this machine",
      };
    }
    return { kind: "ok", wanted: `${spec.name}:${cmd}:${entry.worktree}` };
  },

  bringUp: async (ctx, lease, block) => {
    const template = settingText(ctx, SERVER_COMMAND);
    if (template === "")
      return {
        kind: "failed",
        why: `${SERVER_COMMAND} is empty`,
        resume: false,
      };
    const entry =
      ctx.tend.roster().entries.find((one) => one.id === lease.tendy) ?? null;
    const cwd = entry?.worktree ?? lease.workdir;
    const port = BASE_PORT + block;
    const expanded = template
      .replaceAll("{{port}}", String(port))
      .replaceAll("{{workdir}}", cwd);
    await ctx.world.files.createDirAll(lease.workdir);

    const direct: Command = {
      ...command("sh", ["-c", expanded], cwd),
      env: [["PORT", String(port)] as const],
    };
    const wrapped = await scopedCommand(
      ctx,
      direct,
      memoryMbFrom(ctx, SERVER_MEMORY),
    );
    const pidFile = `${lease.workdir}/group.txt`;
    const readyPath = settingText(ctx, SERVER_READY_PATH) || "/";
    const url = `http://127.0.0.1:${port}`;
    const checkUrl = `${url}${readyPath.startsWith("/") ? readyPath : `/${readyPath}`}`;

    let launched = await launchAndWait(ctx, wrapped, pidFile, checkUrl, port);
    if (wrapped !== direct && launched.kind !== "ready") {
      launched = await launchAndWait(ctx, direct, pidFile, checkUrl, port);
    }

    if (launched.kind === "ready") {
      return {
        kind: "ready",
        connect: { name: lease.spec.name, port, url },
        built: { pgid: launched.pgid, boot: launched.boot, port, pidFile },
        envFile: null,
      };
    }
    if (launched.kind === "exited")
      return { kind: "port-busy", why: launched.why };
    return { kind: "failed", why: launched.why, resume: false };
  },

  verify: async (ctx, _lease, connect) => {
    const readyPath = settingText(ctx, SERVER_READY_PATH) || "/";
    const checkUrl = `${connect.url}${readyPath.startsWith("/") ? readyPath : `/${readyPath}`}`;
    if (await httpReady(ctx, checkUrl)) return { kind: "serving" };
    return {
      kind: "missing",
      why: `server at ${connect.url} is no longer answering`,
    };
  },

  probe: async (ctx, lease, connect) => {
    const readyPath = settingText(ctx, SERVER_READY_PATH) || "/";
    const checkUrl = `${connect.url}${readyPath.startsWith("/") ? readyPath : `/${readyPath}`}`;
    const up = await httpReady(ctx, checkUrl);
    const rssBytes =
      lease.built === null ? null : await readRssBytes(ctx, lease.built.pgid);
    return { activeCount: up ? 1 : 0, rssBytes };
  },

  remove: async (ctx, lease) => {
    if (lease.built !== null) {
      ctx.world.processes.kill(mintGroupId(lease.built.pgid, lease.built.boot));
      await ctx.world.files.remove(lease.built.pidFile).catch(() => undefined);
    }
    await ctx.world.files.remove(lease.workdir).catch(() => undefined);
  },

  listLive: async (ctx) => {
    if (ctx.tend.folder.kind !== "folder") return [];
    const entries = await ctx.world.files
      .list(ctx.tend.folder.path)
      .catch(() => [] as string[]);
    const live: string[] = [];
    for (const dir of entries) {
      const pidFile = `${dir}/group.txt`;
      if ((await ctx.world.files.kind(pidFile)).kind === "file") {
        live.push(dir.slice(ctx.tend.folder.path.length + 1));
      }
    }
    return live;
  },

  ownerKeyOf: (lease) => lease.tendy,

  sweepOrphan: async (ctx, orphanId) => {
    if (ctx.tend.folder.kind !== "folder") return;
    const dir = `${ctx.tend.folder.path}/${orphanId}`;
    const pidFile = `${dir}/group.txt`;
    const raw = await ctx.world.files.read(pidFile).catch(() => null);
    if (raw !== null) {
      const [pgidStr, bootStr] = decoder.decode(raw).trim().split("@");
      const pgid = Number.parseInt(pgidStr ?? "", 10);
      const boot = Number.parseInt(bootStr ?? "", 10);
      if (Number.isFinite(pgid) && Number.isFinite(boot) && pgid > 0) {
        ctx.world.processes.kill(mintGroupId(pgid, boot));
      }
    }
    await ctx.world.files.remove(dir).catch(() => undefined);
  },

  describeSpec: (spec) => spec.name || "dev server",

  addressOf: (connect) => `127.0.0.1:${connect.port}`,

  maxMemoryBytes: (ctx) => memoryMbFrom(ctx, SERVER_MEMORY) * MIB,

  readyWords: (_lease, connect) =>
    `Your dev server (${connect.name}) is ready at ${connect.url} (port ${connect.port}). Give it back with servers.release when done.`,
};
