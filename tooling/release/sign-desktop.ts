import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { Failed, hashOf, isFull, needed, Refused, runCheck } from "./gate";
import { run } from "./program";

/** Sign every desktop archive with the updater key, then list and sum what the release holds. */

const signerOf = (mode: string): readonly [string, string] => {
  if (mode === "signed") return ["sign", needed("APPLE_SIGNING_IDENTITY")];
  if (mode === "unsigned") return ["sign-adhoc", "adhoc"];
  throw new Refused("APPLE_MODE must be signed or unsigned");
};

/** The names `shasum latest.json ./*.tar.gz ./*.sig` would list. */
const releaseFiles = (folder: string): string[] => {
  const names = readdirSync(folder).sort();
  return [
    "latest.json",
    ...[".tar.gz", ".sig"].flatMap((end) => {
      const found = names.filter((name) => name.endsWith(end));
      if (found.length === 0) throw new Failed(`${folder} holds no *${end}`);
      return found.map((name) => `./${name}`);
    }),
  ];
};

if (import.meta.main)
  await runCheck("sign-desktop", async () => {
    const version = needed("VERSION");
    const distribution = needed("DISTRIBUTION");
    const source = needed("SOURCE");
    const temp = needed("RUNNER_TEMP");
    const [stage, expected] = signerOf(needed("APPLE_MODE"));
    const out = `.cache/tend/release/v${version}`;
    await run([
      ...["bun", "apps/channel/src/release-main.ts"],
      ...[stage, distribution, source, version],
    ]);
    const signed = JSON.parse(
      readFileSync(".cache/tend/release/signed.json", "utf8"),
    );
    if (signed.signedBy !== expected)
      throw new Failed(`the Mac app is not signed by ${expected}`);
    for (const target of ["linux-x64", "linux-arm64"]) {
      const asset = join(out, `Tend-${version}-${target}.tar.gz`);
      await run(["mv", join(temp, target, "native/update.tar.gz"), asset]);
      if (!isFull(asset)) throw new Failed(`${asset} is not an archive`);
      await run([
        ...["bun", "node_modules/.bin/tauri", "signer", "sign", asset],
      ]);
    }
    for (const target of ["macos-arm64", "linux-x64", "linux-arm64"]) {
      const peer = join(temp, `${target}.tar.gz`);
      if (!isFull(peer)) throw new Failed(`${peer} is not an archive`);
      await run(["mv", peer, join(out, `${target}.tar.gz`)]);
    }
    delete process.env["TAURI_SIGNING_PRIVATE_KEY"];
    delete process.env["TAURI_SIGNING_PRIVATE_KEY_PASSWORD"];
    await run(["bun", "tooling/release/desktop.ts", "assemble", out]);
    writeFileSync(
      join(out, "SHA256SUMS"),
      releaseFiles(out)
        .map((name) => `${hashOf(join(out, name))}  ${name}\n`)
        .join(""),
    );
  });
