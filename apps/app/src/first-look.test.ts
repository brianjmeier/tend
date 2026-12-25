import { describe, expect, test } from "bun:test";
import { Window } from "happy-dom";

import {
  keptAppearance,
  LAST_LOOK,
  type Appearance,
} from "./settings/appearance";
import { fakeAppearanceEdge } from "../test-support/appearance";

const script = await Bun.file(
  new URL("../public/first-look.js", import.meta.url),
).text();

type Machine = "dark" | "light";

const opened = (
  machine: Machine,
  { search = "", last = null }: { search?: string; last?: string | null } = {},
) => {
  const page = new Window({
    url: `http://localhost/${search}`,
    settings: { device: { prefersColorScheme: machine } },
  });
  page.document.head.innerHTML =
    '<meta name="color-scheme" content="light dark">';
  if (last !== null) page.localStorage.setItem(LAST_LOOK, last);
  const run = new Function("window", "document", "localStorage", script);
  run(page, page.document, page.localStorage);
  const root = page.document.documentElement;
  return {
    face: root.dataset.appearance,
    scheme: page.document
      .querySelector('meta[name="color-scheme"]')
      ?.getAttribute("content"),
    overlay: root.hasAttribute("data-overlay"),
  };
};

describe("the look a page opens in, before its app runs", () => {
  test("a first page opens as the machine is", () => {
    expect([opened("dark").face, opened("light").face]).toEqual([
      "dark",
      "light",
    ]);
  });

  test("the look last kept here opens the next page whatever the machine is, and System follows the machine", async () => {
    const lastOf = async (holds: Appearance) => {
      const edge = fakeAppearanceEdge(
        { kind: "daemon", holds, refuses: null },
        false,
      );
      await keptAppearance(edge);
      return edge.remembered();
    };
    const [dark, light, system] = await Promise.all([
      lastOf("dark"),
      lastOf("light"),
      lastOf("system"),
    ]);
    expect([
      opened("light", { last: dark }),
      opened("dark", { last: light }).face,
      opened("dark", { last: system }).face,
      opened("light", { last: system }).face,
    ]).toEqual([
      { face: "dark", scheme: "dark", overlay: false },
      "light",
      "dark",
      "light",
    ]);
  });

  test("Home's Tendy's window is marked as an overlay at once, so it opens clear", () => {
    expect(opened("dark", { search: "?overlay" }).overlay).toBe(true);
  });
});
