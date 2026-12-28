import { describe, expect, test } from "bun:test";

import { devPhoneShell } from "./dev-shell";
import { shellSurface } from "./surface";

const surfaceFor = (
  search: string,
  open: (href: string) => void = () => {},
) => {
  const shell = devPhoneShell(search, true, open);
  if (shell === null) throw new Error("expected the dev phone shell");
  return shellSurface(shell, new EventTarget());
};

describe("the phone shell for trying the page in a browser", () => {
  test("finds two computers that pass the same checks as a real phone's", async () => {
    const nearby = await surfaceFor("?phone").nearby();
    expect(
      nearby?.kind === "searching"
        ? nearby.computers.map((one) => [one.name, one.code])
        : nearby,
    ).toEqual([
      ["Studio desk", true],
      ["Kitchen laptop", false],
    ]);
  });

  test("opens a pressed link in the browser it is tried in", async () => {
    const opened: string[] = [];
    const surface = surfaceFor("?phone", (href) => opened.push(href));
    expect([
      await surface.ask({ kind: "open", href: "https://example.com/" }),
      opened,
    ]).toEqual([{ kind: "done" }, ["https://example.com/"]]);
  });

  test("finds none, or is kept off the local network, when the address asks for it", async () => {
    expect([
      await surfaceFor("?phone&nearby=none").nearby(),
      await surfaceFor("?phone&nearby=denied").nearby(),
    ]).toEqual([{ kind: "searching", computers: [] }, { kind: "denied" }]);
  });

  test("finds the computer a real pairing link names, so a running daemon can be paired with from the list", async () => {
    const link =
      "tend://pair?relay=http%3A%2F%2F127.0.0.1%3A8787&route=abcdefghijklmnopqrstuvwxyz&code=ABCD2345&seal=abcdefghijklmnopqrstuvwxyz234567";
    expect(
      await surfaceFor(`?phone&near=${encodeURIComponent(link)}`).nearby(),
    ).toEqual({
      kind: "searching",
      computers: [
        {
          name: "This computer",
          relay: "http://127.0.0.1:8787",
          route: "abcdefghijklmnopqrstuvwxyz",
          seal: "abcdefghijklmnopqrstuvwxyz234567",
          code: true,
        },
      ],
    });
  });

  test("stops the search like a phone does", async () => {
    expect(await surfaceFor("?phone").ask({ kind: "stopNearby" })).toEqual({
      kind: "done",
    });
  });
});
