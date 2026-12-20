import { describe, expect, test } from "bun:test";

import { fakeWorld, FAKE_START } from "../../../../packages/world/src/fake";
import { systemCryptography } from "../../../../packages/world/src/post-quantum";
import type { Files } from "../../../../packages/world/src/index";
import { linesKept, placedSha256 } from "./index";

const COMMIT = "0123456789abcdef0123456789abcdef01234567";

const write = (files: Files, path: string, text: string): Promise<void> =>
  files.writeAtomic(path, new TextEncoder().encode(text));

const hashingOf = (files: Files) => ({
  files,
  digest: systemCryptography.digest,
});

const PLACED = ["toolkits/reviewers/index.ts", "toolkits/reviewers/words.ts"];

const copied = async () => {
  const { files } = fakeWorld(FAKE_START);
  await write(
    files,
    "/mine/toolkits/reviewers/index.ts",
    "export default reviewers",
  );
  await write(
    files,
    "/mine/toolkits/reviewers/words.ts",
    "export const words = 1",
  );
  await write(files, "/mine/toolkits/lamp.ts", "export default lamp");
  const sha256 = await placedSha256(hashingOf(files), "/mine", PLACED);
  const fromGit = {
    name: "Reviewers",
    version: "0.1.0",
    writtenFor: 1,
    source: {
      kind: "git",
      address: "https://example.com/someone/garden-tools.git",
      revision: COMMIT,
      folder: "tests/own",
    },
    toolkits: ["reviewers"],
    roles: [],
    files: PLACED,
    sha256,
  };
  const fromFolder = {
    name: "Lamps",
    version: "1.0.0",
    writtenFor: 1,
    source: { kind: "folder", path: "/Users/someone/lamps" },
    toolkits: ["lamp"],
    roles: [],
    files: ["toolkits/lamp.ts"],
    sha256: await placedSha256(hashingOf(files), "/mine", ["toolkits/lamp.ts"]),
  };
  await write(
    files,
    "/mine/plugins.lock",
    JSON.stringify({ plugins: [fromGit, fromFolder] }),
  );
  return files;
};

describe("where each plugin in your folder came from", () => {
  test("a copied toolkit reads as from its source, as it was placed", async () => {
    const files = await copied();
    expect(await linesKept(hashingOf(files))("/mine")).toEqual([
      {
        name: "Reviewers",
        version: "0.1.0",
        from: "https://example.com/someone/garden-tools.git, its folder tests/own, at commit 0123456789",
        state: "as-placed",
      },
      {
        name: "Lamps",
        version: "1.0.0",
        from: "the folder /Users/someone/lamps",
        state: "as-placed",
      },
    ]);
  });

  test("an edited copy, and one with a file gone, read as changed by hand; the one beside them still as placed", async () => {
    const edited = await copied();
    await write(
      edited,
      "/mine/toolkits/reviewers/words.ts",
      "export const words = 2",
    );
    const gone = await copied();
    await gone.remove("/mine/toolkits/lamp.ts");
    expect([
      (await linesKept(hashingOf(edited))("/mine")).map((line) => line.state),
      (await linesKept(hashingOf(gone))("/mine")).map((line) => line.state),
    ]).toEqual([
      ["changed", "as-placed"],
      ["as-placed", "changed"],
    ]);
  });

  test("the hash of what was placed is a sha256 over each file's path and bytes, so a renamed file changes it", async () => {
    const files = await copied();
    const before = await placedSha256(hashingOf(files), "/mine", [
      "toolkits/lamp.ts",
    ]);
    await write(files, "/mine/toolkits/torch.ts", "export default lamp");
    expect([
      before?.length,
      (await placedSha256(hashingOf(files), "/mine", ["toolkits/torch.ts"])) ===
        before,
      await placedSha256(hashingOf(files), "/mine", ["toolkits/gone.ts"]),
    ]).toEqual([64, false, null]);
  });

  test("a folder with no plugins.lock, or one that does not read, holds no plugin line", async () => {
    const { files } = fakeWorld(FAKE_START);
    await write(files, "/mine/toolkits/lamp.ts", "export default lamp");
    const none = await linesKept(hashingOf(files))("/mine");
    await write(files, "/mine/plugins.lock", "{}");
    expect([none, await linesKept(hashingOf(files))("/mine")]).toEqual([
      [],
      [],
    ]);
  });

  test("polling the lines again reads no placed file whose size and time are unchanged, reads only the one that changed, and says it changed", async () => {
    const files = await copied();
    const read: string[] = [];
    const counted: Files = {
      ...files,
      read: (path) => (read.push(path), files.read(path)),
    };
    const poll = linesKept({
      files: counted,
      digest: systemCryptography.digest,
    });
    await poll("/mine");
    const first = read
      .splice(0)
      .filter((path) => path !== "/mine/plugins.lock");
    const again = await poll("/mine");
    const second = read
      .splice(0)
      .filter((path) => path !== "/mine/plugins.lock");
    await write(
      files,
      "/mine/toolkits/reviewers/words.ts",
      "export const words = 2",
    );
    const changed = await poll("/mine");
    const third = read
      .splice(0)
      .filter((path) => path !== "/mine/plugins.lock");
    expect([
      first.length,
      second,
      again.map((line) => line.state),
      third,
      changed.map((line) => line.state),
    ]).toEqual([
      3,
      [],
      ["as-placed", "as-placed"],
      ["/mine/toolkits/reviewers/words.ts"],
      ["changed", "as-placed"],
    ]);
  });
});
