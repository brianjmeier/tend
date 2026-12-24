import { expect, test } from "bun:test";

import { fakeProcesses } from "../../../../packages/world/src/fake";
import type { Entry } from "../diagnostics/index";
import { capturesHideOverlay, SW_VERS, UNREAD_MACOS } from "./captures";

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

const read = async (processes: ReturnType<typeof fakeProcesses>) => {
  const logged: Entry[] = [];
  const offered = await capturesHideOverlay(processes, {
    log: (entry) => void logged.push(entry),
  });
  return [offered, logged.map((entry) => entry.words)] as const;
};

test("the setting is offered on macOS 27 and later, and not on older macOS, off a Mac, or when the version cannot be read", async () => {
  expect([
    (await read(said(0, "27.2.1\n")))[0],
    (await read(said(0, "28.0\n")))[0],
    (await read(said(0, "26.7.3\n")))[0],
    (await read(said(0, "15.8.3\n")))[0],
    (await read(said(1, "")))[0],
    (await read(said(0, "ProductVersion: soon\n")))[0],
    (await read(fakeProcesses()))[0],
  ]).toEqual([true, true, false, false, false, false, false]);
});

test("a Mac whose version cannot be read says once why the setting is not offered, and a Mac whose version is read, or a machine with no sw_vers, says nothing", async () => {
  expect([
    (await read(said(1, "")))[1],
    (await read(said(0, "ProductVersion: soon\n")))[1],
    (await read(said(0, "26.7.3\n")))[1],
    (await read(said(0, "27.2.1\n")))[1],
    (await read(fakeProcesses()))[1],
  ]).toEqual([[UNREAD_MACOS], [UNREAD_MACOS], [], [], []]);
});
