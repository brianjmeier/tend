import { describe, expect, test } from "bun:test";

import {
  lockedBoard,
  TendyId,
  type GardenBoard,
} from "../../../../packages/protocol/src/index";
import { fixture } from "../../../../packages/view/src/fake";
import type { StartingBoard } from "../../../../packages/tend/src/starts";
import type { Data, Tendy } from "../../../../packages/view/src/index";
import { FAKE_START, manualClock } from "../../../../packages/world/src/fake";
import { dataLines } from "./data-lines";
import { pulse } from "./pulse";
import { plainOf } from "./test-support/packed";

const roster = (count: number): Data => {
  const data = fixture();
  const [first] = data.tendies;
  return {
    ...data,
    tendies: Array.from({ length: count }, (_, at): Tendy => ({
      ...first!,
      id: TendyId.spelled(`t-oak-${at}`),
      name: `oak ${at}`,
    })),
  };
};

const START: StartingBoard = {
  layout: {
    id: "board.garden",
    regions: [
      {
        id: "asks",
        title: "Needs you",
        component: "needs-you",
        source: { name: "garden.calls", params: { kinds: "answer" } },
      },
    ],
  },
  program: 'root = Stack("stack", [talk])\ntalk = Conversation("Talk", [])',
};

/** Every Tendy on the board it started with, but for what one of them has instead. */
const onBoards = (
  data: Data,
  at: number,
  board: GardenBoard,
  text: string,
): Data => ({
  ...data,
  tendies: data.tendies.map((tendy, index) => ({
    ...tendy,
    board: index === at ? board : lockedBoard(START.layout),
  })),
  descriptions: data.tendies.map((tendy, index) => ({
    tendy: tendy.id,
    text: index === at ? text : START.program!,
    kit: 12,
  })),
});

const busy = (data: Data, at: number, line: string): Data => ({
  ...data,
  tendies: data.tendies.map((tendy, index) =>
    index === at ? { ...tendy, line } : tendy,
  ),
});

const opened = () => {
  const changes = pulse();
  const clock = manualClock(FAKE_START);
  const state = {
    data: roster(20),
    boards: [START] as readonly StartingBoard[],
    built: 0,
    builtIn: 0,
    took: 0,
  };
  const lines = dataLines(
    changes,
    () => {
      clock.hold(state.builtIn);
      state.built += 1;
      return state.data;
    },
    () => state.boards,
    clock,
    (ms) => {
      state.took = ms;
    },
  );
  const leave = new AbortController();
  const stream = () => lines("plain", leave.signal)[Symbol.asyncIterator]();
  const packed = () => lines("packed", leave.signal)[Symbol.asyncIterator]();
  return { changes, state, stream, packed, leave };
};

const bytes = async (stream: AsyncIterator<Uint8Array>): Promise<Uint8Array> =>
  (await stream.next()).value as Uint8Array;

const parsed = (line: Uint8Array): unknown =>
  JSON.parse(new TextDecoder().decode(line));

describe("the data stream's lines", () => {
  test("two streams woken by one touch get the same bytes, and the document was built once for the touch", async () => {
    const { changes, state, stream } = opened();
    const [one, two] = [stream(), stream()];
    await Promise.all([bytes(one), bytes(two)]);
    state.data = busy(state.data, 4, "reading the plan");
    changes.touch();
    const [first, second] = await Promise.all([bytes(one), bytes(two)]);
    expect([first, state.built]).toEqual([second, 2]);
  });

  test("a stream opened later starts with the whole document", async () => {
    const { changes, state, stream } = opened();
    const early = stream();
    await bytes(early);
    state.data = busy(state.data, 0, "later");
    changes.touch();
    await bytes(early);
    expect(parsed(await bytes(stream()))).toEqual({
      kind: "whole",
      sequence: 1,
      data: JSON.parse(JSON.stringify(state.data)),
    });
  });

  test("a touch that changes one Tendy sends that Tendy and no other", async () => {
    const { changes, state, stream } = opened();
    const reading = stream();
    await bytes(reading);
    state.data = busy(state.data, 7, "writing tests");
    changes.touch();
    expect(parsed(await bytes(reading))).toEqual({
      kind: "changed",
      sequence: 1,
      parts: [
        {
          part: "tendies",
          length: 20,
          items: [
            { at: 7, item: JSON.parse(JSON.stringify(state.data.tendies[7])) },
          ],
        },
      ],
    });
  });

  test("a touch that changes nothing still sends a line, with no parts", async () => {
    const { changes, stream } = opened();
    const reading = stream();
    await bytes(reading);
    changes.touch();
    expect(parsed(await bytes(reading))).toEqual({
      kind: "changed",
      sequence: 1,
      parts: [],
    });
  });

  test("what drawing last took is told once for however many streams read it, and is nothing once none does", async () => {
    const { changes, state, stream, leave } = opened();
    const streams = [stream(), stream()];
    const drawn = async (ms: number): Promise<number> => {
      state.builtIn = ms;
      changes.touch();
      await Promise.all(streams.map(bytes));
      return state.took;
    };
    await Promise.all(streams.map(bytes));
    const took = [await drawn(200), await drawn(30)];
    const left = streams.map((one) => one.next());
    leave.abort();
    await Promise.all(left);
    expect([took, state.took]).toEqual([[200, 30], 0]);
  });

  test("a stream ends when its signal does", async () => {
    const { stream, leave } = opened();
    const reading = stream();
    await bytes(reading);
    leave.abort();
    expect((await reading.next()).done).toBe(true);
  });

  test("a packed stream opens with the same first line in fewer bytes, and goes on with the same lines as a plain one", async () => {
    const { changes, state, stream, packed } = opened();
    const [plain, small] = [stream(), packed()];
    const [line, first] = [await bytes(plain), await bytes(small)];
    expect(plainOf(first)).toBe(new TextDecoder().decode(line));
    expect(first.length).toBeLessThan(line.length * 0.7);
    state.data = busy(state.data, 4, "reading the plan");
    changes.touch();
    expect(await bytes(small)).toEqual(await bytes(plain));
  });

  test("a state is packed once, however many phones ask for it", async () => {
    const { changes, packed } = opened();
    const once = await bytes(packed());
    expect(await bytes(packed())).toBe(once);
    changes.touch();
    expect(await bytes(packed())).not.toBe(once);
  });

  test("how long a packed first line is says how long its texts are, and never whether two of them are alike", async () => {
    const secret = "Waits for the offer to Hazelnut before noon on Friday";
    const lengthWith = async (guess: string): Promise<number> => {
      const { state, packed } = opened();
      state.data = busy(busy(state.data, 3, secret), 4, guess);
      return (await bytes(packed())).length;
    };
    const other = "zq".repeat(secret.length).slice(0, secret.length);
    expect(await lengthWith(secret)).toBe(await lengthWith(other));
  });

  test("a name Tend does not know is as hidden as a text, so two alike make the line no shorter", async () => {
    const lengthWith = async (one: string, other: string): Promise<number> => {
      const { state, packed } = opened();
      const named = (tendy: Tendy, name: string): Tendy => ({
        ...tendy,
        board: {
          ...tendy.board,
          template: {
            ...tendy.board.template,
            regions: tendy.board.template.regions.map((region) =>
              "source" in region
                ? {
                    ...region,
                    source: { ...region.source, params: { [name]: "x" } },
                  }
                : region,
            ),
          },
        },
      });
      state.data = {
        ...state.data,
        tendies: state.data.tendies.map((tendy, at) =>
          at === 3 ? named(tendy, one) : at === 4 ? named(tendy, other) : tendy,
        ),
      };
      return (await bytes(packed())).length;
    };
    expect(await lengthWith("hazelnutOffer", "hazelnutOffer")).toBe(
      await lengthWith("hazelnutOffer", "qwzxvbnmkjhgf"),
    );
  });

  const STARTED = lockedBoard(START.layout);
  const program = JSON.stringify(START.program).slice(1, -1);
  const timesIn = (line: Uint8Array, text: string): number =>
    new TextDecoder().decode(line).split(text).length - 1;

  test("a board that is the one its Tendy started with crosses once for all of them, and the gardens read the same", async () => {
    const { state, stream, packed } = opened();
    state.data = onBoards(state.data, 1, STARTED, START.program!);
    const [plain, small] = [await bytes(stream()), await bytes(packed())];
    expect([timesIn(plain, program), timesIn(small, program)]).toEqual([20, 1]);
    expect([
      timesIn(plain, "garden.calls"),
      timesIn(small, "garden.calls"),
    ]).toEqual([20, 1]);
    expect(plainOf(small)).toBe(new TextDecoder().decode(plain));
  });

  test("a board its Tendy changed crosses whole", async () => {
    const { state, stream, packed } = opened();
    const changed = `${START.program}\nnote = Text("Waits for Hazelnut")`;
    const moved = { ...STARTED, template: { ...START.layout, id: "own" } };
    state.data = onBoards(state.data, 1, moved, changed);
    const small = await bytes(packed());
    expect(timesIn(small, JSON.stringify(changed).slice(1, -1))).toBe(1);
    expect(timesIn(small, "garden.calls")).toBe(2);
    expect(plainOf(small)).toBe(
      new TextDecoder().decode(await bytes(stream())),
    );
  });

  test("words that got into a garden make the line no shorter for being a starting board's, or for being on another board", async () => {
    const lengthWith = async (line: string, note: string): Promise<number> => {
      const { state, packed } = opened();
      const text = `${START.program}\nnote = Text(${JSON.stringify(note)})`;
      state.data = busy(onBoards(state.data, 1, STARTED, text), 4, line);
      return (await bytes(packed())).length;
    };
    const other = (words: string): string => {
      const long = JSON.stringify(words).length - 2;
      return "zq".repeat(long).slice(0, long);
    };
    const secret = "Waits for the offer to Hazelnut before noon on Friday";
    for (const guess of [START.program!, JSON.stringify(START.layout), secret])
      expect(await lengthWith(guess, secret)).toBe(
        await lengthWith(other(guess), secret),
      );
  });

  test("two boards that were changed alike cross as two, so the line is as long as when they were changed apart", async () => {
    const lengthWith = async (one: string, other: string): Promise<number> => {
      const { state, packed } = opened();
      const data = onBoards(state.data, 1, STARTED, START.program!);
      const words = [one, other];
      const changed = <T extends object>(
        items: readonly T[],
        change: (item: T, word: string) => T,
      ): readonly T[] =>
        items.map((item, at) =>
          words[at] === undefined ? item : change(item, words[at]),
        );
      state.data = {
        ...data,
        tendies: changed(data.tendies, (tendy, word) => ({
          ...tendy,
          board: { ...STARTED, template: { ...START.layout, id: word } },
        })),
        descriptions: changed(data.descriptions, (drawn, word) => ({
          ...drawn,
          text: `${START.program}\nnote = Text("${word}")`,
        })),
      };
      return (await bytes(packed())).length;
    };
    expect(await lengthWith("hazelnut", "hazelnut")).toBe(
      await lengthWith("hazelnut", "qwzxvbnm"),
    );
  });

  test("reusing unchanged part and item references across touches emits exact diffs including additions and removals", async () => {
    const { changes, state, stream } = opened();
    const reading = stream();
    await bytes(reading);

    // Mutate only index 3 while keeping every other Tendy reference and all other part arrays identical.
    const nextTendies = state.data.tendies.slice();
    nextTendies[3] = { ...nextTendies[3]!, line: "reused-neighbors" };
    state.data = { ...state.data, tendies: nextTendies };
    changes.touch();
    expect(parsed(await bytes(reading))).toEqual({
      kind: "changed",
      sequence: 1,
      parts: [
        {
          part: "tendies",
          length: 20,
          items: [{ at: 3, item: JSON.parse(JSON.stringify(nextTendies[3])) }],
        },
      ],
    });

    // Shrink the list by 2 items while preserving the remaining item references.
    state.data = { ...state.data, tendies: nextTendies.slice(0, 18) };
    changes.touch();
    expect(parsed(await bytes(reading))).toEqual({
      kind: "changed",
      sequence: 2,
      parts: [{ part: "tendies", length: 18, items: [] }],
    });
  });
});
