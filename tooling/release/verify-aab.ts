import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";

import { $ } from "bun";

import { Failed, hashOf, isFull, needed, Refused, runCheck } from "./gate";

/** Hold the Play bundle to this release before any key comes near it. */

const BUNDLE = ".cache/tend/phone/android/unsigned.aab";
const TOOL = {
  url: "https://github.com/google/bundletool/releases/download/1.18.3/bundletool-all-1.18.3.jar",
  sha256: "a099cfa1543f55593bc2ed16a70a7c67fe54b1747bb7301f37fdfd6d91028e29",
};

const attributesOf = (
  manifest: string,
  element: string,
): Readonly<Record<string, string>> | null => {
  const written = new RegExp(
    `<${element}((?:\\s+[\\w:.-]+="[^"]*")*)\\s*/?>`,
  ).exec(manifest)?.[1];
  return written === undefined
    ? null
    : Object.fromEntries(
        [...written.matchAll(/([\w:.-]+)="([^"]*)"/g)].map(
          ([, name, value]) => [name!, value!],
        ),
      );
};

/** Why a bundle is not the unsigned bundle of this release, or null. */
export const refusedBundle = (
  manifest: string,
  files: readonly string[],
  { version, number }: { readonly version: string; readonly number: string },
): string | null => {
  const root = attributesOf(manifest, "manifest");
  const app = attributesOf(manifest, "application");
  const isDebuggable = /[\w.-]+:debuggable="(?!false")/.test(manifest);
  if (
    root?.["package"] !== "dev.tend.window" ||
    root["android:versionName"] !== version ||
    root["android:versionCode"] !== number ||
    app === null ||
    isDebuggable
  )
    return `expected a non-debug Tend bundle at ${version} (${number})`;
  return files.some((name) => /^META-INF\/.*\.(SF|RSA|DSA|EC)$/i.test(name))
    ? "expected an unsigned bundle"
    : null;
};

if (import.meta.main)
  await runCheck("verify-aab", async (closers) => {
    const release = {
      version: needed("VERSION"),
      number: needed("BUILD_NUMBER"),
    };
    if (!isFull(BUNDLE)) throw new Refused(`${BUNDLE} is not a bundle`);
    const scratch = await mkdtemp(join(needed("RUNNER_TEMP"), "tend-bundle-"));
    closers.push(() => rm(scratch, { recursive: true, force: true }));
    const tool = join(scratch, "bundletool.jar");
    await $`curl --proto =https --proto-redir =https -fsSL --retry 3 ${TOOL.url} -o ${tool}`;
    if (hashOf(tool) !== TOOL.sha256)
      throw new Failed("the downloaded bundletool is not the pinned one");
    await $`java -jar ${tool} validate ${`--bundle=${BUNDLE}`}`.quiet();
    const manifest =
      await $`java -jar ${tool} dump manifest ${`--bundle=${BUNDLE}`} --module=base`
        .quiet()
        .text();
    const files = (await $`unzip -Z1 ${BUNDLE}`.quiet().text()).split("\n");
    const why = refusedBundle(manifest, files, release);
    if (why !== null) throw new Refused(why);
  });
