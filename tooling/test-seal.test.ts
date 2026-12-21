import { describe, expect, test } from "bun:test";

import { executablesFromCargoJson } from "./test-seal";

describe("test-seal cargo artifact parser", () => {
  test("extracts compiled integration test executables from cargo JSON lines", () => {
    const output = [
      "non-json warning line",
      JSON.stringify({
        reason: "compiler-artifact",
        target: { name: "tend_window" },
        executable: null,
      }),
      JSON.stringify({
        reason: "compiler-artifact",
        target: { name: "seal" },
        executable: "/repo/.cache/cargo/debug/deps/seal-abc",
      }),
      JSON.stringify({
        reason: "compiler-artifact",
        target: { name: "kept" },
        executable: "/repo/.cache/cargo/debug/deps/kept-def",
      }),
      JSON.stringify({ reason: "build-finished", success: true }),
    ].join("\n");

    const bins = executablesFromCargoJson(output);
    expect(bins.get("seal")).toBe("/repo/.cache/cargo/debug/deps/seal-abc");
    expect(bins.get("kept")).toBe("/repo/.cache/cargo/debug/deps/kept-def");
    expect(bins.has("tend_window")).toBe(false);
  });
});
