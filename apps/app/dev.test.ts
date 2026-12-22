import { describe, expect, test } from "bun:test";

import {
  installForCheckout,
  installForHome,
} from "../../packages/world/src/install";
import { devOf, endedBeforeAnswering, type Asked } from "./dev";
import { CREDENTIAL, daemonOf, SOCKET } from "./proxy";

const ASKED: Asked = {
  env: { PATH: "/usr/bin" },
  home: "/home/someone",
  checkout: "/home/someone/tend",
  system: "other",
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
