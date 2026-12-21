import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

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

if (import.meta.main) {
  const [app, temp, id] = process.argv.slice(2);
  if (!app || !temp || !id)
    throw new Error("Expected the Mac app, runner folder and build");
  const build = BuildId.parse(id);
  if (build.kind === "refused") throw new Error(build.refusal.text);
  await nativePeers(app, temp, build.id);
}
