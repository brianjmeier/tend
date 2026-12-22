import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { z } from "zod";
import { requiredEnvironments } from "./protection";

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

test("upgrade jobs run for delivery or an explicit rehearsal, never on pull requests or branch pushes", () => {
  for (const [text, parsed, table] of [
    [source, workflow, jobs],
    [mobileSource, mobileWorkflow, mobileJobs],
  ] as const) {
    expect(Object.keys(parsed.on).sort()).toEqual([
      "workflow_dispatch",
      "workflow_run",
    ]);
    expect(parsed.on.workflow_run).toEqual({
      workflows: ["Request Tend release"],
      types: ["completed"],
    });
    expect(parsed.on).not.toHaveProperty("pull_request");
    expect(parsed.on).not.toHaveProperty("push");
    expect(parsed.permissions).toEqual({ contents: "read", actions: "read" });
    expect(parsed.concurrency["cancel-in-progress"]).toBe(false);
    expect(runsIn(table, "plan")).toContain("protection.ts release");
    expect(runsIn(table, "plan")).toContain("upgrade.ts plan");
    expect(text).not.toContain("secrets.TAURI_SIGNING_PRIVATE_KEY");
    expect(text).not.toMatch(
      /continue-on-error|--untested|install:local|git push|secrets: inherit|pull_request_target|--clobber/,
    );
    for (const [, uses] of text.matchAll(/uses: (\S+)/g))
      if (!uses!.startsWith("./")) expect(uses).toMatch(/@[a-f0-9]{40}$/);
  }
  expect(runs("plan")).toContain("desktop.ts key");
  expect(source).toContain("secrets.NOTARY_API_PRIVATE_KEY");
  expect(mobileSource).toContain("secrets.TESTFLIGHT_API_PRIVATE_KEY");
});

test("desktop and mobile releases are split: desktop promotion never blocks on mobile, and iOS and Android ship independently", () => {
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
    "draft",
  ]) {
    expect(lineage("publish")).toContain(gate);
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
    "play",
    "testflight",
  ]) {
    expect(jobs).not.toHaveProperty(mobileJob);
    expect(lineage("publish")).not.toContain(mobileJob);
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
  for (const name of Object.keys(mobileJobs))
    expect(mobileLineage(name)).not.toContain("play");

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
  expect(runs("package-mac")).toContain("probe-desktop.sh");
  expect(runs("package-linux-x64")).toContain("probe-desktop.sh");
  expect(runs("package-linux-arm64")).toContain("probe-desktop.sh");
  expect(runs("linux-x64")).toContain("linux-runtime.sh");
  expect(runs("linux-arm64")).toContain("linux-runtime.sh");
  expect(runs("remote")).toContain("remote-upgrade.sh");
  expect(mobileRuns("android-build")).toContain("android-upgrade.sh build");
  expect(mobileRuns("android-build")).not.toContain("system-images;");
  expect(mobileRuns("android")).toContain("android-upgrade.sh rehearse-apks");
  expect(mobileRuns("signed-android")).toContain(
    "system-images;android-35;google_apis;x86_64",
  );
  expect(mobileRuns("ios")).toContain("mobile-upgrade.sh ios");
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
  expect(runs("publish")).toContain("make_latest=true");
  expect(runs("publish")).toContain("gh release download");
  expect(runs("publish")).toContain("$DIGEST");
  expect(mobileRuns("testflight")).toContain("testflight.ts");
  expect(runs("publish")).toContain("upgrade.ts plan");
});

test("publish expects exactly the files the draft uploaded, never a fixed count", () => {
  expect(jobs.draft!.outputs?.assets).toBe("${{ steps.stage.outputs.assets }}");
  expect(runs("draft")).toContain('echo "assets=');
  const promote = jobs.publish!.steps!.find(
    (one) => one.name === "Promote only the checked draft",
  )!;
  expect(promote.env!.ASSETS).toBe("${{ needs.draft.outputs.assets }}");
  expect(promote.run).toContain("([.assets[].name] | sort) == $assets");
  expect(promote.run).not.toMatch(/length ==/);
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

test("credentials are scoped to protected jobs, signing and final promotion are separate", () => {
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
  expect(mobileJobs["mobile-android"]?.if).toContain(
    "github.event_name == 'workflow_run'",
  );
  expect(mobileJobs["mobile-ios"]?.if).toContain(
    "github.event_name == 'workflow_run'",
  );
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
  expect(runs("sign")).toContain("notarize.sh");
  expect(runs("sign")).toContain("sign-desktop.sh");
  expect(runs("draft")).toContain("--draft");
  expect(runs("draft")).toContain("cmp ");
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

test("Google Play delivery stays off until its variable is set, and never holds a tag's other deliveries", () => {
  const play = mobileJobs.play!;
  expect(play.needs).toEqual([
    "plan",
    "android-ready",
    "mobile-android",
    "signed-android",
  ]);
  expect(play.environment).toBe("deliver-android");
  for (const condition of [
    "github.event_name == 'workflow_run'",
    "github.ref == 'refs/heads/main'",
    "needs.plan.outputs.release == 'true'",
    "vars.TEND_PLAY_DELIVERY != ''",
    "vars.TEND_PLAY_DELIVERY != 'off'",
  ])
    expect(play.if).toContain(condition);
  expect(play.if).not.toContain("||");
  // Until someone creates the environment, naming it here would stop every tag.
  for (const mode of ["signed", "unsigned"])
    expect(requiredEnvironments("release", mode)).not.toContain(
      "deliver-android",
    );

  const deliver = play.steps!.at(-1)!;
  expect(deliver.run).toBe(
    'bun tooling/release/google-play.ts "$RUNNER_TEMP/play-bundle"',
  );
  expect(deliver.env).toEqual({
    CHANNEL_TOKEN: "${{ github.token }}",
    PLAY_DELIVERY: "${{ vars.TEND_PLAY_DELIVERY }}",
    PLAY_SERVICE_ACCOUNT_JSON: "${{ secrets.PLAY_SERVICE_ACCOUNT_JSON }}",
    BUNDLE_DIGEST: "${{ needs.mobile-android.outputs.bundle_digest }}",
    ANDROID_CERT_SHA256: "${{ needs.signed-android.outputs.certificate }}",
  });
  expect(mobileSource.split("secrets.PLAY_SERVICE_ACCOUNT_JSON")).toHaveLength(
    2,
  );
  // The fingerprint is the signing environment's own, never a second copy.
  expect(mobileJobs["signed-android"]!.outputs).toEqual({
    certificate: "${{ vars.ANDROID_CERT_SHA256 }}",
  });
});

test("the Mac Bash exits on failed release conditions", async () => {
  for (const file of [
    "notarize.sh",
    "sign-desktop.sh",
    "desktop-package.sh",
    "mac-peer.sh",
  ]) {
    const guards = (await Bun.file(resolve(import.meta.dir, file)).text())
      .split("\n")
      .filter((line) => line.trimStart().startsWith("[["));
    expect(guards.length).toBeGreaterThan(0);
    expect(guards.filter((line) => !line.includes("]] || exit 1"))).toEqual([]);
  }
});

test("the current desktop supplies the verification key and installer except for pre-updater Linux", async () => {
  const script = (name: string) =>
    Bun.file(resolve(import.meta.dir, name)).text();
  const pack = await script("desktop-package.sh");
  expect(pack).toContain('desktop.ts key > "$out/old/pubkey"');
  expect(pack).toContain('grep -Fa -q -f "$out/old/pubkey"');
  expect(await script("probe-desktop.sh")).toContain("check-transport.ts");
  expect(pack).toContain("source_dir=$previous");
  expect(pack).toContain(
    'if [[ "$TARGET" == linux-* && "$CURRENT" == 0.0.0 && "$PUBLISHED" == false ]]',
  );
  expect(pack).toContain('(cd "$source_dir" && cargo build');
  expect(await script("remote-upgrade.sh")).toContain('cp "$out/latest.json"');
  expect(await script("notarize.sh")).toContain(
    "bash tooling/release/mac-peer.sh",
  );
  expect(await script("notarize.sh")).toContain(
    '--entitlements tooling/release/computer.plist "$app/Contents/MacOS/tend-computer"',
  );
  expect(await script("computer.plist")).toContain(
    "<key>com.apple.security.device.audio-input</key>",
  );
  expect(await script("daemon.plist")).toContain(
    "<key>com.apple.security.device.audio-input</key>",
  );
});

test("every gate asks each Home in the words of that Home's own source, rendered beside its build", async () => {
  const script = (name: string) =>
    Bun.file(resolve(import.meta.dir, name)).text();
  const pack = await script("desktop-package.sh");
  expect(pack).toContain(
    'bun tooling/release/requests-beside.ts "$previous" "$out/old"',
  );
  expect(pack).toContain(
    'bun tooling/release/requests-beside.ts "$PWD" "$out/new"',
  );
  expect(await script("remote-upgrade.sh")).toContain(
    'bun tooling/release/requests-beside.ts "$PWD" "$dir/signed"',
  );
  expect(await script("probe-forward.sh")).toContain(
    'bun tooling/release/requests-beside.ts "$PWD" "$after"',
  );
  expect(await script("linux-runtime.sh")).toContain(
    '"$here/home_requests.py:/probe/home_requests.py:ro"',
  );
});

test("a version tag can only make a request without credentials or checkout", async () => {
  const tag = await Bun.file(
    root + "/.github/workflows/request-release.yml",
  ).text();
  expect(Bun.YAML.parse(tag)).toMatchObject({ on: { push: { tags: ["v*"] } } });
  expect(tag).toContain("github.event.created");
  expect(tag).toContain("!github.event.forced");
  expect(tag).toContain("permissions: {}");
  expect(tag).not.toMatch(
    /uses:|secrets\.|environment:|upload-artifact|checkout/,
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
    'linux-runtime.sh "${{ matrix.distro }}"',
  );
  expect(runs("linux-arm64")).toContain(
    'linux-runtime.sh "${{ matrix.distro }}"',
  );
});

test("unsigned Apple builds stay distinct from OTA signing and TestFlight, including a failed delivery", async () => {
  expect(mobileRuns("ios-device")).toContain(
    "bash tooling/release/ios-unsigned.sh",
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
  const promote = jobs.publish!.if!;
  expect(promote).toContain("!cancelled()");
  expect(promote).toContain("needs.draft.result == 'success'");
  expect(runs("draft")).toContain("not notarized");
  const signing = await Bun.file(
    root + "/tooling/release/sign-desktop.sh",
  ).text();
  expect(signing).toContain("sign-adhoc");
  expect(signing).toContain("desktop.ts assemble");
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
  const driver = await script("desktop-upgrade.py");
  expect(driver).toContain("edited = edit_toolkit(");
  expect(driver).toContain("require_edited_toolkit(edited,");
  expect(await script("desktop-package.sh")).toContain(
    "https://github.com/$DISTRIBUTION/releases/latest/download/latest.json",
  );
  expect(await script("remote-upgrade.sh")).toContain(
    "tooling/release/desktop-upgrade.py",
  );
});

test("before accepting a candidate, launch it and prove it can itself install the next patch", async () => {
  for (const name of [
    "package-mac",
    "package-linux-x64",
    "package-linux-arm64",
  ]) {
    const packageSteps = runs(name);
    expect(packageSteps.indexOf("probe-desktop.sh")).toBeGreaterThan(0);
    expect(packageSteps.indexOf("probe-forward.sh")).toBeGreaterThan(
      packageSteps.indexOf("probe-desktop.sh"),
    );
  }
  const forward = await Bun.file(
    root + "/tooling/release/probe-forward.sh",
  ).text();
  expect(forward).toContain("git clone --quiet --local");
  expect(forward).toContain('desktop-upgrade.py "$fixture/new"');
  expect(forward).toContain('linked-upgrade.ts "$fixture/new"');
  expect(forward).not.toMatch(
    /install:local|git push|TAURI_SIGNING|--untested/,
  );
});

test("release jobs select their Apple mode explicitly and compare build IDs before using release keys", async () => {
  expect(runs("plan")).toContain("${TEND_APPLE_DISTRIBUTION:?}");
  const prepare = runs("sign");
  expect(prepare).toContain("Tend/share/tend/build.json");
  expect(prepare.indexOf("Tend/share/tend/build.json")).toBeLessThan(
    prepare.indexOf("notarize.sh"),
  );
  expect(prepare.indexOf("Tend/share/tend/build.json")).toBeLessThan(
    prepare.indexOf("sign-desktop.sh"),
  );
  const launch = await Bun.file(
    root + "/tooling/release/desktop-package.sh",
  ).text();
  expect(launch).toContain("git status --porcelain");
  expect(launch.indexOf("git status --porcelain")).toBeLessThan(
    launch.indexOf("desktop.ts linux"),
  );
});

test("each Apple family gets a separate runner and both must pass before any iOS delivery", () => {
  const apple = mobileJobs.ios!;
  expect(apple.strategy?.matrix).toEqual({ family: ["iPhone", "iPad"] });
  expect(apple.strategy?.["fail-fast"]).toBe(false);
  expect(mobileJobs["ios-ready"]!.needs).toContain("ios");
  const upgrade = apple.steps!.find((step) =>
    step.run?.includes("mobile-upgrade.sh ios"),
  )!;
  expect(upgrade.env?.TEND_IOS_FAMILY).toBe("${{ matrix.family }}");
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
  expect(setup.indexOf("bash tooling/release/xcode.sh")).toBe(0);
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
    "mobile-upgrade.sh",
    "mobile-ios.swift",
    "pairing/**",
  ])
    expect(key).toContain(input);
  expect(steps[cache]!.with!["restore-keys"]).toBeUndefined();
  expect(mobileRuns("ios-build")).toContain("ios-upgrade.sh ui-runner");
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
  expect(mobileRuns("ios-build")).toContain("prepare-source.sh");
  expect(mobileRuns("ios-build")).toContain("ios-upgrade.sh");
  expect(mobileJobs.ios!.needs).toEqual(["plan", "ios-build"]);
  expect(mobileRuns("ios")).not.toMatch(
    /rustup|build:phone-sim|prepare-source/,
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
  expect(mobileRuns("android-build")).toContain("prepare-source.sh");
  expect(mobileRuns("android-build")).toContain("android-upgrade.sh build");
  expect(mobileJobs.android!.needs).toEqual(["plan", "android-build"]);
  expect(mobileRuns("android")).not.toMatch(/rustup|ndk;|prepare-source/);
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
    expect(run).toContain("bash tooling/release/old-source.sh");
    expect(run.indexOf("old-source.sh")).toBeLessThan(
      run.search(
        /BASE_DIR="\$RUNNER_TEMP\/current" bash tooling\/release\/(android|mobile)-upgrade\.sh/,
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

test("only release staging, promotion and Android attachment can write the source repository's releases", () => {
  const desktopWrites = Object.entries(jobs).filter(
    ([, job]) =>
      (job.permissions as { contents?: string } | undefined)?.contents ===
      "write",
  );
  expect(desktopWrites.map(([name]) => name)).toEqual(["draft", "publish"]);
  const mobileWrites = Object.entries(mobileJobs).filter(
    ([, job]) =>
      (job.permissions as { contents?: string } | undefined)?.contents ===
      "write",
  );
  expect(mobileWrites.map(([name]) => name)).toEqual(["publish-android"]);
  for (const [, job] of [...desktopWrites, ...mobileWrites]) {
    expect(job.environment).toBe("release");
    expect(job.if).toContain("github.event_name == 'workflow_run'");
    expect(job.if).toContain("needs.plan.outputs.release == 'true'");
    expect(job.permissions).toEqual({ contents: "write", actions: "read" });
    const token = job.steps!.find((step) => step.env?.GH_TOKEN)?.env?.GH_TOKEN;
    expect(token).toBe(
      "${{ env.DISTRIBUTION == github.repository && github.token || secrets.TEND_RELEASE_TOKEN }}",
    );
  }
  expect(runs("draft")).toContain("--verify-tag");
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
  expect(JSON.stringify(remote)).not.toMatch(
    /secrets\.|TEND_UPGRADE_|REMOTE_HOST/,
  );
  const preflight = "bash tooling/release/hosted-linux.sh";
  expect(runs("package-linux-x64")).toContain(preflight);
  expect(runs("package-linux-arm64")).toContain(preflight);
  expect(runs("remote")).toContain(preflight);
  const script = await Bun.file(import.meta.dir + "/remote-upgrade.sh").text();
  expect(script).toContain("RUNNER_ENVIRONMENT");
  expect(script).toContain("desktop.ts verify");
  expect(script).toContain("linked-upgrade.ts");
  expect(script).toContain("--transport ssh");
  expect(script).not.toMatch(/ssh_remote|REMOTE_KEY|REMOTE_HOST/);
  const setup = await Bun.file(import.meta.dir + "/hosted-linux.sh").text();
  expect(setup).toContain("systemctl start");
  expect(setup).toContain("systemd-run --user");
  expect(setup.indexOf("RUNNER_ENVIRONMENT")).toBeLessThan(
    setup.indexOf("sudo"),
  );
  for (const file of ["hosted-linux.sh", "remote-upgrade.sh"]) {
    const result = Bun.spawnSync(["bash", "tooling/release/" + file], {
      cwd: root,
      env: {
        PATH: "/bin:/usr/bin",
        GITHUB_ACTIONS: "true",
        RUNNER_ENVIRONMENT: "self-hosted",
      },
    });
    expect(result.exitCode).not.toBe(0);
    expect(result.stderr.toString()).toContain("GitHub-hosted");
  }
});

test("Mac notarization signs only from its isolated temporary keychain on a disposable hosted runner", async () => {
  const script = await Bun.file(resolve(import.meta.dir, "notarize.sh")).text();
  const at = (text: string) => {
    expect(script).toContain(text);
    return script.indexOf(text);
  };
  const guard = at(
    '[[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_ENVIRONMENT:-}" == github-hosted ]] || exit 1',
  );
  expect(guard).toBeLessThan(at("mktemp"));
  const created = at('security create-keychain -p "$password" "$keychain"');
  const timeout = at('security set-keychain-settings -lut 7200 "$keychain"');
  const imported = at('security import "$tmp/identity.p12" -k "$keychain"');
  const search = at('security list-keychains -d user -s "$keychain"');
  const identity = at('security find-identity -v -p codesigning "$keychain"');
  expect(created).toBeLessThan(timeout);
  expect(timeout).toBeLessThan(imported);
  expect(imported).toBeLessThan(search);
  expect(search).toBeLessThan(identity);
  expect(identity).toBeLessThan(at('"${sign[@]}"'));
  expect(
    at('--keychain "$keychain" --sign "$APPLE_SIGNING_IDENTITY"'),
  ).toBeGreaterThan(0);
  expect(at("-T /usr/bin/codesign")).toBeGreaterThan(0);
  expect(
    at("set-key-partition-list -S apple-tool:,apple:,codesign:"),
  ).toBeGreaterThan(0);
  expect(script).not.toMatch(/\s-A(\s|$)/);
  expect(script).not.toMatch(/default-keychain|login\.keychain/);
  const failure = script.slice(identity, script.indexOf("\nfi\n", identity));
  expect(failure).toContain(">&2");
  expect(failure).toContain("exit 1");
  expect(failure).not.toMatch(
    /(echo|printf)[^\n]*\$\{?(identities|APPLE_|password)/,
  );
});

test("delivery builds the tagged commit, while every job that checks whether to trust it runs main's own commit", async () => {
  const TAGGED = "${{ github.event.workflow_run.head_sha }}";
  const MAIN = "main's own commit";
  for (const file of [
    "update.yml",
    "mobile-release.yml",
    "phone-beta.yml",
    "ci.yml",
  ]) {
    const parsed = z
      .looseObject({
        env: z.record(z.string(), z.string()).optional(),
        jobs: z.record(
          z.string(),
          z.looseObject({ steps: z.array(step).optional() }),
        ),
      })
      .parse(
        Bun.YAML.parse(
          await Bun.file(`${root}/.github/workflows/${file}`).text(),
        ),
      );
    const checks = (steps: readonly { run?: string }[]): boolean =>
      steps.some((each) =>
        /tooling\/release\/(upgrade\.ts plan|protection\.ts)/.test(
          each.run ?? "",
        ),
      );
    const refs = Object.values(parsed.jobs).flatMap((one) =>
      (one.steps ?? [])
        .filter((each) => each.uses?.startsWith("actions/checkout@"))
        .map((each) => [
          String(each.with?.ref ?? MAIN),
          checks(one.steps ?? []) ? MAIN : TAGGED,
        ]),
    );
    expect(refs.length).toBeGreaterThan(0);
    expect(refs.map(([ref]) => ref)).toEqual(refs.map(([, wanted]) => wanted));
    if (file !== "ci.yml")
      expect(parsed.env?.SOURCE).toBe(
        "${{ github.event.workflow_run.head_sha || github.sha }}",
      );
  }
  const scripts = new Bun.Glob("tooling/release/*.{ts,sh}").scanSync(root);
  const readers = [...scripts].filter(
    (path) =>
      !path.endsWith(".test.ts") &&
      readFileSync(`${root}/${path}`, "utf8").includes("GITHUB_SHA") &&
      path !== "tooling/release/upgrade.ts",
  );
  expect(readers).toEqual([]);
  expect(source).not.toContain("$GITHUB_SHA");
  expect(mobileSource).not.toContain("$GITHUB_SHA");
});
