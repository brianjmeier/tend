import { expect, test } from "bun:test";

import { refusedBundle } from "./verify-aab";
import { refusedReleaseApk } from "./verify-apk";

const TRUSTED = "ac".repeat(32);
const RELEASE = { version: "0.0.1", number: "2001" };

test("only one verified production signer and the requested release package can pass the APK gate", () => {
  const badging =
    "package: name='dev.tend.window' versionCode='2001' versionName='0.0.1' platformBuildVersionCode='36'";
  const check = ({
    signers = [TRUSTED],
    said = badging,
    trusted = TRUSTED.toUpperCase(),
  }) =>
    refusedReleaseApk(
      { badging: said, certificates: signers },
      RELEASE,
      trusted,
    );
  expect(check({})).toBeNull();
  for (const signers of [[], [TRUSTED, TRUSTED], ["de".repeat(32)]])
    expect(check({ signers })).toBe("expected exactly one trusted APK signer");
  expect(check({ trusted: "" })).toContain("not a SHA-256 fingerprint");
  expect(check({ signers: [], trusted: "" })).toContain("fingerprint");
  for (const said of [
    badging.replace("window", "other"),
    badging.replace("2001", "2000"),
    badging.replace("0.0.1", "0.0.2"),
    badging + "\napplication-debuggable",
    "",
  ])
    expect(check({ said })).toBe(
      "expected a non-debug Tend APK at 0.0.1 (2001)",
    );
});

test("only the unsigned bundle of the requested release can pass the Play gate", () => {
  const manifest = `<manifest xmlns:android="http://schemas.android.com/apk/res/android" android:versionCode="2001" android:versionName="0.0.1" package="dev.tend.window">
  <uses-sdk android:minSdkVersion="24"/>
  <application android:label="@string/app_name" android:icon="@mipmap/icon">
    <activity android:name="dev.tend.window.MainActivity"/>
  </application>
</manifest>`;
  const files = ["BundleConfig.pb", "base/manifest/AndroidManifest.xml"];
  const check = (said: string, held: readonly string[] = files) =>
    refusedBundle(said, held, RELEASE);
  expect(check(manifest)).toBeNull();
  expect(
    check(
      manifest.replace(
        "<application",
        '<application android:debuggable="false"',
      ),
    ),
  ).toBeNull();
  for (const said of [
    manifest.replace("dev.tend.window", "dev.tend.other"),
    manifest.replace("2001", "2000"),
    manifest.replace("0.0.1", "0.0.2"),
    manifest.replace("<application", '<application android:debuggable="true"'),
    manifest.replace("<application", "<other"),
    "",
  ])
    expect(check(said)).toBe(
      "expected a non-debug Tend bundle at 0.0.1 (2001)",
    );
  for (const name of [
    "META-INF/TEND.SF",
    "META-INF/tend.rsa",
    "META-INF/CERT.EC",
  ])
    expect(check(manifest, [...files, name])).toBe(
      "expected an unsigned bundle",
    );
  expect(check(manifest, [...files, "META-INF/MANIFEST.MF"])).toBeNull();
});
