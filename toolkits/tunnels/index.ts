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
  runFor,
  shellLine,
  sleep,
  standsIn,
  succeeded,
  text,
  thrownWords,
  type Answer,
  type Ending,
  type Json,
  type Output,
  type Outcome,
  type RunFor,
  type Tend,
  type TendyId,
} from "tend";

const PERSON_MACHINE = "local";
const SCRIPT = "tunnels.script";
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

type Tunnel = { readonly port: number; readonly pid: number };

type Listed = Tunnel & {
  readonly by: string | null;
  readonly answering?: boolean;
};

type Remote = { readonly host: string; readonly user: string };

type Read<T> =
  | { readonly kind: "read"; readonly value: T }
  | { readonly kind: "refused"; readonly answer: Answer };

const read = <T>(value: T): Read<T> => ({ kind: "read", value });

const urlOf = (port: number): string => `http://localhost:${port}`;

const OPENER = "opener:";
const openerKey = (port: number): string => `${OPENER}${port}`;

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
    host.value === "" || user.value === ""
      ? null
      : { host: host.value, user: user.value },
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

type Work = { readonly asks?: string; readonly garden?: string };

// Whose work a run of the script is, as the tool beside the asker hands it to the one on the person's computer.
const workOf = (tend: Tend): Work => {
  const { by, unasked } = runFor(tend);
  const whose = by.kind === "tendy" ? by.tendy : NOBODY;
  return unasked === true ? { garden: whose } : { asks: whose };
};

const unaskedFor = (garden: string | undefined): RunFor => ({
  by:
    garden === undefined
      ? { kind: "tend" }
      : { kind: "tendy", tendy: garden as TendyId },
  unasked: true,
});

// Whose work a run for a tunnel is when nobody asks: its opener's, or once that has ended, the garden's it stood in.
const openersWork = (
  tend: Tend,
  by: string,
  garden: Json | undefined,
): RunFor =>
  unaskedFor(
    getTendy(tend.roster(), by as TendyId) !== null
      ? by
      : typeof garden === "string"
        ? garden
        : undefined,
  );

const askedIn = ({ asks, garden }: Work): Run => {
  if (asks === undefined) return { works: [unaskedFor(garden)] };
  return {
    works: [
      {
        by:
          asks === NOBODY
            ? { kind: "person" }
            : { kind: "tendy", tendy: asks as TendyId },
      },
    ],
  };
};

// Whose work the script runs for, where one of several is enough, and the script that opened the tunnel it closes. That is null for a tunnel an earlier Tend opened, which did not keep it, and then the setting's own counts as the one.
type Run = {
  readonly works: readonly RunFor[];
  readonly opened?: string | null;
};

const mayRun = async (
  tend: Tend,
  script: string,
  works: Run["works"],
  former?: "ends",
): Promise<Answer> => {
  const answers = await Promise.all(
    works.map((work) =>
      tend.keptCommand({
        setting: SCRIPT,
        line: shellLine([script]),
        adds: "a port to open, `ls` to list, or `stop` and a port to close",
        cwd: "/",
        for: work,
        ...(former === undefined ? {} : { former }),
      }),
    ),
  );
  return answers.find((one) => one.kind === "done") ?? answers[0]!;
};

// The script as one call read it, so each run of that call is the one that may run, whatever the setting says by then. A tunnel is closed with the one that opened it where the setting's own may not run.
type Script = {
  readonly name: string;
  readonly run: (args: readonly string[]) => Promise<Output>;
};

const scriptFor = async (
  tend: Tend,
  { works, opened }: Run,
): Promise<Read<Script>> => {
  const script = settingOf(tend, SCRIPT);
  if (script.kind === "refused") return script;
  const remote = remoteOf(tend);
  if (remote.kind === "refused") return remote;
  if (remote.value === null)
    return {
      kind: "refused",
      answer: refused(
        "invalid",
        `the tunnel script needs the remote host and user: set ${HOST} and ${USER} in Home's settings`,
      ),
    };
  const may = await mayRun(tend, script.value, works);
  const opener = opened ?? script.value;
  // A call that has just put the opener to Safety waits for that answer.
  const waits =
    opener === script.value && works.every((one) => one.unasked !== true);
  const closes =
    may.kind !== "done" &&
    opened !== undefined &&
    !waits &&
    (await mayRun(tend, opener, works, "ends")).kind === "done";
  if (may.kind !== "done" && !closes) return { kind: "refused", answer: may };
  const program = closes ? opener : script.value;
  const env = [
    ...handedOn(tend.world.env, ["PATH", "HOME"]),
    ["WORK_HOST", remote.value.host],
    ["WORK_USER", remote.value.user],
  ] as const;
  return read({
    name: program,
    run: (args) =>
      tend.world.processes.run(
        { program, args, cwd: "/", env, stdin: new Uint8Array() },
        tend.signal,
      ),
  });
};

const onlyUnreviewed = async (
  tend: Tend,
  works: Run["works"],
): Promise<boolean> => {
  const script = settingOf(tend, SCRIPT);
  return (
    script.kind !== "refused" &&
    (await mayRun(tend, script.value, works, "ends")).kind === "done"
  );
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

// What closing needs once the opener has ended: the process, the script that opened it, and the garden the opener stood in.
const keepOpener = async (
  tend: Tend,
  port: number,
  pid: number,
  by: string,
  script: Script,
): Promise<Answer> => {
  const entry = getTendy(tend.roster(), by as TendyId);
  const written =
    by === NOBODY
      ? await tend.store.remove(openerKey(port))
      : await tend.store.put(openerKey(port), {
          by,
          pid,
          script: script.name,
          ...(entry === null ? {} : { garden: standsIn(entry) }),
        });
  return keptOrRefused(written, done("url", urlOf(port)));
};

const tunnelsIn = (stdout: string): Tunnel[] =>
  stdout
    .split("\n")
    .flatMap((line) => {
      const found = /^\s*:(\d+)\s+PID\s+(\d+)\s*$/.exec(line);
      return found === null
        ? []
        : [{ port: Number(found[1]), pid: Number(found[2]) }];
    })
    .sort((left, right) => left.port - right.port);

const processes = async (
  script: Script,
): Promise<Read<ReadonlyMap<number, number>>> => {
  const ran = await script.run(["ls"]);
  if (!succeeded(ran))
    return {
      kind: "refused",
      answer: refused("unreachable", `tunnel ls failed: ${said(ran)}`),
    };
  const rows = tunnelsIn(new TextDecoder().decode(ran.stdout));
  return read(new Map(rows.map(({ port, pid }) => [port, pid])));
};

const lastSilence = async (
  tend: Tend,
  port: number,
  phase: "start" | "check",
): Promise<string | null> => {
  const probe = {
    method: "GET",
    url: `${urlOf(port)}/`,
    socket: null,
    headers: [],
    body: new Uint8Array(),
    redirects: "answer",
  } as const;
  const late = new AbortController();
  const timer = tend.world.clock.setTimeout(
    () => late.abort(new Error("it did not answer in time")),
    ANSWER_WITHIN_MS,
  );
  const within = AbortSignal.any([tend.signal, late.signal]);
  let why = "it was never asked";
  try {
    while (!within.aborted) {
      const sent = await tend.world.http
        .send(probe, within)
        .catch(
          (error: unknown) =>
            ({ kind: "unreachable", why: thrownWords(error) }) as const,
        );
      if (sent.kind === "response") return null;
      if (phase === "check") return sent.why;
      why = sent.why;
      await sleep(tend.world.clock, PROBE_EVERY_MS, within).catch(
        () => undefined,
      );
    }
    return why;
  } finally {
    tend.world.clock.clearTimeout(timer);
  }
};

const open = async (
  tend: Tend,
  port: number,
  by: string,
  run: Run,
): Promise<Answer> => {
  const script = await scriptFor(tend, run);
  if (script.kind === "refused") return script.answer;
  const ran = await script.value.run([String(port)]);
  const opening = /\b(already )?up \(PID (\d+)\)/.exec(
    new TextDecoder().decode(ran.stdout),
  );
  if (!succeeded(ran) || opening === null)
    return refused(
      "unreachable",
      `The tunnel on :${port} did not come up: ${said(ran)}`,
    );
  const listed = await processes(script.value);
  if (listed.kind === "refused") return listed.answer;
  const reused = opening[1] !== undefined;
  const pid = Number(opening[2]);
  if (listed.value.get(port) !== pid)
    return refused("unreachable", `The tunnel on :${port} did not stay up.`);
  const silent = await lastSilence(tend, port, reused ? "check" : "start");
  if (silent === null)
    return reused
      ? done("url", urlOf(port))
      : keepOpener(tend, port, pid, by, script.value);
  if (reused)
    return refused(
      "unreachable",
      `The existing tunnel on :${port} is still running, but ${urlOf(port)} did not answer (${silent}). Check the remote server.`,
    );
  const stopped = await stopMatching(tend, port, pid, script.value);
  const left =
    stopped.kind !== "done"
      ? `it could not be stopped: ${refusalWords(stopped)}`
      : stopped.done["closed"] === port
        ? "it was stopped"
        : "the original tunnel was already gone";
  return refused(
    "unreachable",
    `The tunnel on :${port} started, but nothing answered on ${urlOf(port)} within ${ANSWER_WITHIN_MS / 1000} s (${silent}), so ${left}. Check the server runs on the remote machine and that ${USER} is your user there.`,
  );
};

const close = async (
  tend: Tend,
  port: number,
  script: Script,
): Promise<Answer> => {
  const ran = await script.run(["stop", String(port)]);
  const closed = succeeded(ran) || said(ran).startsWith("No tunnel on ");
  if (!closed)
    return refused(
      "unreachable",
      `The tunnel on :${port} could not be stopped: ${said(ran)}`,
    );
  return keptOrRefused(
    await tend.store.remove(openerKey(port)),
    done("closed", port),
  );
};

const MODES = ["list", "watch", "cleanup"] as const;

const list = async (
  tend: Tend,
  mode: (typeof MODES)[number],
  run: Run,
): Promise<Answer> => {
  const remote = remoteOf(tend);
  if (remote.kind === "refused") return remote.answer;
  if (remote.value === null) return done("tunnels", []);
  const keys = (await tend.store.keys()).filter((key) =>
    key.startsWith(OPENER),
  );
  const owned = new Map<number, { pid: number; by: string }>();
  const works: RunFor[] = [];
  for (const key of keys) {
    const held = await tend.store.get(key);
    const port = Number(key.slice(OPENER.length));
    if (
      isRecord(held) &&
      typeof held.by === "string" &&
      typeof held.pid === "number" &&
      portRefusal(port) === null
    ) {
      owned.set(port, { by: held.by, pid: held.pid });
      works.push(openersWork(tend, held.by, held.garden));
    }
  }
  // What a Tendy opened is kept here, so its ending reads it without the script, which closeOwned runs to see that the process is still the one it opened.
  if (mode === "cleanup")
    return done(
      "tunnels",
      [...owned].map(([port, held]) => ({ port, url: urlOf(port), ...held })),
    );
  if (mode === "watch" && owned.size === 0) return done("tunnels", []);
  // No one asks for the watch, so it runs the script for those whose tunnels it looks at.
  const script = await scriptFor(tend, mode === "watch" ? { works } : run);
  if (script.kind === "refused")
    return mode === "watch" && (await onlyUnreviewed(tend, works))
      ? done("unreviewed", SCRIPT)
      : script.answer;
  const up = await processes(script.value);
  if (up.kind === "refused") return up.answer;
  const ports = mode === "watch" ? owned.keys() : up.value.keys();
  const listed = await Promise.all(
    [...ports].map(async (port): Promise<Json> => {
      const pid = mode === "watch" ? owned.get(port)!.pid : up.value.get(port)!;
      const held = owned.get(port);
      const opener = held?.pid === pid ? held.by : null;
      const link = { port, pid, url: urlOf(port), by: opener };
      if (opener === null) return link;
      const running = up.value.get(port) === pid;
      return {
        ...link,
        answering: running && (await lastSilence(tend, port, "check")) === null,
      };
    }),
  );
  return done("tunnels", listed);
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
  if (answer.kind !== "done" || "unreviewed" in answer.done)
    return outcomeOf(answer);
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

const openedWith = (kept: Json): Pick<Run, "opened"> =>
  isRecord(kept)
    ? { opened: typeof kept.script === "string" ? kept.script : null }
    : {};

const closeOwned = async (
  tend: Tend,
  { port, pid, by }: Tunnel & { readonly by: string },
): Promise<Answer> => {
  const kept = await tend.store.get(openerKey(port));
  if (!isRecord(kept) || kept.by !== by || kept.pid !== pid)
    return done("unchanged", port);
  const script = await scriptFor(tend, {
    works: [openersWork(tend, by, kept.garden)],
    ...openedWith(kept),
  });
  return script.kind === "refused"
    ? script.answer
    : stopMatching(tend, port, pid, script.value);
};

const stopMatching = async (
  tend: Tend,
  port: number,
  pid: number,
  script: Script,
): Promise<Answer> => {
  const up = await processes(script);
  if (up.kind === "refused") return up.answer;
  return up.value.get(port) === pid
    ? close(tend, port, script)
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

const WORK = {
  asks: {
    type: "string",
    optional: true,
    description:
      "The Tendy that asks, or an empty string when the person does. Left out when no one asked, as for a listener, an ended hook, another toolkit or a board source.",
  },
  garden: {
    type: "string",
    optional: true,
    description: "The garden whose work it is, when no one asked.",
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
      id: SCRIPT,
      label: "The tunnel script on this Mac",
      default: "tunnel",
      control: { kind: "text", trims: true },
      refuses: refusesNothing,
      critical: {
        why: "it names the script run on this Mac",
        runs: "reviewed",
      },
    },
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
      label: "Your user on the remote machine",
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
        onComputer(tend, OPEN_HERE, {
          port: input.port,
          by: openerOf(tend),
          ...workOf(tend),
        }),
    },
    closeTunnel: {
      says: "Stops the tunnel on a port; one that is not up is already closed.",
      input: portInput,
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend, input) =>
        portRefusal(input.port) ??
        onComputer(tend, CLOSE_HERE, { port: input.port, ...workOf(tend) }),
    },
    list: {
      says: "Lists tunnel processes by port and opener (by). For tunnels opened by a Tendy, answering says whether the local URL returned HTTP now. Other processes are listed without probing them.",
      input: {},
      onlyReads: true,
      calledBy: "anyone",
      call: (tend) =>
        onComputer(tend, LIST_HERE, { mode: "list", ...workOf(tend) }),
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
        ...WORK,
      },
      onlyReads: false,
      calledBy: "toolkits",
      call: (tend, input) =>
        onPort(tend, input.port, () =>
          open(tend, input.port, input.by, askedIn(input)),
        ),
    },
    closeHere: {
      says: "Stops the tunnel on a port on this machine; tunnels.closeTunnel runs it on the person's computer.",
      input: { ...portInput, ...WORK },
      onlyReads: false,
      calledBy: "toolkits",
      call: (tend, input) =>
        onPort(tend, input.port, async () => {
          const script = await scriptFor(tend, {
            ...askedIn(input),
            ...openedWith(await tend.store.get(openerKey(input.port))),
          });
          return script.kind === "refused"
            ? script.answer
            : close(tend, input.port, script.value);
        }),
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
      input: { mode: { type: "string", enum: MODES }, ...WORK },
      onlyReads: true,
      calledBy: "toolkits",
      call: (tend, input) => list(tend, input.mode, askedIn(input)),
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
