import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  readlink,
  realpath,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { resolve } from "node:path";

import { buildDocument } from "../../pack/src/app";
import {
  installForHome,
  systemdUnitOf,
} from "../../../packages/world/src/install";
import {
  exchangeDirectories,
  realWorld,
} from "../../../packages/world/src/real";
import {
  desktopEntryDocument,
  linuxDaemonArguments,
  placeLinux,
  removeLinux,
  systemdUnitDocument,
  type LinuxAsked,
} from "./linux";

const REPO = resolve(import.meta.dir, "../../..");
const PATH = process.env.PATH ?? "/usr/bin:/bin";

const exists = (path: string): Promise<boolean> =>
  stat(path).then(
    () => true,
    () => false,
  );

const script = async (path: string, body: string): Promise<void> => {
  await writeFile(path, `#!/bin/sh\n${body}`);
  await chmod(path, 0o755);
};

describe("Linux local install with systemd --user and XDG desktop entry", () => {
  let root = "";
  let home = "";
  let app = "";
  let asked: LinuxAsked;
  let server: ReturnType<typeof Bun.serve> | null = null;
  const build = "0.1.53+abcdef123456";

  beforeAll(async () => {
    root = await realpath(await mkdtemp("/tmp/tgl-"));
    home = `${root}/h`;
    const repo = `${root}/repo`;
    await mkdir(`${repo}/native/shell`, { recursive: true });
    await writeFile(
      `${repo}/native/shell/tauri.conf.json`,
      await readFile(`${REPO}/native/shell/tauri.conf.json`),
    );
    app = `${repo}/.cache/tend/build/${build}/Tend`;
    await mkdir(`${app}/bin`, { recursive: true });
    await mkdir(`${app}/share/tend/code/roles`, { recursive: true });
    await mkdir(`${app}/share/tend/ships`, { recursive: true });
    await script(`${app}/bin/tend-daemon`, "exit 0\n");
    await script(`${app}/bin/tend-window`, "exit 0\n");
    await writeFile(
      `${app}/share/tend/build.json`,
      buildDocument({ name: "Tend", identifier: "dev.tend.window" }, build),
    );
    await writeFile(`${app}/share/tend/icon.png`, "png");
    await writeFile(
      `${app}/share/tend/code/roles/builder.ts`,
      "export default 1\n",
    );
    await mkdir(`${root}/tools`);
    await script(
      `${root}/tools/systemctl`,
      `printf '%s\\n' "$*" >> "${root}/systemctl.log"
exit 0
`,
    );
    await script(`${root}/tools/pgrep`, "exit 1\n");
    const placed = installForHome(home, "other");
    if (placed.kind === "refused") throw new Error(placed.why);
    await mkdir(placed.install.dataDir, { recursive: true, mode: 0o700 });
    server = Bun.serve({
      unix: placed.install.socket,
      fetch: (request) =>
        new URL(request.url).pathname === "/v1/health"
          ? Response.json({
              status: "ready",
              instance: "i-1",
              build,
              startedAt: 0,
            })
          : new Response("", { status: 404 }),
    });
    asked = {
      repo,
      machine: { platform: "linux", arch: "x64", uid: 1000, home },
      tools: {
        systemctl: `${root}/tools/systemctl`,
        pgrep: `${root}/tools/pgrep`,
        cp: Bun.which("cp") ?? "/bin/cp",
      },
      env: [
        ["PATH", PATH],
        ["HOME", home],
      ],
    };
  });

  afterAll(async () => {
    await server?.stop(true);
    await rm(root, { recursive: true, force: true });
  });

  test("refuses non-linux hosts", async () => {
    const done = await placeLinux(
      realWorld(),
      { ...asked, machine: { ...asked.machine, platform: "darwin" } },
      () => {},
      { app, build },
    );
    expect(done).toEqual({
      kind: "failed",
      why: "Tend Linux installs on linux x64 or arm64, and this machine is darwin on x64.",
    });
  });

  test("leaves a foreign directory at ~/.local/lib/dev.tend/app untouched", async () => {
    const unit = systemdUnitOf(home);
    await mkdir(`${unit.appDir}/share/tend`, { recursive: true });
    await writeFile(
      `${unit.appDir}/share/tend/build.json`,
      buildDocument(
        { name: "Other", identifier: "com.example.other" },
        "0.0.1+000000000000",
      ),
    );
    const done = await placeLinux(realWorld(), asked, () => {}, { app, build });
    expect(done).toEqual({
      kind: "failed",
      why: `${unit.appDir} is not Tend (dev.tend.window), so it was left as it is and nothing was installed.`,
    });
    await rm(unit.appDir, { recursive: true, force: true });
  });

  test("leaves the installed Tend alone when the checkout is older than the data", async () => {
    const unit = systemdUnitOf(home);
    const newer = "0.1.54+aaaaaaaaaaaa";
    const installed = `${unit.appDir}/share/tend/build.json`;
    await mkdir(`${unit.appDir}/share/tend`, { recursive: true });
    const document = buildDocument(
      { name: "Tend", identifier: "dev.tend.window" },
      newer,
    );
    await writeFile(installed, document);
    const daemon = `${app}/bin/tend-daemon`;
    await script(daemon, `[ "$1" = --data-build ] && echo "${newer}"\n`);
    const done = await placeLinux(realWorld(), asked, () => {}, { app, build });
    expect(done.kind === "failed" && done.why).toContain(
      "last used with Tend 0.1.54, and this checkout is the older 0.1.53",
    );
    expect(await readFile(installed, "utf8")).toBe(document);
    expect(await exists(`${root}/systemctl.log`)).toBe(false);
    await script(daemon, "exit 0\n");
    await rm(unit.appDir, { recursive: true, force: true });
  });

  test("installs the Linux app, bin symlink, desktop entry and systemd user unit, and remove cleans them while keeping data", async () => {
    const said: string[] = [];
    const unit = systemdUnitOf(home);
    const placed = installForHome(home, "other");
    if (placed.kind === "refused") throw new Error(placed.why);
    const parent = resolve(unit.appDir, "..");
    await chmod(parent, 0o775);
    await chmod(app, 0o775);
    const done = await placeLinux(
      realWorld(),
      asked,
      (line) => said.push(line),
      { app, build },
    );
    expect((await stat(parent)).mode & 0o022).toBe(0);
    expect((await stat(unit.appDir)).mode & 0o022).toBe(0);
    expect(done).toEqual({ kind: "done" });
    expect(
      await readFile(`${unit.appDir}/share/tend/code/roles/builder.ts`, "utf8"),
    ).toBe("export default 1\n");
    expect(await readlink(unit.bin)).toBe(`${unit.appDir}/bin/tend-window`);
    expect(await readFile(unit.desktop, "utf8")).toBe(
      desktopEntryDocument(
        { name: "Tend", identifier: "dev.tend.window" },
        unit,
      ),
    );
    expect(await readFile(unit.unit, "utf8")).toBe(
      systemdUnitDocument(
        unit,
        linuxDaemonArguments(unit.appDir, placed.install),
      ),
    );
    expect(await exists(unit.logs)).toBe(true);
    await writeFile(`${placed.install.dataDir}/kept`, "kept");

    const removed = await removeLinux(realWorld(), asked, (line) =>
      said.push(line),
    );
    expect(removed).toEqual({ kind: "done" });
    expect([
      await exists(unit.unit),
      await exists(unit.bin),
      await exists(unit.desktop),
      await exists(unit.appDir),
    ]).toEqual([false, false, false, false]);
    expect(await readFile(`${placed.install.dataDir}/kept`, "utf8")).toBe(
      "kept",
    );
    const calls = (await readFile(`${root}/systemctl.log`, "utf8"))
      .trim()
      .split("\n");
    expect(calls).toContain(`--user enable --now ${unit.name}`);
    expect(calls).toContain(`--user disable --now ${unit.name}`);
  });
});

test("the rollback exchange keeps both directory trees at their original paths and fails without moving either", async () => {
  const root = await realpath(await mkdtemp("/tmp/tend-swap-"));
  const app = root + "/app";
  const previous = app + ".previous";
  const files = realWorld().files;
  try {
    await mkdir(app);
    await mkdir(previous);
    await writeFile(app + "/build", "new");
    await writeFile(previous + "/build", "old");
    const builds = () =>
      Promise.all(
        [app, previous].map((path) => readFile(path + "/build", "utf8")),
      );
    await exchangeDirectories(app, previous);
    await files.flushFolder(root);
    expect(await builds()).toEqual(["old", "new"]);
    await expect(exchangeDirectories(app, root + "/missing")).rejects.toThrow();
    expect(await builds()).toEqual(["old", "new"]);
    await exchangeDirectories(app, previous);
    await files.flushFolder(root);
    expect(await builds()).toEqual(["new", "old"]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
