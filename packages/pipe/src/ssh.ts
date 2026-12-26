import {
  shellWord,
  sleep,
  type Command,
  type MachineId,
  type Piped,
  type SpawnFault,
  type Timers,
  type World,
} from "../../world/src/index";
import {
  HAND_SILENT_MS,
  handRefusal,
  joined,
  prefixed,
  type Channel,
  type Handed,
  type Lane,
  type LinkFault,
  type Outgoing,
  type Pipe,
  type SignInCure,
} from "./index";

export type SshConfig = {
  readonly ssh: string;
  readonly host: (machine: MachineId) => string | null;
  readonly remote: readonly string[];
};

export const CONNECT_MS = 60_000;

export const READY = "tend-ready\n";

const OPTIONS: readonly string[] = [
  "-T",
  "-o",
  "BatchMode=yes",
  "-o",
  "ControlMaster=no",
  "-o",
  "ControlPath=none",
  "-o",
  "ServerAliveInterval=5",
  "-o",
  "ServerAliveCountMax=4",
  "-o",
  "ConnectTimeout=30",
];

const SSH_LOST = 255;

const ALIAS = /^[A-Za-z0-9][A-Za-z0-9._@+-]{0,254}$/;

export const CLOUD_SIGN_IN: SignInCure = {
  shown: "Google Cloud",
  executable: "gcloud",
  signIn: {
    login: ["auth", "login", "--no-launch-browser"],
    device: false,
    logsOff: [
      ["CLOUDSDK_CORE_DISABLE_FILE_LOGGING", "true"],
      ["CLOUDSDK_CORE_VERBOSITY", "warning"],
      ["CLOUDSDK_CORE_LOG_HTTP", "false"],
    ],
  },
  pages: ["accounts.google.com"],
};

type SignOut = {
  readonly said: string;
  readonly where: "after-error" | "alone";
  readonly needs: string | null;
  readonly cure: SignInCure;
};

const SIGNS_OUT: readonly SignOut[] = [
  {
    said: "There was a problem refreshing your current auth tokens: ",
    where: "after-error",
    needs: null,
    cure: CLOUD_SIGN_IN,
  },
  {
    said: "There was a problem refreshing auth tokens for account ",
    where: "after-error",
    needs: null,
    cure: CLOUD_SIGN_IN,
  },
  {
    said: "There was a problem reauthenticating while refreshing your current auth tokens: ",
    where: "after-error",
    needs: null,
    cure: CLOUD_SIGN_IN,
  },
  {
    said: "You do not currently have an active account selected.",
    where: "after-error",
    needs: null,
    cure: CLOUD_SIGN_IN,
  },
  {
    said: "Please run:",
    where: "after-error",
    needs: "gcloud auth login",
    cure: CLOUD_SIGN_IN,
  },
  {
    said: "There was a problem refreshing your current auth tokens: Reauthentication failed.",
    where: "alone",
    needs: null,
    cure: CLOUD_SIGN_IN,
  },
];

const GCLOUD_ERROR = "ERROR: (gcloud.";

// Says every two seconds how much is written, so that a slow hand-over is told
// from a dead one. It ends by itself once nobody listens or the file is gone.
const BEAT = `b=
beat() { while sleep 2 >/dev/null 2>&1; do wc -c < "$t" 2>/dev/null || break; done; }
quiet() { if [ -n "$b" ]; then kill "$b" 2>/dev/null || :; fi; }
`;

const handScript = (unpack: boolean) => `set -eu
umask 077
p=$1
t="$p.tend-handing"
${BEAT}trap 'quiet; rm -f -- "$t"' EXIT
trap 'exit 1' HUP INT TERM
mkdir -p -- "\${p%/*}/"
: > "$t"
beat &
b=$!
${unpack ? "gzip -dc" : "cat"} > "$t"
mv -f -- "$t" "$p"
`;

export const HAND = handScript(true);
const RAW_HAND = handScript(false);
const HAND_LEVEL = 1;

// Preserve interrupted peer uploads for the next try. A fresh private file
// keeps any earlier writer on its old inode. PLACE still checks the full digest.
const PEER_ARCHIVE = `set -eu
umask 077
p=$1
t="$p.tend-handing"
mkdir -p -- "\${p%/*}/"
if [ -d "$t" ] || [ -d "$p" ]; then
  echo "the peer archive path is a directory" >&2
  exit 1
fi
next=$(mktemp "$t.XXXXXXXX")
${BEAT}trap 'quiet; rm -f -- "$next"' EXIT
trap 'exit 1' HUP INT TERM
if [ "$2" -gt 0 ]; then
  if [ -L "$t" ] || [ ! -f "$t" ] || [ "$(wc -c < "$t")" -ne "$2" ]; then
    echo "the partial archive changed before the transfer could resume" >&2
    exit 1
  fi
  cat "$t" > "$next"
  if [ "$(wc -c < "$next")" -ne "$2" ]; then
    echo "the partial archive changed during the copy" >&2
    exit 1
  fi
fi
exec 3>>"$next"
mv -f -- "$next" "$t"
beat &
b=$!
cat >&3
exec 3>&-
n=$(wc -c < "$t")
if [ "$n" -ne "$3" ]; then
  printf 'received %d of %d bytes of the peer archive\\n' "$n" "$3" >&2
  exit 1
fi
mv -f -- "$t" "$p"
`;

const UNREACHABLE: LinkFault = { kind: "unreachable" };

const refused = (why: string): LinkFault => ({ kind: "refused", why });

const afterError = (line: string): string | null => {
  if (!line.startsWith(GCLOUD_ERROR)) return null;
  const named = line.indexOf(") ", GCLOUD_ERROR.length);
  return named < 0 ? null : line.slice(named + 2);
};

const says = (one: SignOut, line: string, said: string): boolean => {
  const text = one.where === "alone" ? line : afterError(line);
  return (
    text !== null &&
    text.startsWith(one.said) &&
    (one.needs === null || said.includes(one.needs))
  );
};

export const faultOf = (said: string): LinkFault => {
  const lines = said.split("\n");
  const known = SIGNS_OUT.find((one) =>
    lines.some((line) => says(one, line, said)),
  );
  return known === undefined
    ? UNREACHABLE
    : { kind: "signed-out", cure: known.cure };
};

const notStarted = (fault: SpawnFault): string => {
  if (fault.kind === "not-found") return `${fault.program} was not found`;
  if (fault.kind === "denied") return `${fault.program} may not be run`;
  return fault.why;
};

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const READY_BYTES = encoder.encode(READY);

const agrees = (heard: Uint8Array): boolean =>
  heard
    .subarray(0, READY_BYTES.length)
    .every((byte, at) => byte === READY_BYTES[at]);

type Waited =
  | {
      readonly kind: "read";
      readonly read: Awaited<
        ReturnType<ReadableStreamDefaultReader<Uint8Array>["read"]>
      >;
    }
  | { readonly kind: "late" }
  | { readonly kind: "gave-up" };

type Readied =
  | { readonly kind: "ready"; readonly rest: Uint8Array }
  | { readonly kind: "ended" }
  | { readonly kind: "stranger" }
  | { readonly kind: "late" }
  | { readonly kind: "gave-up" };

const readied = async (
  reader: ReadableStreamDefaultReader<Uint8Array>,
  timers: Timers,
  signal: AbortSignal | null,
): Promise<Readied> => {
  const done = new AbortController();
  const late = sleep(timers, CONNECT_MS, done.signal).then(
    (): Waited => ({ kind: "late" }),
    () => new Promise<Waited>(() => {}),
  );
  const gaveUp = new Promise<Waited>((resolve) => {
    signal?.addEventListener("abort", () => resolve({ kind: "gave-up" }), {
      once: true,
      signal: done.signal,
    });
  });
  let heard: Uint8Array = new Uint8Array();
  try {
    while (heard.length < READY_BYTES.length) {
      const waited = await Promise.race([
        reader.read().then((read): Waited => ({ kind: "read", read })),
        late,
        gaveUp,
      ]);
      if (waited.kind !== "read") return waited;
      if (waited.read.done) return { kind: "ended" };
      heard = joined([heard, waited.read.value]);
      if (!agrees(heard)) return { kind: "stranger" };
    }
    return { kind: "ready", rest: heard.slice(READY_BYTES.length) };
  } finally {
    done.abort();
  }
};

const channelOver = (
  piped: Piped,
  reader: ReadableStreamDefaultReader<Uint8Array>,
  rest: Uint8Array,
): Channel => {
  let letGo = false;
  const outgoing: Outgoing = {
    send: async (bytes) => {
      if (letGo) return UNREACHABLE;
      return piped.input.write(bytes).then(
        () => ({ kind: "sent" }) as const,
        () => UNREACHABLE,
      );
    },
    close: async () => {
      if (letGo) return;
      letGo = true;
      await piped.input.close();
    },
  };
  const incoming = prefixed(rest, reader, async () => {
    await piped.group.kill();
    await reader.cancel();
  });
  return { incoming, outgoing };
};

export const hostRefusal = (
  machine: MachineId,
  alias: string,
): string | null =>
  ALIAS.test(alias)
    ? null
    : `the ssh host of ${machine} is not a host alias: one of letters, digits and ._@+-, starting with a letter or digit, at most 255 long`;

export const sshPipe = (
  world: Pick<World, "processes" | "clock" | "env">,
  config: SshConfig,
): Pipe => {
  const aliasOf = (
    machine: MachineId,
  ): { readonly kind: "alias"; readonly alias: string } | LinkFault => {
    const alias = config.host(machine);
    if (alias === null) return refused(`${machine} has no ssh host`);
    const why = hostRefusal(machine, alias);
    return why === null ? { kind: "alias", alias } : refused(why);
  };

  const sshCommand = (
    alias: string,
    remote: string,
    stdin: Uint8Array,
  ): Command => ({
    program: config.ssh,
    args: [...OPTIONS, "--", alias, remote],
    cwd: "/",
    env: Object.entries(world.env.vars()),
    stdin,
  });

  const handOver = async (
    machine: MachineId,
    path: string,
    cmd: Command,
    arrived: (bytes: number) => void,
    signal: AbortSignal | null,
  ): Promise<Handed> => {
    signal?.throwIfAborted();
    const started = await world.processes.pipe(cmd);
    if (started.kind !== "started")
      return refused(`ssh could not start: ${notStarted(started)}`);
    const { piped } = started;
    let silent = false;
    const end = (): void => void piped.group.kill();
    const hush = (): void => {
      silent = true;
      end();
    };
    let timer = world.clock.setTimeout(hush, HAND_SILENT_MS);
    signal?.addEventListener("abort", end, { once: true });
    if (signal?.aborted) end();
    void piped.input
      .write(cmd.stdin)
      .then(() => piped.input.close())
      .catch(() => undefined);
    try {
      let most = 0;
      const text = new TextDecoder();
      let said = "";
      for await (const chunk of piped.output) {
        const lines = (said + text.decode(chunk, { stream: true })).split("\n");
        said = lines.pop() ?? "";
        const bytes = Number(lines.at(-1) ?? 0);
        if (!(bytes > most)) continue;
        most = bytes;
        world.clock.clearTimeout(timer);
        timer = world.clock.setTimeout(hush, HAND_SILENT_MS);
        arrived(bytes);
      }
      const exit = await piped.group.wait();
      signal?.throwIfAborted();
      if (exit.kind === "not-started")
        return refused(`ssh could not start: ${exit.why}`);
      if (silent || exit.kind === "signal") return UNREACHABLE;
      if (exit.code === 0) return { kind: "handed" };
      const errors = decoder.decode(piped.errors());
      return exit.code === SSH_LOST
        ? faultOf(errors)
        : refused(`${path} was not handed to ${machine}: ${errors.trim()}`);
    } finally {
      world.clock.clearTimeout(timer);
      signal?.removeEventListener("abort", end);
    }
  };

  const handed = async (
    machine: MachineId,
    path: string,
    signal: AbortSignal | null,
    over: (alias: string) => Promise<Handed>,
  ): Promise<Handed> => {
    signal?.throwIfAborted();
    const why = handRefusal(path);
    if (why !== null) return refused(why);
    const host = aliasOf(machine);
    return host.kind === "alias" ? over(host.alias) : host;
  };

  const handCommand = (
    alias: string,
    script: string,
    words: readonly string[],
    stdin: Uint8Array,
  ): Command =>
    sshCommand(
      alias,
      ["/bin/sh", "-c", script, "tend-hand", ...words].map(shellWord).join(" "),
      stdin,
    );

  const hand: Pipe["hand"] = (machine, bytes, path, signal) =>
    handed(machine, path, signal, (alias) => {
      // Personal-code archives are already gzip streams. Do not compress them
      // a second time on the daemon's main thread.
      const raw = bytes[0] === 0x1f && bytes[1] === 0x8b;
      return handOver(
        machine,
        path,
        handCommand(
          alias,
          raw ? RAW_HAND : HAND,
          [path],
          raw
            ? bytes
            : Bun.gzipSync(bytes as Uint8Array<ArrayBuffer>, {
                level: HAND_LEVEL,
              }),
        ),
        () => {},
        signal,
      );
    });

  const handFile: NonNullable<Pipe["handFile"]> = (
    machine,
    { path: from, bytes, resumeAt },
    path,
    arrived,
    signal,
  ) =>
    handed(machine, path, signal, async (alias) => {
      if (
        !Number.isSafeInteger(bytes) ||
        bytes <= 0 ||
        !Number.isSafeInteger(resumeAt) ||
        resumeAt < 0 ||
        resumeAt > bytes
      )
        return refused("Invalid peer archive length or offset");
      const cmd = handCommand(
        alias,
        PEER_ARCHIVE,
        [path, String(resumeAt), String(bytes)],
        new Uint8Array(),
      );
      // Feed a cached file directly into SSH. Pass the file and command as
      // separate arguments so the local shell never interprets either.
      return handOver(
        machine,
        path,
        {
          ...cmd,
          program: "/bin/sh",
          args: [
            "-c",
            resumeAt
              ? 'file=$1; start=$2; shift 2; tail -c "+$start" < "$file" | "$@"'
              : 'file=$1; shift; exec "$@" < "$file"',
            "tend-hand",
            from,
            ...(resumeAt ? [String(resumeAt + 1)] : []),
            cmd.program,
            ...cmd.args,
          ],
        },
        arrived,
        signal,
      );
    });

  const laneCommand = (lane: Lane): string =>
    [
      "/bin/sh",
      "-c",
      `printf 'tend-ready\\n'; unset BUN_BE_BUN; exec "$@"`,
      "tend-lane",
      ...config.remote,
      lane,
    ]
      .map(shellWord)
      .join(" ");

  return {
    open: async (machine, lane, signal) => {
      signal?.throwIfAborted();
      const host = aliasOf(machine);
      if (host.kind !== "alias") return host;
      const started = await world.processes.pipe(
        sshCommand(host.alias, laneCommand(lane), new Uint8Array()),
      );
      if (started.kind !== "started")
        return refused(`ssh could not start: ${notStarted(started)}`);
      const { piped } = started;
      if (signal?.aborted) {
        await piped.group.kill();
        throw signal.reason;
      }
      const kill = (): void => {
        void piped.group.kill();
      };
      signal?.addEventListener("abort", kill, { once: true });
      void piped.group
        .wait()
        .then(() => signal?.removeEventListener("abort", kill));
      const reader = piped.output.getReader();
      const ready = await readied(reader, world.clock, signal).catch(
        () => null,
      );
      if (ready === null) {
        await piped.group.kill();
        signal?.throwIfAborted();
        return UNREACHABLE;
      }
      if (ready.kind === "ready")
        return {
          kind: "opened",
          channel: channelOver(piped, reader, ready.rest),
        };
      if (ready.kind === "ended") {
        await piped.group.wait();
        return faultOf(decoder.decode(piped.errors()));
      }
      void reader.cancel();
      await piped.group.kill();
      if (ready.kind === "gave-up") throw signal?.reason;
      if (ready.kind === "late") return UNREACHABLE;
      return refused("the far end did not answer as Tend");
    },
    run: async (machine, script, signal) => {
      signal?.throwIfAborted();
      const host = aliasOf(machine);
      if (host.kind !== "alias") return host;
      const output = await world.processes.run(
        sshCommand(host.alias, "/bin/sh -s", script),
        signal,
      );
      if (output.exit.kind === "not-started")
        return refused(`ssh could not start: ${output.exit.why}`);
      if (output.exit.kind === "signal") return UNREACHABLE;
      if (output.exit.code === SSH_LOST)
        return faultOf(decoder.decode(output.stderr));
      return { kind: "ran", output };
    },
    handFile,
    hand,
  };
};
