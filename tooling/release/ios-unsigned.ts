import { join } from "node:path";
import { existsSync, lstatSync, rmSync } from "node:fs";
import {
  GENERATED,
  preparedProject,
  regenerated,
} from "../../apps/phone/src/build";
import {
  EXTENSIONS,
  PRIVACY_MANIFEST,
  extensionIdOf,
  surfaceIds,
} from "../../apps/phone/src/ios-surfaces";
import { VERSION_PIN } from "../../packages/world/src/install";
import { realWorld } from "../../packages/world/src/real";
import { outputWords, succeeded } from "../../packages/world/src/index";

const appId = "dev.tend.window";
export const requestOf = (version: string, number: string, pinned: string) => {
  if (pinned !== version || !/^\d+\.\d+\.\d+$/.test(version))
    throw new Error("VERSION must match the source pin");
  if (!/^[1-9]\d{0,9}$/.test(number) || Number(number) > 2100000000)
    throw new Error("Invalid BUILD_NUMBER");
  return { short: version, build: number };
};

type Request = ReturnType<typeof requestOf>;
export const checkDeviceInfo = (
  info: Record<string, unknown>,
  id: string,
  request: Request,
): string => {
  if (info.CFBundleIdentifier !== id)
    throw new Error("Unexpected bundle identity for " + id);
  if (
    info.CFBundleShortVersionString !== request.short ||
    info.CFBundleVersion !== request.build
  ) {
    throw new Error(
      `Unexpected version for ${id}: ${info.CFBundleShortVersionString} (${info.CFBundleVersion})`,
    );
  }
  if (JSON.stringify(info.CFBundleSupportedPlatforms) !== '["iPhoneOS"]')
    throw new Error("Expected a device build for " + id);
  const families = info.UIDeviceFamily;
  if (
    !Array.isArray(families) ||
    [1, 2].some((family) => !families.includes(family))
  )
    throw new Error("Expected iPhone and iPad support");
  const name = info.CFBundleExecutable;
  if (typeof name !== "string" || !/^[\w-][\w .-]*$/.test(name))
    throw new Error("Invalid device executable");
  return name;
};

export const checkExportCompliance = (info: Record<string, unknown>) => {
  if (info.ITSAppUsesNonExemptEncryption !== false)
    throw new Error(
      "The app must declare ITSAppUsesNonExemptEncryption false: it uses only standard algorithms and is not sold in France, so App Store Connect has no documentation or code to give it",
    );
};

export const APP_STORE_SDK = 27;

export const checkSdk = (info: Record<string, unknown>, id: string): string => {
  const sdk = /^iphoneos(\d+)\.\d+$/.exec(String(info.DTSDKName));
  if (
    info.DTPlatformName !== "iphoneos" ||
    sdk === null ||
    Number(sdk[1]) < APP_STORE_SDK ||
    !String(info.DTPlatformVersion).startsWith(`${sdk[1]}.`)
  ) {
    throw new Error(
      `${id} was built with ${info.DTSDKName} (${info.DTPlatformVersion}), and App Store Connect takes only apps built with the iOS ${APP_STORE_SDK} SDK or later`,
    );
  }
  return String(info.DTSDKName);
};

export const checkPrivacyManifest = (manifest: Record<string, unknown>) => {
  if (manifest.NSPrivacyTracking !== false)
    throw new Error("The privacy manifest must declare no tracking");
  const types = manifest.NSPrivacyAccessedAPITypes;
  const fileDates = Array.isArray(types)
    ? types.find(
        (entry) =>
          entry?.NSPrivacyAccessedAPIType ===
          "NSPrivacyAccessedAPICategoryFileTimestamp",
      )
    : undefined;
  if (
    !Array.isArray(fileDates?.NSPrivacyAccessedAPITypeReasons) ||
    !fileDates.NSPrivacyAccessedAPITypeReasons.includes("C617.1")
  )
    throw new Error(
      "The privacy manifest must give C617.1 for reading file dates",
    );
};

const plistJson = (path: string, what: string): Record<string, unknown> => {
  const read = Bun.spawnSync(["plutil", "-convert", "json", "-o", "-", path]);
  if (read.exitCode !== 0) throw new Error("Cannot read " + what);
  return JSON.parse(read.stdout.toString());
};

const validateBundle = (bundle: string, id: string, request: Request) => {
  if (!lstatSync(bundle).isDirectory())
    throw new Error("Missing device bundle " + id);
  const metadata = plistJson(join(bundle, "Info.plist"), "device metadata");
  if (id === appId) checkExportCompliance(metadata);
  console.error(`${id}: ${checkSdk(metadata, id)}`);
  checkPrivacyManifest(
    plistJson(join(bundle, PRIVACY_MANIFEST), "the privacy manifest of " + id),
  );
  const executable = join(bundle, checkDeviceInfo(metadata, id, request));
  if (!lstatSync(executable).isFile())
    throw new Error("Invalid executable " + id);
  const binary = Bun.spawnSync(["xcrun", "vtool", "-show-build", executable]);
  if (
    binary.exitCode !== 0 ||
    !/platform\s+IOS\s/.test(binary.stdout.toString())
  )
    throw new Error("Not an iOS device binary: " + id);
  const arch = Bun.spawnSync(["xcrun", "lipo", "-archs", executable]);
  if (arch.exitCode !== 0 || arch.stdout.toString().trim() !== "arm64")
    throw new Error("Expected only arm64: " + id);
  const signature = Bun.spawnSync(["codesign", "-d", bundle], {
    env: { ...process.env, LC_ALL: "C" },
  });
  if (
    existsSync(join(bundle, "embedded.mobileprovision")) ||
    existsSync(join(bundle, "_CodeSignature")) ||
    signature.exitCode === 0 ||
    !signature.stderr.toString().includes("not signed at all")
  )
    throw new Error("Expected unsigned bundle " + id);
};

const validate = (app: string, request: Request) => {
  validateBundle(app, appId, request);
  for (const target of EXTENSIONS)
    validateBundle(
      join(app, "PlugIns", target + ".appex"),
      extensionIdOf(surfaceIds(appId), target),
      request,
    );
};

const build = async (version: Request) => {
  const repo = process.cwd();
  const world = realWorld();
  const generator = Bun.which("xcodegen");
  if (!generator) throw new Error("xcodegen is required");
  const prepared = await preparedProject(
    world,
    { repo, node: Bun.which("node"), pageBuiltBy: "Build the page first" },
    { kind: "none" },
    {
      kind: "on",
      push: "production",
      signing: { kind: "unsigned" },
      version,
    },
  );
  if (prepared.kind === "refused") throw new Error(prepared.why);
  if (prepared.conf.identifier !== appId)
    throw new Error("Unexpected app identifier");
  const generated = await regenerated(world, generator, repo, prepared.env);
  if (!succeeded(generated)) throw new Error(outputWords(generated));
  const output = join(repo, GENERATED, "build", "tend-window_iOS.xcarchive");
  rmSync(output, { recursive: true, force: true });
  const config = JSON.stringify({
    version: version.short,
    bundle: { iOS: { bundleVersion: version.build } },
  });
  const built = await prepared.run([
    "ios",
    "build",
    "--target",
    "aarch64",
    "--ci",
    "--no-sign",
    "--archive-only",
    "--config",
    config,
  ]);
  if (!succeeded(built)) throw new Error(outputWords(built));
  const app = join(output, "Products/Applications/Tend.app");
  validate(app, version);
  return app;
};

if (import.meta.main) {
  const version = requestOf(
    process.env.VERSION ?? "",
    process.env.BUILD_NUMBER ?? "",
    VERSION_PIN,
  );
  if (process.argv[2] === "verify" && process.argv[3])
    validate(process.argv[3], version);
  else if (process.argv[2] === "build") console.log(await build(version));
  else throw new Error("Expected build or verify APP");
}
