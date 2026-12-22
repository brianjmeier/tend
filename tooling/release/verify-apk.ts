import { join } from "node:path";

import { $ } from "bun";

import { isFull, needed, Refused, runCheck } from "./gate";

/** Read what an APK says it is and who signed it, and hold a release to both. */

export type Apk = {
  readonly badging: string;
  readonly certificates: readonly string[];
};

export const inBadging = (badging: string, field: string): string =>
  new RegExp(`^package:.* ${field}='([^']*)'`, "m").exec(badging)?.[1] ?? "";

export const apkTools = (sdk: string) => {
  const build = join(sdk, "build-tools/35.0.0");
  return {
    aapt2: join(build, "aapt2"),
    apksigner: join(build, "apksigner"),
    zipalign: join(build, "zipalign"),
  };
};

export const apkAt = async (
  tools: Pick<ReturnType<typeof apkTools>, "aapt2" | "apksigner">,
  path: string,
): Promise<Apk> => {
  const badging = await $`${tools.aapt2} dump badging ${path}`
    .nothrow()
    .quiet();
  if (badging.exitCode !== 0)
    throw new Refused(`${path} is not an APK aapt2 can read`);
  const signed = await $`${tools.apksigner} verify --print-certs ${path}`
    .nothrow()
    .quiet();
  return {
    badging: badging.stdout.toString(),
    certificates:
      signed.exitCode === 0
        ? [
            ...signed.stdout
              .toString()
              .matchAll(/^Signer #\d+ certificate SHA-256 digest: (.+)$/gm),
          ]
            .map(([, digest]) => digest!)
            .sort()
        : [],
  };
};

/** Why an APK is not this release signed by the one trusted certificate, or null. */
export const refusedReleaseApk = (
  { badging, certificates }: Apk,
  { version, number }: { readonly version: string; readonly number: string },
  trusted: string,
): string | null => {
  if (!/^[0-9a-f]{64}$/i.test(trusted))
    return "the trusted certificate is not a SHA-256 fingerprint";
  if (certificates.join() !== trusted.toLowerCase())
    return "expected exactly one trusted APK signer";
  return inBadging(badging, "name") === "dev.tend.window" &&
    inBadging(badging, "versionName") === version &&
    inBadging(badging, "versionCode") === number &&
    !badging.includes("application-debuggable")
    ? null
    : `expected a non-debug Tend APK at ${version} (${number})`;
};

export const verifyApk = async (
  path: string,
  release: { readonly version: string; readonly number: string },
): Promise<void> => {
  if (!isFull(path)) throw new Refused(`${path} is not an APK file`);
  const why = refusedReleaseApk(
    await apkAt(apkTools(needed("ANDROID_HOME")), path),
    release,
    needed("ANDROID_CERT_SHA256"),
  );
  if (why !== null) throw new Refused(why);
};

if (import.meta.main)
  await runCheck("verify-apk", async () => {
    const [path, version, number, ...rest] = process.argv.slice(2);
    if (!path || !version || !number || rest.length > 0)
      throw new Refused(
        "usage: bun tooling/release/verify-apk.ts <apk> <version> <build number>",
      );
    await verifyApk(path, { version, number });
  });
