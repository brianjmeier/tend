import { expect, test } from "bun:test";
import { testSigner } from "../../apps/channel/src/test-signer";
import { assemble, desktopPins } from "./desktop";
import { plan } from "./upgrade";

test("the desktop command can be imported without a checkout and validates each actual pin before assembly", () => {
  const pins = new Map([
    ["packages/world/src/install.ts", 'export const VERSION_PIN = "0.2.3"'],
    [
      "native/shell/Cargo.toml",
      '[package]\nname = "tend-window"\nversion = "0.2.3"',
    ],
    ["native/shell/Cargo.lock", 'name = "tend-window"\nversion = "0.2.2"'],
  ]);
  expect(() => desktopPins("0.2.3", (path) => pins.get(path)!)).toThrow(
    "Cargo.lock",
  );
  expect(() => desktopPins("0.2.3", () => "")).toThrow("install.ts");
});
test("assembly verifies every archive against the public key and the Mac's source digest", () => {
  const signer = testSigner();
  const sha = "a".repeat(40);
  const version = "0.2.3";
  const request = plan({
    tag: "v" + version,
    current: "0.2.2",
    baseline: "b".repeat(40),
    sha,
    onMain: true,
    pinned: Array(3).fill(version),
  });
  const macName = "Tend-0.2.3-macos-arm64.app.tar.gz";
  const assets = new Map<string, Uint8Array>();
  for (const name of [
    macName,
    "Tend-0.2.3-linux-x64.tar.gz",
    "Tend-0.2.3-linux-arm64.tar.gz",
  ]) {
    const bytes = Buffer.from(name);
    assets.set(name, bytes);
    assets.set(name + ".sig", Buffer.from(signer.signature(bytes)));
  }
  const build = "0.2.3+872.aaaaaaaa.abcdef123456";
  const mac = {
    version,
    notes: build,
    pub_date: "2026-12-13",
    commit: sha,
    platforms: {
      "darwin-aarch64": {
        url:
          "https://github.com/org/tend/releases/download/candidate-aaaaaaaa/" +
          macName,
        signature: assets.get(macName + ".sig")!.toString(),
      },
    },
  };
  const read = (name: string) => assets.get(name)!;
  const make = (digest: string, key: string) =>
    assemble(request, mac, "org/tend", key, read, () => digest);
  expect(Object.keys(make(build, signer.pubkey).platforms)).toHaveLength(3);
  expect(() => make(build, testSigner().pubkey)).toThrow("did not verify");
  expect(() => make("0.2.3+111111111111", signer.pubkey)).toThrow(
    "digests differ",
  );
  assets.set("Tend-0.2.3-linux-arm64.tar.gz", Buffer.from("changed"));
  expect(() => make(build, signer.pubkey)).toThrow("did not verify");
});
