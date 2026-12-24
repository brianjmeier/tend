import { describe, expect, test } from "bun:test";

import notify from "../../../native/shell/capabilities/notify.json";
import overlay from "../../../native/shell/capabilities/overlay.json";
import overlaySwitch from "../../../native/shell/capabilities/overlay-switch.json";
import phone from "../../../native/shell/capabilities/phone.json";
import updates from "../../../native/shell/capabilities/updates.json";
import mainWindow from "../../../native/shell/capabilities/window.json";
import { shellIn, trayIn } from "./shell";

describe("the window's page finds the shell by its mark", () => {
  test("a page with no shell has none", () => {
    expect(shellIn({})).toBeNull();
  });

  test("a page inside the shell is seen by the shell's mark", () => {
    expect(shellIn({ __TAURI_INTERNALS__: {} })).not.toBeNull();
  });
});

describe("Tauri refuses a page's call that its window is not allowed, and the page goes on as if it had been heard", () => {
  const SHELL = `${import.meta.dir}/../../../native/shell`;
  const CAPABILITIES = [
    notify,
    overlay,
    overlaySwitch,
    phone,
    updates,
    mainWindow,
  ];

  const permissionOf = (command: string) =>
    `allow-${command.replaceAll("_", "-")}`;

  const allowedOn = (platform: string): readonly string[] =>
    CAPABILITIES.filter(({ platforms }) => platforms.includes(platform))
      .flatMap(({ permissions }) => permissions)
      .filter((permission) => permission.startsWith("allow-"));

  const sorted = (names: readonly string[]) => [...new Set(names)].sort();

  test.each([
    ["macOS", "platform/macos.rs"],
    ["linux", "platform/linux.rs"],
    ["iOS", "phone.rs"],
    ["android", "phone.rs"],
  ])(
    "every command the shell answers on %s is one that some window there may ask for, and the build knows it",
    async (platform, file) => {
      const code = await Bun.file(`${SHELL}/src/${file}`).text();
      const [, handled] = code.match(/generate_handler!\[([^\]]*)\]/)!;
      const commands = handled!
        .split(",")
        .map((path) => path.trim().split("::").at(-1)!)
        .filter((command) => command !== "");
      expect(commands.length).toBeGreaterThan(2);
      expect(sorted(commands.map(permissionOf))).toEqual(
        sorted(allowedOn(platform)),
      );
      const build = await Bun.file(`${SHELL}/build.rs`).text();
      expect(
        commands.filter((command) => !build.includes(`"${command}"`)),
      ).toEqual([]);
    },
  );

  test("everything the overlay's page asks of the shell, its window may ask", () => {
    const asked: string[] = [];
    const page = globalThis as { window?: object };
    const before = page.window;
    page.window = {
      __TAURI_INTERNALS__: {
        invoke: async (command: string) => void asked.push(command),
        transformCallback: () => 1,
      },
    };
    try {
      const tray = trayIn(page.window, () => {})!;
      const asks = Object.values(tray) as readonly ((given: unknown) => void)[];
      for (const ask of asks) ask(() => {});
      expect(asked).toHaveLength(asks.length);
    } finally {
      page.window = before;
    }
    expect(
      asked.filter(
        (command) => !overlay.permissions.includes(permissionOf(command)),
      ),
    ).toEqual([]);
  });
});
