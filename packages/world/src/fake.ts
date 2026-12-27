import {
  REDIRECTS,
  FileError,
  pathOf as servedPathOf,
  KILLED,
  gauge,
  groupIdText,
  mintGroupId,
  type Clock,
  type Command,
  type Cryptography,
  type Env,
  type Exit,
  type FileKind,
  type Files,
  type Gauges,
  type Group,
  type Heard,
  type Terminal,
  type TerminalSize,
  type GroupId,
  type Http,
  type HttpStreamed,
  type HttpAnswer,
  type HttpRequest,
  type Input,
  type Accepting,
  type Dialed,
  type Locking,
  type Method,
  type Output,
  type Processes,
  type Random,
  type Serve,
  type Served,
  type Sockets,
  type Wire,
  type World,
  type LineDialed,
  type LineHeard,
  type Lines,
  type StoppableLines,
  keptErrors,
  nameOf,
} from "./index";
import { listing } from "./listing";
import { memDatabases } from "./fake-database";
import { delayOf, manualClock, type ManualClock } from "./manual-clock";
import { cryptographyOf } from "./post-quantum";
import { seqIds } from "./seq-ids";

export { manualClock, seqIds, type ManualClock };

export const FAKE_START = 1_767_603_600_000;

export type Resting = Clock & {
  world(world: World): World;
  counted<A extends readonly unknown[], R>(
    name: string,
    call: (...args: A) => Promise<R>,
  ): (...args: A) => Promise<R>;
  rest(): Promise<void>;
  unanswered(): readonly string[];
  passes(spanMs: number): Promise<void>;
  until<T>(
    spanMs: number,
    look: () => Promise<T>,
    holds: (seen: T) => boolean,
  ): Promise<T>;
};

type Due = { readonly at: number; readonly handle: unknown };

type Flow = { unread: number; reading: "open" | "ended" };

type Flows = { readonly incoming: Flow; readonly outgoing: Flow };

const commandWords = (cmd: Command): string =>
  [cmd.program, ...cmd.args].join(" ");

const loopTurned = (): Promise<void> =>
  new Promise((resolve) => {
    setImmediate(resolve);
  });

export const resting = (
  clock: Clock,
  move: (ms: number) => void,
  stepMs: number,
): Resting => {
  const open = new Map<number, string>();
  const armed = new Map<number, Due>();
  const quiet: (() => void)[] = [];
  const flows = new Set<Flow>();
  const dialing = new Map<string, Flows[]>();
  let stirs = 0;
  let order = 0;
  const unread = (): number =>
    [...flows].reduce((sum, flow) => sum + flow.unread, 0);
  const idle = (): boolean => open.size === 0 && unread() === 0;
  const stirred = (): void => {
    stirs += 1;
    if (idle()) for (const wake of quiet.splice(0)) wake();
  };
  const opened = (name: string): (() => void) => {
    order += 1;
    const id = order;
    open.set(id, name);
    stirred();
    return () => {
      open.delete(id);
      stirred();
    };
  };
  const count = async <R>(name: string, work: () => Promise<R>): Promise<R> => {
    const answered = opened(name);
    try {
      return await work();
    } finally {
      answered();
    }
  };
  const running = async <S>(
    name: string,
    start: () => Promise<S>,
    ending: (started: S) => Promise<unknown> | null,
  ): Promise<S> => {
    const answered = opened(name);
    try {
      const started = await start();
      const ends = ending(started);
      if (ends === null) answered();
      else void ends.then(answered, answered);
      return started;
    } catch (error) {
      answered();
      throw error;
    }
  };
  const flowOf = (): Flow => {
    const flow: Flow = { unread: 0, reading: "open" };
    flows.add(flow);
    return flow;
  };
  const elsewhere = (): Flows => ({
    incoming: { unread: 0, reading: "open" },
    outgoing: { unread: 0, reading: "open" },
  });
  const wireOf = (
    wire: Wire,
    { incoming: arriving, outgoing: leaving }: Flows,
    unheard: () => void,
  ): Wire => {
    const reader = wire.incoming.getReader();
    const drop = (): void => {
      if (arriving.reading === "ended") return;
      arriving.reading = "ended";
      arriving.unread = 0;
      flows.delete(arriving);
      stirred();
    };
    const incoming = new ReadableStream<Uint8Array>(
      {
        pull: async (controller) => {
          const read = await reader.read();
          if (read.done) {
            drop();
            controller.close();
            return;
          }
          arriving.unread = Math.max(0, arriving.unread - read.value.length);
          stirred();
          controller.enqueue(read.value);
        },
        cancel: (reason) => {
          drop();
          return reader.cancel(reason);
        },
      },
      { highWaterMark: 0 },
    );
    const write = async (bytes: Uint8Array): Promise<boolean> => {
      if (leaving.reading === "ended") return wire.write(bytes);
      leaving.unread += bytes.length;
      const sent = await wire.write(bytes).catch((error: unknown) => {
        leaving.unread = Math.max(0, leaving.unread - bytes.length);
        stirred();
        throw error;
      });
      if (!sent) {
        leaving.unread = Math.max(0, leaving.unread - bytes.length);
        unheard();
      }
      stirred();
      return sent;
    };
    return { incoming, write, end: () => count("wire.end", () => wire.end()) };
  };
  const processesOf = (processes: Processes): Processes => ({
    run: (cmd, signal) =>
      count(`processes.run ${commandWords(cmd)}`, () =>
        processes.run(cmd, signal),
      ),
    group: (cmd) =>
      running(
        `processes.group ${commandWords(cmd)}`,
        () => processes.group(cmd),
        (started) => (started.kind === "started" ? started.group.wait() : null),
      ),
    pipe: (cmd) =>
      running(
        `processes.pipe ${commandWords(cmd)}`,
        () => processes.pipe(cmd),
        (started) =>
          started.kind === "started" ? started.piped.group.wait() : null,
      ),
    terminal: (cmd, size, heard) => {
      const ended = Promise.withResolvers<void>();
      const told: Heard = {
        data: (bytes) => heard.data(bytes),
        end: () => {
          ended.resolve();
          heard.end();
        },
      };
      return running(
        `processes.terminal ${commandWords(cmd)}`,
        () => processes.terminal(cmd, size, told),
        (started) => (started.kind === "started" ? ended.promise : null),
      );
    },
    kill: (id) => processes.kill(id),
  });
  const filesOf = (files: Files): Files => ({
    read: (path) => count(`files.read ${path}`, () => files.read(path)),
    readRegular: (path, most) =>
      count(`files.readRegular ${path}`, () => files.readRegular(path, most)),
    readRange: (path, offset, length) =>
      count(`files.readRange ${path}`, () =>
        files.readRange(path, offset, length),
      ),
    copyPrivate: (from, to, most) =>
      count(`files.copyPrivate ${from} ${to}`, () =>
        files.copyPrivate(from, to, most),
      ),
    placeNew: (from, to) =>
      count(`files.placeNew ${from} ${to}`, () => files.placeNew(from, to)),
    writeAtomic: (path, bytes) =>
      count(`files.writeAtomic ${path}`, () => files.writeAtomic(path, bytes)),
    writePrivate: (path, bytes) =>
      count(`files.writePrivate ${path}`, () =>
        files.writePrivate(path, bytes),
      ),
    writeDurable: (path, bytes) =>
      count(`files.writeDurable ${path}`, () =>
        files.writeDurable(path, bytes),
      ),
    flushFolder: (path) =>
      count(`files.flushFolder ${path}`, () => files.flushFolder(path)),
    appendPrivate: (path, bytes) =>
      count(`files.appendPrivate ${path}`, () =>
        files.appendPrivate(path, bytes),
      ),
    writeProgram: (path, bytes) =>
      count(`files.writeProgram ${path}`, () =>
        files.writeProgram(path, bytes),
      ),
    isProgram: (path) =>
      count(`files.isProgram ${path}`, () => files.isProgram(path)),
    createDirAll: (path) =>
      count(`files.createDirAll ${path}`, () => files.createDirAll(path)),
    symlink: (original, link) =>
      count(`files.symlink ${original} ${link}`, () =>
        files.symlink(original, link),
      ),
    list: (path) => count(`files.list ${path}`, () => files.list(path)),
    rename: (from, to) =>
      count(`files.rename ${from} ${to}`, () => files.rename(from, to)),
    remove: (path) => count(`files.remove ${path}`, () => files.remove(path)),
    kind: (path) => count(`files.kind ${path}`, () => files.kind(path)),
    stamp: (path) => count(`files.stamp ${path}`, () => files.stamp(path)),
    size: (path) => count(`files.size ${path}`, () => files.size(path)),
    free: (path) => count(`files.free ${path}`, () => files.free(path)),
    capacity: (path) =>
      count(`files.capacity ${path}`, () => files.capacity(path)),
    isSymlink: (path) =>
      count(`files.isSymlink ${path}`, () => files.isSymlink(path)),
    canonicalize: (path) =>
      count(`files.canonicalize ${path}`, () => files.canonicalize(path)),
    lock: (path, holder) =>
      count(`files.lock ${path}`, () => files.lock(path, holder)),
  });
  const cryptoOf = (crypto: Cryptography): Cryptography => ({
    mint: (use) => count("crypto.mint", () => crypto.mint(use)),
    encapsulate: (publicKey) =>
      count("crypto.encapsulate", () => crypto.encapsulate(publicKey)),
    decapsulate: (secret, cipherText) =>
      count("crypto.decapsulate", () => crypto.decapsulate(secret, cipherText)),
    sign: (secret, message) =>
      count("crypto.sign", () => crypto.sign(secret, message)),
    verify: (publicKey, message, signature) =>
      count("crypto.verify", () =>
        crypto.verify(publicKey, message, signature),
      ),
    digest: (bytes) => count("crypto.digest", () => crypto.digest(bytes)),
    derive: (secret, salt, info, length) =>
      count("crypto.derive", () => crypto.derive(secret, salt, info, length)),
    sealer: (key) => count("crypto.sealer", () => crypto.sealer(key)),
    nonce: (length) => count("crypto.nonce", () => crypto.nonce(length)),
    cpaceShare: (generator) =>
      count("crypto.cpaceShare", () => crypto.cpaceShare(generator)),
    cpaceMeet: (secret, theirs) =>
      count("crypto.cpaceMeet", () => crypto.cpaceMeet(secret, theirs)),
  });
  const socketsOf = (sockets: Sockets): Sockets => ({
    listen: (socket, serve) =>
      count(`sockets.listen ${socket}`, () => sockets.listen(socket, serve)),
    accept: (socket) =>
      count(`sockets.accept ${socket}`, async (): Promise<Accepting> => {
        const accepting = await sockets.accept(socket);
        if (accepting.kind !== "accepting") return accepting;
        const arrived = new TransformStream<Wire, Wire>(
          {
            transform: (wire, onward) =>
              onward.enqueue(
                wireOf(
                  wire,
                  dialing.get(socket)?.shift() ?? elsewhere(),
                  () => {},
                ),
              ),
          },
          undefined,
          { highWaterMark: Infinity },
        );
        return {
          kind: "accepting",
          wires: accepting.wires.pipeThrough(arrived),
          close: () => accepting.close(),
        };
      }),
    dial: (socket) =>
      count(`sockets.dial ${socket}`, async (): Promise<Dialed> => {
        const near: Flows = { incoming: flowOf(), outgoing: flowOf() };
        const far: Flows = { incoming: near.outgoing, outgoing: near.incoming };
        dialing.set(socket, [...(dialing.get(socket) ?? []), far]);
        const unqueued = (): void => {
          dialing.set(
            socket,
            (dialing.get(socket) ?? []).filter((one) => one !== far),
          );
        };
        const withdrawn = (): void => {
          unqueued();
          flows.delete(near.incoming);
          flows.delete(near.outgoing);
        };
        const dialed = await sockets.dial(socket).catch((error: unknown) => {
          withdrawn();
          throw error;
        });
        if (dialed.kind === "dialed")
          return { kind: "dialed", wire: wireOf(dialed.wire, near, unqueued) };
        withdrawn();
        return dialed;
      }),
  });
  const tracked: Clock = {
    now: () => clock.now(),
    monotonic: () => clock.monotonic(),
    zone: () => clock.zone(),
    setTimeout: (callback, delayMs) => {
      order += 1;
      const id = order;
      const handle = clock.setTimeout(() => {
        armed.delete(id);
        stirred();
        callback();
      }, delayMs);
      armed.set(id, { at: clock.now() + delayOf(delayMs), handle });
      stirred();
      return id;
    },
    clearTimeout: (handle) => {
      if (typeof handle !== "number") return;
      const due = armed.get(handle);
      if (due === undefined) return;
      armed.delete(handle);
      clock.clearTimeout(due.handle);
      stirred();
    },
  };
  const soonest = (): number | null => {
    let found: number | null = null;
    for (const due of armed.values())
      if (found === null || due.at < found) found = due.at;
    return found;
  };
  const movedTo = (at: number): void => move(Math.max(0, at - clock.now()));
  const stepped = (due: number, end: number): void =>
    movedTo(Math.min(end, Math.max(due, clock.now() + stepMs)));
  const quietened = (): Promise<void> =>
    idle()
      ? Promise.resolve()
      : new Promise<void>((wake) => {
          quiet.push(wake);
        });
  const rest = async (): Promise<void> => {
    let still = false;
    while (!still) {
      await quietened();
      const before = stirs;
      await loopTurned();
      await loopTurned();
      still = stirs === before && idle();
    }
  };
  return {
    ...tracked,
    world: (world) => ({
      ...world,
      clock: tracked,
      crypto: cryptoOf(world.crypto),
      processes: processesOf(world.processes),
      files: filesOf(world.files),
      http: {
        send: (request, signal) =>
          count(`http.send ${request.method} ${request.url}`, () =>
            world.http.send(request, signal),
          ),
        stream: (request, signal) =>
          count(`http.stream ${request.method} ${request.url}`, () =>
            world.http.stream(request, signal),
          ),
      },
      sockets: socketsOf(world.sockets),
      lines: {
        dial: (url, heard) =>
          count(`lines.dial ${url}`, () => world.lines.dial(url, heard)),
      },
    }),
    counted:
      (name, call) =>
      (...args) =>
        count(name, () => call(...args)),
    rest,
    unanswered: () => {
      const bytes = unread();
      return [
        ...open.values(),
        ...(bytes === 0
          ? []
          : [`${bytes} bytes written to a wire and not yet read`]),
      ];
    },
    passes: async (spanMs) => {
      const end = clock.now() + spanMs;
      await rest();
      let due = soonest();
      while (due !== null && due <= end && clock.now() < end) {
        stepped(due, end);
        await rest();
        due = soonest();
      }
      movedTo(end);
      await rest();
    },
    until: async (spanMs, look, holds) => {
      const end = clock.now() + spanMs;
      await rest();
      let seen = await look();
      let due = soonest();
      while (!holds(seen) && due !== null && due <= end) {
        stepped(due, end);
        await rest();
        seen = await look();
        due = soonest();
      }
      if (!holds(seen))
        throw new Error(
          `nothing more was due within ${spanMs / 1000} s of bench time while waiting for ${holds}, and the last look saw ${JSON.stringify(seen)}`,
        );
      return seen;
    },
  };
};

export type Reading =
  | { readonly kind: "reads"; readonly value: number }
  | { readonly kind: "fails"; readonly why: string };

export type FakeGauges = Gauges & {
  heap(reading: Reading): void;
  cpu(reading: Reading): void;
  heapReads(): number;
};

const readingOf = (reading: Reading): number => {
  if (reading.kind === "fails") throw new Error(reading.why);
  return reading.value;
};

export const fakeGauges = (): FakeGauges => {
  let heap: Reading = { kind: "reads", value: 0 };
  let cpu: Reading = { kind: "reads", value: 0 };
  let heapReads = 0;
  const heapBytes = gauge(() => {
    heapReads += 1;
    return readingOf(heap);
  });
  return {
    heapBytes,
    cpuMs: gauge(() => readingOf(cpu)),
    load: () => 1,
    cores: () => 8,
    memoryBytes: () => 32 * 2 ** 30,
    memoryFreeBytes: () => 16 * 2 ** 30,
    heap: (reading) => {
      heap = reading;
    },
    cpu: (reading) => {
      cpu = reading;
    },
    heapReads: () => heapReads,
  };
};

const WORD = (1n << 64n) - 1n;
const GAMMA = 0x9e3779b97f4a7c15n;

export const seededRandom = (seed: bigint): Random => {
  let state = seed & WORD;
  const step = (): bigint => {
    state = (state + GAMMA) & WORD;
    let z = state;
    z = ((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n) & WORD;
    z = ((z ^ (z >> 27n)) * 0x94d049bb133111ebn) & WORD;
    return z ^ (z >> 31n);
  };
  return {
    fill: (bytes) => {
      for (let at = 0; at < bytes.length; at += 8) {
        let word = step();
        for (let byte = at; byte < Math.min(at + 8, bytes.length); byte += 1) {
          bytes[byte] = Number(word & 0xffn);
          word >>= 8n;
        }
      }
    },
  };
};

export type FakeEnv = Env & {
  set(name: string, value: string): void;
};

export const fakeEnv = (): FakeEnv => {
  const vars = new Map<string, string>();
  return {
    set: (name, value) => {
      vars.set(name, value);
    },
    vars: () => Object.fromEntries(vars),
    var: (name) => vars.get(name) ?? null,
  };
};

export type Script =
  | { readonly kind: "ends"; readonly output: Output }
  | { readonly kind: "answers"; readonly to: (cmd: Command) => Output }
  | { readonly kind: "runs" };

export type PipedProgram = {
  readonly group: GroupId;
  readonly sent: ReadableStream<Uint8Array>;
  readonly says: Input;
  readonly errors: Input;
};

export type FakeTerminal = {
  readonly command: Command;
  readonly sizes: readonly TerminalSize[];
  readonly written: readonly Uint8Array[];
  readonly stops: number;
  readonly ended: boolean;
  say(bytes: Uint8Array): void;
  exit(): void;
};

export type FakeProcesses = Processes & {
  script(program: string, script: Script): void;
  scriptArgs(program: string, args: readonly string[], script: Script): void;
  scriptOnce(program: string, args: readonly string[], script: Script): void;
  ran(): Command[];
  live(): GroupId[];
  end(id: GroupId, exit: Exit): void;
  reboot(): void;
  piped(): Promise<PipedProgram>;
  terminals(): readonly FakeTerminal[];
};

const asTerminalPrints = (bytes: Uint8Array): Uint8Array =>
  new TextEncoder().encode(
    new TextDecoder().decode(bytes).replaceAll("\n", "\r\n"),
  );

const fakeTerminal = (
  cmd: Command,
  size: TerminalSize,
  heard: Heard,
): { readonly shown: FakeTerminal; readonly terminal: Terminal } => {
  const sizes: TerminalSize[] = [size];
  const written: Uint8Array[] = [];
  let stops = 0;
  let ended = false;
  const exit = (): void => {
    if (ended) return;
    ended = true;
    heard.end();
  };
  const shown: FakeTerminal = {
    command: cmd,
    get sizes() {
      return [...sizes];
    },
    get written() {
      return [...written];
    },
    get stops() {
      return stops;
    },
    get ended() {
      return ended;
    },
    say: (bytes) => {
      if (!ended) heard.data(bytes.slice());
    },
    exit,
  };
  const terminal: Terminal = {
    write: (bytes) => {
      if (ended) return false;
      written.push(bytes.slice());
      return true;
    },
    resize: (next) => {
      if (ended) return false;
      sizes.push(next);
      return true;
    },
    stop: async () => {
      stops += 1;
      ended = true;
    },
  };
  return { shown, terminal };
};

type Scripted<S = Script> = {
  readonly program: string;
  readonly args: readonly string[];
  readonly script: S;
};
type Settled = Exclude<Script, { readonly kind: "answers" }>;
type GroupState = {
  readonly id: GroupId;
  exit: Exit | null;
  readonly waiters: ((exit: Exit) => void)[];
};

const keyOf = (program: string, args: readonly string[]): string =>
  JSON.stringify([program, args]);
const startsWith = (
  args: readonly string[],
  start: readonly string[],
): boolean => start.every((arg, at) => args[at] === arg);
const killed: Exit = { kind: "signal", signal: KILLED };

const memoryPipe = (): {
  readonly end: Input;
  readonly stream: ReadableStream<Uint8Array>;
} => {
  let controller: ReadableStreamDefaultController<Uint8Array> | null = null;
  let closed = false;
  const stream = new ReadableStream<Uint8Array>({
    start: (opened) => {
      controller = opened;
    },
    cancel: () => {
      closed = true;
    },
  });
  const end: Input = {
    write: async (bytes) => {
      if (closed) throw new Error("the pipe is closed");
      controller?.enqueue(bytes.slice());
    },
    close: async () => {
      if (closed) return;
      closed = true;
      controller?.close();
    },
  };
  return { end, stream };
};

export const fakeProcesses = (): FakeProcesses => {
  const scripts = new Map<string, Scripted>();
  const once: Scripted[] = [];
  const ran: Command[] = [];
  const held = new Map<string, ((output: Output) => void)[]>();
  const groups = new Map<string, GroupState>();
  const waitingPiped: PipedProgram[] = [];
  const takers: ((program: PipedProgram) => void)[] = [];
  const opened: FakeTerminal[] = [];
  let nextGroup = 0;
  let boot = 0;

  const scriptFor = (cmd: Command): Scripted<Settled> | null => {
    const found = foundFor(cmd);
    if (found === null) return null;
    const { script } = found;
    return {
      ...found,
      script:
        script.kind === "answers"
          ? { kind: "ends", output: script.to(cmd) }
          : script,
    };
  };

  const foundFor = (cmd: Command): Scripted | null => {
    const first = once.findIndex(
      (scripted) =>
        scripted.program === cmd.program && startsWith(cmd.args, scripted.args),
    );
    if (first >= 0) return once.splice(first, 1)[0]!;
    let found: Scripted | null = null;
    for (const scripted of scripts.values()) {
      const fits =
        scripted.program === cmd.program && startsWith(cmd.args, scripted.args);
      if (fits && (found === null || scripted.args.length > found.args.length))
        found = scripted;
    }
    return found;
  };

  const finish = (id: GroupId, exit: Exit): boolean => {
    const group = groups.get(groupIdText(id));
    if (group === undefined || group.exit !== null) return false;
    group.exit = exit;
    for (const waiter of group.waiters.splice(0)) waiter(exit);
    return true;
  };

  const groupOf = (state: GroupState): Group => {
    const wait = (): Promise<Exit> => {
      if (state.exit !== null) return Promise.resolve(state.exit);
      return new Promise((resolve) => {
        state.waiters.push(resolve);
      });
    };
    return {
      id: state.id,
      wait,
      kill: () => {
        finish(state.id, killed);
        return wait();
      },
    };
  };

  const start = (
    cmd: Command,
  ):
    | {
        readonly kind: "started";
        readonly group: Group;
        readonly script: Settled;
      }
    | { readonly kind: "not-found"; readonly program: string } => {
    const scripted = scriptFor(cmd);
    ran.push(cmd);
    if (scripted === null) return { kind: "not-found", program: cmd.program };
    nextGroup += 1;
    const id = mintGroupId(nextGroup, boot);
    const state: GroupState = {
      id,
      exit:
        scripted.script.kind === "ends" ? scripted.script.output.exit : null,
      waiters: [],
    };
    groups.set(groupIdText(id), state);
    return { kind: "started", group: groupOf(state), script: scripted.script };
  };

  const hand = (program: PipedProgram): void => {
    const taker = takers.shift();
    if (taker === undefined) waitingPiped.push(program);
    else taker(program);
  };

  const live = (): GroupId[] =>
    [...groups.values()]
      .filter((group) => group.exit === null)
      .map((group) => group.id);

  return {
    script: (program, script) => {
      scripts.set(keyOf(program, []), { program, args: [], script });
    },
    scriptArgs: (program, args, script) => {
      const key = keyOf(program, args);
      if (script.kind === "ends") {
        for (const run of held.get(key) ?? []) run(script.output);
        held.delete(key);
      }
      scripts.set(key, { program, args: [...args], script });
    },
    scriptOnce: (program, args, script) => {
      once.push({ program, args: [...args], script });
    },
    ran: () => [...ran],
    live,
    end: (id, exit) => {
      finish(id, exit);
    },
    reboot: () => {
      for (const id of live()) finish(id, killed);
      boot += 1;
      nextGroup = 0;
    },
    piped: () => {
      const waiting = waitingPiped.shift();
      if (waiting !== undefined) return Promise.resolve(waiting);
      return new Promise((resolve) => {
        takers.push(resolve);
      });
    },
    run: (cmd, signal) => {
      if (signal !== null && signal.aborted)
        return Promise.reject(signal.reason);
      const scripted = scriptFor(cmd);
      ran.push(cmd);
      if (scripted === null) {
        return Promise.resolve({
          exit: { kind: "not-started", why: `no program at ${cmd.program}` },
          stdout: new Uint8Array(),
          stderr: new Uint8Array(),
        });
      }
      if (scripted.script.kind === "ends")
        return Promise.resolve(scripted.script.output);
      const key = keyOf(scripted.program, scripted.args);
      return new Promise<Output>((resolve, reject) => {
        const runs = held.get(key) ?? [];
        held.set(key, runs);
        const ended = (output: Output): void => {
          signal?.removeEventListener("abort", aborted);
          resolve(output);
        };
        const aborted = (): void => {
          const at = runs.indexOf(ended);
          if (at >= 0) runs.splice(at, 1);
          reject(signal?.reason);
        };
        runs.push(ended);
        signal?.addEventListener("abort", aborted, { once: true });
      });
    },
    group: async (cmd) => {
      const started = start(cmd);
      if (started.kind !== "started") return started;
      return { kind: "started", group: started.group };
    },
    pipe: async (cmd) => {
      const started = start(cmd);
      if (started.kind !== "started") return started;
      const input = memoryPipe();
      const says = memoryPipe();
      let said: Uint8Array = new Uint8Array();
      const errors: Input = {
        write: async (bytes) => {
          said = keptErrors(said, bytes);
        },
        close: async () => {},
      };
      if (started.script.kind === "ends") {
        await says.end.write(started.script.output.stdout);
        await says.end.close();
        await errors.write(started.script.output.stderr);
      } else {
        let over = false;
        void started.group.wait().then(() => {
          over = true;
          return says.end.close();
        });
        const printed: Input = {
          write: async (bytes) => {
            if (!over) await says.end.write(bytes);
          },
          close: () => says.end.close(),
        };
        hand({
          group: started.group.id,
          sent: input.stream,
          says: printed,
          errors,
        });
      }
      return {
        kind: "started",
        piped: {
          group: started.group,
          input: input.end,
          output: says.stream,
          errors: () => said.slice(),
        },
      };
    },
    terminal: async (cmd, size, heard) => {
      const scripted = scriptFor(cmd);
      ran.push(cmd);
      if (scripted === null) return { kind: "not-found", program: cmd.program };
      const made = fakeTerminal(cmd, size, heard);
      opened.push(made.shown);
      if (scripted.script.kind === "ends") {
        made.shown.say(asTerminalPrints(scripted.script.output.stdout));
        made.shown.exit();
      }
      return { kind: "started", terminal: made.terminal };
    },
    terminals: () => [...opened],
    kill: (id) => finish(id, killed),
  };
};

type Entry =
  | { readonly kind: "file"; readonly bytes: Uint8Array }
  | { readonly kind: "program"; readonly bytes: Uint8Array }
  | { readonly kind: "folder" }
  | { readonly kind: "link"; readonly to: string };

export type MemFiles = Files & {
  exchange(one: string, two: string): Promise<void>;
  dropLocks(): void;
  link(original: string, link: string): void;
  spare(bytes: number): void;
  cut(): void;
  peek(path: string): Uint8Array | null;
  place(path: string, bytes: Uint8Array): void;
};

export const MEM_FREE_BYTES = 64 * 1024 * 1024 * 1024;

const MEM_CAPACITY_BYTES = 10 * MEM_FREE_BYTES;

const MOST_LINKS = 40;

const hasBytes = (
  entry: Entry | undefined,
): entry is Extract<Entry, { readonly bytes: Uint8Array }> =>
  entry !== undefined && (entry.kind === "file" || entry.kind === "program");

const partsOf = (path: string): string[] =>
  path.split("/").filter((part) => part !== "");
const pathOf = (parts: readonly string[]): string => `/${parts.join("/")}`;
const parentOf = (path: string): string =>
  path.slice(0, Math.max(path.lastIndexOf("/"), 1));
const within = (path: string, folder: string): boolean =>
  path === folder || path.startsWith(folder === "/" ? "/" : `${folder}/`);

export const memFiles = (): MemFiles => {
  const entries = new Map<string, Entry>();
  let held = new Map<string, string>();
  const unflushed = new Set<string>();
  const unlisted = new Set<string>();
  const writes = new WeakMap<Entry, number>();
  let stamped = 0;
  let spared = MEM_FREE_BYTES;

  const isFolder = (parts: readonly string[]): boolean =>
    parts.length === 0 || entries.get(pathOf(parts))?.kind === "folder";

  const reach = (path: string, whole: boolean): string => {
    const left = partsOf(path).reverse();
    let at: string[] = [];
    let links = 0;
    while (left.length > 0) {
      const part = left.pop() ?? ".";
      if (part === "..") {
        if (isFolder(at)) at.pop();
        else at.push(part);
      } else if (part !== ".") {
        at.push(part);
        const entry = entries.get(pathOf(at));
        if (entry?.kind === "link" && (whole || left.length > 0)) {
          links += 1;
          if (links > MOST_LINKS)
            throw new FileError(
              "other",
              path,
              "passes through too many symlinks",
            );
          at.pop();
          if (entry.to.startsWith("/")) at = [];
          left.push(...partsOf(entry.to).reverse());
        }
      }
    }
    return pathOf(at);
  };

  const put = (path: string, entry: Entry): void => {
    const at = reach(path, false);
    const parts = partsOf(at);
    for (let depth = 1; depth < parts.length; depth += 1) {
      const folder = pathOf(parts.slice(0, depth));
      const there = entries.get(folder);
      if (there === undefined) entries.set(folder, { kind: "folder" });
      else if (hasBytes(there))
        throw new FileError("other", folder, "is a file");
    }
    const there = at === "/" ? ({ kind: "folder" } as const) : entries.get(at);
    if (there?.kind === "folder" && entry.kind === "folder") return;
    if (
      there !== undefined &&
      (entry.kind === "folder" || entry.kind === "link")
    )
      throw new FileError("exists", path, "is there already");
    if (there?.kind === "folder")
      throw new FileError("other", path, "is a folder");
    entries.set(at, entry);
  };

  const written = (path: string, entry: Entry, flushed: boolean): void => {
    const made = !entries.has(reach(path, false));
    put(path, entry);
    const at = reach(path, false);
    if (made) unlisted.add(at);
    if (flushed) unflushed.delete(at);
    else unflushed.add(at);
  };

  const missing = (path: string): FileError =>
    new FileError("missing", path, "does not exist");

  const files: MemFiles = {
    dropLocks: () => {
      held = new Map();
    },
    link: (original, link) => {
      put(link, { kind: "link", to: original });
    },
    spare: (bytes) => {
      spared = bytes;
    },
    peek: (path) => {
      const entry = entries.get(reach(path, true));
      return hasBytes(entry) ? entry.bytes : null;
    },
    place: (path, bytes) => {
      written(path, { kind: "file", bytes }, true);
    },
    cut: () => {
      for (const at of unflushed) {
        const entry = entries.get(at);
        if (hasBytes(entry))
          entries.set(at, { kind: entry.kind, bytes: new Uint8Array() });
      }
      unflushed.clear();
      for (const at of unlisted) entries.delete(at);
      unlisted.clear();
    },
    read: async (path) => {
      const entry = entries.get(reach(path, true));
      if (entry === undefined) throw missing(path);
      if (hasBytes(entry)) return entry.bytes.slice();
      throw new FileError("other", path, "is a folder");
    },
    readRange: async (path, offset, length) =>
      (await files.read(path)).slice(offset, offset + length),
    readRegular: async (path, most) => {
      const parts = partsOf(path);
      const linkAlong = parts
        .slice(0, -1)
        .some(
          (_, at) =>
            entries.get(pathOf(parts.slice(0, at + 1)))?.kind === "link",
        );
      if (linkAlong) return { kind: "link" };
      const entry = entries.get(reach(path, false));
      if (entry === undefined) return { kind: "missing" };
      if (entry.kind === "link") return { kind: "link" };
      if (!hasBytes(entry)) return { kind: "special" };
      if (entry.bytes.length > most)
        return { kind: "over", size: entry.bytes.length };
      return { kind: "read", bytes: entry.bytes.slice() };
    },
    copyPrivate: async (from, to, most) => {
      const bytes = await files.read(from);
      if (bytes.length > most) return { kind: "over", most };
      written(to, { kind: "file", bytes }, false);
      return { kind: "copied", bytes: bytes.length };
    },
    placeNew: async (from, to) => {
      if (!entries.has(reach(from, false))) throw missing(from);
      if ((await files.kind(to)).kind !== "missing") return { kind: "taken" };
      await files.rename(from, to);
      return { kind: "placed" };
    },
    writeAtomic: async (path, bytes) => {
      written(path, { kind: "file", bytes: bytes.slice() }, false);
    },
    writePrivate: async (path, bytes) => {
      written(path, { kind: "file", bytes: bytes.slice() }, false);
    },
    writeDurable: async (path, bytes) => {
      written(path, { kind: "file", bytes: bytes.slice() }, true);
    },
    flushFolder: async (path) => {
      const at = reach(path, true);
      if (!isFolder(partsOf(at))) throw missing(path);
      for (const key of [...unlisted]) {
        if (parentOf(key) === at) unlisted.delete(key);
      }
    },
    appendPrivate: async (path, bytes) => {
      const there = entries.get(reach(path, true));
      const before = hasBytes(there) ? there.bytes : new Uint8Array();
      const joined = new Uint8Array(before.length + bytes.length);
      joined.set(before);
      joined.set(bytes, before.length);
      written(path, { kind: "file", bytes: joined }, true);
    },
    writeProgram: async (path, bytes) => {
      written(path, { kind: "program", bytes: bytes.slice() }, false);
    },
    isProgram: async (path) => {
      const entry = entries.get(reach(path, true));
      if (entry === undefined) throw missing(path);
      return entry.kind === "program";
    },
    createDirAll: async (path) => {
      put(path, { kind: "folder" });
    },
    symlink: async (original, link) => {
      put(link, { kind: "link", to: original });
    },
    list: listing(async (path, regularFiles) => {
      const at = reach(path, true);
      if (!isFolder(partsOf(at))) {
        if (entries.has(at)) throw new FileError("other", path, "is a file");
        throw missing(path);
      }
      return [...entries.keys()]
        .filter((key) => key !== "/" && parentOf(key) === at)
        .map((key) => {
          const full = `${path}/${nameOf(key)}`;
          if (regularFiles && hasBytes(entries.get(key)))
            regularFiles.add(full);
          return full;
        })
        .sort();
    }),
    exchange: async (one, two) => {
      const a = reach(one, false);
      const b = reach(two, false);
      if (!entries.has(a)) throw missing(one);
      if (!entries.has(b)) throw missing(two);
      if (within(a, b) || within(b, a))
        throw new FileError("other", one, "overlapping exchange paths");
      const moved = (path: string) => {
        if (within(path, a)) return b + path.slice(a.length);
        if (within(path, b)) return a + path.slice(b.length);
        return path;
      };
      const all = [...entries];
      entries.clear();
      for (const [path, entry] of all) entries.set(moved(path), entry);
      for (const marks of [unflushed, unlisted]) {
        const changed = [...marks].map(moved);
        marks.clear();
        for (const path of changed) marks.add(path);
      }
    },
    rename: async (from, to) => {
      const source = reach(from, false);
      const target = reach(to, false);
      if (!entries.has(source)) throw missing(from);
      if (!isFolder(partsOf(parentOf(target)))) throw missing(parentOf(target));
      const moving = [...entries.entries()].filter(([key]) =>
        within(key, source),
      );
      for (const [key] of moving) entries.delete(key);
      for (const [key, entry] of moving)
        entries.set(`${target}${key.slice(source.length)}`, entry);
      for (const marks of [unflushed, unlisted]) {
        const marked = [...marks].filter((key) => within(key, source));
        for (const key of [...marks]) {
          if (within(key, source) || within(key, target)) marks.delete(key);
        }
        for (const key of marked)
          marks.add(`${target}${key.slice(source.length)}`);
      }
    },
    remove: async (path) => {
      const at = reach(path, false);
      for (const key of [...entries.keys()]) {
        if (within(key, at)) entries.delete(key);
      }
      for (const marks of [unflushed, unlisted]) {
        for (const key of [...marks]) {
          if (within(key, at)) marks.delete(key);
        }
      }
    },
    kind: async (path): Promise<FileKind> => {
      const at = reach(path, false);
      const entry =
        at === "/" ? ({ kind: "folder" } as const) : entries.get(at);
      if (entry === undefined) return { kind: "missing" };
      if (entry.kind === "link") return { kind: "symlink", to: entry.to };
      if (entry.kind === "folder") return { kind: "folder" };
      return { kind: "file" };
    },
    stamp: async (path) => {
      const entry = entries.get(reach(path, true));
      if (!hasBytes(entry)) return null;
      const write = writes.get(entry) ?? (stamped += 1);
      writes.set(entry, write);
      return `${entry.bytes.length}:${write}`;
    },
    size: async (path) => {
      const entry = entries.get(reach(path, true));
      return hasBytes(entry) ? entry.bytes.length : null;
    },
    free: async () => spared,
    capacity: async () => MEM_CAPACITY_BYTES,
    isSymlink: async (path) => (await files.kind(path)).kind === "symlink",
    canonicalize: async (path) => {
      const at = reach(path, true);
      if (at !== "/" && !entries.has(at)) throw missing(path);
      return at;
    },
    lock: async (path, holder): Promise<Locking> => {
      const file = reach(path, true);
      const by = held.get(file);
      if (by !== undefined) return { kind: "held", by };
      put(file, { kind: "file", bytes: new TextEncoder().encode(holder) });
      const locks = held;
      locks.set(file, holder);
      let released = false;
      return {
        kind: "locked",
        lock: {
          release: async () => {
            if (released) return;
            released = true;
            locks.delete(file);
          },
        },
      };
    },
  };
  return files;
};

type Answer =
  | { readonly kind: "answer"; readonly answer: HttpAnswer }
  | { readonly kind: "streamed"; readonly answer: HttpStreamed }
  | { readonly kind: "never" };

export type FakeHttp = Http & {
  respond(method: Method, url: string, answer: HttpAnswer): void;
  respondStreamed(method: Method, url: string, answer: HttpStreamed): void;
  respondNever(method: Method, url: string): void;
  /** Answers what it knows, each time it is asked, before anything queued; null leaves a request to what was set before it, then to the queue. */
  respondAlways(answers: (request: HttpRequest) => HttpAnswer | null): void;
  sent(): HttpRequest[];
};

const streamedOf = (answer: HttpAnswer): HttpStreamed =>
  answer.kind === "response"
    ? { ...answer, body: new Blob([answer.body.slice()]).stream() }
    : answer;

const wholeOf = async (answer: HttpStreamed): Promise<HttpAnswer> => {
  if (answer.kind !== "response") return answer;
  try {
    return { ...answer, body: await new Response(answer.body).bytes() };
  } catch (error) {
    return { kind: "broken", why: String(error) };
  }
};

export const fakeHttp = (): FakeHttp => {
  const answers = new Map<string, Answer[]>();
  const sent: HttpRequest[] = [];
  const always: ((request: HttpRequest) => HttpAnswer | null)[] = [];
  const queue = (method: Method, url: string, answer: Answer): void => {
    const key = `${method} ${url}`;
    answers.set(key, [...(answers.get(key) ?? []), answer]);
  };
  const answered = (
    request: HttpRequest,
    signal: AbortSignal | null,
  ): Promise<Exclude<Answer, { readonly kind: "never" }>> => {
    if (signal !== null && signal.aborted) return Promise.reject(signal.reason);
    sent.push(request);
    for (const known of always) {
      const answer = known(request);
      if (answer !== null) return Promise.resolve({ kind: "answer", answer });
    }
    const next = answers.get(`${request.method} ${request.url}`)?.shift();
    if (next === undefined)
      return Promise.resolve({
        kind: "answer",
        answer: {
          kind: "unreachable",
          why: `nothing answers ${request.method} ${request.url}`,
        },
      });
    if (next.kind === "never")
      return new Promise((_, reject) => {
        signal?.addEventListener("abort", () => reject(signal.reason), {
          once: true,
        });
      });
    const answer = next.answer;
    const location =
      answer.kind === "response" && REDIRECTS.has(answer.status)
        ? answer.headers.find(([name]) => name.toLowerCase() === "location")
        : undefined;
    if (request.redirects === "follow" && location !== undefined)
      return answered(
        { ...request, url: new URL(location[1], request.url).href },
        signal,
      );
    return Promise.resolve(next);
  };
  return {
    respond: (method, url, answer) => {
      queue(method, url, { kind: "answer", answer });
    },
    respondStreamed: (method, url, answer) => {
      queue(method, url, { kind: "streamed", answer });
    },
    respondNever: (method, url) => {
      queue(method, url, { kind: "never" });
    },
    respondAlways: (answers) => {
      always.unshift(answers);
    },
    sent: () => [...sent],
    send: async (request, signal) => {
      const next = await answered(request, signal);
      return next.kind === "answer" ? next.answer : wholeOf(next.answer);
    },
    stream: async (request, signal) => {
      const next = await answered(request, signal);
      const answer =
        next.kind === "streamed" ? next.answer : streamedOf(next.answer);
      if (answer.kind !== "response" || signal === null) return answer;
      return {
        ...answer,
        body: answer.body.pipeThrough(new TransformStream(), { signal }),
      };
    },
  };
};

export type FakeSockets = Sockets & {
  send(request: HttpRequest, signal: AbortSignal | null): Promise<HttpAnswer>;
  listening(): string[];
};

const drained = async (served: Served): Promise<Uint8Array> => {
  if (served.kind === "whole") return served.body.slice();
  const chunks: Uint8Array[] = [];
  for await (const line of served.lines) chunks.push(line);
  const whole = new Uint8Array(
    chunks.reduce((length, chunk) => length + chunk.length, 0),
  );
  chunks.reduce((at, chunk) => {
    whole.set(chunk, at);
    return at + chunk.length;
  }, 0);
  return whole;
};

type Way = {
  readonly stream: ReadableStream<Uint8Array>;
  push(bytes: Uint8Array): void;
  finish(): void;
};

const way = (dropped: () => void): Way => {
  let controller: ReadableStreamDefaultController<Uint8Array> | null = null;
  let finished = false;
  return {
    stream: new ReadableStream<Uint8Array>({
      start: (started) => {
        controller = started;
      },
      cancel: () => {
        finished = true;
        dropped();
      },
    }),
    push: (bytes) => {
      if (!finished) controller?.enqueue(bytes.slice());
    },
    finish: () => {
      if (finished) return;
      finished = true;
      controller?.close();
    },
  };
};

const wirePair = (): readonly [Wire, Wire] => {
  let gone = false;
  const drop = (): void => {
    gone = true;
    ways[0].finish();
    ways[1].finish();
  };
  const ways = [way(drop), way(drop)] as const;
  const end = (mine: Way, theirs: Way): Wire => {
    let letGo = false;
    return {
      incoming: mine.stream,
      write: async (bytes) => {
        if (gone || letGo) return false;
        theirs.push(bytes);
        return true;
      },
      end: async () => {
        letGo = true;
        theirs.finish();
      },
    };
  };
  return [end(ways[0], ways[1]), end(ways[1], ways[0])];
};

type Acceptor = {
  readonly controller: ReadableStreamDefaultController<Wire>;
  close(): Promise<void>;
};

export const fakeSockets = (): FakeSockets => {
  const listening = new Map<string, Serve>();
  const accepting = new Map<string, Acceptor>();
  const taken = (socket: string): boolean =>
    listening.has(socket) || accepting.has(socket);
  return {
    accept: async (socket): Promise<Accepting> => {
      if (taken(socket))
        return { kind: "refused", why: `${socket} is already listened on` };
      let acceptor: Acceptor | null = null;
      let closed = false;
      const close = async (): Promise<void> => {
        if (closed) return;
        closed = true;
        if (acceptor !== null && accepting.get(socket) === acceptor)
          accepting.delete(socket);
        acceptor?.controller.close();
      };
      const wires = new ReadableStream<Wire>({
        start: (controller) => {
          acceptor = { controller, close };
          accepting.set(socket, acceptor);
        },
        cancel: async () => {
          closed = true;
          if (accepting.get(socket) === acceptor) accepting.delete(socket);
        },
      });
      return { kind: "accepting", wires, close };
    },
    dial: async (socket): Promise<Dialed> => {
      const acceptor = accepting.get(socket);
      if (acceptor === undefined)
        return { kind: "unreachable", why: `nothing accepts on ${socket}` };
      const [near, far] = wirePair();
      acceptor.controller.enqueue(far);
      return { kind: "dialed", wire: near };
    },
    listening: () => [...listening.keys()].sort(),
    listen: async (socket, serve) => {
      if (taken(socket))
        return { kind: "refused", why: `${socket} is already listened on` };
      listening.set(socket, serve);
      return {
        kind: "listening",
        listener: {
          socket,
          close: async () => {
            if (listening.get(socket) === serve) listening.delete(socket);
          },
        },
      };
    },
    send: async (request, signal) => {
      if (signal !== null && signal.aborted) throw signal.reason;
      const serve =
        request.socket === null ? undefined : listening.get(request.socket);
      if (serve === undefined)
        return {
          kind: "unreachable",
          why: `nothing listens on ${request.socket}`,
        };
      const path = servedPathOf(request.url);
      const asked = new AbortController();
      const onAbort = (): void => asked.abort(signal?.reason);
      signal?.addEventListener("abort", onAbort, { once: true });
      try {
        const served = await serve({
          method: request.method,
          path,
          headers: request.headers,
          body: request.body.slice(),
          signal: asked.signal,
        });
        return {
          kind: "response",
          status: served.status,
          headers: served.headers,
          body: await drained(served),
        };
      } finally {
        signal?.removeEventListener("abort", onAbort);
      }
    },
  };
};

export type FarEnd = {
  send(message: string | Uint8Array): void;
  close(code: number, reason: string): void;
};

export type FarHeard = LineHeard;

export type Answering = (url: string, far: FarEnd) => FarHeard;

export type FakeLines = Lines &
  StoppableLines & {
    answer(origin: string, answering: Answering): void;
    stopAnswering(origin: string): void;
    drop(): number;
    dialed(): readonly string[];
    open(): number;
  };

export const LINE_DROPPED_CODE = 1006;

type Ended = { readonly code: number; readonly reason: string };

type FakeLine = { end(ended: Ended): void };

const originOf = (url: string): string | null => {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
};

const heardLater = (
  heard: LineHeard,
  message: string | Uint8Array,
): (() => void) => {
  const kept = typeof message === "string" ? message : message.slice();
  return () =>
    typeof kept === "string" ? heard.text(kept) : heard.bytes(kept);
};

const inTurn = (first: Promise<void>): ((work: () => void) => void) => {
  let chain: Promise<void> = first;
  return (work) => {
    chain = chain.then(work);
  };
};

export const fakeLines = (): FakeLines => {
  const answering = new Map<string, Answering>();
  const live = new Set<FakeLine>();
  const dialed: string[] = [];

  const dial = async (url: string, near: LineHeard): Promise<LineDialed> => {
    dialed.push(url);
    const origin = originOf(url);
    const answer = origin === null ? undefined : answering.get(origin);
    if (answer === undefined)
      return { kind: "unreachable", why: `nothing answers ${url}` };
    const toNear = inTurn(Promise.resolve());
    const toFar = inTurn(Promise.resolve());
    let ended: Ended | null = null;
    const one: FakeLine = {
      end: (closing) => {
        if (ended !== null) return;
        ended = closing;
        live.delete(one);
        toNear(() => near.closed(closing.code, closing.reason));
        toFar(() => far.closed(closing.code, closing.reason));
      },
    };
    live.add(one);
    const far = answer(url, {
      send: (message) => {
        if (ended !== null) return;
        toNear(heardLater(near, message));
      },
      close: (code, reason) => one.end({ code, reason }),
    });
    return {
      kind: "open",
      line: {
        send: (message) => {
          if (ended !== null) return false;
          toFar(heardLater(far, message));
          return true;
        },
        close: (code, reason) => one.end({ code, reason }),
      },
    };
  };

  return {
    dial,
    dialUntil: async (url, near, stop) =>
      stop.aborted
        ? { kind: "unreachable", why: `the dial of ${url} was stopped` }
        : dial(url, near),
    answer: (origin, answer) => {
      answering.set(origin, answer);
    },
    stopAnswering: (origin) => {
      answering.delete(origin);
    },
    drop: () => {
      const dropping = [...live];
      dropping.forEach((one) =>
        one.end({ code: LINE_DROPPED_CODE, reason: "" }),
      );
      return dropping.length;
    },
    dialed: () => [...dialed],
    open: () => live.size,
  };
};

export type FakeWorld = {
  readonly world: World;
  readonly clock: ManualClock;
  readonly gauges: FakeGauges;
  readonly env: FakeEnv;
  readonly processes: FakeProcesses;
  readonly files: MemFiles;
  readonly http: FakeHttp;
  readonly sockets: FakeSockets;
  readonly lines: FakeLines;
};

export const FAKE_PROGRAM = "/opt/tend/tend-daemon";

export const fakeWorld = (startsAt: number): FakeWorld => {
  const clock = manualClock(startsAt);
  const gauges = fakeGauges();
  const env = fakeEnv();
  const processes = fakeProcesses();
  const files = memFiles();
  const databases = memDatabases(files);
  const scripted = fakeHttp();
  const sockets = fakeSockets();
  const lines = fakeLines();
  const http: FakeHttp = {
    ...scripted,
    send: (request, signal) =>
      request.socket === null
        ? scripted.send(request, signal)
        : sockets.send(request, signal),
    stream: async (request, signal) =>
      request.socket === null
        ? scripted.stream(request, signal)
        : streamedOf(await sockets.send(request, signal)),
  };
  return {
    world: {
      openWebView: () => {
        throw new Error("no browser in this world");
      },
      program: FAKE_PROGRAM,
      clock,
      gauges,
      ids: seqIds(),
      random: seededRandom(0n),
      crypto: cryptographyOf(seededRandom(1n)),
      env,
      processes,
      files,
      databases,
      http,
      sockets,
      lines,
    },
    clock,
    gauges,
    env,
    processes,
    files,
    http,
    sockets,
    lines,
  };
};
