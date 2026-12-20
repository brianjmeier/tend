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

const LISTEN = SettingId.spelled("overlay.listen");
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
  readonly microphone: boolean;
  readonly speech: boolean;
}): Script => ({ "overlay.allow": () => answered(allowed) });

describe("turning listening or watching on in Settings", () => {
  test("asks macOS for that sense first, from the window, and writes the switch once it is allowed", async () => {
    const run = asking(
      allowing({
        screen: true,
        accessibility: false,
        microphone: true,
        speech: true,
      }),
    );
    expect([
      await run.write(LISTEN, true),
      await run.write(WATCH, true),
    ]).toEqual(["written", "written"]);
    expect([run.asked(), run.written]).toEqual([
      [{ senses: ["hearing"] }, { senses: ["seeing"] }],
      ["overlay.listen true", "overlay.watch true"],
    ]);
  });

  test("what macOS refused keeps the switch off and is named; Accessibility alone never keeps watching off", async () => {
    const run = asking(
      allowing({
        screen: false,
        accessibility: false,
        microphone: true,
        speech: false,
      }),
    );
    const listened = await run.write(LISTEN, true);
    const watched = await run.write(WATCH, true);
    expect([
      isRefused(listened) && listened.why,
      isRefused(watched) && watched.why,
      run.written,
    ]).toEqual([
      notAllowedWords(["Speech Recognition"]),
      notAllowedWords(["Screen Recording"]),
      [],
    ]);
  });

  test("turning a sense off, or any other setting, asks macOS nothing", async () => {
    const run = asking(
      allowing({
        screen: false,
        accessibility: false,
        microphone: false,
        speech: false,
      }),
    );
    expect([
      await run.write(LISTEN, false),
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
          "Glancing at the screen and listening need Tend for macOS with its tend-computer helper.",
        ),
    });
    const answer = await run.write(LISTEN, true);
    expect([isRefused(answer) && answer.why, run.written]).toEqual([
      "Glancing at the screen and listening need Tend for macOS with its tend-computer helper.",
      [],
    ]);
  });
});
