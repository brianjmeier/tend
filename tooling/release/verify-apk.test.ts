import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("only one verified production signer and the requested release package can pass the APK gate", () => {
  const sdk = mkdtempSync(join(tmpdir(), "apk-check-"));
  const tools = join(sdk, "build-tools/35.0.0");
  const fingerprint = "ac".repeat(32);
  const signer = "Signer #1 certificate SHA-256 digest: " + fingerprint;
  const badging =
    "package: name='dev.tend.window' versionCode='2001' versionName='0.0.1' platformBuildVersionCode='36'";
  try {
    mkdirSync(tools, { recursive: true });
    writeFileSync(join(sdk, "fixture.apk"), "fixture");
    writeFileSync(
      join(tools, "apksigner"),
      '#!/bin/bash\n[[ "$*" == "verify --print-certs fixture.apk" ]] || exit 1\necho "$SIGNERS"\nexit "$CODE"\n',
      { mode: 0o700 },
    );
    writeFileSync(
      join(tools, "aapt2"),
      '#!/bin/bash\n[[ "$*" == "dump badging fixture.apk" ]] || exit 1\necho "$BADGING"\n',
      { mode: 0o700 },
    );
    const check = (change: Record<string, string>) =>
      Bun.spawnSync(
        [
          "/bin/bash",
          join(import.meta.dir, "verify-apk.sh"),
          "fixture.apk",
          "0.0.1",
          "2001",
        ],
        {
          cwd: sdk,
          env: {
            PATH: "/bin:/usr/bin",
            ANDROID_HOME: sdk,
            ANDROID_CERT_SHA256: fingerprint.toUpperCase(),
            SIGNERS: signer,
            BADGING: badging,
            CODE: "0",
            ...change,
          },
        },
      ).exitCode;
    expect(check({})).toBe(0);
    expect(check({ CODE: "1" })).not.toBe(0);
    expect(
      check({ SIGNERS: signer + "\n" + signer.replace("#1", "#2") }),
    ).not.toBe(0);
    expect(check({ SIGNERS: "" })).not.toBe(0);
    expect(check({ ANDROID_CERT_SHA256: "de".repeat(32) })).not.toBe(0);
    for (const BADGING of [
      badging.replace("window", "other"),
      badging.replace("2001", "2000"),
      badging.replace("0.0.1", "0.0.2"),
      badging + "\napplication-debuggable",
    ]) {
      expect(check({ BADGING })).not.toBe(0);
    }
  } finally {
    rmSync(sdk, { recursive: true, force: true });
  }
});
