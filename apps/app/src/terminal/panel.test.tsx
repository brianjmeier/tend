import "../../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
} from "@testing-library/react";

import { RESTING_APPEARANCE } from "../../test-support/appearance";
import {
  applyTerminalAppearance,
  attachWebglRenderer,
  createTendyTerminal,
  createTerminalInputQueue,
  FONT_SIZE,
  fontSizeAfter,
  handleTerminalCopyShortcut,
  PAPER,
  QUIET_TERMINAL_OUTSIDE,
  SCROLLBACK_LINES,
  sendTerminalInput,
  TerminalPanel,
  terminalSizeFor,
  type TerminalOutside,
  type WebglAddonLike,
} from "./panel";
import {
  leases,
  OPENS,
  scriptedPort,
  turn,
  type ScriptedPort,
} from "./test-port";

afterEach(cleanup);

const panel = (
  port: ScriptedPort,
  outside: TerminalOutside = QUIET_TERMINAL_OUTSIDE,
) =>
  render(
    <TerminalPanel
      port={port}
      lease={leases()}
      appearance={RESTING_APPEARANCE}
      still={false}
      machine="devbox"
      outside={outside}
    />,
  );

const stateOf = (view: ReturnType<typeof render>): string | null =>
  view.container
    .querySelector("[data-terminal-state]")
    ?.getAttribute("data-terminal-state") ?? null;

describe("a Tendy's terminal", () => {
  test("touch terminal keys send escape, tab and interrupt to the terminal", async () => {
    const port = scriptedPort(OPENS);
    const view = panel(port);
    await waitFor(() => expect(stateOf(view)).toBe("ready"));
    fireEvent.click(view.getByRole("button", { name: "Escape" }));
    fireEvent.click(view.getByRole("button", { name: "Tab" }));
    fireEvent.click(view.getByRole("button", { name: "Interrupt (Ctrl+C)" }));
    await waitFor(() =>
      expect(
        port.calls
          .filter((call) => call.kind === "write")
          .map((call) => (call.kind === "write" ? call.text : ""))
          .join(""),
      ).toBe("\u001b\t\u0003"),
    );
    expect(view.getByRole("button", { name: "Show keyboard" })).toBeDefined();
  });

  test("keeps the flat paper defaults without rewriting application ANSI colours", () => {
    const terminal = createTendyTerminal("light", false);
    try {
      expect(terminal.options.theme).toMatchObject({
        background: "#f4f7f4",
        foreground: "#12271f",
      });
      expect(terminal.options.theme?.red).toBeUndefined();
      expect(terminal.options.minimumContrastRatio).toBe(1);
    } finally {
      terminal.dispose();
    }
  });

  test("uses dark paper defaults and preserves application colours", () => {
    const terminal = createTendyTerminal("dark", false);
    try {
      expect(terminal.options.theme).toMatchObject({
        background: "#101915",
        foreground: "#edf6ef",
      });
      expect(terminal.options.theme?.red).toBeUndefined();
      expect(terminal.options.minimumContrastRatio).toBe(1);
    } finally {
      terminal.dispose();
    }
  });

  test("updates an existing terminal when appearance changes", () => {
    const terminal = createTendyTerminal("light", false);
    try {
      applyTerminalAppearance(terminal, "dark");
      expect(terminal.options.theme?.background).toBe("#101915");
      expect(terminal.options.minimumContrastRatio).toBe(1);
    } finally {
      terminal.dispose();
    }
  });

  test("the terminal's paper and ink are the design system's, light and dark", async () => {
    const css = await readFile(
      join(import.meta.dir, "..", "design-system.css"),
      "utf8",
    );
    const [light, dark] = css.split(':root[data-appearance="dark"]');
    const token = (block: string, name: string): string =>
      new RegExp(`--color-${name}:\\s*(#[0-9a-f]{6})`).exec(block)![1]!;
    expect({ light: PAPER.light, dark: PAPER.dark }).toEqual({
      light: {
        paper: token(light!, "paper"),
        ink: token(light!, "ink"),
        accent: token(light!, "accent"),
      },
      dark: {
        paper: token(dark!, "paper"),
        ink: token(dark!, "ink"),
        accent: token(dark!, "accent"),
      },
    });
  });

  test("the cursor stops blinking when the person asks for less motion", () => {
    const terminal = createTendyTerminal("light", true);
    try {
      expect(terminal.options.cursorBlink).toBe(false);
    } finally {
      terminal.dispose();
    }
  });

  test("bounds xterm's already-transformed paste data into ordered UTF-8-safe writes", async () => {
    const writes: string[] = [];
    const value = `\u001b[200~${"a".repeat(8_191)}😀\rline two\r\u001b[201~`;
    await sendTerminalInput(async (chunk) => {
      writes.push(chunk);
    }, value);

    expect(writes.join("")).toBe(value);
    expect(
      writes.every((chunk) => new TextEncoder().encode(chunk).length <= 8_192),
    ).toBe(true);
    expect(writes).toHaveLength(2);
    expect(writes[0]?.startsWith("\u001b[200~")).toBe(true);
    expect(writes[0]?.endsWith("a".repeat(8_186))).toBe(true);
    expect(writes[1]?.startsWith("aaaaa😀")).toBe(true);
    expect(writes[1]?.endsWith("\u001b[201~")).toBe(true);
  });

  test("drains accepted input in order and refuses input once it stops accepting", async () => {
    const writes: string[] = [];
    let accepting = true;
    const firstWrite = Promise.withResolvers<void>();
    const queue = createTerminalInputQueue(
      async (input) => {
        writes.push(input);
        if (writes.length === 1) await firstWrite.promise;
      },
      () => accepting,
      () => {},
    );
    const first = queue.write("a".repeat(8_193));
    const second = queue.write("tail");

    await Promise.resolve();
    expect(writes).toEqual(["a".repeat(8_192)]);
    accepting = false;
    const afterwards = queue.write("after it stopped");
    firstWrite.resolve();
    await Promise.all([first, second, afterwards, queue.drain()]);
    expect(writes).toEqual(["a".repeat(8_192), "atail"]);
  });

  test("coalesces burst keystrokes arriving while a write is in flight into a single transport call", async () => {
    const writes: string[] = [];
    const firstWrite = Promise.withResolvers<void>();
    const queue = createTerminalInputQueue(
      async (input) => {
        writes.push(input);
        if (writes.length === 1) await firstWrite.promise;
      },
      () => true,
      () => {},
    );
    const first = queue.write("a");
    queue.write("b");
    queue.write("c");
    queue.write("d");
    await Promise.resolve();
    expect(writes).toEqual(["a"]);
    firstWrite.resolve();
    await Promise.all([first, queue.drain()]);
    expect(writes).toEqual(["a", "bcd"]);
  });

  test("gives the terminal generous scrollback and outline inactive cursor", () => {
    const terminal = createTendyTerminal("light", false);
    try {
      expect(terminal.options.scrollback).toBe(SCROLLBACK_LINES);
      expect(terminal.options.cursorInactiveStyle).toBe("outline");
    } finally {
      terminal.dispose();
    }
  });

  test("attaches WebGL renderer, falls back cleanly on context loss, and survives load failure", () => {
    let onLoss: (() => void) | null = null;
    let disposed = 0;
    let lossDisposed = 0;
    const loaded: unknown[] = [];
    const addon: WebglAddonLike = {
      activate: () => {},
      dispose: () => {
        disposed += 1;
      },
      onContextLoss: (listener) => {
        onLoss = listener;
        return {
          dispose: () => {
            lossDisposed += 1;
          },
        };
      },
    };
    const release = attachWebglRenderer(
      {
        loadAddon: (one) => {
          loaded.push(one);
        },
      },
      () => addon,
    );
    expect(loaded).toEqual([addon]);
    onLoss!();
    expect([disposed, lossDisposed]).toEqual([1, 1]);
    release();
    expect([disposed, lossDisposed]).toEqual([1, 1]);

    let failedDisposed = 0;
    const releaseFailed = attachWebglRenderer(
      {
        loadAddon: () => {
          throw new Error("WebGL2 unsupported");
        },
      },
      () => ({
        activate: () => {},
        dispose: () => {
          failedDisposed += 1;
        },
        onContextLoss: () => ({ dispose: () => {} }),
      }),
    );
    expect(failedDisposed).toBe(1);
    releaseFailed();
    expect(failedDisposed).toBe(1);
  });

  test("stops the ordered queue after a rejected transport write and reports the error", async () => {
    const failure = new Error("write failed");
    const attempted: string[] = [];
    const errors: unknown[] = [];
    const queue = createTerminalInputQueue(
      async (input) => {
        attempted.push(input);
        throw failure;
      },
      () => true,
      (error) => {
        errors.push(error);
      },
    );

    const first = queue.write("first");
    const second = queue.write("second");
    await Promise.all([first, second, queue.drain()]);
    expect(attempted).toEqual(["first"]);
    expect(errors).toEqual([failure]);
  });

  test("handles Cmd+C and selected Ctrl+C for copy and leaves bare Ctrl+C interrupts alone", () => {
    let prevented = 0;
    let copies = 0;
    const key = (overrides: Partial<KeyboardEvent>) => ({
      type: "keydown",
      key: "c",
      ctrlKey: true,
      metaKey: false,
      preventDefault: () => {
        prevented++;
      },
      ...overrides,
    });
    const copy = () => {
      copies++;
    };

    expect(handleTerminalCopyShortcut(key({}), true, copy)).toBe(true);
    expect(handleTerminalCopyShortcut(key({}), false, copy)).toBe(false);
    expect(handleTerminalCopyShortcut(key({ type: "keyup" }), true, copy)).toBe(
      false,
    );
    expect(
      handleTerminalCopyShortcut(
        key({ ctrlKey: false, metaKey: true }),
        true,
        copy,
      ),
    ).toBe(true);
    expect(
      handleTerminalCopyShortcut(
        key({ ctrlKey: false, metaKey: true }),
        false,
        copy,
      ),
    ).toBe(false);
    expect(prevented).toBe(2);
    expect(copies).toBe(2);
  });

  test("the font keys grow and shrink the text between 10 and 24, and 0 puts it back", () => {
    expect([
      fontSizeAfter("=", FONT_SIZE),
      fontSizeAfter("+", 24),
      fontSizeAfter("-", FONT_SIZE),
      fontSizeAfter("-", 10),
      fontSizeAfter("0", 20),
    ]).toEqual([13.5, 24, 11.5, 10, FONT_SIZE]);
  });

  test("fits rows and columns inside the terminal padding", () => {
    const element = document.createElement("div");
    element.style.padding = "18px 20px";
    Object.defineProperties(element, {
      clientWidth: { value: 680 },
      clientHeight: { value: 434 },
    });
    document.body.append(element);

    expect(terminalSizeFor(element)).toEqual({ cols: 75, rows: 20 });

    element.remove();
  });
});

describe("a Tendy's terminal, its states and its lease", () => {
  test("while the terminal opens it says so, naming the machine", async () => {
    const opening = Promise.withResolvers<void>();
    const view = panel(
      scriptedPort({
        ...OPENS,
        open: () => opening.promise.then(() => ({ kind: "opened" })),
      }),
    );
    expect(view.getByRole("status").textContent).toBe("opening · devbox");
    await act(async () => opening.resolve());
    await waitFor(() => expect(stateOf(view)).toBe("ready"));
    expect(view.queryByRole("status")).toBeNull();
  });

  test("a shell that exits by itself shows closed with the machine named, and Retry opens a new one", async () => {
    const port = scriptedPort(OPENS);
    const view = panel(port);
    await waitFor(() => expect(stateOf(view)).toBe("ready"));
    await act(async () => {
      port.say("lease-1", { kind: "closed" });
      await turn();
    });
    expect(view.getByRole("status").textContent).toContain("closed · devbox");
    fireEvent.click(view.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(stateOf(view)).toBe("ready"));
    expect(
      port.calls
        .filter((call) => call.kind === "open")
        .map((call) => call.lease),
    ).toEqual(["lease-1", "lease-2"]);
  });

  test("a terminal the daemon refuses says in plain words that it could not open on the machine, with the daemon's words", async () => {
    const view = panel(
      scriptedPort({
        ...OPENS,
        open: async () => ({
          kind: "failed",
          why: "The link to devbox is down, so the call did not reach it.",
        }),
      }),
    );
    await waitFor(() => expect(stateOf(view)).toBe("failed"));
    const said = view.getByRole("alert").textContent;
    expect([
      said?.includes(
        "The terminal on devbox could not open: The link to devbox is down, so the call did not reach it.",
      ),
      said?.includes("attach"),
    ]).toEqual([true, false]);
    expect(view.getByRole("button", { name: "Retry" })).toBeDefined();
  });

  test("the terminal's lease is closed when the panel goes, as when its tab closes", async () => {
    const port = scriptedPort(OPENS);
    const view = panel(port);
    await waitFor(() => expect(stateOf(view)).toBe("ready"));
    view.unmount();
    await waitFor(() =>
      expect(port.calls.filter((call) => call.kind === "close")).toEqual([
        { kind: "close", lease: "lease-1" },
      ]),
    );
  });
});
