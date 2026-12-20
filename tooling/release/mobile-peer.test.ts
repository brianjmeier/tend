import { expect, test } from "bun:test";
import { admittedDevice } from "./mobile-peer";

test("a fresh authenticated board stream from the same paired device is required after installation", () => {
  expect(admittedDevice(["device-A"], null)).toBe("device-A");
  expect(admittedDevice(["device-A"], "device-A")).toBe("device-A");
  for (const next of [[], ["device-B"], ["device-A", "device-B"]])
    expect(() => admittedDevice(next, "device-A")).toThrow();
});

test("only the replacement peer streams the new label on Home's board", async () => {
  const { upgradeBoard } = await import("./mobile-peer");
  const old = upgradeBoard("old");
  const next = upgradeBoard("new");
  expect(JSON.stringify(old)).not.toContain("Blue Orchard");
  expect(JSON.stringify(next)).not.toContain("Amber Grove");
  const changed = next.tendies.find((tendy) => tendy.name === "Blue Orchard");
  const home = next.tendies.find((tendy) => tendy.parent === null);
  expect(home).toBeDefined();
  expect(changed?.parent).toBe(home!.id);
  expect(old.tendies.find((tendy) => tendy.id === changed?.id)?.name).toBe(
    "Amber Grove",
  );
});
