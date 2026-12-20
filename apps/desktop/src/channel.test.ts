import { expect, test } from "bun:test";

import conf from "../../../native/shell/tauri.conf.json";

test("the window looks for builds on this machine's channel and nowhere else", () => {
  expect(conf.plugins.updater.endpoints).toEqual([
    "http://127.0.0.1:5197/latest.json",
  ]);
  expect(conf.plugins.updater.dangerousInsecureTransportProtocol).toBe(true);
});
