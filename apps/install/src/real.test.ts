import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { resolve } from "node:path";

import { infoPlist } from "../../pack/src/app";
import {
  installForHome,
  launchAgentOf,
} from "../../../packages/world/src/install";
import { realWorld } from "../../../packages/world/src/real";
import { daemonArguments, place, remove, type Asked } from "./index";
import { agentDocument } from "./agent-document";

const REPO = resolve(import.meta.dir, "../../..");
const PATH =
  process.env.PATH ??
  "/usr/bin:/bin:/usr/sbin:/sbin:/opt/homebrew/bin:/usr/local/bin";

type Scratch = {
  readonly root: string;
  readonly home: string;
  readonly asked: Asked;
  readonly build: string;
  readonly socket: string;
};

let scratch: Scratch;
let server: ReturnType<typeof Bun.serve> | null = null;

const exists = (path: string): Promise<boolean> =>
  stat(path).then(
    () => true,
    () => false,
  );

const git = (args: readonly string[], cwd: string): void => {
  const env = {
    PATH,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_AUTHOR_NAME: "Bench",
    GIT_AUTHOR_EMAIL: "bench@example.invalid",
    GIT_COMMITTER_NAME: "Bench",
    GIT_COMMITTER_EMAIL: "bench@example.invalid",
  };
  const ran = Bun.spawnSync(
    ["git", "-c", "core.hooksPath=/dev/null", ...args],
    { cwd, env, stdout: "pipe", stderr: "pipe" },
  );
  if (ran.exitCode !== 0)
    throw new Error(`git ${args.join(" ")}: ${ran.stderr.toString()}`);
};

const script = async (path: string, body: string): Promise<void> => {
  await writeFile(path, `#!/bin/sh\n${body}`);
  await chmod(path, 0o755);
};

const said: string[] = [];

beforeAll(async () => {
  const root = await realpath(await mkdtemp("/tmp/tgi-"));
  const home = `${root}/h`;
  const repo = `${root}/repo`;
  await mkdir(`${repo}/native/shell`, { recursive: true });
  await writeFile(
    `${repo}/native/shell/tauri.conf.json`,
    await readFile(`${REPO}/native/shell/tauri.conf.json`),
  );
  git(["init", "--quiet", "--initial-branch=main"], repo);
  git(["add", "."], repo);
  git(["commit", "--quiet", "-m", "first"], repo);
  const build = Bun.spawnSync(["git", "rev-parse", "--short", "HEAD"], {
    cwd: repo,
  })
    .stdout.toString()
    .trim();
  const app = `${repo}/.cache/tend/build/${build}/Tend.app/Contents`;
  await mkdir(`${app}/MacOS`, { recursive: true });
  await mkdir(`${app}/Resources/code/roles`, { recursive: true });
  await writeFile(
    `${app}/Info.plist`,
    infoPlist({ name: "Tend", identifier: "dev.tend.window" }, build),
  );
  await script(`${app}/MacOS/tend-daemon`, "exit 0\n");
  await writeFile(
    `${app}/Resources/code/roles/builder.ts`,
    "export default 1\n",
  );
  await mkdir(`${root}/tools`);
  await script(
    `${root}/tools/launchctl`,
    `printf '%s\\n' "$*" >> "${root}/launchctl.log"
case "$1" in
  print) [ -f "${root}/loaded" ] && { printf 'state = running\\npid = 4242\\n'; exit 0; }; exit 113 ;;
  bootout) rm -f "${root}/loaded" ;;
  bootstrap) touch "${root}/loaded" ;;
esac
exit 0
`,
  );
  await script(`${root}/tools/pgrep`, "exit 1\n");
  const ditto =
    process.platform === "darwin" ? "/usr/bin/ditto" : `${root}/tools/ditto`;
  if (process.platform !== "darwin") await script(ditto, 'cp -a "$1" "$2"\n');
  const placed = installForHome(home, "macos");
  if (placed.kind === "refused") throw new Error(placed.why);
  await mkdir(placed.install.dataDir, { recursive: true, mode: 0o700 });
  const socket = placed.install.socket;
  server = Bun.serve({
    unix: socket,
    fetch: (request) =>
      new URL(request.url).pathname === "/v1/health"
        ? Response.json({ status: "ok", instance: "i-1", build, startedAt: 0 })
        : new Response("", { status: 404 }),
  });
  const asked: Asked = {
    repo,
    applications: `${root}/Applications`,
    machine: { platform: "darwin", arch: "arm64", uid: 501, home },
    tools: {
      launchctl: `${root}/tools/launchctl`,
      pgrep: `${root}/tools/pgrep`,
      ditto,
    },
    env: [
      ["PATH", PATH],
      ["HOME", home],
    ],
  };
  await mkdir(asked.applications);
  scratch = { root, home, asked, build, socket };
});

afterAll(async () => {
  await server?.stop(true);
  await rm(scratch.root, { recursive: true, force: true });
});

describe("bun run install:local on real files under a scratch home, with launchctl scripted", () => {
  test("a folder in Applications that is not this app is left as it is", async () => {
    const dest = `${scratch.asked.applications}/Tend.app`;
    await mkdir(`${dest}/Contents`, { recursive: true });
    await writeFile(
      `${dest}/Contents/Info.plist`,
      infoPlist({ name: "Tend", identifier: "com.example.other" }, "x"),
    );
    const done = await place(
      realWorld(),
      scratch.asked,
      (line) => said.push(line),
      {
        app: `${scratch.asked.repo}/.cache/tend/build/${scratch.build}/Tend.app`,
        build: scratch.build,
      },
    );
    expect(done).toEqual({
      kind: "failed",
      why: `${dest} is not Tend (dev.tend.window), so it was left as it is and nothing was installed.`,
    });
    expect(await readFile(`${dest}/Contents/Info.plist`, "utf8")).toContain(
      "com.example.other",
    );
    await rm(dest, { recursive: true });
  });

  test("installs the app, writes the agent, starts it and hears the daemon; remove takes the agent and the app and keeps the data", async () => {
    const agent = launchAgentOf(scratch.home);
    const dest = `${scratch.asked.applications}/Tend.app`;
    const done = await place(
      realWorld(),
      scratch.asked,
      (line) => said.push(line),
      {
        app: `${scratch.asked.repo}/.cache/tend/build/${scratch.build}/Tend.app`,
        build: scratch.build,
      },
    );
    expect(done).toEqual({ kind: "done" });
    expect(
      await readFile(
        `${dest}/Contents/Resources/code/roles/builder.ts`,
        "utf8",
      ),
    ).toBe("export default 1\n");
    expect(
      (await stat(`${dest}/Contents/MacOS/tend-daemon`)).mode & 0o111,
    ).not.toBe(0);
    const placed = installForHome(scratch.home, "macos");
    const document =
      placed.kind === "placed"
        ? agentDocument(
            agent,
            "dev.tend.window",
            daemonArguments(dest, placed.install),
            // Only a Mac has the taskpolicy that holds agents back.
            process.platform === "darwin" ? "Interactive" : "Standard",
          )
        : "";
    expect(await readFile(agent.plist, "utf8")).toBe(document);
    expect(await exists(agent.logs)).toBe(true);
    expect(
      await exists(`${scratch.asked.applications}/.Tend.app.installing`),
    ).toBe(false);
    await writeFile(
      `${placed.kind === "placed" ? placed.install.dataDir : ""}/kept`,
      "kept",
    );
    const removed = await remove(realWorld(), scratch.asked, (line) =>
      said.push(line),
    );
    expect(removed).toEqual({ kind: "done" });
    expect([await exists(agent.plist), await exists(dest)]).toEqual([
      false,
      false,
    ]);
    expect(
      await readFile(
        `${placed.kind === "placed" ? placed.install.dataDir : ""}/kept`,
        "utf8",
      ),
    ).toBe("kept");
    expect(
      (await readFile(`${scratch.root}/launchctl.log`, "utf8"))
        .trim()
        .split("\n"),
    ).toEqual([
      "print gui/501/dev.tend.daemon",
      `bootstrap gui/501 ${agent.plist}`,
      "print gui/501/dev.tend.daemon",
      "bootout gui/501/dev.tend.daemon",
      "print gui/501/dev.tend.daemon",
    ]);
  });
});
