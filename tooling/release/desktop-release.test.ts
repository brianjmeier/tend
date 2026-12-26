import { expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  archived,
  desktopCheck,
  otherTrust,
  shipsPeer,
} from "./desktop-release";

const pack = (failAt: "fixture" | "candidate") => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "tend-pack-output-")));
  try {
    const run = join(dir, "runner");
    const previous = join(run, "current");
    mkdirSync(previous, { recursive: true });
    const baseline = "1".repeat(40);
    const program = (name: string, body: string) =>
      writeFileSync(join(dir, name), "#!/bin/bash\nset -eu\n" + body, {
        mode: 0o700,
      });
    program("git", 'echo "$BASELINE"');
    program(
      "bun",
      `
stage=candidate
if [[ "$PWD" = "$RUNNER_TEMP/current" ]]; then stage=fixture; fi
awk 'BEGIN { for (i=0;i<6000;i++) print "     1000  shipped/file-" i }'
if [[ "$stage" = "$FAIL_AT" ]]; then
  echo "last detail for $stage"
  echo "cannot build $stage" >&2
  exit 23
fi
out=.cache/tend/build/0.0.0+abcd
mkdir -p "$out"/{Tend.app,macos-arm64,code}
touch "$out"/{manifest.json,macos-arm64.tar.gz}
echo "built $stage"
`,
    );
    const result = Bun.spawnSync(
      [
        process.execPath,
        join(import.meta.dir, "desktop-release.ts"),
        "package",
      ],
      {
        cwd: dir,
        env: {
          PATH: dir + ":/bin:/usr/bin",
          RUNNER_TEMP: run,
          TARGET: "macos-arm64",
          CURRENT: "0.0.0",
          VERSION: "0.0.1",
          BASELINE: baseline,
          RELEASE: "false",
          PUBLISHED: "false",
          FAIL_AT: failAt,
        },
        stdout: "pipe",
        stderr: "pipe",
      },
    );
    return {
      code: result.exitCode,
      output: result.stdout.toString() + result.stderr.toString(),
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

test.each(["fixture", "candidate"] as const)(
  "a large desktop inventory leaves the %s failure and the build's exit code visible in CI",
  (stage) => {
    const { code, output } = pack(stage);
    expect(code).toBe(1);
    expect(output).toContain("the build ended with 23");
    expect(output).toContain("cannot build " + stage);
    expect(output).toContain("last detail for " + stage);
    expect(output.length).toBeLessThan(4096);
    if (stage === "candidate") expect(output).toContain("built fixture");
  },
);

test("the app is checked on a display of its own, and once signed under the real user manager on its own bus", () => {
  const upgrade = {
    from: "/old",
    to: "/new",
    old: "0.1.77",
    next: "0.1.78",
    driver: "/driver",
  };
  const check =
    "bun tooling/release/desktop-upgrade.ts /old /new 0.1.77 0.1.78 /driver";
  const session = { XDG_RUNTIME_DIR: "/run/user/7" };
  const asked = (target: string, isSigned: boolean) =>
    desktopCheck(target, upgrade, isSigned ? session : null).join(" ");
  expect(asked("macos-arm64", false)).toBe(check);
  expect(asked("macos-arm64", true)).toBe(check);
  expect(asked("linux-x64", false)).toBe(
    `dbus-run-session -- xvfb-run -a ${check}`,
  );
  expect(asked("linux-arm64", true)).toBe(`xvfb-run -a ${check} --systemd`);
});

test("a published peer counts only if the signed app names it once, for its own system and by its hash", () => {
  const peer = { system: "linux-x64", sha256: "aa" };
  const ships = (archives: readonly (typeof peer)[], nativePeers = true) =>
    shipsPeer({ nativePeers, archives }, "linux-x64", "aa");
  expect(ships([peer, { system: "linux-arm64", sha256: "aa" }])).toBeTrue();
  expect(ships([peer], false)).toBeFalse();
  expect(ships([])).toBeFalse();
  expect(ships([peer, peer])).toBeFalse();
  expect(ships([{ ...peer, sha256: "bb" }])).toBeFalse();
  expect(shipsPeer({}, "linux-x64", "aa")).toBeFalse();
});

test("what cannot be packaged, taken apart or upgraded is refused before anything runs", () => {
  const run = (
    words: readonly string[],
    env: Readonly<Record<string, string>> = {},
  ) => {
    const done = Bun.spawnSync(
      [process.execPath, join(import.meta.dir, "desktop-release.ts"), ...words],
      {
        env: {
          PATH: "/nowhere",
          RUNNER_TEMP: "/nowhere",
          TARGET: "linux-x64",
          CURRENT: "0.1.77",
          VERSION: "0.1.78",
          PUBLISHED: "true",
          RELEASE: "false",
          ...env,
        },
        stdout: "ignore",
        stderr: "pipe",
      },
    );
    return [done.exitCode, done.stderr.toString()];
  };
  const refused = (why: string) => [
    2,
    expect.stringContaining(`desktop-release refused: ${why}`),
  ];
  expect(run([])).toEqual(refused("usage: "));
  expect(run(["package", "linux-x64"])).toEqual(refused("usage: "));
  expect(run(["restore"])).toEqual(refused("usage: "));
  expect(run(["restore", "../etc"])).toEqual(
    refused("../etc is no desktop target"),
  );
  expect(run(["restore", "linux-x64"])).toEqual(
    refused("/nowhere/linux-x64.tar is missing"),
  );
  expect(run(["package"], { TARGET: "windows" })).toEqual(
    refused("windows is no desktop target"),
  );
  expect(run(["package"], { VERSION: "0.1.77" })).toEqual(
    refused("0.1.77 is not newer than 0.1.77"),
  );
  expect(run(["package"], { PUBLISHED: "false" })).toEqual(
    refused("0.1.77 is not published"),
  );
  expect(run(["signed"], { RUNNER_ENVIRONMENT: "self-hosted" })).toEqual(
    refused("a disposable GitHub-hosted runner is required"),
  );
});

test("a release with uncommitted changes is refused before either side is built", () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "tend-pack-dirty-")));
  try {
    for (const [name, body] of [
      ["git", "echo ' M packages/world/src/install.ts'"],
      ["bun", `touch ${join(dir, "built")}`],
    ] as const)
      writeFileSync(join(dir, name), `#!/bin/bash\n${body}\n`, {
        mode: 0o700,
      });
    const done = Bun.spawnSync(
      [
        process.execPath,
        join(import.meta.dir, "desktop-release.ts"),
        "package",
      ],
      {
        cwd: dir,
        env: {
          PATH: `${dir}:/usr/bin:/bin`,
          RUNNER_TEMP: dir,
          TARGET: "linux-x64",
          CURRENT: "0.1.77",
          VERSION: "0.1.78",
          PUBLISHED: "true",
          DISTRIBUTION: "own/tend",
          RELEASE: "true",
        },
        stdout: "ignore",
        stderr: "pipe",
      },
    );
    expect([done.exitCode, done.stderr.toString()]).toEqual([
      2,
      "desktop-release refused: a release is packaged only from a clean checkout\n",
    ]);
    expect(existsSync(join(dir, "built"))).toBeFalse();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("both signed upgrades run in the session they were given, and one that fails is named once both ended", async () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "tend-both-")));
  try {
    const log = join(dir, "log");
    const program = (name: string, body: string) =>
      writeFileSync(join(dir, name), `#!/bin/bash\n${body}\n`, {
        mode: 0o700,
      });
    program(
      "xvfb-run",
      'echo "desktop $XDG_RUNTIME_DIR $DBUS_SESSION_BUS_ADDRESS ${!#}" >> "$LOG"; exit 3',
    );
    program(
      "bun",
      'sleep 0.3; echo "linked $XDG_RUNTIME_DIR $DBUS_SESSION_BUS_ADDRESS" >> "$LOG"; echo linked words',
    );
    writeFileSync(
      join(dir, "both.ts"),
      `import { upgradeBoth } from ${JSON.stringify(join(import.meta.dir, "desktop-release.ts"))};
import { runCheck } from ${JSON.stringify(join(import.meta.dir, "gate.ts"))};
await runCheck("both", (closers) =>
  upgradeBoth(
    "linux-x64",
    { from: "/old", to: "/new", old: "0.1.77", next: "0.1.78", driver: "/d" },
    { XDG_RUNTIME_DIR: "/run/user/7", DBUS_SESSION_BUS_ADDRESS: "unix:path=/run/user/7/bus" },
    closers,
  ),
);`,
    );
    const done = Bun.spawnSync([process.execPath, join(dir, "both.ts")], {
      env: { PATH: `${dir}:/usr/bin:/bin`, LOG: log, RUNNER_TEMP: dir },
      stdout: "pipe",
      stderr: "pipe",
    });
    expect([done.exitCode, done.stderr.toString()]).toEqual([
      1,
      "both failed: the desktop upgrade did not pass\n",
    ]);
    expect(done.stdout.toString()).toBe("linked words\n");
    expect(readFileSync(log, "utf8").trim().split("\n").sort()).toEqual([
      "desktop /run/user/7 unix:path=/run/user/7/bus --systemd",
      "linked /run/user/7 unix:path=/run/user/7/bus",
    ]);
    expect(readdirSync(dir).filter((name) => name.startsWith("tend-"))).toEqual(
      [],
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a package is archived whole or not at all", async () => {
  const dir = mkdtempSync(join(tmpdir(), "tend-archive-"));
  try {
    const from = join(dir, "from");
    mkdirSync(from);
    writeFileSync(join(from, "driver"), "run me", { mode: 0o755 });
    const to = join(dir, "to.tar");
    writeFileSync(to, "an older and larger archive".repeat(1000));
    await archived(from, to);
    expect(readFileSync(to).length).toBeLessThan(2000);
    const listed = Bun.spawnSync(["tar", "-tvzf", to]).stdout.toString();
    expect(listed).toMatch(/^-rwxr-xr-x.*\.\/driver$/m);
    expect(
      await archived(join(dir, "missing"), to).catch(
        (error: Error) => error.message,
      ),
    ).toBe(`${join(dir, "missing")} was not archived whole`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a published app is upgraded only if it updates by this repository's address and key", () => {
  const holds = (...words: readonly string[]) =>
    otherTrust(
      Buffer.from(["\0", ...words, "\0"].join("\0")),
      "own/tend",
      "KEY",
    );
  const feed =
    "https://github.com/own/tend/releases/latest/download/latest.json";
  expect(holds(feed, "KEY")).toBeNull();
  expect(holds(feed.replace("own", "other"), "KEY")).toBe("update address");
  expect(holds(feed, "ANOTHER")).toBe("update key");
  expect(otherTrust(Buffer.from(feed), "own/tend", "")).toBe("update key");
});
