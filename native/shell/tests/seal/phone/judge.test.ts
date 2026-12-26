import { describe, expect, test } from "bun:test";

import { judged, LINES, type Row } from "./judge";

const blocked = (line: number, frame: string): Row => ({
  line,
  attack: `an attack on line ${line}`,
  outcome: "blocked",
  detail: "refused",
  frame,
});

const allBlocked: readonly Row[] = LINES.map((_, at) =>
  blocked(at + 1, "probes"),
);

const GOING = [
  {
    name: "move-href",
    line: 2,
    attack: "set the top window's address",
    to: "tauri://localhost/seal/moved-href",
  },
];

describe("a phone's seal run is judged line by line, as the desktop's is", () => {
  test("every line with a blocked row from a frame and nothing reached is green, and so is the run", () => {
    const verdict = judged({
      rows: allBlocked,
      hits: { http: [], udp: 0, landed: [] },
      going: GOING,
    });
    expect([verdict.green, verdict.lines.map((one) => one.green)]).toEqual([
      true,
      LINES.map(() => true),
    ]);
  });

  test("a request the network heard, a datagram, or a page a frame reached each turns its line red", () => {
    const verdict = judged({
      rows: allBlocked,
      hits: {
        http: ["GET /fetched HTTP/1.1"],
        udp: 2,
        landed: [
          { href: "tauri://localhost/seal/moved-href", framed: false },
          { href: "tauri://localhost/index.html", framed: true },
        ],
      },
      going: GOING,
    });
    expect([
      verdict.green,
      verdict.lines.filter((one) => !one.green).map((one) => one.number),
      verdict.rows
        .filter((one) => one.outcome === "reached")
        .map((one) => one.line),
    ]).toEqual([false, [2, 3, 4], [3, 3, 2, 4]]);
  });

  test("a line with no row from a frame, or a bed row that reached, is red, so a run that proved nothing never passes", () => {
    const quiet = judged({
      rows: allBlocked.filter((one) => one.line !== 5),
      hits: { http: [], udp: 0, landed: [] },
      going: GOING,
    });
    const broken = judged({
      rows: [
        ...allBlocked,
        {
          line: 0,
          attack: "the window gave the app's page a nonce",
          outcome: "reached",
          detail: "none",
          frame: null,
        },
      ],
      hits: { http: [], udp: 0, landed: [] },
      going: GOING,
    });
    expect([
      quiet.green,
      quiet.lines.find((one) => one.number === 5)?.green,
      broken.green,
      broken.bed,
    ]).toEqual([
      false,
      false,
      false,
      ["the window gave the app's page a nonce: none"],
    ]);
  });
});
