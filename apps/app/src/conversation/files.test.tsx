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
import { useState } from "react";

import {
  answered,
  failed,
  fakeClient,
  type Script,
} from "../../../../packages/client/src/fake";
import {
  SayId,
  SENT_AS_FILE,
  TendyId,
  type KeptFile,
  type LiveLine,
  type QueuedSay,
  type TranscriptRow,
} from "../../../../packages/protocol/src/index";
import { fixture } from "../../../../packages/view/src/fake";
import { manualClock, seqIds } from "../../../../packages/world/src/fake";
import { keptDraft } from "../../test-support/drafts";
import type { Notice } from "../kit/refusal";
import { TimersContext } from "../kit/tip";
import { NOWHERE, type Place } from "../shell/tabs";
import { ScrollContext } from "../transcript/scroll";
import { fakeScroll } from "../../test-support/scroll";
import { memorySends, readFile } from "../../test-support/files";
import {
  NO_ROOM_ON_MACHINE,
  uploadsKeeper,
  type UploadsKeeper,
} from "../../test-support/uploads";
import {
  NO_ROOM_FOR_MESSAGE,
  DRAFT_CHANGED,
  FILES_CHANGED,
  MESSAGE_NOT_ATTACHED,
  TOO_MANY_FILES,
  TOO_MANY_IMAGES,
  type FilePorts,
  type SendKeep,
} from "../composer/attachments";
import {
  NOT_POINTING,
  NOTHING_HELD,
  Talk,
  type Boxes,
  type Held,
} from "./conversation";
import { DRAFT_SAVE_MS } from "./draft";
import { VisibilityContext } from "../transcript/visibility";
import { fakeVisibility } from "../../test-support/visibility";
import { stopsOf } from "./stop";

afterEach(cleanup);

const NO_BOXES: Boxes = { hold: () => () => {} };

const body = () => within(document.body);

const MOSS = TendyId.spelled("t-moss");
const REED = TendyId.spelled("t-reed");

const fileOf = (name: string, type: string, text: string): File =>
  new File([text], name, { type });

type Said = { readonly words: string; readonly files: readonly string[] };

const standOf = (
  rows: readonly TranscriptRow[],
  queued: readonly QueuedSay[],
): LiveLine => ({
  kind: "stand",
  epoch: "e-1",
  n: rows.length,
  page: {
    rows: rows.map((row, n) => ({ n, at: "2026-11-11T11:30:00.000Z", row })),
    older: null,
    newer: null,
  },
  open: [],
  queued,
});

const talking = (given: {
  readonly tendy: TendyId;
  readonly script: Script;
  readonly store: UploadsKeeper;
  readonly rows: readonly TranscriptRow[];
  readonly queued: readonly QueuedSay[];
  readonly sendsAt: Place;
  readonly sends: SendKeep;
}) => {
  const said: Said[] = [];
  const kept = keptDraft("");
  const drafts: string[] = [];
  const script: Script = {
    ...given.store.script,
    "tendies.say": (input) => {
      said.push({
        words: input.words,
        files: input.files.map((file) => given.store.fileOf(file).name),
      });
      return answered({ kind: "done", done: { said: true } });
    },
    "tendies.heldDraft": () => answered(kept.held()),
    "tendies.replaceDraft": ({ version, draft }) => {
      const held = kept.replace(version, draft);
      if (held.draft === draft) drafts.push(draft);
      return answered(held);
    },
    ...given.script,
  };
  const client = fakeClient({
    live: [standOf(given.rows, given.queued)],
    reachable: true,
    script,
    stream: [],
  });
  const clock = manualClock(0);
  const notices: Notice[] = [];
  const picks: (readonly File[])[] = [];
  const files: FilePorts = {
    pick: async () => picks.shift() ?? [],
    read: readFile,
    kept: given.sends,
  };
  const ids = seqIds();
  const stops = stopsOf();
  const Held = () => {
    const [held, setHeld] = useState<Held>(NOTHING_HELD);
    const outbox = useOutboxIn(client.call, clock, given.sendsAt, files);
    const data = fixture();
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
                client={client}
                ids={ids}
                data={data}
                tendy={data.tendies.find((each) => each.id === given.tendy)!}

                now={Date.parse("2026-11-11T12:00:00.000Z")}
                viewer={{ timeZone: "UTC", locale: "en-US" }}
                outside={{
                  open: () => {},
                  copy: async () => {},
                  file: async () => ({ kind: "opened" }),
                }}
                leaves={{ random: () => 0, still: () => true }}
                notice={(notice) => notices.push(notice)}
                held={held}
                onHeld={(change) => setHeld(change)}
                onSettings={() => {}}
                stashAt={NOWHERE}
                outbox={outbox}
                readingAt={NOWHERE}
                boxes={NO_BOXES}
                files={files}
                onAct={() => {}}
              />
            </OnTheMac>
          </VisibilityContext.Provider>
        </ScrollContext.Provider>
      </TimersContext.Provider>
    );
  };
  render(<Held />);
  return { client, clock, notices, said, drafts, picks };
};

const talk = (
  tendy: TendyId,
  script: Script = {},
  store: UploadsKeeper = uploadsKeeper(),
  rows: readonly TranscriptRow[] = [],
  queued: readonly QueuedSay[] = [],
) => ({
  store,
  ...talking({
    tendy,
    script,
    store,
    rows,
    queued,
    sendsAt: NOWHERE,
    sends: memorySends().page(),
  }),
});

const box = async (): Promise<HTMLTextAreaElement> =>
  (await body().findByRole("textbox", {
    name: "Message",
  })) as HTMLTextAreaElement;

const boxChips = (): readonly string[] =>
  [...document.querySelectorAll("[data-box-files] [data-file-chip]")].map(
    (chip) => chip.textContent ?? "",
  );

const settle = () => act(async () => {});

const shown = (selector: string): Promise<HTMLElement> =>
  waitFor(() => {
    const found = document.querySelector<HTMLElement>(selector);
    if (found === null) throw new Error(`nothing matches ${selector}`);
    return found;
  });

const attach = async (
  picks: (readonly File[])[],
  chosen: readonly File[],
): Promise<void> => {
  picks.push(chosen);
  fireEvent.click(await body().findByRole("button", { name: "Attach a file" }));
  await settle();
};

const dragged = (files: readonly File[], types: readonly string[]) => ({
  dataTransfer: { types, files, dropEffect: "none" },
});

describe("files given to a Tendy from the box", () => {
  test("/find beside a file opens the find bar, sends nothing and leaves the file in the box; words on two lines are one search", async () => {
    const { picks, said } = talk(REED);
    await attach(picks, [fileOf("plan.md", "text/markdown", "# plan")]);
    await waitFor(() => expect(boxChips()).toHaveLength(1));
    const field = await box();
    fireEvent.change(field, { target: { value: "/find jam\nplum" } });
    fireEvent.keyDown(field, { key: "Enter" });
    await settle();
    expect([
      body().getByRole<HTMLInputElement>("searchbox").value,
      field.value,
      boxChips().length,
      said,
    ]).toEqual(["jam plum", "", 1, []]);
  });

  test("the paperclip's picked files upload at once and stand as chips of name and size; Send carries them with the words; × takes one off and discards it on the Tendy's machine", async () => {
    const { picks, said, store } = talk(REED);
    await attach(picks, [
      fileOf("plan.md", "text/markdown", "# plan"),
      fileOf("notes.txt", "text/plain", "jam"),
      fileOf("dot.png", "image/png", "png"),
    ]);
    await waitFor(() =>
      expect(boxChips()).toEqual([
        "plan.md · 1kb",
        "notes.txt · 1kb",
        "dot.png · 1kb",
      ]),
    );
    expect(
      store
        .held()
        .map((upload) => new TextDecoder().decode(store.bytesOf(upload))),
    ).toEqual(["# plan", "jam", "png"]);
    fireEvent.click(body().getByRole("button", { name: "Remove notes.txt" }));
    await waitFor(() => expect(store.discarded).toEqual(["notes.txt"]));
    expect(boxChips()).toEqual(["plan.md · 1kb", "dot.png · 1kb"]);
    fireEvent.change(await box(), { target: { value: "read these" } });
    fireEvent.click(body().getByRole("button", { name: "Send" }));
    await waitFor(() =>
      expect(said).toEqual([
        { words: "read these", files: ["plan.md", "dot.png"] },
      ]),
    );
    expect(boxChips()).toEqual([]);
  });

  test("files with no words are sent on their own", async () => {
    const { picks, said } = talk(REED);
    await attach(picks, [fileOf("notes.txt", "text/plain", "jam")]);
    await waitFor(() => expect(boxChips()).toEqual(["notes.txt · 1kb"]));
    fireEvent.click(body().getByRole("button", { name: "Send" }));
    await waitFor(() =>
      expect(said).toEqual([{ words: "", files: ["notes.txt"] }]),
    );
  });

  test("each limit is refused in its old words: a fifth image, a ninth file, an empty file, an image of 8 MiB or more, and an upload the machine refuses", async () => {
    const store = uploadsKeeper();
    store.refuse.add("full.txt");
    const { picks, notices } = talk(REED, {}, store);
    await attach(
      picks,
      [1, 2, 3, 4, 5].map((n) => fileOf(`${n}.png`, "image/png", "p")),
    );
    await waitFor(() => expect(boxChips().length).toBe(4));
    await attach(
      picks,
      [1, 2, 3, 4, 5].map((n) => fileOf(`${n}.txt`, "text/plain", "t")),
    );
    await waitFor(() => expect(boxChips().length).toBe(8));
    expect(notices.map((notice) => notice.words)).toEqual([
      TOO_MANY_IMAGES,
      TOO_MANY_FILES,
    ]);
    cleanup();
    const fresh = talk(REED, {}, store);
    await attach(fresh.picks, [
      fileOf("empty.txt", "text/plain", ""),
      new File([new Uint8Array(8 * 1024 * 1024 + 1)], "huge.png", {
        type: "image/png",
      }),
      fileOf("full.txt", "text/plain", "x"),
    ]);
    await waitFor(() => expect(fresh.notices.length).toBe(3));
    expect(fresh.notices).toEqual([
      { words: "“empty.txt” is empty.", tone: "error" },
      { words: "“huge.png” must be an image under 8 MiB.", tone: "error" },
      {
        words:
          "This machine is too low on free storage to accept another attachment.",
        tone: "error",
      },
    ]);
    expect(boxChips()).toEqual([]);
  });

  test("files dragged over the conversation stand a drop target with a solid border, a drop attaches them and folds it, and a drag of anything else stands none", async () => {
    const { store } = talk(REED);
    const surface = (await body().findByRole("region", {
      name: "Conversation with Thistle",
    })) as HTMLElement;
    const notes = fileOf("notes.txt", "text/plain", "jam");
    fireEvent.dragEnter(surface, dragged([notes], ["Files"]));
    const target = document.querySelector<HTMLElement>("[data-file-drop]")!;
    expect([
      target.textContent,
      target.className.includes("border-dashed"),
      target.className.includes("border-accent"),
      target.querySelector("svg") !== null,
    ]).toEqual(["Drop to attach", false, true, true]);
    fireEvent.drop(surface, dragged([notes], ["Files"]));
    expect(document.querySelector("[data-file-drop]")).toBeNull();
    await waitFor(() => expect(boxChips()).toEqual(["notes.txt · 1kb"]));
    expect(store.held().length).toBe(1);
    fireEvent.dragEnter(surface, dragged([], ["text/plain"]));
    expect(document.querySelector("[data-file-drop]")).toBeNull();
  });

  test("a pasted file attaches and stays out of the words", async () => {
    talk(REED);
    const field = await box();
    fireEvent.paste(field, {
      clipboardData: {
        items: [
          {
            kind: "file",
            getAsFile: () => fileOf("shot.png", "image/png", "png"),
          },
        ],
      },
    });
    await waitFor(() => expect(boxChips()).toEqual(["shot.png · 1kb"]));
    expect(field.value).toBe("");
  });
});

describe("Send while files still attach", () => {
  test("the message stands at once with each file attaching, the box is empty, and the say goes with every file once they land", async () => {
    const { picks, said, client } = talk(REED);
    const release = client.holds();
    await attach(picks, [
      fileOf("a.txt", "text/plain", "aa"),
      fileOf("b.txt", "text/plain", "bb"),
    ]);
    await waitFor(() => expect(boxChips()).toEqual(["attaching…"]));
    fireEvent.change(await box(), { target: { value: "read both" } });
    fireEvent.click(body().getByRole("button", { name: "Send" }));
    await shown("[data-file=going]");
    expect(
      body()
        .getAllByRole("progressbar")
        .map((one) => [
          one.getAttribute("aria-label"),
          one.getAttribute("aria-valuenow"),
          one.getAttribute("aria-valuetext"),
        ]),
    ).toEqual([
      ["Sending a.txt", "0", "0% of 2 bytes"],
      ["Sending b.txt", "0", "0% of 2 bytes"],
    ]);
    expect([boxChips(), (await box()).value]).toEqual([[], ""]);
    release();
    await waitFor(() =>
      expect(said).toEqual([{ words: "read both", files: ["a.txt", "b.txt"] }]),
    );
  });

  const failing = async () => {
    const store = uploadsKeeper();
    store.refuse.add("bad.txt");
    const talked = talk(REED, {}, store);
    const release = talked.client.holds();
    await attach(talked.picks, [
      fileOf("ok.txt", "text/plain", "ok"),
      fileOf("bad.txt", "text/plain", "no"),
    ]);
    await waitFor(() => expect(boxChips()).toEqual(["attaching…"]));
    fireEvent.change(await box(), { target: { value: "both please" } });
    fireEvent.click(body().getByRole("button", { name: "Send" }));
    release();
    const failed = await shown("[data-not-delivered]");
    return { ...talked, failed };
  };

  test("a file that fails says so on itself, the message says which file and why, and offers Retry, Send without it and Take back, each with a glyph", async () => {
    const { failed, said } = await failing();
    expect(failed.querySelector("p")!.textContent).toBe(
      "“bad.txt” did not attach: This machine is too low on free storage to accept another attachment.",
    );
    const presses = [...failed.querySelectorAll("button")];
    expect(
      presses.map((press) => [
        press.textContent,
        press.querySelector("svg") !== null,
      ]),
    ).toEqual([
      ["Retry", true],
      ["Send without it", true],
      ["Take back", true],
    ]);
    expect(
      [...document.querySelectorAll("[data-file]")].map((one) => [
        one.getAttribute("data-file"),
        one.querySelector("[data-file-facts]")?.textContent,
        one.querySelector("[role=status]")?.textContent,
      ]),
    ).toEqual([
      ["here", "2 bytes", undefined],
      ["failed", "Not attached", "bad.txt: Not attached"],
    ]);
    expect(said).toEqual([]);
  });

  test("a message its machine may have already, whose file is then refused on Retry, can be deleted and not taken back", async () => {
    const store = uploadsKeeper();
    const { picks, client } = talk(
      REED,
      {
        "tendies.say": () => {
          store.forget();
          store.refuse.add("a.txt");
          return failed(500, "machine", "it stopped halfway");
        },
      },
      store,
    );
    await attach(picks, [fileOf("a.txt", "text/plain", "aa")]);
    await waitFor(() => expect(boxChips()).toEqual(["a.txt · 1kb"]));
    fireEvent.click(body().getByRole("button", { name: "Send" }));
    const pressesOf = (row: HTMLElement) =>
      within(row)
        .getAllByRole("button")
        .map((press) => press.textContent);
    const stopped = await shown("[data-not-delivered]");
    expect(pressesOf(stopped)).toEqual(["Retry", "Delete"]);
    fireEvent.click(within(stopped).getByRole("button", { name: "Retry" }));
    await waitFor(() =>
      expect(
        document.querySelector("[data-not-delivered] p")?.textContent,
      ).toBe(`“a.txt” did not attach: ${NO_ROOM_ON_MACHINE}`),
    );
    const refused = await shown("[data-not-delivered]");
    expect(pressesOf(refused)).toEqual(["Retry", "Send without it", "Delete"]);
    fireEvent.click(within(refused).getByRole("button", { name: "Delete" }));
    await waitFor(() =>
      expect(document.querySelector("[data-not-delivered]")).toBeNull(),
    );
    expect(
      client.calls.filter((one) => one.name === "tendies.say").length,
    ).toBe(1);
  });

  test("Retry uploads the failed file again and the say goes with both", async () => {
    const { failed, said, store } = await failing();
    store.refuse.delete("bad.txt");
    fireEvent.click(within(failed).getByRole("button", { name: "Retry" }));
    await waitFor(() =>
      expect(said).toEqual([
        { words: "both please", files: ["ok.txt", "bad.txt"] },
      ]),
    );
  });

  test("Send without it sends the words with the files that landed", async () => {
    const { failed, said } = await failing();
    fireEvent.click(
      within(failed).getByRole("button", { name: "Send without it" }),
    );
    await waitFor(() =>
      expect(said).toEqual([{ words: "both please", files: ["ok.txt"] }]),
    );
  });

  test("Take back gives the words and the files that arrived back to an empty box, and holds them behind Restore over words already typed", async () => {
    const first = await failing();
    fireEvent.click(
      within(first.failed).getByRole("button", { name: "Take back" }),
    );
    await waitFor(async () => expect((await box()).value).toBe("both please"));
    expect([
      boxChips(),
      document.querySelector("[data-not-delivered]"),
      first.store.held().length,
    ]).toEqual([["ok.txt · 1kb"], null, 1]);
    cleanup();
    const second = await failing();
    fireEvent.change(await box(), { target: { value: "something new" } });
    fireEvent.click(
      within(second.failed).getByRole("button", { name: "Take back" }),
    );
    const taken = await shown("[data-taken-back]");
    expect([
      taken.textContent,
      (await box()).value,
      boxChips(),
      second.store.held().length,
    ]).toEqual([
      "Taken back: “both please”Restoreok.txt · 1kb",
      "something new",
      [],
      1,
    ]);
  });

  test("Take back after Stop lets a pending file finish in the box and be removed before sending", async () => {
    const { picks, said, client } = talk(MOSS, {
      "tendies.stop": () => answered({ kind: "stopped", withdrawn: [] }),
    });
    const release = client.holds();
    await attach(picks, [fileOf("a.txt", "text/plain", "aa")]);
    const field = await box();
    fireEvent.change(field, { target: { value: "read it" } });
    fireEvent.keyDown(field, { key: "Enter" });
    await shown("[data-attaching-caption]");
    fireEvent.keyDown(field, { key: "Escape" });
    const row = await shown("[data-not-delivered]");
    fireEvent.click(within(row).getByRole("button", { name: "Take back" }));
    expect(field.value).toBe("read it");
    release();
    await waitFor(() => expect(boxChips()).toEqual(["a.txt · 1kb"]));
    expect(said).toEqual([]);
    fireEvent.click(body().getByRole("button", { name: "Remove a.txt" }));
    fireEvent.keyDown(field, { key: "Enter" });
    await waitFor(() =>
      expect(said).toEqual([{ words: "read it", files: [] }]),
    );
  });

  test("a message taken back while its file is on its way goes on uploading in the box, and is sent whole from there", async () => {
    const { picks, said, client } = talk(REED);
    const release = client.holds();
    await attach(picks, [fileOf("a.txt", "text/plain", "aa")]);
    fireEvent.change(await box(), { target: { value: "read it" } });
    fireEvent.click(body().getByRole("button", { name: "Send" }));
    const onItsWay = await shown("[data-attaching-caption]");
    fireEvent.click(
      within(onItsWay).getByRole("button", { name: "Take back" }),
    );
    await waitFor(async () => expect((await box()).value).toBe("read it"));
    expect(boxChips()).toEqual(["attaching…"]);
    release();
    await waitFor(() => expect(boxChips()).toEqual(["a.txt · 1kb"]));
    expect(said).toEqual([]);
    fireEvent.click(body().getByRole("button", { name: "Send" }));
    await waitFor(() =>
      expect(said).toEqual([{ words: "read it", files: ["a.txt"] }]),
    );
  });

  test("a short message sent after an upload says what it waits for, and Send now sends it alone", async () => {
    const { picks, said, client } = talk(REED);
    const release = client.holds();
    await attach(picks, [fileOf("film.mp4", "video/mp4", "film")]);
    fireEvent.click(body().getByRole("button", { name: "Send" }));
    await shown("[data-attaching-caption]");
    fireEvent.change(await box(), { target: { value: "and a word" } });
    fireEvent.click(body().getByRole("button", { name: "Send" }));
    const waits = await body().findByText("Waits for film.mp4");
    fireEvent.click(
      within(waits.parentElement!).getByRole("button", { name: "Send now" }),
    );
    await waitFor(() =>
      expect(body().queryByText("Waits for film.mp4")).toBeNull(),
    );
    release();
    await waitFor(() =>
      expect(said).toEqual([
        { words: "and a word", files: [] },
        { words: "", files: ["film.mp4"] },
      ]),
    );
  });
});

const NOTES: KeptFile = {
  id: "f-9" as KeptFile["id"],
  name: "notes.txt",
  mimeType: "text/plain",
  sizeBytes: 2048,
};

describe("files back on Stop and Take back", () => {
  test("Stop puts the taken words and files into an empty box", async () => {
    talk(MOSS, {
      "tendies.stop": () =>
        answered({
          kind: "stopped",
          withdrawn: [{ words: "and these", files: [NOTES] }],
        }),
    });
    fireEvent.keyDown(await box(), { key: "Escape" });
    await waitFor(async () => expect((await box()).value).toBe("and these"));
    expect(boxChips()).toEqual(["notes.txt · 2kb"]);
  });

  test("over words already typed the files wait behind Restore with the words, and Restore puts both in the box", async () => {
    talk(MOSS, {
      "tendies.stop": () =>
        answered({
          kind: "stopped",
          withdrawn: [{ words: "and these", files: [NOTES] }],
        }),
    });
    const field = await box();
    fireEvent.change(field, { target: { value: "typed since" } });
    fireEvent.keyDown(field, { key: "Escape" });
    const line = await shown("[data-taken-back]");
    expect([line.textContent, boxChips()]).toEqual([
      "Taken back: “and these”Restorenotes.txt · 2kb",
      [],
    ]);
    fireEvent.click(within(line).getByRole("button", { name: "Restore" }));
    expect([field.value, boxChips()]).toEqual([
      "and these\n\ntyped since",
      ["notes.txt · 2kb"],
    ]);
  });

  test("Take back on a queued message brings its files back with its words", async () => {
    const id = SayId.spelled("say-1");
    talk(
      REED,
      {
        "tendies.withdraw": () =>
          answered({ kind: "taken", words: "queued words", files: [NOTES] }),
      },
      uploadsKeeper(),
      [],
      [
        {
          id,
          words: "queued words",
          files: [
            { name: "notes.txt", mimeType: "text/plain", sizeBytes: 2048 },
          ],
          pointed: [],
          waits: { kind: "queued" },
          from: { kind: "person" },
          about: { kind: "nothing" },
        },
      ],
    );
    fireEvent.click(await body().findByRole("button", { name: "Take back" }));
    await waitFor(async () => expect((await box()).value).toBe("queued words"));
    expect(boxChips()).toEqual(["notes.txt · 2kb"]);
  });
});

describe("a sent message's files", () => {
  test("a person row draws every file and picture with its own glyph, its name and its size", async () => {
    const files = [
      { name: "plan.md", mimeType: "text/markdown", sizeBytes: 10 },
      { name: "a.png", mimeType: "image/png", sizeBytes: 10 },
      { name: "notes.txt", mimeType: "text/plain", sizeBytes: 10 },
      { name: "b.jpg", mimeType: "image/jpeg", sizeBytes: 10 },
    ];
    talk(REED, {}, uploadsKeeper(), [
      {
        kind: "person",
        words: "look",
        id: null,
        files,
        pointed: [],
        how: { kind: "typed", from: "here" },
      },
    ]);
    const row = await shown("[data-entry-key]");
    expect(
      [...row.querySelectorAll("[data-file]")].map((one) => [
        one.textContent,
        one.querySelector("[data-glyph]")?.getAttribute("data-glyph"),
      ]),
    ).toEqual([
      ["plan.md10 bytes", "file"],
      ["a.png10 bytes", "picture"],
      ["notes.txt10 bytes", "file"],
      ["b.jpg10 bytes", "picture"],
    ]);
  });
});

describe("a long message", () => {
  const LONG = "x".repeat(20_000);

  test("Stop during a long message upload keeps the draft and its files until a fresh Send", async () => {
    const { client, picks, said, store, notices } = talk(MOSS, {
      "tendies.stop": () => answered({ kind: "stopped", withdrawn: [] }),
    });
    await attach(picks, [fileOf("notes.txt", "text/plain", "jam")]);
    await waitFor(() => expect(boxChips()).toEqual(["notes.txt · 1kb"]));
    const release = client.holds();
    const field = await box();
    fireEvent.change(field, { target: { value: LONG } });
    fireEvent.keyDown(field, { key: "Enter" });
    await waitFor(() =>
      expect(
        client.calls.filter((call) => call.name === "files.begin"),
      ).toHaveLength(2),
    );
    fireEvent.keyDown(field, { key: "Escape" });
    await waitFor(() =>
      expect(client.calls.some((call) => call.name === "tendies.stop")).toBe(
        true,
      ),
    );
    release();
    await settle();
    expect([said.length, field.value === LONG, boxChips(), notices]).toEqual([
      0,
      true,
      ["notes.txt · 1kb"],
      [],
    ]);
    expect(store.discarded).toEqual(["message-id-2.txt"]);

    fireEvent.keyDown(field, { key: "Enter" });
    await waitFor(() => expect(said).toHaveLength(1));
    expect(said[0]!.files).toEqual(["notes.txt", "message-id-4.txt"]);
  });

  test("is uploaded first as message-<id>.txt and said as the sentence pointing at it, with the box's files", async () => {
    const { picks, said, store } = talk(REED);
    await attach(picks, [fileOf("notes.txt", "text/plain", "jam")]);
    await waitFor(() => expect(boxChips()).toEqual(["notes.txt · 1kb"]));
    fireEvent.change(await box(), { target: { value: LONG } });
    expect(body().getByText(SENT_AS_FILE)).toBeDefined();
    fireEvent.click(body().getByRole("button", { name: "Send" }));
    await waitFor(() => expect(said.length).toBe(1));
    expect([
      said[0]!.files,
      store.held().map((upload) => store.bytesOf(upload).byteLength),
    ]).toEqual([
      ["notes.txt", "message-id-2.txt"],
      [3, LONG.length],
    ]);
    expect(said[0]).toEqual({
      words: `My message is attached as message-id-2.txt. Read the complete file and respond to it. It begins:\n\n${"x".repeat(599)}…`,
      files: ["notes.txt", "message-id-2.txt"],
    });
  });

  test("with eight files already in the box it is refused in the old words and the draft is kept", async () => {
    const { picks, notices, said } = talk(REED);
    await attach(
      picks,
      [1, 2, 3, 4, 5, 6, 7, 8].map((n) =>
        fileOf(`${n}.txt`, "text/plain", "t"),
      ),
    );
    await waitFor(() => expect(boxChips().length).toBe(8));
    fireEvent.change(await box(), { target: { value: LONG } });
    fireEvent.click(body().getByRole("button", { name: "Send" }));
    await waitFor(() =>
      expect(notices.map((notice) => notice.words)).toEqual([
        NO_ROOM_FOR_MESSAGE,
      ]),
    );
    expect([(await box()).value === LONG, said]).toEqual([true, []]);
  });

  test("when its file cannot be made it is not sent, says so, and keeps its words", async () => {
    const store = uploadsKeeper();
    store.refuse.add("message-id-1.txt");
    const { notices, said } = talk(REED, {}, store);
    fireEvent.change(await box(), { target: { value: LONG } });
    fireEvent.click(body().getByRole("button", { name: "Send" }));
    await waitFor(() =>
      expect(notices.map((notice) => notice.words)).toEqual([
        MESSAGE_NOT_ATTACHED,
      ]),
    );
    expect([(await box()).value === LONG, said]).toEqual([true, []]);
  });

  test("when the draft changes while its file uploads it is not sent, says so in the old words, keeps the new draft and discards the file", async () => {
    const { notices, said, store } = talk(REED);
    const field = await box();
    fireEvent.change(field, { target: { value: LONG } });
    fireEvent.click(body().getByRole("button", { name: "Send" }));
    fireEvent.change(field, { target: { value: `${LONG} and more` } });
    await waitFor(() =>
      expect(notices.map((notice) => notice.words)).toEqual([DRAFT_CHANGED]),
    );
    await waitFor(() => expect(store.discarded).toEqual(["message-id-1.txt"]));
    expect([said, field.value === `${LONG} and more`]).toEqual([[], true]);
  });

  test("when the box's files change while its file uploads it is not sent, says so in the old words, and discards the file", async () => {
    const { picks, notices, said, store } = talk(REED);
    await attach(picks, [fileOf("notes.txt", "text/plain", "jam")]);
    await waitFor(() => expect(boxChips()).toEqual(["notes.txt · 1kb"]));
    fireEvent.change(await box(), { target: { value: LONG } });
    fireEvent.click(body().getByRole("button", { name: "Send" }));
    fireEvent.click(body().getByRole("button", { name: "Remove notes.txt" }));
    await waitFor(() =>
      expect(notices.map((notice) => notice.words)).toEqual([FILES_CHANGED]),
    );
    await waitFor(() =>
      expect([store.discarded.length, store.held().length]).toEqual([2, 0]),
    );
    expect([said, (await box()).value === LONG]).toEqual([[], true]);
  });

  test("a draft over the bound is not kept on the daemon, and says nothing more than that it goes as an attachment", async () => {
    const { clock, drafts, notices } = talk(REED);
    fireEvent.change(await box(), { target: { value: "short" } });
    await act(async () => clock.advance(DRAFT_SAVE_MS));
    fireEvent.change(await box(), { target: { value: LONG } });
    await act(async () => clock.advance(DRAFT_SAVE_MS));
    await settle();
    expect([drafts, notices]).toEqual([["short"], []]);
  });
});

describe("a line kept over a reload", () => {
  test("a message whose file was still on its way when the page closed goes on by itself after a reload, words and file", async () => {
    const kept = new Map<string, string>();
    const sendsAt: Place = {
      read: () => kept.get("sends") ?? null,
      write: (text) => void kept.set("sends", text),
    };
    const store = uploadsKeeper();
    const sends = memorySends().page();
    const reloaded = {
      tendy: REED,
      script: {},
      store,
      rows: [],
      queued: [],
      sendsAt,
      sends,
    };
    const first = talking(reloaded);
    first.client.holds();
    await attach(first.picks, [fileOf("plan.md", "text/markdown", "# plan")]);
    fireEvent.change(await box(), { target: { value: "read the plan" } });
    fireEvent.click(body().getByRole("button", { name: "Send" }));
    await shown("[data-attaching-caption]");
    cleanup();
    const { said } = talking(reloaded);
    await waitFor(() =>
      expect(said).toEqual([{ words: "read the plan", files: ["plan.md"] }]),
    );
    await waitFor(() => expect(kept.get("sends")).toBe("[]"));
  });
});
