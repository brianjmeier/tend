import { describe, expect, test } from "bun:test";

import { findTerminalLinks, parseTerminalUri } from "./links";

describe("terminal links", () => {
  test("finds http, https, mailto, localhost, and file URLs while trimming trailing prose punctuation", () => {
    const line =
      "See (https://example.com/a_(b)), http://127.0.0.1:3000/test., localhost:5299/home; mailto:dev@tend.dev!";
    const found = findTerminalLinks(line);
    expect(
      found.map((item) => ({ text: item.text, target: item.target })),
    ).toEqual([
      {
        text: "https://example.com/a_(b)",
        target: {
          kind: "web",
          href: "https://example.com/a_(b)",
          label: "https://example.com/a_(b)",
        },
      },
      {
        text: "http://127.0.0.1:3000/test",
        target: {
          kind: "web",
          href: "http://127.0.0.1:3000/test",
          label: "http://127.0.0.1:3000/test",
        },
      },
      {
        text: "localhost:5299/home",
        target: {
          kind: "web",
          href: "http://localhost:5299/home",
          label: "http://localhost:5299/home",
        },
      },
      {
        text: "mailto:dev@tend.dev",
        target: {
          kind: "web",
          href: "mailto:dev@tend.dev",
          label: "mailto:dev@tend.dev",
        },
      },
    ]);
  });

  test("finds POSIX file paths with optional line and column positions", () => {
    const line =
      "Error at /Users/dev/tend/apps/app/src/terminal/panel.tsx:42:7 and file:///tmp/output.log#L10";
    const found = findTerminalLinks(line);
    expect(found.map((item) => item.target)).toEqual([
      {
        kind: "file",
        file: {
          path: "/Users/dev/tend/apps/app/src/terminal/panel.tsx",
          position: { kind: "column", line: 42, column: 7 },
        },
        label: "/Users/dev/tend/apps/app/src/terminal/panel.tsx:42:7",
      },
      {
        kind: "file",
        file: { path: "/tmp/output.log", position: { kind: "line", line: 10 } },
        label: "/tmp/output.log",
      },
    ]);
  });

  test("rejects unsafe OSC 8 schemes like javascript and data", () => {
    expect(parseTerminalUri("javascript:alert(1)")).toBeNull();
    expect(parseTerminalUri("data:text/html,hi")).toBeNull();
    expect(parseTerminalUri("https://tend.dev/docs")).toEqual({
      kind: "web",
      href: "https://tend.dev/docs",
      label: "https://tend.dev/docs",
    });
    expect(parseTerminalUri("file:///Users/dev/notes.md")).toEqual({
      kind: "file",
      file: { path: "/Users/dev/notes.md", position: { kind: "none" } },
      label: "/Users/dev/notes.md",
    });
  });
});
