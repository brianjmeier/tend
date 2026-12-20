import { afterAll, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { realWorld } from "../../../../packages/world/src/real";
import { ownPacked } from "./own";

const folders: string[] = [];

afterAll(async () => {
  await Promise.all(
    folders.map((folder) => rm(folder, { recursive: true, force: true })),
  );
});

const namesIn = async (archive: Uint8Array): Promise<readonly string[]> => {
  const listing = Bun.spawn(["tar", "-tzf", "-"], {
    stdin: archive,
    stdout: "pipe",
    stderr: "pipe",
  });
  return (await new Response(listing.stdout).text())
    .split("\n")
    .filter((name) => name !== "")
    .sort();
};

describe("your folder handed to another machine", () => {
  test("holds your tsconfig.json as any file, and nothing of .tend, this machine's own part", async () => {
    const root = await mkdtemp(join(tmpdir(), "tend-own-packed-"));
    folders.push(root);
    const own = join(root, "own");
    await mkdir(join(own, "toolkits"), { recursive: true });
    await mkdir(join(own, ".tend"), { recursive: true });
    await writeFile(join(own, "toolkits/lamp.ts"), "export default 1\n");
    await writeFile(
      join(own, "tsconfig.json"),
      '{ "extends": "./.tend/sdk/tsconfig.json" }\n',
    );
    await writeFile(join(own, ".tend/.gitignore"), "*\n");
    await symlink(root, join(own, ".tend/sdk"));
    const packed = await ownPacked(realWorld(), () => [own])(
      new AbortController().signal,
    );
    if (packed.kind !== "packed")
      throw new Error(`the folder was not packed: ${JSON.stringify(packed)}`);
    expect([
      (await namesIn(packed.bytes)).filter((name) => !name.endsWith("/")),
      packed.left,
    ]).toEqual([["./toolkits/lamp.ts", "./tsconfig.json"], []]);
  });
});
