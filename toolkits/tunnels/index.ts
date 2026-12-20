import {
  defineToolkit,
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
  type Tend,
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

type Listed = Tunnel & { readonly by: Json };

type Remote = { readonly host: string; readonly user: string };

type Read<T> =
  | { readonly kind: "read"; readonly value: T }
  | { readonly kind: "refused"; readonly answer: Answer };

const read = <T>(value: T): Read<T> => ({ kind: "read", value });

const urlOf = (port: number): string => `http://localhost:${port}`;

const openerKey = (port: number): string => `opener:${port}`;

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

const runScript = async (
  tend: Tend,
  args: readonly string[],
): Promise<Read<Output>> => {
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
  const env = [
    ...handedOn(tend.world.env, ["PATH", "HOME"]),
    ["WORK_HOST", remote.value.host],
    ["WORK_USER", remote.value.user],
  ] as const;
  return read(
    await tend.world.processes.run(
      { program: script.value, args, cwd: "/", env, stdin: new Uint8Array() },
      tend.signal,
    ),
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

const keepOpener = async (
  tend: Tend,
  port: number,
  pid: number,
  by: string,
): Promise<Answer> => {
  const written =
    by === NOBODY
      ? await tend.store.remove(openerKey(port))
      : await tend.store.put(openerKey(port), { by, pid });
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

const lastSilence = async (
  tend: Tend,
  port: number,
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

const open = async (tend: Tend, port: number, by: string): Promise<Answer> => {
  const ran = await runScript(tend, [String(port)]);
  if (ran.kind === "refused") return ran.answer;
  const pid = /\bup \(PID (\d+)\)/.exec(
    new TextDecoder().decode(ran.value.stdout),
  );
  if (!succeeded(ran.value) || pid === null)
    return refused(
      "unreachable",
      `The tunnel on :${port} did not come up: ${said(ran.value)}`,
    );
  const listed = await runScript(tend, ["ls"]);
  if (listed.kind === "refused") return listed.answer;
  if (!succeeded(listed.value))
    return refused("unreachable", `tunnel ls failed: ${said(listed.value)}`);
  const found = tunnelsIn(new TextDecoder().decode(listed.value.stdout));
  if (!found.some((one) => one.port === port && one.pid === Number(pid[1])))
    return refused("unreachable", `The tunnel on :${port} did not stay up.`);
  const silent = await lastSilence(tend, port);
  if (silent !== null) {
    const stopped = await close(tend, port);
    const left =
      stopped.kind === "done"
        ? "it was stopped"
        : `it could not be stopped: ${refusalWords(stopped)}`;
    return refused(
      "unreachable",
      `The tunnel on :${port} started, but nothing answered on ${urlOf(port)} within ${ANSWER_WITHIN_MS / 1000} s (${silent}), so ${left}. Check the server runs on the remote machine and that ${USER} is your user there.`,
    );
  }
  return keepOpener(tend, port, Number(pid[1]), by);
};

const close = async (tend: Tend, port: number): Promise<Answer> => {
  const ran = await runScript(tend, ["stop", String(port)]);
  if (ran.kind === "refused") return ran.answer;
  const closed =
    succeeded(ran.value) || said(ran.value).startsWith("No tunnel on ");
  if (!closed)
    return refused(
      "unreachable",
      `The tunnel on :${port} could not be stopped: ${said(ran.value)}`,
    );
  return keptOrRefused(
    await tend.store.remove(openerKey(port)),
    done("closed", port),
  );
};

const list = async (tend: Tend): Promise<Answer> => {
  const remote = remoteOf(tend);
  if (remote.kind === "refused") return remote.answer;
  if (remote.value === null) return done("tunnels", []);
  const ran = await runScript(tend, ["ls"]);
  if (ran.kind === "refused") return ran.answer;
  if (!succeeded(ran.value))
    return refused("unreachable", `tunnel ls failed: ${said(ran.value)}`);
  const up = tunnelsIn(new TextDecoder().decode(ran.value.stdout));
  const listed = await Promise.all(
    up.map(async ({ port, pid }): Promise<Json> => {
      const kept = await tend.store.get(openerKey(port));
      const by =
        isRecord(kept) && kept.pid === pid && typeof kept.by === "string"
          ? kept.by
          : null;
      return { port, pid, url: urlOf(port), by };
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
  { port, pid, by }: Listed,
): Promise<Answer> => {
  const kept = await tend.store.get(openerKey(port));
  if (!isRecord(kept) || kept.by !== by || kept.pid !== pid)
    return done("unchanged", port);
  const listed = await list(tend);
  if (listed.kind !== "done") return listed;
  if (
    !listedIn(listed).some(
      (one) => one.port === port && one.pid === pid && one.by === by,
    )
  )
    return done("unchanged", port);
  return close(tend, port);
};

const closeOpenedBy = async (tend: Tend, { tendy }: Ending): Promise<void> => {
  const machine = tunnelMachine(tend);
  if (machine === null) return;
  const listed = await tend.onMachine(machine, LIST_HERE, {});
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
  settings: [
    {
      shownOn: "page",
      id: SCRIPT,
      label: "The tunnel script on this Mac",
      default: "tunnel",
      control: { kind: "text", trims: true },
      refuses: refusesNothing,
      critical: { why: "it names the script run on this Mac" },
    },
    {
      shownOn: "page",
      id: HOST,
      label: "The remote machine the tunnels reach",
      default: "",
      control: { kind: "sshHost" },
      refuses: refusesNothing,
      critical: { why: "it decides which machine the tunnels reach" },
    },
    {
      shownOn: "page",
      id: USER,
      label: "Your user on the remote machine",
      default: "",
      control: { kind: "text", trims: true },
      refuses: refusesNothing,
      critical: {
        why: "it decides whose account on the remote machine the tunnels use",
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
      says: "Every tunnel that is up, by port, with the Tendy that opened it (by), if one did.",
      input: {},
      onlyReads: true,
      calledBy: "anyone",
      call: (tend) => onComputer(tend, LIST_HERE, {}),
    },
    openHere: {
      says: "Opens the tunnel on this machine and keeps who opened it; tunnels.tunnel runs it on the person's computer.",
      input: {
        ...portInput,
        by: {
          type: "string",
          description:
            "The Tendy that opens it, or an empty string when the person does.",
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
      input: {},
      onlyReads: true,
      calledBy: "toolkits",
      call: list,
    },
  },
  listens: [],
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
