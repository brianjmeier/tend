import { describe, expect, test } from "bun:test";

import { shellIn } from "./shell";

describe("the window's page finds the shell by its mark", () => {
  test("a page with no shell has none", () => {
    expect(shellIn({})).toBeNull();
  });

  test("a page inside the shell is seen by the shell's mark", () => {
    expect(shellIn({ __TAURI_INTERNALS__: {} })).not.toBeNull();
  });
});
