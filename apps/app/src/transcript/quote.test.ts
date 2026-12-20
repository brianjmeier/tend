import { describe, expect, test } from "bun:test";

import { pressAt, roomOf } from "./quote";

const VIEW = { left: 0, top: 0, right: 1000, bottom: 700 };

describe("where Comment stands", () => {
  test("Comment stands just after and above the selection when there is room", () => {
    expect(
      pressAt(
        { left: 100, top: 200, right: 300, bottom: 220 },
        { width: 120, height: 28 },
        VIEW,
      ),
    ).toEqual({ left: 306, top: 166 });
  });

  test("a line selected to the window's right edge keeps Comment inside the window", () => {
    expect(
      pressAt(
        { left: 400, top: 200, right: 1000, bottom: 220 },
        { width: 120, height: 28 },
        VIEW,
      ),
    ).toEqual({ left: 872, top: 166 });
  });

  test("in a chat pane narrower than the window, Comment stays inside the pane", () => {
    const room = roomOf(
      { left: 300, top: 40, right: 700, bottom: 900 },
      { width: 1000, height: 700 },
    );
    expect(room).toEqual({ left: 300, top: 40, right: 700, bottom: 700 });
    expect(
      pressAt(
        { left: 400, top: 200, right: 700, bottom: 220 },
        { width: 120, height: 28 },
        room,
      ),
    ).toEqual({ left: 572, top: 166 });
  });
});
