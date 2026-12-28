import { describe, expect, test } from "bun:test";

import {
  holdsSecrets,
  lineageOf,
  workflowNamed,
  type WorkflowStep,
} from "../workflow-files";

const workflow = await workflowNamed("phone-beta");
const { jobs, text: source } = workflow;
const mobile = await workflowNamed("mobile-release");
const cut = await workflowNamed("cut-release");
const stepsOf = (name: string) => jobs[name]!.steps;
const at = (name: string, found: (one: WorkflowStep) => boolean) =>
  stepsOf(name).findIndex(found);
const ran = (text: string) => (one: WorkflowStep) =>
  one.run?.includes(text) === true;
const secretSteps = (name: string) =>
  stepsOf(name)
    .filter(holdsSecrets)
    .map((one) => [one.id, Object.keys(one.env ?? {}).sort()]);

describe("a phone app is signed only from the main commit that passed CI", () => {
  test("only another workflow can ask, naming the platform and its build number", () => {
    expect(Object.keys(workflow.on)).toEqual(["workflow_call"]);
    expect(workflow.on.workflow_call).toMatchObject({
      inputs: {
        platform: { required: true, type: "string" },
        build_number: { required: true, type: "string" },
      },
    });
    expect(workflow.env.BUILD_NUMBER).toBe("${{ inputs.build_number }}");
    expect(workflow.permissions).toEqual({ contents: "read", actions: "read" });
    expect(workflow.concurrency?.["cancel-in-progress"]).toBe(false);
    expect(jobs.protections?.if).toContain("github.ref == 'refs/heads/main'");
    expect(at("protections", ran("protection.ts phones"))).toBeGreaterThan(-1);
    expect(source).not.toMatch(/run_number|git push/);
  });

  test("secrets reach only one step of a protected job, and the cut asks only after CI", async () => {
    expect(jobs.android).toMatchObject({
      needs: ["protections"],
      "runs-on": "ubuntu-24.04",
    });
    expect(jobs.android?.if).toContain("inputs.platform == 'android'");
    expect(jobs.android?.if).toContain("needs.protections.result == 'success'");
    expect(jobs["phone-android"]).toMatchObject({
      needs: ["android"],
      environment: "phone-android",
    });
    expect(jobs["phone-android"]?.if).toBe(
      "${{ !cancelled() && needs.android.result == 'success' }}",
    );
    expect(jobs["phone-ios"]).toMatchObject({
      needs: ["protections"],
      environment: "phone-ios",
      "runs-on": "xcode-27",
    });
    expect(jobs["phone-ios"]?.if).toContain("inputs.platform == 'ios'");
    expect(jobs["phone-ios"]?.if).toContain(
      "needs.protections.result == 'success'",
    );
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
    for (const [name, { steps, ...rest }] of Object.entries(jobs)) {
      expect(holdsSecrets(rest)).toBe(false);
      if (!steps.some(holdsSecrets)) continue;
      expect(rest.environment).toBeDefined();
      expect(lineageOf(jobs, name)).toContain("protections");
    }
    expect(cut.jobs.phones!.needs).toContain("ci");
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
      "bun tooling/release/ios-identity.ts",
    );
    const order = [
      (one: WorkflowStep) =>
        one.uses?.startsWith("actions/download-artifact@") === true,
      ran("shasum -a 256 -c"),
      (one: WorkflowStep) => one.id === "sign",
    ].map((found) => at("phone-android", found));
    expect(order[0]).toBeGreaterThan(-1);
    expect(order).toEqual([...order].sort((one, other) => one - other));
    expect(stepsOf("phone-android")[order[2]!]?.run).toBe(
      "bun tooling/release/android-sign.ts",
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

  test("betas stay in short-lived artifacts, and the Mac's feed is untouched", () => {
    const uploads = Object.keys(jobs).flatMap((name) =>
      stepsOf(name).filter((one) =>
        one.uses?.startsWith("actions/upload-artifact@"),
      ),
    );
    expect(uploads.length).toBeGreaterThan(0);
    for (const one of uploads)
      expect(Number(one.with?.["retention-days"])).toBeLessThanOrEqual(
        one.id === "play" ? 90 : 7,
      );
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
  expect(mobile.text).toContain("bun tooling/release/verify-aab.ts");
  expect(mobile.text).not.toContain(".aab");
});
