import { test, expect } from "bun:test";
import { firstHome } from "./first-home";
test("setup does not lock a program-managed Claude sign-in", () => {
  const found = [
    {
      kind: "found" as const,
      adapter: "claude-code",
      called: "Claude Code",
      path: "/claude",
    },
  ];
  for (const billing of ["managed", "subscription"] as const) {
    const made = firstHome(found, "claude-code", () => billing);
    if (made.kind !== "ready") throw Error(made.why);
    expect(made.home.settings["gate.reviewer"]).toMatchObject({
      lock:
        billing === "managed"
          ? null
          : expect.objectContaining({ machine: "local" }),
    });
  }
});
