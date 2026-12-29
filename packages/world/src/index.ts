export type Timers = {
  setTimeout(callback: () => void, delayMs: number): unknown;
  clearTimeout(handle: unknown): void;
};

export type Clock = Timers & {
  now(): number;
  monotonic(): number;
  zone(): string;
};

export const stampOf = (ms: number): string => new Date(ms).toISOString();

export const nowAt = (clock: Pick<Clock, "now">): string =>
  stampOf(clock.now());

export const sleep = (
  timers: Timers,
  delayMs: number,
  signal: AbortSignal | null,
): Promise<void> =>
  new Promise<void>((resolve, reject) => {
    if (signal !== null && signal.aborted) {
      reject(signal.reason);
      return;
    }
    if (delayMs <= 0) {
      resolve();
      return;
    }
    const onAbort = (): void => {
      timers.clearTimeout(handle);
      reject(signal?.reason);
    };
    const handle = timers.setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, delayMs);
    signal?.addEventListener("abort", onAbort, { once: true });
  });

const LATE = Symbol("late");

export const within = async <T>(
  timers: Timers,
  limitMs: number,
  work: Promise<T>,
  late: () => T,
): Promise<T> => {
  const stop = new AbortController();
  const limit = sleep(timers, limitMs, stop.signal).then(
    () => LATE,
    () => LATE,
  );
  try {
    const first = await Promise.race([work, limit]);
    return first === LATE ? late() : (first as T);
  } finally {
    stop.abort();
  }
};

export const thrownWords = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

export type Ids = {
  mint(): string;
};

export type Random = {
  fill(bytes: Uint8Array): void;
};

export type KeyUse = "agree" | "sign";

export const KEY_SECRET_BYTES = 32;
export const AGREE_PUBLIC_BYTES = 1216;
export const AGREE_CIPHER_BYTES = 1120;
export const SIGN_PUBLIC_BYTES = 1952;
export const SIGNATURE_BYTES = 3309;
export const CPACE_SHARE_BYTES = 32;

export type KeyPair = {
  readonly secret: Uint8Array;
  readonly public: Uint8Array;
};

export type Encapsulated = {
  readonly cipherText: Uint8Array;
  readonly secret: Uint8Array;
};

export type Sealer = {
  seal(nonce: Uint8Array, plain: Uint8Array): Promise<Uint8Array<ArrayBuffer>>;
  open(nonce: Uint8Array, sealed: Uint8Array): Promise<Uint8Array | null>;
};

export type Cryptography = {
  mint(use: KeyUse): Promise<KeyPair>;
  encapsulate(publicKey: Uint8Array): Promise<Encapsulated | null>;
  decapsulate(
    secret: Uint8Array,
    cipherText: Uint8Array,
  ): Promise<Uint8Array | null>;
  sign(secret: Uint8Array, message: Uint8Array): Promise<Uint8Array>;
  verify(
    publicKey: Uint8Array,
    message: Uint8Array,
    signature: Uint8Array,
  ): Promise<boolean>;
  digest(bytes: Uint8Array): Promise<Uint8Array>;
  derive(
    secret: Uint8Array,
    salt: Uint8Array,
    info: Uint8Array,
    length: number,
  ): Promise<Uint8Array>;
  sealer(key: Uint8Array): Promise<Sealer>;
  nonce(length: number): Promise<Uint8Array>;
  cpaceShare(generator: Uint8Array): Promise<KeyPair>;
  cpaceMeet(secret: Uint8Array, theirs: Uint8Array): Promise<Uint8Array | null>;
};

export type Verifying = Pick<Cryptography, "digest" | "verify">;

export const hexOf = (bytes: Uint8Array): string =>
  [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");

/** Gives back what was deflated, with no header or checksum around it. It fails, and stops at once, when that is not as long as was said. */
export type Unpack = (bytes: Uint8Array, length: number) => Promise<Uint8Array>;

export const tokenOf = (random: Random, bytes: number): string => {
  const drawn = new Uint8Array(bytes);
  random.fill(drawn);
  return hexOf(drawn);
};

export type Env = {
  vars(): Readonly<Record<string, string>>;
  var(name: string): string | null;
};

export const handedOn = (
  env: Pick<Env, "var">,
  names: readonly string[],
): readonly (readonly [string, string])[] =>
  names.flatMap((name) => {
    const value = env.var(name);
    return value === null ? [] : [[name, value] as const];
  });

export type Command = {
  readonly program: string;
  readonly args: readonly string[];
  readonly cwd: string;
  readonly env: readonly (readonly [string, string])[];
  readonly stdin: Uint8Array;
};

export const shellWord = (word: string): string =>
  `'${word.replaceAll("'", `'"'"'`)}'`;

export const command = (
  program: string,
  args: readonly string[],
  cwd: string,
): Command => ({
  program,
  args,
  cwd,
  env: [],
  stdin: new Uint8Array(),
});

export type Exit =
  | { readonly kind: "code"; readonly code: number }
  | { readonly kind: "signal"; readonly signal: number }
  | { readonly kind: "not-started"; readonly why: string };

export const KILLED = 9;

export type Output = {
  readonly exit: Exit;
  readonly stdout: Uint8Array;
  readonly stderr: Uint8Array;
};

export const succeeded = (output: Output): boolean =>
  output.exit.kind === "code" && output.exit.code === 0;

const saidIn = (bytes: Uint8Array): string =>
  new TextDecoder().decode(bytes).trim();

export const howItEnded = (exit: Exit): string => {
  if (exit.kind === "not-started") return exit.why;
  return `it ended with ${exit.kind === "code" ? `code ${exit.code}` : `signal ${exit.signal}`}`;
};

export const outputWords = (output: Output): string => {
  if (output.exit.kind === "not-started") return output.exit.why;
  return (
    saidIn(output.stderr) || saidIn(output.stdout) || howItEnded(output.exit)
  );
};

export type SpawnFault =
  | { readonly kind: "not-found"; readonly program: string }
  | { readonly kind: "denied"; readonly program: string }
  | { readonly kind: "other"; readonly why: string };

export const spawnFaultWords = (fault: SpawnFault): string =>
  fault.kind === "other"
    ? fault.why
    : `${fault.program} was ${fault.kind === "denied" ? "denied" : "not found"}`;

declare const groupBrand: unique symbol;

export type GroupId = {
  readonly pgid: number;
  readonly boot: number;
  readonly [groupBrand]: "GroupId";
};

export const mintGroupId = (pgid: number, boot: number): GroupId =>
  ({ pgid, boot }) as GroupId;

export const groupIdText = (id: GroupId): string => `${id.pgid}@${id.boot}`;

export type Group = {
  readonly id: GroupId;
  wait(): Promise<Exit>;
  kill(): Promise<Exit>;
};

export type Input = {
  write(bytes: Uint8Array): Promise<void>;
  close(): Promise<void>;
};

export type Piped = {
  readonly group: Group;
  readonly input: Input;
  readonly output: ReadableStream<Uint8Array>;
  errors(): Uint8Array;
};

export const ERRORS_KEPT = 16 * 1024;

export const keptErrors = (kept: Uint8Array, more: Uint8Array): Uint8Array => {
  const whole = new Uint8Array(kept.length + more.length);
  whole.set(kept);
  whole.set(more, kept.length);
  return whole.length <= ERRORS_KEPT
    ? whole
    : whole.slice(whole.length - ERRORS_KEPT);
};

export type TerminalSize = { readonly rows: number; readonly cols: number };

export type Heard = {
  data(bytes: Uint8Array): void;
  end(): void;
};

export type Terminal = {
  write(bytes: Uint8Array): boolean;
  resize(size: TerminalSize): boolean;
  stop(): Promise<void>;
};

export const TERMINAL_STOP_GRACE_MS = 5_000;

export const RUN_STOP_GRACE_MS = 2_000;

export const endMarkerOf = (nonce: string): string =>
  `\x1b]tend-terminal-ended;${nonce}\x07`;

export type Scanned = { readonly data: Uint8Array; readonly ended: boolean };

const matchesAt = (
  bytes: Uint8Array,
  at: number,
  marker: Uint8Array,
  length: number,
): boolean => {
  for (let offset = 1; offset < length; offset += 1)
    if (bytes[at + offset] !== marker[offset]) return false;
  return true;
};

const indexOfMarker = (bytes: Uint8Array, marker: Uint8Array): number => {
  const first = marker[0];
  if (first === undefined) return 0;
  const limit = bytes.length - marker.length;
  for (
    let at = bytes.indexOf(first);
    at !== -1 && at <= limit;
    at = bytes.indexOf(first, at + 1)
  ) {
    if (matchesAt(bytes, at, marker, marker.length)) return at;
  }
  return -1;
};

const heldTail = (bytes: Uint8Array, marker: Uint8Array): number => {
  const first = marker[0];
  if (first === undefined) return 0;
  const start = Math.max(0, bytes.length - marker.length + 1);
  for (
    let at = bytes.indexOf(first, start);
    at !== -1;
    at = bytes.indexOf(first, at + 1)
  ) {
    const tail = bytes.length - at;
    if (matchesAt(bytes, at, marker, tail)) return tail;
  }
  return 0;
};

const joinedBytes = (held: Uint8Array, chunk: Uint8Array): Uint8Array => {
  if (held.length === 0) return chunk;
  const bytes = new Uint8Array(held.length + chunk.length);
  bytes.set(held);
  bytes.set(chunk, held.length);
  return bytes;
};

export const outputBeforeMarker = (
  text: string,
): ((chunk: Uint8Array) => Scanned) => {
  const marker = new TextEncoder().encode(text);
  let held = new Uint8Array();
  return (chunk) => {
    const bytes = joinedBytes(held, chunk);
    const at = indexOfMarker(bytes, marker);
    if (at >= 0) return { data: bytes.subarray(0, at), ended: true };
    const keep = heldTail(bytes, marker);
    if (keep === 0) {
      if (held.length > 0) held = new Uint8Array();
      return { data: bytes, ended: false };
    }
    held = bytes.slice(bytes.length - keep);
    return { data: bytes.subarray(0, bytes.length - keep), ended: false };
  };
};

export type Processes = {
  run(cmd: Command, signal: AbortSignal | null): Promise<Output>;
  group(
    cmd: Command,
  ): Promise<{ readonly kind: "started"; readonly group: Group } | SpawnFault>;
  pipe(
    cmd: Command,
  ): Promise<{ readonly kind: "started"; readonly piped: Piped } | SpawnFault>;
  terminal(
    cmd: Command,
    size: TerminalSize,
    heard: Heard,
  ): Promise<
    { readonly kind: "started"; readonly terminal: Terminal } | SpawnFault
  >;
  kill(id: GroupId): boolean;
};

/** Starts programs at Tend's own priority. */
export type OwnProcesses = Processes & { readonly isTends: true };

/** Starts programs for agents, so never Tend's own. */
export type AgentProcesses = Processes & { readonly isTends?: never };

/** Runs programs behind Tend, and is never given what runs them at its own priority. */
export type RunsBehind = Pick<AgentProcesses, "run" | "isTends">;

export type FileKind =
  | { readonly kind: "file" }
  | { readonly kind: "folder" }
  | { readonly kind: "symlink"; readonly to: string }
  | { readonly kind: "other" }
  | { readonly kind: "missing" };

export type FileErrorKind = "missing" | "exists" | "unsupported" | "other";

export class FileError extends Error {
  readonly kind: FileErrorKind;
  readonly path: string;

  constructor(kind: FileErrorKind, path: string, why: string) {
    super(`${path}: ${why}`);
    this.kind = kind;
    this.path = path;
  }
}

export type Lock = {
  release(): Promise<void>;
};

export type Locking =
  | { readonly kind: "locked"; readonly lock: Lock }
  | { readonly kind: "held"; readonly by: string };

export type Copied =
  | { readonly kind: "copied"; readonly bytes: number }
  | { readonly kind: "over"; readonly most: number };

export type Placed = { readonly kind: "placed" } | { readonly kind: "taken" };

export type RegularRead =
  | { readonly kind: "read"; readonly bytes: Uint8Array }
  | { readonly kind: "missing" }
  | { readonly kind: "link" }
  | { readonly kind: "special" }
  | { readonly kind: "named twice" }
  | { readonly kind: "over"; readonly size: number };

export type Files = {
  read(path: string): Promise<Uint8Array>;
  readRegular(path: string, most: number): Promise<RegularRead>;
  readRange(path: string, offset: number, length: number): Promise<Uint8Array>;
  copyPrivate(from: string, to: string, most: number): Promise<Copied>;
  placeNew(from: string, to: string): Promise<Placed>;
  writeAtomic(path: string, bytes: Uint8Array): Promise<void>;
  writePrivate(path: string, bytes: Uint8Array): Promise<void>;
  writeDurable(path: string, bytes: Uint8Array): Promise<void>;
  flushFolder(path: string): Promise<void>;
  appendPrivate(path: string, bytes: Uint8Array): Promise<void>;
  writeProgram(path: string, bytes: Uint8Array): Promise<void>;
  isProgram(path: string): Promise<boolean>;
  createDirAll(path: string): Promise<void>;
  symlink(original: string, link: string): Promise<void>;
  list(path: string): Promise<string[]>;
  rename(from: string, to: string): Promise<void>;
  remove(path: string): Promise<void>;
  kind(path: string): Promise<FileKind>;
  stamp(path: string): Promise<string | null>;
  size(path: string): Promise<number | null>;
  free(path: string): Promise<number>;
  capacity(path: string): Promise<number>;
  isSymlink(path: string): Promise<boolean>;
  canonicalize(path: string): Promise<string>;
  lock(path: string, holder: string): Promise<Locking>;
};

export type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export type HttpRequest = {
  readonly method: Method;
  readonly url: string;
  readonly socket: string | null;
  readonly headers: readonly (readonly [string, string])[];
  readonly body: Uint8Array;
  readonly redirects: "follow" | "answer";
};

export type HttpAnswer =
  | {
      readonly kind: "response";
      readonly status: number;
      readonly headers: readonly (readonly [string, string])[];
      readonly body: Uint8Array;
    }
  | { readonly kind: "unreachable"; readonly why: string }
  | { readonly kind: "broken"; readonly why: string };

export type HttpStreamed =
  | {
      readonly kind: "response";
      readonly status: number;
      readonly headers: readonly (readonly [string, string])[];
      readonly body: ReadableStream<Uint8Array<ArrayBuffer>>;
    }
  | { readonly kind: "unreachable"; readonly why: string }
  | { readonly kind: "broken"; readonly why: string };

export type Http = {
  send(request: HttpRequest, signal: AbortSignal | null): Promise<HttpAnswer>;
  stream(
    request: HttpRequest,
    signal: AbortSignal | null,
  ): Promise<HttpStreamed>;
};

export type Arrived = {
  readonly method: string;
  readonly path: string;
  readonly headers: readonly (readonly [string, string])[];
  readonly body: Uint8Array;
  readonly signal: AbortSignal;
};

export const nameOf = (path: string): string =>
  path.slice(path.lastIndexOf("/") + 1);

export const folderOf = (path: string): string =>
  path.slice(0, path.lastIndexOf("/"));

export const macHelperOf = (program: string): string | null =>
  program.endsWith("/tend-daemon") || program.endsWith("/tend-runtime")
    ? `${folderOf(program)}/tend-computer`
    : null;

export const pathOf = (url: string): string => {
  const parsed = new URL(url);
  return `${parsed.pathname}${parsed.search}`;
};

export const REDIRECTS: ReadonlySet<number> = new Set([
  301, 302, 303, 307, 308,
]);

const LOOPBACK_V4 = /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/;

export const isLoopback = (url: string): boolean => {
  const host = new URL(url).hostname;
  return (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host === "[::1]" ||
    LOOPBACK_V4.test(host)
  );
};

export type Served =
  | {
      readonly kind: "whole";
      readonly status: number;
      readonly headers: readonly (readonly [string, string])[];
      readonly body: Uint8Array;
    }
  | {
      readonly kind: "lines";
      readonly status: number;
      readonly headers: readonly (readonly [string, string])[];
      readonly lines: AsyncIterable<Uint8Array>;
    };

export type Serve = (arrived: Arrived) => Promise<Served>;

export type Listener = {
  readonly socket: string;
  close(): Promise<void>;
};

export type Listening =
  | { readonly kind: "listening"; readonly listener: Listener }
  | { readonly kind: "refused"; readonly why: string };

export type Wire = {
  readonly incoming: ReadableStream<Uint8Array>;
  write(bytes: Uint8Array): Promise<boolean>;
  end(): Promise<void>;
};

export type Accepting =
  | {
      readonly kind: "accepting";
      readonly wires: ReadableStream<Wire>;
      close(): Promise<void>;
    }
  | { readonly kind: "refused"; readonly why: string };

export type Dialed =
  | { readonly kind: "dialed"; readonly wire: Wire }
  | { readonly kind: "unreachable"; readonly why: string };

export type Sockets = {
  listen(socket: string, serve: Serve): Promise<Listening>;
  accept(socket: string): Promise<Accepting>;
  dial(socket: string): Promise<Dialed>;
};

export type LineHeard = {
  text(message: string): void;
  bytes(message: Uint8Array): void;
  closed(code: number, reason: string): void;
};

export type Line = {
  send(message: string | Uint8Array<ArrayBuffer>): boolean;
  close(code: number, reason: string): void;
};

export type LineDialed =
  | { readonly kind: "open"; readonly line: Line }
  | { readonly kind: "unreachable"; readonly why: string };

export type Lines = {
  dial(url: string, heard: LineHeard): Promise<LineDialed>;
};

/** Tend's own dialling. Stopped before it opens, a dial is let go at once: a browser may hold back every later one to the same place until it is. */
export type StoppableLines = {
  dialUntil(
    url: string,
    heard: LineHeard,
    stop: AbortSignal,
  ): Promise<LineDialed>;
};

export type Gauges = {
  heapBytes(): number | null;
  cpuMs(): number | null;
  load(): number | null;
  cores(): number | null;
  memoryBytes(): number | null;
  memoryFreeBytes(): number | null;
};

export const gauge =
  (read: () => number): (() => number | null) =>
  () => {
    try {
      const value = read();
      return Number.isFinite(value) && value >= 0 ? value : null;
    } catch {
      return null;
    }
  };

export type SqlRow = Readonly<Record<string, string | number | bigint | null>>;

export type SqlStatement = {
  readonly sql: string;
  readonly parameters: readonly unknown[];
};

export type Database = {
  rows(statement: SqlStatement): readonly SqlRow[];
  run(statement: SqlStatement): void;
  atomically(work: () => void): void;
  copyTo(path: string): void;
  close(): void;
};

export type Databases = {
  open(path: string): Database;
};

export class DatabaseError extends Error {
  readonly kind: "unreadable" | "other";
  readonly path: string;

  constructor(kind: "unreadable" | "other", path: string, why: string) {
    super(`${path}: ${why}`);
    this.kind = kind;
    this.path = path;
  }
}

export type WebView = {
  navigate(url: string): Promise<unknown>;
  evaluate(expression: string): Promise<unknown>;
  resize(width: number, height: number): Promise<void>;
  screenshot(options: {
    format: "jpeg";
    quality: number;
    encoding: "base64";
  }): Promise<string>;
  close(): void;
};

export type World = {
  readonly openWebView: (width: number, height: number) => WebView;
  readonly program: string;
  readonly clock: Clock;
  readonly gauges: Gauges;
  readonly ids: Ids;
  readonly random: Random;
  readonly crypto: Cryptography;
  readonly env: Env;
  readonly processes: Processes;
  readonly files: Files;
  readonly databases: Databases;
  readonly http: Http;
  readonly sockets: Sockets;
  readonly lines: Lines;
};

export type NameRefusal = {
  readonly kind: "refused";
  readonly name: string;
  readonly text: string;
};

const refused = (name: string, text: string): NameRefusal => ({
  kind: "refused",
  name,
  text,
});

declare const nameBrand: unique symbol;

type Named<N extends string> = string & { readonly [nameBrand]: N };

export type MachineId = Named<"MachineId">;
export type Branch = Named<"Branch">;
export type RefName = Named<"RefName">;
export type CommitId = Named<"CommitId">;

export type BuiltFrom =
  | { readonly kind: "commit"; readonly commit: CommitId }
  | { readonly kind: "unknown" };

export const FROM_UNKNOWN: BuiltFrom = { kind: "unknown" };

export type Push =
  | { readonly to: RefName; readonly lease: CommitId | "absent" | null }
  | {
      readonly to: RefName;
      readonly lease: CommitId;
      readonly standing: BranchAt;
    };

export type ReadingFrom =
  | { readonly kind: "remote"; readonly refs: readonly RefName[] }
  | { readonly kind: "clone" };

export type ReadingAt =
  | { readonly kind: "tip" }
  | {
      readonly kind: "commit";
      readonly commit: CommitId;
      /** The commit it is read against, held beside it. */
      readonly base: CommitId | null;
      readonly from: ReadingFrom;
    };

export const TIP: ReadingAt = { kind: "tip" };

export const commitsRead = (
  at: Extract<ReadingAt, { readonly kind: "commit" }>,
): readonly CommitId[] =>
  at.base === null ? [at.commit] : [at.commit, at.base];

const MACHINE = /^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$/;
const COMMIT = /^([0-9a-f]{40}|[0-9a-f]{64})$/;
const FORBIDDEN = /[\x00-\x1f\x7f ~^:?*[\\]/;

const isRefPath = (path: string): boolean =>
  !path.includes("..") &&
  !path.includes("@{") &&
  path !== "@" &&
  !path.endsWith(".") &&
  !FORBIDDEN.test(path) &&
  path
    .split("/")
    .every(
      (part) => part !== "" && !part.startsWith(".") && !part.endsWith(".lock"),
    );

export const parseMachineId = (text: string): MachineId | NameRefusal =>
  text.length <= 64 && MACHINE.test(text)
    ? (text as MachineId)
    : refused("machine name", text);

export const localMachine = (): MachineId => "local" as MachineId;

export const parseBranch = (text: string): Branch | NameRefusal =>
  !text.startsWith("-") && text !== "HEAD" && isRefPath(text)
    ? (text as Branch)
    : refused("branch name", text);

export const parseRefName = (text: string): RefName | NameRefusal =>
  text.startsWith("refs/") && isRefPath(text.slice("refs/".length))
    ? (text as RefName)
    : refused("full ref name", text);

export const parseCommitId = (text: string): CommitId | NameRefusal =>
  COMMIT.test(text) ? (text as CommitId) : refused("commit id", text);

export type BranchAt = { readonly branch: Branch; readonly head: CommitId };

export const standsAt = (
  branch: Branch,
  head: string,
  asked: BranchAt,
): boolean => branch === asked.branch && head === asked.head;

export const elsewhereWords = (
  branch: Branch,
  head: string,
  asked: BranchAt,
): string =>
  `the worktree stands on ${branch} at ${head}, not on ${asked.branch} at ${asked.head}, so nothing changed: read where it stands again before asking`;

export const branchRef = (branch: Branch): RefName =>
  `refs/heads/${branch}` as RefName;

const GROUP_ID = /^(\d+)@(-?\d+)$/;

export const parseGroupId = (text: string): GroupId | NameRefusal => {
  const found = GROUP_ID.exec(text);
  if (found === null) return refused("process group id", text);
  const pgid = Number(found[1]);
  const boot = Number(found[2]);
  if (!Number.isSafeInteger(pgid) || !Number.isSafeInteger(boot))
    return refused("process group id", text);
  return mintGroupId(pgid, boot);
};
