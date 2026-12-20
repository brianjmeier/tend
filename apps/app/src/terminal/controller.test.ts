import { describe, expect, test } from "bun:test";

import { terminalController, type TerminalState } from "./controller";
import type { TerminalSize } from "./port";
import { leases, OPENS, scriptedPort, turn, type Answers } from "./test-port";

const SIZE: TerminalSize = { rows: 30, cols: 100 };

const harnessWith = (answers: Answers) => {
  const port = scriptedPort(answers);
  const output: Uint8Array[] = [];
  const states: TerminalState[] = [];
  const controller = terminalController({
    port,
    lease: leases(),
    output: { write: (bytes) => output.push(bytes) },
    onState: (state) => states.push(state),
  });
  const text = (): string =>
    new TextDecoder().decode(
      Uint8Array.from(output.flatMap((bytes) => [...bytes])),
    );
  const emit = async (lease: string, value: string): Promise<void> => {
    port.text(lease, value);
    await turn();
  };
  return { port, output, states, controller, text, emit };
};

const held = <T>(): {
  readonly promise: Promise<T>;
  readonly resolve: (value: T) => void;
} => Promise.withResolvers<T>();

describe("terminal controller", () => {
  test("opens once, renders the terminal's chunks, forwards input and resizes", async () => {
    const { port, controller, text, emit } = harnessWith(OPENS);

    await controller.start(SIZE);
    await emit("lease-1", "hi");
    await controller.sendInput("help\r");
    await controller.resize({ rows: 32, cols: 112 });

    expect(text()).toBe("hi");
    expect(port.calls).toEqual([
      { kind: "open", lease: "lease-1", size: SIZE },
      { kind: "write", lease: "lease-1", text: "help\r" },
      { kind: "resize", lease: "lease-1", size: { rows: 32, cols: 112 } },
    ]);
  });

  test("reports a terminal the daemon refuses in the daemon's own words, and writes nothing", async () => {
    const { controller, output } = harnessWith({
      ...OPENS,
      open: async () => ({
        kind: "failed",
        why: "Fern has ended, so it has no terminal.",
      }),
    });

    await controller.start(SIZE);

    expect(controller.state()).toEqual({
      status: "failed",
      message: "Fern has ended, so it has no terminal.",
    });
    expect(output).toEqual([]);
  });

  test("closing is idempotent and closes the terminal's lease once", async () => {
    const { port, controller } = harnessWith(OPENS);

    await controller.start(SIZE);
    await controller.close();
    await controller.close();

    expect(port.calls.filter((call) => call.kind === "close")).toEqual([
      { kind: "close", lease: "lease-1" },
    ]);
  });

  test("ignores a delayed read after the terminal has closed", async () => {
    const { controller, output, emit } = harnessWith(OPENS);

    await controller.start(SIZE);
    await controller.close();
    await emit("lease-1", "stale");

    expect(output).toEqual([]);
    expect(controller.state()).toEqual({ status: "closed" });
  });

  test("ignores a stale closed terminal after a fresh start", async () => {
    const { port, controller, text, emit } = harnessWith(OPENS);

    await controller.start(SIZE);
    port.say("lease-1", { kind: "closed" });
    await turn();
    expect(controller.state()).toEqual({ status: "closed" });
    await controller.start(SIZE);
    await emit("lease-1", "stale");
    await emit("lease-2", "fresh");

    expect(text()).toBe("fresh");
    expect(controller.state()).toEqual({ status: "ready" });
  });

  test("does not write or resize before the terminal is open", async () => {
    const opening = held<void>();
    const { port, controller } = harnessWith({
      ...OPENS,
      open: () => opening.promise.then(() => ({ kind: "opened" })),
    });
    const asked = () =>
      port.calls
        .filter((call) => call.kind !== "open")
        .map((call) => call.kind);

    const starting = controller.start(SIZE);
    await controller.sendInput("help\r");
    await controller.resize({ rows: 32, cols: 112 });
    expect(asked()).toEqual([]);

    opening.resolve();
    await starting;
    expect(asked()).toEqual(["resize"]);
    await controller.sendInput("help\r");
    await controller.resize({ rows: 32, cols: 112 });

    expect(asked()).toEqual(["resize", "write", "resize"]);
  });

  test("applies the latest resize requested while the terminal is opening", async () => {
    const opening = held<void>();
    const { port, controller } = harnessWith({
      ...OPENS,
      open: () => opening.promise.then(() => ({ kind: "opened" })),
    });

    const starting = controller.start(SIZE);
    await controller.resize({ rows: 32, cols: 112 });
    await controller.resize({ rows: 40, cols: 140 });
    expect(port.calls.filter((call) => call.kind === "resize")).toEqual([]);

    opening.resolve();
    await starting;

    expect(port.calls.filter((call) => call.kind === "resize")).toEqual([
      { kind: "resize", lease: "lease-1", size: { rows: 40, cols: 140 } },
    ]);
  });

  test("serializes a newer resize behind the opening resize flush", async () => {
    const opening = held<void>();
    const firstResize = held<void>();
    const firstStarted = held<void>();
    const sizes: TerminalSize[] = [];
    const { controller, states } = harnessWith({
      ...OPENS,
      open: () => opening.promise.then(() => ({ kind: "opened" })),
      resize: async (_lease, size) => {
        sizes.push(size);
        if (sizes.length !== 1) return null;
        firstStarted.resolve();
        await firstResize.promise;
        return null;
      },
    });

    const starting = controller.start(SIZE);
    await controller.resize({ rows: 32, cols: 112 });
    opening.resolve();
    await firstStarted.promise;

    await controller.resize({ rows: 40, cols: 140 });
    expect(sizes).toEqual([{ rows: 32, cols: 112 }]);
    expect(states.at(-1)).toEqual({ status: "connecting" });

    firstResize.resolve();
    await starting;

    expect(sizes).toEqual([
      { rows: 32, cols: 112 },
      { rows: 40, cols: 140 },
    ]);
    expect(states.at(-1)).toEqual({ status: "ready" });
  });

  test("ignores a stale resize refusal after a fresh terminal starts", async () => {
    const refusal = held<string | null>();
    const { controller } = harnessWith({
      ...OPENS,
      resize: (lease) =>
        lease === "lease-1" ? refusal.promise : Promise.resolve(null),
    });

    await controller.start(SIZE);
    const staleResize = controller.resize({ rows: 32, cols: 112 });
    await controller.close();
    await controller.start({ rows: 40, cols: 140 });

    refusal.resolve("The terminal is unavailable.");
    await staleResize;

    expect(controller.state()).toEqual({ status: "ready" });
  });

  test("a shell that exits by itself reads closed, and closing afterwards asks the daemon nothing", async () => {
    const { port, controller } = harnessWith(OPENS);

    await controller.start(SIZE);
    port.say("lease-1", { kind: "closed" });
    await turn();
    await controller.close();

    expect(controller.state()).toEqual({ status: "closed" });
    expect(port.calls.map((call) => call.kind)).toEqual(["open"]);
  });

  test("a read that fails, as when the link to the Tendy's machine drops, fails the terminal in the words given", async () => {
    const { port, controller } = harnessWith(OPENS);

    await controller.start(SIZE);
    port.say("lease-1", {
      kind: "failed",
      why: "The link to devbox dropped while the call was on its way.",
    });
    await turn();

    expect(controller.state()).toEqual({
      status: "failed",
      message: "The link to devbox dropped while the call was on its way.",
    });
  });

  test("a write the daemon refuses fails the terminal in its words, and closing still closes the lease", async () => {
    const { port, controller } = harnessWith({
      ...OPENS,
      write: async () => "The terminal is unavailable.",
    });

    await controller.start(SIZE);
    await controller.sendInput("ls\r");
    await controller.close();

    expect(port.calls.map((call) => call.kind)).toEqual([
      "open",
      "write",
      "close",
    ]);
  });

  test("preserves ANSI standard, indexed, and truecolor backgrounds", async () => {
    const harness = harnessWith(OPENS);
    const value =
      "\u001b[31;42;1mstandard\u001b[104mbright\u001b[48;5;22mindexed" +
      "\u001b[48;2;0;128;0mrgb\u001b[48:5:255mcolon-indexed" +
      "\u001b[48:2:0:255:0mcolon-rgb\u001b[48mbare" +
      "\u001b[49mplain\u001b[0m";

    await harness.controller.start(SIZE);
    await harness.emit("lease-1", value);

    expect(harness.text()).toBe(value);
  });

  test("preserves a background SGR sequence split across read chunks", async () => {
    const harness = harnessWith(OPENS);

    await harness.controller.start(SIZE);
    await harness.emit("lease-1", "before\u001b[38;5;196;48;2;0;128");
    await harness.emit("lease-1", ";0;1mafter");

    expect(harness.text()).toBe("before\u001b[38;5;196;48;2;0;128;0;1mafter");
  });

  test("preserves foreground, OSC, cursor, and UTF-8 output byte-for-byte", async () => {
    const harness = harnessWith(OPENS);
    const value =
      "\u001b[38;5;196mleaf 🌿\u001b[48;5mmalformed" +
      "\u001b[48;5;999mindexed-overflow\u001b[48;2;0;256;0mrgb-overflow" +
      "\u001b[48:5:999mcolon-overflow\u001b]0;Tend\u0007\u001b[2J";

    await harness.controller.start(SIZE);
    await harness.emit("lease-1", value);

    expect(harness.text()).toBe(value);
  });

  test("discards a partial SGR sequence when a new terminal starts", async () => {
    const harness = harnessWith(OPENS);

    await harness.controller.start(SIZE);
    await harness.emit("lease-1", "\u001b[48;2;0");
    await harness.controller.start(SIZE);
    await harness.emit("lease-2", "fresh");

    expect(harness.text()).toBe("fresh");
  });

  test("preserves an oversized split CSI without dropping its background", async () => {
    const harness = harnessWith(OPENS);
    const prefix = `before\u001b[48;${"0;".repeat(2050)}`;

    await harness.controller.start(SIZE);
    await harness.emit("lease-1", prefix);
    await harness.emit("lease-1", "31mafter");

    expect(harness.text()).toBe(`${prefix}31mafter`);
  });

  test("preserves an oversized split foreground SGR", async () => {
    const harness = harnessWith(OPENS);
    const prefix = `before\u001b[${"0;".repeat(2050)}`;

    await harness.controller.start(SIZE);
    await harness.emit("lease-1", prefix);
    await harness.emit("lease-1", "31mafter");

    expect(harness.text()).toBe(`${prefix}31mafter`);
  });

  test("preserves an oversized SGR with malformed parameter bytes", async () => {
    const harness = harnessWith(OPENS);
    const prefix = `before\u001b[48;5;22;${"0;".repeat(2050)}`;

    await harness.controller.start(SIZE);
    await harness.emit("lease-1", prefix);
    await harness.emit("lease-1", " mafter");

    expect(harness.text()).toBe(`${prefix} mafter`);
  });

  test("resynchronizes an oversized CSI without rewriting a following background", async () => {
    const harness = harnessWith(OPENS);
    const prefix = `before\u001b[${"0;".repeat(2050)}`;

    await harness.controller.start(SIZE);
    await harness.emit("lease-1", prefix);
    await harness.emit("lease-1", "\u001b[41mafter");

    expect(harness.text()).toBe(`${prefix}\u001b[41mafter`);
  });

  test("resynchronizes an incomplete CSI at the next escape sequence", async () => {
    const harness = harnessWith(OPENS);

    await harness.controller.start(SIZE);
    await harness.emit("lease-1", "before\u001b[3");
    await harness.emit("lease-1", "\u001b[31mafter");

    expect(harness.text()).toBe("before\u001b[31mafter");
  });

  test("aborts a streamed CSI before a new terminal writes plain text", async () => {
    const harness = harnessWith(OPENS);
    const prefix = `before\u001b[${"0;".repeat(2050)}`;

    await harness.controller.start(SIZE);
    await harness.emit("lease-1", prefix);
    await harness.controller.start(SIZE);
    await harness.emit("lease-2", "fresh");

    expect(harness.text()).toBe(`${prefix}\u001b[49mfresh`);
  });

  test("aborts a streamed CSI resync before a new terminal", async () => {
    const harness = harnessWith(OPENS);
    const prefix = `before\u001b[${"0;".repeat(2050)}`;

    await harness.controller.start(SIZE);
    await harness.emit("lease-1", prefix);
    await harness.emit("lease-1", "\u001b");
    await harness.controller.start(SIZE);
    await harness.emit("lease-2", "fresh");

    expect(harness.text()).toBe(`${prefix}\u001b[49mfresh`);
  });
});
