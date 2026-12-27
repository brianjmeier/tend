import { dlopen, FFIType } from "bun:ffi";
import {
  accessSync,
  close as closeHandle,
  constants as fileConstants,
  fstat as fstatHandle,
  read as readHandle,
  statSync,
} from "node:fs";
import { promisify } from "node:util";
import {
  chmod,
  link,
  lstat,
  mkdir,
  open,
  readdir,
  readFile,
  readlink,
  realpath,
  rename,
  rm,
  stat,
  statfs,
  symlink,
  unlink,
  type FileHandle,
} from "node:fs/promises";
import {
  availableParallelism,
  constants as systemConstants,
  freemem,
  loadavg,
  totalmem,
  uptime,
} from "node:os";
import { basename, dirname, join, resolve } from "node:path";

import {
  endMarkerOf,
  FileError,
  gauge,
  isLoopback,
  keptErrors,
  mintGroupId,
  outputBeforeMarker,
  sleep,
  REDIRECTS,
  RUN_STOP_GRACE_MS,
  TERMINAL_STOP_GRACE_MS,
  type Timers,
  type Command,
  type Copied,
  type Env,
  type Exit,
  type FileErrorKind,
  type FileKind,
  type Files,
  type RegularRead,
  type Placed,
  type Gauges,
  type Group,
  type GroupId,
  type Http,
  type HttpStreamed,
  type HttpAnswer,
  type HttpRequest,
  type Ids,
  type Input,
  type Locking,
  type Output,
  type Processes,
  type SpawnFault,
  type World,
} from "./index";
import { listing } from "./listing";
import { systemRandom } from "./crypto";
import { systemCryptography } from "./post-quantum";
import { realClock } from "./real-clock";
import { realDatabases } from "./real-database";
import { realLines } from "./real-line";
import { realSockets } from "./real-socket";

type CpuUsage = { readonly user: number; readonly system: number };

type ProcessCpu = {
  readonly cpuUsage: () => CpuUsage;
  readonly threadCpuUsage: (() => CpuUsage) | undefined;
};

const cpuOf = (cpu: ProcessCpu): (() => CpuUsage) => {
  const { threadCpuUsage } = cpu;
  if (threadCpuUsage === undefined) return () => cpu.cpuUsage();
  return () => threadCpuUsage.call(cpu);
};

type ReadsLevel = (
  name: Uint8Array,
  into: Int32Array,
  size: BigUint64Array,
  from: null,
  length: number,
) => number;

let readsLevel: ReadsLevel | null = null;

const readsLevelOf = (): ReadsLevel => {
  if (readsLevel !== null) return readsLevel;
  const loaded = dlopen("/usr/lib/libSystem.B.dylib", {
    sysctlbyname: {
      args: [FFIType.ptr, FFIType.ptr, FFIType.ptr, FFIType.ptr, FFIType.u64],
      returns: FFIType.i32,
    },
  });
  readsLevel = (name, into, size, from, length) =>
    loaded.symbols.sysctlbyname(name, into, size, from, length);
  return readsLevel;
};

const MEMORY_LEVEL = new TextEncoder().encode("kern.memorystatus_level\0");

// macOS counts memory it can take back at once as used, so its own level says what is free.
const macFreeMemory = (): number => {
  const level = new Int32Array(1);
  const size = new BigUint64Array([BigInt(level.byteLength)]);
  if (readsLevelOf()(MEMORY_LEVEL, level, size, null, 0) !== 0)
    throw new Error("macOS did not say how much memory is free");
  return Math.round((totalmem() * level[0]!) / 100);
};

const realGauges = (cpu: ProcessCpu): Gauges => {
  const used = cpuOf(cpu);
  return {
    heapBytes: gauge(() => process.memoryUsage().heapUsed),
    cpuMs: gauge(() => {
      const { user, system } = used();
      return (user + system) / 1_000;
    }),
    load: gauge(() => loadavg()[0]!),
    cores: gauge(availableParallelism),
    memoryBytes: gauge(totalmem),
    memoryFreeBytes: gauge(
      process.platform === "darwin" ? macFreeMemory : freemem,
    ),
  };
};

const realIds: Ids = { mint: () => crypto.randomUUID() };

const textVars = (): Record<string, string> =>
  Object.fromEntries(
    Object.entries(process.env).filter(
      (entry): entry is [string, string] => typeof entry[1] === "string",
    ),
  );

const realEnv: Env = {
  vars: textVars,
  var: (name) => textVars()[name] ?? null,
};

const BOOT_JITTER_S = 5;

const bootOf = (): number => Math.round(Date.now() / 1000 - uptime());

const errorCode = (error: unknown): string =>
  String((error as NodeJS.ErrnoException).code ?? "");

const isPathMissing = (error: unknown): boolean => {
  const code = errorCode(error);
  return code === "ENOENT" || code === "ENOTDIR";
};

const folderGone = (cwd: string): Promise<boolean> =>
  stat(cwd).then((found) => !found.isDirectory(), isPathMissing);

const faultOf = async (cmd: Command, error: unknown): Promise<SpawnFault> => {
  const code = errorCode(error);
  const program = cmd.program;
  if (code === "ENOENT" && (await folderGone(cmd.cwd)))
    return {
      kind: "other",
      why: `the folder ${cmd.cwd} it was to start in does not exist`,
    };
  if (code === "ENOENT") return { kind: "not-found", program };
  if (code === "EACCES") return { kind: "denied", program };
  return { kind: "other", why: `${program}: ${String(error)}` };
};

const pathVarOf = (cmd: Command): string | undefined => {
  let found: string | undefined;
  for (const [name, value] of cmd.env) if (name === "PATH") found = value;
  return found;
};

export type Which = (
  program: string,
  cwd: string,
  path: string | null,
) => string | null;

export const bunWhich: Which = (program, cwd, path) =>
  path === null
    ? Bun.which(program, { cwd })
    : Bun.which(program, { cwd, PATH: path });

type OnPath = (program: string, cwd: string, path: string | null) => boolean;

const runnable = (at: string): boolean => {
  try {
    accessSync(at, fileConstants.X_OK);
    return true;
  } catch {
    return false;
  }
};

export const programsOnPath = (which: Which): OnPath => {
  const found = new Map<string, string>();
  return (program, cwd, path) => {
    const searched = path ?? process.env.PATH ?? "";
    const relative = searched
      .split(":")
      .some((entry) => !entry.startsWith("/"));
    const key = [program, searched, relative ? cwd : ""].join("\0");
    const known = found.get(key);
    if (known !== undefined && runnable(known)) return true;
    const located = which(program, cwd, path);
    if (located === null) found.delete(key);
    else found.set(key, located);
    return located !== null;
  };
};

const preflightSpawn = (cmd: Command, onPath: OnPath): SpawnFault | null => {
  try {
    if (!statSync(cmd.cwd).isDirectory())
      return {
        kind: "other",
        why: `the folder ${cmd.cwd} it was to start in does not exist`,
      };
  } catch (error) {
    if (isPathMissing(error))
      return {
        kind: "other",
        why: `the folder ${cmd.cwd} it was to start in does not exist`,
      };
  }
  const program = cmd.program;
  if (program.includes("/")) {
    const target = resolve(cmd.cwd, program);
    try {
      const info = statSync(target);
      if (info.isDirectory()) return { kind: "denied", program };
      accessSync(target, fileConstants.X_OK);
      return null;
    } catch (error) {
      const code = errorCode(error);
      if (code === "ENOENT" || code === "ENOTDIR")
        return { kind: "not-found", program };
      if (code === "EACCES") return { kind: "denied", program };
      return { kind: "other", why: `${program}: ${String(error)}` };
    }
  }
  return onPath(program, cmd.cwd, pathVarOf(cmd) ?? null)
    ? null
    : { kind: "not-found", program };
};

const faultWords = (fault: SpawnFault): string => {
  if (fault.kind === "not-found") return `${fault.program}: ENOENT`;
  if (fault.kind === "denied") return `${fault.program}: EACCES`;
  return fault.why;
};

const exitOf = (
  code: number | null,
  signal: NodeJS.Signals | number | null,
): Exit => {
  if (code !== null) return { kind: "code", code };
  if (signal !== null)
    return {
      kind: "signal",
      signal:
        typeof signal === "number" ? signal : systemConstants.signals[signal],
    };
  return { kind: "not-started", why: "ended with no code or signal" };
};

const endOf = (child: Bun.Subprocess): Promise<Exit> =>
  child.exited.then(() => exitOf(child.exitCode, child.signalCode));

const errorsOf = (stream: ReadableStream<Uint8Array>): (() => Uint8Array) => {
  let said: Uint8Array = new Uint8Array();
  void (async () => {
    for await (const chunk of stream) said = keptErrors(said, chunk);
  })().catch(() => null);
  return () => said.slice();
};

const inputOf = (sink: Bun.FileSink): Input => {
  let closing: Promise<void> | null = null;
  return {
    write: async (bytes) => {
      if (closing !== null) throw new Error("the program's input is closed");
      sink.write(bytes);
      await sink.flush();
    },
    close: () => {
      closing ??= Promise.resolve()
        .then(() => sink.end())
        .then(
          () => undefined,
          () => undefined,
        );
      return closing;
    },
  };
};

const childEnv = (cmd: Command): Record<string, string> =>
  Object.fromEntries(cmd.env);

const notStarted = (why: string): Output => ({
  exit: { kind: "not-started", why },
  stdout: new Uint8Array(),
  stderr: new Uint8Array(),
});

export const realRun =
  (timers: Timers, onPath: OnPath): Processes["run"] =>
  (cmd, signal) => {
    if (signal !== null && signal.aborted) return Promise.reject(signal.reason);
    const fault = preflightSpawn(cmd, onPath);
    if (fault !== null) return Promise.resolve(notStarted(faultWords(fault)));
    let child: Bun.Subprocess<Uint8Array, "pipe", "pipe">;
    try {
      child = Bun.spawn([cmd.program, ...cmd.args], {
        cwd: cmd.cwd,
        env: childEnv(cmd),
        stdin: cmd.stdin,
        stdout: "pipe",
        stderr: "pipe",
        detached: true,
      });
    } catch (failed) {
      return Promise.resolve(notStarted(`${cmd.program}: ${String(failed)}`));
    }
    const exit = endOf(child);
    const finished = Promise.all([
      exit,
      new Response(child.stdout).bytes(),
      new Response(child.stderr).bytes(),
    ]).then(([ended, out, err]): Output => ({
      exit: ended,
      stdout: out,
      stderr: err,
    }));
    if (signal === null) return finished;
    return new Promise<Output>((resolve, reject) => {
      const aborted = (): void => {
        const pid = child.pid;
        signalled(pid, "SIGTERM");
        void goneWithin(pid, exit, timers, RUN_STOP_GRACE_MS).then((gone) => {
          if (!gone) signalled(pid, "SIGKILL");
        });
        reject(signal.reason);
      };
      signal.addEventListener("abort", aborted, { once: true });
      void finished.then((output) => {
        signal.removeEventListener("abort", aborted);
        resolve(output);
      });
    });
  };

const signalGroup = (pgid: number): boolean => {
  if (!Number.isSafeInteger(pgid) || pgid <= 1) return false;
  try {
    process.kill(-pgid, "SIGKILL");
    return true;
  } catch {
    return false;
  }
};

const TERMINAL_LEADER = [
  "trap : INT QUIT TERM TSTP",
  "ended=$1",
  "shift",
  '"$@"',
  "status=$?",
  "trap '' HUP INT QUIT TERM TSTP",
  "printf '%s' \"$ended\"",
  "while read -r _; do :; done",
  'exit "$status"',
].join("\n");

const signalled = (pgid: number, signal: NodeJS.Signals): void => {
  try {
    process.kill(-pgid, signal);
  } catch {
    return;
  }
};

const GROUP_LOOKED_AT_MS = 50;

const groupGone = (pgid: number): boolean => {
  try {
    process.kill(-pgid, 0);
    return false;
  } catch {
    return true;
  }
};

const goneWithin = async (
  pgid: number,
  leader: Promise<unknown>,
  timers: Timers,
  ms: number,
): Promise<boolean> => {
  const over = new AbortController();
  const spent = sleep(timers, ms, over.signal).then(
    () => true,
    () => true,
  );
  let late = await Promise.race([spent, leader.then(() => false)]);
  while (!late && !groupGone(pgid))
    late = await Promise.race([
      spent,
      sleep(timers, GROUP_LOOKED_AT_MS, over.signal).then(
        () => false,
        () => false,
      ),
    ]);
  over.abort();
  return !late;
};

export const realTerminal =
  (timers: Timers, mint: () => string): Processes["terminal"] =>
  async (cmd, size, heard) => {
    if (typeof Bun.Terminal !== "function")
      return {
        kind: "other",
        why: "a terminal needs Bun 1.3.5 or newer on the daemon",
      };
    const marker = endMarkerOf(mint());
    const scan = outputBeforeMarker(marker);
    let ended = false;
    const finish = (): void => {
      if (ended) return;
      ended = true;
      heard.end();
    };
    const child = Bun.spawn(
      [
        "/bin/sh",
        "-c",
        TERMINAL_LEADER,
        "tend-terminal",
        marker,
        cmd.program,
        ...cmd.args,
      ],
      {
        cwd: cmd.cwd,
        env: childEnv(cmd),
        terminal: {
          rows: size.rows,
          cols: size.cols,
          data: (terminal, bytes) => {
            if (ended) return;
            const scanned = scan(bytes);
            if (scanned.data.length > 0) heard.data(scanned.data);
            if (!scanned.ended) return;
            terminal.close();
            finish();
          },
          exit: finish,
        },
      },
    );
    const terminal = child.terminal!;
    let stopping: Promise<void> | null = null;
    const ladder = async (): Promise<void> => {
      ended = true;
      terminal.close();
      signalled(child.pid, "SIGTERM");
      if (
        !(await goneWithin(
          child.pid,
          child.exited,
          timers,
          TERMINAL_STOP_GRACE_MS,
        ))
      )
        signalled(child.pid, "SIGKILL");
      await child.exited;
    };
    return {
      kind: "started",
      terminal: {
        write: (bytes) =>
          !terminal.closed && terminal.write(bytes) === bytes.length,
        resize: (next) => {
          if (terminal.closed) return false;
          terminal.resize(next.cols, next.rows);
          return true;
        },
        stop: () => {
          stopping ??= ladder();
          return stopping;
        },
      },
    };
  };

export const realProcesses = (boot: number, which: Which): Processes => {
  const onPath = programsOnPath(which);
  const groupOf = (child: Bun.Subprocess): Group => {
    const exit = endOf(child);
    return {
      id: mintGroupId(child.pid, boot),
      wait: () => exit,
      kill: () => {
        signalGroup(child.pid);
        return exit;
      },
    };
  };
  const started = async <T>(
    cmd: Command,
    spawned: (at: string[]) => T,
  ): Promise<T | SpawnFault> => {
    const fault = preflightSpawn(cmd, onPath);
    if (fault !== null) return fault;
    try {
      return spawned([cmd.program, ...cmd.args]);
    } catch (failed) {
      return faultOf(cmd, failed);
    }
  };
  return {
    run: realRun(realClock, onPath),
    group: (cmd) =>
      started(cmd, (at) => {
        const child = Bun.spawn(at, {
          cwd: cmd.cwd,
          env: childEnv(cmd),
          stdio: ["ignore", "ignore", "ignore"],
          detached: true,
        });
        return { kind: "started", group: groupOf(child) };
      }),
    pipe: (cmd) =>
      started(cmd, (at) => {
        const child = Bun.spawn(at, {
          cwd: cmd.cwd,
          env: childEnv(cmd),
          stdin: "pipe",
          stdout: "pipe",
          stderr: "pipe",
          detached: true,
        });
        return {
          kind: "started",
          piped: {
            group: groupOf(child),
            input: inputOf(child.stdin),
            output: child.stdout,
            errors: errorsOf(child.stderr),
          },
        };
      }),
    terminal: realTerminal(realClock, () => crypto.randomUUID()),
    kill: (id: GroupId) =>
      Math.abs(id.boot - boot) <= BOOT_JITTER_S && signalGroup(id.pgid),
  };
};

const kindOfError = (error: unknown): FileErrorKind => {
  const code = errorCode(error);
  if (code === "ENOENT") return "missing";
  if (code === "EEXIST") return "exists";
  return "other";
};

const io = async <T>(path: string, work: () => Promise<T>): Promise<T> => {
  try {
    return await work();
  } catch (error) {
    if (error instanceof FileError) throw error;
    throw new FileError(kindOfError(error), path, String(error));
  }
};

type Access = "shared" | "owner" | "program";

type Flush = "flushed" | "unflushed";

const MODES: Record<Access, number> = {
  shared: 0o666,
  owner: 0o600,
  program: 0o755,
};

const COPY_PIECE = 1024 * 1024;

const ALONG = fileConstants.O_RDONLY | fileConstants.O_NOFOLLOW;

const ALONG_FOLDER = ALONG | fileConstants.O_DIRECTORY;

const AT_LAST = ALONG | fileConstants.O_NONBLOCK;

const AT_CWD = process.platform === "darwin" ? -2 : -100;

type OpenAt = (folder: number, name: string, flags: number) => number;

let openAt: OpenAt | null = null;

const openAtOf = (): OpenAt => {
  if (openAt !== null) return openAt;
  const library =
    process.platform === "darwin" ? "/usr/lib/libSystem.B.dylib" : "libc.so.6";
  const loaded = dlopen(library, {
    openat: {
      args: [FFIType.i32, FFIType.ptr, FFIType.i32],
      returns: FFIType.i32,
    },
  });
  const found: OpenAt = (folder, name, flags) =>
    loaded.symbols.openat(folder, Buffer.from(`${name}\0`), flags);
  openAt = found;
  return found;
};

const whatStands = async (
  path: string,
): Promise<"missing" | "link" | "special"> => {
  try {
    return (await lstat(path)).isSymbolicLink() ? "link" : "special";
  } catch (error) {
    if (errorCode(error) === "ENOENT") return "missing";
    throw error;
  }
};

const closed = (fd: number): Promise<void> =>
  new Promise((resolve) => closeHandle(fd, () => resolve()));

const openedAlong = async (
  path: string,
): Promise<number | "missing" | "link" | "special"> => {
  if (path.includes("\0") || !path.startsWith("/")) return "missing";
  const parts = path.split("/").filter((part) => part !== "");
  const at = openAtOf();
  let folder = at(AT_CWD, "/", ALONG_FOLDER);
  let reached = "";
  for (const [index, part] of parts.entries()) {
    const last = index === parts.length - 1;
    const next = at(folder, part, last ? AT_LAST : ALONG_FOLDER);
    await closed(folder);
    reached = `${reached}/${part}`;
    if (next < 0) return whatStands(reached);
    folder = next;
  }
  return folder;
};

const statOf = promisify(fstatHandle);

const readOf = promisify(readHandle);

const readRegular = async (
  path: string,
  most: number,
): Promise<RegularRead> => {
  const fd = await openedAlong(path);
  if (typeof fd !== "number") return { kind: fd };
  try {
    const facts = await statOf(fd);
    if (!facts.isFile()) return { kind: "special" };
    if (facts.nlink !== 1) return { kind: "named twice" };
    if (facts.size > most) return { kind: "over", size: facts.size };
    const buffer = new Uint8Array(most + 1);
    let at = 0;
    for (;;) {
      const { bytesRead } = await readOf(
        fd,
        buffer,
        at,
        buffer.length - at,
        at,
      );
      if (bytesRead === 0) break;
      at += bytesRead;
      if (at > most) return { kind: "over", size: at };
    }
    return { kind: "read", bytes: buffer.slice(0, at) };
  } finally {
    await closed(fd);
  }
};

const LOCK_EX = 2;
const LOCK_NB = 4;

type Flock = (fd: number, operation: number) => number;

let flock: Flock | null = null;

const flockOf = (): Flock => {
  if (flock !== null) return flock;
  const library =
    process.platform === "darwin" ? "/usr/lib/libSystem.B.dylib" : "libc.so.6";
  const loaded = dlopen(library, {
    flock: { args: [FFIType.i32, FFIType.i32], returns: FFIType.i32 },
  });
  const found: Flock = (fd, operation) => loaded.symbols.flock(fd, operation);
  flock = found;
  return found;
};

export const exchangeDirectories = (one: string, two: string): Promise<void> =>
  io(one, async () => exchangePaths(one, two));

const exchangePaths = (one: string, two: string): void => {
  if (one.includes("\0") || two.includes("\0"))
    throw new FileError("other", one, "NUL in exchange path");
  const a = Buffer.from(one + "\0");
  const b = Buffer.from(two + "\0");
  const { i32, ptr, u32 } = FFIType;
  const refuse = () =>
    new FileError("other", one, `cannot atomically exchange with ${two}`);
  if (process.platform === "linux") {
    const atFdcwd = -100;
    const renameExchange = 2;
    const libc = dlopen("libc.so.6", {
      renameat2: { args: [i32, ptr, i32, ptr, u32], returns: i32 },
    });
    try {
      if (libc.symbols.renameat2(atFdcwd, a, atFdcwd, b, renameExchange) !== 0)
        throw refuse();
    } finally {
      libc.close();
    }
    return;
  }
  if (process.platform !== "darwin") throw refuse();
  const renameSwap = 2;
  const libc = dlopen("/usr/lib/libSystem.B.dylib", {
    renamex_np: { args: [ptr, ptr, u32], returns: i32 },
  });
  try {
    if (libc.symbols.renamex_np(a, b, renameSwap) !== 0) throw refuse();
  } finally {
    libc.close();
  }
};

const resolved = async (path: string): Promise<string> => {
  let at = path.startsWith("/") ? "/" : await realpath(".");
  for (const part of path
    .split("/")
    .filter((piece) => piece !== "" && piece !== ".")) {
    if (part !== "..") at = await realpath(join(at, part));
    else if ((await stat(at)).isDirectory()) at = dirname(at);
    else throw new FileError("other", path, `${at} is not a folder`);
  }
  return at;
};

const locked = new Set<FileHandle>();

const flushFolder = async (folder: string): Promise<void> => {
  const handle = await open(folder, "r");
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
};

const realFiles = (): Files => {
  let written = 0;
  const draftOf = (path: string): string => {
    written += 1;
    return join(
      dirname(path),
      `.${basename(path)}.${process.pid}.${written}.tmp`,
    );
  };
  const write = (
    path: string,
    bytes: Uint8Array,
    access: Access,
    flush: Flush,
  ): Promise<void> =>
    io(path, async () => {
      const folder = dirname(path);
      await mkdir(folder, { recursive: true });
      if (access === "owner") await chmod(folder, 0o700);
      const draft = draftOf(path);
      try {
        const file = await open(draft, "wx", MODES[access]);
        try {
          await file.writeFile(bytes);
          if (flush === "flushed") await file.datasync();
        } finally {
          await file.close();
        }
        await rename(draft, path);
      } catch (error) {
        await rm(draft, { force: true });
        throw error;
      }
    });

  const kind = (path: string): Promise<FileKind> =>
    io(path, async () => {
      try {
        const found = await lstat(path);
        if (found.isSymbolicLink())
          return { kind: "symlink", to: await readlink(path) };
        if (found.isDirectory()) return { kind: "folder" };
        if (found.isFile()) return { kind: "file" };
        return { kind: "other" };
      } catch (error) {
        if (isPathMissing(error)) return { kind: "missing" };
        throw error;
      }
    });

  const copyPrivate = (
    from: string,
    to: string,
    most: number,
  ): Promise<Copied> =>
    io(from, async () => {
      const source = await open(from, "r");
      try {
        await mkdir(dirname(to), { recursive: true, mode: 0o700 });
        const draft = draftOf(to);
        const target = await open(draft, "wx", MODES.owner);
        const piece = new Uint8Array(COPY_PIECE);
        let copied = 0;
        let over = false;
        try {
          let read = (await source.read(piece, 0, COPY_PIECE, null)).bytesRead;
          while (read > 0 && !over) {
            copied += read;
            over = copied > most;
            if (!over) await target.write(piece, 0, read);
            read = over
              ? 0
              : (await source.read(piece, 0, COPY_PIECE, null)).bytesRead;
          }
        } finally {
          await target.close();
        }
        if (over) {
          await rm(draft, { force: true });
          return { kind: "over", most };
        }
        await rename(draft, to);
        return { kind: "copied", bytes: copied };
      } finally {
        await source.close();
      }
    });

  const placeNew = (from: string, to: string): Promise<Placed> =>
    io(from, async () => {
      try {
        await link(from, to);
      } catch (error) {
        if (errorCode(error) === "EEXIST") return { kind: "taken" };
        throw error;
      }
      await unlink(from);
      return { kind: "placed" };
    });

  return {
    read: (path) => io(path, async () => new Uint8Array(await readFile(path))),
    readRegular: (path, most) => io(path, () => readRegular(path, most)),
    readRange: (path, offset, length) =>
      io(path, async () => {
        const file = await open(path, "r");
        try {
          const buffer = new Uint8Array(length);
          const { bytesRead } = await file.read(buffer, 0, length, offset);
          return buffer.slice(0, bytesRead);
        } finally {
          await file.close();
        }
      }),
    copyPrivate,
    placeNew,
    writeAtomic: (path, bytes) => write(path, bytes, "shared", "unflushed"),
    writePrivate: (path, bytes) => write(path, bytes, "owner", "unflushed"),
    writeDurable: (path, bytes) => write(path, bytes, "owner", "flushed"),
    flushFolder: (path) => io(path, () => flushFolder(path)),
    appendPrivate: (path, bytes) =>
      io(path, async () => {
        await mkdir(dirname(path), { recursive: true, mode: 0o700 });
        const file = await open(
          path,
          fileConstants.O_WRONLY |
            fileConstants.O_APPEND |
            fileConstants.O_CREAT,
          0o600,
        );
        try {
          await file.writeFile(bytes);
          await file.datasync();
        } finally {
          await file.close();
        }
      }),
    writeProgram: (path, bytes) => write(path, bytes, "program", "unflushed"),
    isProgram: (path) =>
      io(path, async () => {
        const found = await stat(path);
        return found.isFile() && (found.mode & 0o111) !== 0;
      }),
    createDirAll: (path) =>
      io(path, async () => {
        await mkdir(path, { recursive: true });
      }),
    symlink: (original, link) =>
      io(link, async () => {
        await mkdir(dirname(link), { recursive: true });
        await symlink(original, link);
      }),
    list: listing((path, regularFiles) =>
      io(path, async () => {
        if (regularFiles === undefined)
          return (await readdir(path)).sort().map((name) => `${path}/${name}`);
        const entries = await readdir(path, { withFileTypes: true });
        return entries
          .map((entry) => {
            const full = `${path}/${entry.name}`;
            if (entry.isFile()) regularFiles.add(full);
            return full;
          })
          .sort();
      }),
    ),
    rename: (from, to) => io(from, () => rename(from, to)),
    remove: (path) =>
      io(path, async () => {
        const found = await kind(path);
        if (found.kind === "folder")
          await rm(path, { recursive: true, force: true });
        // Something else can have removed it since.
        else if (found.kind !== "missing") await rm(path, { force: true });
      }),
    kind,
    stamp: (path) =>
      io(path, async () => {
        try {
          const found = await stat(path, { bigint: true });
          return found.isFile()
            ? `${found.dev}:${found.ino}:${found.size}:${found.mtimeNs}`
            : null;
        } catch (error) {
          if (isPathMissing(error)) return null;
          throw error;
        }
      }),
    size: (path) =>
      io(path, async () => {
        try {
          const found = await stat(path);
          return found.isFile() ? found.size : null;
        } catch (error) {
          if (isPathMissing(error)) return null;
          throw error;
        }
      }),
    free: (path) =>
      io(path, async () => {
        const facts = await statfs(path);
        return facts.bavail * facts.bsize;
      }),
    capacity: (path) =>
      io(path, async () => {
        const facts = await statfs(path);
        return facts.blocks * facts.bsize;
      }),
    isSymlink: async (path) => (await kind(path)).kind === "symlink",
    canonicalize: (path) => io(path, () => resolved(path)),
    lock: (path, holder): Promise<Locking> =>
      io(path, async () => {
        await mkdir(dirname(path), { recursive: true, mode: 0o700 });
        const file = await open(
          path,
          fileConstants.O_RDWR | fileConstants.O_CREAT,
          0o600,
        );
        if (flockOf()(file.fd, LOCK_EX | LOCK_NB) !== 0) {
          const by = new TextDecoder().decode(await file.readFile());
          await file.close();
          return { kind: "held", by };
        }
        const name = new TextEncoder().encode(holder);
        await file.truncate(0);
        await file.write(name, 0, name.length, 0);
        locked.add(file);
        return {
          kind: "locked",
          lock: {
            release: async () => {
              if (locked.delete(file)) await file.close();
            },
          },
        };
      }),
  };
};

const UNREACHABLE = new Set([
  "ConnectionRefused",
  "ECONNREFUSED",
  "ENOENT",
  "FailedToOpenSocket",
  "UnableToConnect",
  "ENOTFOUND",
  "EHOSTUNREACH",
  "ENETUNREACH",
]);

const REDIRECTS_AT_MOST = 20;

const CREDENTIALS: ReadonlySet<string> = new Set([
  "authorization",
  "cookie",
  "host",
  "proxy-authorization",
]);

const redirected = (request: HttpRequest, answer: Response): HttpRequest => {
  const from = new URL(request.url);
  const to = new URL(answer.headers.get("location")!, from);
  if (to.protocol !== "http:" && to.protocol !== "https:")
    throw new Error(`${request.url} redirects to ${to.protocol}`);
  const bare =
    answer.status === 303 || (answer.status < 303 && request.method === "POST");
  return {
    ...request,
    url: to.href,
    ...(bare ? { method: "GET", body: new Uint8Array() } : {}),
    headers: request.headers.filter(([name]) => {
      const lower = name.toLowerCase();
      if (bare && lower.startsWith("content-")) return false;
      return from.origin === to.origin || !CREDENTIALS.has(lower);
    }),
  };
};

const fetched = async (
  request: HttpRequest,
  signal: AbortSignal | null,
  hops: number,
): Promise<Response> => {
  const here = isLoopback(request.url);
  // Bun keeps the first request's proxy choice for every redirect it follows.
  const byHand =
    here && request.socket === null && request.redirects === "follow";
  const response = await fetch(request.url, {
    method: request.method,
    redirect: request.redirects === "follow" && !byHand ? "follow" : "manual",
    headers: request.headers.map(([name, value]): [string, string] => [
      name,
      value,
    ]),
    ...(request.body.length > 0 ? { body: new Uint8Array(request.body) } : {}),
    ...(signal === null ? {} : { signal }),
    ...(request.socket === null ? {} : { unix: request.socket }),
    // A proxy would answer for this computer, or look for the address on its own.
    ...(here ? { proxy: false } : {}),
  });
  if (
    !byHand ||
    !REDIRECTS.has(response.status) ||
    !response.headers.has("location")
  )
    return response;
  await response.body?.cancel();
  if (hops === REDIRECTS_AT_MOST)
    throw new Error(`${request.url} redirects too many times`);
  return fetched(redirected(request, response), signal, hops + 1);
};

const failed = (
  error: unknown,
  signal: AbortSignal | null,
): Exclude<HttpAnswer, { readonly kind: "response" }> => {
  if (signal !== null && signal.aborted) throw signal.reason;
  const why = String(error);
  if (UNREACHABLE.has(errorCode(error))) return { kind: "unreachable", why };
  return { kind: "broken", why };
};

const streamed = async (
  request: HttpRequest,
  signal: AbortSignal | null,
): Promise<HttpStreamed> => {
  if (signal !== null && signal.aborted) throw signal.reason;
  try {
    const response = await fetched(request, signal, 0);
    return {
      kind: "response",
      status: response.status,
      headers: [...response.headers.entries()],
      body: response.body ?? new Blob().stream(),
    };
  } catch (error) {
    return failed(error, signal);
  }
};

const realHttp: Http = {
  stream: streamed,
  send: async (request, signal): Promise<HttpAnswer> => {
    const answer = await streamed(request, signal);
    if (answer.kind !== "response") return answer;
    try {
      return { ...answer, body: await new Response(answer.body).bytes() };
    } catch (error) {
      return failed(error, signal);
    }
  },
};

/** Without this, Bun joins the browser a person has open. */
export const OWN_BROWSER =
  process.platform === "darwin"
    ? "webkit"
    : ({ type: "chrome", url: false } as const);

type Browser = new (options: {
  width: number;
  height: number;
  backend: typeof OWN_BROWSER;
}) => import("./index").WebView;

export const realWorld = (): World => ({
  openWebView: (width, height) =>
    new (Bun as typeof Bun & { WebView: Browser }).WebView({
      width,
      height,
      backend: OWN_BROWSER,
    }),
  program: process.execPath,
  clock: realClock,
  gauges: realGauges(process),
  ids: realIds,
  random: systemRandom,
  crypto: systemCryptography,
  env: realEnv,
  processes: realProcesses(bootOf(), bunWhich),
  files: realFiles(),
  databases: realDatabases,
  http: realHttp,
  sockets: realSockets(),
  lines: realLines,
});
