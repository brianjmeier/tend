import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  type Asked,
  type Machine,
  nixImport,
  refusedRun,
  upgradeIn,
} from "./linux-runtime";
import pins from "./runtime-images.json" with { type: "json" };

const RUNNER: Machine = {
  platform: "linux",
  arch: "x64",
  uid: 1001,
  gid: 118,
};
const ARM: Machine = { ...RUNNER, arch: "arm64" };
const DISTROS = [
  ...["ubuntu-22.04", "ubuntu-24.04", "ubuntu-26.04"],
  ...["debian-12", "debian-13", "fedora-43", "arch"],
];

let fixture = "";
const asking = (distro: string, change: Partial<Asked> = {}): Asked => ({
  distro,
  target: "linux-x64",
  old: "0.1.77",
  next: "0.1.78",
  fixture,
  ...change,
});

beforeEach(() => {
  fixture = mkdtempSync(join(tmpdir(), "linux-runtime-"));
  for (const build of ["old", "new"]) mkdirSync(join(fixture, build));
  for (const program of ["driver", "check"])
    writeFileSync(join(fixture, program), "", { mode: 0o755 });
});
afterEach(() => rmSync(fixture, { recursive: true, force: true }));

/** Everything one run asked of the machine, with `failing` naming the command that fails. */
const run = async (asked: Asked, machine = RUNNER, failing = "") => {
  const ran: string[] = [];
  const files: string[] = [];
  const execute = async (command: readonly string[], stdin = "") => {
    const line = command.join(" ");
    ran.push(line);
    if (stdin !== "") files.push(stdin);
    if (failing !== "" && line.startsWith(failing))
      throw new Error(`${failing} ended with 7`);
    return command[0] === "nix" ? "/nix/store/abc-tend-nix-runtime\n" : "";
  };
  const why = await upgradeIn(asked, machine, execute, execute).then(
    () => null,
    (error: Error) => error.message,
  );
  return { why, ran, files };
};

describe("nothing runs until the request, the runner and the fixture are right", () => {
  test("an unknown distro, another machine, a root caller or versions that do not advance are refused", () => {
    const refusal = (
      distro: string,
      change: Partial<Asked> = {},
      machine: Partial<Machine> = {},
    ) => refusedRun(asking(distro, change), { ...RUNNER, ...machine });
    expect(refusal("debian-12")).toBeNull();
    expect(refusal("nix")).toBeNull();
    expect(refusal("gentoo")).toStartWith(
      "usage: bun tooling/release/linux-runtime.ts ubuntu-22.04|",
    );
    expect(refusal("nix", {}, { platform: "darwin" })).toBe(
      "the runner is darwin, not linux",
    );
    expect(refusal("nix", {}, { uid: 0 })).toBe(
      "run this as the runner user, not root",
    );
    expect(refusal("nix", {}, { arch: "arm64" })).toBe(
      "TARGET linux-x64 is not this runner's linux-arm64",
    );
    expect(refusal("arch", { target: "linux-arm64" }, { arch: "arm64" })).toBe(
      "the Arch Linux base image requires x86_64",
    );
    expect(refusal("nix", { old: "v0.1.77" })).toBe(
      "v0.1.77 is not a version like 0.1.77",
    );
    expect(refusal("nix", { old: "0.2.0", next: "0.1.99" })).toBe(
      "0.1.99 is not newer than 0.2.0",
    );
  });

  test("a missing build or a check that is not executable is refused", async () => {
    chmodSync(join(fixture, "check"), 0o644);
    expect(await run(asking("debian-12"))).toMatchObject({
      why: `${fixture}/check is not an executable check`,
      ran: [],
    });
    rmSync(join(fixture, "new"), { recursive: true });
    expect(await run(asking("debian-12"))).toMatchObject({
      why: `${fixture}/new is not a build folder`,
      ran: [],
    });
  });

  test("outside a GitHub-hosted runner the command refuses", () => {
    const done = Bun.spawnSync(
      [process.execPath, join(import.meta.dir, "linux-runtime.ts"), "nix"],
      { env: { GITHUB_ACTIONS: "true", RUNNER_ENVIRONMENT: "self-hosted" } },
    );
    expect([done.exitCode, done.stderr.toString()]).toEqual([
      2,
      "linux-runtime refused: a disposable GitHub-hosted runner is required\n",
    ]);
  });
});

describe("a distro runs the real check in its own non-root container", () => {
  test("each distro pulls only its pinned image, adds the runner's user offline, and gets the fixture read-only", async () => {
    for (const [machine, platform, distros] of [
      [RUNNER, "linux/amd64", DISTROS],
      [ARM, "linux/arm64", DISTROS.filter((distro) => distro !== "arch")],
    ] as const)
      for (const distro of distros) {
        const target = `linux-${machine.arch}`;
        const pinned = (pins.images as Record<string, string>)[
          `${distro} ${target}`
        ];
        const tag = `tend-linux-runtime:${distro}`;
        expect(pinned).toMatch(
          /^ghcr[.]io\/[a-z0-9-]+\/tend-runtime@sha256:[a-f0-9]{64}$/,
        );
        expect(await run(asking(distro, { target }), machine)).toEqual({
          why: null,
          ran: [
            `docker pull --platform ${platform} ${pinned}`,
            `docker build --network none --platform ${platform} --tag ${tag} -`,
            `docker run --rm --pull never --platform ${platform} --user 1001:118 --read-only --tmpfs /tmp:exec,mode=1777 --shm-size 512m --cap-drop ALL --security-opt no-new-privileges --network none --volume ${fixture}:/fixture:ro ${tag} dbus-run-session -- xvfb-run -a /fixture/check /fixture/old /fixture/new 0.1.77 0.1.78 /fixture/driver`,
          ],
          files: [
            `FROM ${pinned}\nRUN echo "tend:x:1001:118:Tend:/tmp:/bin/sh" >> /etc/passwd\n`,
          ],
        });
      }
  });

  test("every image distro is pinned for each architecture the release runs it on", () => {
    expect(Object.keys(pins.images).sort()).toEqual(
      DISTROS.flatMap((distro) =>
        (distro === "arch" ? ["linux-x64"] : ["linux-x64", "linux-arm64"]).map(
          (target) => `${distro} ${target}`,
        ),
      ).sort(),
    );
  });

  test("a failed pull stops before the container, and a failed check fails the lane", async () => {
    const pull = await run(asking("ubuntu-26.04"), RUNNER, "docker pull");
    expect([pull.why, pull.ran.length]).toEqual([
      "docker pull ended with 7",
      1,
    ]);
    const check = await run(asking("ubuntu-26.04"), RUNNER, "docker run");
    expect([check.why, check.ran.length]).toEqual([
      "docker run ended with 7",
      3,
    ]);
  });
});

describe("the Nix runtime has its own loader, WebKit and libraries", () => {
  test("it builds a pinned Nix root and mounts only the read-only store beside the fixture", async () => {
    const { why, ran, files } = await run(asking("nix"));
    expect(why).toBeNull();
    expect(ran).toHaveLength(3);
    expect(ran[0]).toMatch(
      /^nix build --no-write-lock-file --no-link --print-out-paths --impure --expr import "\/[^"]+\/nix-runtime[.]nix" [{][}]$/,
    );
    expect(ran[1]).toBe(
      "docker build --platform linux/amd64 --tag tend-linux-runtime:nix -f - /nix/store/abc-tend-nix-runtime",
    );
    expect(files[0]).toStartWith("FROM scratch\n");
    expect(files[0]).toContain("runner:x:1001:118:runner:/tmp:/bin/sh");
    expect(ran[2]).toContain(
      ` --volume ${fixture}:/fixture:ro --volume /nix/store:/nix/store:ro tend-linux-runtime:nix dbus-run-session `,
    );
    expect(ran[2]!.match(/--volume/g)).toHaveLength(2);
  });

  test("its path is one to Nix, whatever the checkout's folder is called", () => {
    expect(nixImport("/my code/tend/a.nix")).toBe(
      'import "/my code/tend/a.nix" {}',
    );
    expect(nixImport('/a"b\\c${d}/a.nix')).toBe(
      'import "/a\\"b\\\\c\\${d}/a.nix" {}',
    );
  });

  test("an unavailable Nix closure blocks the check", async () => {
    const { why, ran } = await run(asking("nix"), RUNNER, "nix build");
    expect([why, ran.length]).toEqual(["nix build ended with 7", 1]);
  });
});

test("the scratch Nix root has a real session bus and can run the toolkit compiler with a stripped environment", async () => {
  const nix = await Bun.file(join(import.meta.dir, "nix-runtime.nix")).text();
  expect(nix).toContain('${pkgs.makeDBusConf} "$out/etc/dbus-1"');
  expect(nix).toContain("/run/current-system/sw/share/nix-ld/lib");
  expect(nix).toContain(
    "env -i BUN_BE_BUN=1 /fixture/new/Tend/bin/tend-daemon",
  );
  expect(nix).toContain("dbus-run-session --");
  expect(nix).toContain("${pkgs.cacert}/etc/ssl/certs/ca-bundle.crt");
  expect(nix).toContain(
    "export SSL_CERT_FILE=/etc/ssl/certs/ca-certificates.crt",
  );
  expect(nix).toContain("get_ca_certs()");
});
