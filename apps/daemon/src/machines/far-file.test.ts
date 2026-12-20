import { describe, expect, test } from "bun:test";

import { readFarFile } from "./far-file";

const bytes = (value: unknown): Uint8Array =>
  new TextEncoder().encode(JSON.stringify(value));

const FAR = {
  helper: ["/opt/bun", "/tend/helper/main.ts"],
  daemon: [
    "/opt/bun",
    "/tend/daemon/main.ts",
    "--under",
    "/far",
    "--build",
    "far-1",
  ],
  log: "/far/daemon.log",
  socket: "/far/link.sock",
};

describe("the --far file Home is started with", () => {
  test("names the helper's command, the daemon's command, the log and the link socket of a linked machine", () => {
    expect(readFarFile(bytes(FAR))).toEqual({ kind: "read", far: FAR });
  });

  test("a file that is not JSON, misses the socket, names no helper program or adds a field is refused in words showing its shape", () => {
    const refusals = [
      new TextEncoder().encode("helper=/opt/bun"),
      bytes({ ...FAR, socket: undefined }),
      bytes({ ...FAR, helper: [] }),
      bytes({ ...FAR, home: "/far" }),
    ].map(readFarFile);
    expect(refusals.map((read) => read.kind)).toEqual([
      "refused",
      "refused",
      "refused",
      "refused",
    ]);
    for (const read of refusals)
      expect(read.kind === "refused" ? read.why : "").toContain(
        '"socket": "<folder>/link.sock"',
      );
  });
});
