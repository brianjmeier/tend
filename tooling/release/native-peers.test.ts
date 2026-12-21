import { expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { untarGz } from "../../apps/pack/src/archive";
import { BuildId } from "../../packages/protocol/src/index";
import { readShips } from "../../apps/daemon/src/machines/placer";
import { nativePeers } from "./native-peers";

const build = BuildId.spelled("0.0.20+123456789abc");
const from = "https://example.com/releases/download/v0.0.20";

test("all three desktop manifests pin identical peer downloads, each made from its own final executable pair and code", async () => {
  const temp = await mkdtemp(join(tmpdir(), "tend-peers-"));
  const app = join(temp, "Tend.app");
  const layouts = [
    ["macos-arm64", app + "/Contents/MacOS", app + "/Contents/Resources"],
    ...["linux-arm64", "linux-x64"].map(
      (system) =>
        [
          system,
          `${temp}/${system}/native/Tend/bin`,
          `${temp}/${system}/native/Tend/share/tend`,
        ] as const,
    ),
  ] as const;
  try {
    for (const [system, bin, share] of layouts) {
      await mkdir(bin, { recursive: true });
      await mkdir(share + "/code/roles", { recursive: true });
      await mkdir(share + "/ships", { recursive: true });
      for (const program of ["tend-daemon", "tend-runtime"])
        await writeFile(`${bin}/${program}`, `${system}/${program}`, {
          mode: 0o755,
        });
      await writeFile(share + "/code/roles/a.ts", system);
      await writeFile(
        share + "/ships/manifest.json",
        JSON.stringify({
          build,
          from,
          nativePeers: true,
          files: [],
          archives: [
            {
              system,
              path: system + ".tar.gz",
              bytes: 1,
              sha256: "0".repeat(64),
            },
          ],
        }),
      );
    }
    await nativePeers(app, temp, build);
    const manifests = await Promise.all(
      layouts.map(async ([, , share]) =>
        readFile(share + "/ships/manifest.json", "utf8"),
      ),
    );
    expect(new Set(manifests).size).toBe(1);
    const read = readShips("/ships", Buffer.from(manifests[0]!), build);
    if (read.kind === "refused") throw new Error(read.why);
    expect(read.ships.from).toBe(from);
    expect(read.ships.nativePeers).toBe(true);
    expect(read.ships.archives.map((a) => a.system).sort()).toEqual([
      "linux-arm64",
      "linux-x64",
      "macos-arm64",
    ]);
    for (const { system, path, bytes, sha256 } of read.ships.archives) {
      const file = join(temp, path);
      const archive = await readFile(file);
      expect(archive.length).toBe(bytes);
      expect(new Bun.CryptoHasher("sha256").update(archive).digest("hex")).toBe(
        sha256,
      );
      expect(
        untarGz(archive).map((f) => [
          f.path,
          new TextDecoder().decode(f.bytes),
        ]),
      ).toEqual([
        ["tend-daemon", system + "/tend-daemon"],
        ["tend-runtime", system + "/tend-runtime"],
        ["code/roles/a.ts", system],
      ]);
      const listing = Bun.spawnSync(["tar", "-tvzf", file]);
      expect(listing.exitCode).toBe(0);
      expect(
        listing.stdout
          .toString()
          .split("\n")
          .filter((line) => line.startsWith("-rwxr-xr-x")).length,
      ).toBe(2);
    }
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});
