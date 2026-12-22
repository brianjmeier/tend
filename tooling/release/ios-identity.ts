import { appendFileSync, copyFileSync } from "node:fs";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";

import { Failed, needed, onHostedRunner, runCheck } from "./gate";
import { identityInto } from "./keychain";
import { runInto, textOf } from "./program";

/** Give the iPhone build its distribution identity and App Store profiles, on a runner that is thrown away. */

const UUID =
  /^[A-Fa-f0-9]{8}-[A-Fa-f0-9]{4}-[A-Fa-f0-9]{4}-[A-Fa-f0-9]{4}-[A-Fa-f0-9]{12}$/;

const plistValue = (file: string, key: string) =>
  textOf(["plutil", "-extract", key, "raw", "-o", "-", file]);

if (import.meta.main)
  await runCheck("ios-identity", async (closers) => {
    process.umask(0o077);
    onHostedRunner();
    const temp = needed("RUNNER_TEMP");
    const runnerEnv = needed("GITHUB_ENV");
    const certificate = needed("IOS_CERTIFICATE");
    const password = needed("IOS_CERTIFICATE_PASSWORD");
    const app = needed("IOS_MOBILE_PROVISION");
    const team = needed("APPLE_DEVELOPMENT_TEAM");
    const hasExtensions =
      process.env["IOS_WIDGET_PROVISION"] || process.env["IOS_SHARE_PROVISION"];
    const extensions = hasExtensions
      ? [
          {
            name: "APPLE_WIDGET_PROVISIONING_PROFILE",
            profile: needed("IOS_WIDGET_PROVISION"),
            suffix: ".widget",
          },
          {
            name: "APPLE_SHARE_PROVISIONING_PROFILE",
            profile: needed("IOS_SHARE_PROVISION"),
            suffix: ".share",
          },
        ]
      : [];
    for (const secret of [
      ...["IOS_CERTIFICATE", "IOS_CERTIFICATE_PASSWORD"],
      ...["IOS_MOBILE_PROVISION", "IOS_WIDGET_PROVISION"],
      "IOS_SHARE_PROVISION",
    ])
      delete process.env[secret];

    const scratch = await mkdtemp(join(temp, "tend-ios."));
    const identity = join(scratch, "ios.p12");
    closers.push(() => rm(identity, { force: true }));
    await runInto(identity, ["base64", "-D"], { input: certificate });
    const id = await plistValue("native/shell/tauri.conf.json", "identifier");
    const profiles = join(
      needed("HOME"),
      "Library/Developer/Xcode/UserData/Provisioning Profiles",
    );
    await mkdir(profiles, { recursive: true });
    for (const { name, profile, suffix } of [
      { name: "APPLE_PROVISIONING_PROFILE", profile: app, suffix: "" },
      ...extensions,
    ]) {
      const file = join(scratch, `${name}.mobileprovision`);
      const plist = join(scratch, `${name}.plist`);
      await runInto(file, ["base64", "-D"], { input: profile });
      await runInto(plist, ["security", "cms", "-D", "-i", file]);
      const uuid = await plistValue(plist, "UUID");
      if (!UUID.test(uuid)) throw new Failed(`${name} has no UUID`);
      const bundle = await plistValue(
        plist,
        "Entitlements.application-identifier",
      );
      if (bundle !== `${team}.${id}${suffix}`)
        throw new Failed(`${name} is not for ${id}${suffix}`);
      const beta = await plistValue(plist, "Entitlements.beta-reports-active");
      if (beta !== "true")
        throw new Failed(`${name} is not an App Store profile`);
      copyFileSync(file, join(profiles, `${uuid}.mobileprovision`));
      appendFileSync(runnerEnv, `${name}=${uuid}\n`);
    }
    // The build that follows signs with this keychain, so it stays.
    await identityInto(join(scratch, "distribution.keychain-db"), {
      file: identity,
      password,
    });
  });
