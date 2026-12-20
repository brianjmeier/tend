import "../../test-support/dom";
import { WINDOW_REACH } from "../kit/offered";
import { TURNS_AT_ONCE } from "../../test-support/garden-app-harness";

import { afterEach, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
  within,
} from "@testing-library/react";

import {
  answered,
  fakeClient,
  type Script,
} from "../../../../packages/client/src/fake";
import {
  PageId,
  TendyId,
  ThreadId,
  type Thread,
} from "../../../../packages/protocol/src/index";
import type { Data } from "../../../../packages/view/src/index";
import {
  FIXTURE_NOW,
  fixture,
  fixtureBodies,
} from "../../../../packages/view/src/fake";
import { manualClock, seqIds } from "../../../../packages/world/src/fake";
import { RESTING_APPEARANCE } from "../../test-support/appearance";
import { DESK_SCREENS } from "../../test-support/screens";
import { answersBodies } from "../../test-support/pages";
import { GardenApp, HOME_OPENING } from "../garden-app";
import { fakeScroll } from "../../test-support/scroll";
import { pickingNothing } from "../../test-support/files";
import { NOWHERE } from "../shell/tabs";
import { revealInBrowser } from "../files/downloads";
import { NO_ALERTS } from "../asks/alerts";
import { fakeVisibility } from "../../test-support/visibility";
import { memoryNotes } from "../../test-support/starts";
import { fakeStored } from "../stored/fake";

afterEach(cleanup);

const OTTER = TendyId.spelled("t-dusk-otter");

const SCRIPT: Script = {
  "tendies.transcript": () => answered({ rows: [], older: null, newer: null }),
  "comments.reply": () => answered({ replied: 1 }),
  "comments.resolve": () => answered({ resolved: 1 }),
  "boards.page": answersBodies(fixtureBodies()),
};

const kept = (resolved: Thread["resolved"]): Thread => ({
  id: ThreadId.spelled("th-kept"),
  tendy: OTTER,
  from: { kind: "person" },
  about: {
    kind: "page",
    page: PageId.spelled("handoff"),
    on: {
      kind: "element",
      selector: "p:nth-of-type(1)",
      quote: "The invoice lines now round half to even.",
    },
  },
  body: "Who asked?",
  at: "2026-11-11T11:28:00.000Z",
  replies: [
    {
      from: { kind: "tendy", tendy: OTTER },
      body: "Finance did.",
      at: "2026-11-11T11:29:00.000Z",
    },
  ],
  resolved,
});

const withThread = (resolved: Thread["resolved"]): Data => ({
  ...fixture(),
  threads: [...fixture().threads, kept(resolved)],
});

const canvas = (): HTMLElement =>
  document.querySelector("[data-commentable]") as HTMLElement;
const thread = (): HTMLElement =>
  document.querySelector("[data-dot-thread]") as HTMLElement;
const willow = (): HTMLElement => {
  const line = within(document.body)
    .getAllByRole("tree", { name: "Gardens" })
    .reverse()
    .map((tree) => within(tree).queryByRole("treeitem", { name: /Willow/ }))
    .find((one) => one !== null);
  if (line === undefined || line === null)
    throw new Error("no tree named Gardens lists Willow yet");
  return line;
};

const tallScroll = () => {
  const scroll = fakeScroll();
  scroll.tall = 600;
  return scroll;
};

const openedOn = async (
  client: ReturnType<typeof fakeClient>,
): Promise<HTMLElement> => {
  render(
    <GardenApp
      practice={null}
      stashes={() => NOWHERE}
      stored={fakeStored()}
      starts={memoryNotes().notes}
      client={client}
      clock={manualClock(FIXTURE_NOW)}
      every={() => () => {}}
      opening={HOME_OPENING}
      viewer={{ timeZone: "UTC", locale: "en-US" }}
      outside={{
        open: () => {},
        copy: async () => {},
        file: async () => ({ kind: "opened" }),
      }}
      leaves={{ random: () => 0, still: () => false }}
      turn={TURNS_AT_ONCE}
      appearance={RESTING_APPEARANCE}
      ids={seqIds()}
      scroll={tallScroll()}
      visibility={fakeVisibility()}
      files={pickingNothing}
      reveal={revealInBrowser}
      alerts={NO_ALERTS}
      updates={null}
      overlay={null}
      screens={DESK_SCREENS}
      reach={WINDOW_REACH}
      platform="other"
    />,
  );
  fireEvent.click(await waitFor(() => willow()));
  await waitFor(() => expect(canvas()).not.toBeNull());
  fireEvent.click(
    canvas().querySelector<HTMLElement>(
      '[data-comment-dot="p:nth-of-type(1)"]',
    )!,
  );
  return thread();
};

test("a reply and a resolve on a page's comment thread reach the daemon from the page as comments.reply and comments.resolve, with the thread and the words", async () => {
  const client = fakeClient({
    live: [],
    reachable: true,
    script: SCRIPT,
    stream: [withThread(null)],
  });
  const sent = (name: string) =>
    client.calls.filter((call) => call.name === name).map((call) => call.input);
  await openedOn(client);
  const reply = await waitFor(
    () =>
      within(thread()).getByRole("textbox", {
        name: "Reply",
      }) as HTMLTextAreaElement,
  );
  fireEvent.change(reply, { target: { value: "Thanks." } });
  fireEvent.keyDown(reply, { key: "Enter", metaKey: true });
  await waitFor(() =>
    expect(sent("comments.reply")).toEqual([
      { thread: "th-kept", body: "Thanks." },
    ]),
  );
  fireEvent.click(within(thread()).getByRole("button", { name: "Resolve" }));
  await waitFor(() =>
    expect(sent("comments.resolve")).toEqual([
      { thread: "th-kept", resolved: true },
    ]),
  );
  await act(async () =>
    client.show(
      withThread({ by: { kind: "person" }, at: "2026-11-11T11:30:00.000Z" }),
    ),
  );
  fireEvent.click(
    within(document.querySelector<HTMLElement>("[data-zoom]")!).getByRole(
      "button",
      { name: "Comment mode (N)" },
    ),
  );
  fireEvent.click(
    within(
      document.querySelector<HTMLElement>("[data-comment-bar]")!,
    ).getByRole("button", { name: /^Comments/ }),
  );
  const list = document.querySelector<HTMLElement>("[data-comment-panel]")!;
  expect(within(list).getByRole("region", { name: "Resolved" })).toBeTruthy();
  fireEvent.click(
    within(list).getByRole("button", { name: /^Open comment 1/ }),
  );
  fireEvent.click(within(list).getByRole("button", { name: "Reopen" }));
  await waitFor(() =>
    expect(sent("comments.resolve")).toEqual([
      { thread: "th-kept", resolved: true },
      { thread: "th-kept", resolved: false },
    ]),
  );
});

const failsOnce = (then: () => ReturnType<typeof answered>) => {
  const answers: (() => ReturnType<typeof answered>)[] = [
    () => {
      throw new Error("the socket closed");
    },
    then,
  ];
  return () => answers.shift()!();
};

test("a reply whose call fails before the daemon answers says what failed by the thread, and trying again sends it", async () => {
  const client = fakeClient({
    live: [],
    reachable: true,
    script: {
      ...SCRIPT,
      "comments.reply": failsOnce(() => answered({ replied: 1 })),
    },
    stream: [withThread(null)],
  });
  const sent = () =>
    client.calls
      .filter((call) => call.name === "comments.reply")
      .map((call) => call.input);
  const shown = await openedOn(client);
  const reply = await waitFor(
    () =>
      within(shown).getByRole("textbox", {
        name: "Reply",
      }) as HTMLTextAreaElement,
  );
  fireEvent.change(reply, { target: { value: "Thanks." } });
  fireEvent.keyDown(reply, { key: "Enter", metaKey: true });
  await waitFor(() =>
    expect(within(thread()).getByRole("alert").textContent).toBe(
      "The reply was not sent: the call failed before the daemon answered: the socket closed",
    ),
  );
  fireEvent.click(within(thread()).getByRole("button", { name: "Try again" }));
  await waitFor(() => expect(sent()).toHaveLength(2));
  await waitFor(() => expect(within(thread()).queryByRole("alert")).toBeNull());
  expect(sent()).toEqual([
    { thread: "th-kept", body: "Thanks." },
    { thread: "th-kept", body: "Thanks." },
  ]);
});

test("a resolve whose call fails before the daemon answers says what failed by the thread, and trying again resolves it", async () => {
  const client = fakeClient({
    live: [],
    reachable: true,
    script: {
      ...SCRIPT,
      "comments.resolve": failsOnce(() => answered({ resolved: 1 })),
    },
    stream: [withThread(null)],
  });
  const sent = () =>
    client.calls
      .filter((call) => call.name === "comments.resolve")
      .map((call) => call.input);
  const shown = await openedOn(client);
  fireEvent.click(
    await waitFor(() => within(shown).getByRole("button", { name: "Resolve" })),
  );
  await waitFor(() =>
    expect(within(thread()).getByRole("alert").textContent).toBe(
      "The thread was not resolved: the call failed before the daemon answered: the socket closed",
    ),
  );
  fireEvent.click(within(thread()).getByRole("button", { name: "Try again" }));
  await waitFor(() => expect(sent()).toHaveLength(2));
  await waitFor(() => expect(within(thread()).queryByRole("alert")).toBeNull());
  expect(sent()).toEqual([
    { thread: "th-kept", resolved: true },
    { thread: "th-kept", resolved: true },
  ]);
});

test("a board pin can be placed while the chat composer is open", async () => {
  const client = fakeClient({
    live: [],
    reachable: true,
    script: SCRIPT,
    stream: [withThread(null)],
  });
  await openedOn(client);
  fireEvent.click(
    canvas().querySelector<HTMLElement>(
      '[data-comment-dot="p:nth-of-type(1)"]',
    )!,
  );
  const board = canvas().closest<HTMLElement>("[data-conversation]")!;
  expect(board.querySelector('[data-composer=""]')).not.toBeNull();
  fireEvent.click(
    within(board).getByRole("button", { name: "Comment mode (N)" }),
  );
  fireEvent.click(board, { clientX: 844, clientY: 334 });
  expect(board.querySelector("[data-composer-head]")?.textContent).toContain(
    "On the board",
  );
});

test("reopening a thread during a slow reply cannot send it twice or lose the next draft", async () => {
  const client = fakeClient({
    live: [],
    reachable: true,
    script: SCRIPT,
    stream: [withThread(null)],
  });
  await openedOn(client);
  const reply = () =>
    within(thread()).getByRole("textbox", {
      name: "Reply",
    }) as HTMLTextAreaElement;
  const toggle = () =>
    fireEvent.click(
      canvas().querySelector<HTMLElement>(
        '[data-comment-dot="p:nth-of-type(1)"]',
      )!,
    );
  const release = client.holds();
  fireEvent.change(reply(), { target: { value: "Thanks." } });
  fireEvent.keyDown(reply(), { key: "Enter", metaKey: true });
  toggle();
  expect(thread()).toBeNull();
  toggle();
  fireEvent.keyDown(reply(), { key: "Enter", metaKey: true });
  expect(
    client.calls.filter((call) => call.name === "comments.reply"),
  ).toHaveLength(1);
  fireEvent.change(reply(), { target: { value: "One more thing." } });
  await act(async () => release());
  expect(reply().value).toBe("One more thing.");
});
