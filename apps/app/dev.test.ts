import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, symlink } from "node:fs/promises";
import { dirname, resolve } from "node:path";

import {
  installForCheckout,
  installForHome,
} from "../../packages/world/src/install";
import {
  devOf,
  endedBeforeAnswering,
  keptRunning,
  leadsTo,
  restartsDaemon,
  type Asked,
  type Child,
} from "./dev";
import { CREDENTIAL, daemonOf, PORT, portOf, SOCKET } from "./proxy";

const ASKED: Asked = {
  env: { PATH: "/usr/bin" },
  home: "/home/someone",
  accountHome: "/home/someone",
  checkout: "/home/someone/tend",
  system: "other",
  leadsTo,
};

describe("bun run dev", () => {
  test("starts this checkout's own daemon, apart from an installed Tend, and points the page at it", () => {
    const dev = devOf(ASKED);
    if (dev.kind !== "daemon-and-page") throw new Error(dev.kind);
    const own = installForCheckout(ASKED.home, ASKED.checkout, ASKED.system);
    const installed = installForHome(ASKED.home, ASKED.system);
    if (own.kind === "refused" || installed.kind === "refused")
      throw new Error("no place");
    expect(dev.dataDir).toBe(own.install.dataDir);
    expect(dev.dataDir).not.toBe(installed.install.dataDir);
    expect(dev.daemon).toContain(dev.dataDir);
    expect(dev.daemon).not.toContain(installed.install.dataDir);
    expect(daemonOf(dev.env)).toEqual({
      kind: "ready",
      socket: own.install.socket,
      credential: `${own.install.dataDir}/credentials/app`,
    });
    expect(dev.env.PATH).toBe("/usr/bin");
  });

  test("starts no daemon when told of one, so a half-told one is still refused by the page", () => {
    const told = {
      [SOCKET]: "/tmp/t/daemon.sock",
      [CREDENTIAL]: "/tmp/t/credentials/app",
    };
    expect(devOf({ ...ASKED, env: told })).toEqual({ kind: "page", env: told });
    const half = devOf({ ...ASKED, env: { [SOCKET]: "/tmp/t/daemon.sock" } });
    expect(half.kind === "page" && daemonOf(half.env).kind).toBe("refused");
  });

  test("refuses the installed Tend's own socket and credential, however they are spelled", () => {
    for (const system of ["macos", "other"] as const) {
      const installed = installForHome(ASKED.home, system);
      if (installed.kind === "refused") throw new Error(installed.why);
      const { dataDir, socket } = installed.install;
      for (const env of [
        { [SOCKET]: socket },
        { [CREDENTIAL]: `${dataDir}/state/../credentials/app` },
      ]) {
        const dev = devOf({ ...ASKED, system, env });
        expect(dev.kind === "refused" && dev.why).toContain("installed Tend");
      }
    }
  });

  describe("refuses the installed Tend's own files", () => {
    const inHome = async (
      act: (scratch: string, socket: string) => Promise<Partial<Asked>>,
    ): Promise<void> => {
      const scratch = await mkdtemp("/tmp/tend-guard-");
      try {
        const placed = installForHome(`${scratch}/person`, "macos");
        if (placed.kind === "refused") throw new Error(placed.why);
        const { socket } = placed.install;
        await mkdir(dirname(socket), { recursive: true });
        await Bun.write(socket, "");
        const home = `${scratch}/person`;
        const told = await act(scratch, socket);
        const dev = devOf({
          ...ASKED,
          system: "macos",
          home,
          accountHome: home,
          ...told,
        });
        expect(dev.kind === "refused" && dev.why).toContain("installed Tend");
      } finally {
        await rm(scratch, { recursive: true });
      }
    };

    test("through a link to its folder", () =>
      inHome(async (scratch, socket) => {
        await symlink(dirname(socket), `${scratch}/link`);
        return { env: { [SOCKET]: `${scratch}/link/daemon.sock` } };
      }));

    test("through a link to a file that is not there yet", () =>
      inHome(async (scratch, socket) => {
        await symlink(dirname(socket), `${scratch}/link`);
        return { env: { [CREDENTIAL]: `${scratch}/link/credentials/app` } };
      }));

    test("in other letters, where the disk takes them for the same", () =>
      inHome(async (_, socket) => {
        const other = socket.replace("dev.tend", "DEV.Tend");
        const same = await Bun.file(other).exists();
        return { env: { [SOCKET]: same ? other : socket } };
      }));

    test("when this run was told of another home", () =>
      inHome(async (scratch, socket) => ({
        env: { [SOCKET]: socket },
        home: `${scratch}/elsewhere`,
      })));
  });

  test("says so when the home folder is too long to hold a socket", () => {
    const dev = devOf({ ...ASKED, home: `/home/${"a".repeat(90)}` });
    expect(dev.kind === "refused" && dev.why).toContain("too long");
  });
});

describe("waiting for the daemon", () => {
  const soon = (): Promise<void> => Promise.resolve();

  test("ends, with a failing code, when the daemon ends before it answers", async () => {
    const child = Bun.spawn(["sleep", "30"]);
    child.kill("SIGTERM");
    const bySignal = await endedBeforeAnswering(
      child.exited,
      async () => false,
      () => new Promise((resolve) => setImmediate(resolve)),
    );
    expect(child.exitCode).toBeNull();
    expect(bySignal).toBeGreaterThan(0);
    const quietly = Promise.resolve(0);
    expect(await endedBeforeAnswering(quietly, async () => false, soon)).toBe(
      1,
    );
  });

  test("ends with nothing to say once the daemon answers", async () => {
    let asked = 0;
    const never = new Promise<number>(() => {});
    expect(
      await endedBeforeAnswering(never, async () => ++asked === 3, soon),
    ).toBeNull();
  });
});

describe("an edit to the code", () => {
  test("restarts the daemon only for code it does not load again by itself", () => {
    expect(restartsDaemon("apps/daemon/src/compose.ts")).toBe(true);
    expect(restartsDaemon("packages/protocol/src/page-contract.json")).toBe(
      true,
    );
    expect(restartsDaemon("apps/daemon/src/compose.test.ts")).toBe(false);
    expect(restartsDaemon("packages/kit/README.md")).toBe(false);
    expect(restartsDaemon("toolkits/board/index.ts")).toBe(false);
    expect(restartsDaemon("roles/builder/index.ts")).toBe(false);
    expect(restartsDaemon("apps/app/src/main.tsx")).toBe(false);
  });

  test("restarts the daemon for every toolkit its own code is built with", async () => {
    const root = resolve(import.meta.dir, "../..");
    const built = new Set<string>();
    for await (const file of new Bun.Glob("apps/daemon/src/**/*.ts").scan({
      cwd: root,
    })) {
      if (/\.test\.ts$|test-support/.test(file)) continue;
      const text = await Bun.file(`${root}/${file}`).text();
      for (const found of text.matchAll(
        /from "(?:\.\.\/)+(toolkits\/[\w/-]+)"/g,
      ))
        built.add(`${found[1]}.ts`);
    }
    expect(built.size).toBeGreaterThan(0);
    expect([...built].filter((path) => !restartsDaemon(path))).toEqual([]);
  });
});

type Ended = (code: number) => void;

const children = () => {
  const running = new Set<number>();
  const most = { atOnce: 0 };
  const ends: Ended[] = [];
  const start = (): Child => {
    const id = ends.length;
    running.add(id);
    most.atOnce = Math.max(most.atOnce, running.size);
    const exited = new Promise<number>((resolve) => {
      ends.push((code) => {
        running.delete(id);
        resolve(code);
      });
    });
    const end = (): void => ends[id]!(0);
    return { exited, stop: () => setImmediate(end), kill: end };
  };
  return { running, most, ends, start };
};

const patient = (): Promise<void> => new Promise(() => {});

describe("the daemon a dev run keeps", () => {
  test("is replaced after an edit, and never runs twice at once", async () => {
    const { running, most, start } = children();
    const kept = keptRunning(start, () => {}, patient);
    await kept.restart();
    expect([...running]).toEqual([1]);
    await Promise.all([kept.restart(), kept.restart(), kept.restart()]);
    expect(running.size).toBe(1);
    expect(most.atOnce).toBe(1);
    await kept.stop();
    expect(running.size).toBe(0);
  });

  test("is replaced once for edits that come while it is being replaced", async () => {
    const { ends, start } = children();
    const kept = keptRunning(start, () => {}, patient);
    const first = kept.restart();
    await Promise.resolve();
    await Promise.all([first, ...Array.from({ length: 5 }, kept.restart)]);
    expect(ends.length).toBe(3);
    await kept.stop();
  });

  test("starts again at the next edit when an edit broke it, and says so", async () => {
    const { running, ends, start } = children();
    const said: string[] = [];
    const kept = keptRunning(start, (words) => said.push(words), patient);
    ends[0]!(1);
    await new Promise((resolve) => setImmediate(resolve));
    expect(running.size).toBe(0);
    expect(said.join()).toContain("starts again");
    await kept.restart();
    expect(running.size).toBe(1);
    await kept.stop();
  });

  test("is killed, and says so, when it does not react to being told to stop", async () => {
    const { running, start } = children();
    const said: string[] = [];
    const deaf = (): Child => ({ ...start(), stop: () => {} });
    const kept = keptRunning(
      deaf,
      (words) => said.push(words),
      () => Promise.resolve(),
    );
    await kept.restart();
    expect([...running]).toEqual([1]);
    await kept.stop();
    expect(running.size).toBe(0);
    expect(said.join()).toContain("killed");
  });

  test("stays stopped when an edit lands while it stops", async () => {
    const { running, start } = children();
    const kept = keptRunning(start, () => {}, patient);
    await Promise.all([kept.stop(), kept.restart()]);
    expect(running.size).toBe(0);
  });
});

describe("the page's address", () => {
  test("is the port the run was given, so two checkouts run side by side", () => {
    expect(portOf({})).toBe(5299);
    expect(portOf({ [PORT]: "5311" })).toBe(5311);
    expect(() => portOf({ [PORT]: "no" })).toThrow(PORT);
  });
});

test("folders are read as paths, so a folder with a space works", async () => {
  const root = resolve(import.meta.dir, "../..");
  const lost: string[] = [];
  for await (const file of new Bun.Glob(
    "{apps,packages,roles,toolkits,tests,tooling}/**/*.{ts,tsx}",
  ).scan({ cwd: root })) {
    if (/node_modules|\/target\//.test(file)) continue;
    const text = await Bun.file(`${root}/${file}`).text();
    if (/import\.meta\.url,?\s*\)\s*\.pathname/.test(text)) lost.push(file);
  }
  expect(lost).toEqual([]);
});
