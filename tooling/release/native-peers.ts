import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { $ } from "bun";

import { packedHere, readShips } from "../../apps/daemon/src/machines/placer";
import {
  archiveName,
  MANIFEST,
  PROGRAM,
  RUNTIME,
  TARGETS,
  type Archive,
} from "../../apps/pack/src/index";
import { BuildId } from "../../packages/protocol/src/index";
import { realWorld } from "../../packages/world/src/real";
import { needed, Refused, runCheck } from "./gate";

// AOT is host-only. At signing time we have the tested app from each
// architecture, including the Mac executables with their final signatures.
export const nativePeers = async (
  app: string,
  temp: string,
  build: BuildId,
) => {
  const files = realWorld().files;
  const archives: Archive[] = [];
  const manifests: string[] = [];
  let from: string | null = null;
  for (const { folder: system } of TARGETS) {
    const mac = system === "macos-arm64";
    const base = mac
      ? join(app, "Contents")
      : join(temp, system, "native", "Tend");
    const bin = join(base, mac ? "MacOS" : "bin");
    const share = join(base, mac ? "Resources" : "share/tend");
    const folder = join(share, "ships");
    const path = join(folder, MANIFEST);
    const read = readShips(folder, await readFile(path), build);
    if (read.kind === "refused") throw new Error(read.why);
    const ships = read.ships;
    if (
      !ships.nativePeers ||
      !ships.from ||
      (from !== null && from !== ships.from)
    )
      throw new Error(`Expected the same native peer release in ${path}`);
    from = ships.from;
    manifests.push(path);
    const { bytes, sha256 } = await packedHere(
      files,
      join(bin, PROGRAM),
      join(share, "code"),
      join(bin, RUNTIME),
    );
    const name = archiveName(system);
    await writeFile(join(temp, name), bytes, { flag: "wx" });
    archives.push({ system, path: name, bytes: bytes.length, sha256 });
  }
  const manifest =
    JSON.stringify(
      { build, files: [], from, nativePeers: true, archives },
      null,
      2,
    ) + "\n";
  for (const path of manifests) await writeFile(path, manifest);
};

/** Runs once the Mac's own programs have their final signatures, and before its app is sealed. */
if (import.meta.main)
  await runCheck("native-peers", async () => {
    const [app, ...rest] = process.argv.slice(2);
    if (!app || rest.length > 0)
      throw new Refused(
        "usage: bun tooling/release/native-peers.ts <Tend.app>",
      );
    const temp = needed("RUNNER_TEMP");
    const { build: id } = await Bun.file(
      ".cache/tend/release/built.json",
    ).json();
    const build = BuildId.parse(id);
    if (build.kind === "refused") throw new Refused(build.refusal.text);
    const linux = ["linux-x64", "linux-arm64"].map((target) =>
      join(temp, target),
    );
    for (const folder of linux) {
      const native = join(folder, "native");
      await mkdir(native);
      await $`tar -xzf ${join(folder, "new/update.tar.gz")} -C ${native}`;
      await $`diff -qr ${join(folder, "new/Tend")} ${join(native, "Tend")}`;
    }
    await nativePeers(app, temp, build.id);
    for (const folder of linux) {
      const native = join(folder, "native");
      await $`tar -czf ${join(native, "update.tar.gz")} -C ${native} Tend`.env({
        ...process.env,
        COPYFILE_DISABLE: "1",
      });
    }
  });
