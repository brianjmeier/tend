import "../../../../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  waitFor,
  within,
} from "@testing-library/react";

import {
  answered,
  failed,
  fakeClient,
  waiting,
  type Frame,
} from "../../../../../../packages/client/src/fake";
import {
  TendyId,
  type FoldersAsked,
  type Json,
  type SettingChoice,
} from "../../../../../../packages/protocol/src/index";
import type { Data } from "../../../../../../packages/view/src/index";
import { fixture, FIXTURE_NOW } from "../../../../../../packages/view/src/fake";
import {
  drawnWith,
  portsFor,
} from "../../../../test-support/descriptions/ports";
import { recordedPresses } from "../../../../test-support/descriptions/seen-live";
import { GARDEN_IN_VIEW } from "../../live";

afterEach(cleanup);

const FERN = TendyId.spelled("t-fern");
const JUNIPER = TendyId.spelled("t-juniper");
const EMBER = TendyId.spelled("t-ember");
const ME = "/Users/you";
const TREE: { readonly [at: string]: readonly string[] } = {
  [ME]: ["code"],
  [`${ME}/code`]: ["shelf", "tend"],
  [`${ME}/code/shelf`]: [],
  [`${ME}/code/tend`]: [],
};

const HEAD = 'root = Stack("stack", [Head([])])';

type Writes =
  | { readonly kind: "done" }
  | { readonly kind: "refused"; readonly why: string }
  | { readonly kind: "waits"; readonly machine: string }
  | { readonly kind: "fails" };

const DONE: Writes = { kind: "done" };

const writeFrame = (writes: Writes, choice: SettingChoice): Frame => {
  if (writes.kind === "waits") return waiting("c-1", writes.machine);
  if (writes.kind === "fails") throw new Error("the socket closed");
  return writes.kind === "done"
    ? answered({ kind: "done", done: { written: choice.id } })
    : answered({
        kind: "refused",
        refusal: { kind: { kind: "invalid" }, why: writes.why },
      });
};

const drawn = (
  here: TendyId,
  writes: readonly Writes[],
  lists: readonly (() => Frame)[],
  data: Data,
) => {
  const written: SettingChoice[] = [];
  const asked: FoldersAsked[] = [];
  const listing = [...lists];
  const answers = [...writes];
  const folders = (input: FoldersAsked): Frame => {
    asked.push(input);
    const next = listing.shift();
    if (next !== undefined) return next();
    const at = input.at ?? ME;
    const held = TREE[at];
    return held === undefined
      ? failed(400, "invalid", `${at} is not there`)
      : answered({ at, folders: held, known: [] });
  };
  const write = (choice: SettingChoice): Frame => {
    written.push(choice);
    return writeFrame(answers.shift() ?? DONE, choice);
  };
  const client = fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: { "folders.list": folders, "settings.write": write },
  });
  const view = drawnWith(
    HEAD,
    portsFor(
      { data, now: FIXTURE_NOW, here, inView: GARDEN_IN_VIEW },
      recordedPresses(client.call).presses,
      () => {},
    ),
  );
  return { view, written, asked };
};

const lineOn = (): HTMLElement =>
  document.querySelector("[data-repository-line]") as HTMLElement;

const values = (
  written: readonly SettingChoice[],
): readonly (readonly [string, string, Json | null])[] =>
  written.map((one) => [one.tendy, one.id, one.value]);

const CHIP = /^Repository: shelf/;

const typed = async (
  view: ReturnType<typeof drawn>["view"],
  words: string,
  chosen: string,
) => {
  fireEvent.click(within(lineOn()).getByRole("button", { name: CHIP }));
  const picker = await waitFor(() => view.getByRole("dialog"));
  fireEvent.change(within(picker).getByRole("searchbox"), {
    target: { value: words },
  });
  await act(async () =>
    fireEvent.click(
      within(picker).getByRole("button", { name: `Choose ${chosen}` }),
    ),
  );
  return picker;
};

describe("The head's repository chip", () => {
  test("Change opens the repository picker on the garden's machine, at the folder it holds, and the folder taken is written for that garden", async () => {
    const { view, written, asked } = drawn(FERN, [DONE], [], fixture());
    fireEvent.click(within(lineOn()).getByRole("button", { name: CHIP }));
    const picker = await waitFor(() =>
      view.getByRole("dialog", {
        name: "The repository Fern's Tendies work in",
      }),
    );
    fireEvent.change(within(picker).getByRole("searchbox"), {
      target: { value: `${ME}/code/` },
    });
    await waitFor(() => within(picker).getByRole("option", { name: "tend" }));
    fireEvent.click(within(picker).getByRole("option", { name: "tend" }));
    await waitFor(() =>
      within(picker).getByRole("button", { name: "Choose tend" }),
    );
    await act(async () =>
      fireEvent.click(
        within(picker).getByRole("button", { name: "Choose tend" }),
      ),
    );
    expect([values(written), asked[0], view.queryByRole("dialog")]).toEqual([
      [[FERN, "repository", `${ME}/code/tend`]],
      { on: { kind: "garden", garden: FERN }, at: `${ME}/code/shelf` },
      null,
    ]);
  });

  for (const [garden, machine] of [
    [FERN, "the machine you sit at"],
    [EMBER, "devbox"],
  ] as const) {
    test(`the picker's known repositories are headed with the machine ${machine === "devbox" ? "a garden is hosted on" : "Home runs on"}, as the strip names it, never with the garden's name`, async () => {
      const { view } = drawn(
        garden,
        [DONE],
        [
          () =>
            answered({
              at: `${ME}/code/shelf`,
              folders: [],
              known: [`${ME}/code/tend`],
            }),
        ],
        fixture(),
      );
      fireEvent.click(within(lineOn()).getByRole("button", { name: CHIP }));
      const picker = await waitFor(() => view.getByRole("dialog"));
      await waitFor(() =>
        within(picker).getByRole("option", { name: `${ME}/code/tend` }),
      );
      expect(
        [...picker.querySelectorAll<HTMLElement>('[aria-hidden="true"]')]
          .map((one) => one.textContent)
          .filter((words) => words?.startsWith("Known on")),
      ).toEqual([`Known on ${machine}`]);
    });
  }

  test("an address git fetches is taken as typed", async () => {
    const { view, written } = drawn(FERN, [DONE], [], fixture());
    await typed(
      view,
      "git@github.com:you/shelf.git",
      "git@github.com:you/shelf.git",
    );
    expect(values(written)).toEqual([
      [FERN, "repository", "git@github.com:you/shelf.git"],
    ]);
  });

  test("from a garden above, taking the repository it already takes writes nothing", async () => {
    const { view, written } = drawn(FERN, [DONE], [], fixture());
    await typed(view, `${ME}/code/shelf`, "shelf");
    expect([values(written), view.queryByRole("dialog")]).toEqual([[], null]);
  });

  test("where the garden holds its own, taking the repository the garden above gives clears the garden's own, and the picker offers no other way back", async () => {
    const own: Data = {
      ...fixture(),
      repositories: fixture().repositories.map((one) =>
        one.garden === FERN
          ? {
              ...one,
              repository: "git@github.com:you/tend.git",
              from: { kind: "chosen", at: FERN },
            }
          : one,
      ),
    };
    const { view, written } = drawn(FERN, [DONE], [], own);
    fireEvent.click(
      within(lineOn()).getByRole("button", { name: /^Repository: tend/ }),
    );
    const picker = await waitFor(() => view.getByRole("dialog"));
    const ways = within(picker).queryAllByRole("button", {
      name: /^Use /,
    }).length;
    fireEvent.change(within(picker).getByRole("searchbox"), {
      target: { value: `${ME}/code/shelf` },
    });
    await act(async () =>
      fireEvent.click(
        within(picker).getByRole("button", { name: "Choose shelf" }),
      ),
    );
    expect([ways, values(written)]).toEqual([0, [[FERN, "repository", null]]]);
  });

  test("a write the daemon refuses is shown on the line in the daemon's words", async () => {
    const why =
      '"the shelf" is not a repository git can fetch: name a folder from the root, like /Users/you/code, or the address git fetches it from';
    const { view } = drawn(FERN, [{ kind: "refused", why }], [], fixture());
    await typed(view, "the shelf", "the shelf");
    expect([
      within(lineOn()).getByRole("alert").textContent,
      within(lineOn()).getByRole("alert").dataset.tone,
    ]).toEqual([why, "error"]);
  });

  test("a write that waits for the link to the garden's machine is told in the informing tone, in plain words, not as a refusal", async () => {
    const { view } = drawn(
      FERN,
      [{ kind: "waits", machine: "devbox" }],
      [],
      fixture(),
    );
    await typed(
      view,
      "git@github.com:you/shelf.git",
      "git@github.com:you/shelf.git",
    );
    const told = within(lineOn()).getByRole("status");
    expect([
      told.textContent,
      told.dataset.tone,
      within(lineOn()).queryByRole("alert"),
    ]).toEqual(["The repository waits for the link to devbox.", "info", null]);
  });

  test("a write whose call fails before the daemon answers says what failed on the line, and the next write goes through", async () => {
    const { view, written } = drawn(
      JUNIPER,
      [{ kind: "fails" }, DONE],
      [],
      fixture(),
    );
    await typed(view, `${ME}/code/tend`, "tend");
    await waitFor(() =>
      expect(within(lineOn()).getByRole("alert").textContent).toBe(
        "The repository was not set: the call failed before the daemon answered: the socket closed",
      ),
    );
    await typed(view, `${ME}/code/tend`, "tend");
    expect([values(written), within(lineOn()).queryByRole("alert")]).toEqual([
      [
        [JUNIPER, "repository", `${ME}/code/tend`],
        [JUNIPER, "repository", `${ME}/code/tend`],
      ],
      null,
    ]);
  });

  test("folder browsing whose call fails before the daemon answers says what failed in the picker, and the next folder is listed", async () => {
    const fails = () => {
      throw new Error("the socket closed");
    };
    const { view } = drawn(FERN, [], [fails], fixture());
    fireEvent.click(within(lineOn()).getByRole("button", { name: CHIP }));
    const picker = await waitFor(() => view.getByRole("dialog"));
    await waitFor(() =>
      expect(within(picker).getByRole("alert").textContent).toBe(
        `The folders in ${ME}/code/shelf could not be listed: the call failed before the daemon answered: the socket closed`,
      ),
    );
    fireEvent.change(within(picker).getByRole("searchbox"), {
      target: { value: `${ME}/code/` },
    });
    await waitFor(() => within(picker).getByRole("option", { name: "tend" }));
    expect(within(picker).queryByRole("alert")).toBeNull();
  });
});
