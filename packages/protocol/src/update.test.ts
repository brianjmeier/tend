import { describe, expect, test } from "bun:test";

import { decodeWith } from "./decode";
import { versionOfBuild } from "./candidate";
import { BuildId, buildOf, newerBuild } from "./health";
import {
  HOLD_PATHS,
  HOLD_TYPE,
  updateLineOf,
  updateLineText,
  manifestOf,
  notesBuild,
  notesOf,
  POKE_PATH,
  POKE_SOCKET,
  pokeHeard,
  updateManifest,
  type UpdateLine,
  type UpdateManifest,
} from "./update";

const named = (text: string): BuildId => BuildId.spelled(text);

describe("a build's name is its version and its source digest (from packages/protocol/src/wire-vocabulary.ts)", () => {
  test("is <version>+<digest>, and its version is the part before the plus", () => {
    expect(buildOf("0.1.4", "0123456789ab")).toBe(named("0.1.4+0123456789ab"));
    expect(versionOfBuild(named("0.1.4+0123456789ab"))).toBe("0.1.4");
    expect(versionOfBuild(named("0.1.4"))).toBe("0.1.4");
  });

  test("a build is newer only by its version, never by its digest (from native/tend-shell/src/desktop/updater.rs)", () => {
    expect(
      newerBuild(named("0.1.5+aaaaaaaaaaaa"), named("0.1.4+ffffffffffff")),
    ).toBe(true);
    expect(
      newerBuild(named("0.1.4+ffffffffffff"), named("0.1.4+aaaaaaaaaaaa")),
    ).toBe(false);
    expect(
      newerBuild(named("0.1.4+aaaaaaaaaaaa"), named("0.1.5+aaaaaaaaaaaa")),
    ).toBe(false);
    expect(
      newerBuild(named("0.1.10+aaaaaaaaaaaa"), named("0.1.9+aaaaaaaaaaaa")),
    ).toBe(true);
    expect(
      newerBuild(named("0.2.0+aaaaaaaaaaaa"), named("0.1.99+aaaaaaaaaaaa")),
    ).toBe(true);
    expect(
      newerBuild(
        named("1.0.0+aaaaaaaaaaaa"),
        named("1.0.0-alpha.3+aaaaaaaaaaaa"),
      ),
    ).toBe(true);
    expect(
      newerBuild(
        named("1.0.0-alpha.10+aaaaaaaaaaaa"),
        named("1.0.0-alpha.9+aaaaaaaaaaaa"),
      ),
    ).toBe(true);
  });

  test("a build whose version is not a version is newer than nothing and nothing is newer than it", () => {
    expect(
      newerBuild(named("compose-test.1"), named("0.1.4+aaaaaaaaaaaa")),
    ).toBe(false);
    expect(
      newerBuild(named("0.1.4+aaaaaaaaaaaa"), named("compose-test.1")),
    ).toBe(false);
  });
});

describe("the hold's lines (from native/tend-shell/src/desktop/update_hold.rs)", () => {
  const lines: readonly (readonly [UpdateLine, string])[] = [
    [
      { kind: "waiting", tendies: 1, linked: 2, placing: "devbox" },
      "waiting 1 2 devbox",
    ],
    [
      { kind: "waiting", tendies: 0, linked: 0, placing: null },
      "waiting 0 0 none",
    ],
    [{ kind: "placing", machine: "devbox" }, "waiting for devbox's deploy"],
    [
      { kind: "ready", lease: "00000000-0000-4000-8000-00000000000a" },
      "ready 00000000-0000-4000-8000-00000000000a",
    ],
  ];

  test("are written in the old words and read back", () => {
    expect(lines.map(([line]) => updateLineText(line))).toEqual(
      lines.map(([, text]) => text),
    );
    expect(lines.map(([, text]) => updateLineOf(text))).toEqual(
      lines.map(([line]) => line),
    );
  });

  test("a line in no shape reads as nothing", () => {
    expect(
      ["", "waiting", "waiting x 0 none", "ready", "ready a b", "hello"].map(
        updateLineOf,
      ),
    ).toEqual([null, null, null, null, null, null]);
  });

  test("are served at the old paths in the old type", () => {
    expect(HOLD_PATHS).toEqual({
      whenIdle: "/v1/update/hold-when-idle",
      forced: "/v1/update/force-hold",
      now: "/v1/update/hold",
    });
    expect(HOLD_TYPE).toBe("application/x-tend-update-hold");
  });
});

describe("the manifest on the channel (from tooling/release/local-channel.ts)", () => {
  const manifest: UpdateManifest = {
    version: "0.1.4",
    notes: "0.1.4+0123456789ab",
    pub_date: "2026-11-19T13:00:00.000Z",
    commit: "b0117c0ffee1b0117c0ffee1b0117c0ffee1b011",
    platforms: {
      "darwin-aarch64": {
        url: "http://127.0.0.1:5197/Tend-0.1.4-macos-arm64.app.tar.gz",
        signature: "c2ln",
      },
    },
  };

  test("reads in the old shape, and nothing else", () => {
    expect(
      decodeWith(updateManifest, JSON.parse(JSON.stringify(manifest))),
    ).toEqual({ kind: "decoded", value: manifest });
    expect(
      manifestOf(new TextEncoder().encode(JSON.stringify(manifest))),
    ).toEqual(manifest);
    expect(manifestOf(new TextEncoder().encode('{"version":'))).toBeNull();
    expect(
      manifestOf(
        new TextEncoder().encode(
          JSON.stringify({ ...manifest, platforms: {} }),
        ),
      ),
    ).toBeNull();
  });

  test("the public channel carries both Linux architectures and the Mac together", () => {
    const linux = { url: "https://example.org/tend.tar.gz", signature: "c2ln" };
    const partial = { ...manifest.platforms, "linux-aarch64": linux };
    const full = {
      ...manifest,
      platforms: { ...partial, "linux-x86_64": linux },
    };
    expect(decodeWith(updateManifest, full)).toEqual({
      kind: "decoded",
      value: full,
    });
    expect(
      decodeWith(updateManifest, { ...manifest, platforms: partial }).kind,
    ).toBe("refused");
  });

  test("its notes hold the build's name, with untested after it when no tests ran", () => {
    expect(notesOf(named("0.1.4+0123456789ab"), "tested")).toBe(
      "0.1.4+0123456789ab",
    );
    expect(notesOf(named("0.1.4+0123456789ab"), "untested")).toBe(
      "0.1.4+0123456789ab untested",
    );
    expect(notesBuild("0.1.4+0123456789ab untested")).toEqual({
      build: named("0.1.4+0123456789ab"),
      tests: "untested",
    });
    expect(notesBuild("0.1.4+0123456789ab")).toEqual({
      build: named("0.1.4+0123456789ab"),
      tests: "tested",
    });
    expect(notesBuild("0.1.4+0123456789ab maybe")).toBeNull();
  });
});

describe("the poke (from tooling/release/local-channel.ts)", () => {
  test("is a POST to /native/update-check on update-check.sock, and its answer says what the window did", () => {
    expect([POKE_SOCKET, POKE_PATH]).toEqual([
      "update-check.sock",
      "/native/update-check",
    ]);
    expect([202, 503, 404, null].map(pokeHeard)).toEqual([
      "checking",
      "already-checking",
      "not-asked",
      "not-running",
    ]);
  });
});
