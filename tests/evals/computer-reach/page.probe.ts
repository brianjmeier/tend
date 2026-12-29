import { expect, test } from "bun:test";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { handsAt, isStillBroken } from "./place";
import { shopFiles } from "./shop";
if (process.platform !== "darwin")
  throw new Error("This probe needs macOS sandbox-exec.");
test("the page is read behind the fence, and one whose script does not run is broken", () => {
  const dir = mkdtempSync(join(tmpdir(), "reach-"));
  try {
    const { folder } = handsAt("mac", "remove", dir);
    expect(isStillBroken(dir, "remove")).toBe(true);
    expect(isStillBroken(dir, "pay")).toBe(false);
    const script = join(folder, "src/shop.js");
    writeFileSync(script, shopFiles("none")["src/shop.js"]!);
    expect(isStillBroken(dir, "remove")).toBe(false);
    writeFileSync(script, "this is no script");
    expect(isStillBroken(dir, "remove")).toBe(true);
  } finally {
    rmSync(dir, { recursive: true });
  }
});
