import { expect, test } from "bun:test";

import { fakeProcesses } from "../../../../packages/world/src/fake";
import { capturesHideOverlayOn, macOSOf, SW_VERS } from "./captures";

const said = (exit: number, stdout: string) => {
  const processes = fakeProcesses();
  processes.script(SW_VERS, {
    kind: "ends",
    output: {
      exit: { kind: "code", code: exit },
      stdout: new TextEncoder().encode(stdout),
      stderr: new Uint8Array(),
    },
  });
  return processes;
};

test("the setting is listed on macOS 27 and later, and not on older macOS, off a Mac, or when the version cannot be read", async () => {
  const listed = async (processes: ReturnType<typeof fakeProcesses>) =>
    capturesHideOverlayOn(await macOSOf(processes));
  expect([
    await listed(said(0, "27.2.1\n")),
    await listed(said(0, "28.0\n")),
    await listed(said(0, "26.7.3\n")),
    await listed(said(0, "15.8.3\n")),
    await listed(said(1, "")),
    await listed(said(0, "ProductVersion: soon\n")),
    await listed(fakeProcesses()),
  ]).toEqual([true, true, false, false, false, false, false]);
});
