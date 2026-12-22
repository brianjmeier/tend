import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";
import { z } from "zod";

const workflows = resolve(import.meta.dir, "../../.github/workflows");
const source = await Bun.file(`${workflows}/phone-beta.yml`).text();
const siblings = (
  await Promise.all(
    ["ci.yml", "update.yml", "mobile-release.yml"].map((name) =>
      Bun.file(`${workflows}/${name}`).text(),
    ),
  )
).join("\n");
const step = z.looseObject({
  id: z.string().optional(),
  with: z.record(z.string(), z.unknown()).optional(),
  uses: z.string().optional(),
  run: z.string().optional(),
  env: z.record(z.string(), z.string()).optional(),
});
type Step = z.infer<typeof step>;
const job = z.looseObject({
  needs: z.union([z.string(), z.array(z.string())]).optional(),
  if: z.string().optional(),
  "runs-on": z.string().optional(),
  environment: z.string().optional(),
  uses: z.string().optional(),
  steps: z.array(step).optional(),
});
const workflow = z
  .object({
    on: z
      .object({
        workflow_call: z.object({ inputs: z.record(z.string(), z.unknown()) }),
        workflow_dispatch: z.object({
          inputs: z.record(
            z.string(),
            z.looseObject({ required: z.boolean(), type: z.string() }),
          ),
        }),
      })
      .strict(),
    permissions: z.record(z.string(), z.string()),
    concurrency: z.object({
      group: z.string(),
      "cancel-in-progress": z.boolean(),
    }),
    env: z.record(z.string(), z.string()),
    jobs: z.record(z.string(), job),
  })
  .parse(Bun.YAML.parse(source));
const { jobs } = workflow;
const stepsOf = (name: string): readonly Step[] => jobs[name]?.steps ?? [];
const at = (name: string, found: (one: Step) => boolean) =>
  stepsOf(name).findIndex(found);
const ran = (text: string) => (one: Step) => one.run?.includes(text) === true;
const secretSteps = (name: string) =>
  stepsOf(name)
    .filter((one) => JSON.stringify(one).includes("secrets."))
    .map((one) => [one.id, Object.keys(one.env ?? {}).sort()]);
const needsOf = (name: string): readonly string[] => {
  const needs = jobs[name]?.needs;
  return needs === undefined ? [] : Array.isArray(needs) ? needs : [needs];
};
const verified = (name: string): boolean =>
  name === "verify" || needsOf(name).some((one) => verified(one));

describe("a phone beta is built only from the main commit that passed CI", () => {
  test("signed and rehearsal builds share the supported integer Android platform", () => {
    for (const build of [source, siblings]) {
      expect(build).toContain('sdkmanager "platforms;android-36"');
      expect(build).not.toContain('platforms;android-37"');
    }
  });

  test("one manual request names the platform and its own build number", () => {
    const { inputs } = workflow.on.workflow_dispatch;
    expect(Object.keys(inputs).sort()).toEqual(["build_number", "platform"]);
    expect(inputs.platform).toMatchObject({
      required: true,
      type: "choice",
      options: ["android", "ios"],
    });
    expect(inputs.build_number).toMatchObject({
      required: true,
      type: "string",
    });
    expect(workflow.env.BUILD_NUMBER).toBe("${{ inputs.build_number }}");
    expect(workflow.permissions).toEqual({ contents: "read", actions: "read" });
    expect(workflow.concurrency["cancel-in-progress"]).toBe(false);
    expect(jobs.verify).toMatchObject({
      needs: "protections",
      uses: "./.github/workflows/ci.yml",
    });
    expect(jobs.protections?.if).toContain("github.ref == 'refs/heads/main'");
    expect(at("protections", ran("protection.ts phones"))).toBeGreaterThan(-1);
    expect(source).not.toMatch(
      /run_number|continue-on-error|secrets: inherit|contents: write|git push|pull_request/,
    );
  });

  test("secrets reach only one step of a protected job that waits for CI", async () => {
    expect(jobs.android).toMatchObject({
      needs: ["protections", "verify"],
      "runs-on": "ubuntu-24.04",
    });
    expect(jobs.android?.if).toContain(
      "inputs.platform == 'android' || inputs.platform == 'both'",
    );
    expect(jobs.android?.if).toContain("needs.protections.result == 'success'");
    expect(jobs.android?.if).toContain("needs.verify.result == 'success'");
    expect(jobs["phone-android"]).toMatchObject({
      needs: "android",
      environment: "phone-android",
    });
    expect(jobs["phone-android"]?.if).toBe(
      "${{ !cancelled() && needs.android.result == 'success' }}",
    );
    expect(jobs["phone-ios"]).toMatchObject({
      needs: ["protections", "verify"],
      environment: "phone-ios",
      "runs-on": "xcode-27",
    });
    expect(jobs["phone-ios"]?.if).toContain(
      "inputs.platform == 'ios' || inputs.platform == 'both'",
    );
    expect(jobs["phone-ios"]?.if).toContain(
      "needs.protections.result == 'success'",
    );
    expect(jobs["phone-ios"]?.if).toContain("needs.verify.result == 'success'");
    expect(secretSteps("android")).toEqual([]);
    expect(secretSteps("phone-android")).toEqual([
      [
        "sign",
        [
          "ANDROID_CERT_SHA256",
          "ANDROID_KEYSTORE",
          "ANDROID_KEYSTORE_PASSWORD",
          "ANDROID_KEY_ALIAS",
          "ANDROID_KEY_PASSWORD",
        ],
      ],
    ]);
    expect(secretSteps("phone-ios")).toEqual([
      [
        "identity",
        [
          "IOS_CERTIFICATE",
          "IOS_CERTIFICATE_PASSWORD",
          "IOS_MOBILE_PROVISION",
          "IOS_SHARE_PROVISION",
          "IOS_WIDGET_PROVISION",
        ],
      ],
    ]);
    for (const name of Object.keys(jobs)) {
      const { steps, ...rest } = jobs[name]!;
      expect(JSON.stringify(rest)).not.toContain("secrets.");
      if (steps?.some((one) => JSON.stringify(one).includes("secrets.")))
        expect(verified(name) && jobs[name]?.environment !== undefined).toBe(
          true,
        );
    }
    expect(workflow.on.workflow_dispatch.inputs).not.toHaveProperty("verified");
    for (const file of ["update.yml", "mobile-release.yml"]) {
      const callerWorkflow = z
        .looseObject({
          jobs: z.record(
            z.string(),
            z.looseObject({
              needs: z.array(z.string()).optional(),
              uses: z.string().optional(),
              with: z.record(z.string(), z.unknown()).optional(),
            }),
          ),
        })
        .parse(Bun.YAML.parse(await Bun.file(`${workflows}/${file}`).text()));
      for (const [, caller] of Object.entries(callerWorkflow.jobs)) {
        if (
          caller.uses === "./.github/workflows/phone-beta.yml" &&
          caller.with?.verified === true
        ) {
          const needed = caller.needs ?? [];
          expect(
            needed.some(
              (name) =>
                callerWorkflow.jobs[name]?.uses ===
                "./.github/workflows/ci.yml",
            ),
          ).toBe(true);
        }
      }
    }
    for (const [name, prefix] of [
      ["android", "cargo-android-release-"],
      ["phone-ios", "cargo-ios-device-"],
    ] as const) {
      const cache = stepsOf(name).find((one) =>
        one.uses?.startsWith("actions/cache@"),
      );
      expect(cache).toBeDefined();
      expect(String(cache?.with?.key)).toStartWith(prefix);
      expect(String(cache?.with?.path)).toContain(".cache/cargo");
      expect(String(cache?.with?.key)).toContain("native/shell/Cargo.toml");
    }
  });

  test("the page is built before each phone build, and signing follows a checked transfer", () => {
    for (const [name, command] of [
      ["android", 'bun apps/phone/src/android-beta.ts "$BUILD_NUMBER"'],
      ["phone-ios", 'bun apps/phone/src/ios-beta.ts "$BUILD_NUMBER"'],
    ] as const) {
      const built = at(name, ran(command));
      expect(at(name, ran("bun run build:page"))).toBeGreaterThan(-1);
      expect(at(name, ran("bun run build:page"))).toBeLessThan(built);
      expect(stepsOf(name)[built]?.env).toBeUndefined();
    }
    expect(at("phone-ios", (one) => one.id === "identity")).toBeLessThan(
      at("phone-ios", ran("ios-beta.ts")),
    );
    expect(stepsOf("phone-ios").find((one) => one.id === "identity")?.run).toBe(
      "bash tooling/release/ios-identity.sh",
    );
    const order = [
      (one: Step) =>
        one.uses?.startsWith("actions/download-artifact@") === true,
      ran("shasum -a 256 -c"),
      (one: Step) => one.id === "sign",
    ].map((found) => at("phone-android", found));
    expect(order[0]).toBeGreaterThan(-1);
    expect(order).toEqual([...order].sort((one, other) => one - other));
    expect(stepsOf("phone-android")[order[2]!]?.run).toBe(
      "bash tooling/release/android-sign.sh",
    );
  });

  test("the signed APK is held to its certificate before it is uploaded, by a step without the keys", () => {
    const signs = at("phone-android", (one) => one.id === "sign");
    const checks = at("phone-android", ran("verify-apk.ts"));
    expect(checks).toBeGreaterThan(signs);
    expect(checks).toBeLessThan(
      at("phone-android", (one) => one.id === "signed"),
    );
    expect(JSON.stringify(stepsOf("phone-android")[checks])).not.toContain(
      "secrets.",
    );
    expect(stepsOf("phone-android")[checks]?.env).toHaveProperty(
      "ANDROID_CERT_SHA256",
    );
  });

  test("every action is pinned to the same commit its sibling workflows use", () => {
    const allowed = new Set(
      [...siblings.matchAll(/uses: (\S+@[0-9a-f]{40}) # v/g)].map(
        (found) => found[1]!,
      ),
    );
    allowed
      .add("actions/setup-java@d1374f8ac74474200d16ef8ecee22c7ae7a51880")
      .add(
        "android-actions/setup-android@be39fa834029ff78f1a44aa3bb0819b8fc2bd8fd",
      );
    const used = [...source.matchAll(/uses: (\S+)/g)]
      .map((found) => found[1]!)
      .filter((uses) => uses !== "./.github/workflows/ci.yml");
    expect(used.length).toBeGreaterThan(0);
    expect(used.filter((uses) => !allowed.has(uses))).toEqual([]);
  });

  test("a failed condition stops the step, even on the Mac's Bash 3.2", () => {
    const lines = Object.keys(jobs).flatMap((name) =>
      stepsOf(name).flatMap((one) =>
        (one.run ?? "").split("\n").map((line) => line.trim()),
      ),
    );
    const conditions = lines.filter(
      (line) => line.startsWith("[[") || line.startsWith("! [["),
    );
    expect(conditions.length).toBeGreaterThan(0);
    expect(conditions.filter((line) => !/\|\| exit 1$/.test(line))).toEqual([]);
  });

  test("betas stay in short-lived artifacts, and the Mac's feed is untouched", () => {
    const uploads = Object.keys(jobs).flatMap((name) =>
      stepsOf(name).filter((one) =>
        one.uses?.startsWith("actions/upload-artifact@"),
      ),
    );
    expect(uploads.length).toBeGreaterThan(0);
    for (const one of uploads)
      expect(
        Number(
          z.object({ "retention-days": z.number() }).loose().parse(one.with)[
            "retention-days"
          ],
        ),
      ).toBeLessThanOrEqual(7);
    const named =
      "TEND_RELEASE_REPOSITORY: ${{ vars.TEND_RELEASE_REPOSITORY }}";
    expect(source.split(named).length).toBe(2);
    expect(source.replace(named, "")).not.toMatch(
      /gh release|latest\.json|release-main|tend-release|TEND_RELEASE|testflight|altool|upload-app|GH_TOKEN/i,
    );
  });
});

test("the Android beta can opt into push with only its public Firebase application settings", () => {
  for (const name of ["APP_ID", "PROJECT_ID", "API_KEY", "SENDER_ID"]) {
    const key = `TEND_FIREBASE_${name}`;
    expect(source).toContain(`${key}: \${{ vars.${key} }}`);
  }
  expect(source).not.toContain("TEND_FCM_CREDENTIALS");
});

test("hosted Android builds resolve Kotlin and buildSrc from a runner-local mirror before the plugin portal", async () => {
  for (const build of [source, siblings]) {
    expect(build).toContain(
      'cp tooling/release/maven-mirror.gradle "$GRADLE_USER_HOME/init.d/"',
    );
    expect(build).toContain(
      "GRADLE_USER_HOME: ${{ runner.temp }}/android-gradle",
    );
    expect(build.indexOf("maven-mirror.gradle")).toBeLessThan(
      build.indexOf('sdkmanager "platforms;android-36"'),
    );
  }
  const init = await Bun.file(
    resolve(import.meta.dir, "maven-mirror.gradle"),
  ).text();
  expect(init).toContain(
    "https://maven-central.storage-download.googleapis.com/maven2/",
  );
  expect(init).toContain("settings.pluginManagement.repositories");
  expect(init).toContain("gradle.projectsLoaded");
  expect(init).toContain("build.rootProject.allprojects");
  expect(init).not.toContain("gradle.beforeProject");
  expect(init).toContain("project.buildscript.repositories");
  expect(init).toContain("project.repositories");
  expect(init).toContain("gradlePluginPortal()");
});

test("the iOS runner has Tauri's tools before it starts the disposable simulator or loads signing assets", async () => {
  for (const [text, step] of [
    [source, "bash tooling/release/ios-identity.sh"],
    [siblings, "bun tooling/release/ios-upgrade.ts"],
  ] as const) {
    const setup = text.indexOf("bun tooling/release/apple-tools.ts all");
    expect(setup).toBeGreaterThan(0);
    expect(setup).toBeLessThan(text.indexOf(step));
  }
  const tools = await Bun.file(
    resolve(import.meta.dir, "apple-tools.ts"),
  ).text();
  for (const dependency of [
    "xcodegen",
    "libimobiledevice",
    "ios-deploy",
    "idevice_id",
  ])
    expect(tools).toContain(dependency);
});

test("the Play bundle is verified before the keys are used and kept separate from direct updates", async () => {
  const step = stepsOf("phone-android");
  const check = step.findIndex(ran("verify-aab.ts"));
  expect(check).toBeGreaterThan(-1);
  expect(check).toBeLessThan(step.findIndex((one) => one.id === "sign"));
  expect(step[check]!.run).toContain("$BUNDLE_DIGEST");
  expect(step[check]!.run).toContain("shasum -a 256 -c");
  expect(source).toContain("needs.android.outputs.bundle_digest");
  expect(jobs["phone-android"]?.env).toMatchObject({
    TEND_SIGN_PLAY_BUNDLE: "true",
  });
  const uploads = step.filter((one) =>
    one.uses?.startsWith("actions/upload-artifact@"),
  );
  expect(uploads.map((one) => one.with?.path)).toEqual([
    "${{ runner.temp }}/phone-android/",
    "${{ runner.temp }}/play-bundle/",
  ]);
  const sign = await Bun.file(
    resolve(import.meta.dir, "android-sign.sh"),
  ).text();
  expect(sign).toContain("jarsigner -verify -strict");
  expect(sign).toContain("jarsigner -sigfile TEND");
  expect(sign).toContain("-keypass:env ANDROID_KEY_PASSWORD");
  expect(sign).toContain("Tend-$BUILD_NUMBER.aab");
  expect(siblings).toContain("bun tooling/release/verify-aab.ts");
  expect(siblings).not.toContain(".aab");
});
