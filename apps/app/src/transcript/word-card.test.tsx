import "../../test-support/dom";
import { afterEach, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
} from "@testing-library/react";
import {
  TendyId,
  type FoundWord,
  type WordCard,
  type WordOpened,
} from "../../../../packages/protocol/src/index";
import { manualClock } from "../../../../packages/world/src/fake";
import type { Ask, PressAnswer } from "../descriptions/acts";
import type { Notice } from "../kit/refusal";
import { TimersContext } from "../kit/timers";
import { WordsContext } from "./markdown";
import { NO_TENDY_REFS } from "./tendy-refs";
import { openedWord } from "./opened-words";
import { WordPanel } from "./word-card";

afterEach(cleanup);

const garden = TendyId.spelled("t-willow");
const found: FoundWord = {
  said: "GAR-42",
  chip: { words: "", tone: "plain" },
  card: "earlier",
  url: null,
};
const detail: WordCard = {
  provider: "Linear",
  reference: found.said,
  title: "Protect the seedlings",
  url: "https://linear.app/demo/issue/GAR-42",
  status: { words: "In progress", tone: "waits" },
  subtitle: "Orchard",
  card: "Scheduled for Friday",
  actions: [
    {
      id: "one",
      label: "Comment",
      confirm: "Post to GAR-42?",
      prompt: "Write a comment",
    },
    {
      id: "two",
      label: "Move to Done",
      confirm: "Mark GAR-42 done?",
      prompt: null,
    },
  ],
};

const askOf = (
  read: () => WordOpened | Promise<WordOpened>,
  press: () => PressAnswer | Promise<PressAnswer>,
) => {
  const calls: unknown[] = [];
  const ask = (async (input: { kind: string }) => {
    calls.push(input);
    return input.kind === "openWord" ? read() : press();
  }) as Ask;
  return { ask, calls };
};

const mountWith = (ask: Ask, shown: FoundWord) => {
  const opened: string[] = [];
  const copied: string[] = [];
  const notices: Notice[] = [];
  const tree = (asking: Ask) => (
    <TimersContext.Provider value={manualClock(0)}>
      <WordsContext.Provider
        value={{
          open: (url) => opened.push(url),
          copy: async (url) => {
            copied.push(url);
          },
          notice: (notice) => {
            notices.push(notice);
          },
          file: async () => ({ kind: "desktop" }),
          machine: null,
          tendies: NO_TENDY_REFS,
        }}
      >
        <WordPanel
          found={shown}
          access={{ garden, ask: asking }}
          draw={(card) => <div>{card}</div>}
          onRefresh={() => {}}
        />
      </WordsContext.Provider>
    </TimersContext.Provider>
  );
  const view = render(tree(ask));
  return {
    view,
    swap: (next: Ask) => view.rerender(tree(next)),
    opened,
    copied,
    notices,
    click: (name: string) =>
      fireEvent.click(view.getByRole("button", { name })),
  };
};

const mountCard = (
  read: () => WordOpened,
  press: () => PressAnswer = () => ({ kind: "ran" }),
) => {
  const { ask, calls } = askOf(read, press);
  return { ...mountWith(ask, found), calls };
};

const never = () => new Promise<WordOpened>(() => {});

test("a read-only card still links its reference, with the status heading the explanation and no action bar", async () => {
  const { view } = mountCard(() => ({
    kind: "card",
    detail: { ...detail, actions: [] },
  }));
  const link = await view.findByRole("link", {
    name: /GAR-42.*Open in Linear/,
  });
  expect(link.getAttribute("href")).toBe(detail.url);
  expect(
    view.getAllByRole("heading").map((heading) => heading.textContent),
  ).toEqual([detail.title, detail.status.words]);
  const status = view.getByRole("heading", { name: detail.status.words });
  expect([
    status.classList.contains("before:bg-waits"),
    status.classList.contains("text-ink"),
  ]).toEqual([true, true]);
  expect(view.getByText(detail.card)).toBeTruthy();
  expect(view.queryByRole("group", { name: "Actions" })).toBeNull();
});

test("the card links to the canonical item and only submits confirmed input with the offered id", async () => {
  const { view, calls, opened, copied, click } = mountCard(() => ({
    kind: "card",
    detail,
  }));
  await view.findByText(detail.title);
  const link = view.getByRole("link", { name: /GAR-42.*Open in Linear/ });
  expect(link.getAttribute("href")).toBe(detail.url);
  fireEvent.click(link);
  click("Copy link");
  expect([opened, copied]).toEqual([[detail.url], [detail.url]]);
  click("Move to Done");
  expect(view.getByText("Mark GAR-42 done?")).toBeDefined();
  click("Cancel");
  expect(calls).toEqual([{ kind: "openWord", garden, said: "GAR-42" }]);
  click("Comment");
  const input = view.getByRole("textbox");
  fireEvent.change(input, { target: { value: "  " } });
  expect(
    (view.getByRole("button", { name: "Post comment" }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
  fireEvent.change(input, { target: { value: "New date" } });
  click("Post comment");
  await waitFor(() => expect(calls).toHaveLength(3));
  expect(calls[1]).toEqual({
    kind: "pressWord",
    garden,
    said: "GAR-42",
    id: "one",
    body: "New date",
  });
  expect(calls[2]).toEqual(calls[0]);
});

test("a confirmation of several lines is drawn as those lines", async () => {
  const confirm = "What changes: more light.\nRisks and Preventions: frost.";
  const [first, second] = detail.actions;
  const actions = [first!, { ...second!, confirm }];
  const { ask } = askOf(
    () => ({ kind: "card", detail: { ...detail, actions } }),
    () => {
      throw new Error("nothing is pressed");
    },
  );
  const { view, click } = mountWith(ask, found);
  await waitFor(() => view.getByText(detail.title));
  click("Move to Done");
  const drawn = view.getByText(/What changes/);
  expect(drawn.textContent).toBe(confirm);
  expect(drawn.className).toContain("whitespace-pre-line");
});

test("failed lookups allow refresh and a refused action keeps the person's words", async () => {
  let reads = 0;
  const { view, click, calls } = mountCard(
    () =>
      ++reads === 1
        ? { kind: "failed", why: "Offline" }
        : { kind: "card", detail },
    () => ({ kind: "refused", words: "The issue changed." }),
  );
  await view.findByText("Offline");
  click("Refresh");
  await view.findByText(detail.title);
  click("Comment");
  fireEvent.change(view.getByRole("textbox"), { target: { value: "Keep me" } });
  click("Post comment");
  await view.findByText(/The issue changed\./);
  expect(
    view
      .getByRole("group", { name: "Actions" })
      .contains(view.getByRole("alert")),
  ).toBe(true);
  expect((view.getByRole("textbox") as HTMLTextAreaElement).value).toBe(
    "Keep me",
  );
  expect(calls).toHaveLength(3);
});

const pr = {
  ...detail,
  provider: "GitHub",
  reference: "orchard/trees#12",
  url: "https://example.test/orchard/trees/pull/12",
  actions: [
    {
      id: "squash",
      label: "Squash commits",
      confirm: "Squash and push?",
      prompt: null,
    },
    detail.actions[0]!,
  ],
};

const openPr = async () => {
  const reply = Promise.withResolvers<PressAnswer>();
  let card: WordCard | Promise<WordCard> = pr;
  const { ask } = askOf(
    async () => ({ kind: "card", detail: await card }),
    () => reply.promise,
  );
  const reopen = (said: string) =>
    mountWith(ask, { ...found, said, url: pr.url });
  const panel = reopen("#12");
  await panel.view.findByText(pr.title);
  return {
    ...panel,
    reply,
    reopen,
    change: (next: WordCard | Promise<WordCard>) => {
      card = next;
    },
  };
};

const squash = async () => {
  const panel = await openPr();
  panel.click("Squash commits");
  panel.click("Squash commits");
  return panel;
};

test("a slow squash releases the card and a late refusal leaves the next draft alone", async () => {
  const { view, click, reply } = await squash();
  expect(view.queryByText("Sending…")).toBeNull();
  expect(view.queryByText("Squash commits")).toBeNull();
  click("Comment");
  fireEvent.change(view.getByRole("textbox"), {
    target: { value: "Next thought" },
  });
  await act(async () =>
    reply.resolve({ kind: "refused", words: "Branch moved." }),
  );
  expect(view.getByRole("alert").textContent).toContain("Branch moved.");
  expect((view.getByRole("textbox") as HTMLTextAreaElement).value).toBe(
    "Next thought",
  );
  click("Cancel");
  expect(view.getByText("Squash commits")).toBeTruthy();
});

test("a refused comment keeps its text without replacing a newer confirmation", async () => {
  const { view, click, reply } = await openPr();
  click("Comment");
  fireEvent.change(view.getByRole("textbox"), {
    target: { value: "Keep this" },
  });
  click("Post comment");
  click("Squash commits");
  await act(async () => reply.resolve({ kind: "refused", words: "Offline" }));
  expect(view.getByText("Squash and push?")).toBeTruthy();
  click("Cancel");
  click("Comment");
  expect((view.getByRole("textbox") as HTMLTextAreaElement).value).toBe(
    "Keep this",
  );
});

test("reopening cannot repeat a pending squash and a lost reply still identifies the PR", async () => {
  const { view, notices, reply, reopen } = await squash();
  view.unmount();
  const again = reopen(pr.reference);
  await again.view.findByText(pr.title);
  expect(again.view.queryByText("Squash commits")).toBeNull();
  await act(async () => reply.reject(new Error("offline")));
  expect(notices).toHaveLength(1);
  expect(notices[0]?.tone).toBe("error");
  expect(notices[0]?.words).toContain(pr.reference);
  expect(notices[0]?.words).toContain("Squash commits");
  expect(notices[0]?.words).toContain("No confirmation arrived");
  expect(again.view.getByText("Squash commits")).toBeTruthy();
});

test("a queued action names the condition without blocking the card", async () => {
  const { view, reply, notices, click, change } = await squash();
  change(Promise.withResolvers<WordCard>().promise);
  await act(async () =>
    reply.resolve({ kind: "waits", waitsFor: "approval from Home" }),
  );
  expect(view.getByRole("status").textContent).toContain(
    "Squash commits: Waits for approval from Home",
  );
  expect(view.queryByRole("alert")).toBeNull();
  expect(notices).toEqual([]);
  click("Comment");
  expect(view.getByRole("textbox")).toBeTruthy();
});

test("a queued action names the PR and condition after dismissal", async () => {
  const { view, reply, notices } = await squash();
  view.unmount();
  await act(async () =>
    reply.resolve({ kind: "waits", waitsFor: "approval from Home" }),
  );
  expect(notices).toEqual([
    {
      tone: "info",
      words: "orchard/trees#12 · Squash commits: Waits for approval from Home",
    },
  ]);
});

test("a comment held for approval keeps its text until it runs", async () => {
  const { view, click, reply } = await openPr();
  click("Comment");
  fireEvent.change(view.getByRole("textbox"), {
    target: { value: "Review in progress" },
  });
  click("Post comment");
  await act(async () =>
    reply.resolve({ kind: "waits", waitsFor: "approval from Home" }),
  );
  click("Comment");
  expect((view.getByRole("textbox") as HTMLTextAreaElement).value).toBe(
    "Review in progress",
  );
});

test("a stale comment can refresh to the new revision without cancelling its text", async () => {
  const { view, click, reply, change } = await openPr();
  click("Comment");
  fireEvent.change(view.getByRole("textbox"), {
    target: { value: "Keep the review" },
  });
  click("Post comment");
  await act(async () =>
    reply.resolve({
      kind: "refused",
      words: "This card has changed. Refresh it before trying again.",
    }),
  );
  expect(view.getByRole("textbox")).toBeTruthy();
  change({
    ...pr,
    actions: [
      {
        ...detail.actions[0]!,
        id: "new-head",
        confirm: "Comment on new head?",
      },
    ],
  });
  await act(async () => {
    click("Refresh");
  });
  expect(view.queryByText("Post comment")).toBeNull();
  click("Comment");
  expect(view.getByText("Comment on new head?")).toBeTruthy();
  expect((view.getByRole("textbox") as HTMLTextAreaElement).value).toBe(
    "Keep the review",
  );
});

test("a changed revision keeps the draft but requires a fresh confirmation", async () => {
  const { view, click, change, reply } = await squash();
  click("Comment");
  fireEvent.change(view.getByRole("textbox"), {
    target: { value: "Still relevant" },
  });
  change({
    ...pr,
    actions: [
      {
        ...detail.actions[0]!,
        id: "new-head",
        confirm: "Comment on new head?",
      },
    ],
  });
  await act(async () => reply.resolve({ kind: "ran" }));
  expect(view.queryByText("Post comment")).toBeNull();
  click("Comment");
  expect(view.getByText("Comment on new head?")).toBeTruthy();
  expect((view.getByRole("textbox") as HTMLTextAreaElement).value).toBe(
    "Still relevant",
  );
});

test("a comment refused after dismissal is recoverable on the same card", async () => {
  const { view, click, reply, reopen } = await openPr();
  click("Comment");
  fireEvent.change(view.getByRole("textbox"), {
    target: { value: "A full review" },
  });
  click("Post comment");
  view.unmount();
  await act(async () => reply.resolve({ kind: "refused", words: "Offline" }));
  const again = reopen("#12");
  await act(async () => {
    again.click("Comment");
  });
  expect((again.view.getByRole("textbox") as HTMLTextAreaElement).value).toBe(
    "A full review",
  );
});

test("a missing item does not show a stale cached card", async () => {
  const { view } = mountCard(() => ({ kind: "plain" }));
  await view.findByText("No matching item was found.");
  expect(view.queryByText("earlier")).toBeNull();
});

test("existing personal toolkits keep their original card if there is no detail lookup", async () => {
  const { view } = mountCard(() => ({ kind: "original" }));
  await view.findByText("earlier");
  expect(view.queryByText("No matching item was found.")).toBeNull();
});

test("before the card is read, the chip's own link already opens the item", () => {
  const { ask } = askOf(never, () => ({ kind: "ran" }));
  const { view, opened } = mountWith(ask, { ...found, url: detail.url });
  const link = view.getByRole("link", {
    name: /GAR-42.*Open in the browser/,
  });
  expect(link.getAttribute("href")).toBe(detail.url);
  fireEvent.click(link);
  expect(opened).toEqual([detail.url]);
  expect(view.getByRole("status").textContent).toBe("Loading…");
});

test("a card read before opens at once, its actions ready, while it is read again behind it", async () => {
  let reads = 0;
  const { ask, calls } = askOf(
    () => (++reads === 1 ? { kind: "card", detail } : never()),
    () => ({ kind: "ran" }),
  );
  const first = mountWith(ask, found);
  await first.view.findByText(detail.title);
  first.view.unmount();
  const again = mountWith(ask, found);
  expect(again.view.getByText(detail.title)).toBeTruthy();
  expect(again.view.queryByText("Loading…")).toBeNull();
  again.click("Move to Done");
  expect(again.view.getByText("Mark GAR-42 done?")).toBeTruthy();
  expect(calls).toHaveLength(2);
});

test("a read that fails keeps the card it had and says why", async () => {
  let reads = 0;
  const { ask } = askOf(
    () =>
      ++reads === 1
        ? { kind: "card", detail }
        : { kind: "failed", why: "Offline" },
    () => ({ kind: "ran" }),
  );
  const first = mountWith(ask, found);
  await first.view.findByText(detail.title);
  first.view.unmount();
  const again = mountWith(ask, found);
  await again.view.findByText("Offline");
  expect(again.view.getByText(detail.title)).toBeTruthy();
});

test("pointing at a chip twice reads its card once", async () => {
  const { ask, calls } = askOf(
    () => ({ kind: "card", detail }),
    () => ({ kind: "ran" }),
  );
  const opening = openedWord(ask, garden, found.said);
  opening.warm();
  opening.warm();
  await waitFor(() => expect(opening.snapshot().read).not.toBeNull());
  opening.warm();
  expect(calls).toHaveLength(1);
});

test("a press made on a kept card while it is read again shows the card as it is after the press", async () => {
  const before = Promise.withResolvers<WordOpened>();
  const done: WordCard = { ...detail, status: { words: "Done", tone: "ok" } };
  let reads = 0;
  const { ask, calls } = askOf(
    () => {
      reads += 1;
      if (reads === 1) return { kind: "card", detail };
      if (reads === 2) return before.promise;
      return { kind: "card", detail: done };
    },
    () => ({ kind: "ran" }),
  );
  const first = mountWith(ask, found);
  await first.view.findByText(detail.title);
  first.view.unmount();
  const again = mountWith(ask, found);
  again.click("Move to Done");
  fireEvent.click(again.view.getByRole("button", { name: "Move to Done" }));
  await again.view.findByText("Done");
  before.resolve({ kind: "card", detail });
  await waitFor(
    () =>
      expect(calls.map((one) => (one as { kind: string }).kind)).toEqual([
        "openWord",
        "openWord",
        "pressWord",
        "openWord",
      ]),
    { timeout: 500 },
  );
  await again.view.findByText("Done");
});

test("a card whose connection changes while it is open reads through the new one", async () => {
  const before = askOf(never, () => ({ kind: "ran" }));
  const after = askOf(
    () => ({ kind: "card", detail }),
    () => ({ kind: "ran" }),
  );
  const { view, swap } = mountWith(before.ask, found);
  swap(after.ask);
  await view.findByText(detail.title);
  expect(after.calls).toEqual([{ kind: "openWord", garden, said: "GAR-42" }]);
});
