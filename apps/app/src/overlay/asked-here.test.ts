import { expect, test } from "bun:test";

import type { Client } from "../../../../packages/client/src/index";
import {
  CallId,
  SayId,
  TendyId,
} from "../../../../packages/protocol/src/index";
import { fakeClient } from "../../../../packages/client/src/fake";
import type { Place } from "../shell/tabs";
import { askedHere, lastIds } from "./asked-here";

const kept = (): Place => {
  let text: string | null = null;
  return {
    read: () => text,
    write: (next) => {
      text = next;
    },
  };
};

const say = (client: Client, id: SayId) =>
  client.call("tendies.say", {
    tendy: TendyId.spelled("t-home"),
    words: "Tell me when it is live.",
    id,
    goes: "now",
    files: [],
    pointed: [],
  });

test("words that went out over the other windows are known as such, after a reload too, and nothing else is", async () => {
  const place = kept();
  const given = fakeClient({
    reachable: true,
    stream: [],
    live: [],
    script: {},
  });
  const HERE = SayId.spelled("say-here");
  const here = askedHere(given, place);
  await say(here.client, HERE);
  await here.client.call("overlay.speak", {
    id: SayId.spelled("say-spoken"),
    words: "And the footer?",
    pointed: [],
    sight: 3,
  });
  await here.client.call("overlay.tell", {
    id: SayId.spelled("say-screen"),
    sight: 3,
  });
  const reloaded = askedHere(given, place);
  expect(
    ["say-here", "say-spoken", "say-screen", "say-window"].map((id) =>
      reloaded.has(SayId.spelled(id)),
    ),
  ).toEqual([true, true, false, false]);
});

test("only the last sixteen ids are kept, and what does not read is none", () => {
  const place = kept();
  const ids = Array.from({ length: 20 }, (_, at) =>
    CallId.spelled(`ask-${at}`),
  );
  const last = lastIds(place, CallId);
  expect(last.read()).toEqual([]);
  last.write(ids);
  expect(lastIds(place, CallId).read()).toEqual(ids.slice(4));
  place.write("{");
  expect(last.read()).toEqual([]);
});
