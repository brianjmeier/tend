import {
  defineToolkit,
  getTendy,
  outcomeOf,
  done,
  handedOn,
  isRecord,
  placeWordsOf,
  refused,
  refusesNothing,
  sleep,
  succeeded,
  text,
  thrownWords,
  type Answer,
  type Ending,
  type Json,
  type Output,
  type Outcome,
  type Tend,
} from "tend";

const PERSON_MACHINE = "local";
const HOST = "tunnels.host";
const USER = "tunnels.user";
const OPEN_HERE = "tunnels.openHere";
const CLOSE_HERE = "tunnels.closeHere";
const CLOSE_OWNED_HERE = "tunnels.closeOwnedHere";
const LIST_HERE = "tunnels.listHere";
const NOBODY = "";
const LOWEST = 1024;
const HIGHEST = 65535;
const PROBE_EVERY_MS = 500;
const ANSWER_WITHIN_MS = 15_000;

// Each tunnel is an ssh that runs by itself, also after Tend stops, and answers on a control socket in the toolkit's folder. The socket is named from that folder, because a whole path can be longer than a socket's name may be.
const socketOf = (port: number): string => `${port}.ssh`;

// The program behind ssh, such as a proxy, keeps stderr open for as long as the tunnel is up, so what they say goes to a file.
export const START = `said=$1; shift
ssh "$@" </dev/null >/dev/null 2>"$said"
ended=$?
cat "$said" >&2
exit "$ended"`;

type Tunnel = { readonly port: number; readonly pid: number };

type Listed = Tunnel & {
  readonly by: string | null;
  readonly answering?: boolean;
};

type Remote = { readonly host: string; readonly user: string | null };

type Read<T> =
  | { readonly kind: "read"; readonly value: T }
  | { readonly kind: "refused"; readonly answer: Answer };

const read = <T>(value: T): Read<T> => ({ kind: "read", value });

const urlOf = (port: number): string => `http://localhost:${port}`;

const OPENER = "opened:";
// Before 0.0.23 a script opened each tunnel. Its ssh has no socket here and outlives the update, so its record is still read.
const EARLIER = "opener:";
const openerKey = (port: number): string => `${OPENER}${port}`;
const earlierKey = (port: number): string => `${EARLIER}${port}`;

const portRefusal = (port: number): Answer | null =>
  Number.isInteger(port) && port >= LOWEST && port <= HIGHEST
    ? null
    : refused(
        "invalid",
        `${port} is no port a tunnel takes: ask for a whole number from ${LOWEST} to ${HIGHEST}`,
      );

const settingOf = (tend: Tend, id: string): Read<string> => {
  const setting = tend.setting(id, text);
  return setting.kind === "value"
    ? read(setting.value.trim())
    : {
        kind: "refused",
        answer: { kind: "refused", refusal: setting.refusal },
      };
};

const remoteOf = (tend: Tend): Read<Remote | null> => {
  const host = settingOf(tend, HOST);
  if (host.kind === "refused") return host;
  const user = settingOf(tend, USER);
  if (user.kind === "refused") return user;
  return read(
    host.value === ""
      ? null
      : { host: host.value, user: user.value === "" ? null : user.value },
  );
};

const said = (output: Output): string => {
  const decoder = new TextDecoder();
  const words =
    `${decoder.decode(output.stdout)}${decoder.decode(output.stderr)}`.trim();
  return output.exit.kind === "not-started"
    ? `${output.exit.why} ${words}`.trim()
    : words;
};

const inFolder = (tend: Tend): Read<string> =>
  tend.folder.kind === "refused"
    ? { kind: "refused", answer: refused("denied", tend.folder.why) }
    : read(tend.folder.path);

const running = (
  tend: Tend,
  cwd: string,
  program: string,
  args: readonly string[],
): Promise<Output> =>
  tend.world.processes.run(
    {
      program,
      args,
      cwd,
      env: handedOn(tend.world.env, [
        "PATH",
        "HOME",
        "USER",
        "LOGNAME",
        "SSH_AUTH_SOCK",
      ]),
      stdin: new Uint8Array(),
    },
    tend.signal,
  );

// Only the socket says which tunnel this is, so ssh reads no config and the host it asks for goes unused.
const asked = (
  tend: Tend,
  folder: string,
  port: number,
  ...what: readonly ["check"] | ["exit"] | ["forward", "-L", string]
): Promise<Output> =>
  running(tend, folder, "ssh", [
    "-F",
    "none",
    "-S",
    socketOf(port),
    "-O",
    ...what,
    "tend",
  ]);

type Holder = { readonly pid: number; readonly name: string };

// Who listens on this port, as far as this computer says: none where it has no lsof, or where another user's program does.
const holdersOf = async (
  tend: Tend,
  folder: string,
  port: number,
): Promise<readonly Holder[]> => {
  const ran = await running(tend, folder, "lsof", [
    "-nP",
    `-iTCP:${port}`,
    "-sTCP:LISTEN",
    "-Fpc",
  ]);
  const listed = new TextDecoder().decode(ran.stdout);
  return [...listed.matchAll(/^p(\d+)\nc(.*)$/gm)].map(([, pid, name]) => ({
    pid: Number(pid),
    name: name!,
  }));
};

// A process number is used again once its process is gone, so the one kept counts as Tend's only while it is an ssh that listens on the port it was kept for.
const keptUpOn = async (
  tend: Tend,
  folder: string,
  port: number,
): Promise<number | null> => {
  const kept = await keptOn(tend, port);
  if (kept === null) return null;
  const holders = await holdersOf(tend, folder, port);
  return holders.some((one) => one.pid === kept.pid && one.name === "ssh")
    ? kept.pid
    : null;
};

// The process of the tunnel up on this port, or null when none is.
const upOn = async (tend: Tend, port: number): Promise<Read<number | null>> => {
  const folder = inFolder(tend);
  if (folder.kind === "refused") return folder;
  const answering = await onSocket(tend, folder.value, port);
  return answering.kind === "refused" || answering.value !== null
    ? answering
    : read(await keptUpOn(tend, folder.value, port));
};

// The process that answers on this port's socket, or null when none does.
const onSocket = async (
  tend: Tend,
  folder: string,
  port: number,
): Promise<Read<number | null>> => {
  if (
    (await tend.world.files.kind(`${folder}/${socketOf(port)}`)).kind ===
    "missing"
  )
    return read(null);
  const ran = await asked(tend, folder, port, "check");
  if (ran.exit.kind !== "code")
    return {
      kind: "refused",
      answer: refused(
        "unreachable",
        `ssh could not say whether the tunnel on :${port} is up: ${said(ran)}`,
      ),
    };
  const pid = /\(pid=(\d+)\)/.exec(said(ran))?.[1];
  return read(succeeded(ran) && pid !== undefined ? Number(pid) : null);
};

const LOOPBACK = ["127.0.0.1", "[::1]"] as const;

// A program on this port that ssh would hide, or share localhost with, because a browser can take localhost for either address. One that takes the call and says nothing is there too.
const isTaken = async (tend: Tend, port: number): Promise<boolean> => {
  const there = await Promise.all(
    LOOPBACK.map((address) =>
      inTime(tend, (within) =>
        tend.world.http.send(asking(`http://${address}:${port}/`), within).then(
          (sent) => sent.kind !== "unreachable",
          () => true,
        ),
      ),
    ),
  );
  return there.includes(true);
};

// A computer without IPv6 has only the first address.
const forwarded = async (
  tend: Tend,
  folder: string,
  port: number,
): Promise<boolean> => {
  const [first] = await Promise.all(
    LOOPBACK.map(async (address) =>
      succeeded(
        await asked(
          tend,
          folder,
          port,
          "forward",
          "-L",
          `${address}:${port}:localhost:${port}`,
        ),
      ),
    ),
  );
  return first === true;
};

const start = async (
  tend: Tend,
  port: number,
  { host, user }: Remote,
): Promise<Read<number>> => {
  const failed = (why: string): Read<never> => ({
    kind: "refused",
    answer: refused("unreachable", `The tunnel on :${port} ${why}`),
  });
  const folder = inFolder(tend);
  if (folder.kind === "refused") return folder;
  const taken = async (): Promise<Read<never>> => {
    const holders = await holdersOf(tend, folder.value, port);
    const names = holders.map(({ pid, name }) => `${name} (process ${pid})`);
    return failed(
      `did not come up: another program on this computer already has port ${port}${names.length === 0 ? "" : `: ${names.join(", ")}`}`,
    );
  };
  if (await isTaken(tend, port)) return taken();
  // An ssh that was killed leaves its socket behind, and the next one would not listen on it.
  await tend.world.files.remove(`${folder.value}/${socketOf(port)}`);
  // The port is forwarded once ssh is up, because the forwards of the person's own config are cleared, and that clears one named here too.
  const ran = await running(tend, folder.value, "/bin/sh", [
    "-c",
    START,
    "sh",
    `${port}.log`,
    "-f",
    "-N",
    "-T",
    "-M",
    "-S",
    socketOf(port),
    ...[
      "ClearAllForwardings=yes",
      "ControlPersist=no",
      "BatchMode=yes",
      "ConnectTimeout=30",
      "ServerAliveInterval=5",
      "ServerAliveCountMax=4",
      "LogLevel=ERROR",
    ].flatMap((option) => ["-o", option]),
    ...(user === null ? [] : ["-l", user]),
    "--",
    host,
  ]);
  if (!succeeded(ran)) return failed(`did not come up: ${said(ran)}`);
  const pid = await upOn(tend, port);
  if (pid.kind === "refused") return pid;
  if (pid.value === null) return failed("did not stay up.");
  if (await forwarded(tend, folder.value, port)) return read(pid.value);
  await asked(tend, folder.value, port, "exit");
  await hasEnded(tend, folder.value, port, pid.value);
  return taken();
};

const keptOrRefused = (
  written: { readonly kind: string },
  answer: Answer,
): Answer =>
  written.kind === "written"
    ? answer
    : refused(
        "gone",
        "the call ended before the tunnels could keep who opened what",
      );

const keepOpener = async (
  tend: Tend,
  port: number,
  pid: number,
  by: string,
  answered: boolean,
): Promise<Answer> =>
  keptOrRefused(
    await tend.store.put(openerKey(port), { by, pid, answered }),
    done("url", urlOf(port)),
  );

// The watch looks at a tunnel only once its address has answered.
type Kept = Tunnel & { readonly by: string; readonly answered: boolean };

const keptOn = async (tend: Tend, port: number): Promise<Kept | null> => {
  const held =
    (await tend.store.get(openerKey(port))) ??
    (await tend.store.get(earlierKey(port)));
  // An earlier record was kept only once its tunnel had answered, and does not say so.
  return isRecord(held) &&
    typeof held.by === "string" &&
    typeof held.pid === "number"
    ? { port, pid: held.pid, by: held.by, answered: held.answered !== false }
    : null;
};

const forget = async (
  tend: Tend,
  port: number,
  answer: Answer,
): Promise<Answer> => {
  await tend.store.remove(earlierKey(port));
  return keptOrRefused(await tend.store.remove(openerKey(port)), answer);
};

const asking = (url: string) =>
  ({
    method: "GET",
    url,
    socket: null,
    headers: [],
    body: new Uint8Array(),
    redirects: "answer",
  }) as const;

const inTime = async <T>(
  tend: Tend,
  work: (within: AbortSignal) => Promise<T>,
): Promise<T> => {
  const late = new AbortController();
  const timer = tend.world.clock.setTimeout(
    () => late.abort(new Error("it did not answer in time")),
    ANSWER_WITHIN_MS,
  );
  try {
    return await work(AbortSignal.any([tend.signal, late.signal]));
  } finally {
    tend.world.clock.clearTimeout(timer);
  }
};

// Looks again and again until a look says it is done, and answers whether one did before the time ran out.
const until = (
  tend: Tend,
  look: (within: AbortSignal) => Promise<boolean>,
): Promise<boolean> =>
  inTime(tend, async (within) => {
    while (!within.aborted) {
      if (await look(within)) return true;
      await sleep(tend.world.clock, PROBE_EVERY_MS, within).catch(
        () => undefined,
      );
    }
    return false;
  });

const lastSilence = async (
  tend: Tend,
  port: number,
  phase: "start" | "check",
): Promise<string | null> => {
  let why: string | null = "it was never asked";
  await until(tend, async (within) => {
    const sent = await tend.world.http
      .send(asking(`${urlOf(port)}/`), within)
      .catch(
        (error: unknown) =>
          ({ kind: "unreachable", why: thrownWords(error) }) as const,
      );
    why = sent.kind === "response" ? null : sent.why;
    return why === null || phase === "check";
  });
  return why;
};

// An ssh is asked to stop, and holds the port until it has.
const hasEnded = (
  tend: Tend,
  folder: string,
  port: number,
  pid: number,
): Promise<boolean> =>
  until(tend, async () =>
    (await holdersOf(tend, folder, port)).every((one) => one.pid !== pid),
  );

const open = async (tend: Tend, port: number, by: string): Promise<Answer> => {
  const remote = remoteOf(tend);
  if (remote.kind === "refused") return remote.answer;
  if (remote.value === null)
    return refused(
      "invalid",
      `a tunnel needs the ssh host of the remote machine: set ${HOST} in Home's settings`,
    );
  const before = await upOn(tend, port);
  if (before.kind === "refused") return before.answer;
  const known = await keptOn(tend, port);
  if (before.value !== null && known?.pid !== before.value) {
    // An open that was cut off left an ssh nobody was kept for, which may forward nothing yet.
    const cleared = await close(tend, port);
    if (cleared.kind !== "done") return cleared;
  } else if (known !== null && before.value !== null) {
    const silent = await lastSilence(tend, port, "check");
    return silent === null
      ? keepOpener(tend, port, known.pid, known.by, true)
      : refused(
          "unreachable",
          `The existing tunnel on :${port} is still running, but ${urlOf(port)} did not answer (${silent}). Check the remote server.`,
        );
  }
  const pid = await start(tend, port, remote.value);
  if (pid.kind === "refused") return pid.answer;
  // Kept before the wait for an answer, so a tunnel left up by a call that is cut off still has its opener.
  const kept = await keepOpener(tend, port, pid.value, by, false);
  if (kept.kind !== "done") return kept;
  const silent = await lastSilence(tend, port, "start");
  if (silent === null) return keepOpener(tend, port, pid.value, by, true);
  const stopped = await stopMatching(tend, port, pid.value);
  const left =
    stopped.kind !== "done"
      ? `it could not be stopped: ${refusalWords(stopped)}`
      : stopped.done["closed"] === port
        ? "it was stopped"
        : "the original tunnel was already gone";
  return refused(
    "unreachable",
    `The tunnel on :${port} started, but nothing answered on ${urlOf(port)} within ${ANSWER_WITHIN_MS / 1000} s (${silent}), so ${left}. Check the server runs on the remote machine.`,
  );
};

const close = async (tend: Tend, port: number): Promise<Answer> => {
  const folder = inFolder(tend);
  if (folder.kind === "refused") return folder.answer;
  const answering = await onSocket(tend, folder.value, port);
  if (answering.kind === "refused") return answering.answer;
  const pid = answering.value ?? (await keptUpOn(tend, folder.value, port));
  if (pid !== null) {
    const ran =
      answering.value === null
        ? await running(tend, folder.value, "kill", [String(pid)])
        : await asked(tend, folder.value, port, "exit");
    if (!succeeded(ran))
      return refused(
        "unreachable",
        `The tunnel on :${port} could not be stopped: ${said(ran)}`,
      );
    if (!(await hasEnded(tend, folder.value, port, pid)))
      return refused(
        "unreachable",
        `The tunnel on :${port} was asked to stop and still runs (process ${pid}). Try again in a moment.`,
      );
  }
  return forget(tend, port, done("closed", port));
};

const MODES = ["list", "watch", "cleanup"] as const;

const list = async (
  tend: Tend,
  mode: (typeof MODES)[number],
): Promise<Answer> => {
  const named = (await tend.store.keys()).flatMap((key) =>
    [OPENER, EARLIER]
      .filter((prefix) => key.startsWith(prefix))
      .map((prefix) => Number(key.slice(prefix.length))),
  );
  const ports = [...new Set(named)]
    .filter((port) => portRefusal(port) === null)
    .sort((left, right) => left - right);
  const kept = (
    await Promise.all(ports.map((port) => keptOn(tend, port)))
  ).filter((one): one is Kept => one !== null);
  const opened = kept.filter((one) => one.by !== NOBODY);
  if (mode === "cleanup")
    return done(
      "tunnels",
      opened.map(({ port, pid, by }) => ({ port, pid, by, url: urlOf(port) })),
    );
  const listed = await Promise.all(
    (mode === "watch" ? opened.filter((one) => one.answered) : kept).map(
      async ({ port, pid, by }): Promise<Read<Json | null>> => {
        const up = await upOn(tend, port);
        if (up.kind === "refused") return up;
        const url = urlOf(port);
        if (mode === "list" && up.value === null) return read(null);
        if (by === NOBODY || (mode === "list" && up.value !== pid))
          return read({ port, pid: up.value, url, by: null });
        const answering =
          up.value === pid && (await lastSilence(tend, port, "check")) === null;
        return read({ port, pid, url, by, answering });
      },
    ),
  );
  const unread = listed.find((one) => one.kind === "refused");
  if (unread !== undefined) return unread.answer;
  return done(
    "tunnels",
    listed.flatMap((one) =>
      one.kind === "read" && one.value !== null ? [one.value] : [],
    ),
  );
};

const NO_ROOT =
  "no Tendy is the root yet, so a tunnel has no machine to open on: tunnels open on the person's computer";

const tunnelMachine = (tend: Tend): string | null =>
  tend.roster().entries.some((entry) => entry.parent === null)
    ? PERSON_MACHINE
    : null;

const onComputer = (tend: Tend, call: string, input: Json): Promise<Answer> => {
  const machine = tunnelMachine(tend);
  return machine === null
    ? Promise.resolve(refused({ kind: "unknown", closest: [] }, NO_ROOT))
    : tend.onMachine(machine, call, input);
};

const openerOf = (tend: Tend): string =>
  tend.caller.who.kind === "tendy" ? tend.caller.who.tendy : NOBODY;

const refusalWords = (answer: Answer): string =>
  answer.kind === "refused" ? answer.refusal.why : `it answered ${answer.kind}`;

const listedIn = (answer: Answer): readonly Listed[] =>
  answer.kind === "done" && Array.isArray(answer.done.tunnels)
    ? (answer.done.tunnels as readonly Listed[])
    : [];

const namesItsMachine = (answer: Answer): boolean =>
  answer.kind === "refused" && answer.refusal.kind.kind === "machine";

const watch = async (tend: Tend): Promise<Outcome> => {
  const answer = await onComputer(tend, LIST_HERE, { mode: "watch" });
  if (answer.kind !== "done") return outcomeOf(answer);
  const previous = await tend.store.get("unreachable");
  const told = new Set(Array.isArray(previous) ? previous : []);
  const down: string[] = [];
  for (const { port, pid, by, answering } of listedIn(answer)) {
    if (answering !== false) continue;
    const owner = tend.roster().entries.find((one) => one.id === by);
    if (!owner) continue;
    const key = `${port}/${pid}/${owner.id}`;
    if (!told.has(key)) {
      const notified = await tend.mail(
        owner.id,
        `Your tunnel at ${urlOf(port)} stopped answering. Check the remote server and call tunnels.tunnel again before sharing this link.`,
      );
      if (notified.kind === "refused") return outcomeOf(notified);
    }
    down.push(key);
  }
  if (down.length !== told.size || down.some((key) => !told.has(key)))
    await tend.store.put("unreachable", down);
  return { kind: "settled" };
};

const stayUpOn = (machine: string, answers: readonly Answer[]): string =>
  answers.every(namesItsMachine)
    ? "stay up"
    : `stay up on ${placeWordsOf(machine)}`;

const onPort = async (
  tend: Tend,
  port: number,
  action: () => Promise<Answer>,
): Promise<Answer> => {
  const invalid = portRefusal(port);
  if (invalid !== null) return invalid;
  if (tend.folder.kind === "refused") return refused("denied", tend.folder.why);
  const held = await tend.world.files.lock(
    `${tend.folder.path}/${port}.lock`,
    "tunnels",
  );
  if (held.kind === "held")
    return refused(
      "unreachable",
      `The tunnel on :${port} is changing. Try again when it finishes.`,
    );
  try {
    return await action();
  } finally {
    await held.lock.release();
  }
};

const closeOwned = async (
  tend: Tend,
  { port, pid, by }: Tunnel & { readonly by: string },
): Promise<Answer> => {
  const kept = await keptOn(tend, port);
  return kept === null || kept.by !== by || kept.pid !== pid
    ? done("unchanged", port)
    : stopMatching(tend, port, pid);
};

const stopMatching = async (
  tend: Tend,
  port: number,
  pid: number,
): Promise<Answer> => {
  const up = await upOn(tend, port);
  if (up.kind === "refused") return up.answer;
  if (up.value === pid) return close(tend, port);
  return up.value === null && (await keptOn(tend, port))?.pid === pid
    ? forget(tend, port, done("unchanged", port))
    : done("unchanged", port);
};

const closeOpenedBy = async (tend: Tend, { tendy }: Ending): Promise<void> => {
  const machine = tunnelMachine(tend);
  if (machine === null) return;
  const listed = await tend.onMachine(machine, LIST_HERE, { mode: "cleanup" });
  if (listed.kind !== "done")
    throw new Error(
      `its tunnels ${stayUpOn(machine, [listed])}, because ${refusalWords(listed)}`,
    );
  const ports = listedIn(listed).filter((one) => one.by === tendy);
  const closed = await Promise.all(
    ports.map(async ({ port, pid }) => ({
      port,
      answer: await tend.onMachine(machine, CLOSE_OWNED_HERE, {
        port,
        pid,
        by: tendy,
      }),
    })),
  );
  const left = closed.filter((one) => one.answer.kind !== "done");
  if (left.length > 0)
    throw new Error(
      `its tunnels on ${left.map((one) => `:${one.port}`).join(", ")} ${stayUpOn(
        machine,
        left.map((one) => one.answer),
      )}, because ${left.map((one) => refusalWords(one.answer)).join("; ")}`,
    );
};

const portInput = {
  port: {
    type: "number",
    description: `The remote machine's port to forward, from ${LOWEST} to ${HIGHEST}.`,
  },
} as const;

export default defineToolkit({
  id: "tunnels",
  name: "Tunnels",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [
    {
      shownOn: "page",
      job: "machines",
      id: HOST,
      label: "The remote machine the tunnels reach",
      default: "",
      control: { kind: "sshHost" },
      refuses: refusesNothing,
      critical: {
        why: "it decides which machine the tunnels reach",
        runs: "never",
      },
    },
    {
      shownOn: "page",
      job: "machines",
      id: USER,
      label: "Your user there, if your ssh config names none",
      default: "",
      control: { kind: "text", trims: true },
      refuses: refusesNothing,
      critical: {
        why: "it decides whose account on the remote machine the tunnels use",
        runs: "never",
      },
    },
  ],
  secrets: [],
  tools: {
    tunnel: {
      says: "When the person should open a server you run on the remote machine, forward its port: it answers the http://localhost:<port> that works on the person's computer once that address answers there. Give them that address, never the machine's own. Call it again before you hand the address out later: it checks the tunnel still answers.",
      input: portInput,
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend, input) =>
        portRefusal(input.port) ??
        onComputer(tend, OPEN_HERE, { port: input.port, by: openerOf(tend) }),
    },
    closeTunnel: {
      says: "Stops the tunnel on a port; one that is not up is already closed.",
      input: portInput,
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend, input) =>
        portRefusal(input.port) ??
        onComputer(tend, CLOSE_HERE, { port: input.port }),
    },
    list: {
      says: "Lists the tunnels Tend opened by port and opener (by). For one a Tendy opened, answering says whether the local URL returned HTTP now. One the person opened is listed without probing it.",
      input: {},
      onlyReads: true,
      calledBy: "anyone",
      call: (tend) => onComputer(tend, LIST_HERE, { mode: "list" }),
    },
    openHere: {
      says: "Opens the tunnel on this machine and keeps who opened it; tunnels.tunnel runs it on the person's computer.",
      input: {
        ...portInput,
        by: {
          type: "string",
          description:
            "The Tendy that keeps it, or an empty string when none does.",
        },
      },
      onlyReads: false,
      calledBy: "toolkits",
      call: (tend, input) =>
        onPort(tend, input.port, () => open(tend, input.port, input.by)),
    },
    closeHere: {
      says: "Stops the tunnel on a port on this machine; tunnels.closeTunnel runs it on the person's computer.",
      input: portInput,
      onlyReads: false,
      calledBy: "toolkits",
      call: (tend, input) =>
        onPort(tend, input.port, () => close(tend, input.port)),
    },
    closeOwnedHere: {
      says: "Closes a tunnel only if the same Tendy still owns the process on this port.",
      input: { ...portInput, pid: "number", by: "string" },
      onlyReads: false,
      calledBy: "toolkits",
      call: (tend, input) =>
        onPort(tend, input.port, () => closeOwned(tend, input)),
    },
    listHere: {
      says: "Every tunnel up on this machine, with who opened it; tunnels.list runs it on the person's computer.",
      input: { mode: { type: "string", enum: MODES } },
      onlyReads: true,
      calledBy: "toolkits",
      call: (tend, input) => list(tend, input.mode),
    },
  },
  listens: [
    {
      id: "watch",
      every: 60_000,
      when: async (tend) =>
        tend.caller.kind === "tendy" &&
        getTendy(tend.roster(), tend.caller.who.tendy)?.parent === null
          ? true
          : null,
      then: watch,
    },
  ],
  words: {},
  publishes: {},
  base: false,
  supervises: null,
  skills: [
    {
      name: "tunnels",
      description: "Read this before you show the person a server you run.",
      body: "Never hand the person a localhost address of yours: open a server you run with `tunnels.tunnel` and give them its address.",
    },
  ],
  components: {},
  results: [],
  ended: closeOpenedBy,
});
