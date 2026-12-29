import { expect, test } from "bun:test";
import {
  chmod,
  copyFile,
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rename,
  readlink,
  realpath,
  rm,
  rmdir,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { openOwnView } from "./real";
import { boardHome } from "./real-browser";

const size = { width: 160, height: 100 };

const fixture = async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "board-")));
  const under = join(root, "Fern's Home");
  await mkdir(under, { mode: 0o700 });
  const program = join(root, "stand-in");
  await writeFile(
    program,
    `#!/bin/sh
set -eu
[ -z "\${CHROME_USER_DATA_DIR:-}" ]
[ -z "\${XDG_CONFIG_HOME:-}" ]
[ -d "$HOME" ]
[ "$#" = 3 ]
[ "$1" = --remote-debugging-pipe ]
[ "$2" = --headless ]
[ "$3" = "--user-data-dir=$HOME/profile" ]
printf '%s' "$HOME/profile"
`,
    { mode: 0o700 },
  );
  const browser = () =>
    class Page {
      readonly store: string;
      constructor({ backend, dataStore }: Bun.WebView.ConstructorOptions) {
        if (backend === "webkit") {
          this.store = "WebKit";
          return;
        }
        if (
          typeof backend !== "object" ||
          backend.type !== "chrome" ||
          backend.url !== false ||
          !backend.path ||
          typeof dataStore !== "object"
        )
          throw new Error("no private launch");
        const child = Bun.spawnSync(
          [
            backend.path,
            "--remote-debugging-pipe",
            "--headless",
            `--user-data-dir=${dataStore.directory}`,
            ...(backend.argv ?? []),
          ],
          {
            env: {
              HOME: root,
              CHROME_USER_DATA_DIR: root,
              XDG_CONFIG_HOME: root,
            },
          },
        );
        if (!child.success)
          throw new Error("the browser inherited personal folders");
        this.store = child.stdout.toString();
      }
    };
  const home = {
    under,
    executable: () => program,
    host: () => "my-host",
    gone: (pid: number) => pid === 42,
    drawing: (pid: number) => pid === 44,
  };
  return {
    root,
    home,
    browser,
    [Symbol.asyncDispose]: () => rm(root, { recursive: true, force: true }),
  };
};

test("Linux pages reuse one private profile after restart without sharing it with a different daemon", async () => {
  await using f = await fixture();
  const Page = f.browser();
  const open = () => openOwnView("linux", Page, size, f.home).store;
  const store = open();
  expect(store).toBe(join(f.home.under, "browser/profile"));
  expect((await lstat(store)).mode & 0o777).toBe(0o700);
  await writeFile(join(store, "kept"), "Fern");
  expect(open()).toBe(store);
  expect(openOwnView("linux", f.browser(), size, f.home).store).toBe(store);
  expect(await readdir(store)).toEqual(["kept"]);
  const other = { ...f.home, under: join(f.root, "Other") };
  await mkdir(other.under, { mode: 0o700 });
  expect(() => openOwnView("linux", Page, size, other)).toThrow("another");
  expect(await readdir(other.under)).toEqual([]);
  expect(openOwnView("linux", f.browser(), size, other).store).not.toBe(store);
});

test("changing the supported browser after restart keeps the board profile", async () => {
  await using f = await fixture();
  const store = openOwnView("linux", f.browser(), size, f.home).store;
  const kept = join(store, "kept");
  await writeFile(kept, "Fern");
  const replacement = join(f.root, "another browser's binary");
  await rename(f.home.executable(), replacement);
  const home = { ...f.home, executable: () => replacement };
  expect(openOwnView("linux", f.browser(), size, home).store).toBe(store);
  expect(await readFile(kept, "utf8")).toBe("Fern");
});

test("a restart can finish an interrupted first launch but never replaces an unknown launcher", async () => {
  await using f = await fixture();
  const start = () => openOwnView("linux", f.browser(), size, f.home).store;
  const folder = join(f.home.under, "browser");
  const unfinished = join(f.home.under, ".browser-interrupted");
  await mkdir(unfinished, { mode: 0o700 });
  const draft = join(unfinished, "launch");
  await writeFile(draft, "partial", { mode: 0o700 });
  await mkdir(folder, { mode: 0o700 });
  expect(start()).toBe(join(folder, "profile"));
  expect(await readFile(draft, "utf8")).toBe("partial");
  const unknown = join(folder, "launch");
  await copyFile(draft, unknown);
  expect(start).toThrow("launcher");
  expect(await readFile(unknown, "utf8")).toBe("partial");
});

test("a browser with a live, foreign or unclear lock is left alone; only Chrome can reclaim its own dead local lock", async () => {
  await using f = await fixture();
  const Page = f.browser();
  const next = () => openOwnView("linux", Page, size, f.home).store;
  const start = () => openOwnView("linux", f.browser(), size, f.home).store;
  const store = next();
  const lock = join(store, "SingletonLock");
  for (const target of [
    "my-host-43",
    "foreign-42",
    "my-host-42x",
    "my-host-0",
  ]) {
    await symlink(target, lock);
    expect(start).toThrow("lock");
    expect(next).toThrow("lock");
    expect(await readlink(lock)).toBe(target);
    await rm(lock);
  }
  await symlink("my-host-44", lock);
  expect(next()).toBe(store);
  expect(start).toThrow("lock");
  await rm(lock);
  await symlink("my-host-42", lock);
  expect(start()).toBe(store);
  expect(await readlink(lock)).toBe("my-host-42");
});

test("an unmarked folder, a link and a restricted store cannot become browser storage", async () => {
  await using f = await fixture();
  const folder = join(f.home.under, "browser");
  const start = () => openOwnView("linux", f.browser(), size, f.home);
  await symlink(f.root, folder);
  expect(start).toThrow("private");
  await rm(folder);
  await mkdir(folder, { mode: 0o700 });
  await writeFile(join(folder, "theirs"), "kept");
  expect(start).toThrow("browser");
  expect(await readdir(folder)).toEqual(["theirs"]);
  await chmod(folder, 0o500);
  try {
    expect(start).toThrow("private");
  } finally {
    await chmod(folder, 0o700);
  }
});

test("a displaced profile or launcher cannot redirect the next page", async () => {
  await using f = await fixture();
  const Page = f.browser();
  const open = () => openOwnView("linux", Page, size, f.home).store;
  const store = open();
  const alternative = join(f.root, "other");
  await mkdir(alternative, { mode: 0o700 });
  await rmdir(store);
  await symlink(alternative, store);
  expect(open).toThrow("private");
  expect(await readdir(alternative)).toEqual([]);
  await rm(store);
  await mkdir(store, { mode: 0o700 });
  const launch = join(f.home.under, "browser/launch");
  await chmod(launch, 0o777);
  expect(open).toThrow("launcher");
});

test("a process that already opened an ordinary browser cannot also draw a daemon's boards", async () => {
  await using f = await fixture();
  class Page {}
  openOwnView("linux", Page, size);
  expect(() => openOwnView("linux", Page, size, f.home)).toThrow("another");
  expect(await readdir(f.home.under)).toEqual([]);
});

test("a private Chromium installation resolves from its path, a symlink or a plain forwarding script", async () => {
  await using f = await fixture();
  const browser = join(f.root, "chromium");
  const alias = join(f.root, "custom-chrome");
  const launcher = join(f.root, "forward");
  const selected = (path: string) =>
    boardHome(f.home.under, { var: () => path }).executable();
  await writeFile(browser, "\x7fELF", { mode: 0o700 });
  await writeFile(join(f.root, "resources.pak"), "");
  await writeFile(join(f.root, "icudtl.dat"), "");
  await symlink(browser, alias);
  await writeFile(launcher, `#!/bin/sh\nexec "${alias}" "$@"\n`, {
    mode: 0o700,
  });
  for (const path of [browser, alias, launcher])
    expect(selected(path)).toBe(browser);
  await writeFile(
    launcher,
    `#!/bin/sh\nexport HOME=/another\nexec "${alias}" "$@"\n`,
  );
  expect(() => selected(launcher)).toThrow("BUN_CHROME_PATH");
  await chmod(browser, 0o777);
  expect(() => selected(alias)).toThrow("BUN_CHROME_PATH");
  expect(await readdir(f.home.under)).toEqual([]);
});

test("WebKit never needs a profile and unsupported Linux launchers do not open pages", async () => {
  await using f = await fixture();
  for (const launcher of [
    "/snap/bin/chromium",
    "/var/lib/snapd/snap/bin/chromium",
    join(f.root, "stand-in"),
  ]) {
    const unsupported = boardHome(f.home.under, { var: () => launcher });
    expect(openOwnView("darwin", f.browser(), size, unsupported).store).toBe(
      "WebKit",
    );
    expect(() => openOwnView("linux", f.browser(), size, unsupported)).toThrow(
      "native Linux",
    );
  }
  expect(await readdir(f.home.under)).toEqual([]);
});
