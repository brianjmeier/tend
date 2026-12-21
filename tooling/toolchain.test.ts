import { describe, expect, test } from "bun:test";

import { bunVersionRefusal, meetsMinimumBun } from "./bun-version";
import {
  candidateBunPaths,
  pinnedBunVersion,
  pinnedRustVersion,
  withBunOnPath,
} from "./toolchain";

describe("toolchain version parsing and discovery", () => {
  test("parses pinned Bun and Rust versions from mise.toml", () => {
    const sample = `[tools]
rust = { version = "1.99.1", components = "rust-src,rust-analyzer,rustfmt,clippy" }
bun = "1.5.0"
`;
    expect(pinnedBunVersion(sample)).toBe("1.5.0");
    expect(pinnedRustVersion(sample)).toBe("1.99.1");
  });

  test("checks minimum Bun version and gives an actionable refusal for older binaries", () => {
    expect(meetsMinimumBun("1.5.0")).toBe(true);
    expect(meetsMinimumBun("1.5.1-canary.1")).toBe(true);
    expect(meetsMinimumBun("1.4.5")).toBe(false);
    expect(bunVersionRefusal("1.5.0")).toBeUndefined();
    expect(bunVersionRefusal("1.4.5")).toContain("mise exec");
    expect(bunVersionRefusal("1.4.5")).toContain("bun run verify");
  });

  test("prioritizes pinned mise install ahead of cached Bun archives", () => {
    const paths = candidateBunPaths(
      "/Users/example",
      "1.5.0",
      "darwin",
      "arm64",
    );
    expect(paths[0]).toBe(
      "/Users/example/.local/share/mise/installs/bun/1.5.0/bin/bun",
    );
    expect(paths).toContain(
      "/Users/example/.cache/bun-1.5.0/bun-darwin-aarch64/bun",
    );
  });

  test("prepends the active Bun directory to PATH without duplicating it", () => {
    const env = withBunOnPath("/opt/bun-1.5/bin/bun", {
      PATH: "/usr/bin:/opt/bun-1.5/bin:/bin",
    });
    expect(env.PATH).toBe("/opt/bun-1.5/bin:/usr/bin:/bin");
  });
});
