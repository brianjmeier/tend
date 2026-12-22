import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { CommandFailed, realClock, untilOn } from "./gate";
import { boardStays, homes, safeLines, pairingStays } from "./phone-upgrade";

const quick = () => {
  let now = 0;
  return {
    now: () => now,
    sleep: async (ms: number) => void (now += ms),
  };
};

const outcome = (work: Promise<unknown>) =>
  work.then(
    () => "passed",
    (error: Error) => error.message,
  );

test("the new Home's board has to stay on screen, not only flash past", async () => {
  const frames = (...shown: readonly boolean[]) => {
    const left = [...shown];
    return outcome(boardStays(quick(), async () => left.shift() ?? false));
  };
  expect(await frames(true, true)).toBe("passed");
  expect(await frames(false, false, true, true)).toBe("passed");
  expect(await frames(true, false)).toBe(
    "Blue Orchard disappeared after the first frame",
  );
  expect(await frames()).toBe("the upgraded app never displayed Blue Orchard");
});

test("the old app has to stay where it can be paired", async () => {
  const pages = (...shown: readonly boolean[]) => {
    const left = [...shown];
    return outcome(
      pairingStays(quick(), 5000, async () => left.shift() ?? false),
    );
  };
  expect(await pages(false, true, true)).toBe("passed");
  expect(await pages(true, false)).toBe("the old app lost its pairing page");
  expect(await pages()).toBe("the old app never showed its pairing page");
});

test("a command that fails while waiting means not yet, and any other fault ends the wait", async () => {
  let looks = 0;
  const waiting = (fault: () => Error) =>
    outcome(
      untilOn(quick())(5000, "never came", () => {
        looks++;
        if (looks < 3) throw fault();
        return true;
      }),
    );
  expect(await waiting(() => new CommandFailed("adb failed"))).toBe("passed");
  expect(looks).toBe(3);
  looks = 0;
  expect(await waiting(() => new Error("the emulator exited"))).toBe(
    "the emulator exited",
  );
  expect(looks).toBe(1);
});

test("evidence keeps the wanted lines and never one with a link in it", () => {
  const log = [
    '    t =    12.40s Tap "Pair with the computer" Button',
    "    t =     3.10s Open tend://pair?relay=https://127.0.0.1:4433&secret=abc",
    "TEND_PAIR_REASON Tend did not seal the line in time",
    "PairingTests environment TEND_TEST_LINK=tend://pair?secret=abc",
  ].join("\n");
  const wanted = /^ +t = +[0-9.]+s |TEND_PAIR_REASON /;
  expect(safeLines(log, wanted, 60)).toEqual([
    '    t =    12.40s Tap "Pair with the computer" Button',
    "TEND_PAIR_REASON Tend did not seal the line in time",
  ]);
  expect(safeLines(log, wanted, 1)).toHaveLength(1);
});

describe("the two Homes", () => {
  let root = "";
  /** A Home that says which source it came from, and which device it saw. */
  const home = (name: string, source: string, body: string) => {
    const folder = join(root, name, source, "tooling/release");
    mkdirSync(folder, { recursive: true });
    writeFileSync(
      join(folder, "mobile-peer.ts"),
      `const [folder, step] = process.argv.slice(2);
const put = (name: string, text: string) => Bun.write(folder + "/" + step + "." + name, text);
console.error("2026-12-18T12:00:00.000Z phone: ${source} Home for " + step);
console.error("listening on https://127.0.0.1:4433");
${body}`,
    );
    return join(root, name, source);
  };
  const pairIn = (name: string, oldBody: string, newBody: string) =>
    homes(
      {
        sources: {
          old: home(name, "previous", oldBody),
          new: home(name, "current", newBody),
        },
        folder: join(root, name, "peer"),
        tls: null,
      },
      untilOn(realClock),
      () => {},
      [],
    );
  const paired = (device: string) =>
    `await put("connected", "${device}"); await put("ready", "ready"); setInterval(() => {}, 1000);`;
  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), "tend-phone-homes-"));
  });
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  test("the old app pairs with the old release's Home and the upgraded one finds the current one", async () => {
    const two = pairIn("same", paired("device-1"), paired("device-1"));
    const before = await two.start("old");
    await before.connected();
    expect(two.reports()).toEqual([
      "2026-12-18T12:00:00.000Z phone: previous Home for old",
    ]);
    await before.stop();
    const after = await two.start("new");
    await after.connected();
    expect(two.reports()).toEqual([
      "2026-12-18T12:00:00.000Z phone: current Home for new",
    ]);
    await after.stop();
  });

  test("a phone that comes back as another device fails, and so does a Home that stops", async () => {
    const other = pairIn("other", paired("device-1"), paired("device-2"));
    await (await other.start("old")).stop();
    const after = await other.start("new");
    expect(await outcome(after.connected())).toBe(
      "the device identity changed",
    );
    await after.stop();
    const gone = pairIn("gone", "process.exit(3);", "");
    expect(await outcome(gone.start("old"))).toBe(
      "the pairing fixture stopped before the check ended",
    );
  });
});
