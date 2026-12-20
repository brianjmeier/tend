import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("a SettingRow names its garden and the setting's id, and a garden's description may draw one", () => {
  expect(said(inStack('SettingRow("home", "gate.safety")'))).toEqual([]);
  expect(said(inStack('SettingRow("home")')).length).toBe(1);
});
