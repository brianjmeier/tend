import { afterAll, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { SettingId } from "../../../../packages/protocol/src/index";
import { realWorld } from "../../../../packages/world/src/real";
import { secretStoreContract } from "./contract";
import { fileSecretStore } from "./real";

const folders: string[] = [];

afterAll(async () => {
  await Promise.all(
    folders.map((folder) => rm(folder, { recursive: true, force: true })),
  );
});

const scratch = async (): Promise<string> => {
  const folder = await mkdtemp(join(tmpdir(), "tend-secrets-"));
  folders.push(folder);
  return folder;
};

describe("the secret store on disk", () => {
  secretStoreContract("on disk", async () =>
    fileSecretStore(realWorld().files, `${await scratch()}/secrets`),
  );

  test("keeps each secret in its own file, named by the hex of its id, that only its owner reads", async () => {
    const folder = `${await scratch()}/secrets`;
    const store = fileSecretStore(realWorld().files, folder);
    await store.keep(SettingId.spelled("hours.token"), "s3cret-text");
    const [name] = await readdir(folder);
    const mode = (await stat(join(folder, name!))).mode & 0o777;
    expect([name, mode]).toEqual([
      Buffer.from("hours.token").toString("hex"),
      0o600,
    ]);
  });

  test("a draft left by a write that never finished is removed when the store is first used, and with its secret when that secret is removed", async () => {
    const folder = `${await scratch()}/secrets`;
    const id = SettingId.spelled("hours.token");
    const hex = Buffer.from("hours.token").toString("hex");
    await mkdir(folder, { recursive: true });
    await writeFile(join(folder, `.${hex}.41.1.tmp`), "left-test-value");
    const store = fileSecretStore(realWorld().files, folder);
    await store.read(id);
    const afterOpen = await readdir(folder);
    await store.keep(id, "kept");
    await writeFile(join(folder, `.${hex}.41.2.tmp`), "left-again-test-value");
    await store.remove(id);
    expect([afterOpen, await readdir(folder)]).toEqual([[], []]);
  });

  test("a store leaves what another part of Tend is writing in the folder", async () => {
    const folder = `${await scratch()}/secrets`;
    await mkdir(folder, { recursive: true });
    await writeFile(join(folder, ".run-1.env.41.1.tmp"), "ONE=1\n");
    await fileSecretStore(realWorld().files, folder).read(
      SettingId.spelled("hours.token"),
    );
    expect(await readdir(folder)).toEqual([".run-1.env.41.1.tmp"]);
  });

  test("a store opened again on the folder reads what the first kept", async () => {
    const folder = `${await scratch()}/secrets`;
    await fileSecretStore(realWorld().files, folder).keep(
      SettingId.spelled("hours.token"),
      "kept",
    );
    expect(
      await fileSecretStore(realWorld().files, folder).read(
        SettingId.spelled("hours.token"),
      ),
    ).toBe("kept");
  });
});
