import { describe, expect, test } from "bun:test";

import {
  answered,
  failed,
  fakeClient,
  type Script,
} from "../../../../packages/client/src/fake";
import { isRefused } from "../../../../packages/client/src/index";
import { SettingId } from "../../../../packages/protocol/src/index";
import { notAllowedWords, sensesFirst } from "./senses";

const WATCH = SettingId.spelled("overlay.watch");
const KEYS = SettingId.spelled("overlay.keys");

const asking = (script: Script) => {
  const client = fakeClient({ reachable: true, script, stream: [], live: [] });
  const written: string[] = [];
  const write = sensesFirst(client.call, async (id, value) => {
    written.push(`${id} ${JSON.stringify(value)}`);
    return "written";
  });
  return {
    client,
    written,
    write,
    asked: () =>
      client.calls
        .filter((call) => call.name === "overlay.allow")
        .map((call) => call.input),
  };
};

const allowing = (allowed: {
  readonly screen: boolean;
  readonly accessibility: boolean;
}): Script => ({ "overlay.allow": () => answered(allowed) });

describe("turning watching on in Settings", () => {
  test("asks macOS for that sense first, from the window, and writes the switch once it is allowed", async () => {
    const run = asking(
      allowing({
        screen: true,
        accessibility: true,
      }),
    );
    expect([await run.write(WATCH, true)]).toEqual(["written"]);
    expect([run.asked(), run.written]).toEqual([
      [{ senses: ["seeing"] }],
      ["overlay.watch true"],
    ]);
  });

  test("what macOS refused keeps the switch off and is named, Accessibility too, since without it nobody can tell whether a file panel is up", async () => {
    const run = asking(
      allowing({
        screen: false,
        accessibility: false,
      }),
    );
    const watched = await run.write(WATCH, true);
    expect([isRefused(watched) && watched.why, run.written]).toEqual([
      notAllowedWords(["Screen Recording", "Accessibility"]),
      [],
    ]);
  });

  test("turning a sense off, or any other setting, asks macOS nothing", async () => {
    const run = asking(
      allowing({
        screen: false,
        accessibility: false,
      }),
    );
    expect([
      await run.write(WATCH, false),
      await run.write(KEYS, "Control+Option+KeyT"),
    ]).toEqual(["written", "written"]);
    expect(run.asked()).toEqual([]);
  });

  test("a Mac that cannot be asked refuses in its own words and writes nothing", async () => {
    const run = asking({
      "overlay.allow": () =>
        failed(
          400,
          "invalid",
          "Glancing at the screen needs Tend for macOS with its tend-computer helper.",
        ),
    });
    const answer = await run.write(WATCH, true);
    expect([isRefused(answer) && answer.why, run.written]).toEqual([
      "Glancing at the screen needs Tend for macOS with its tend-computer helper.",
      [],
    ]);
  });
});
