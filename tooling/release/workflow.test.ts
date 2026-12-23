import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { z } from "zod";

const root = resolve(import.meta.dir, "../..");
const source = await Bun.file(root + "/.github/workflows/update.yml").text();
const mobileSource = await Bun.file(
  root + "/.github/workflows/mobile-release.yml",
).text();
const step = z.looseObject({
  if: z.string().optional(),
  id: z.string().optional(),
  uses: z.string().optional(),
  run: z.string().optional(),
  env: z.record(z.string(), z.string()).optional(),
  with: z.record(z.string(), z.unknown()).optional(),
});
const job = z.looseObject({
  strategy: z
    .looseObject({ matrix: z.record(z.string(), z.unknown()) })
    .optional(),
  needs: z.array(z.string()).optional(),
  if: z.string().optional(),
  uses: z.string().optional(),
  environment: z.string().optional(),
  outputs: z.record(z.string(), z.string()).optional(),
  env: z.record(z.string(), z.string()).optional(),
  steps: z.array(step).optional(),
});
const schema = z.looseObject({
  on: z.record(z.string(), z.unknown()),
  permissions: z.record(z.string(), z.string()),
  concurrency: z.looseObject({ "cancel-in-progress": z.boolean() }),
  jobs: z.record(z.string(), job),
});
const workflow = schema.parse(Bun.YAML.parse(source));
const mobileWorkflow = schema.parse(Bun.YAML.parse(mobileSource));
const { jobs } = workflow;
const { jobs: mobileJobs } = mobileWorkflow;
const runsIn = (table: typeof jobs, name: string) =>
  table[name]!.steps!.map((one) => one.run ?? "").join("\n");
const runs = (name: string) => runsIn(jobs, name);
const mobileRuns = (name: string) => runsIn(mobileJobs, name);
const lineageIn = (table: typeof jobs, name: string): string[] =>
  (table[name]!.needs ?? []).flatMap((one) => [one, ...lineageIn(table, one)]);
const lineage = (name: string): string[] => lineageIn(jobs, name);
const mobileLineage = (name: string): string[] => lineageIn(mobileJobs, name);

test("upgrade jobs run for a candidate or an explicit rehearsal, and a rehearsal can never sign", () => {
  for (const [text, parsed, table] of [
    [source, workflow, jobs],
    [mobileSource, mobileWorkflow, mobileJobs],
  ] as const) {
    expect(Object.keys(parsed.on).sort()).toEqual([
      "workflow_call",
      "workflow_dispatch",
    ]);
    expect(parsed.on.workflow_call).toMatchObject({
      inputs: { release: { required: true, type: "boolean" } },
    });
    expect(parsed.on.workflow_dispatch).toBeNull();
    expect(parsed.permissions).toEqual({ contents: "read", actions: "read" });
    expect(parsed.concurrency["cancel-in-progress"]).toBe(false);
    expect(runsIn(table, "plan")).toContain("protection.ts release");
    expect(runsIn(table, "plan")).toContain("upgrade.ts plan");
    expect(text).not.toContain("secrets.TAURI_SIGNING_PRIVATE_KEY");
    expect(text).not.toMatch(
      /continue-on-error|--untested|install:local|publish:local|git push|secrets: inherit|pull_request_target|--clobber/,
    );
    for (const [, uses] of text.matchAll(/uses: (\S+)/g))
      if (!uses!.startsWith("./")) expect(uses).toMatch(/@[a-f0-9]{40}$/);
  }
  expect(runs("plan")).toContain("desktop.ts key");
  expect(source).toContain("secrets.NOTARY_API_PRIVATE_KEY");
  expect(mobileSource).toContain("secrets.TESTFLIGHT_API_PRIVATE_KEY");
});

test("desktop and phones are checked apart: neither the desktop's draft, iOS nor Android waits for another", () => {
  for (const gate of [
    "ci",
    "package-mac",
    "package-linux-x64",
    "package-linux-arm64",
    "linux-x64",
    "linux-arm64",
    "ready",
    "remote",
    "sign",
  ]) {
    expect(lineage("stage")).toContain(gate);
  }
  for (const mobileJob of [
    "android-build",
    "android",
    "ios-build",
    "ios-device",
    "ios",
    "mobile-android",
    "mobile-ios",
    "signed-android",
    "publish-android",
    "testflight",
  ]) {
    expect(jobs).not.toHaveProperty(mobileJob);
    expect(lineage("stage")).not.toContain(mobileJob);
  }
  for (const gate of [
    "ci",
    "ios-build",
    "ios-device",
    "ios",
    "ios-ready",
    "mobile-ios",
  ]) {
    expect(mobileLineage("testflight")).toContain(gate);
  }
  expect(mobileLineage("testflight")).not.toContain("android");
  expect(mobileLineage("testflight")).not.toContain("signed-android");
  expect(mobileLineage("testflight")).not.toContain("publish-android");

  for (const gate of [
    "ci",
    "android-build",
    "android",
    "android-ready",
    "mobile-android",
    "signed-android",
  ]) {
    expect(mobileLineage("publish-android")).toContain(gate);
  }
  expect(mobileLineage("publish-android")).not.toContain("ios");
  expect(mobileLineage("publish-android")).not.toContain("testflight");

  for (const target of [
    "macos-arm64",
    "linux-x64",
    "linux-arm64",
    "debian-12",
    "debian-13",
    "ubuntu-22.04",
    "ubuntu-24.04",
    "ubuntu-26.04",
    "fedora-43",
    "nix",
  ])
    expect(source).toContain(target);
  expect(jobs["package-mac"]?.["runs-on"]).toBe("macos-26");
  expect(runs("package-mac")).toContain("desktop-release.ts probe");
  expect(runs("package-linux-x64")).toContain("desktop-release.ts probe");
  expect(runs("package-linux-arm64")).toContain("desktop-release.ts probe");
  expect(runs("linux-x64")).toContain("linux-runtime.ts");
  expect(runs("linux-arm64")).toContain("linux-runtime.ts");
  expect(runs("remote")).toContain("desktop-release.ts signed");
  expect(mobileRuns("android-build")).toContain("android-upgrade.ts build");
  expect(mobileRuns("android-build")).not.toContain("system-images;");
  expect(mobileRuns("android")).toContain("android-upgrade.ts rehearse-apks");
  expect(mobileRuns("signed-android")).toContain(
    "system-images;android-35;google_apis;x86_64",
  );
  expect(mobileRuns("ios")).toContain("ios-upgrade.ts upgrade");
  expect(jobs.ci!.uses).toBe("./.github/workflows/ci.yml");
  expect(jobs.ci!.needs).toEqual(["plan"]);
  expect(mobileJobs.ci!.uses).toBe("./.github/workflows/ci.yml");
  expect(mobileJobs.ci!.needs).toEqual(["plan"]);
  expect(mobileJobs["mobile-android"]!.uses).toBe(
    "./.github/workflows/phone-beta.yml",
  );
  expect(mobileJobs["mobile-android"]!.needs).toContain("ci");
  expect(mobileJobs["mobile-ios"]!.uses).toBe(
    "./.github/workflows/phone-beta.yml",
  );
  expect(mobileJobs["mobile-ios"]!.needs).toContain("ci");
  expect(mobileRuns("testflight")).toContain("--upload-app");
  expect(runs("stage")).toContain("gh release download");
  expect(mobileRuns("testflight")).toContain("testflight.ts");
});

test("the release passes each protected phone secret by its exact name and nothing else", async () => {
  const phone = z
    .object({
      on: z.object({
        workflow_call: z.object({ secrets: z.record(z.string(), z.unknown()) }),
      }),
    })
    .parse(
      Bun.YAML.parse(
        await Bun.file(root + "/.github/workflows/phone-beta.yml").text(),
      ),
    );
  const names = [
    "ANDROID_KEYSTORE",
    "ANDROID_KEY_ALIAS",
    "ANDROID_KEYSTORE_PASSWORD",
    "ANDROID_KEY_PASSWORD",
    "IOS_CERTIFICATE",
    "IOS_CERTIFICATE_PASSWORD",
    "IOS_MOBILE_PROVISION",
    "IOS_WIDGET_PROVISION",
    "IOS_SHARE_PROVISION",
  ];
  const expectedSecrets = Object.fromEntries(
    names.map((key) => [key, "${{ secrets." + key + " }}"]),
  );
  expect(mobileJobs["mobile-android"]?.secrets).toEqual(expectedSecrets);
  expect(mobileJobs["mobile-ios"]?.secrets).toEqual(expectedSecrets);
  expect(phone.on.workflow_call.secrets).toEqual(
    Object.fromEntries(names.map((key) => [key, { required: true }])),
  );
});

test("credentials are scoped to protected jobs, and signing never touches a release", () => {
  const protectedDesktop = Object.entries(jobs).filter(([, config]) =>
    JSON.stringify(config).includes("secrets."),
  );
  for (const [name, config] of protectedDesktop) {
    expect(config.if).toContain("github.ref == 'refs/heads/main'");
    expect(config.if).toContain("needs.plan.outputs.release == 'true'");
    expect(config.environment).toBeDefined();
    expect(lineage(name)).toContain("ready");
  }
  const protectedMobile = Object.entries(mobileJobs).filter(
    ([name, config]) =>
      name === "mobile-android" ||
      name === "mobile-ios" ||
      JSON.stringify(config).includes("secrets."),
  );
  for (const [name, config] of protectedMobile) {
    expect(config.if).toContain("github.ref == 'refs/heads/main'");
    expect(config.if).toContain("needs.plan.outputs.release == 'true'");
    if (name !== "mobile-android" && name !== "mobile-ios")
      expect(config.environment).toBeDefined();
    const gates = mobileLineage(name);
    expect(gates.includes("android-ready") || gates.includes("ios-ready")).toBe(
      true,
    );
  }
  expect(jobs.sign?.environment).toBe("release");
  expect(jobs.sign?.["runs-on"]).toBe("macos-26");
  expect(mobileJobs["mobile-android"]?.if).toContain("inputs.release");
  expect(mobileJobs["mobile-ios"]?.if).toContain("inputs.release");
  expect(jobs.ready?.needs?.sort()).toEqual([
    "linux-arm64",
    "linux-x64",
    "package-linux-arm64",
    "package-linux-x64",
    "package-mac",
  ]);
  expect(runs("ready")).toContain("length == 5");
  expect(mobileJobs["android-ready"]?.needs?.sort()).toEqual([
    "android",
    "android-build",
  ]);
  expect(mobileRuns("android-ready")).toContain("length == 2");
  expect(mobileJobs["ios-ready"]?.needs?.sort()).toEqual([
    "ios",
    "ios-build",
    "ios-device",
  ]);
  expect(mobileRuns("ios-ready")).toContain("length == 3");
  expect(runs("sign")).toContain("notarize.ts");
  expect(runs("sign")).toContain("sign-desktop.ts");
  expect(runs("stage")).toContain("--draft --prerelease");
  expect(runs("stage")).toContain("diff -r");
  expect(mobileRuns("testflight")).toContain("--validate-app");
  expect(mobileRuns("testflight")).not.toContain("gh release");
  expect(runs("sign")).not.toContain("gh release");
  expect(mobileRuns("publish-android")).toContain("cmp ");
  expect(
    Object.keys(
      jobs.sign!.steps!.find((one) => one.id === "sign")!.env!,
    ).sort(),
  ).toEqual([
    "TAURI_SIGNING_PRIVATE_KEY",
    "TAURI_SIGNING_PRIVATE_KEY_PASSWORD",
  ]);
});

test("the daemon and Computer Use may both hear the microphone", async () => {
  const script = (name: string) =>
    Bun.file(resolve(import.meta.dir, name)).text();
  expect(await script("computer.plist")).toContain(
    "<key>com.apple.security.device.audio-input</key>",
  );
  expect(await script("daemon.plist")).toContain(
    "<key>com.apple.security.device.audio-input</key>",
  );
});

test("the Linux matrices require Arch x64 alongside all dual-architecture distributions without cross-arch waiting", () => {
  expect(jobs["linux-x64"]!.strategy!.matrix.distro).toEqual([
    "ubuntu-22.04",
    "ubuntu-24.04",
    "ubuntu-26.04",
    "debian-12",
    "debian-13",
    "fedora-43",
    "nix",
    "arch",
  ]);
  expect(jobs["linux-arm64"]!.strategy!.matrix.distro).toEqual([
    "ubuntu-22.04",
    "ubuntu-24.04",
    "ubuntu-26.04",
    "debian-12",
    "debian-13",
    "fedora-43",
    "nix",
  ]);
  expect(runs("linux-x64")).toContain(
    'linux-runtime.ts "${{ matrix.distro }}"',
  );
  expect(runs("linux-arm64")).toContain(
    'linux-runtime.ts "${{ matrix.distro }}"',
  );
});

test("unsigned Apple builds stay distinct from OTA signing and TestFlight, including a failed delivery", async () => {
  expect(mobileRuns("ios-device")).toContain(
    "bun tooling/release/ios-unsigned.ts",
  );
  expect(mobileRuns("ios-device")).toContain("aarch64-apple-ios");
  expect(runs("plan")).toContain("${TEND_APPLE_DISTRIBUTION:?}");
  expect(mobileRuns("plan")).toContain("${TEND_APPLE_DISTRIBUTION:?}");
  expect(mobileJobs["mobile-ios"]!.if).toContain(
    "needs.plan.outputs.apple == 'signed'",
  );
  expect(jobs.sign!.steps!.find((one) => one.id === "notarize")!.if).toContain(
    "needs.plan.outputs.apple == 'signed'",
  );
  expect(mobileJobs.testflight!.if).toContain(
    "needs.plan.outputs.apple == 'signed'",
  );
  expect(runs("stage")).toContain("not notarized");
});

test("the hosted upgrade checks exercise personal edits and exact release inputs", async () => {
  expect(mobileRuns("signed-android")).toContain(
    "bun install --frozen-lockfile",
  );
  expect(
    mobileJobs["signed-android"]!.steps!.some((one) =>
      one.uses?.startsWith("actions/setup-java@"),
    ),
  ).toBeTrue();
  const script = (name: string) =>
    Bun.file(root + "/tooling/release/" + name).text();
  expect(await script("desktop-upgrade.ts")).toContain("editPersonal(");
});

test("before accepting a candidate, launch it and prove it can itself install the next patch", async () => {
  for (const name of [
    "package-mac",
    "package-linux-x64",
    "package-linux-arm64",
  ]) {
    const packageSteps = runs(name);
    expect(packageSteps.indexOf("desktop-release.ts probe")).toBeGreaterThan(0);
    expect(packageSteps.indexOf("desktop-release.ts forward")).toBeGreaterThan(
      packageSteps.indexOf("desktop-release.ts probe"),
    );
  }
  const forward = await Bun.file(
    root + "/tooling/release/desktop-release.ts",
  ).text();
  expect(forward).not.toMatch(
    /install:local|publish:local|git push|TAURI_SIGNING|--untested/,
  );
});

test("release jobs select their Apple mode explicitly and compare build IDs before using release keys", async () => {
  expect(runs("plan")).toContain("${TEND_APPLE_DISTRIBUTION:?}");
  const prepare = runs("sign");
  expect(prepare).toContain("Tend/share/tend/build.json");
  expect(prepare.indexOf("Tend/share/tend/build.json")).toBeLessThan(
    prepare.indexOf("notarize.ts"),
  );
  expect(prepare.indexOf("Tend/share/tend/build.json")).toBeLessThan(
    prepare.indexOf("sign-desktop.ts"),
  );
});

test("each Apple family gets a separate runner and both must pass before any iOS delivery", () => {
  const apple = mobileJobs.ios!;
  expect(apple.strategy?.matrix).toEqual({ family: ["iPhone", "iPad"] });
  expect(apple.strategy?.["fail-fast"]).toBe(false);
  expect(mobileJobs["ios-ready"]!.needs).toContain("ios");
  const upgrade = apple.steps!.find((step) =>
    step.run?.includes("ios-upgrade.ts upgrade"),
  )!;
  expect(upgrade.run).toContain('upgrade "${{ matrix.family }}"');
  expect(upgrade.if).toBeUndefined();
  expect(mobileJobs["ios-device"]!.needs).toEqual(["plan"]);
  expect(mobileJobs["ios-device"]!.strategy).toBeUndefined();
  expect(
    mobileJobs["ios-device"]!.steps!.find((step) =>
      step.uses?.includes("actions/upload-artifact"),
    )?.if,
  ).toContain("github.event.repository.private");
});

test("the UI cache matches the actual Xcode build, simulator SDK and pairing sources, and is built once in ios-build", () => {
  const steps = mobileJobs["ios-build"]!.steps!;
  const xcode = steps.findIndex((step) => step.id === "ui-tools");
  expect(xcode).toBeGreaterThan(-1);
  const setup = steps[xcode]!.run!;
  expect(setup.indexOf("bun tooling/release/apple-tools.ts xcode")).toBe(0);
  expect(setup).toContain("xcodebuild -version");
  expect(setup).toContain(
    "xcrun --sdk iphonesimulator --show-sdk-build-version",
  );
  const cache = steps.findIndex((step) => step.id === "ui-runner-cache");
  expect(cache).toBeGreaterThan(xcode);
  const key = steps[cache]!.with!.key;
  for (const input of [
    "runner.arch",
    "steps.ui-tools.outputs.build",
    "ios-upgrade.ts",
    "mobile-ios.swift",
    "pairing/**",
  ])
    expect(key).toContain(input);
  expect(steps[cache]!.with!["restore-keys"]).toBeUndefined();
  expect(mobileRuns("ios-build")).toContain("ios-upgrade.ts runner");
  expect(mobileRuns("ios")).toContain(
    "shasum -a 256 -c ios-ui-runner.tar.gz.sha256",
  );
  expect(
    mobileRuns("ios").indexOf("shasum -a 256 -c ios-ui-runner.tar.gz.sha256"),
  ).toBeLessThan(mobileRuns("ios").indexOf("tar -xzf ios-ui-runner.tar.gz"));
  expect(mobileRuns("ios")).not.toMatch(/brew install|xcodegen/);
});

test("both simulators consume the same two checked builds by artifact ID without recompiling either app", () => {
  const build = mobileJobs["ios-build"]!;
  expect(build.strategy?.matrix).toEqual({ revision: ["old", "new"] });
  expect(build.needs).toEqual(["plan"]);
  expect(mobileRuns("ios-build")).toContain("source.ts");
  expect(mobileRuns("ios-build")).toContain("ios-upgrade.ts build");
  expect(mobileJobs.ios!.needs).toEqual(["plan", "ios-build"]);
  expect(mobileRuns("ios")).not.toMatch(
    /rustup|build:phone-sim|source\.ts (new|both)/,
  );
  const pulls = mobileJobs.ios!.steps!.filter((step) =>
    step.uses?.includes("actions/download-artifact"),
  );
  expect(pulls.map((step) => step.with)).toEqual(
    ["old", "new"].map((revision) =>
      expect.objectContaining({
        "artifact-ids": "${{ needs.ios-build.outputs." + revision + " }}",
        "merge-multiple": true,
      }),
    ),
  );
  expect(mobileRuns("ios")).toContain("shasum -a 256 -c");
  expect(mobileRuns("ios").indexOf("shasum -a 256 -c")).toBeLessThan(
    mobileRuns("ios").indexOf("tar -x"),
  );
});

test("Android builds old and new in parallel, caches Cargo dependencies, and tests verified APKs without recompiling", () => {
  const build = mobileJobs["android-build"]!;
  expect(build.strategy?.matrix).toEqual({ revision: ["old", "new"] });
  expect(build.needs).toEqual(["plan"]);
  const gradle = build.steps!.find((step) =>
    String(step.with?.key).startsWith("gradle-android-"),
  );
  expect(String(gradle?.with?.key)).toContain("matrix.revision");
  expect(mobileRuns("android-build")).toContain("source.ts");
  expect(mobileRuns("android-build")).toContain("android-upgrade.ts build");
  expect(mobileJobs.android!.needs).toEqual(["plan", "android-build"]);
  expect(mobileRuns("android")).not.toMatch(
    /rustup|ndk;|source\.ts (new|both)/,
  );
  const pulls = mobileJobs.android!.steps!.filter((step) =>
    step.uses?.includes("actions/download-artifact"),
  );
  expect(pulls.map((step) => step.with)).toEqual(
    ["old", "new"].map((revision) =>
      expect.objectContaining({
        "artifact-ids": "${{ needs.android-build.outputs." + revision + " }}",
        "merge-multiple": true,
      }),
    ),
  );
  expect(mobileRuns("android")).toContain("shasum -a 256 -c");
  expect(mobileRuns("android").indexOf("shasum -a 256 -c")).toBeLessThan(
    mobileRuns("android").indexOf("rehearse-apks"),
  );
});

test("every phone upgrade pairs the old app with a peer from the old release's own source", () => {
  for (const name of ["android", "ios", "signed-android"]) {
    const run = mobileRuns(name);
    const checkout = mobileJobs[name]!.steps!.find((step) =>
      step.uses?.startsWith("actions/checkout@"),
    );
    expect(checkout?.with?.["fetch-depth"]).toBe(0);
    expect(run).toContain("bun tooling/release/source.ts old");
    expect(run.indexOf("source.ts old")).toBeLessThan(
      run.search(
        /BASE_DIR="\$RUNNER_TEMP\/current" bun tooling\/release\/(android|ios)-upgrade\.ts/,
      ),
    );
  }
});

test("Linux distro checks depend only on their own Linux desktop build and every Rust build job caches Cargo outputs", () => {
  expect(jobs["linux-x64"]!.needs).toEqual(["plan", "package-linux-x64"]);
  expect(jobs["linux-arm64"]!.needs).toEqual(["plan", "package-linux-arm64"]);
  expect(jobs["linux-x64"]!.needs).not.toContain("package-mac");
  expect(jobs["linux-x64"]!.needs).not.toContain("package-linux-arm64");
  for (const [table, name] of [
    [jobs, "package-mac"],
    [jobs, "package-linux-x64"],
    [jobs, "package-linux-arm64"],
    [mobileJobs, "android-build"],
    [mobileJobs, "ios-build"],
    [mobileJobs, "ios-device"],
  ] as const) {
    const cache = table[name]!.steps!.find((step) =>
      step.uses?.startsWith("actions/cache@"),
    );
    expect(cache).toBeDefined();
    expect(String(cache?.with?.path)).toContain(".cache/cargo");
    expect(String(cache?.with?.key)).toContain("native/shell/Cargo.toml");
  }
});

test("only staging a candidate and attaching its APK can write the source repository's releases", () => {
  const desktopWrites = Object.entries(jobs).filter(
    ([, job]) =>
      (job.permissions as { contents?: string } | undefined)?.contents ===
      "write",
  );
  expect(desktopWrites.map(([name]) => name)).toEqual(["stage"]);
  const mobileWrites = Object.entries(mobileJobs).filter(
    ([, job]) =>
      (job.permissions as { contents?: string } | undefined)?.contents ===
      "write",
  );
  expect(mobileWrites.map(([name]) => name)).toEqual(["publish-android"]);
  for (const [, job] of [...desktopWrites, ...mobileWrites]) {
    expect(job.environment).toBe("release");
    expect(job.if).toContain("inputs.release");
    expect(job.if).toContain("needs.plan.outputs.release == 'true'");
    expect(job.permissions).toEqual({ contents: "write", actions: "read" });
    const token = job.steps!.find((step) => step.env?.GH_TOKEN)?.env?.GH_TOKEN;
    expect(token).toBe(
      "${{ env.DISTRIBUTION == github.repository && github.token || secrets.TEND_RELEASE_TOKEN }}",
    );
  }
  expect(runs("stage")).toContain('--target "$SOURCE"');
});

test("signed upgrades run on fresh native runners and exercise real SSH without long-lived host keys", async () => {
  const remote = jobs.remote!;
  expect(remote.strategy?.matrix.include).toEqual([
    { target: "macos-arm64", runner: "macos-15", git: "older-than-2.41" },
    { target: "linux-x64", runner: "ubuntu-24.04", git: "" },
    { target: "linux-arm64", runner: "ubuntu-24.04-arm", git: "" },
  ]);
  expect(remote.env?.TEND_GATE_GIT).toBe("${{ matrix.git }}");
  expect(
    Object.entries(jobs)
      .filter(([name]) => name !== "remote")
      .filter(([, job]) => JSON.stringify(job).includes("TEND_GATE_GIT")),
  ).toEqual([]);
  expect(remote["runs-on"]).toBe("${{ matrix.runner }}");
  expect(JSON.stringify(remote)).not.toContain("secrets.");
  expect(JSON.stringify(remote)).not.toMatch(/TEND_UPGRADE_|REMOTE_HOST/);
  const preflight = "bun tooling/release/hosted-linux.ts";
  expect(runs("package-linux-x64")).toContain(preflight);
  expect(runs("package-linux-arm64")).toContain(preflight);
  expect(runs("remote")).toContain(preflight);
  for (const words of [["hosted-linux.ts"], ["desktop-release.ts", "signed"]]) {
    const result = Bun.spawnSync(
      [process.execPath, `${import.meta.dir}/${words[0]}`, ...words.slice(1)],
      {
        cwd: root,
        env: {
          PATH: "/bin:/usr/bin",
          GITHUB_ACTIONS: "true",
          RUNNER_ENVIRONMENT: "self-hosted",
        },
        stderr: "pipe",
      },
    );
    expect(result.exitCode).toBe(2);
    expect(result.stderr.toString()).toContain("GitHub-hosted");
  }
});

test("every job that runs Bun sets it up first, at the version this repository pins", async () => {
  const folder = `${root}/.github/workflows`;
  const pinned = /bun = "([\d.]+)"/.exec(
    await Bun.file(`${root}/mise.toml`).text(),
  )![1];
  const missing: string[] = [];
  for (const file of new Bun.Glob("*.yml").scanSync(folder)) {
    const parsed = z
      .looseObject({
        jobs: z.record(
          z.string(),
          z.looseObject({ steps: z.array(step).optional() }),
        ),
      })
      .parse(Bun.YAML.parse(await Bun.file(`${folder}/${file}`).text()));
    for (const [name, { steps = [] }] of Object.entries(parsed.jobs)) {
      const uses = steps.findIndex((one) =>
        /(^|[\s(])bunx? /.test(one.run ?? ""),
      );
      const setup = steps.findIndex((one) =>
        one.uses?.startsWith("oven-sh/setup-bun@"),
      );
      if (uses >= 0 && (setup < 0 || setup > uses))
        missing.push(`${file} ${name}`);
      if (setup >= 0)
        expect(String(steps[setup]!.with?.["bun-version"])).toBe(pinned!);
    }
  }
  expect(missing).toEqual([]);
});

test("every job builds, tests and signs the one commit that started the run", async () => {
  for (const file of [
    "cut-release.yml",
    "update.yml",
    "mobile-release.yml",
    "phone-beta.yml",
    "ci.yml",
  ]) {
    const text = await Bun.file(`${root}/.github/workflows/${file}`).text();
    expect(text).not.toMatch(/^\s+(ref:|\{ ref:)/m);
    expect(text).not.toContain("workflow_run");
  }
  for (const file of ["update.yml", "mobile-release.yml", "phone-beta.yml"]) {
    const { env } = z
      .looseObject({ env: z.record(z.string(), z.string()) })
      .parse(
        Bun.YAML.parse(
          await Bun.file(`${root}/.github/workflows/${file}`).text(),
        ),
      );
    expect(env.SOURCE).toBe("${{ github.sha }}");
  }
});
