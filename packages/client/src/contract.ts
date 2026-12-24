import { describe, expect, test } from "bun:test";

import {
  done,
  PageId,
  RoleId,
  TendyId,
  type InputOf,
  type LiveLine,
  SayId,
} from "../../protocol/src/index";
import type { Data } from "../../view/src/index";
import { fixture } from "../../view/src/fake";
import { answered, failed, waiting, type Scene } from "./fake";
import { dataReader, isRefused, isWaits, type Client } from "./index";

export type Made = {
  readonly client: Client;
  readonly close: () => Promise<void>;
};

export type MakeClient = (scene: Scene) => Promise<Made>;

const MOSS = TendyId.spelled("t-moss");

const START: InputOf<"tendies.start"> = {
  name: null,
  role: RoleId.spelled("builder"),
  parent: TendyId.spelled("t-juniper"),
  brief: "",
  machine: "local",
  route: null,
  works: { kind: "garden" },
  once: null,
  reads: { kind: "tip" },
  tells: "nobody",
  reach: "all",
};

const sceneOf = (scene: Partial<Scene>): Scene => ({
  reachable: true,
  script: {},
  stream: [],
  live: [],
  ...scene,
});

const using = async <T>(
  make: MakeClient,
  scene: Scene,
  use: (client: Client) => Promise<T>,
): Promise<T> => {
  const made = await make(scene);
  try {
    return await use(made.client);
  } finally {
    await made.close();
  }
};

const streamed = (): readonly Data[] => {
  const whole = fixture();
  return [
    whole,
    { ...whole, tendies: whole.tendies.slice(0, 2) },
    { ...whole, tendies: whole.tendies.slice(0, 1) },
  ];
};

const edited = (): readonly Data[] => {
  const first = fixture();
  const [moss, ...rest] = first.tendies;
  const changed = {
    ...first,
    tendies: [{ ...moss!, line: "reading the plan" }, ...rest],
  };
  const appended = {
    ...changed,
    tendies: [
      ...changed.tendies,
      { ...moss!, id: TendyId.spelled("t-fern"), name: "Fern" },
    ],
  };
  const fromEnd = { ...appended, tendies: appended.tendies.slice(0, -1) };
  const fromFront = { ...fromEnd, tendies: fromEnd.tendies.slice(1) };
  const emptied = { ...fromFront, asks: [] };
  const twoParts = {
    ...emptied,
    tendies: emptied.tendies.slice(1),
    roles: emptied.roles.slice(1),
  };
  return [
    first,
    changed,
    appended,
    fromEnd,
    fromFront,
    emptied,
    emptied,
    twoParts,
  ];
};

export const clientContract = (name: string, make: MakeClient): void => {
  describe(`${name}: the client`, () => {
    test("a call carries its input and hands back the decoded answer", async () => {
      const inputs: unknown[] = [];
      const scene = sceneOf({
        script: {
          "tendies.start": (input) => {
            inputs.push(input);
            return answered({ kind: "done", done: done("started", MOSS) });
          },
        },
      });
      const answer = await using(make, scene, (client) =>
        client.call("tendies.start", START),
      );
      expect(answer).toEqual({ kind: "done", done: done("started", MOSS) });
      expect(inputs).toEqual([START]);
    });

    test("one page's words come back with the revision they are, and a page not held comes back as the daemon's refusal", async () => {
      const notes = PageId.spelled("notes");
      const scene = sceneOf({
        script: {
          "boards.page": (input) =>
            input.page === notes
              ? answered({
                  revision: 4,
                  body: { kind: "markdown", markdown: "# Plan" },
                })
              : failed(
                  404,
                  "unknown",
                  `Moss does not show a page "${input.page}" now`,
                ),
        },
      });
      const [held, unheld] = await using(make, scene, (client) =>
        Promise.all([
          client.call("boards.page", { tendy: MOSS, page: notes }),
          client.call("boards.page", {
            tendy: MOSS,
            page: PageId.spelled("later"),
          }),
        ]),
      );
      expect(held).toEqual({
        revision: 4,
        body: { kind: "markdown", markdown: "# Plan" },
      });
      expect(unheld).toMatchObject({
        kind: "unknown",
        why: 'Moss does not show a page "later" now',
      });
    });

    test("a data line names a page by its format and revision, and one that carries no revision does not decode", () => {
      const named = {
        tendy: "t-moss",
        page: "notes",
        format: "markdown",
        revision: 2,
      };
      const line = (pages: readonly unknown[]): string =>
        JSON.stringify({
          kind: "whole",
          sequence: 0,
          data: { ...fixture(), pages },
        });
      expect(dataReader()(line([named]))).toMatchObject({
        kind: "data",
        data: { pages: [named] },
      });
      expect(
        dataReader()(
          line([{ tendy: "t-moss", page: "notes", format: "markdown" }]),
        ).kind,
      ).toBe("broken");
    });

    test("an error frame comes back as a refusal value with its kind and why", async () => {
      const scene = sceneOf({
        script: {
          "tendies.say": () => failed(400, "invalid", "words must be text"),
        },
      });
      const answer = await using(make, scene, (client) =>
        client.call("tendies.say", {
          tendy: MOSS,
          words: "hello",
          id: SayId.spelled("say-71"),
          goes: "now",
          files: [],
          pointed: [],
        }),
      );
      expect(isRefused(answer)).toBe(true);
      expect(answer).toMatchObject({
        kind: "invalid",
        why: "words must be text",
      });
    });

    test("a call that waits comes back as a marked wait with the id it waits under and the machine, never as an answer or a refusal", async () => {
      const scene = sceneOf({
        script: { "tendies.say": () => waiting("call-7", "devbox") },
      });
      const answer = await using(make, scene, (client) =>
        client.call("tendies.say", {
          tendy: MOSS,
          words: "hello",
          id: SayId.spelled("say-78"),
          goes: "now",
          files: [],
          pointed: [],
        }),
      );
      expect([isWaits(answer), isRefused(answer)]).toEqual([true, false]);
      expect(answer).toEqual({ id: "call-7", machine: "devbox" } as never);
    });

    test("one queued message is taken back or steered by the id it was said under, and each answer comes back as it was sent", async () => {
      const id = SayId.spelled("say-honey");
      const scene = sceneOf({
        script: {
          "tendies.withdraw": (input) =>
            answered({
              kind: "taken",
              words: input.id === id ? "and the honey" : "",
              files: [],
            }),
          "tendies.steer": () =>
            answered({
              kind: "refused",
              refusal: {
                kind: { kind: "invalid" },
                why: "No turn is running; it goes as the next turn.",
              },
            }),
        },
      });
      const answers = await using(make, scene, async (client) => [
        await client.call("tendies.withdraw", { tendy: MOSS, id }),
        await client.call("tendies.steer", { tendy: MOSS, id }),
      ]);
      expect(answers).toEqual([
        { kind: "taken", words: "and the honey", files: [] },
        {
          kind: "refused",
          refusal: {
            kind: { kind: "invalid" },
            why: "No turn is running; it goes as the next turn.",
          },
        },
      ]);
    });

    test("a row's whole text is read a segment at a time by its row, which of its texts and the byte to start from, and a refused read says why", async () => {
      const scene = sceneOf({
        script: {
          "tendies.whole": (input) =>
            input.from === 0
              ? answered({ text: `row ${input.row}'s ${input.part}`, next: 64 })
              : answered({ text: " and the rest", next: null }),
        },
      });
      const answers = await using(make, scene, async (client) => [
        await client.call("tendies.whole", {
          tendy: MOSS,
          row: 7,
          part: "output",
          from: 0,
        }),
        await client.call("tendies.whole", {
          tendy: MOSS,
          row: 7,
          part: "output",
          from: 64,
        }),
      ]);
      expect(answers).toEqual([
        { text: "row 7's output", next: 64 },
        { text: " and the rest", next: null },
      ]);
      const refused = await using(
        make,
        sceneOf({ script: { "tendies.whole": () => answered({ text: 5 }) } }),
        (client) =>
          client.call("tendies.whole", {
            tendy: MOSS,
            row: 7,
            part: "output",
            from: 0,
          }),
      );
      expect(isRefused(refused)).toBe(true);
    });

    test("a Tendy's draft is kept and read, what the person sent comes back newest last, and words say whether they go now or after the run", async () => {
      const kept: string[] = [];
      const said: unknown[] = [];
      const scene = sceneOf({
        script: {
          "tendies.keepDraft": (input) => {
            kept.push(input.draft);
            return answered({ kept: input.tendy });
          },
          "tendies.draft": () => answered(kept.at(-1) ?? ""),
          "tendies.sent": () => answered(["first", "second"]),
          "tendies.say": (input) => {
            said.push(input.goes);
            return answered({ kind: "done", done: done("said", MOSS) });
          },
        },
      });
      const answers = await using(
        make,
        scene,
        async (client): Promise<readonly unknown[]> => [
          await client.call("tendies.keepDraft", {
            tendy: MOSS,
            draft: "then the honey",
          }),
          await client.call("tendies.draft", { tendy: MOSS }),
          await client.call("tendies.sent", { tendy: MOSS }),
          await client.call("tendies.say", {
            tendy: MOSS,
            words: "now",
            id: SayId.spelled("say-now"),
            goes: "now",
            files: [],
            pointed: [],
          }),
          await client.call("tendies.say", {
            tendy: MOSS,
            words: "later",
            id: SayId.spelled("say-later"),
            goes: "after",
            files: [],
            pointed: [],
          }),
        ],
      );
      expect(answers.slice(0, 3)).toEqual([
        { kept: MOSS },
        "then the honey",
        ["first", "second"],
      ]);
      expect(said).toEqual(["now", "after"]);
    });

    test("an unknown procedure is a refusal, not a throw", async () => {
      const answer = await using(make, sceneOf({}), (client) =>
        client.call("tendies.transcript", { tendy: MOSS, at: null }),
      );
      expect(isRefused(answer)).toBe(true);
      expect(answer).toMatchObject({ kind: "unknown" });
    });

    test("an answer that does not decode is a refusal that says so", async () => {
      const scene = sceneOf({
        script: {
          "tendies.transcript": () =>
            answered([{ kind: "shout", words: "hi" }]),
        },
      });
      const answer = await using(make, scene, (client) =>
        client.call("tendies.transcript", { tendy: MOSS, at: null }),
      );
      expect(isRefused(answer)).toBe(true);
      expect(answer).toMatchObject({ kind: "undecodable" });
      expect(isRefused(answer) ? answer.why : "").toContain(
        "tendies.transcript",
      );
    });

    test("a call to a daemon that is not there is a refusal that says it is unreachable", async () => {
      const answer = await using(
        make,
        sceneOf({ reachable: false }),
        (client) =>
          client.call("tendies.transcript", { tendy: MOSS, at: null }),
      );
      expect(isRefused(answer)).toBe(true);
      expect(answer).toMatchObject({ kind: "unreachable" });
    });

    test("the data stream hands on each whole value in order and ends when its signal does", async () => {
      const lines = streamed();
      const seen: Data[] = [];
      await using(make, sceneOf({ stream: lines }), async (client) => {
        const stop = new AbortController();
        const followed = client.data(stop.signal, (data) => {
          seen.push(data);
          if (seen.length === lines.length) stop.abort();
        });
        await followed;
      });
      expect(seen).toEqual([...lines]);
    });

    test("the data stream hands on the same whole value after each kind of change", async () => {
      const lines = edited();
      const seen: Data[] = [];
      await using(make, sceneOf({ stream: lines }), async (client) => {
        const stop = new AbortController();
        await client.data(stop.signal, (data) => {
          seen.push(data);
          if (seen.length === lines.length) stop.abort();
        });
      });
      expect(seen).toEqual([...lines]);
    });

    test("after a change, a Tendy that did not change is the object it was, and a list that did not change is the array it was", async () => {
      const first = fixture();
      const lines = [
        first,
        {
          ...first,
          tendies: first.tendies.map((one, at) =>
            at === 0 ? { ...one, line: "reading the plan" } : one,
          ),
        },
      ];
      const seen: Data[] = [];
      await using(make, sceneOf({ stream: lines }), async (client) => {
        const stop = new AbortController();
        await client.data(stop.signal, (data) => {
          seen.push(data);
          if (seen.length === lines.length) stop.abort();
        });
      });
      const [before, after] = seen;
      expect([
        after!.tendies[0] === before!.tendies[0],
        after!.tendies[1] === before!.tendies[1],
        after!.roles === before!.roles,
        after!.tendies[0]!.line,
      ]).toEqual([false, true, true, "reading the plan"]);
    });

    test("a Tendy's line of changes hands on where things stand and each change after, in order, and ends when its signal does", async () => {
      const lines: readonly LiveLine[] = [
        {
          kind: "stand",
          epoch: "e-1",
          n: 0,
          page: { rows: [], older: null, newer: null },
          open: [],
          queued: [],
        },
        {
          kind: "change",
          n: 1,
          change: {
            kind: "opened",
            open: { kind: "thinking", item: "t", words: "" },
          },
        },
        {
          kind: "change",
          n: 2,
          change: {
            kind: "grew",
            item: "t",
            grown: { kind: "words", text: "Reading" },
          },
        },
      ];
      const seen: LiveLine[] = [];
      await using(make, sceneOf({ live: lines }), async (client) => {
        const stop = new AbortController();
        await client.live({ tendy: MOSS, since: null }, stop.signal, (line) => {
          seen.push(line);
          if (seen.length === lines.length) stop.abort();
        });
      });
      expect(seen).toEqual([...lines]);
    });

    test("a line of changes from a daemon that is not there fails instead of waiting", async () => {
      const stop = new AbortController();
      const followed = using(make, sceneOf({ reachable: false }), (client) =>
        client.live({ tendy: MOSS, since: null }, stop.signal, () => {}),
      );
      await expect(followed).rejects.toBeInstanceOf(Error);
    });

    test("a data stream from a daemon that is not there fails instead of waiting", async () => {
      const stop = new AbortController();
      const followed = using(make, sceneOf({ reachable: false }), (client) =>
        client.data(stop.signal, () => {}),
      );
      await expect(followed).rejects.toBeInstanceOf(Error);
    });
  });
};
