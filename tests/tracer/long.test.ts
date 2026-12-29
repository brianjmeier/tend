import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";

import { lines } from "../../packages/programs/src/lines";
import {
  RoleId,
  SayId,
  startedBy,
  type Answer,
  type Cursor,
  SEGMENT_BYTES,
  type Row,
  type TendyLine,
  type TranscriptPage,
  type WholeSegment,
} from "../../packages/protocol/src/index";
import { installUnder } from "../../packages/world/src/install";
import {
  DAEMON_ENV,
  CODE,
  MAIN,
  PROGRAM,
  programmed,
  sender,
  standingIn,
  waiting,
} from "./daemon";

const TURNS = 55;
const SEQ = 20_000;
const WRITTEN = `${Array.from({ length: SEQ }, (_, at) => String(at + 1)).join("\n")}\n`;

type Seen = {
  readonly pages: readonly (readonly number[])[];
  readonly cursors: readonly (Cursor | null)[];
  readonly rows: readonly Row[];
  readonly whole: string;
  readonly nexts: readonly (number | null)[];
};

let root = "";
let seen: Seen | null = null;

const ran = async (): Promise<Seen> => {
  const under = `${root}/u`;
  const socket = installUnder(under).socket;
  const program = `${root}/program`;
  await writeFile(program, PROGRAM);
  await chmod(program, 0o755);
  const daemon = Bun.spawn(
    [
      process.execPath,
      MAIN,
      "--under",
      under,
      "--code",
      CODE,
      "--build",
      "tracer",
    ],
    { env: DAEMON_ENV, stdin: "ignore", stdout: "pipe", stderr: "inherit" },
  );
  try {
    const first = await lines(daemon.stdout).next();
    if (first.done || !first.value.includes(socket))
      throw new Error(
        `the daemon did not say it listens on ${socket}: ${first.value ?? "it ended"}`,
      );
    const app = await readFile(`${under}/credentials/app`, "utf8");
    await programmed(socket, app, standingIn(program, ["local"]));
    const send = sender(socket);
    const waits = await waiting(socket, app, AbortSignal.timeout(80_000));
    const rpc = async (procedure: string, input: unknown): Promise<unknown> =>
      (await send("POST", `/v1/rpc/${procedure}`, app, input)).body;
    const home = ((await rpc("tendies.list", {})) as readonly TendyLine[]).find(
      (one) => one.parent === null,
    )!;
    await rpc("settings.write", {
      tendy: home.id,
      id: "gate.safety",
      path: [],
      value: "yolo",
      typed: "let every call through",
    });
    const started = startedBy(
      (await rpc("tendies.start", {
        role: RoleId.spelled("builder"),
        parent: home.id,
        name: null,
        brief: "",
        machine: "local",
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      })) as Answer,
    );
    if (started === null)
      throw new Error("tendies.start did not start a Builder");
    const page = async (at: Cursor | null): Promise<TranscriptPage> =>
      (await rpc("tendies.transcript", {
        tendy: started,
        at,
      })) as TranscriptPage;
    const answered = async (words: string): Promise<void> => {
      await waits.until(
        `a reply saying ${words}`,
        () => page(null),
        (newest) =>
          newest.rows.some(
            (one) => one.row.kind === "agent" && one.row.words.includes(words),
          ),
      );
    };
    const turn = async (
      n: number,
      words: string,
      reply: string,
    ): Promise<void> => {
      await rpc("tendies.say", {
        tendy: started,
        words,
        id: SayId.spelled(`say-long-${n}`),
        goes: "now",
        files: [],
        pointed: [],
      });
      await answered(reply);
    };
    await turn(0, `run \`seq 1 ${SEQ}\``, `I ran \`seq 1 ${SEQ}\``);
    for (let n = 1; n <= TURNS; n += 1)
      await turn(n, `hello ${n}`, `hello ${n}`);

    const pages: (readonly number[])[] = [];
    const cursors: (Cursor | null)[] = [];
    const rows: Row[] = [];
    let at: Cursor | null = null;
    do {
      const read: TranscriptPage = await page(at);
      cursors.push(at);
      pages.push(read.rows.map((one) => one.n));
      rows.unshift(...read.rows);
      at = read.older;
    } while (at !== null);

    const cut = rows.find(
      (one) => one.row.kind === "tool" && one.row.cut.kind === "cut",
    );
    if (cut === undefined) throw new Error("no tool row was cut");
    const pieces: string[] = [];
    const nexts: (number | null)[] = [];
    let from: number | null = 0;
    while (from !== null) {
      const segment = (await rpc("tendies.whole", {
        tendy: started,
        row: cut.n,
        part: "output",
        from,
      })) as WholeSegment;
      pieces.push(segment.text);
      nexts.push(segment.next);
      from = segment.next;
    }
    daemon.kill("SIGTERM");
    await daemon.exited;
    return { pages, cursors, rows, whole: pieces.join(""), nexts };
  } finally {
    daemon.kill("SIGKILL");
  }
};

describe("the tracer: a long conversation read whole", () => {
  beforeAll(async () => {
    root = await mkdtemp(`${tmpdir()}/tend-long-`);
    seen = await ran();
  }, 120_000);

  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  test("the newest page is read, then each earlier page by its cursor down to the first row, with no row twice", () => {
    const got = seen!;
    const numbers = got.rows.map((one) => one.n);
    expect([
      got.pages.length > 3,
      got.cursors[0],
      got.cursors
        .slice(1)
        .every(
          (cursor, at) =>
            cursor?.kind === "before" && cursor.row === got.pages[at]![0],
        ),
      numbers,
    ]).toEqual([
      true,
      null,
      true,
      Array.from({ length: numbers.length }, (_, at) => at),
    ]);
  });

  test("the tool output past the cap is cut on its row and read back whole, in segments, equal to what the program wrote", () => {
    const got = seen!;
    const cut = got.rows.find(
      (one) => one.row.kind === "tool" && one.row.cut.kind === "cut",
    )!;
    const bytes = new TextEncoder().encode(WRITTEN).length;
    const shown =
      cut.row.kind === "tool"
        ? new TextEncoder().encode(cut.row.output).length
        : 0;
    expect([
      cut.row.kind === "tool" ? cut.row.cut : null,
      got.whole === WRITTEN,
      got.nexts,
    ]).toEqual([
      {
        kind: "cut",
        bytes: bytes - shown,
        lines: expect.any(Number),
        rest: { kind: "kept", bytes },
      },
      true,
      [SEGMENT_BYTES, null],
    ]);
  });
});
