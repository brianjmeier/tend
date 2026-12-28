import "../../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
  within,
} from "@testing-library/react";

import { refusal, type Call } from "../../../../packages/client/src/index";
import {
  SayId,
  type Answer,
  type Errand,
} from "../../../../packages/protocol/src/index";
import { done, refused } from "../../../../packages/tend/src/answers";
import { FAKE_START, manualClock } from "../../../../packages/world/src/fake";
import {
  callAs,
  eventually,
  homeTendy,
  PERSON,
  transcript,
  yoloAtHome,
} from "../../../../tests/acceptance/steps";
import { connectedApp } from "../../test-support/connected-app";
import { PHONE_AWAY, PHONE_DECLINED } from "../../../daemon/src/phone/errands";
import { ERRAND_ARMS_MS, Errands, errandShown } from "./errand";
import type { Asked, SurfaceAsk } from "./surface";
import { OneSheet } from "./sheets";

afterEach(cleanup);

const body = () => within(document.body);

const settle = () => act(async () => {});

const LINK: Errand = { kind: "link", url: "https://example.com/report" };

const ALARM: Errand = {
  kind: "alarm",
  hour: 7,
  minute: 5,
  label: "Release",
};

type Bench = Awaited<ReturnType<typeof benched>>;

const benched = async (
  phone: Asked = { kind: "done" },
  shown = true,
  call: (real: Call) => Call = (real) => real,
) => {
  const { client, daemons } = await connectedApp();
  const local = daemons.daemon(0);
  const home = await homeTendy(local);
  await yoloAtHome(local);
  daemons.program(0).play([{ kind: "say", text: "Ready" }, { kind: "pause" }]);
  await local.call(
    "tendies.say",
    {
      tendy: home,
      words: "Set things up on my phone.",
      id: SayId.spelled("say-errands-1"),
      goes: "now",
      files: [],
      pointed: [],
    },
    PERSON,
  );
  await eventually(
    daemons,
    () => transcript(local, home),
    (rows) => rows.some((row) => row.kind === "agent"),
  );
  const clock = manualClock(FAKE_START);
  const asks: SurfaceAsk[] = [];
  const drawn = (inFront: boolean) => (
    <Errands
      on={true}
      shown={inFront}
      call={call(client.call)}
      clock={clock}
      ask={async (ask) => {
        asks.push(ask);
        return phone;
      }}
    />
  );
  const view = render(drawn(shown), { wrapper: OneSheet });
  // Home asks again until the phone's read has reached the computer, as it would once the person opens Tend.
  const asked = async (errand: Errand): Promise<Answer> => {
    for (;;) {
      const answer = await callAs(local, home, "phone.do", { errand });
      if (answer.kind !== "refused" || answer.refusal.why !== PHONE_AWAY)
        return answer;
      await settle();
    }
  };
  return {
    asks,
    clock,
    asked,
    away: (errand: Errand) => callAs(local, home, "phone.do", { errand }),
    redraw: (inFront: boolean) => view.rerender(drawn(inFront)),
    stop: () => daemons.stop(),
  };
};

const running = async (
  bench: Bench,
  run: (bench: Bench) => Promise<void>,
): Promise<void> => {
  try {
    await run(bench);
  } finally {
    cleanup();
    await bench.stop();
  }
};

const armed = async (bench: Bench): Promise<void> => {
  await act(async () => bench.clock.advance(ERRAND_ARMS_MS));
};

const inPage = (name: string): Promise<void> =>
  new Promise((resolve) => {
    const there = () => body().queryByRole("button", { name }) !== null;
    if (there()) return resolve();
    const watch = new MutationObserver(() => {
      if (!there()) return;
      watch.disconnect();
      resolve();
    });
    watch.observe(document.body, { childList: true, subtree: true });
  });

describe("what Home asks of the phone", () => {
  test("a sheet's wait has begun by the time it is in the page, so a press once the wait is over does what it showed", async () => {
    await running(await benched(), async (bench) => {
      const answer = bench.asked(ALARM);
      await inPage("Set alarm");
      await armed(bench);
      fireEvent.click(body().getByRole("button", { name: "Set alarm" }));
      expect([bench.asks, await answer]).toEqual([
        [{ kind: "errand", errand: ALARM }],
        done("phone", "alarm"),
      ]);
    });
  });

  test("a press or a tap away on a sheet that has just come up does nothing; a press after does what it showed, and Home hears it", async () => {
    await running(await benched(), async (bench) => {
      const answer = bench.asked(LINK);
      await waitFor(() =>
        expect(body().getByRole("dialog").textContent).toContain(
          "https://example.com/report",
        ),
      );
      fireEvent.click(body().getByRole("button", { name: "Open link" }));
      fireEvent.keyDown(body().getByRole("dialog"), { key: "Escape" });
      await settle();
      expect([bench.asks, body().queryByRole("dialog") === null]).toEqual([
        [],
        false,
      ]);
      await armed(bench);
      fireEvent.click(body().getByRole("button", { name: "Open link" }));
      expect([await answer, bench.asks]).toEqual([
        done("phone", "link"),
        [{ kind: "errand", errand: LINK }],
      ]);
    });
  });

  test("Not now tells Home no, and what the phone could not do reaches Home in the phone's words", async () => {
    await running(
      await benched({
        kind: "refused",
        why: "This phone has no clock app that takes alarms.",
      }),
      async (bench) => {
        const declined = bench.asked(LINK);
        await waitFor(() => body().getByRole("button", { name: "Not now" }));
        await armed(bench);
        fireEvent.click(body().getByRole("button", { name: "Not now" }));
        const failed = bench.asked(ALARM);
        await waitFor(() => body().getByRole("button", { name: "Set alarm" }));
        await armed(bench);
        fireEvent.click(body().getByRole("button", { name: "Set alarm" }));
        expect([await declined, await failed]).toEqual([
          refused("denied", PHONE_DECLINED),
          refused(
            "unreachable",
            "The phone could not do it: This phone has no clock app that takes alarms.",
          ),
        ]);
      },
    );
  });

  test("a press whose word to the computer is lost is told again, so Home hears what was done", async () => {
    let drops = 1;
    const dropping =
      (real: Call): Call =>
      async (name, input) => {
        if (name === "phone.errandEnded" && drops > 0) {
          drops -= 1;
          return refusal("unreachable", "the line dropped");
        }
        return real(name, input);
      };
    await running(
      await benched({ kind: "done" }, true, dropping),
      async (bench) => {
        const answer = bench.asked(ALARM);
        await waitFor(() => body().getByRole("button", { name: "Set alarm" }));
        await armed(bench);
        fireEvent.click(body().getByRole("button", { name: "Set alarm" }));
        await settle();
        await act(async () => bench.clock.advance(5_000));
        expect(await answer).toEqual(done("phone", "alarm"));
      },
    );
  });

  test("while a press's word to the computer is still being told again, the next question takes a press", async () => {
    let drops = 2;
    const dropping =
      (real: Call): Call =>
      async (name, input) => {
        if (name === "phone.errandEnded" && drops > 0) {
          drops -= 1;
          return refusal("unreachable", "the line dropped");
        }
        return real(name, input);
      };
    await running(
      await benched({ kind: "done" }, true, dropping),
      async (bench) => {
        const first = bench.asked(ALARM);
        await waitFor(() => body().getByRole("button", { name: "Set alarm" }));
        await armed(bench);
        fireEvent.click(body().getByRole("button", { name: "Set alarm" }));
        const second = bench.asked(LINK);
        await waitFor(() => body().getByRole("button", { name: "Open link" }));
        await armed(bench);
        fireEvent.click(body().getByRole("button", { name: "Open link" }));
        await settle();
        await act(async () => bench.clock.advance(5_000));
        expect([await first, await second]).toEqual([
          done("phone", "alarm"),
          done("phone", "link"),
        ]);
      },
    );
  });

  test("a question that waited while Tend was behind another app takes no press the moment Tend is back", async () => {
    await running(await benched(), async (bench) => {
      const answer = bench.asked(LINK);
      await waitFor(() => body().getByRole("button", { name: "Open link" }));
      await armed(bench);
      bench.redraw(false);
      await settle();
      bench.redraw(true);
      await settle();
      fireEvent.click(body().getByRole("button", { name: "Open link" }));
      await settle();
      expect(bench.asks).toEqual([]);
      await armed(bench);
      fireEvent.click(body().getByRole("button", { name: "Open link" }));
      expect(await answer).toEqual(done("phone", "link"));
    });
  });

  test("with Tend behind another app the phone shows nothing and Home is told it is away", async () => {
    await running(await benched({ kind: "done" }, false), async (bench) => {
      await settle();
      expect([await bench.away(LINK), body().queryByRole("dialog")]).toEqual([
        refused("unreachable", PHONE_AWAY),
        null,
      ]);
    });
  });
});

test("each kind says in full what a press does, a look-alike address is spelled as a browser would, and a message is never said to be sent", () => {
  const errands: readonly Errand[] = [
    { kind: "link", url: "https://ex\u0430mple.com/a" },
    { kind: "app", name: "Spotify" },
    { kind: "message", to: "+54 11 5555", text: "On my way" },
    { kind: "message", to: "support@b\u0430nk.example", text: "Blocked" },
    { kind: "message", to: null, text: "On my way" },
    { kind: "timer", seconds: 5_430, label: "" },
  ];
  expect(
    errands
      .map(errandShown)
      .map(({ what, beside, press }) => [what, beside, press]),
  ).toEqual([
    ["https://xn--exmple-4nf.com/a", null, "Open link"],
    ["Spotify", null, "Open app"],
    ["On my way", "To +54 11 5555. You send it yourself.", "Start message"],
    [
      "Blocked",
      "To support@xn--bnk-6cd.example. You send it yourself.",
      "Start message",
    ],
    [
      "On my way",
      "You pick the app and who it goes to, and send it yourself.",
      "Start message",
    ],
    ["1 h 30 min 30 s", null, "Start timer"],
  ]);
});
