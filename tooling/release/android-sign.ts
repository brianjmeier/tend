import { copyFileSync, lstatSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";

import { isFull, needed, Refused, runCheck, writeChecksum } from "./gate";
import { run, runInto } from "./program";
import { apkTools } from "./verify-apk";

/** Sign the unsigned APK, and the Play bundle when it is asked for, with the release key. */

const DIR = ".cache/tend/phone/android";
/** The largest version code Google Play takes. */
const LAST_NUMBER = 2_100_000_000;

/** Take one unsigned file only when signing it would replace nothing. */
const unsigned = (name: string, signed: string): string => {
  const from = join(DIR, name);
  if (!isFull(from)) throw new Refused(`${from} is not a file to sign`);
  if (lstatSync(join(DIR, signed), { throwIfNoEntry: false }))
    throw new Refused(`${join(DIR, signed)} is already there`);
  return from;
};

if (import.meta.main)
  await runCheck("android-sign", async (closers) => {
    process.umask(0o077);
    const { apksigner, zipalign } = apkTools(needed("ANDROID_HOME"));
    const store = needed("ANDROID_KEYSTORE");
    delete process.env["ANDROID_KEYSTORE"];
    needed("ANDROID_KEYSTORE_PASSWORD");
    needed("ANDROID_KEY_PASSWORD");
    const alias = needed("ANDROID_KEY_ALIAS");
    const trusted = needed("ANDROID_CERT_SHA256");
    const temp = needed("RUNNER_TEMP");
    needed("VERSION");
    const number = needed("BUILD_NUMBER");
    if (!/^[1-9][0-9]{0,9}$/.test(number) || Number(number) > LAST_NUMBER)
      throw new Refused(`${number} is not an Android version code`);
    if (!/^[0-9a-f]{64}$/i.test(trusted))
      throw new Refused("ANDROID_CERT_SHA256 is not a SHA-256 fingerprint");
    const apk = `Tend-${number}.apk`;
    const source = unsigned("unsigned.apk", apk);

    const scratch = await mkdtemp(join(temp, "tend-apk."));
    const keystore = join(scratch, "release.keystore");
    closers.push(() => rm(keystore, { force: true }));
    await runInto(keystore, ["openssl", "base64", "-d", "-A"], {
      input: store,
    });
    const aligned = join(scratch, "aligned.apk");
    const signed = join(scratch, "signed.apk");
    await run([zipalign, "-P", "16", "4", source, aligned]);
    await run([
      ...[apksigner, "sign", "--ks", keystore, "--ks-key-alias", alias],
      ...["--ks-pass", "env:ANDROID_KEYSTORE_PASSWORD"],
      ...["--key-pass", "env:ANDROID_KEY_PASSWORD"],
      ...["--out", signed, aligned],
    ]);
    if (process.env["TEND_SIGN_PLAY_BUNDLE"] === "true") {
      const bundle = `Tend-${number}.aab`;
      const from = unsigned("unsigned.aab", bundle);
      const to = join(scratch, bundle);
      const opened = [
        ...["-keystore", keystore],
        ...["-storepass:env", "ANDROID_KEYSTORE_PASSWORD"],
      ];
      await run([
        ...["jarsigner", "-sigfile", "TEND", ...opened],
        ...["-keypass:env", "ANDROID_KEY_PASSWORD"],
        ...["-signedjar", to, from, alias],
      ]);
      await run(["jarsigner", "-verify", "-strict", ...opened, to, alias]);
      copyFileSync(to, join(DIR, bundle));
      await writeChecksum(DIR, bundle);
    }
    delete process.env["ANDROID_KEY_PASSWORD"];
    delete process.env["ANDROID_KEYSTORE_PASSWORD"];
    await run([zipalign, "-c", "-P", "16", "4", signed]);
    copyFileSync(signed, join(DIR, apk));
    await writeChecksum(DIR, apk);
  });
