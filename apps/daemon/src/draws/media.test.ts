import { describe, expect, test } from "bun:test";

import {
  MEDIA_BYTES,
  mediaIdsIn,
  type Answer,
} from "../../../../packages/protocol/src/index";
import { done } from "../../../../packages/tend/src/answers";
import type { Describing } from "../../../../packages/tend/src/describe";
import { FAKE_START, fakeWorld } from "../../../../packages/world/src/fake";
import type { Files } from "../../../../packages/world/src/index";
import { mediaFiles } from "./media";

const KEPT = "/home/someone/tend/media";
const encoder = new TextEncoder();
const GIF = encoder.encode("GIF89a, a gate opening");
const MP4 = encoder.encode("\0\0\0\x18ftypmp42, a van arriving");

const sha256 = async (bytes: Uint8Array): Promise<Uint8Array> =>
  new Bun.CryptoHasher("sha256").update(bytes).digest();

const opened = async (files: (own: Files) => Files = (own) => own) => {
  const { world } = fakeWorld(FAKE_START);
  await world.files.writeAtomic("/tmp/gate.gif", GIF);
  await world.files.writeAtomic("/tmp/van.mp4", MP4);
  const boards = new Map<string, string>();
  const reported: string[] = [];
  const media = mediaFiles(
    { files: files(world.files), digest: sha256 },
    KEPT,
    () => new Set([...boards.values()].flatMap(mediaIdsIn)),
    (what) => void reported.push(what),
  );
  const draw = (board: string, statements: string): Promise<Answer> =>
    media.describing({ kind: "statements", statements }, async (kept) => {
      boards.set(board, statementsOf(kept));
      return done("drawn", board);
    });
  const kept = async (): Promise<readonly string[]> =>
    (await world.files.kind(KEPT)).kind === "folder"
      ? (await world.files.list(KEPT)).map((path) =>
          path.slice(path.lastIndexOf(".")),
        )
      : [];
  return { world, media, boards, draw, kept, reported };
};

const statementsOf = (describing: Describing): string =>
  describing.kind === "unnote" ? "" : describing.statements;

const whyOf = (answer: Answer): string =>
  answer.kind === "refused" ? answer.refusal.why : answer.kind;

describe("a file a board shows", () => {
  test("is copied and named by what it holds, so a later change to it or its going changes nothing drawn", async () => {
    const { world, media, boards, draw } = await opened();
    await draw("fern", 'Media("/tmp/gate.gif", "The gate")');
    await world.files.remove("/tmp/gate.gif");
    const [name] = mediaIdsIn(boards.get("fern")!);
    expect(boards.get("fern")).toBe(`Media("${name}", "The gate")`);
    const read = await media.piece(name!, 0);
    expect(
      read.kind === "piece" && [
        Buffer.from(read.piece.data, "base64").toString(),
        read.piece.total,
      ],
    ).toEqual([new TextDecoder().decode(GIF), GIF.length]);
  });

  test("is kept once for every board that shows it, and goes once none does", async () => {
    const { boards, draw, kept } = await opened();
    await draw("fern", 'Media("/tmp/gate.gif", "The gate")');
    const [name] = mediaIdsIn(boards.get("fern")!);
    expect(whyOf(await draw("moss", `Media("${name}", "Sent on")`))).toBe(
      "done",
    );
    boards.delete("fern");
    await draw("alder", 'Media("/tmp/van.mp4", "The van")');
    expect([...(await kept())].sort()).toEqual([".gif", ".mp4"]);
    boards.delete("moss");
    await draw("alder", 'Media("/tmp/van.mp4", "The van")');
    expect(await kept()).toEqual([".mp4"]);
  });

  test("goes with a sweep once its board no longer shows it", async () => {
    const { media, boards, draw, kept } = await opened();
    await draw("fern", 'Media("/tmp/gate.gif", "The gate")');
    boards.clear();
    await media.sweep();
    expect(await kept()).toEqual([]);
  });

  test("is kept while it is being drawn, though another drawing ends first, and neither waits for the other", async () => {
    const { media, boards, draw, kept } = await opened();
    const slow = Promise.withResolvers<void>();
    const begun = Promise.withResolvers<void>();
    const fern = media.describing(
      {
        kind: "statements",
        statements: 'Media("/tmp/gate.gif", "The gate")',
      },
      async (written) => {
        begun.resolve();
        await slow.promise;
        boards.set("fern", statementsOf(written));
        return done("drawn", "fern");
      },
    );
    await begun.promise;
    await draw("moss", 'Media("/tmp/van.mp4", "The van")');
    expect([...(await kept())].sort()).toEqual([".gif", ".mp4"]);
    slow.resolve();
    await fern;
    expect([...(await kept())].sort()).toEqual([".gif", ".mp4"]);
  });

  test("of a drawing on a question is kept the same way", async () => {
    const { media } = await opened();
    const asked: string[] = [];
    await media.asking(
      {
        argument: {
          kind: "visual",
          statements: 'Media("/tmp/van.mp4", "The van")',
        },
      },
      async ({ argument }) => {
        if (argument.kind === "visual") asked.push(argument.statements);
        return done("asked", "ask-1");
      },
    );
    expect(asked[0]).toMatch(/^Media\("media-[0-9a-f]{64}\.mp4", "The van"\)$/);
  });
});

describe("a drawing is refused whole, with nothing drawn and nothing kept", () => {
  const refusal = async (
    source: string,
    files?: (own: Files) => Files,
  ): Promise<string> => {
    const { world, boards, draw, kept } = await opened(files);
    await world.files.createDirAll("/tmp/folder.png");
    await world.files.writeAtomic("/tmp/not.png", GIF);
    const why = whyOf(
      await draw(
        "fern",
        `Stack("stack", [Media("/tmp/gate.gif", "One"), Media(${source}, "Two")])`,
      ),
    );
    expect([boards.size, await kept()]).toEqual([0, []]);
    return why;
  };

  test("when a file is not there, is not a plain file, is not an image or a video, or does not hold what its ending says", async () => {
    expect([
      await refusal('"/tmp/gone.png"'),
      await refusal('"/tmp/folder.png"'),
      await refusal('"/tmp/not.png"'),
    ]).toEqual([
      "there is no file /tmp/gone.png on this machine",
      "/tmp/folder.png is not a regular file",
      "/tmp/not.png does not hold image/png: give it the ending of what it holds, or convert it",
    ]);
    for (const source of ['"gate.png"', '"/etc/passwd"', "clip"])
      expect(await refusal(source)).toContain("absolute path of a PNG");
  });

  test("when a file is over the most Media holds", async () => {
    expect(
      await refusal('"/tmp/van.mp4"', (own) => ({
        ...own,
        readRegular: async (path, most) =>
          path === "/tmp/van.mp4"
            ? { kind: "over", size: MEDIA_BYTES + 1 }
            : own.readRegular(path, most),
      })),
    ).toBe(
      "/tmp/van.mp4 is 65 MiB, and Media holds at most 64 MiB: compress it or cut it into clips",
    );
  });

  test("when a card names a file another machine keeps", async () => {
    const { media } = await opened();
    const drawn: string[] = [];
    const answer = await media.cards(
      [
        {
          name: "gate",
          title: "Gate",
          statements: `Media("media-${"0".repeat(64)}.png", "The gate")`,
        },
      ],
      async (cards) => {
        drawn.push(...cards.map((card) => card.name));
        return "landed";
      },
      whyOf,
    );
    expect(answer).toContain("A card sent to another machine cannot carry");
    expect(drawn).toEqual([]);
  });

  test("when Tend cannot write its copy", async () => {
    expect(
      await refusal('"/tmp/van.mp4"', (own) => ({
        ...own,
        writeAtomic: async () => {
          throw new Error("the disk is full");
        },
      })),
    ).toContain("the disk is full");
  });
});
