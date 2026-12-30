import { afterEach, expect, test } from "bun:test";
import { readdir, rm, writeFile } from "node:fs/promises";

import {
  mediaIdsIn,
  PAGE_PIECE_BYTES,
  questionsOf,
} from "../../../packages/protocol/src/index";
import { fakeSecretStore } from "./settings/fake";
import {
  cleanupScratch,
  firstData,
  homeCallerOn,
  realRolesCode,
  rpc,
  scratch,
  tendyToken,
} from "./test-support/compose-harness";

afterEach(cleanupScratch);

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
  "base64",
);

test("a note and a question show a video and an image from Home's machine: the app reads Tend's own copies in pieces, a Tendy cannot, and a copy no board shows goes", async () => {
  const { daemon, call } = await homeCallerOn(
    await realRolesCode(),
    fakeSecretStore(),
  );
  try {
    const folder = await scratch();
    const still = `${folder}/first frame.png`;
    const clip = `${folder}/scroll.mp4`;
    const video = Buffer.alloc(PAGE_PIECE_BYTES + 3);
    video.write("ftypmp42", 4);
    video.write("end", PAGE_PIECE_BYTES);
    await writeFile(still, PNG);
    await writeFile(clip, video);
    const data = async () => (await firstData(daemon)).data;
    const board = async (): Promise<string> =>
      (await data()).descriptions.find((one) => one.tendy === daemon.home)!
        .text;
    const kept = () => readdir(`${daemon.under}/media`);
    const read = (
      media: string,
      at: number,
      token: string | null = daemon.app,
    ) => rpc(daemon, "boards.media", token, { tendy: daemon.home, media, at });

    const noted = await call("board.note", {
      name: "motion",
      title: "Scrolling",
      statements: `Media(${JSON.stringify(clip)}, "The list scrolls")`,
    });
    expect(noted.kind).toBe("done");
    const [movie] = mediaIdsIn(await board());
    await rm(clip);
    expect(await board()).not.toContain(folder);
    expect((await read(movie!, 0)).body).toMatchObject({ total: video.length });
    expect((await read(movie!, PAGE_PIECE_BYTES)).body).toEqual({
      data: Buffer.from("end").toString("base64"),
      total: video.length,
    });
    expect((await read("../state", 0)).status).toBe(400);
    expect((await read(movie!, 0, tendyToken(daemon, 0))).status).toBe(401);

    const asked = await call("messages.ask", {
      key: "frame",
      holdsUp: "the scroll fix",
      answerWithinMinutes: 60,
      context: "The list should start at the top.",
      questions: [
        {
          question: "Does the list start in the right place?",
          options: [
            {
              label: "Yes",
              consequence: "It ships.",
              lean: true,
              whole: null,
            },
            {
              label: "No",
              consequence: "It is moved.",
              lean: false,
              whole: null,
            },
          ],
        },
      ],
      wait: { kind: "blocks" },
      argument: {
        kind: "visual",
        statements: `Media(${JSON.stringify(still)}, "The first frame")`,
      },
    });
    expect(asked.kind).toBe("queued");
    const ask = (await data()).asks.find(
      (one) => questionsOf(one).length > 0 && one.key === "frame",
    );
    const [frame] = mediaIdsIn(JSON.stringify(ask));
    expect((await read(frame!, 0)).body).toEqual({
      data: PNG.toString("base64"),
      total: PNG.length,
    });
    expect((await kept()).sort()).toEqual([frame!, movie!].sort());

    const shown = await board();
    const refused = await call("board.note", {
      name: "motion",
      title: "Scrolling",
      statements: `Media(${JSON.stringify(clip)}, "The list scrolls")`,
    });
    expect(refused.kind).toBe("refused");
    expect(await board()).toBe(shown);

    await call("board.note", {
      name: "motion",
      title: "Scrolling",
      statements: `Media(${JSON.stringify(still)}, "It starts at the top")`,
    });
    expect(await kept()).toEqual([frame!]);
    expect((await read(movie!, 0)).status).not.toBe(200);

    await rpc(daemon, "asks.dismiss", daemon.app, { ask: ask!.id });
    expect((await data()).asks.some((one) => one.id === ask!.id)).toBe(false);
    const erased = await call("board.erase", { kind: "note", name: "motion" });
    expect([erased.kind, await kept()]).toEqual(["done", []]);
  } finally {
    await daemon.stop();
  }
});
