import "../../test-support/dom";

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
  waiting,
  type Script,
} from "../../../../packages/client/src/fake";
import {
  CallId,
  questionsOf,
  TendyId,
  withQuestions,
  type Call,
} from "../../../../packages/protocol/src/index";
import { fixture, fixtureBodies } from "../../../../packages/view/src/fake";
import type { Data } from "../../../../packages/view/src/index";
import { paletteHistoryOf } from "../../../../packages/view/src/palette-history";
import { frame } from "../../test-support/dom";
import { pageAs } from "../../test-support/page";
import { answersBodies } from "../../test-support/pages";
import { heldScreens } from "../../test-support/screens";
import { NO_ALERTS } from "../asks/alerts";
import { WINDOW_REACH } from "../kit/offered";
import type { ScreenKind } from "../screen/screen";

afterEach(cleanup);

const LINDEN = TendyId.spelled("t-tidal-wren");

const SCRIPT: Script = {
  "tendies.transcript": () => answered({ rows: [], older: null, newer: null }),
  "boards.page": answersBodies(fixtureBodies()),
  "tendies.picks": () => answered({ entries: [], ladders: ["agents"] }),
  "palette.history": () => answered(paletteHistoryOf([])),
  "asks.answer": (input) =>
    answered({
      ask: input.ask,
      by: "person",
      at: "2026-11-11T11:00:00.000Z",
      replies: input.replies,
    }),
};

const [CAP, GATE] = fixture().asks as [Call, Call];

const CAP_ASKS = questionsOf(CAP)[0]!.question;

const DATA: Data = { ...fixture(), waiting: [], asks: [CAP, GATE] };

const body = () => within(document.body);

const settled = async () => {
  await act(async () => frame());
  await act(async () => frame());
};

const shownOn = async (kind: ScreenKind, data = DATA, script = SCRIPT) => {
  const mounted = pageAs(
    data,
    script,
    WINDOW_REACH,
    null,
    NO_ALERTS,
    heldScreens(kind, "one"),
  );
  mounted.scroll.wide = kind === "phone" ? 390 : 1024;
  await settled();
  return mounted;
};

const gardenOpened = async (tendy: TendyId) => {
  fireEvent.click(
    await waitFor(() =>
      document.querySelector<HTMLElement>(
        `[data-shell-side] [data-garden="${tendy}"]`,
      )!,
    ),
  );
  await settled();
};

const sheet = () =>
  document.querySelector<HTMLElement>("[data-question-sheet]");

const answering = (): string | null =>
  sheet()?.querySelector("[data-answering]")?.getAttribute("data-answering") ??
  null;

const line = () => document.querySelector<HTMLElement>("[data-ask-line]");

const pressed = async (name: string | RegExp, role = "button") => {
  fireEvent.click(within(sheet()!).getByRole(role, { name }));
  await settled();
};

const field = () =>
  body().getByRole("textbox", {
    name: "Message",
    hidden: true,
  }) as HTMLTextAreaElement;

const typed = async (words: string) => {
  fireEvent.change(field(), { target: { value: words } });
  await settled();
};

describe("a question on an iPad", () => {
  const chatOpened = async (data = DATA) => {
    const mounted = await shownOn("tablet", data);
    await gardenOpened(LINDEN);
    fireEvent.click(
      body().getByRole("button", { name: "Say something to Linden" }),
    );
    await settled();
    return mounted;
  };

  test("is one line in the chat, never a card over it, and the field only sends messages", async () => {
    await chatOpened();
    expect([
      line()?.textContent?.includes(questionsOf(CAP)[0]!.question),
      document.querySelector("[data-conversation-asks]"),
      field().placeholder,
    ]).toEqual([true, null, "Message Linden"]);
  });

  test("the line holds a mark, the first question's first line and where it stands among them, with nothing beside it to read as a second number", async () => {
    await chatOpened({
      ...DATA,
      asks: [CAP, { ...CAP, id: CallId.spelled("ask-cap-again") }, GATE],
    });
    const first = CAP_ASKS.split("\n")[0]!;
    expect([
      line()?.textContent,
      line()?.getAttribute("aria-label"),
      line()?.querySelectorAll("[data-talk-count]").length,
    ]).toEqual([`${first}1 of 2`, `Answer: ${first}, 1 of 2`, 0]);
  });

  test("one question alone says no count", async () => {
    await chatOpened({ ...DATA, asks: [CAP] });
    const first = CAP_ASKS.split("\n")[0]!;
    expect([line()?.textContent, line()?.getAttribute("aria-label")]).toEqual([
      first,
      `Answer: ${first}`,
    ]);
  });

  test("rises on the same sheet from that line, and the garden under it stays", async () => {
    await chatOpened();
    fireEvent.click(line()!);
    await settled();
    expect([
      answering(),
      body().getByRole("tabpanel", { name: "Linden", hidden: true }) !== null,
    ]).toEqual([CAP.id, true]);
  });
});

const REFUSING: Script = {
  ...SCRIPT,
  "asks.answer": () => ({
    kind: "error",
    status: 409,
    error: { kind: "conflict", why: "The question changed." },
  }),
};

type Mounted = Awaited<ReturnType<typeof shownOn>>;

const now = async ({ client }: Mounted, asks: readonly Call[]) => {
  await act(async () => client.show({ ...DATA, asks }));
  await settled();
};

const passes = async ({ clock }: Mounted, ms: number) => {
  await act(async () => clock.advance(ms));
  await settled();
};

/** The daemon takes the question away before its reply to the answer arrives. */
const answeredThen = async (
  mounted: Mounted,
  name: string,
  asks: readonly Call[],
  meanwhile: () => void = () => {},
) => {
  const replies = mounted.client.holds();
  await pressed(name);
  await now(mounted, asks);
  meanwhile();
  await act(async () => replies());
  await settled();
};

const lineOpened = async () => {
  fireEvent.click(line()!);
  await settled();
};

describe("after an answer", () => {
  test("the next question comes up on the sheet as soon as the answered one is gone, before the reply too, and once none is left the sheet goes", async () => {
    const mounted = await shownOn("phone");
    await gardenOpened(LINDEN);
    await lineOpened();
    const seen = [answering()];
    await pressed("Per plan", "radio");
    await answeredThen(mounted, "Answer Linden", [GATE], () =>
      seen.push(answering()),
    );
    seen.push(answering());
    await passes(mounted, 1_000);
    await pressed("Allow", "radio");
    await answeredThen(mounted, "Answer Maple", []);
    seen.push(answering());
    expect(seen).toEqual([CAP.id, GATE.id, GATE.id, null]);
  });

  test("the next question comes up when the reply arrives first", async () => {
    const mounted = await shownOn("phone");
    await gardenOpened(LINDEN);
    await lineOpened();
    await pressed("Per plan", "radio");
    await pressed("Answer Linden");
    await now(mounted, [GATE]);
    expect(answering()).toBe(GATE.id);
  });

  test("that was refused, taking the question back brings up no other", async () => {
    const mounted = await shownOn("phone", DATA, REFUSING);
    await gardenOpened(LINDEN);
    await lineOpened();
    await pressed("Per plan", "radio");
    await pressed("Answer Linden");
    const still = answering();
    await now(mounted, [GATE]);
    expect([still, sheet()]).toEqual([CAP.id, null]);
  });

  test("that a new version of the question set aside, taking the question back brings up no other", async () => {
    const mounted = await shownOn("phone");
    await gardenOpened(LINDEN);
    await lineOpened();
    await pressed("Per plan", "radio");
    await pressed("Answer Linden");
    await now(mounted, [{ ...CAP, version: CAP.version + 1 }, GATE]);
    const still = answering();
    await now(mounted, [GATE]);
    expect([still, sheet()]).toEqual([CAP.id, null]);
  });

  test("a question that is taken back, or answered on the computer, closes the sheet and brings up no other", async () => {
    const { client } = await shownOn("phone");
    await gardenOpened(LINDEN);
    fireEvent.click(line()!);
    await settled();
    await act(async () => client.show({ ...DATA, asks: [GATE] }));
    await settled();
    expect(sheet()).toBeNull();
  });
});

describe("an answer still on its way", () => {
  const alert = () => sheet()?.querySelector('[role="alert"]')?.textContent;
  const answers = ({ client }: Mounted) =>
    client.calls.filter((call) => call.name === "asks.answer").length;
  const send = (name: string) =>
    within(sheet()!).getByRole<HTMLButtonElement>("button", { name });

  test("that is refused once the next question is up says so there, whose answer it was and why, until you answer again", async () => {
    const mounted = await shownOn("phone", DATA, REFUSING);
    await gardenOpened(LINDEN);
    await lineOpened();
    await pressed("Per plan", "radio");
    await answeredThen(mounted, "Answer Linden", [GATE]);
    const said = alert();
    await passes(mounted, 10_000);
    const still = alert();
    const replies = mounted.client.holds();
    await pressed("Allow", "radio");
    await pressed("Answer Maple");
    const after = alert();
    await act(async () => replies());
    expect([answering(), said, still, after]).toEqual([
      GATE.id,
      `Your answer to Linden about “${CAP_ASKS}” did not count: The question changed.`,
      `Your answer to Linden about “${CAP_ASKS}” did not count: The question changed.`,
      undefined,
    ]);
  });

  test("that is refused while its question is still up says why on the sheet, not behind it", async () => {
    await shownOn("phone", DATA, REFUSING);
    await gardenOpened(LINDEN);
    await lineOpened();
    await pressed("Per plan", "radio");
    await pressed("Answer Linden");
    expect([answering(), alert()]).toEqual([
      CAP.id,
      `Your answer to Linden about “${CAP_ASKS}” did not count: The question changed.`,
    ]);
  });

  test("whose reply is lost is not called refused: it may have arrived, and which question it was for is said", async () => {
    const lost = async (kind: string) => {
      const mounted = await shownOn("phone", DATA, {
        ...SCRIPT,
        "asks.answer": () => failed(503, kind, "Tend is not answering"),
      });
      await gardenOpened(LINDEN);
      await lineOpened();
      await pressed("Per plan", "radio");
      await answeredThen(mounted, "Answer Linden", [GATE]);
      const said = alert();
      cleanup();
      return said;
    };
    const MAY = `No reply came to your answer to Linden about “${CAP_ASKS}”, so it may have arrived.`;
    expect([
      await lost("unreachable"),
      await lost("undecodable"),
      await lost("machine"),
      (await lost("gone"))?.includes("did not count"),
    ]).toEqual([MAY, MAY, MAY, true]);
  });

  test("cannot be sent again by closing the sheet and opening it", async () => {
    const mounted = await shownOn("phone");
    await gardenOpened(LINDEN);
    await lineOpened();
    await pressed("Per plan", "radio");
    const replies = mounted.client.holds();
    await pressed("Answer Linden");
    await pressed("Close");
    await lineOpened();
    const again = send("Answer Linden");
    const waits = [again.disabled, again.getAttribute("aria-busy")];
    fireEvent.click(again);
    await act(async () => replies());
    await settled();
    expect([waits, answers(mounted)]).toEqual([[true, "true"], 1]);
  });

  test("a second tap meant for it never sends what you had begun on the next question", async () => {
    const mounted = await shownOn("phone");
    await gardenOpened(LINDEN);
    await now(mounted, [GATE]);
    await gardenOpened(GATE.from);
    await lineOpened();
    await pressed("Allow", "radio");
    await pressed("Close");
    await now(mounted, [CAP, GATE]);
    await gardenOpened(LINDEN);
    await lineOpened();
    await pressed("Per plan", "radio");
    await answeredThen(mounted, "Answer Linden", [GATE]);
    const next = send("Answer Maple");
    const early = next.disabled;
    fireEvent.click(next);
    await settled();
    const sentEarly = answers(mounted);
    await passes(mounted, 1_000);
    await pressed("Answer Maple");
    expect([early, sentEarly, answers(mounted)]).toEqual([true, 1, 2]);
  });
});

describe("words already typed when you press Answer", () => {
  const ownWords = (): HTMLTextAreaElement | null =>
    sheet()?.querySelector<HTMLTextAreaElement>("textarea") ?? null;

  const sent = ({ client }: Mounted) =>
    client.calls
      .filter((call) => call.name === "asks.answer")
      .map((call) => JSON.stringify(call.input));
  const send = () =>
    within(sheet()!).getByRole<HTMLButtonElement>("button", {
      name: "Answer Linden",
    });

  test("go along as your own answer, and leave the message field once the reply says they arrived", async () => {
    const mounted = await shownOn("phone");
    await gardenOpened(LINDEN);
    await typed("Per plan, but only for the free one");
    await lineOpened();
    const carried = ownWords()?.value;
    const before: string[] = [];
    await answeredThen(mounted, "Answer Linden", [], () =>
      before.push(field().value),
    );
    expect([
      carried,
      sent(mounted).map((one) => one.includes("only for the free")),
      before,
      field().value,
    ]).toEqual([
      "Per plan, but only for the free one",
      [true],
      ["Per plan, but only for the free one"],
      "",
    ]);
  });

  test("stay in the message field when the answer is refused, even once the question is gone", async () => {
    const mounted = await shownOn("phone", DATA, REFUSING);
    await gardenOpened(LINDEN);
    await typed("Look at the tide first");
    await lineOpened();
    await answeredThen(mounted, "Answer Linden", []);
    expect(field().value).toBe("Look at the tide first");
  });

  test("are the message's again after a refusal: closed and sent as a message, they are not there when the question opens again", async () => {
    await shownOn("phone", DATA, REFUSING);
    await gardenOpened(LINDEN);
    await typed("Look at the tide first");
    await lineOpened();
    await pressed("Answer Linden");
    await pressed("Close");
    await typed("");
    await lineOpened();
    expect(ownWords()?.value ?? "").toBe("");
  });

  test("stay in the message field when you send another answer without them", async () => {
    const mounted = await shownOn("phone");
    await gardenOpened(LINDEN);
    await typed("Look at the tide first");
    await lineOpened();
    await pressed("Per plan", "radio");
    await pressed("Answer Linden");
    await now(mounted, []);
    expect([
      sent(mounted).map((one) => one.includes("tide")),
      field().value,
    ]).toEqual([[false], "Look at the tide first"]);
  });

  test("stand in the question while the answer waits for another machine, also once the sheet is closed before Tend says so", async () => {
    const mounted = await shownOn("phone", DATA, {
      ...SCRIPT,
      "asks.answer": () => waiting("answer-waits", "greenhouse"),
    });
    await gardenOpened(LINDEN);
    await typed("Look at the tide first");
    await lineOpened();
    const replies = mounted.client.holds();
    await pressed("Answer Linden");
    await pressed("Close");
    await act(async () => replies());
    await settled();
    const left = field().value;
    await lineOpened();
    expect([left, ownWords()?.value]).toEqual(["", "Look at the tide first"]);
  });

  test("are no answer you had begun: closed and sent as a message, they are not there when the question opens again", async () => {
    await shownOn("phone");
    await gardenOpened(LINDEN);
    await typed("Look at the tide first");
    await lineOpened();
    await pressed("Close");
    await typed("");
    await lineOpened();
    expect([ownWords()?.value ?? "", send().disabled]).toEqual(["", true]);
  });

  test("go along as they are now each time the question opens", async () => {
    await shownOn("phone");
    await gardenOpened(LINDEN);
    await typed("Look at the tide first");
    await lineOpened();
    await pressed("Close");
    await typed("Ask the harbour master");
    await lineOpened();
    expect(ownWords()?.value).toBe("Ask the harbour master");
  });

  test("are your answer once you change them there, and stay so when the sheet is closed", async () => {
    await shownOn("phone");
    await gardenOpened(LINDEN);
    await typed("Look at the tide first");
    await lineOpened();
    fireEvent.change(ownWords()!, {
      target: { value: "Look at the tide first, then the wind" },
    });
    await pressed("Close");
    await typed("Something else");
    await lineOpened();
    expect(ownWords()?.value).toBe("Look at the tide first, then the wind");
  });

  test("stay in the message field when the sheet is closed without answering", async () => {
    await shownOn("phone");
    await gardenOpened(LINDEN);
    await typed("Look at the tide first");
    fireEvent.click(line()!);
    await settled();
    await pressed("Close");
    expect([sheet(), field().value]).toEqual([null, "Look at the tide first"]);
  });

  test("never replace an answer you had begun", async () => {
    await shownOn("phone");
    await gardenOpened(LINDEN);
    fireEvent.click(line()!);
    await settled();
    await pressed("Per plan", "radio");
    await pressed("Close");
    await typed("Something for later");
    fireEvent.click(line()!);
    await settled();
    expect(
      within(sheet()!)
        .getByRole("radio", { name: "Per plan" })
        .getAttribute("aria-checked"),
    ).toBe("true");
  });

  test("stay a message when the question takes no words of your own", async () => {
    const closed: Call = {
      ...CAP,
      id: CallId.spelled("ask-closed"),
      askedBy: "proposal",
      wants: withQuestions(CAP.wants, [
        { ...questionsOf(CAP)[0]!, ownWords: "none" },
      ]),
    };
    await shownOn("phone", { ...DATA, asks: [closed] });
    await gardenOpened(LINDEN);
    await typed("Look at the tide first");
    fireEvent.click(line()!);
    await settled();
    expect([ownWords(), field().value]).toEqual([
      null,
      "Look at the tide first",
    ]);
  });
});

describe("a map of questions several Tendies share, on a phone", () => {
  const ROWAN = TendyId.spelled("t-quiet-heron");
  const MAP = {
    name: "Dashboard access",
    garden: TendyId.spelled("t-moss"),
    after: null,
  };
  const FIRST: Call = { ...CAP, map: MAP };
  const PEER: Call = {
    ...CAP,
    id: CallId.spelled("ask-peer"),
    from: ROWAN,
    map: MAP,
  };
  const AFTER_FIRST: Call = {
    ...PEER,
    map: {
      ...MAP,
      after: {
        ask: FIRST.id,
        version: FIRST.version,
        question: 1,
        option: "Per plan",
      },
    },
  };
  const having = (...asks: readonly Call[]): Data => ({ ...DATA, asks });
  const map = () =>
    within(sheet()!).queryByRole("group", { name: "Question map" });
  const own = () =>
    sheet()?.querySelector<HTMLTextAreaElement>("textarea")?.value ?? null;

  test("stands once among what needs you, not once for each Tendy", async () => {
    await shownOn("phone", having(FIRST, PEER, GATE));
    const rows = [
      ...document.querySelectorAll<HTMLElement>(
        "[data-talks] section:first-of-type button",
      ),
    ].map((one) => one.textContent ?? "");
    expect(rows.filter((one) => one.includes("Dashboard access"))).toHaveLength(
      1,
    );
  });

  test("words already typed go along into its one question, and a Tendy that joins later does not get them until you say so", async () => {
    const mounted = await shownOn("phone", having(FIRST));
    await gardenOpened(LINDEN);
    await typed("Ask the harbour master");
    await lineOpened();
    const along = own();
    await now(mounted, [FIRST, AFTER_FIRST]);
    const answers = within(sheet()!).getByRole<HTMLButtonElement>("button", {
      name: /^Answer( map| ·)/,
    });
    expect([
      along,
      own(),
      within(sheet()!).queryByRole("button", { name: "Confirm sharing" }) !==
        null,
      answers.disabled,
    ]).toEqual([
      "Ask the harbour master",
      "Ask the harbour master",
      true,
      true,
    ]);
  });

  test("a pick awaiting sharing confirmation survives another pick and reopening the map", async () => {
    const mounted = await shownOn("phone", having(FIRST));
    await gardenOpened(LINDEN);
    await lineOpened();
    await pressed("Per plan", "radio");
    await now(mounted, [FIRST, AFTER_FIRST]);
    const confirmation = () =>
      within(sheet()!).queryByRole("button", { name: "Confirm sharing" });
    expect(confirmation()).not.toBeNull();
    await pressed(/Rowan/);
    await pressed("Per endpoint", "radio");
    await pressed("Close");
    await lineOpened();
    await pressed(/Linden.*Cap per endpoint/);
    const open = within(sheet()!);
    expect(
      open
        .getByRole("radio", { name: "Per plan" })
        .getAttribute("aria-checked"),
    ).toBe("true");
    expect(confirmation()).not.toBeNull();
    expect(
      open.getByRole<HTMLButtonElement>("button", { name: /^Answer( map| ·)/ })
        .disabled,
    ).toBeTrue();
    expect(
      mounted.client.calls.filter((one) => one.name === "asks.answer"),
    ).toHaveLength(0);
  });

  test("switching map views keeps the view, but does not turn a carried message into an edited answer", async () => {
    await shownOn("phone", having(FIRST));
    await gardenOpened(LINDEN);
    await typed("Ask the harbour master");
    await lineOpened();
    await pressed("Expanded", "radio");
    await pressed("Close");
    await typed("Check the tide instead");
    await lineOpened();
    const expanded = within(sheet()!).getByRole("radio", { name: "Expanded" });
    expect([own(), expanded.getAttribute("aria-checked")]).toEqual([
      "Check the tide instead",
      "true",
    ]);
  });

  test("picking on a peer's question keeps that pick but not an untouched message from the first question", async () => {
    const mounted = await shownOn("phone", having(FIRST), {
      ...SCRIPT,
      "tendies.say": () => answered({ kind: "done", done: { said: true } }),
    });
    await gardenOpened(LINDEN);
    await typed("Check the harbour first");
    await lineOpened();
    expect(own()).toBe("Check the harbour first");
    await now(mounted, [PEER, FIRST]);
    await pressed(/Rowan/);
    await pressed("Per plan", "radio");
    await pressed("Close");
    fireEvent.click(body().getByRole("button", { name: "Send" }));
    await settled();
    expect(field().value).toBe("");
    await lineOpened();
    await pressed(/Linden.*Cap per endpoint/);
    const carried = own();
    await pressed(/Rowan/);
    const pick = within(sheet()!).getByRole("radio", { name: "Per plan" });
    expect([carried, pick.getAttribute("aria-checked")]).toEqual([
      null,
      "true",
    ]);
  });

  test("matching words on another question do not send the message from the first one", async () => {
    const mounted = await shownOn("phone", having(FIRST));
    await gardenOpened(LINDEN);
    await typed("Check the harbour first");
    await lineOpened();
    await now(mounted, [FIRST, PEER]);
    await pressed(/Linden.*Cap per endpoint/);
    await pressed("Per plan", "radio");
    await pressed(/Rowan/);
    await pressed("My own answer");
    fireEvent.change(within(sheet()!).getByRole("textbox"), {
      target: { value: "Check the harbour first" },
    });
    await answeredThen(mounted, "Answer map", []);
    expect(field().value).toBe("Check the harbour first");
  });

  test("opening another author's part cannot send the same map twice", async () => {
    const mounted = await shownOn("phone", having(FIRST, PEER));
    await gardenOpened(LINDEN);
    await lineOpened();
    await pressed("Per plan", "radio");
    await pressed("Per endpoint", "radio");
    const replies = mounted.client.holds();
    await pressed("Answer map");
    await pressed("Close");
    await gardenOpened(ROWAN);
    await lineOpened();
    const send = within(sheet()!).getByRole<HTMLButtonElement>("button", {
      name: "Answer map",
    });
    const busy = send.disabled;
    fireEvent.click(send);
    await act(async () => replies());
    await settled();
    const sent = mounted.client.calls.filter(
      (one) => one.name === "asks.answer",
    );
    expect([busy, sent.length]).toEqual([true, 1]);
  });

  test("a completed map cannot block new words in a new question with the same map name", async () => {
    const mounted = await shownOn("phone", having(FIRST));
    await gardenOpened(LINDEN);
    await lineOpened();
    await pressed("Per plan", "radio");
    await answeredThen(mounted, "Answer map", []);
    await now(mounted, [{ ...FIRST, id: CallId.spelled("ask-another") }]);
    await typed("Check the harbour first");
    await lineOpened();
    expect(own()).toBe("Check the harbour first");
  });

  test("a refusal gives the typed words back to the message field", async () => {
    await shownOn("phone", having(FIRST), REFUSING);
    await gardenOpened(LINDEN);
    await typed("Ask the harbour master");
    await lineOpened();
    await pressed("Answer map");
    await pressed("Close");
    expect(field().value).toBe("Ask the harbour master");
  });

  test("stays on the sheet with what you picked when the Tendy you opened it from takes its part back", async () => {
    const mounted = await shownOn("phone", having(FIRST, PEER, GATE));
    await gardenOpened(LINDEN);
    await lineOpened();
    const both = map() !== null;
    await now(mounted, [PEER, GATE]);
    expect([both, map() !== null, answering()]).toEqual([true, true, PEER.id]);
  });

  test("is skipped as a whole: the next question comes up, whichever of its Tendies you opened it from", async () => {
    const after: (string | null)[] = [];
    for (const from of [LINDEN, ROWAN]) {
      await shownOn("phone", having(FIRST, PEER, GATE));
      await gardenOpened(from);
      await lineOpened();
      await pressed("Skip for now");
      after.push(answering());
      cleanup();
    }
    expect(after).toEqual([GATE.id, GATE.id]);
  });

  test("once it is answered as a whole, the next question comes up, never the map again", async () => {
    const mounted = await shownOn("phone", having(FIRST, AFTER_FIRST, GATE));
    await gardenOpened(LINDEN);
    await lineOpened();
    await pressed("Per endpoint", "radio");
    await answeredThen(mounted, "Answer map", [GATE]);
    expect([answering(), map()]).toEqual([GATE.id, null]);
  });
});
