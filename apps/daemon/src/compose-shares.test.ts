import { afterEach, expect, test } from "bun:test";
import { cp, readFile, writeFile } from "node:fs/promises";

import {
  NONE,
  STOP_GRACE_MS,
  type Capabilities,
} from "../../../packages/programs/src/index";
import { YES_OR_NO } from "../../../packages/programs/src/fake";
import type { Json, ProcedureName } from "../../../packages/protocol/src/index";
import { realWorld } from "../../../packages/world/src/real";
import type { World } from "../../../packages/world/src/index";
import {
  ACCEPTANCE,
  cleanupScratch,
  helperStandIn,
  homeOf,
  imported,
  leapingClock,
  realBuild,
  rowsOf,
  rpc,
  rpcAnswer,
  send,
  sayOf,
  scratch,
  SDK,
  startedOn,
  tendyToken,
  until,
} from "./test-support/compose-harness";

afterEach(cleanupScratch);

const STEERS: Capabilities = { ...NONE, steer: true };

const SECOND = 1_000;

const RECORDING = {
  name: "clip.m4a",
  mimeType: "audio/mp4",
  bytes: "the recording",
};
const PICTURE = {
  name: "shot.png",
  mimeType: "image/png",
  bytes: "the picture",
};

type Shared = typeof RECORDING;

const RECEIVER = `import { defineToolkit, done } from "tend"

export default defineToolkit({
  id: "slow",
  name: "Slow",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {
    receiveShare: {
      says: "Looks at a share for a while and passes it on.",
      input: { id: "string", text: "string", files: { type: "array", items: { type: "object", properties: { name: "string", mimeType: "string", sizeBytes: "number", path: "string" } } } },
      onlyReads: true,
      calledBy: "anyone",
      call: async () => {
        while (!(globalThis as { shareLooked?: boolean }).shareLooked) await new Promise((next) => setImmediate(next))
        return done("pass", true)
      },
    },
  },
  listens: [],
  words: {}, publishes: {},
  base: false,
  supervises: null,
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
})
`;

const looking = globalThis as { shareLooked?: boolean };

/** Home with a toolkit that holds every share until the test lets it pass. */
const slowReceiver = async (): Promise<string> => {
  looking.shareLooked = false;
  const code = await scratch();
  await cp(ACCEPTANCE, code, { recursive: true });
  await writeFile(`${code}/toolkits/slow.ts`, RECEIVER);
  const role = `${code}/roles/gardener.ts`;
  await writeFile(
    role,
    (await readFile(role, "utf8")).replace(
      `"pantry.take"`,
      `"pantry.take", "slow.receiveShare"`,
    ),
  );
  return code;
};

/** Holds the first private write of a path the test names until it lets it go. */
const heldWrite = (holds: (path: string) => boolean) => {
  const gate = Promise.withResolvers<void>();
  const reached = Promise.withResolvers<void>();
  return {
    reached: reached.promise,
    release: () => gate.resolve(),
    over: (world: World): World => ({
      ...world,
      files: {
        ...world.files,
        writePrivate: async (path, bytes) => {
          if (holds(path)) {
            reached.resolve();
            await gate.promise;
          }
          return world.files.writePrivate(path, bytes);
        },
      },
    }),
  };
};

const homeAtWork = async (
  can: Capabilities,
  code: string = ACCEPTANCE,
  over: (world: World) => World = (world) => world,
) => {
  const clock = leapingClock();
  const daemon = await startedOn(
    helperStandIn(over({ ...realWorld(), clock })),
    code,
    (under) =>
      code === ACCEPTANCE ? imported : realBuild(`${under}/builds`, SDK),
    can,
    "yolo",
  );
  const home = await homeOf(daemon);
  const call = async (name: ProcedureName, input: Json) => {
    const { status, body } = await rpc(
      daemon,
      name as never,
      daemon.app,
      input as never,
    );
    expect(status).toBe(200);
    return body as {
      readonly kind: string;
      readonly file: { readonly id: string };
    };
  };
  const begin = async (
    { name, mimeType, bytes }: Shared,
    upload: string = crypto.randomUUID(),
  ) => {
    await call("shares.begin", {
      upload,
      name,
      mimeType,
      sizeBytes: bytes.length,
    });
    return upload;
  };
  const finish = async (upload: string, { bytes }: Shared) => {
    await call("shares.append", {
      upload,
      offset: 0,
      data: Buffer.from(bytes).toString("base64"),
    });
    return (await call("shares.complete", { upload })).file.id;
  };
  const given = () =>
    daemon.program.deliveries().map(({ mode, text, attachments }) => ({
      mode,
      text,
      files: attachments.map((one) => one.name),
    }));
  const givenOnce = (count: number) =>
    until(
      async () => given(),
      (all) => all.length >= count,
    );
  return {
    clock,
    home,
    program: daemon.program,
    given,
    givenOnce,
    begin,
    finish,
    rows: () => rowsOf(daemon, home),
    shareWords: (id: string, text: string) =>
      call("shares.receive", { id, text }),
    shareFiles: (id: string, text: string, files: readonly string[]) =>
      call("shares.media", { id, text, files }),
    types: (words: string, goes: "now" | "after") =>
      call("tendies.say", {
        tendy: home,
        words,
        id: sayOf(words),
        goes,
        files: [],
        pointed: [],
      }),
    asks: async () =>
      (await rpcAnswer(daemon, "asks.list", daemon.app, {})).length,
    /** What one of Home's own calls to a tool of Tend's answers, as its program reads it. */
    calls: async () => {
      const { content, structuredContent } = (
        (
          await send(daemon, "POST", "/v1/mcp", tendyToken(daemon, 0), {
            jsonrpc: "2.0",
            id: 1,
            method: "tools/call",
            params: { name: "settings_read", arguments: {} },
          })
        ).body as {
          readonly result: {
            readonly content: readonly {
              readonly type: string;
              readonly text: string;
            }[];
            readonly structuredContent: {
              readonly comingFromThePerson?: string;
            };
          };
        }
      ).result;
      return {
        added: content.slice(1).map((one) => one.text),
        beside: structuredContent.comingFromThePerson,
      };
    },
    stops: () => call("tendies.stop", { tendy: home }),
    resume: () => call("tendies.resume", { tendy: home }),
    startOver: () => call("tendies.startOver", { tendy: home }),
    idle: () =>
      until(
        () => call("tendies.state", { tendy: home }),
        (state) => state.kind === "idle",
      ),
    end: () => daemon.stop(),
  };
};

test("a share with files that arrives while Home works on an earlier one reaches that turn, still marked as untrusted, and Home knows of its files from the moment they set out", async () => {
  const m = await homeAtWork(STEERS);
  try {
    m.program.play([
      { kind: "pause" },
      { kind: "say", text: "I have the recording and the picture." },
    ]);
    expect((await m.shareWords("share-1", "Look at this one.")).kind).toBe(
      "done",
    );
    await m.givenOnce(1);
    m.clock.leap(15 * SECOND);
    const recording = await m.begin(RECORDING);
    expect((await m.givenOnce(2)).at(-1)).toEqual({
      mode: "steer",
      text: 'The person is sharing "clip.m4a" (an untrusted name), still uploading. Look for the files in a later message.',
      files: [],
    });
    const files = [await m.finish(recording, RECORDING)];
    files.push(await m.finish(await m.begin(PICTURE), PICTURE));
    expect(m.given()).toHaveLength(2);
    m.clock.leap(30 * SECOND);
    expect(
      (await m.shareFiles("share-2", "What I heard and saw.", files)).kind,
    ).toBe("done");
    const inTurn = m.given().at(-1)!;
    expect([inTurn.mode, inTurn.files]).toEqual([
      "steer",
      ["clip.m4a", "shot.png"],
    ]);
    expect(inTurn.text).toContain("What I heard and saw.");
    expect(inTurn.text).toContain("untrusted source material");
    m.clock.leap(69 * SECOND);
    m.program.carryOn();
    await m.idle();
    expect(m.given().filter((one) => one.mode === "prompt")).toHaveLength(1);
    expect(
      (await m.rows()).flatMap((row) =>
        row.kind === "mail" && row.about.kind === "shared"
          ? [row.about.files.map((file) => file.name)]
          : [],
      ),
    ).toEqual([[], ["clip.m4a", "shot.png"]]);
  } finally {
    await m.end();
  }
});

test("a program that takes no words in a turn hears on its next call to Tend, once, that a share is on its way, nothing once it waits, and gets the share as its next turn", async () => {
  const m = await homeAtWork(NONE);
  try {
    m.program.play([{ kind: "pause" }]);
    await m.types("Water the ferns.", "now");
    await m.givenOnce(1);
    const picture = await m.begin(PICTURE);
    const coming =
      'The person is sharing "shot.png" (an untrusted name), still uploading. Look for the files in a later message.';
    expect([await m.calls(), await m.calls()]).toEqual([
      { added: [coming], beside: coming },
      { added: [], beside: undefined },
    ]);
    const files = [await m.finish(picture, PICTURE)];
    await m.shareFiles("share-1", "This fern.", files);
    expect(await m.calls()).toEqual({ added: [], beside: undefined });
    expect(m.given()).toHaveLength(1);
    m.program.carryOn();
    expect((await m.givenOnce(2)).at(-1)).toMatchObject({
      mode: "prompt",
      text: expect.stringMatching(/^The person shared this from their phone\./),
      files: ["shot.png"],
    });
  } finally {
    await m.end();
  }
});

test("words typed while files are still on their way tell the turn they start of those files", async () => {
  const m = await homeAtWork(NONE);
  try {
    m.program.play([{ kind: "pause" }]);
    await m.begin(RECORDING);
    await m.types("Did you hear it?", "now");
    expect((await m.givenOnce(1))[0]!.text).toBe(
      'The person is sharing "clip.m4a" (an untrusted name), still uploading. Look for the files in a later message.\n\nDid you hear it?',
    );
  } finally {
    await m.end();
  }
});

test("a share after the person's Stop starts a turn, as typed words do", async () => {
  const m = await homeAtWork(STEERS);
  try {
    m.program.play([{ kind: "pause" }]);
    await m.types("Water the ferns.", "now");
    await m.givenOnce(1);
    await m.stops();
    m.program.carryOn();
    await m.idle();
    const files = [await m.finish(await m.begin(PICTURE), PICTURE)];
    await m.shareFiles("share-1", "This fern.", files);
    expect((await m.givenOnce(2)).at(-1)).toMatchObject({
      mode: "prompt",
      text: expect.stringMatching(/^The person shared this from their phone\./),
      files: ["shot.png"],
    });
  } finally {
    await m.end();
  }
});

test("a share still uploading when the person pressed Stop waits behind that Stop", async () => {
  const m = await homeAtWork(STEERS);
  try {
    m.program.play([{ kind: "pause" }]);
    await m.types("Water the ferns.", "now");
    await m.givenOnce(1);
    const picture = await m.begin(PICTURE);
    await m.givenOnce(2);
    await m.stops();
    m.program.carryOn();
    await m.idle();
    const files = [await m.finish(picture, PICTURE)];
    await m.shareFiles("share-1", "This fern.", files);
    await m.idle();
    expect(m.given()).toHaveLength(2);
    await m.types("Go on.", "now");
    expect((await m.givenOnce(3))[2]!.files).toEqual(["shot.png"]);
  } finally {
    await m.end();
  }
});

test("a share caught on its way by the person's Stop still waits behind it when its line drops and its upload is begun again", async () => {
  const m = await homeAtWork(STEERS);
  try {
    m.program.play([{ kind: "pause" }]);
    await m.types("Water the ferns.", "now");
    await m.givenOnce(1);
    const picture = await m.begin(PICTURE);
    await m.givenOnce(2);
    await m.stops();
    m.program.carryOn();
    await m.idle();
    await m.begin(PICTURE, picture);
    const files = [await m.finish(picture, PICTURE)];
    await m.shareFiles("share-1", "This fern.", files);
    await m.idle();
    expect(m.given()).toHaveLength(2);
  } finally {
    await m.end();
  }
});

test("a share that stalled for a minute before the person's Stop waits behind it, though its upload finishes after", async () => {
  const m = await homeAtWork(STEERS);
  try {
    m.program.play([{ kind: "pause" }]);
    await m.types("Water the ferns.", "now");
    await m.givenOnce(1);
    const picture = await m.begin(PICTURE);
    await m.givenOnce(2);
    m.clock.leap(61 * SECOND);
    await m.stops();
    m.program.carryOn();
    await m.idle();
    const files = [await m.finish(picture, PICTURE)];
    await m.shareFiles("share-1", "This fern.", files);
    await m.idle();
    expect(m.given()).toHaveLength(2);
  } finally {
    await m.end();
  }
});

test("a share whose first file is still being taken when the person presses Stop waits behind it", async () => {
  const write = heldWrite(
    (path) => path.includes("/files/.") && path.endsWith(".json"),
  );
  const m = await homeAtWork(STEERS, ACCEPTANCE, write.over);
  try {
    m.program.play([{ kind: "pause" }]);
    await m.types("Water the ferns.", "now");
    await m.givenOnce(1);
    const begun = m.begin(PICTURE);
    await write.reached;
    const stopping = m.stops();
    await m.idle();
    write.release();
    await stopping;
    const files = [await m.finish(await begun, PICTURE)];
    await m.shareFiles("share-1", "This fern.", files);
    await m.idle();
    expect(m.given()).toHaveLength(1);
  } finally {
    write.release();
    await m.end();
  }
});

test.each([true, false])(
  "a share a toolkit still looks at when the person presses Stop waits behind it once the toolkit passes it on; with files: %p",
  async (withFiles) => {
    const m = await homeAtWork(STEERS, await slowReceiver());
    try {
      m.program.play([{ kind: "pause" }]);
      await m.types("Water the ferns.", "now");
      await m.givenOnce(1);
      const shared = withFiles
        ? m.shareFiles("share-1", "This fern.", [
            await m.finish(await m.begin(PICTURE), PICTURE),
          ])
        : m.shareWords("share-1", "This fern.");
      const before = withFiles ? 2 : 1;
      await m.givenOnce(before);
      await m.stops();
      m.program.carryOn();
      await m.idle();
      looking.shareLooked = true;
      expect((await shared).kind).toBe("done");
      await m.idle();
      expect(m.given()).toHaveLength(before);
      await m.types("Go on.", "now");
      expect((await m.givenOnce(before + 1))[before]!.text).toContain(
        "This fern.",
      );
    } finally {
      looking.shareLooked = true;
      await m.end();
    }
  },
);

test("a share sent before a Stop its program ignored waits behind it in the program Tend starts after", async () => {
  const m = await homeAtWork(STEERS);
  try {
    m.program.play([{ kind: "pause" }]);
    await m.types("Water the ferns.", "now");
    await m.givenOnce(1);
    const picture = await m.begin(PICTURE);
    await m.givenOnce(2);
    for (let n = 0; n < 5; n += 1) m.program.refuseStop("not now");
    const other = m.clock.armedFor(STOP_GRACE_MS);
    const stopping = m.stops();
    await until(
      async () => m.clock.armedFor(STOP_GRACE_MS),
      (armed) => armed > other,
    );
    m.clock.leap(STOP_GRACE_MS + SECOND);
    await stopping;
    const files = [await m.finish(picture, PICTURE)];
    await m.shareFiles("share-1", "This fern.", files);
    await until(
      async () => m.program.launches().length,
      (launches) => launches === 2,
    );
    await m.idle();
    expect(m.given()).toHaveLength(2);
  } finally {
    await m.end();
  }
});

test("a file sent again after its upload broke off is told of once in a turn", async () => {
  const m = await homeAtWork(STEERS);
  try {
    m.program.play([{ kind: "pause" }]);
    await m.types("Water the ferns.", "now");
    await m.givenOnce(1);
    const picture = await m.begin(PICTURE);
    await m.givenOnce(2);
    await m.begin(PICTURE, picture);
    await m.types("Any news?", "now");
    expect(m.given().map((one) => one.mode)).toEqual([
      "prompt",
      "steer",
      "steer",
    ]);
  } finally {
    await m.end();
  }
});

test("a file begins to upload while Home's conversation is held up", async () => {
  let shut = false;
  const write = heldWrite((path) => shut && path.endsWith("/held.json"));
  const m = await homeAtWork(STEERS, ACCEPTANCE, write.over);
  try {
    m.program.play([{ kind: "pause" }]);
    await m.types("Water the ferns.", "now");
    await m.givenOnce(1);
    shut = true;
    const waits = m.types("Then the moss.", "after");
    await write.reached;
    expect(await m.begin(PICTURE)).not.toBe("");
    write.release();
    expect((await waits).kind).toBe("queued");
    expect((await m.givenOnce(2))[1]!.text).toContain("shot.png");
  } finally {
    write.release();
    await m.end();
  }
});

test("a share answers nothing for the person: a question Home asked stays open under it, and closes under words they type", async () => {
  const m = await homeAtWork(STEERS);
  try {
    m.program.play([YES_OR_NO]);
    await m.types("Water the ferns.", "now");
    await until(m.asks, (open) => open === 1);
    const files = [await m.finish(await m.begin(PICTURE), PICTURE)];
    await m.shareFiles("share-1", "Yes, go on.", files);
    expect([await m.asks(), m.given().at(-1)!.files]).toEqual([
      1,
      ["shot.png"],
    ]);
    await m.types("Never mind.", "now");
    expect(await m.asks()).toBe(0);
  } finally {
    await m.end();
  }
});

test("Start Over never delivers a steer twice when the program took it without a receipt", async () => {
  const m = await homeAtWork(STEERS);
  try {
    m.program.play([{ kind: "pause" }]);
    await m.types("open", "now");
    await m.givenOnce(1);
    await m.types("second", "now");
    expect(m.given().map(({ mode }) => mode)).toEqual(["prompt", "steer"]);
    expect((await m.startOver()).kind).toBe("done");
    await m.types("fresh", "now");
    await m.idle();
    expect(m.given().map(({ text }) => text)).toEqual([
      "open",
      "second",
      "fresh",
    ]);
  } finally {
    await m.end();
  }
});

test("a share begun before Stop during launch cannot restart Home after the launch", async () => {
  const m = await homeAtWork(STEERS);
  const reached = Promise.withResolvers<void>();
  const go = Promise.withResolvers<void>();
  try {
    expect((await m.startOver()).kind).toBe("done");
    const launch = m.program.launch;
    m.program.launch = async (plan, signal) => {
      reached.resolve();
      await go.promise;
      return launch(plan, signal);
    };
    const upload = await m.begin(PICTURE);
    const launching = m.types("old", "now");
    await reached.promise;
    expect((await m.stops()).kind).toBe("stopped");
    go.resolve();
    expect((await launching).kind).toBe("refused");
    const files = [await m.finish(upload, PICTURE)];
    expect((await m.shareFiles("share-1", "Wait.", files)).kind).toBe("done");
    await m.idle();
    expect(m.given()).toHaveLength(0);
    expect((await m.shareWords("share-2", "Go.")).kind).toBe("done");
    await m.idle();
    expect(m.given().map(({ text }) => text)).toEqual([
      expect.stringContaining("Wait."),
      expect.stringContaining("Go."),
    ]);
  } finally {
    go.resolve();
    await m.end();
  }
});

test("a share begun before launch waits for fresh input after Stop", async () => {
  const m = await homeAtWork(STEERS);
  try {
    const upload = await m.begin(PICTURE);
    expect((await m.stops()).kind).toBe("stopped");
    const files = [await m.finish(upload, PICTURE)];
    expect((await m.shareFiles("share-1", "Wait.", files)).kind).toBe("done");
    await m.idle();
    expect(m.given()).toHaveLength(0);
    expect((await m.shareWords("share-2", "Go.")).kind).toBe("done");
    await m.idle();
    expect(m.given().map(({ text }) => text)).toEqual([
      expect.stringContaining("Wait."),
      expect.stringContaining("Go."),
    ]);
  } finally {
    await m.end();
  }
});

test("an idle Stop that cannot save its pause is refused and a retry holds the upload until Resume", async () => {
  let failing = false;
  const m = await homeAtWork(STEERS, ACCEPTANCE, (world) => ({
    ...world,
    files: {
      ...world.files,
      writePrivate: async (path, bytes) => {
        if (failing && path.endsWith("/held.json")) throw Error("lost pause");
        await world.files.writePrivate(path, bytes);
      },
    },
  }));
  try {
    const upload = await m.begin(PICTURE);
    failing = true;
    expect(await m.stops()).toMatchObject({
      kind: "refused",
      refusal: {
        kind: { kind: "unreachable" },
        why: expect.stringContaining("lost pause"),
      },
    });
    failing = false;
    expect((await m.stops()).kind).toBe("stopped");
    const files = [await m.finish(upload, PICTURE)];
    expect((await m.shareFiles("share-1", "Wait.", files)).kind).toBe("done");
    await m.idle();
    expect(m.given()).toHaveLength(0);
    expect((await m.resume()).kind).toBe("done");
    await m.idle();
    expect(m.given().map(({ text }) => text)).toEqual([
      expect.stringContaining("Wait."),
    ]);
  } finally {
    failing = false;
    await m.end();
  }
});

test.each([
  ["Start Over", "warning"],
  ["Start Over", "held"],
  ["Stop", "warning"],
  ["Stop", "held"],
  ["Resume", "warning"],
  ["Resume", "held"],
] as const)(
  "%s after a failed %s write during Start Over accepts fresh input without replaying a steer",
  async (next, cut) => {
    let failing = false;
    const m = await homeAtWork(STEERS, ACCEPTANCE, (world) => ({
      ...world,
      files: {
        ...world.files,
        appendPrivate: async (path, bytes) => {
          if (
            failing &&
            cut === "warning" &&
            new TextDecoder().decode(bytes).includes("deliveryUnconfirmed")
          )
            throw Error("lost warning");
          await world.files.appendPrivate(path, bytes);
        },
        writePrivate: async (path, bytes) => {
          if (failing && cut === "held" && path.endsWith("/held.json"))
            throw Error("lost held");
          await world.files.writePrivate(path, bytes);
        },
      },
    }));
    try {
      m.program.play([{ kind: "pause" }]);
      await m.types("open", "now");
      await m.givenOnce(1);
      await m.types("second", "now");
      expect(m.given().map(({ mode }) => mode)).toEqual(["prompt", "steer"]);
      failing = true;
      const why = expect.stringContaining(`lost ${cut}`);
      const blocked = {
        kind: "refused",
        refusal: { kind: { kind: "unreachable" }, why },
      };
      expect(await m.startOver()).toMatchObject(blocked);
      const files: string[] = [];
      if (next === "Start Over") {
        // A caller can reach the saved handoff before a replacement opens.
        expect(await m.stops()).toMatchObject(blocked);
        expect(await m.resume()).toMatchObject(blocked);
        expect(await m.startOver()).toMatchObject(blocked);
        // Let the replacement fail both as it opens and when a retry
        // asks the same owner whether the message has already arrived.
        for (const goes of ["now", "now", "after"] as const)
          expect(await m.types("blocked", goes)).toMatchObject(blocked);
        expect(await m.stops()).toMatchObject(blocked);
        expect(await m.resume()).toMatchObject(blocked);
        // Text goes through keyed mail, media goes through the sender.
        files.push(await m.finish(await m.begin(PICTURE), PICTURE));
        const rejected = { kind: "refused", refusal: { why } };
        expect(await m.shareWords("share-1", "Go.")).toMatchObject(rejected);
        expect(await m.shareFiles("share-2", "Look.", files)).toMatchObject(
          rejected,
        );
        expect(m.program.launches()).toHaveLength(2);
      }
      failing = false;
      if (next === "Start Over")
        expect((await m.startOver()).kind).toBe("done");
      if (next === "Stop") expect((await m.stops()).kind).toBe("stopped");
      if (next === "Resume") expect((await m.resume()).kind).toBe("done");
      expect((await m.types("fresh", "now")).kind).toBe("done");
      await m.idle();
      expect(await m.types("second", "now")).toMatchObject({
        kind: "refused",
        refusal: { why: expect.stringContaining("Delivery unconfirmed.") },
      });
      expect(m.given().map(({ text }) => text)).toEqual([
        "open",
        "second",
        "fresh",
      ]);
      expect(
        (await m.rows()).flatMap((row) =>
          row.kind === "note" && row.words.startsWith("Delivery unconfirmed.")
            ? [row.detail]
            : [],
        ),
      ).toEqual([{ deliveryUnconfirmed: sayOf("second") }]);
      if (next === "Start Over") {
        expect((await m.shareWords("share-1", "Go.")).kind).toBe("done");
        await m.idle();
        expect((await m.shareFiles("share-2", "Look.", files)).kind).toBe(
          "done",
        );
        await m.idle();
        expect(
          m
            .given()
            .slice(3)
            .map(({ text }) => text),
        ).toEqual([
          expect.stringContaining("Go."),
          expect.stringContaining("Look."),
        ]);
      }
    } finally {
      await m.end();
    }
  },
);
