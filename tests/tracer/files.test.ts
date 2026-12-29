import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  chmod,
  mkdtemp,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";

import { lines } from "../../packages/programs/src/lines";
import {
  PIECE_BYTES,
  RoleId,
  SayId,
  startedBy,
  type Answer,
  type KeptFile,
  type TendyLine,
  type TranscriptPage,
  type TranscriptRow,
} from "../../packages/protocol/src/index";
import { installUnder } from "../../packages/world/src/install";
import {
  CODE,
  DAEMON_ENV,
  MAIN,
  PROGRAM,
  programmed,
  sender,
  standingIn,
  waiting,
  type Waiting,
} from "./daemon";

const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

const NOTES = Uint8Array.from(
  { length: PIECE_BYTES + PIECE_BYTES / 2 },
  (_, n) => 97 + (n % 26),
);

type Running = {
  readonly daemon: Bun.Subprocess<"ignore", "pipe", "inherit">;
  readonly rpc: (procedure: string, input: unknown) => Promise<unknown>;
  readonly waits: Waiting;
};

type Seen = {
  readonly pieces: readonly number[];
  readonly said: Answer;
  readonly prompt: unknown;
  readonly path: string;
  readonly heldBytes: Uint8Array;
  readonly before: readonly TranscriptRow[];
  readonly after: readonly TranscriptRow[];
  readonly stillThere: Uint8Array;
  readonly forgotten: Answer;
  readonly gone: boolean;
};

const exists = (path: string): Promise<boolean> =>
  stat(path).then(
    () => true,
    () => false,
  );

const daemonOn = async (under: string, program: string): Promise<Running> => {
  const socket = installUnder(under).socket;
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
  const first = await lines(daemon.stdout).next();
  if (first.done || !first.value.includes(socket))
    throw new Error(
      `the daemon did not say it listens on ${socket}: ${first.value ?? "it ended"}`,
    );
  const app = await readFile(`${under}/credentials/app`, "utf8");
  await programmed(socket, app, standingIn(program, ["local"]));
  const send = sender(socket);
  return {
    daemon,
    rpc: async (procedure, input) =>
      (await send("POST", `/v1/rpc/${procedure}`, app, input)).body,
    waits: await waiting(socket, app, AbortSignal.timeout(80_000)),
  };
};

const stopped = async (running: Running): Promise<void> => {
  running.daemon.kill("SIGTERM");
  await running.daemon.exited;
};

const uploaded = async (
  running: Running,
  tendy: string,
  name: string,
  mimeType: string,
  bytes: Uint8Array,
  pieces: number[],
): Promise<KeptFile> => {
  const upload = crypto.randomUUID();
  const begun = (await running.rpc("files.begin", {
    tendy,
    upload,
    name,
    mimeType,
    sizeBytes: bytes.byteLength,
  })) as { readonly kind: string };
  if (begun.kind !== "begun")
    throw new Error(`files.begin: ${JSON.stringify(begun)}`);
  for (let offset = 0; offset < bytes.byteLength; offset += PIECE_BYTES) {
    const piece = bytes.subarray(offset, offset + PIECE_BYTES);
    pieces.push(piece.byteLength);
    const appended = (await running.rpc("files.append", {
      tendy,
      upload,
      offset,
      data: Buffer.from(piece).toString("base64"),
    })) as { readonly kind: string };
    if (appended.kind !== "appended")
      throw new Error(`files.append: ${JSON.stringify(appended)}`);
  }
  const done = (await running.rpc("files.complete", {
    tendy,
    upload,
  })) as { readonly kind: string; readonly file: KeptFile };
  if (done.kind !== "kept")
    throw new Error(`files.complete: ${JSON.stringify(done)}`);
  return done.file;
};

const rowsOf = async (
  running: Running,
  tendy: string,
): Promise<readonly TranscriptRow[]> =>
  (
    (await running.rpc("tendies.transcript", {
      tendy,
      at: null,
    })) as TranscriptPage
  ).rows
    .map((one) => one.row)
    .filter((row) => row.kind !== "turn");

const answered = (
  running: Running,
  tendy: string,
): Promise<readonly TranscriptRow[]> =>
  running.waits.until(
    `${tendy}'s answer`,
    () => rowsOf(running, tendy),
    (rows) => rows.some((row) => row.kind === "agent"),
  );

const ran = async (root: string): Promise<Seen> => {
  const under = `${root}/u`;
  const program = `${root}/program`;
  await writeFile(program, PROGRAM);
  await chmod(program, 0o755);
  const first = await daemonOn(under, program);
  const kept: Running[] = [first];
  try {
    const home = (
      (await first.rpc("tendies.list", {})) as readonly TendyLine[]
    ).find((one) => one.parent === null)!;
    await first.rpc("settings.write", {
      tendy: home.id,
      id: "gate.safety",
      path: [],
      value: "yolo",
      typed: "let every call through",
    });
    const tendy = startedBy(
      (await first.rpc("tendies.start", {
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
    if (tendy === null)
      throw new Error("tendies.start did not start a Builder");
    const pieces: number[] = [];
    const notes = await uploaded(
      first,
      tendy,
      "notes.txt",
      "text/plain",
      NOTES,
      pieces,
    );
    const image = await uploaded(
      first,
      tendy,
      "dot.png",
      "image/png",
      PNG,
      pieces,
    );
    const said = (await first.rpc("tendies.say", {
      tendy,
      words: "read these",
      id: "say-files",
      goes: "now",
      files: [notes.id, image.id],
      pointed: [],
    })) as Answer;
    const before = await answered(first, tendy);
    const work = `${under}/work/${tendy}`;
    const prompt = JSON.parse(
      (await readFile(`${work}/prompts-seen`, "utf8"))
        .trim()
        .split("\n")
        .at(-1)!,
    ) as unknown;
    const path = `${under}/conversations/${tendy}/files/${notes.id}`;
    const heldBytes = new Uint8Array(await readFile(path));
    await stopped(first);

    const second = await daemonOn(under, program);
    kept.push(second);
    const after = await rowsOf(second, tendy);
    const stillThere = new Uint8Array(await readFile(path));
    await second.rpc("tendies.end", { tendy, why: "done" });
    const forgotten = (await second.rpc("tendies.forget", { tendy })) as Answer;
    const gone = !(await exists(`${under}/conversations/${tendy}/files`));
    await stopped(second);
    return {
      pieces,
      said,
      prompt,
      path,
      heldBytes,
      before,
      after,
      stillThere,
      forgotten,
      gone,
    };
  } finally {
    kept.forEach((one) => one.daemon.kill("SIGKILL"));
  }
};

let root = "";
let seen: Seen | null = null;

beforeAll(async () => {
  root = await mkdtemp(`${tmpdir()}/tend-files-`);
  seen = await ran(root);
}, 90_000);

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

const PERSON: TranscriptRow = {
  kind: "person",
  words: "read these",
  id: SayId.spelled("say-files"),
  files: [
    { name: "notes.txt", mimeType: "text/plain", sizeBytes: NOTES.byteLength },
    { name: "dot.png", mimeType: "image/png", sizeBytes: PNG.byteLength },
  ],
  pointed: [],
  how: { kind: "typed", from: "here" },
};

describe("the tracer: a file given to a Tendy, through one real daemon and the Claude Code stand-in", () => {
  test("is uploaded in pieces of at most 1 MiB and kept byte for byte under the Tendy's own folder", () => {
    const { pieces, heldBytes, path } = seen!;
    expect(pieces).toEqual([PIECE_BYTES, PIECE_BYTES / 2, PNG.byteLength]);
    expect(heldBytes).toEqual(NOTES);
    expect(path).toContain("/conversations/");
  });

  test("said with words, the program takes the frame the real one takes: the words and the manifest naming the file's path, then the image inline", () => {
    const { said, prompt, path } = seen!;
    expect(said.kind).toBe("done");
    expect(prompt).toEqual({
      role: "user",
      content: [
        {
          type: "text",
          text: `read these\n\n[tend attachments]\n[Attached file "notes.txt" (text/plain, ${NOTES.byteLength} bytes) is saved at: ${path}]`,
        },
        {
          type: "image",
          source: {
            type: "base64",
            media_type: "image/png",
            data: Buffer.from(PNG).toString("base64"),
          },
        },
      ],
    });
  });

  test("the row names the files, and after the daemon is stopped and started the row still names them and the file is still there", () => {
    const { before, after, stillThere } = seen!;
    expect(before.find((row) => row.kind === "person")).toEqual(PERSON);
    expect(after.find((row) => row.kind === "person")).toEqual(PERSON);
    expect(stillThere).toEqual(NOTES);
  });

  test("forgetting the Tendy removes its files", () => {
    const { forgotten, gone } = seen!;
    expect([forgotten.kind, gone]).toEqual(["done", true]);
  });
});
