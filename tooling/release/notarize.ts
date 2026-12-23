import { candidateIdOf } from "../../packages/protocol/src/candidate";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { Failed, needed, onHostedRunner, Refused, runCheck } from "./gate";
import { identityInto } from "./keychain";
import { run, runInto, textOf } from "./program";

/** Sign the tested Mac app with the Developer ID, have Apple notarize it, and staple the ticket. */

const BUILT = ".cache/tend/release/built.json";

const testedBuild = (): string => {
  const version = needed("VERSION");
  const source = needed("SOURCE");
  const repository = needed("DISTRIBUTION");
  const built = JSON.parse(readFileSync(BUILT, "utf8"));
  if (
    built.commit !== source ||
    built.version !== version ||
    built.repository !== repository ||
    typeof built.build !== "string" ||
    !built.build.startsWith(`${version}+`) ||
    candidateIdOf(built.build)?.commit !== source.slice(0, 8)
  )
    throw new Refused(`${BUILT} is not the build of this release`);
  return built.build;
};

if (import.meta.main)
  await runCheck("notarize", async (closers) => {
    process.umask(0o077);
    onHostedRunner();
    const certificate = needed("APPLE_CERTIFICATE");
    const password = needed("APPLE_CERTIFICATE_PASSWORD");
    const signer = needed("APPLE_SIGNING_IDENTITY");
    const issuer = needed("APPLE_API_ISSUER");
    const privateKey = needed("APPLE_API_PRIVATE_KEY");
    const keyId = needed("APPLE_API_KEY_ID");
    const temp = needed("RUNNER_TEMP");
    for (const secret of [
      "APPLE_CERTIFICATE",
      "APPLE_CERTIFICATE_PASSWORD",
      "APPLE_API_PRIVATE_KEY",
    ])
      delete process.env[secret];
    const team = /^Developer ID Application: .*\(([A-Z0-9]{10})\)$/.exec(
      signer,
    )?.[1];
    if (team === undefined)
      throw new Refused(
        "APPLE_SIGNING_IDENTITY is not a Developer ID Application identity",
      );
    if (!/^[A-Z0-9]+$/.test(keyId))
      throw new Refused("APPLE_API_KEY_ID is not a key ID");
    const app = join(
      process.cwd(),
      ".cache/tend/build",
      testedBuild(),
      "Tend.app",
    );
    if (realpathSync(app) !== app)
      throw new Refused(`${app} is reached through a link`);

    const scratch = await mkdtemp(join(temp, "tend-sign."));
    const keychain = join(scratch, "sign.keychain-db");
    const identity = join(scratch, "identity.p12");
    const key = join(scratch, `AuthKey_${keyId}.p8`);
    closers.push(
      () => rm(key, { force: true }),
      () => rm(identity, { force: true }),
      async () => {
        if (existsSync(keychain))
          await run(["security", "delete-keychain", keychain]);
      },
    );
    await runInto(identity, ["base64", "-D"], { input: certificate });
    await writeFile(key, `${privateKey}\n`, { mode: 0o600 });
    await identityInto(keychain, { file: identity, password });
    const identities = await textOf([
      ...["security", "find-identity", "-v", "-p", "codesigning", keychain],
    ]);
    if (!identities.includes(`"${signer}"`))
      throw new Failed(
        "APPLE_SIGNING_IDENTITY is not a valid code signing identity in the imported certificate; check that APPLE_CERTIFICATE contains its private key and matching certificate chain.",
      );

    const sign = (...rest: string[]) =>
      run([
        ...["codesign", "--force", "--options", "runtime", "--timestamp"],
        ...["--keychain", keychain, "--sign", signer, ...rest],
      ]);
    const program = (name: string) => join(app, "Contents/MacOS", name);
    for (const [name, entitlements] of [
      ["tend-daemon", "daemon.plist"],
      ["tend-runtime", "daemon.plist"],
      ["tend-computer", "computer.plist"],
    ] as const)
      await sign(
        ...["--entitlements", `tooling/release/${entitlements}`, program(name)],
      );
    // It is another maker's program, signed again so the app holds one team's code. It needs no entitlement.
    await sign(program("cua-driver"));
    await run(["bun", "tooling/release/native-peers.ts", app]);
    // macOS files the daemon's privacy grants under Tend.app and checks the daemon against the app's requirement.
    await sign(
      "--requirements",
      `=designated => (identifier "dev.tend.window" or identifier "tend-daemon") and anchor apple generic and certificate 1[field.1.2.840.113635.100.6.2.6] and certificate leaf[field.1.2.840.113635.100.6.1.13] and certificate leaf[subject.OU] = "${team}"`,
      app,
    );
    await run(["codesign", "--verify", "--strict", "--deep", app]);
    const granted = /^designated => (.+)$/m.exec(
      await textOf(["codesign", "--display", "--requirements", "-", app]),
    )?.[1];
    if (granted === undefined)
      throw new Failed("the signed app names no requirement of its own");
    await run([
      ...["codesign", "--verify", `--test-requirement==${granted}`],
      program("tend-daemon"),
    ]);

    const submission = join(scratch, "submission.zip");
    const answer = join(scratch, "submission.json");
    await run(["ditto", "-c", "-k", "--keepParent", app, submission]);
    await runInto(answer, [
      ...["xcrun", "notarytool", "submit", submission, "--key", key],
      ...["--key-id", keyId, "--issuer", issuer],
      ...["--wait", "--timeout", "30m", "--output-format", "json"],
    ]);
    const { status } = JSON.parse(readFileSync(answer, "utf8"));
    if (status !== "Accepted")
      throw new Failed(`Apple answered ${status} instead of Accepted`);
    await run(["xcrun", "stapler", "staple", app]);
    await run(["xcrun", "stapler", "validate", app]);
    await run(["spctl", "--assess", "--type", "execute", app]);
  });
