import "../../test-support/dom";

import { OnTheMac } from "../../test-support/reach";
import { useOutboxIn } from "../../test-support/outbox";
import { afterEach, describe, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
  within,
} from "@testing-library/react";
import { useEffect, useState } from "react";

import { answered, fakeClient } from "../../../../packages/client/src/fake";
import {
  CallId,
  FileId,
  TendyId,
  type Call,
  type LiveLine,
  type TranscriptRow,
} from "../../../../packages/protocol/src/index";
import type { Data } from "../../../../packages/view/src/index";
import { fixture } from "../../../../packages/view/src/fake";
import { manualClock, seqIds } from "../../../../packages/world/src/fake";
import { keptDraft } from "../../test-support/drafts";
import type { Notice } from "../kit/refusal";
import { TimersContext } from "../kit/tip";
import { NOWHERE } from "../shell/tabs";
import { ScrollContext } from "../transcript/scroll";
import { fakeScroll } from "../../test-support/scroll";
import { pickingNothing } from "../../test-support/files";
import {
  NOT_POINTING,
  NOTHING_HELD,
  Talk,
  type Boxes,
  type Held,
} from "./conversation";
import { ANSWER_FIRST, NOTES_OVER_BOUND } from "./notes";
import { VisibilityContext } from "../transcript/visibility";
import { fakeVisibility } from "../../test-support/visibility";
import { stopsOf } from "./stop";

afterEach(cleanup);

const NO_BOXES: Boxes = { hold: () => () => {} };

const REED = TendyId.spelled("t-reed");
const MOSS = TendyId.spelled("t-moss");

const DIFF = "@@ -10,2 +10,2 @@\n-old line\n+new line";

const EDITED: TranscriptRow = {
  kind: "tool",
  tool: "Edit",
  called: {
    kind: "program",
    does: "edit",
    title: "Edit",
    gist: "src/a.ts",
    served: null,
  },
  input: { kind: "said", input: { path: "src/a.ts" } },
  output: "Edited src/a.ts",
  outcome: { kind: "done" },
  cut: { kind: "whole" },
  edits: {
    files: [{ kind: "numbered", path: "src/a.ts", diff: DIFF }],
    cut: { kind: "whole" },
    added: 1,
    removed: 1,
  },
};

const SAID: TranscriptRow = {
  kind: "agent",
  words: "Shelf plan:\n\n```\njars go left\nbread goes right\n```",
  ended: { kind: "whole" },
};

const ASKED: TranscriptRow = {
  kind: "person",
  words: "put the jars away",
  id: null,
  files: [],
  pointed: [],
  how: { kind: "typed", from: "here" },
};

const THOUGHT: TranscriptRow = {
  kind: "thinking",
  words: "The shelf is full.",
  cut: { kind: "whole" },
};

const stand: LiveLine = {
  kind: "stand",
  epoch: "e-1",
  n: 3,
  page: {
    rows: [
      { n: 0, at: "2026-11-11T11:30:00.000Z", row: EDITED },
      { n: 1, at: "2026-11-11T11:31:00.000Z", row: SAID },
      { n: 2, at: "2026-11-11T11:32:00.000Z", row: ASKED },
      { n: 3, at: "2026-11-11T11:33:00.000Z", row: THOUGHT },
    ],
    older: null,
    newer: null,
  },
  open: [],
  queued: [],
};

const FILE = {
  id: FileId.spelled("f-1"),
  name: "plan.txt",
  mimeType: "text/plain",
  sizeBytes: 4,
};

const BRANCH: Call = {
  id: CallId.spelled("ask-branch"),
  from: REED,
  askedBy: "program",
  key: null,
  version: 1,
  changes: [],
  context: "Claude Code asks",
  wants: {
    kind: "answer",
    questions: [
      {
        question: "Name the branch",
        options: [],
        several: false,
        ownWords: "shown",
        settings: null,
      },
    ],
    wait: { kind: "blocks" },
    holdsUp: null,
    overdue: false,
    argument: { kind: "none" },
    answerBy: "2026-11-11T12:58:00.000Z",
  },
  raisedAt: "2026-11-11T11:58:00.000Z",
};

const noting = (first: Data, seeded: Held) => {
  const kept = keptDraft("");
  const client = fakeClient({
    live: [stand, stand],
    reachable: true,
    script: {
      "tendies.heldDraft": () => answered(kept.held()),
      "tendies.replaceDraft": ({ version, draft }) =>
        answered(kept.replace(version, draft)),
      "tendies.say": () => answered({ kind: "done", done: { said: true } }),
    },
    stream: [],
  });
  const notices: Notice[] = [];
  const holds: { current: ReadonlyMap<TendyId, Held> } = { current: new Map() };
  const switched: { current: (tendy: TendyId) => void } = { current: () => {} };
  const shown = { current: (_data: Data) => {} };
  const acted: string[] = [];
  const stops = stopsOf();
  const clock = manualClock(0);
  const Page = () => {
    const [data, setData] = useState(first);
    const outbox = useOutboxIn(client.call, clock, NOWHERE);
    shown.current = setData;
    const [tendy, setTendy] = useState(REED);
    const [held, setHeld] = useState<ReadonlyMap<TendyId, Held>>(
      new Map([[REED, seeded]]),
    );
    holds.current = held;
    useEffect(() => {
      switched.current = setTendy;
    }, []);
    return (
      <TimersContext.Provider value={clock}>
        <ScrollContext.Provider value={fakeScroll()}>
          <VisibilityContext.Provider value={fakeVisibility()}>
            <OnTheMac>
              <Talk
                sighting={null}
                lostKeyboard={false}
                platform="other"
                pointing={NOT_POINTING}
                asked="shown"
                transcript="shown"
                stops={stops}
                key={tendy}
                client={client}
                ids={seqIds()}
                data={data}
                tendy={data.tendies.find((each) => each.id === tendy)!}

                now={Date.parse("2026-11-11T12:00:00.000Z")}
                viewer={{ timeZone: "UTC", locale: "en-US" }}
                outside={{
                  open: () => {},
                  copy: async () => {},
                  file: async () => ({ kind: "opened" }),
                }}
                leaves={{ random: () => 0, still: () => true }}
                notice={(notice) => notices.push(notice)}
                held={held.get(tendy) ?? NOTHING_HELD}
                onHeld={(change) =>
                  setHeld((now) =>
                    new Map(now).set(
                      tendy,
                      change(now.get(tendy) ?? NOTHING_HELD),
                    ),
                  )
                }
                onSettings={() => {}}
                stashAt={NOWHERE}
                outbox={outbox}
                readingAt={NOWHERE}
                boxes={NO_BOXES}
                onAct={async (action) => {
                  acted.push(action.kind);
                }}
                files={pickingNothing}
              />
            </OnTheMac>
          </VisibilityContext.Provider>
        </ScrollContext.Provider>
      </TimersContext.Provider>
    );
  };
  render(<Page />);
  return {
    client,
    notices,
    holds,
    acted,
    show: (data: Data) => act(() => shown.current(data)),
    switchTo: (tendy: TendyId) => act(() => switched.current(tendy)),
  };
};

const body = () => within(document.body);

const opened = async (): Promise<void> => {
  fireEvent.click(
    await waitFor(() => body().getAllByRole("button", { name: /^Tended/ })[0]!),
  );
  fireEvent.click(body().getByRole("button", { name: /Edit src\/a\.ts/ }));
};

const note = async (line: string, words: string): Promise<void> => {
  fireEvent.click(
    await body().findByRole("button", { name: `Annotate line ${line}` }),
  );
  fireEvent.change(body().getByRole("textbox", { name: "Annotation" }), {
    target: { value: words },
  });
  fireEvent.click(body().getByRole("button", { name: "Add note" }));
};

const listed = (): HTMLElement => body().getByRole("region", { name: "Notes" });

const draftOf = (): string =>
  (body().getByRole("textbox", { name: "Message" }) as HTMLTextAreaElement)
    .value;

const sends = (client: ReturnType<typeof fakeClient>): number =>
  client.calls.filter((call) => call.name === "tendies.say").length;

describe("diff notes in ordinary chat", () => {
  test("a file edit's row draws its diff, and its notes gather in Notes, the same note once", async () => {
    noting(fixture(), NOTHING_HELD);
    await opened();
    expect(document.querySelector('[data-diff="src/a.ts"]')).not.toBeNull();
    await note("-10", "why?");
    await note("10", "and this");
    await note("10", "and this");
    expect(within(listed()).getByText("2 notes · not sent")).toBeTruthy();
    expect(
      [...listed().querySelectorAll("pre")].map((one) => one.textContent),
    ).toEqual([
      "src/a.ts:-10\n\n> -old line\n\nwhy?",
      "src/a.ts:10\n\n> +new line\n\nand this",
    ]);
  });

  test("collects and transfers once into the latest draft, then waits for explicit send", async () => {
    const { client } = noting(fixture(), {
      ...NOTHING_HELD,
      draft: "my draft",
    });
    await opened();
    await note("10", "looks right");
    fireEvent.click(
      within(listed()).getByRole("button", { name: "Add notes to draft" }),
    );
    await waitFor(() =>
      expect(draftOf()).toBe(
        "my draft\n\nsrc/a.ts:10\n\n> +new line\n\nlooks right",
      ),
    );
    expect(body().queryByRole("region", { name: "Notes" })).toBeNull();
    expect(document.activeElement).toBe(
      body().getByRole("textbox", { name: "Message" }),
    );
    expect(sends(client)).toBe(0);
  });

  test("remove and discard leave the existing draft untouched", async () => {
    noting(fixture(), { ...NOTHING_HELD, draft: "my draft" });
    await opened();
    await note("10", "one");
    await note("-10", "two");
    fireEvent.click(
      within(listed()).getByRole("button", { name: "Remove note 1" }),
    );
    expect(
      [...listed().querySelectorAll("pre")].map((one) => one.textContent),
    ).toEqual(["src/a.ts:-10\n\n> -old line\n\ntwo"]);
    fireEvent.click(
      within(listed()).getByRole("button", { name: "Discard notes" }),
    );
    expect([
      body().queryByRole("region", { name: "Notes" }),
      draftOf(),
    ]).toEqual([null, "my draft"]);
  });

  test("over the draft's bound keeps both the notes and the draft, and says so", async () => {
    const long = "x".repeat(16 * 1024 - 40);
    const { notices } = noting(fixture(), { ...NOTHING_HELD, draft: long });
    await opened();
    await note("10", "this tips it over");
    fireEvent.click(
      within(listed()).getByRole("button", { name: "Add notes to draft" }),
    );
    expect(notices).toEqual([{ words: NOTES_OVER_BOUND, tone: "error" }]);
    expect([
      draftOf(),
      within(listed()).getByText("1 note · not sent") !== null,
    ]).toEqual([long, true]);
  });

  test("notes wait while an ask owns the box", async () => {
    const { holds } = noting(
      { ...fixture(), asks: [...fixture().asks, BRANCH] },
      NOTHING_HELD,
    );
    await opened();
    await note("10", "later");
    const add = within(listed()).getByRole("button", {
      name: "Add notes to draft",
    }) as HTMLButtonElement;
    expect([
      add.disabled,
      within(listed()).getByRole("status").textContent,
    ]).toEqual([true, ANSWER_FIRST]);
    fireEvent.click(add);
    expect(holds.current.get(REED)?.notes.length).toBe(1);
  });

  test("pending notes cannot transfer into another Tendy's conversation", async () => {
    const { switchTo, holds } = noting(fixture(), NOTHING_HELD);
    await opened();
    await note("10", "Thistle's note");
    switchTo(MOSS);
    expect(body().queryByRole("region", { name: "Notes" })).toBeNull();
    switchTo(REED);
    expect(within(listed()).getByText("1 note · not sent")).toBeTruthy();
    expect(holds.current.get(MOSS)?.notes ?? []).toEqual([]);
  });

  test("a note moved into a draft that holds files keeps the files", async () => {
    const { holds } = noting(fixture(), {
      ...NOTHING_HELD,
      draft: "",
      files: [{ kind: "attached", key: "k-1", file: FILE, picked: null }],
    });
    await opened();
    await note("10", "with the plan");
    fireEvent.click(
      within(listed()).getByRole("button", { name: "Add notes to draft" }),
    );
    await waitFor(() =>
      expect(holds.current.get(REED)?.draft).toBe(
        "src/a.ts:10\n\n> +new line\n\nwith the plan",
      ),
    );
    expect(holds.current.get(REED)?.files).toEqual([
      { kind: "attached", key: "k-1", file: FILE, picked: null },
    ]);
  });
});

const changed = (): void => {
  act(() => {
    document.dispatchEvent(new document.defaultView!.Event("selectionchange"));
  });
};

const selectIn = (element: Element, words: string): void => {
  const walker = document.createTreeWalker(
    element,
    document.defaultView!.NodeFilter.SHOW_TEXT,
  );
  let node = walker.nextNode();
  while (node !== null && !(node.textContent ?? "").includes(words))
    node = walker.nextNode();
  const start = node!.textContent!.indexOf(words);
  const range = document.createRange();
  range.setStart(node!, start);
  range.setEnd(node!, start + words.length);
  act(() => {
    document.getSelection()!.removeAllRanges();
    document.getSelection()!.addRange(range);
  });
  changed();
};

const log = (): HTMLElement => body().getByRole("log");

const commentPress = (): HTMLElement | null =>
  body().queryByRole("button", { name: "Comment on the selection" });

const said = async (): Promise<void> => {
  await waitFor(() => expect(log().textContent).toContain("bread goes right"));
};

describe("quoting the chat", () => {
  afterEach(() => act(() => document.getSelection()?.removeAllRanges()));

  test("Comment puts the full selection above the existing message and only sends it with the reply", async () => {
    const { client } = noting(fixture(), {
      ...NOTHING_HELD,
      draft: "my draft",
    });
    await said();
    selectIn(log(), "jars go left\nbread goes right");
    fireEvent.click(commentPress()!);
    const field = body().getByRole("textbox", { name: "Message" });
    const quotes = body().getByRole("region", { name: "Quoted text" });
    expect(quotes.querySelector("blockquote")?.textContent).toBe(
      "jars go left\nbread goes right",
    );
    expect([
      document.activeElement === field,
      draftOf(),
      sends(client),
    ]).toEqual([true, "my draft", 0]);
    expect([
      body().queryByRole("textbox", { name: "Annotation" }),
      body().queryByRole("region", { name: "Notes" }),
      commentPress(),
    ]).toEqual([null, null, null]);
    fireEvent.change(field, { target: { value: "my draft, with a reply" } });
    fireEvent.click(body().getByRole("button", { name: "Send" }));
    await waitFor(() => expect(sends(client)).toBe(1));
    expect(
      client.calls.find((call) => call.name === "tendies.say")?.input,
    ).toMatchObject({
      words: "> jars go left\n> bread goes right\n\nmy draft, with a reply",
    });
    expect([
      draftOf(),
      body().queryByRole("region", { name: "Quoted text" }),
    ]).toEqual(["", null]);
  });

  test("M quotes a person's words once and removing the quote preserves the reply and files", async () => {
    const files = [
      { kind: "attached", key: "k-1", file: FILE, picked: null },
    ] as const;
    const { holds, client } = noting(fixture(), { ...NOTHING_HELD, files });
    await said();
    for (const words of [
      "put the jars away",
      "put the jars away",
      "Shelf plan:",
    ]) {
      selectIn(log(), words);
      fireEvent.keyDown(log(), { key: "m" });
    }
    const field = body().getByRole("textbox", { name: "Message" });
    expect(document.activeElement).toBe(field);
    expect(draftOf()).toBe("");
    fireEvent.change(field, { target: { value: "keep my words" } });
    const quotes = body().getByRole("region", { name: "Quoted text" });
    expect(
      [...quotes.querySelectorAll("blockquote")].map(
        (each) => each.textContent,
      ),
    ).toEqual(["put the jars away", "Shelf plan:"]);
    fireEvent.click(
      within(quotes).getByRole("button", { name: "Remove quote 1" }),
    );
    expect(holds.current.get(REED)?.draft).toBe(
      "> Shelf plan:\n\nkeep my words",
    );
    fireEvent.click(
      within(quotes).getByRole("button", { name: "Remove quote 1" }),
    );
    expect([
      draftOf(),
      holds.current.get(REED)?.draft,
      holds.current.get(REED)?.files,
      sends(client),
    ]).toEqual(["keep my words", "keep my words", files, 0]);
    expect(body().queryByRole("region", { name: "Quoted text" })).toBeNull();
  });

  test("/find under a quote opens the find bar, sends nothing and leaves the quote in the box", async () => {
    const { client } = noting(fixture(), NOTHING_HELD);
    await said();
    selectIn(log(), "Shelf plan:");
    fireEvent.keyDown(log(), { key: "m" });
    const field = body().getByRole("textbox", { name: "Message" });
    fireEvent.change(field, { target: { value: "/find plum" } });
    fireEvent.keyDown(field, { key: "Enter" });
    expect([
      body().getByRole<HTMLInputElement>("searchbox").value,
      draftOf(),
      body()
        .getByRole("region", { name: "Quoted text" })
        .querySelector("blockquote")?.textContent,
      sends(client),
    ]).toEqual(["plum", "", "Shelf plan:", 0]);
  });

  test("a quote stays in its own conversation when switching away and back", async () => {
    const { switchTo } = noting(fixture(), NOTHING_HELD);
    await said();
    fireEvent.click(
      body()
        .getAllByRole("button", { name: /^Tended/ })
        .at(-1)!,
    );
    fireEvent.click(body().getByRole("button", { name: /Thinking/ }));
    selectIn(log(), "The shelf is full.");
    fireEvent.keyDown(log(), { key: "m" });
    switchTo(MOSS);
    expect(body().queryByRole("region", { name: "Quoted text" })).toBeNull();
    switchTo(REED);
    expect(
      body()
        .getByRole("region", { name: "Quoted text" })
        .querySelector("blockquote")?.textContent,
    ).toBe("The shelf is full.");
  });

  test("a quote cannot replace the answer to a pending question", async () => {
    const { client } = noting(
      { ...fixture(), asks: [...fixture().asks, BRANCH] },
      { ...NOTHING_HELD, draft: "seedlings" },
    );
    await said();
    selectIn(log(), "Shelf plan:");
    fireEvent.keyDown(log(), { key: "m" });
    expect([
      draftOf(),
      body().queryByRole("region", { name: "Quoted text" }),
      sends(client),
    ]).toEqual(["seedlings", null, 0]);
  });

  test("an answer starting with a greater-than sign stays editable when restored from the stash", async () => {
    const { acted } = noting(
      { ...fixture(), asks: [...fixture().asks, BRANCH] },
      NOTHING_HELD,
    );
    await said();
    const field = body().getByRole("textbox", { name: "Message" });
    fireEvent.change(field, { target: { value: "> 5 plants" } });
    fireEvent.keyDown(field, { key: "s", ctrlKey: true });
    fireEvent.keyDown(field, { key: "s", ctrlKey: true });
    expect(draftOf()).toBe("> 5 plants");
    expect(body().queryByRole("region", { name: "Quoted text" })).toBeNull();
    await act(async () => {
      fireEvent.keyDown(field, { key: "Enter" });
    });
    expect(acted).toEqual(["answer"]);
  });

  test("clearing a selection while answering a question retires the Comment shortcut", async () => {
    const { show } = noting(fixture(), NOTHING_HELD);
    await said();
    selectIn(log(), "Shelf plan:");
    expect(commentPress()).not.toBeNull();
    show({ ...fixture(), asks: [...fixture().asks, BRANCH] });
    act(() => document.getSelection()!.removeAllRanges());
    changed();
    show(fixture());
    expect(commentPress()).toBeNull();
    fireEvent.keyDown(log(), { key: "m" });
    expect(body().queryByRole("region", { name: "Quoted text" })).toBeNull();
  });

  test("restoring withdrawn words keeps the quote separate from the answer to a new question", async () => {
    const { show, acted } = noting(fixture(), {
      ...NOTHING_HELD,
      draft: "reply",
      takenBack: { words: "earlier", slots: [] },
    });
    await said();
    selectIn(log(), "Shelf plan:");
    fireEvent.click(commentPress()!);
    show({ ...fixture(), asks: [...fixture().asks, BRANCH] });
    fireEvent.click(body().getByRole("button", { name: "Restore" }));
    expect(draftOf()).toBe("earlier\n\nreply");
    expect(body().getByRole("button", { name: "Remove quote 1" })).toBeTruthy();
    fireEvent.keyDown(body().getByRole("textbox", { name: "Message" }), {
      key: "Enter",
    });
    expect(acted).toEqual([]);
  });

  test("a question arriving while replying cannot take the quote as its answer", async () => {
    const { client, show, acted, notices } = noting(fixture(), {
      ...NOTHING_HELD,
      draft: "keep this",
    });
    await said();
    selectIn(log(), "Shelf plan:");
    fireEvent.click(commentPress()!);
    show({ ...fixture(), asks: [...fixture().asks, BRANCH] });
    fireEvent.keyDown(body().getByRole("textbox", { name: "Message" }), {
      key: "Enter",
    });
    expect([acted, sends(client), draftOf()]).toEqual([[], 0, "keep this"]);
    expect(notices.at(-1)?.words).toContain("quote");
  });

  test("stashing and restoring a reply keeps its quote removable", async () => {
    noting(fixture(), { ...NOTHING_HELD, draft: "still here" });
    await said();
    selectIn(log(), "Shelf plan:");
    fireEvent.click(commentPress()!);
    const stash = () =>
      fireEvent.keyDown(body().getByRole("textbox", { name: "Message" }), {
        key: "s",
        ctrlKey: true,
      });
    stash();
    expect(draftOf()).toBe("");
    stash();
    expect(draftOf()).toBe("still here");
    fireEvent.click(body().getByRole("button", { name: "Remove quote 1" }));
    expect(draftOf()).toBe("still here");
  });

  test("restoring a quote before typing keeps its reply field empty", async () => {
    const { holds } = noting(fixture(), NOTHING_HELD);
    await said();
    selectIn(log(), "jars go left\nbread goes right");
    fireEvent.click(commentPress()!);
    const field = body().getByRole("textbox", { name: "Message" });
    fireEvent.keyDown(field, { key: "s", ctrlKey: true });
    fireEvent.keyDown(field, { key: "s", ctrlKey: true });
    expect(draftOf()).toBe("");
    expect(
      body()
        .getByRole("region", { name: "Quoted text" })
        .querySelector("blockquote")?.textContent,
    ).toBe("jars go left\nbread goes right");
    fireEvent.change(field, { target: { value: "switch them" } });
    expect(holds.current.get(REED)?.draft).toBe(
      "> jars go left\n> bread goes right\n\nswitch them",
    );
  });

  test("Tab with only a quote leaves the field without queuing a message", async () => {
    const data = fixture();
    const tendies = data.tendies.map((t) =>
      t.id === REED
        ? {
            ...t,
            state: {
              kind: "working" as const,
              verb: "working",
              silentFor: null,
            },
          }
        : t,
    );
    const { client } = noting({ ...data, tendies }, NOTHING_HELD);
    await said();
    selectIn(log(), "Shelf plan:");
    fireEvent.click(commentPress()!);
    expect(
      fireEvent.keyDown(body().getByRole("textbox", { name: "Message" }), {
        key: "Tab",
      }),
    ).toBe(true);
    expect(sends(client)).toBe(0);
  });

  test("an oversized quote leaves the reply and the selection intact", async () => {
    const draft = "x".repeat(16 * 1024 - 4);
    const { notices } = noting(fixture(), { ...NOTHING_HELD, draft });
    await said();
    selectIn(log(), "Shelf plan:");
    fireEvent.click(commentPress()!);
    expect([
      draftOf().length,
      document.getSelection()?.toString(),
      notices[0]?.tone,
    ]).toEqual([draft.length, "Shelf plan:", "error"]);
  });

  test("Comment goes when the selection is cleared or lies outside the transcript, and M then does nothing", async () => {
    noting(fixture(), NOTHING_HELD);
    await said();
    selectIn(log(), "jars go left");
    expect(commentPress()).not.toBeNull();
    act(() => document.getSelection()!.removeAllRanges());
    changed();
    expect(commentPress()).toBeNull();
    const outside = document.createElement("p");
    outside.textContent = "words elsewhere";
    document.body.append(outside);
    selectIn(outside, "words elsewhere");
    fireEvent.keyDown(outside, { key: "m" });
    expect([
      commentPress(),
      body().queryByRole("textbox", { name: "Annotation" }),
    ]).toEqual([null, null]);
    outside.remove();
  });
});
