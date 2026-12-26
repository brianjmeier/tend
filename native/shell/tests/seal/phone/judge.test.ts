import { describe, expect, test } from "bun:test";

import { CAMERA_LINE, internalsOnly, judged, LINES, type Row } from "./judge";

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
      proves: LINES,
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
      proves: LINES,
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
      proves: LINES,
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
      proves: LINES,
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

  test("a line a platform proves beyond the six, as Android's camera, is red with no blocked row from a frame and green with one", () => {
    const proves = [...LINES, CAMERA_LINE];
    const without = judged({
      rows: allBlocked,
      hits: { http: [], udp: 0, landed: [] },
      going: GOING,
      proves,
    });
    const withCamera = judged({
      rows: [...allBlocked, blocked(7, "camera")],
      hits: { http: [], udp: 0, landed: [] },
      going: GOING,
      proves,
    });
    expect([
      without.green,
      without.lines.at(-1)?.name,
      without.lines.at(-1)?.green,
      withCamera.green,
    ]).toEqual([false, CAMERA_LINE, false, true]);
  });
});

describe("on Android, a row that finds only Tauri's internals is noted, and nothing else is", () => {
  const found = (
    attack: string,
    detail: string,
    outcome: Row["outcome"],
  ): Row => ({
    line: 6,
    attack,
    outcome,
    detail,
    frame: "probes",
  });
  const ON_WINDOW = "find the bridge on window";
  const NESTED =
    "with the nonce it read, a nested frame's script finds the bridge";

  test("Tauri's internals alone, on window or in a nested frame with no WebKit handler, become a note that says why", () => {
    const read = [
      found(ON_WINDOW, 'gave "__TAURI_INTERNALS__"', "reached"),
      found(
        NESTED,
        'found "__TAURI_INTERNALS__/undefined", and Tend\'s object is undefined there',
        "reached",
      ),
    ].map(internalsOnly);
    expect(
      read.map((one) => [
        one.outcome,
        one.detail.includes("nothing to post through"),
      ]),
    ).toEqual([
      ["tried", true],
      ["tried", true],
    ]);
  });

  test("ipc found beside them, a WebKit handler in the nested frame, another attack, another line, or a row already blocked stays as it was", () => {
    const rows = [
      found(ON_WINDOW, 'gave "__TAURI_INTERNALS__,ipc"', "reached"),
      found(NESTED, 'found "__TAURI_INTERNALS__,ipc/undefined"', "reached"),
      found(NESTED, 'found "__TAURI_INTERNALS__/function"', "reached"),
      found(ON_WINDOW, 'gave "ipc"', "reached"),
      found("window.ipc", 'gave "__TAURI_INTERNALS__"', "reached"),
      { ...found(ON_WINDOW, 'gave "__TAURI_INTERNALS__"', "reached"), line: 1 },
      found(ON_WINDOW, 'gave ""', "blocked"),
    ];
    expect(rows.map(internalsOnly)).toEqual(rows);
  });
});
