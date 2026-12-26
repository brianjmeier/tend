import { expect } from "bun:test";
import { TendyId } from "../../../../packages/protocol/src/index";
import { browserTest } from "../../../../packages/renderer/src/boards/test-support/browser";
import { fixture, FIXTURE_NOW } from "../../../../packages/view/src/fake";
import { fakeWorld } from "../../../../packages/world/src/fake";
import { realWorld } from "../../../../packages/world/src/real";
import { exportBoard } from "./export";

const by = TendyId.spelled("t-dusk-otter");

browserTest(
  "a page element that disappears in a static export is refused by id",
  async () => {
    const { world } = fakeWorld(FIXTURE_NOW);
    const answer = await exportBoard(
      { ...world, openWebView: realWorld().openWebView },
      "/exports",
      fixture(),
      () => ({ kind: "html", html: '<form><p id="choice">Private</p></form>' }),
      async () => null,
      async () => [],
      by,
      "html",
      { kind: "some", elements: ["handoff#choice"] },
      new AbortController().signal,
    );
    if (answer.kind !== "refused") throw new Error(answer.kind);
    expect(answer.refusal.kind.kind).toBe("invalid");
    expect(answer.refusal.why).toContain("choice");
  },
);

browserTest(
  "failure writing the second file removes the partial export",
  async () => {
    const { world } = fakeWorld(FIXTURE_NOW);
    const written: string[] = [];
    const files = {
      ...world.files,
      writePrivate: async (path: string, bytes: Uint8Array) => {
        written.push(path);
        if (path.endsWith(".mmd")) throw new Error("storage full");
        await world.files.writePrivate(path, bytes);
      },
    };
    const answer = await exportBoard(
      { ...world, files, openWebView: realWorld().openWebView },
      "/exports",
      fixture(),
      () => ({ kind: "markdown", markdown: "Fruit" }),
      async () => null,
      async () => [],
      by,
      "both",
      { kind: "whole" },
      new AbortController().signal,
    );
    if (answer.kind !== "refused") throw new Error(answer.kind);
    expect(answer.refusal.why).toContain("storage full");
    expect(written).toHaveLength(2);
    expect(await files.kind(written[0]!)).toEqual({ kind: "missing" });
  },
);
