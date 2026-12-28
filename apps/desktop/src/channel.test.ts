import { expect, test } from "bun:test";

import conf from "../../../native/shell/tauri.conf.json";

test("a window built from source has no update address; only a release is given one", () => {
  expect(conf.plugins.updater).toEqual({ pubkey: "", endpoints: [] });
});
