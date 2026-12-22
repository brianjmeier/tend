import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";

import {
  Failed,
  isFull,
  needed,
  onHostedRunner,
  Refused,
  runCheck,
} from "./gate";
import { run, runInto, textOf } from "./program";

/** Encrypt the Android release key with Google's public key, for Play App Signing. */

const PEPK = {
  url: "https://www.gstatic.com/play-apps-publisher-rapid/signing-tool/prod/pepk.jar",
  sha256: "aaccc0774b240aa5304bdad2a49865e92f229ca73209ecb6eaafe75dc858e24e",
};
const GOOGLE_KEY = {
  path: "tooling/release/play-encryption-key.pem",
  sha256: "3bf00abd6def5943222e9fca3291178f337b8a5a5c9563be4512e6f5da773072",
};

const isPinned = (path: string, sha256: string) =>
  run(["shasum", "-a", "256", "-c", "-"], { input: `${sha256}  ${path}\n` });

if (import.meta.main)
  await runCheck("play-signing-key", async (closers) => {
    process.umask(0o077);
    onHostedRunner();
    const store = needed("ANDROID_KEYSTORE");
    delete process.env["ANDROID_KEYSTORE"];
    const storePassword = needed("ANDROID_KEYSTORE_PASSWORD");
    const keyPassword = needed("ANDROID_KEY_PASSWORD");
    const alias = needed("ANDROID_KEY_ALIAS");
    const trusted = needed("ANDROID_CERT_SHA256");
    const temp = needed("RUNNER_TEMP");
    if (!/^[0-9a-f]{64}$/i.test(trusted))
      throw new Refused("ANDROID_CERT_SHA256 is not a SHA-256 fingerprint");

    const scratch = await mkdtemp(join(temp, "tend-play-key."));
    const out = join(temp, "play");
    await mkdir(out, { recursive: true });
    const keystore = join(scratch, "release.keystore");
    closers.push(() => rm(keystore, { force: true }));
    await isPinned(GOOGLE_KEY.path, GOOGLE_KEY.sha256);
    const pepk = join(scratch, "pepk.jar");
    await run(["curl", "-fsSL", "--proto", "=https", "-o", pepk, PEPK.url]);
    await isPinned(pepk, PEPK.sha256);

    await runInto(keystore, ["openssl", "base64", "-d", "-A"], {
      input: store,
    });
    const certificate = await textOf([
      ...["keytool", "-exportcert", "-rfc", "-keystore", keystore],
      ...["-storepass:env", "ANDROID_KEYSTORE_PASSWORD", "-alias", alias],
    ]);
    const print = await textOf(
      ["openssl", "x509", "-noout", "-fingerprint", "-sha256"],
      { input: `${certificate}\n` },
    );
    const actual = print.split("=")[1]?.replaceAll(":", "").toLowerCase();
    if (actual !== trusted.toLowerCase())
      throw new Failed(
        "The keystore does not hold the trusted signing certificate",
      );

    const encrypted = join(out, "encrypted-key.zip");
    // Google's tool takes its passwords only as arguments.
    await run([
      ...["java", "-jar", pepk, `--keystore=${keystore}`, `--alias=${alias}`],
      `--keystore-pass=${storePassword}`,
      `--key-pass=${keyPassword}`,
      ...[`--output=${encrypted}`, "--include-cert", "--rsa-aes-encryption"],
      `--encryption-key-path=${GOOGLE_KEY.path}`,
    ]);
    if (!isFull(encrypted)) throw new Failed(`${encrypted} is empty`);
    delete process.env["ANDROID_KEYSTORE_PASSWORD"];
    delete process.env["ANDROID_KEY_PASSWORD"];
    await run(["unzip", "-l", encrypted]);
  });
