import { describe, expect, test } from "bun:test";

import { placeBeside, spreadPins } from "./pins";

describe("pins that collide", () => {
  test("fan out to the right in order by the step they are given, and pins apart stay where they are", () => {
    const placed = spreadPins(
      [
        { id: "a", left: 100, top: 100 },
        { id: "b", left: 104, top: 96 },
        { id: "c", left: 126, top: 100 },
        { id: "d", left: 300, top: 300 },
      ],
      24,
    );
    expect(placed.map((pin) => pin.left)).toEqual([100, 124, 148, 300]);
    const touched = spreadPins(
      [
        { id: "a", left: 100, top: 100 },
        { id: "b", left: 130, top: 100 },
        { id: "c", left: 100, top: 160 },
      ],
      44,
    );
    expect(touched.map((pin) => pin.left)).toEqual([100, 144, 100]);
  });
});

describe("the comment's box beside its pin", () => {
  test("stands to the right of its pin as wide as it is drawn, flips left at the right edge, and never leaves the room", () => {
    const size = { width: 304, height: 200 };
    const room = { width: 1000, height: 600 };
    expect(
      placeBeside({ left: 100, top: 300 }, 24, size, room, [], null),
    ).toEqual({ left: 100 + 24 + 12, top: 300 - 24 });
    expect(
      placeBeside({ left: 100, top: 300 }, 48, size, room, [], null),
    ).toEqual({ left: 100 + 48 + 12, top: 300 - 48 });
    expect(
      placeBeside({ left: 800, top: 300 }, 24, size, room, [], null),
    ).toEqual({ left: 800 - 12 - 304, top: 300 - 24 });
    expect(
      placeBeside({ left: 100, top: 10 }, 24, size, room, [], null).top,
    ).toBe(8);
    expect(
      placeBeside({ left: 100, top: 590 }, 24, size, room, [], null).top,
    ).toBe(600 - 200 - 8);
  });

  test("with no room on either side, stands below its pin, or above it when below has no room, and never over it", () => {
    const size = { width: 304, height: 200 };
    expect(
      placeBeside(
        { left: 100, top: 300 },
        44,
        size,
        { width: 380, height: 600 },
        [],
        null,
      ),
    ).toEqual({ left: 68, top: 312 });
    expect(
      placeBeside(
        { left: 100, top: 500 },
        44,
        size,
        { width: 380, height: 600 },
        [],
        null,
      ),
    ).toEqual({ left: 68, top: 500 - 44 - 12 - 200 });
  });

  test("with its pin out of the room, stands wholly inside the room on the side that has it", () => {
    const size = { width: 304, height: 200 };
    const room = { width: 1000, height: 600 };
    expect(
      placeBeside({ left: 1030, top: 300 }, 24, size, room, [], null),
    ).toEqual({ left: 1000 - 304 - 8, top: 312 });
    expect(
      placeBeside({ left: -40, top: 300 }, 24, size, room, [], null),
    ).toEqual({ left: 8, top: 312 });
  });

  test("takes the first of beside, under and over that covers neither its pin nor a box kept clear, such as its card's bar", () => {
    const size = { width: 304, height: 200 };
    const room = { width: 1000, height: 600 };
    const bar = { x: 400, y: 260, width: 80, height: 32 };
    expect(
      placeBeside({ left: 380, top: 300 }, 24, size, room, [bar], null),
    ).toEqual({ left: 380 - 12 - 304, top: 300 - 24 });
    const narrow = { width: 380, height: 600 };
    expect(
      placeBeside(
        { left: 100, top: 300 },
        44,
        size,
        narrow,
        [{ x: 60, y: 400, width: 80, height: 32 }],
        null,
      ),
    ).toEqual({ left: 68, top: 300 - 44 - 12 - 200 });
  });
});
