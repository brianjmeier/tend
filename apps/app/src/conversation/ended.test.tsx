import { providerReply } from "../../test-support/providers";
import "../../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, fireEvent, render, within } from "@testing-library/react";

import { answered, fakeClient } from "../../../../packages/client/src/fake";
import {
  RoleId,
  TendyId,
  type ArchivedLine,
  type TranscriptRow,
} from "../../../../packages/protocol/src/index";
import type { Act } from "../../../../packages/view/src/index";
import { fixture } from "../../../../packages/view/src/fake";
import { manualClock } from "../../../../packages/world/src/fake";
import { TimersContext } from "../kit/tip";
import { OnTheMac } from "../../test-support/reach";
import { fakeScroll } from "../../test-support/scroll";
import { fakeVisibility } from "../../test-support/visibility";
import { ScrollContext } from "../transcript/scroll";
import { VisibilityContext } from "../transcript/visibility";
import { EndedTalk } from "./ended";

afterEach(cleanup);

const MOSS = TendyId.spelled("t-moss");
const FERN = TendyId.spelled("t-fern");

const ENDED: ArchivedLine = {
  id: MOSS,
  name: "Moss",
  role: RoleId.spelled("builder"),
  parent: null,
  startedAt: "2026-11-11T08:00:00.000Z",
  endedAt: "2026-11-11T11:40:00.000Z",
  endedBy: { kind: "person" },
  why: "the jam shelf is built",
  kept: true,
  machine: "local",
  deletion: null,
  leaves: { kind: "nothing" },
};

const FERNS: readonly TranscriptRow[] = [
  {
    kind: "person",
    words: "plan the shelves",
    id: null,
    files: [],
    pointed: [],
    how: { kind: "typed", from: "here" },
  },
  {
    kind: "agent",
    words: "The plan has three shelves.",
    ended: { kind: "whole" },
  },
];

describe("an ended fork's conversation", () => {
  test("shows the conversation it was forked from above its own, ending on the line that names Fern, and Fern's name opens Fern", async () => {
    const client = fakeClient({
      live: [],
      reachable: true,
      stream: [],
      script: {
        "tendy.options": () => providerReply({ entries: [] }),
        "tendies.transcript": () =>
          answered({
            rows: [
              {
                n: 0,
                at: "2026-11-11T11:05:00.000Z",
                row: {
                  kind: "agent",
                  words: "The jam shelf is built.",
                  ended: { kind: "whole" },
                },
              },
            ],
            older: null,
            newer: null,
          }),
        "tendies.above": () =>
          answered({
            kind: "read",
            starter: FERN,
            name: "Fern",
            at: "2026-11-11T11:00:00.000Z",
            rows: FERNS.map((row, n) => ({
              n,
              at: "2026-11-11T10:30:00.000Z",
              row,
            })),
            older: null,
          }),
      },
    });
    const acts: Act[] = [];
    const view = render(
      <TimersContext.Provider value={manualClock(0)}>
        <ScrollContext.Provider value={fakeScroll()}>
          <VisibilityContext.Provider value={fakeVisibility()}>
            <OnTheMac>
              <EndedTalk
                client={client}
                line={ENDED}
                data={fixture()}
                now={Date.parse("2026-11-11T12:00:00.000Z")}
                viewer={{ timeZone: "UTC", locale: "en-US" }}
                onRestore={() => {}}
                onAct={(act) => void acts.push(act)}
                boxes={{ hold: () => () => {} }}
              />
            </OnTheMac>
          </VisibilityContext.Provider>
        </ScrollContext.Provider>
      </TimersContext.Provider>,
    );
    const part = await within(view.container).findByRole("region", {
      name: "Fern's conversation",
    });
    fireEvent.click(within(part).getByRole("button", { name: "Fern" }));
    expect([
      part.querySelector("[data-above-line]")?.textContent,
      acts,
    ]).toEqual([
      "Forked from Fern at 11:00 AM",
      [{ kind: "open", subject: { kind: "tendy", tendy: FERN } }],
    ]);
  });
});
