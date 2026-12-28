import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

import {
  workflowNamed,
  type WorkflowJob,
  type WorkflowStep,
} from "../workflow-files";

const update = await workflowNamed("update");
const mobile = await workflowNamed("mobile-release");
const phones = await workflowNamed("phone-beta");
const cut = await workflowNamed("cut-release");

const outputOf = (name: string) =>
  (
    phones.on.workflow_call as {
      readonly outputs: Readonly<Record<string, { readonly value: string }>>;
    }
  ).outputs[name]?.value;

test("only the designated signed APK, IPA and desktop uploads supply artifact IDs to the release", () => {
  for (const [platform, output] of [
    ["android", "apk"],
    ["ios", "ipa"],
  ] as const) {
    const producer = "phone-" + platform;
    const signed = phones.jobs[producer]!;
    const selected = signed.steps.filter((step) => step.id === "signed");
    expect(selected).toHaveLength(1);
    expect(selected[0]).toMatchObject({
      uses: expect.stringMatching(/^actions\/upload-artifact@/),
      with: { path: "${{ runner.temp }}/" + producer + "/" },
    });
    expect(signed.outputs?.artifact).toBe(
      "${{ steps.signed.outputs.artifact-id }}",
    );
    expect(outputOf(output)).toBe(
      "${{ jobs." + producer + ".outputs.artifact }}",
    );
  }
  const android = phones.jobs["phone-android"]!;
  expect(android.steps.find((step) => step.id === "play")).toMatchObject({
    uses: expect.stringMatching(/^actions\/upload-artifact@/),
    with: { path: "${{ runner.temp }}/play-bundle/" },
  });
  expect(android.outputs).toMatchObject({
    bundle: "${{ steps.play.outputs.artifact-id }}",
    bundle_digest: "${{ steps.checked.outputs.bundle_digest }}",
  });
  for (const output of ["bundle", "bundle_digest"])
    expect(outputOf(output)).toBe(
      "${{ jobs.phone-android.outputs." + output + " }}",
    );
  const desktop = update.jobs.sign!;
  expect(desktop.steps.at(-1)).toMatchObject({
    id: "signed",
    with: { name: "signed-desktop" },
  });
  expect(desktop.outputs?.artifact).toBe(
    "${{ steps.signed.outputs.artifact-id }}",
  );
});
const targets = [
  ["package-mac", "macos-arm64"],
  ["package-linux-x64", "linux-x64"],
  ["package-linux-arm64", "linux-arm64"],
] as const;

test("the digest of the signed Play bundle leaves the signing job with it", () => {
  const checked = phones.jobs["phone-android"]!.steps.find(
    (step) => step.id === "checked",
  )!;
  const scratch = mkdtempSync(resolve(tmpdir(), "tend-play-"));
  try {
    const output = resolve(scratch, "output");
    const signed = resolve(scratch, ".cache/tend/phone/android");
    mkdirSync(signed, { recursive: true });
    const digests = ["apk", "aab"].map((kind) => {
      const name = "Tend-2022." + kind;
      const digest = createHash("sha256").update(kind).digest("hex");
      writeFileSync(resolve(signed, name), kind);
      writeFileSync(resolve(signed, name + ".sha256"), `${digest}  ${name}\n`);
      return digest;
    });
    const run = () =>
      Bun.spawnSync(["/bin/bash", "-eo", "pipefail", "-c", checked.run!], {
        cwd: scratch,
        env: {
          PATH: process.env.PATH,
          RUNNER_TEMP: scratch,
          GITHUB_OUTPUT: output,
          BUILD_NUMBER: "2022",
        },
      }).exitCode;
    expect(run()).toBe(0);
    expect(readFileSync(output, "utf8")).toBe(`bundle_digest=${digests[1]}\n`);
    for (const made of ["phone-android", "play-bundle", "output"])
      rmSync(resolve(scratch, made), { recursive: true });
    writeFileSync(resolve(signed, "Tend-2022.aab"), "changed");
    expect(run()).not.toBe(0);
    expect(existsSync(output)).toBe(false);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});

test("each desktop upload exposes its own ID independently per target", () => {
  for (const [producerName, target] of targets) {
    const producer = update.jobs[producerName]!;
    const upload = producer.steps.find((s) => s.id === "upload")!;
    const bind = producer.steps.find((s) => s.id === "bind")!;
    expect(upload.uses).toStartWith("actions/upload-artifact@");
    expect(bind.env?.ARTIFACT_ID).toBe(
      "${{ steps.upload.outputs.artifact-id }}",
    );
    expect(producer.outputs?.[target]).toBe(
      "${{ steps.bind.outputs." + target + " }}",
    );
    const scratch = mkdtempSync(resolve(tmpdir(), "tend-package-"));
    try {
      const output = resolve(scratch, "output");
      const result = Bun.spawnSync(
        ["/bin/bash", "-eo", "pipefail", "-c", bind.run!],
        {
          env: { GITHUB_OUTPUT: output, TARGET: target, ARTIFACT_ID: "123456" },
        },
      );
      expect(result.exitCode).toBe(0);
      expect(readFileSync(output, "utf8").trim()).toBe(target + "=123456");
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  }
});

test("the signed APK is built as the version the unsigned one was", () => {
  expect(phones.jobs["phone-android"]!.env).toMatchObject({
    VERSION: "${{ needs.android.outputs.version }}",
  });
});

const desktop = "${{ needs.sign.outputs.artifact }}";
const apk = "${{ needs.mobile-android.outputs.apk }}";
const linuxX64PackageId = "${{ needs.package-linux-x64.outputs.linux-x64 }}";
const linuxArm64PackageId =
  "${{ needs.package-linux-arm64.outputs.linux-arm64 }}";
const remotePackageId =
  "${{ matrix.target == 'macos-arm64' && needs.package-mac.outputs.macos-arm64 || (matrix.target == 'linux-x64' && needs.package-linux-x64.outputs.linux-x64 || needs.package-linux-arm64.outputs.linux-arm64) }}";
const androidOld = "${{ needs.android-build.outputs.old }}";
const androidNew = "${{ needs.android-build.outputs.new }}";
const iosOld = "${{ needs.ios-build.outputs.old }}";
const iosNew = "${{ needs.ios-build.outputs.new }}";
/** What a step is given, once the variables of its job are filled in. */
const idsOf = ({ env }: WorkflowJob, step: WorkflowStep) =>
  String(step.with?.["artifact-ids"]).replace(
    /\$\{\{ env\.(\w+) \}\}/g,
    (_, name: string) => env?.[name] ?? "",
  );
const readBy = ({ env }: WorkflowJob, step: WorkflowStep) => ({
  ...Object.fromEntries(
    Object.entries(env ?? {}).filter(([name]) =>
      step.run?.includes(`$${name}`),
    ),
  ),
  ...step.env,
});
const allPackages = targets
  .map(
    ([producer, target]) =>
      "${{ needs." + producer + ".outputs." + target + " }}",
  )
  .join(",");

for (const [sourceWorkflow, name, expected] of [
  [update, "linux-x64", [linuxX64PackageId]],
  [update, "linux-arm64", [linuxArm64PackageId]],
  [update, "sign", [allPackages]],
  [update, "remote", [remotePackageId, desktop]],
  [phones, "phone-android", ["${{ needs.android.outputs.artifact }}"]],
  [mobile, "android", [androidOld, androidNew]],
  [mobile, "ios", [iosOld, iosNew]],
  [mobile, "signed-android", [apk]],
  [cut, "testflight", ["${{ needs.phones.outputs.ipa }}"]],
  [
    cut,
    "complete",
    ["${{ needs.desktop.outputs.signed }},${{ needs.phones.outputs.apk }}"],
  ],
] as const) {
  test(
    name + " validates artifact IDs before downloading the exact uploads",
    () => {
      const job = sourceWorkflow.jobs[name]!;
      const { steps } = job;
      const downloads = steps.filter((s) =>
        s.uses?.startsWith("actions/download-artifact@"),
      );
      expect(downloads.map((s) => idsOf(job, s))).toEqual([...expected]);
      const guards = new Set<WorkflowStep>();
      for (const download of downloads) {
        expect(download.with?.name).toBeUndefined();
        expect(download.with?.pattern).toBeUndefined();
        expect(download.with?.["merge-multiple"]).toBe(true);
        const ids = idsOf(job, download).split(",");
        const guard = steps
          .slice(0, steps.indexOf(download))
          .find(
            (s) =>
              s.id?.startsWith("require-") &&
              ids.every((id) => Object.values(readBy(job, s)).includes(id)),
          )!;
        expect(guard).toBeDefined();
        expect(guard.if).toBe(download.if);
        guards.add(guard);
      }
      for (const guard of guards) {
        const inputs = Object.fromEntries(
          Object.keys(readBy(job, guard)).map((key, i) => [
            key,
            String(1234 + i),
          ]),
        );
        const check = (env: Record<string, string>) =>
          Bun.spawnSync(["/bin/bash", "-eo", "pipefail", "-c", guard.run!], {
            env,
          }).exitCode;
        expect(check(inputs)).toBe(0);
        if (name === "sign")
          expect(check({ ...inputs, ARM_ID: inputs.X64_ID! })).not.toBe(0);
        for (const key of Object.keys(inputs)) {
          for (const invalid of ["", "0", "123,456", "anything"])
            expect(check({ ...inputs, [key]: invalid })).not.toBe(0);
        }
      }
    },
  );
}
