import { connectedProgram, providerReply } from "../../test-support/providers";
import "../../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import { act, cleanup, fireEvent, within } from "@testing-library/react";

import { answered, type Script } from "../../../../packages/client/src/fake";
import { TendyId } from "../../../../packages/protocol/src/index";
import { fixture, fixtureBodies } from "../../../../packages/view/src/fake";
import { paletteHistoryOf } from "../../../../packages/view/src/palette-history";
import { frame } from "../../test-support/dom";
import { pageAt } from "../../test-support/page";
import { answersBodies } from "../../test-support/pages";
import { fakeScroll } from "../../test-support/scroll";
import { HOME_OPENING } from "../garden-app";

afterEach(cleanup);

const MOSS = TendyId.spelled("t-moss");

const SCRIPT: Script = {
  "tendies.transcript": () => answered({ rows: [], older: null, newer: null }),
  "boards.page": answersBodies(fixtureBodies()),
  "tendy.options": () => providerReply({ entries: [connectedProgram] }),
  "palette.history": () => answered(paletteHistoryOf([])),
};

const body = () => within(document.body);

const settled = async () => {
  await act(async () => frame());
  await act(async () => frame());
};

const phone = async () => {
  const scroll = fakeScroll();
  scroll.wide = 390;
  scroll.tall = 760;
  const mounted = pageAt("one", HOME_OPENING, fixture(), scroll, SCRIPT);
  await settled();
  return mounted;
};

const find = () => document.querySelector<HTMLElement>("[data-finding]");

const field = () =>
  within(find()!).getByRole<HTMLInputElement>("combobox", {
    name: "Find a garden, a Tendy or a setting",
  });

const opened = async () => {
  fireEvent.click(body().getByRole("button", { name: "Find" }));
  await settled();
};

const typed = async (words: string) => {
  fireEvent.change(field(), { target: { value: words } });
  await settled();
};

const tree = () =>
  [
    ...find()!.querySelectorAll<HTMLElement>('[role="treeitem"][data-garden]'),
  ].map((one) => one.dataset.garden);

describe("Find on a phone", () => {
  test("is the one press beside the wordmark, and opens every garden, with the Backyard and Settings under them", async () => {
    await phone();
    const presses = [
      ...document.querySelectorAll<HTMLElement>("[data-side-folded] button"),
    ].map((one) => one.getAttribute("aria-label"));
    const before = find();
    await opened();
    expect([
      presses.filter((one) => one === "Find").length,
      presses.includes("Gardens"),
      before,
      tree().includes(MOSS),
      within(find()!).queryByRole("button", { name: /^Settings/ }) !== null,
      document.activeElement === field(),
    ]).toEqual([1, false, null, true, true, false]);
  });

  test("typing looks through gardens, Tendies and settings in the same place, and clearing brings the gardens back", async () => {
    await phone();
    await opened();
    await typed("mos");
    const found = within(find()!).getAllByRole("option");
    const shown = [found[0]?.textContent?.includes("Moss"), tree()];
    await typed("");
    expect([
      ...shown,
      within(find()!).queryAllByRole("option"),
      tree().includes(MOSS),
    ]).toEqual([true, [], [], true]);
  });

  test("nothing it finds is a key to press, and Settings is still one of them", async () => {
    await phone();
    await opened();
    const offered = async (words: string) => {
      await typed(words);
      return within(find()!)
        .queryAllByRole("option")
        .map((one) => one.textContent ?? "");
    };
    const sidebar = await offered("sidebar");
    const send = await offered("send now");
    const settings = await offered("settings");
    expect([
      sidebar.filter((one) => one.includes("sidebar")),
      send.filter((one) => one.startsWith("Send now")),
      settings.some((one) => one.startsWith("Settings")),
    ]).toEqual([[], [], true]);
  });

  test("choosing Home from its own chat returns to the conversations list", async () => {
    await phone();
    fireEvent.click(document.querySelector("[data-home-bar]")!);
    await settled();
    expect(document.querySelector("[data-talk-page]")).not.toBeNull();
    await opened();
    fireEvent.click(find()!.querySelector("[data-home-press]")!);
    await settled();
    expect(find()).toBeNull();
    expect(
      body().queryByRole("region", { name: "Conversations" }),
    ).not.toBeNull();
  });

  test("a garden pressed there opens its page, and so does one that was found", async () => {
    await phone();
    const page = () =>
      document.querySelector<HTMLElement>("[data-talk-page]")?.dataset.talkPage;
    await opened();
    fireEvent.click(
      find()!.querySelector<HTMLElement>(
        `[role="treeitem"][data-garden="${MOSS}"]`,
      )!,
    );
    await settled();
    const pressed = [page(), find()];
    fireEvent.click(body().getByRole("button", { name: "Conversations" }));
    await settled();
    await opened();
    await typed("mos");
    fireEvent.click(within(find()!).getAllByRole("option")[0]!);
    await settled();
    expect([pressed, page(), find()]).toEqual([[MOSS, null], MOSS, null]);
  });

  test("its arrow and the system's Back both return to the list, with nothing typed the next time", async () => {
    await phone();
    await opened();
    await typed("mos");
    fireEvent.click(within(find()!).getByRole("button", { name: "Back" }));
    await settled();
    const left = find();
    const focused = document.activeElement?.getAttribute("aria-label");
    await opened();
    const again = field().value;
    await act(async () => {
      window.dispatchEvent(new window.Event("popstate"));
      await frame();
    });
    expect([
      left,
      focused,
      again,
      find(),
      body().queryByRole("region", { name: "Conversations" }) !== null,
    ]).toEqual([null, "Find", "", null, true]);
  });

  test("a drag from the left edge pulls it off the list, a short one lets it fall back, and far enough goes back", async () => {
    await phone();
    await opened();
    const at = (x: number) => ({
      pointerId: 1,
      pointerType: "touch",
      isPrimary: true,
      clientX: x,
      clientY: 300,
    });
    const pulled = (to: number) => {
      fireEvent.pointerDown(find()!, at(4));
      fireEvent.pointerMove(find()!, at(to));
      return find()!.style.transform;
    };
    const short = pulled(40);
    fireEvent.pointerUp(find()!, at(40));
    await settled();
    const back = find()!.style.transform;
    const far = pulled(240);
    fireEvent.pointerUp(find()!, at(240));
    await settled();
    expect([
      short,
      back,
      far,
      find(),
      body().queryByRole("region", { name: "Conversations" }) !== null,
    ]).toEqual(["translateX(36px)", "", "translateX(236px)", null, true]);
  });

  test("the keys that jump open it too", async () => {
    await phone();
    fireEvent.keyDown(document.body, { key: "k", metaKey: true });
    await settled();
    expect(find()).not.toBeNull();
    expect(document.querySelector('[data-palette=""]')).toBeNull();
  });
});

test("an iPad keeps its sidebar and its sheet for jumping", async () => {
  const scroll = fakeScroll();
  scroll.wide = 1024;
  scroll.tall = 760;
  pageAt("beside", HOME_OPENING, fixture(), scroll, SCRIPT);
  await settled();
  fireEvent.click(body().getAllByRole("button", { name: "Jump" })[0]!);
  await settled();
  expect([
    find(),
    document.querySelector('[data-palette=""]') !== null,
  ]).toEqual([null, true]);
});
