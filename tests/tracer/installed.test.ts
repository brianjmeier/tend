import { afterAll, beforeAll, expect, test } from "bun:test";
import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

import { agentDocument } from "../../apps/install/src/agent-document";
import {
  startedBy,
  type Answer,
  type TendyLine,
} from "../../packages/protocol/src/index";
import { installUnder } from "../../packages/world/src/install";
import {
  MAIN,
  PROGRAM,
  programmed,
  sender,
  standingIn,
  waiting,
} from "./daemon";
import { scratch, type Scratch } from "./scratch";

const ROOT = resolve(import.meta.dir, "../..");
const STANDARD = 20;
const PRIORITY = "ps -o pri= -p $$; :";
const GIT = [
  "/usr/bin/git",
  ...["-c", "core.hooksPath=/dev/null"],
  ...["-c", "user.name=Bench", "-c", "user.email=bench@example.invalid"],
];

type Seen = Readonly<
  Record<"daemon" | "agent" | "git" | "terminal", readonly number[]>
>;

const label = `dev.tend.test.installed-${process.pid}`;
const domain = `gui/${process.getuid!()}`;
const launchctl = (...args: readonly string[]) =>
  Bun.spawnSync(["/bin/launchctl", ...args]);

const priorities = (text: string): readonly number[] =>
  text.trim().split(/\s+/).map(Number);

const appeared = async (path: string): Promise<string> => {
  const end = Date.now() + 20_000;
  while (Date.now() < end) {
    const text = await readFile(path, "utf8").catch(() => "");
    if (text !== "") return text;
    await Bun.sleep(20);
  }
  throw new Error(`${path} was never written`);
};

const repositoryIn = async (root: string): Promise<string> => {
  const seed = `${root}/seed`;
  await mkdir(seed);
  await writeFile(`${seed}/README`, "the shelf\n");
  for (const args of [
    ["init", "--quiet", "--initial-branch=main"],
    ["add", "."],
    ["commit", "--quiet", "-m", "first"],
  ])
    expect(Bun.spawnSync([...GIT, ...args], { cwd: seed }).exitCode).toBe(0);
  return `file://${seed}`;
};

/** Tend as launchd runs the installed one, with a Builder in its worktree and a terminal opened there. */
const installed = async (root: string): Promise<Seen> => {
  const [under, log] = [`${root}/u`, `${root}/daemon.log`];
  const plist = `${root}/${label}.plist`;
  const program = `${root}/program`;
  await mkdir(`${root}/bin`);
  await writeFile(
    `${root}/bin/git`,
    `#!/bin/sh\nps -o pri= -p $$ >> "${root}/git"\nexec /usr/bin/git "$@"\n`,
  );
  await writeFile(`${root}/.profile`, `PATH="${root}/bin:$PATH"\n`);
  await writeFile(
    program,
    PROGRAM.replace(
      "exec ",
      () =>
        `(${PRIORITY}; /bin/sh -c '${PRIORITY}') > "${root}/agent.writing"; mv "${root}/agent.writing" "${root}/agent"\nexec `,
    ),
  );
  await Promise.all([program, `${root}/bin/git`].map((at) => chmod(at, 0o755)));
  const repository = await repositoryIn(root);
  await writeFile(
    plist,
    agentDocument(
      { label, plist, logs: root, log },
      "dev.tend.test",
      [
        // launchd starts it again for as long as it is loaded, also after this test was killed and its folder is gone.
        ...["/bin/sh", "-c"],
        `[ -e "${plist}" ] || exec /bin/launchctl bootout ${domain}/${label}; exec "$0" "$@"`,
        ...["/usr/bin/env", "-i"],
        `HOME=${root}`,
        "PATH=/usr/bin:/bin",
        "SHELL=/bin/sh",
        process.execPath,
        MAIN,
        ...["--under", under, "--code", ROOT, "--build", "tracer"],
      ],
      "Interactive",
    ),
  );
  expect(launchctl("bootstrap", domain, plist).exitCode).toBe(0);
  const { socket } = installUnder(under);
  while (!(await appeared(log)).includes(socket)) await Bun.sleep(20);
  const app = await readFile(`${under}/credentials/app`, "utf8");
  await programmed(socket, app, standingIn(program, ["local"]));
  const send = sender(socket);
  const rpc = async (procedure: string, input: unknown): Promise<unknown> =>
    (await send("POST", `/v1/rpc/${procedure}`, app, input)).body;
  const { until } = await waiting(socket, app, AbortSignal.timeout(20_000));
  const [home] = (await until(
    "Home",
    () => rpc("tendies.list", {}),
    (all) => (all as readonly TendyLine[]).length > 0,
  )) as readonly TendyLine[];
  await rpc("settings.write", {
    tendy: home!.id,
    id: "repository",
    path: [],
    value: repository,
  });
  const builder = startedBy(
    (await rpc("tendies.start", {
      role: "builder",
      parent: home!.id,
      name: null,
      brief: "",
      machine: "local",
      route: null,
      works: { kind: "garden" },
      once: null,
      reads: { kind: "tip" },
      tells: "nobody",
      reach: "all",
    })) as Answer,
  );
  const agent = await appeared(`${root}/agent`);
  await rpc("terminals.open", {
    tendy: builder,
    lease: "shell",
    rows: 24,
    cols: 80,
  });
  await rpc("terminals.write", {
    tendy: builder,
    lease: "shell",
    bytes: Buffer.from(
      `/bin/sh -c '${PRIORITY}' > "${root}/shell.writing"; mv "${root}/shell.writing" "${root}/shell"\n`,
    ).toString("base64"),
  });
  const shell = await appeared(`${root}/shell`);
  const pid = /^\s*pid = (\d+)$/m.exec(
    launchctl("print", `${domain}/${label}`).stdout.toString(),
  )![1]!;
  return {
    daemon: priorities(
      Bun.spawnSync(["/bin/ps", "-o", "pri=", "-p", pid]).stdout.toString(),
    ),
    agent: priorities(agent),
    git: priorities(await appeared(`${root}/git`)),
    terminal: priorities(shell),
  };
};

let folder: Scratch;
let seen: Seen;

const onAMac = process.platform === "darwin";

beforeAll(async () => {
  if (!onAMac) return;
  folder = await scratch("/tmp/tend-installed-");
  seen = await installed(folder.root);
}, 40_000);

afterAll(async () => {
  if (!onAMac) return;
  launchctl("bootout", `${domain}/${label}`);
  await folder.end();
});

test.if(onAMac)(
  "launchd runs Tend above a Standard job, and its agents, their git and a terminal at one's priority",
  () => {
    expect(seen.agent).toHaveLength(2);
    expect(seen.git.length).toBeGreaterThan(3);
    expect(seen.terminal).toHaveLength(1);
    expect(Math.min(...seen.daemon)).toBeGreaterThan(STANDARD);
    expect(
      Math.max(...seen.agent, ...seen.git, ...seen.terminal),
    ).toBeLessThanOrEqual(STANDARD);
  },
);
