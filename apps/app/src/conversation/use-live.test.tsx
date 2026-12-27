import "../../test-support/dom";

import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, test } from "bun:test";
import type { ReactNode } from "react";

import { fakeClient } from "../../../../packages/client/src/fake";
import {
  SayId,
  TendyId,
  type LiveChange,
  type OpenItem,
  type Row,
} from "../../../../packages/protocol/src/index";
import { manualClock } from "../../../../packages/world/src/fake";
import { fakeVisibility } from "../../test-support/visibility";
import { TimersContext } from "../kit/tip";
import { VisibilityContext } from "../transcript/visibility";
import { PAINT_BYTES, REDIAL_MS, type LiveView } from "./live";
import { useLive } from "./use-live";

afterEach(cleanup);

const REED = TendyId.spelled("t-reed");
const MOSS = TendyId.spelled("t-moss");
const AT = "2026-11-18T09:00:00.000Z";
const MESSAGE: OpenItem = { kind: "message", item: "m", words: "" };
const TOOL: OpenItem = {
  kind: "tool",
  item: "c",
  tool: "Bash",
  called: {
    kind: "program",
    does: "shell",
    title: "Bash",
    gist: "ls",
    served: null,
  },
  input: { kind: "unsaid" },
  output: "",
};

const agentRow = (n: number, words: string): Row => ({
  n,
  at: AT,
  row: { kind: "agent", words, ended: { kind: "whole" } },
});

const words = (item: string, text: string): LiveChange => ({
  kind: "grew",
  item,
  grown: { kind: "words", text },
});

const viewOf = (view: LiveView): LiveView => ({
  transcript: view.transcript,
  history: view.history,
  open: view.open,
  queued: view.queued,
  interrupted: view.interrupted,
  lost: view.lost,
  epoch: view.epoch,
});

const page = async () => {
  const client = fakeClient({
    reachable: true,
    script: {},
    stream: [],
    live: [],
  });
  const clock = manualClock(0);
  const seen = fakeVisibility();
  let renders = 0;
  const hook = renderHook(
    ({ tendy }: { readonly tendy: TendyId }) => {
      renders += 1;
      return useLive(client, tendy);
    },
    {
      initialProps: { tendy: REED },
      wrapper: ({ children }: { readonly children: ReactNode }) => (
        <TimersContext.Provider value={clock}>
          <VisibilityContext.Provider value={seen}>
            {children}
          </VisibilityContext.Provider>
        </TimersContext.Provider>
      ),
    },
  );
  let n = 0;
  const stand = (rows: readonly Row[], open: readonly OpenItem[]) =>
    act(async () =>
      client.tell({
        kind: "stand",
        epoch: "e-1",
        n,
        page: { rows, older: null, newer: null },
        open,
        queued: [],
      }),
    );
  const tell = (change: LiveChange) =>
    act(async () => client.tell({ kind: "change", n: ++n, change }));
  await act(async () => {});
  await stand([], []);
  return {
    client,
    clock,
    hook,
    tell,
    stand,
    view: () => viewOf(hook.result.current),
    renders: () => renders,
    hide: () => act(async () => seen.hide()),
    show: () => act(async () => seen.show()),
    cut: () => act(async () => client.cuts("the line dropped")),
    later: (ms: number) => act(async () => clock.advance(ms)),
    watched: seen.watched,
  };
};

describe("a conversation in a window nobody can see", () => {
  test("words still being written are drawn once, when the window is shown again", async () => {
    const b = await page();
    await b.tell({ kind: "opened", open: MESSAGE });
    await b.tell({ kind: "opened", open: TOOL });
    await b.hide();
    const before = b.renders();
    for (let at = 0; at < 200; at += 1) {
      await b.tell(words("m", `${at} `));
      await b.tell({
        kind: "grew",
        item: "c",
        grown: { kind: "output", text: `${at}\n` },
      });
    }
    expect(b.renders()).toBe(before);
    await b.show();
    expect(b.renders()).toBe(before + 1);
    const numbers = Array.from({ length: 200 }, (_, at) => at);
    expect(b.view().open).toEqual([
      { ...MESSAGE, words: numbers.map((at) => `${at} `).join("") },
      { ...TOOL, output: numbers.map((at) => `${at}\n`).join("") },
    ]);
  });

  test("a shown window draws each word as it comes", async () => {
    const b = await page();
    await b.tell({ kind: "opened", open: MESSAGE });
    for (const said of ["Jam ", "is ", "on the shelf"]) {
      const before = b.renders();
      await b.tell(words("m", said));
      expect(b.renders()).toBe(before + 1);
    }
  });

  test("everything but words is told while hidden, with the words written so far", async () => {
    const b = await page();
    await b.tell({ kind: "opened", open: MESSAGE });
    await b.tell({ kind: "opened", open: TOOL });
    await b.hide();
    await b.tell(words("m", "Jam"));
    await b.tell({
      kind: "grew",
      item: "c",
      grown: { kind: "input", input: { command: "ls" } },
    });
    expect(b.view().open).toEqual([
      { ...MESSAGE, words: "Jam" },
      { ...TOOL, input: { kind: "said", input: { command: "ls" } } },
    ]);
    await b.tell({
      kind: "queued",
      queued: [
        {
          id: SayId.spelled("s-1"),
          from: { kind: "person" },
          words: "and bread",
          about: { kind: "nothing" },
          waits: { kind: "queued" },
          files: [],
          pointed: [],
        },
      ],
    });
    expect(b.view().queued).toHaveLength(1);
    await b.tell(words("m", " is on the shelf"));
    await b.tell({
      kind: "row",
      row: agentRow(0, "Jam is on the shelf"),
    });
    await b.tell({ kind: "closed", item: "m" });
    expect(b.view().transcript).toEqual({
      kind: "read",
      rows: [agentRow(0, "Jam is on the shelf")],
    });
    expect(b.view().open).toHaveLength(1);
    const before = b.renders();
    await b.show();
    expect(b.renders()).toBe(before);
  });

  test("words past what the page paints cut the preview off at once", async () => {
    const b = await page();
    await b.tell({ kind: "opened", open: MESSAGE });
    await b.hide();
    await b.tell(words("m", "x".repeat(PAINT_BYTES)));
    expect(b.view()).toMatchObject({ open: [], interrupted: true });
  });

  test("a line dropped and followed again while hidden is told where it stands", async () => {
    const b = await page();
    await b.tell({ kind: "opened", open: MESSAGE });
    await b.hide();
    await b.tell(words("m", "Jam is"));
    await b.cut();
    await b.later(REDIAL_MS[0]!);
    const whole = { ...MESSAGE, words: "Jam is on the shelf" };
    await b.stand([agentRow(0, "Bread first.")], [whole]);
    expect(b.view().open).toEqual([whole]);
    await b.tell(words("m", ", and bread"));
    await b.show();
    expect(b.view().open).toEqual([
      { ...MESSAGE, words: "Jam is on the shelf, and bread" },
    ]);
  });

  test("a conversation opened while the window is already hidden holds its words from the start", async () => {
    const b = await page();
    await b.hide();
    await act(async () => b.hook.rerender({ tendy: MOSS }));
    await b.stand([], [MESSAGE]);
    const before = b.renders();
    await b.tell(words("m", "Jam is "));
    await b.tell(words("m", "on the shelf"));
    expect(b.renders()).toBe(before);
    await b.show();
    expect(b.renders()).toBe(before + 1);
    expect(b.view().open).toEqual([
      { ...MESSAGE, words: "Jam is on the shelf" },
    ]);
  });

  test("a conversation left and opened again while hidden has every word", async () => {
    const b = await page();
    await b.tell({ kind: "opened", open: MESSAGE });
    await b.hide();
    b.hook.rerender({ tendy: MOSS });
    await b.tell(words("m", "Jam is on the shelf"));
    await act(async () => b.hook.rerender({ tendy: REED }));
    expect(b.view().open).toEqual([
      { ...MESSAGE, words: "Jam is on the shelf" },
    ]);
    await b.show();
    b.hook.unmount();
    expect(b.watched()).toBe(0);
  });
});

const drawing = (seed: number) => {
  let state = seed;
  return (below: number): number => {
    state = (Math.imul(state, 1_103_515_245) + 12_345) & 0x7fffffff;
    return (state >> 8) % below;
  };
};

const wordless = (view: LiveView) => ({
  ...view,
  open: view.open.map((item) =>
    item.kind === "tool" ? { ...item, output: "" } : { ...item, words: "" },
  ),
});

test("a window hidden and shown at any moment ends up with what one always shown has", async () => {
  for (let seed = 1; seed <= 25; seed += 1) {
    const draw = drawing(seed);
    const always = await page();
    const flapping = await page();
    const both = async (act: (b: typeof always) => Promise<unknown>) => {
      await act(always);
      await act(flapping);
    };
    let rows = 0;
    let hidden = false;
    const change = (): LiveChange => {
      const text = `${draw(1_000)} `;
      const item = `m${draw(3)}`;
      const kinds: readonly LiveChange[] = [
        words(item, text),
        words(item, text),
        words(item, text),
        { kind: "grew", item: "c", grown: { kind: "output", text } },
        { kind: "grew", item: "c", grown: { kind: "replaced", text } },
        { kind: "grew", item: "c", grown: { kind: "input", input: { text } } },
        { kind: "opened", open: { kind: "message", item, words: "" } },
        { kind: "opened", open: { kind: "thinking", item, words: text } },
        { kind: "opened", open: TOOL },
        { kind: "closed", item },
        { kind: "interrupted" },
        { kind: "queued", queued: [] },
      ];
      const at = draw(kinds.length + 1);
      return kinds[at] ?? { kind: "row", row: agentRow(rows++, text) };
    };
    for (let step = 0; step < 60; step += 1) {
      const next = draw(12);
      if (next < 3) {
        hidden = !hidden;
        await (hidden ? flapping.hide() : flapping.show());
      } else if (next === 3) {
        await both((b) => b.cut());
        await both((b) => b.later(REDIAL_MS[0]!));
        const open = [{ ...MESSAGE, item: "m0", words: `${draw(9)} ` }];
        await both((b) => b.stand([], open));
      } else {
        const made = change();
        await both((b) => b.tell(made));
      }
      const [is, was] = [flapping.view(), always.view()];
      expect(wordless(is)).toEqual(wordless(was));
      if (!hidden) expect(is).toEqual(was);
    }
    always.hook.unmount();
    flapping.hook.unmount();
  }
});
