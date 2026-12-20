import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from "bun:test";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const script = resolve(import.meta.dir, "linux-runtime.sh");
const probe = resolve(import.meta.dir, "desktop-upgrade.py");
let sharedBin = "";
let root = "";
let calls = "";

type Machine = {
  readonly kernel: string;
  readonly arch: string;
  readonly uid: string;
};
const runner: Machine = { kernel: "Linux", arch: "x86_64", uid: "1001" };

let currentMachine: Machine = runner;
let dockerMode = "ok";
let nixMode = "missing";

const writeStub = (dir: string, name: string, body: string) => {
  const path = join(dir, name);
  writeFileSync(path, `#!/bin/bash\n${body}\n`);
  chmodSync(path, 0o755);
};

const machine = (made: Machine) => {
  currentMachine = made;
};

const fixture = (target: string) => {
  mkdirSync(join(root, "temp", target, "old"), { recursive: true });
  mkdirSync(join(root, "temp", target, "new"), { recursive: true });
  writeFileSync(join(root, "temp", target, "driver"), "#!/bin/sh\n");
  chmodSync(join(root, "temp", target, "driver"), 0o755);
};

const ci = {
  GITHUB_ACTIONS: "true",
  RUNNER_ENVIRONMENT: "github-hosted",
  RUNNER_TEMP: "",
  TARGET: "linux-x64",
  CURRENT: "0.1.77",
  VERSION: "0.1.78",
};

const run = (args: readonly string[], env: Partial<typeof ci> = {}) => {
  const binPath =
    nixMode === "missing"
      ? `${sharedBin}/base`
      : `${sharedBin}/with-nix:${sharedBin}/base`;
  const done = Bun.spawnSync(["bash", script, ...args], {
    env: {
      PATH: `${binPath}:/usr/bin:/bin`,
      HOME: join(root, "home"),
      STUB_KERNEL: currentMachine.kernel,
      STUB_ARCH: currentMachine.arch,
      STUB_UID: currentMachine.uid,
      STUB_CALLS: calls,
      STUB_DOCKERFILE: join(root, "dockerfile"),
      STUB_DOCKER: dockerMode,
      STUB_NIX: nixMode,
      ...ci,
      RUNNER_TEMP: join(root, "temp"),
      ...env,
    },
    stdout: "pipe",
    stderr: "pipe",
  });
  return {
    code: done.exitCode,
    said: `${done.stdout.toString()}${done.stderr.toString()}`,
    ran: readFileSync(calls, "utf8"),
  };
};

const fixtureAt = (target: string) => join(root, "temp", target);

beforeAll(() => {
  sharedBin = mkdtempSync(join(tmpdir(), "linux-runtime-stubs-"));
  mkdirSync(join(sharedBin, "base"));
  mkdirSync(join(sharedBin, "with-nix"));
  writeStub(
    join(sharedBin, "base"),
    "uname",
    `[[ "$1" == -m ]] && echo "$STUB_ARCH" || echo "$STUB_KERNEL"`,
  );
  writeStub(
    join(sharedBin, "base"),
    "id",
    `[[ "$1" == -un ]] && echo runner || { [[ "$1" == -g ]] && echo 118 || echo "$STUB_UID"; }`,
  );
  writeStub(
    join(sharedBin, "base"),
    "docker",
    `printf 'docker %s\\n' "$*" >> "$STUB_CALLS"\ncase "$STUB_DOCKER" in\n  fail7) exit 7 ;;\n  fail3) [[ "$1" == run ]] && exit 3; [[ "$1" == build ]] && cat > "$STUB_DOCKERFILE"; exit 0 ;;\n  *) [[ "$1" == build ]] && if [[ " $* " == *" -f - "* ]]; then cat > "$STUB_DOCKERFILE"; else cp "\${*: -1}/Dockerfile" "$STUB_DOCKERFILE"; fi; exit 0 ;;\nesac`,
  );
  writeStub(
    join(sharedBin, "with-nix"),
    "nix",
    `printf 'nix %s\\n' "$*" >> "$STUB_CALLS"\n[[ "$STUB_NIX" == fail5 ]] && exit 5\necho /nix/store/abc-tend-nix-runtime`,
  );
});

afterAll(() => rmSync(sharedBin, { recursive: true, force: true }));

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "linux-runtime-test-"));
  calls = join(root, "calls.log");
  writeFileSync(calls, "");
  mkdirSync(join(root, "home"));
  currentMachine = runner;
  dockerMode = "ok";
  nixMode = "missing";
  fixture("linux-x64");
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("nothing runs until the request, the runner and the fixture are right", () => {
  test("an unknown distro, or none, is refused with the usage", () => {
    for (const args of [[], ["unknown"], ["ubuntu-24.04", "nix"]]) {
      const { code, said, ran } = run(args);
      expect([
        code,
        said.startsWith(
          "linux-runtime refused: usage: bash tooling/release/linux-runtime.sh ubuntu-22.04|",
        ),
        ran,
      ]).toEqual([2, true, ""]);
    }
  });

  test("outside a GitHub-hosted runner it refuses", () => {
    for (const env of [
      { GITHUB_ACTIONS: "" },
      { RUNNER_ENVIRONMENT: "self-hosted" },
    ]) {
      const { code, said, ran } = run(["debian-12"], env);
      expect([code, said, ran.includes("docker")]).toEqual([
        2,
        "linux-runtime refused: only a GitHub-hosted runner runs this lane\n",
        false,
      ]);
    }
  });

  test("a Mac, a root caller, or a target that is not the runner's own architecture is refused", () => {
    const cases: readonly [Machine, Partial<typeof ci>, string][] = [
      [{ ...runner, kernel: "Darwin" }, {}, "the runner is Darwin, not Linux"],
      [{ ...runner, uid: "0" }, {}, "run this as the runner user, not root"],
      [
        { ...runner, arch: "aarch64" },
        {},
        "TARGET linux-x64 is not this runner's linux-arm64",
      ],
      [
        runner,
        { TARGET: "linux-riscv64" },
        "TARGET linux-riscv64 is not this runner's linux-x64",
      ],
    ];
    for (const [made, env, why] of cases) {
      machine(made);
      const { code, said, ran } = run(["fedora-43"], env);
      expect([code, said, ran.includes("docker")]).toEqual([
        2,
        `linux-runtime refused: ${why}\n`,
        false,
      ]);
    }
  });

  test("versions that are malformed or do not advance are refused", () => {
    expect(run(["debian-13"], { CURRENT: "v0.1.77" }).said).toBe(
      "linux-runtime refused: CURRENT v0.1.77 is not a version like 0.1.77\n",
    );
    expect(run(["debian-13"], { VERSION: "" }).said).toBe(
      "linux-runtime refused: VERSION  is not a version like 0.1.77\n",
    );
    expect(run(["debian-13"], { VERSION: "0.1.77" }).said).toBe(
      "linux-runtime refused: 0.1.77 is not newer than 0.1.77\n",
    );
    expect(
      run(["debian-13"], { CURRENT: "0.2.0", VERSION: "0.1.99" }).said,
    ).toBe("linux-runtime refused: 0.1.99 is not newer than 0.2.0\n");
  });

  test("a missing old build, new build or executable driver is refused", () => {
    rmSync(join(fixtureAt("linux-x64"), "new"), { recursive: true });
    expect(run(["ubuntu-22.04"]).said).toBe(
      `linux-runtime refused: ${fixtureAt("linux-x64")}/new is not a build folder\n`,
    );
    mkdirSync(join(fixtureAt("linux-x64"), "new"));
    chmodSync(join(fixtureAt("linux-x64"), "driver"), 0o644);
    const { code, said, ran } = run(["ubuntu-22.04"]);
    expect([code, said, ran]).toEqual([
      2,
      `linux-runtime refused: ${fixtureAt("linux-x64")}/driver is not an executable driver\n`,
      "",
    ]);
  });
});

describe("a distro runs the real probe in its own non-root container", () => {
  const pins = (
    JSON.parse(
      readFileSync(resolve(import.meta.dir, "runtime-images.json"), "utf8"),
    ) as { readonly images: Record<string, string> }
  ).images;
  const distros = [
    "ubuntu-22.04",
    "ubuntu-24.04",
    "ubuntu-26.04",
    "debian-12",
    "debian-13",
    "fedora-43",
    "arch",
  ] as const;

  test("each distro pulls only its pinned GHCR image, then adds the runner's user offline", () => {
    for (const distro of distros) {
      writeFileSync(calls, "");
      const { code, ran } = run([distro]);
      const [pull, build] = ran.split("\n");
      const pinned = pins[`${distro} linux-x64`]!;
      expect(code).toBe(0);
      expect(pinned).toMatch(
        /^ghcr[.]io\/[a-z0-9-]+\/tend-runtime@sha256:[a-f0-9]{64}$/,
      );
      expect(pull).toBe(`docker pull --platform linux/amd64 ${pinned}`);
      expect(build).toMatch(
        new RegExp(
          `^docker build --network none --platform linux/amd64 --tag tend-linux-runtime:${distro} -f - /\\S+/tend-linux-image[.]\\w+$`,
        ),
      );
      expect(readFileSync(join(root, "dockerfile"), "utf8")).toBe(
        `FROM ${pinned}\nRUN echo "tend:x:1001:118:Tend:/tmp:/bin/sh" >> /etc/passwd\n`,
      );
      expect(ran).not.toMatch(/public[.]ecr[.]aws|apt-get|dnf|pacman/);
    }
  });

  test("every image distro is pinned for each architecture the release runs it on", () => {
    const expected = distros
      .flatMap((distro) =>
        (distro === "arch" ? ["linux-x64"] : ["linux-x64", "linux-arm64"]).map(
          (target) => `${distro} ${target}`,
        ),
      )
      .sort();
    expect(Object.keys(pins).sort()).toEqual(expected);
  });

  test("Arch uses its native x86_64 userland for the same desktop upgrade, never a substituted ARM image", () => {
    const { code, ran } = run(["arch"]);
    expect(code).toBe(0);
    expect(ran).toContain(
      `docker pull --platform linux/amd64 ${pins["arch linux-x64"]}`,
    );
    expect(ran).toContain(
      "tend-linux-runtime:arch dbus-run-session -- xvfb-run -a python3 /probe/desktop-upgrade.py /fixture/old /fixture/new 0.1.77 0.1.78 /fixture/driver",
    );
    writeFileSync(calls, "");
    machine({ ...runner, arch: "aarch64" });
    fixture("linux-arm64");
    const unsupported = run(["arch"], { TARGET: "linux-arm64" });
    expect(unsupported.code).toBe(2);
    expect(unsupported.ran).toBe("");
  });

  test("the run is the runner's uid with the fixture and the probe read-only, and the exact probe command", () => {
    const { code, ran } = run(["debian-12"]);
    const line = ran.split("\n")[2]!;
    expect(code).toBe(0);
    expect(line).toStartWith(
      "docker run --rm --pull never --platform linux/amd64 --user 1001:118 --read-only --tmpfs /tmp:exec,mode=1777 --shm-size 512m --cap-drop ALL --security-opt no-new-privileges --network none",
    );
    expect(line).toContain(`--volume ${fixtureAt("linux-x64")}:/fixture:ro`);
    expect(line).toContain(
      "/personal_upgrade.py:/probe/personal_upgrade.py:ro",
    );
    expect(line).toContain(`--volume ${probe}:/probe/desktop-upgrade.py:ro`);
    expect(line).toEndWith(
      " tend-linux-runtime:debian-12 dbus-run-session -- xvfb-run -a python3 /probe/desktop-upgrade.py /fixture/old /fixture/new 0.1.77 0.1.78 /fixture/driver",
    );
    expect([
      line.includes("--privileged"),
      line.includes(":rw"),
      line.includes("--user 0"),
      ran.includes("sudo"),
      ran.includes("nix"),
    ]).toEqual([false, false, false, false, false]);
  });

  test("an arm64 runner pulls the arm64 image and uses the arm64 fixture and platform", () => {
    machine({ ...runner, arch: "aarch64" });
    fixture("linux-arm64");
    const { code, ran } = run(["ubuntu-24.04"], { TARGET: "linux-arm64" });
    expect(code).toBe(0);
    expect(ran).toContain(
      `docker pull --platform linux/arm64 ${pins["ubuntu-24.04 linux-arm64"]}`,
    );
    expect(ran).toContain(
      "docker build --network none --platform linux/arm64 ",
    );
    expect(ran).toContain(`--volume ${fixtureAt("linux-arm64")}:/fixture:ro`);
  });

  test("a failed pull or probe fails the lane", () => {
    dockerMode = "fail7";
    const refused = run(["ubuntu-26.04"]);
    expect([refused.code, refused.ran.includes("docker run")]).toEqual([
      7,
      false,
    ]);
    writeFileSync(calls, "");
    dockerMode = "fail3";
    const { code, ran } = run(["ubuntu-26.04"]);
    expect([code, ran.split("\n").filter(Boolean).length]).toEqual([3, 3]);
  });
});

describe("the Nix runtime has its own loader, WebKit and libraries", () => {
  test("it builds a pinned Nix root and mounts only the read-only store into the scratch image", () => {
    nixMode = "ok";
    const { code, ran } = run(["nix"]);
    expect(code).toBe(0);
    expect(ran).toContain(
      "nix build --no-write-lock-file --no-link --print-out-paths --impure --expr",
    );
    expect(ran).toContain("nix-runtime.nix");
    expect(ran).toContain(
      "docker build --platform linux/amd64 --tag tend-linux-runtime:nix -f - /nix/store/abc-tend-nix-runtime",
    );
    expect(readFileSync(join(root, "dockerfile"), "utf8")).toStartWith(
      "FROM scratch",
    );
    expect(ran).toContain("--volume /nix/store:/nix/store:ro");
    expect(ran).toContain(
      "dbus-run-session -- xvfb-run -a python3 /probe/desktop-upgrade.py",
    );
  });

  test("an unavailable Nix closure blocks the check", () => {
    nixMode = "fail5";
    const result = run(["nix"]);
    expect(result.code).toBe(5);
    expect(result.ran).not.toContain("docker");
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
