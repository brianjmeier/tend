import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { userInfo } from "node:os";
import { BUILD_KEY, plistValue } from "../../apps/pack/src/app";
import { PROGRAM } from "../../apps/pack/src/index";
import {
  installForHome,
  launchAgentOf,
} from "../../packages/world/src/install";
import { isGitHubsMac } from "../driver/where";
import { packWindow } from "./packed-window";

if (!isGitHubsMac(process.env, process.platform))
  throw new Error("First open requires a clean GitHub-hosted Mac.");

const READS = 400;
let root = "";
let app = "";
beforeAll(async () => {
  root = await realpath(await mkdtemp("/tmp/tgw-"));
  app = await packWindow(root);
}, 600_000);
afterAll(async () => {
  if (root) await rm(root, { recursive: true, force: true });
});

test("on a Mac that never ran Tend, opening the app starts the daemon packed in it", async () => {
  const { homedir, uid } = userInfo();
  const placed = installForHome(homedir, "macos");
  if (placed.kind === "refused") throw new Error(placed.why);
  const { socket } = placed.install;
  const agent = launchAgentOf(homedir);
  expect(await Bun.file(agent.plist).exists()).toBe(false);
  const window = Bun.spawn([`${app}/Contents/MacOS/tend-window`], {
    env: { ...process.env, HOME: homedir },
    stdin: "ignore",
    stdout: "inherit",
    stderr: "inherit",
  });
  try {
    let build: unknown = null;
    for (let reads = 0; reads < READS && build === null; reads += 1) {
      build = await fetch("http://tend.local/v1/health", { unix: socket })
        .then(async (answer) => (await answer.json()) as { build: string })
        .then((health) => health.build)
        .catch(() => null);
      if (build === null) await Bun.sleep(100);
    }
    const plist = await readFile(`${app}/Contents/Info.plist`, "utf8");
    expect(typeof build).toBe("string");
    expect(build).toBe(plistValue(plist, BUILD_KEY));
    expect(await readFile(agent.plist, "utf8")).toContain(
      `<string>${app}/Contents/MacOS/${PROGRAM}</string>`,
    );
  } finally {
    window.kill("SIGKILL");
    await window.exited;
    Bun.spawnSync(["launchctl", "bootout", `gui/${uid}/${agent.label}`]);
    await rm(agent.plist, { force: true });
  }
}, 90_000);
