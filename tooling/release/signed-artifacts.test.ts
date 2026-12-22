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
import { z } from "zod";

const step = z.looseObject({
  id: z.string().optional(),
  uses: z.string().optional(),
  run: z.string().optional(),
  env: z.record(z.string(), z.string()).optional(),
  with: z.record(z.string(), z.unknown()).optional(),
});
const job = z.looseObject({
  steps: z.array(step),
  outputs: z.record(z.string(), z.string()).optional(),
});
const read = async (name: string) =>
  z
    .looseObject({
      on: z.looseObject({
        workflow_call: z
          .looseObject({
            outputs: z
              .record(z.string(), z.object({ value: z.string() }))
              .optional(),
          })
          .optional(),
      }),
      jobs: z.record(z.string(), z.unknown()),
    })
    .parse(
      Bun.YAML.parse(
        await Bun.file(
          resolve(import.meta.dir, "../../.github/workflows/" + name + ".yml"),
        ).text(),
      ),
    );
const update = await read("update");
const mobile = await read("mobile-release");
const phones = await read("phone-beta");

test("only the designated signed APK, IPA and desktop uploads supply artifact IDs to the release", () => {
  for (const [platform, output] of [
    ["android", "apk"],
    ["ios", "ipa"],
  ] as const) {
    const producer = "phone-" + platform;
    const signed = job.parse(phones.jobs[producer]);
    const selected = signed.steps.filter((step) => step.id === "signed");
    expect(selected).toHaveLength(1);
    expect(selected[0]).toMatchObject({
      uses: expect.stringMatching(/^actions\/upload-artifact@/),
      with: { path: "${{ runner.temp }}/" + producer + "/" },
    });
    expect(signed.outputs?.artifact).toBe(
      "${{ steps.signed.outputs.artifact-id }}",
    );
    expect(phones.on.workflow_call?.outputs?.[output]?.value).toBe(
      "${{ jobs." + producer + ".outputs.artifact }}",
    );
  }
  const android = job.parse(phones.jobs["phone-android"]);
  expect(android.steps.find((step) => step.id === "play")).toMatchObject({
    uses: expect.stringMatching(/^actions\/upload-artifact@/),
    with: { path: "${{ runner.temp }}/play-bundle/" },
  });
  expect(android.outputs).toMatchObject({
    bundle: "${{ steps.play.outputs.artifact-id }}",
    bundle_digest: "${{ steps.checked.outputs.bundle_digest }}",
  });
  for (const output of ["bundle", "bundle_digest"])
    expect(phones.on.workflow_call?.outputs?.[output]?.value).toBe(
      "${{ jobs.phone-android.outputs." + output + " }}",
    );
  const desktop = job.parse(update.jobs.sign);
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
  const checked = job
    .parse(phones.jobs["phone-android"])
    .steps.find((step) => step.id === "checked")!;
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
    const producer = job.parse(update.jobs[producerName]);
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

test("only a first release can use its own unsigned bootstrap APK, verified before signing", () => {
  const build = job.parse(mobile.jobs["android-build"]);
  const sign = job.parse(mobile.jobs["signed-android"]);
  expect(build.outputs?.bootstrap).toBe(
    "${{ steps.bootstrap.outputs.artifact-id }}",
  );
  expect(build.steps.find((s) => s.id === "bootstrap")?.if).toContain(
    "needs.plan.outputs.android_published == 'false'",
  );
  const check = sign.steps.find((s) => s.id === "verify-bootstrap")!;
  expect(check.if).toBe("needs.plan.outputs.android_published == 'false'");
  expect(check.env?.DIGEST).toBe("${{ needs.android-build.outputs.digest }}");
  expect(check.run).toContain("shasum -a 256 -c -");
  expect(sign.steps.indexOf(check)).toBeLessThan(
    sign.steps.findIndex((s) => s.run?.includes("android-sign.ts")),
  );
  expect(
    sign.steps.find((s) => s.run?.includes("android-sign.ts"))?.env?.VERSION,
  ).toBe("${{ needs.plan.outputs.android_current }}");
  expect(job.parse(phones.jobs["phone-android"]).env).toMatchObject({
    VERSION: "${{ needs.android.outputs.version }}",
  });
});

const desktop = "${{ needs.sign.outputs.artifact }}";
const apk = "${{ needs.mobile-android.outputs.apk }}";
const playBundle = "${{ needs.mobile-android.outputs.bundle }}";
const ipa = "${{ needs.mobile-ios.outputs.ipa }}";
const linuxX64PackageId = "${{ needs.package-linux-x64.outputs.linux-x64 }}";
const linuxArm64PackageId =
  "${{ needs.package-linux-arm64.outputs.linux-arm64 }}";
const remotePackageId =
  "${{ matrix.target == 'macos-arm64' && needs.package-mac.outputs.macos-arm64 || (matrix.target == 'linux-x64' && needs.package-linux-x64.outputs.linux-x64 || needs.package-linux-arm64.outputs.linux-arm64) }}";
const bootstrap = "${{ needs.android-build.outputs.bootstrap }}";
const androidOld = "${{ needs.android-build.outputs.old }}";
const androidNew = "${{ needs.android-build.outputs.new }}";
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
  [update, "draft", [desktop]],
  [phones, "phone-android", ["${{ needs.android.outputs.artifact }}"]],
  [mobile, "android", [androidOld, androidNew]],
  [mobile, "signed-android", [apk, bootstrap]],
  [mobile, "publish-android", [apk]],
  [mobile, "play", [playBundle]],
  [mobile, "testflight", [ipa]],
] as const) {
  test(
    name + " validates artifact IDs before downloading the exact uploads",
    () => {
      const { steps } = job.parse(sourceWorkflow.jobs[name]);
      const downloads = steps.filter((s) =>
        s.uses?.startsWith("actions/download-artifact@"),
      );
      expect(downloads.map((s) => s.with?.["artifact-ids"])).toEqual([
        ...expected,
      ]);
      const guards = new Set<z.infer<typeof step>>();
      for (const download of downloads) {
        expect(download.with?.name).toBeUndefined();
        expect(download.with?.pattern).toBeUndefined();
        expect(download.with?.["merge-multiple"]).toBe(true);
        const ids = String(download.with?.["artifact-ids"]).split(",");
        const guard = steps
          .slice(0, steps.indexOf(download))
          .find(
            (s) =>
              s.id?.startsWith("require-") &&
              ids.every((id) => Object.values(s.env ?? {}).includes(id)),
          )!;
        expect(guard).toBeDefined();
        expect(guard.if).toBe(download.if);
        guards.add(guard);
      }
      for (const guard of guards) {
        const inputs = Object.fromEntries(
          Object.keys(guard.env!).map((key, i) => [key, String(1234 + i)]),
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
