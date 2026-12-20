import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, render } from "@testing-library/react";

import { RegionId, TendyId } from "../../../../packages/protocol/src/index";
import type { PressShown } from "../../../../packages/view/src/index";
import { manualClock, seqIds } from "../../../../packages/world/src/fake";
import {
  breakSegmentsOf,
  computedStyleOf,
  DESKTOP_LIGHT,
} from "../../test-support/drawn-style";
import { UNSCRIPTED } from "../../test-support/descriptions/ports";
import { answersOn } from "../answers";
import { pressesOf } from "../descriptions/acts";
import { PressesIn } from "../descriptions/presses";
import { PressCard } from "./press-card";
import { TimersContext } from "./timers";

afterEach(cleanup);

const PRESS: PressShown = {
  at: 0,
  label: "Deploy",
  glyph: "play",
  tool: "shop.deploy",
  input: {},
  open: [],
  runs: {
    line: "shop-cli --target https://relay.example/v1/deploy-now",
    whole: null,
    shown: "open",
  },
};

test("a press card's command line breaks at spaces and delimiters rather than mid-word", () => {
  const presses = pressesOf(() => {}, answersOn(UNSCRIPTED), seqIds());
  const view = render(
    <TimersContext.Provider value={manualClock(0)}>
      <PressesIn presses={presses}>
        <PressCard
          press={PRESS}
          on={{
            board: { kind: "tendy", tendy: TendyId.spelled("t-moss") },
            region: RegionId.spelled("main"),
          }}
        />
      </PressesIn>
    </TimersContext.Provider>,
  );
  const runs = view.container.querySelector("[data-runs]")!;
  const style = computedStyleOf(runs, DESKTOP_LIGHT);
  expect([
    style.get("word-break") === "break-all",
    style.get("overflow-wrap"),
  ]).toEqual([false, "break-word"]);
  expect(runs.textContent).toBe(PRESS.runs.line);
  expect(breakSegmentsOf(runs)).toEqual([
    "shop-",
    "cli --target https://",
    "relay.",
    "example/",
    "v1/",
    "deploy-",
    "now",
  ]);
});
