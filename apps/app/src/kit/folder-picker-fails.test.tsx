import "../../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, fireEvent, waitFor, within } from "@testing-library/react";

import {
  answered,
  fakeClient,
  type Frame,
} from "../../../../packages/client/src/fake";
import { TendyId } from "../../../../packages/protocol/src/index";
import { Timed } from "../../test-support/descriptions/seen";
import { renderOnTheMac } from "../../test-support/reach";
import {
  folderLookedOn,
  FolderPicker,
  foldersOfGarden,
  foldersOnMachine,
  type FoldersOn,
} from "./folder-picker";

afterEach(cleanup);

const ME = "/Users/you";

const failingOnce = (): (() => Frame) => {
  const lists: (() => Frame)[] = [
    () => {
      throw new Error("the socket closed");
    },
  ];
  return () =>
    (
      lists.shift() ??
      (() =>
        answered({ at: `${ME}/code`, folders: ["shelf", "tend"], known: [] }))
    )();
};

const client = () => {
  const listed = failingOnce();
  return fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: { "folders.list": () => listed() },
  });
};

const picked = (place: FoldersOn) =>
  renderOnTheMac(
    <Timed>
      <FolderPicker
        title="Where it works"
        value={`${ME}/code/shelf`}
        takes="repository"
        place={place}
        onTake={() => {}}
        onClose={() => {}}
      />
    </Timed>,
  );

describe("a folder picker whose listing fails before the daemon answers", () => {
  const PLACES: readonly (readonly [string, () => FoldersOn])[] = [
    [
      "a garden's machine",
      () =>
        foldersOfGarden(
          client().call,
          TendyId.spelled("t-moss"),
          "Moss's machine",
        ),
    ],
    [
      "a machine of its own",
      () => foldersOnMachine(client().call, "devbox", "devbox"),
    ],
  ];
  for (const [where, place] of PLACES) {
    test(`on ${where} says what failed, and the next folder is listed`, async () => {
      const view = picked(place());
      const picker = view.getByRole("dialog");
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
  }
});

describe("a folder looked at on a machine", () => {
  test("answers whether it is a repository, and a machine whose Tend is older than this one's says so and what to do", async () => {
    const looks = fakeClient({
      live: [],
      reachable: true,
      stream: [],
      script: {
        "folders.look": () =>
          answered({ at: `${ME}/code/shelf`, kind: "repository" }),
      },
    }).call;
    const older = fakeClient({
      live: [],
      reachable: true,
      stream: [],
      script: {},
    }).call;
    expect([
      await folderLookedOn(looks, "local", "this machine", `${ME}/code/shelf/`),
      await folderLookedOn(older, "devbox", "devbox", "/home/you/burrow"),
    ]).toEqual([
      {
        kind: "looked",
        folder: { at: `${ME}/code/shelf`, kind: "repository" },
      },
      {
        kind: "refused",
        why: "devbox runs an older Tend, so it cannot tell whether /home/you/burrow is a repository: update Tend there",
      },
    ]);
  });
});
