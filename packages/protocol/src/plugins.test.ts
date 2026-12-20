import { describe, expect, test } from "bun:test";

import { decodeWith } from "./decode";
import {
  pluginSheet,
  pluginsLockOf,
  pluginManifestOf,
  writtenForWords,
} from "./plugins";

const MANIFEST = {
  name: "Reviewers",
  version: "1.2.0",
  writtenFor: 1,
  toolkits: ["reviewers"],
  roles: ["pull-reviewer"],
};

const COMMIT = "0123456789abcdef0123456789abcdef01234567";

const HASH = "ab".repeat(32);

const FROM_GIT = {
  name: "Reviewers",
  version: "1.2.0",
  writtenFor: 1,
  source: {
    kind: "git",
    address: "https://example.com/someone/garden-tools.git",
    revision: COMMIT,
    folder: "plugins/reviewers",
  },
  toolkits: ["reviewers"],
  roles: ["pull-reviewer"],
  files: ["toolkits/reviewers/index.ts", "roles/pull-reviewer.ts"],
  sha256: HASH,
};

const FROM_FOLDER = {
  name: "Lamps",
  version: "0.1.0",
  writtenFor: 2,
  source: { kind: "folder", path: "/Users/someone/lamps" },
  toolkits: ["lamp"],
  roles: [],
  files: ["toolkits/lamp.ts"],
  sha256: HASH,
};

const text = (value: unknown): string => JSON.stringify(value);

const why = (read: { readonly kind: string; readonly why?: string }): string =>
  read.kind === "refused" ? read.why! : "decoded";

describe("a plugin's plugin.json", () => {
  test("decodes its name, version, the interface number it is written for and the ids it holds", () => {
    expect(pluginManifestOf(text(MANIFEST))).toEqual({
      kind: "decoded",
      value: MANIFEST,
    } as never);
  });

  test("a malformed one is refused in words saying what is wrong", () => {
    const { writtenFor: _, ...unnumbered } = MANIFEST;
    expect([
      why(pluginManifestOf("{ name: Reviewers")),
      why(pluginManifestOf(text(unnumbered))),
      why(pluginManifestOf(text({ ...MANIFEST, writtenFor: 0 }))),
      why(pluginManifestOf(text({ ...MANIFEST, toolkits: [], roles: [] }))),
      why(
        pluginManifestOf(
          text({ ...MANIFEST, toolkits: ["reviewers", "reviewers"] }),
        ),
      ),
      why(pluginManifestOf(text({ ...MANIFEST, version: "" }))),
    ]).toEqual([
      'plugin.json is not JSON: write it as one JSON object, as {"name": "Reviewers", "version": "1.0.0", "writtenFor": 1, "toolkits": ["reviewers"], "roles": []}',
      'plugin.json is missing "writtenFor"',
      "plugin.json.writtenFor: must be the version of Tend's toolkit interface the plugin is written for, a whole number from 1",
      "plugin.json holds no toolkit and no role: name the ids it brings under toolkits and roles",
      "plugin.json names reviewers twice",
      "plugin.json.version must be a non-empty string",
    ]);
  });
});

describe("your folder's plugins.lock", () => {
  test("decodes a line for each plugin placed, from a git address at a revision or from a folder on this machine", () => {
    const lock = { plugins: [FROM_GIT, FROM_FOLDER] };
    expect([
      pluginsLockOf(text(lock)),
      pluginsLockOf(text({ plugins: [] })),
    ]).toEqual([
      { kind: "decoded", value: lock },
      { kind: "decoded", value: { plugins: [] } },
    ] as never);
  });

  test("a malformed one is refused in words saying what is wrong", () => {
    const line = (changed: Readonly<Record<string, unknown>>) =>
      text({ plugins: [{ ...FROM_GIT, ...changed }] });
    expect([
      why(pluginsLockOf("plugins = []")),
      why(
        pluginsLockOf(
          line({ source: { kind: "archive", path: "/tmp/reviewers.tgz" } }),
        ),
      ),
      why(
        pluginsLockOf(
          line({ source: { ...FROM_GIT.source, revision: "main" } }),
        ),
      ),
      why(
        pluginsLockOf(
          line({ source: { ...FROM_GIT.source, folder: "../elsewhere" } }),
        ),
      ),
      why(
        pluginsLockOf(
          line({ files: ["toolkits/reviewers/index.ts", "../.ssh/config"] }),
        ),
      ),
      why(pluginsLockOf(line({ files: [] }))),
      why(pluginsLockOf(line({ sha256: "abc" }))),
      why(pluginsLockOf(line({ writtenFor: 0 }))),
      why(
        pluginsLockOf(
          text({
            plugins: [
              FROM_GIT,
              {
                ...FROM_FOLDER,
                name: "Reviewers",
                files: ["toolkits/lamp.ts"],
              },
            ],
          }),
        ),
      ),
      why(
        pluginsLockOf(
          text({
            plugins: [
              FROM_GIT,
              { ...FROM_FOLDER, files: ["roles/pull-reviewer.ts"] },
            ],
          }),
        ),
      ),
    ]).toEqual([
      'plugins.lock is not JSON: write it as one JSON object, as {"plugins": []}',
      "plugins.lock.plugins[0].source.kind is unknown",
      "plugins.lock.plugins[0].source.revision: must be a whole commit id, 40 or 64 hexadecimal characters, not a branch or a tag",
      "plugins.lock.plugins[0].source.folder: must be a path inside the repository, as plugins/reviewers, or . for its root",
      "plugins.lock.plugins[0].files[1]: must be a path inside toolkits/ or roles/ of your folder, as toolkits/reviewers/index.ts",
      "plugins.lock.plugins[0].files: must name at least one file the plugin placed",
      "plugins.lock.plugins[0].sha256: must be a sha256, 64 hexadecimal characters",
      "plugins.lock.plugins[0].writtenFor: must be the version of Tend's toolkit interface the plugin is written for, a whole number from 1",
      "plugins.lock names the plugin Reviewers twice",
      "plugins.lock places roles/pull-reviewer.ts for both Reviewers and Lamps",
    ]);
  });
});

describe("the version of Tend's toolkit interface a plugin is written for", () => {
  test("one written for this version or an older one is fine, and one written for a newer version is refused in words", () => {
    expect([
      writtenForWords(1, 1),
      writtenForWords(1, 2),
      writtenForWords(3, 2),
    ]).toEqual([
      null,
      null,
      "is written for version 3 of Tend's toolkit interface, and this Tend has version 2: update Tend to load it, or use a copy written for version 2",
    ]);
  });
});

describe("a plugin's sheet", () => {
  test("carries the press of its own kind, and a sheet carrying another kind's press is refused", () => {
    const remove = {
      kind: "remove",
      name: "Lamps",
      version: "0.1.0",
      files: ["toolkits/lamp.ts"],
      carried: [],
      changed: false,
    };
    const sheets = [
      { ...remove, press: { kind: "remove", name: "Lamps", sha256: HASH } },
      {
        ...remove,
        press: { kind: "install", source: FROM_FOLDER.source, sha256: HASH },
      },
    ];
    expect(sheets.map((sheet) => decodeWith(pluginSheet, sheet).kind)).toEqual([
      "decoded",
      "refused",
    ]);
  });
});
