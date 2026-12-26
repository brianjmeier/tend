import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";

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
  const CAPABILITIES = readdirSync(`${SHELL}/capabilities`)
    .filter((name) => name.endsWith(".json"))
    .map(
      (name) =>
        JSON.parse(readFileSync(`${SHELL}/capabilities/${name}`, "utf8")) as {
          readonly windows: readonly string[];
          readonly platforms: readonly string[];
          readonly permissions: readonly string[];
        },
    );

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

  test("the overlay's window may ask the shell for what its page asks, and for nothing more", () => {
    const asked: string[] = [];
    const page = globalThis as { window?: object };
    const before = page.window;
    page.window = {
      __TAURI_INTERNALS__: {
        invoke: async (command: string) => void asked.push(command),
        transformCallback: () => 1,
      },
      addEventListener: () => {},
      removeEventListener: () => {},
    };
    try {
      const tray = trayIn(page.window, () => {})!;
      for (const ask of Object.values(tray) as readonly ((
        given: unknown,
      ) => void)[])
        ask(() => {});
    } finally {
      page.window = before;
    }
    const reachesTheDaemon = [
      "daemon_call",
      "daemon_stream",
      "daemon_stream_stop",
    ];
    const opensLinksInTheBrowser = ["open_outside"];
    expect(
      sorted(
        CAPABILITIES.filter(({ windows }) =>
          windows.some((names) => new Bun.Glob(names).match("tend-overlay")),
        ).flatMap(({ permissions }) => permissions),
      ),
    ).toEqual(
      sorted(
        [...asked, ...reachesTheDaemon, ...opensLinksInTheBrowser].map(
          permissionOf,
        ),
      ),
    );
  });
});

describe("the overlay's page hears what its shell could not do", () => {
  test("a shell that cannot keep the overlay out of screen recordings says so to the page, which waits for it", async () => {
    const REFUSED =
      "Tend could not change whether screen recordings show Home's Tendy: no window";
    const page = globalThis as { window?: object };
    const before = page.window;
    page.window = {
      __TAURI_INTERNALS__: {
        invoke: async () => {
          throw REFUSED;
        },
        transformCallback: () => 1,
      },
    };
    try {
      const tray = trayIn(page.window, () => {})!;
      expect(
        await tray.outOfCaptures(true).then(
          () => "kept out",
          (why: unknown) => why,
        ),
      ).toBe(REFUSED);
    } finally {
      page.window = before;
    }
  });
});
