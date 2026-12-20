import { expect, test } from "bun:test";

import { SettingId } from "../../../../packages/protocol/src/index";
import type { SecretStore } from "./index";

const TOKEN = SettingId.spelled("hours.token");
const OTHER = SettingId.spelled("hours.other");

export const secretStoreContract = (
  name: string,
  open: () => Promise<SecretStore>,
): void => {
  test(`${name}: a kept secret reads back, and only under its own id`, async () => {
    const store = await open();
    expect(await store.read(TOKEN)).toBeNull();
    await store.keep(TOKEN, "first");
    await store.keep(TOKEN, "second");
    expect(await store.read(TOKEN)).toBe("second");
    expect(await store.read(OTHER)).toBeNull();
  });

  test(`${name}: a removed secret reads as none, and removing one never kept is no fault`, async () => {
    const store = await open();
    await store.keep(TOKEN, "kept");
    await store.remove(TOKEN);
    await store.remove(OTHER);
    expect(await store.read(TOKEN)).toBeNull();
  });
};
