import { expect, test } from "bun:test";
import { resolve } from "node:path";

import {
  holdsSecrets,
  lineageOf,
  runsOf,
  workflowNamed,
} from "../workflow-files";

const root = resolve(import.meta.dir, "../..");
const workflow = await workflowNamed("update");
const mobileWorkflow = await workflowNamed("mobile-release");
const cutWorkflow = await workflowNamed("cut-release");
const phoneWorkflow = await workflowNamed("phone-beta");
const { jobs } = workflow;
const { jobs: mobileJobs } = mobileWorkflow;
const { jobs: cutJobs } = cutWorkflow;
const runs = (name: string) => runsOf(jobs[name]);
const mobileRuns = (name: string) => runsOf(mobileJobs[name]);
const cutRuns = (name: string) => runsOf(cutJobs[name]);

test("upgrade jobs run for a candidate or an explicit rehearsal, and a rehearsal can never sign", () => {
  for (const parsed of [workflow, mobileWorkflow]) {
    expect(Object.keys(parsed.on).sort()).toEqual([
      "workflow_call",
      "workflow_dispatch",
    ]);
    expect(parsed.on.workflow_call).toMatchObject({
      inputs: { release: { required: true, type: "boolean" } },
    });
    expect(parsed.on.workflow_dispatch).toBeNull();
    expect(parsed.permissions).toEqual({ contents: "read", actions: "read" });
    expect(parsed.concurrency?.["cancel-in-progress"]).toBe(false);
    expect(runsOf(parsed.jobs.plan)).toContain("protection.ts release");
    expect(runsOf(parsed.jobs.plan)).toContain("upgrade.ts plan");
    expect(parsed.text).not.toContain("secrets.TAURI_SIGNING_PRIVATE_KEY");
    expect(parsed.text).not.toMatch(
      /--untested|install:local|publish:local|git push|--clobber/,
    );
  }
  expect(runs("plan")).toContain("desktop.ts key");
  expect(workflow.text).toContain("secrets.NOTARY_API_PRIVATE_KEY");
  expect(cutWorkflow.text).toContain("secrets.TESTFLIGHT_API_PRIVATE_KEY");
  expect(mobileWorkflow.text).not.toContain("TESTFLIGHT_API_PRIVATE_KEY");
});

/** A job that stopped running its check would still pass, so what each has to run is held here, in order. */
const PACKAGED = [
  "desktop-release.ts package",
  "desktop-release.ts probe",
  "desktop-release.ts forward",
  "desktop-release.ts elder",
];
const FROM_OLD = 'BASE_DIR="$RUNNER_TEMP/current" bun tooling/release/';
test.each([
  ["package-mac", PACKAGED],
  ["package-linux-x64", PACKAGED],
  ["package-linux-arm64", PACKAGED],
  ["linux-x64", ['linux-runtime.ts "${{ matrix.distro }}"']],
  ["linux-arm64", ['linux-runtime.ts "${{ matrix.distro }}"']],
  ["remote", ["desktop-release.ts signed"]],
  [
    "android",
    [
      "shasum -a 256 -c",
      "source.ts old",
      FROM_OLD + "android-upgrade.ts rehearse-apks",
    ],
  ],
  [
    "signed-android",
    [
      "shasum -a 256 -c",
      "source.ts old",
      FROM_OLD + "android-upgrade.ts signed",
    ],
  ],
  [
    "ios",
    [
      "shasum -a 256 -c",
      "tar -xzf",
      "source.ts old",
      FROM_OLD + 'ios-upgrade.ts upgrade "${{ matrix.family }}"',
    ],
  ],
  ["ios-device", ["ios-unsigned.ts"]],
])("%s runs the upgrades it is trusted for", (name, commands) => {
  const ran = runsOf(jobs[name] ?? mobileJobs[name]);
  const places = commands.map((command) => ran.indexOf(command));
  expect(places).not.toContain(-1);
  expect(places).toEqual([...places].sort((one, other) => one - other));
});

test("both phone families are upgraded", () => {
  expect(mobileJobs.ios!.strategy!.matrix).toEqual({
    family: ["iPhone", "iPad"],
  });
});

test("the release passes each protected phone secret by its exact name and nothing else", async () => {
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
  expect(phoneWorkflow.on.workflow_call).toMatchObject({
    secrets: Object.fromEntries(names.map((key) => [key, { required: true }])),
  });
});

test("credentials are scoped to protected jobs, and signing never touches a release", () => {
  const protectedDesktop = Object.entries(jobs).filter(([, config]) =>
    holdsSecrets(config),
  );
  for (const [name, config] of protectedDesktop) {
    expect(config.if).toContain("github.ref == 'refs/heads/main'");
    expect(config.if).toContain("needs.plan.outputs.release == 'true'");
    expect(config.environment).toBeDefined();
    expect(lineageOf(jobs, name)).toContain("ready");
  }
  const protectedMobile = Object.entries(mobileJobs).filter(
    ([name, config]) =>
      name === "mobile-android" ||
      name === "mobile-ios" ||
      holdsSecrets(config),
  );
  for (const [name, config] of protectedMobile) {
    expect(config.if).toContain("github.ref == 'refs/heads/main'");
    expect(config.if).toContain("needs.plan.outputs.release == 'true'");
    if (name !== "mobile-android" && name !== "mobile-ios")
      expect(config.environment).toBeDefined();
    const gates = lineageOf(mobileJobs, name);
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
  expect(cutRuns("complete")).toContain("--draft --prerelease");
  expect(cutRuns("testflight")).toContain("--validate-app");
  expect(cutRuns("testflight")).not.toContain("gh release");
  expect(runs("sign")).not.toContain("gh release");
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

test("unsigned Apple builds stay distinct from OTA signing and TestFlight, including a failed delivery", async () => {
  expect(
    mobileJobs["ios-device"]!.steps.find((step) =>
      step.uses?.startsWith("actions/upload-artifact@"),
    )?.if,
  ).toContain("github.event.repository.private");
  expect(runs("plan")).toContain("${TEND_APPLE_DISTRIBUTION:?}");
  expect(mobileRuns("plan")).toContain("${TEND_APPLE_DISTRIBUTION:?}");
  expect(mobileJobs["mobile-ios"]!.if).toContain(
    "needs.plan.outputs.apple == 'signed'",
  );
  expect(jobs.sign!.steps!.find((one) => one.id === "notarize")!.if).toContain(
    "needs.plan.outputs.apple == 'signed'",
  );
  expect(cutJobs.testflight!.if).toContain(
    "needs.phones.outputs.apple == 'signed'",
  );
  expect(cutRuns("complete")).toContain("not notarized");
});

test("a candidate is also updated to from the oldest candidate still offered, on every desktop target", () => {
  for (const name of [
    "package-mac",
    "package-linux-x64",
    "package-linux-arm64",
  ]) {
    const steps = jobs[name]?.steps ?? [];
    const elder = steps.find((step) =>
      String(step.run ?? "").includes("desktop-release.ts elder"),
    );
    expect(elder?.if).toBe("needs.plan.outputs.elder_build != ''");
    expect(elder?.env).toEqual({
      ELDER_BUILD: "${{ needs.plan.outputs.elder_build }}",
      ELDER_COMMIT: "${{ needs.plan.outputs.elder_commit }}",
    });
  }
  for (const output of ["elder_build", "elder_commit"])
    expect(jobs["plan"]?.outputs?.[output]).toBe(
      `\${{ steps.plan.outputs.${output} }}`,
    );
});

test("the three desktops are held to one build ID before any release key is used", async () => {
  const prepare = runs("sign");
  expect(prepare).toContain("Tend/share/tend/build.json");
  expect(prepare.indexOf("Tend/share/tend/build.json")).toBeLessThan(
    prepare.indexOf("notarize.ts"),
  );
  expect(prepare.indexOf("Tend/share/tend/build.json")).toBeLessThan(
    prepare.indexOf("sign-desktop.ts"),
  );
});

test("the one job that makes a candidate stands in the release environment and names its commit", () => {
  expect(cutJobs.complete!.environment).toBe("release");
  expect(cutRuns("complete")).toContain('--target "$SOURCE"');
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
  expect(holdsSecrets(remote)).toBe(false);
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

test("every job builds, tests and signs the one commit that started the run", async () => {
  for (const one of [
    ...[cutWorkflow, workflow, mobileWorkflow, phoneWorkflow],
    await workflowNamed("ci"),
  ]) {
    expect(one.text).not.toMatch(/^\s+(ref:|\{ ref:)/m);
    expect(one.text).not.toContain("workflow_run");
  }
  for (const { env } of [workflow, mobileWorkflow, phoneWorkflow])
    expect(env.SOURCE).toBe("${{ github.sha }}");
});
