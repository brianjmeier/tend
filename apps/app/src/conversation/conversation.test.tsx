import "../../test-support/dom";

import { connectedApp, cuttable } from "../../test-support/connected-app";
import {
  callAs,
  eventually,
  homeTendy,
  PERSON,
  start,
  transcript,
  yoloAtHome,
} from "../../../../tests/acceptance/steps";
import { OnTheMac } from "../../test-support/reach";
import { LINKS_EVERY_MS } from "../use-machine-links";
import { uploadsKeeper } from "../../test-support/uploads";
import { SEND_PIECE_BYTES } from "./upload";
import { outboxIn, useOutboxIn } from "../../test-support/outbox";
import { afterEach, describe, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
  within,
} from "@testing-library/react";
import { useEffect, useState } from "react";

import {
  refusal,
  type Client,
  type Call as Procedure,
} from "../../../../packages/client/src/index";
import {
  answered,
  failed,
  fakeClient,
  waiting,
  type Frame,
  type Script,
} from "../../../../packages/client/src/fake";
import {
  questionsOf,
  withQuestions,
  CallId,
  Effort,
  LadderName,
  ModelId,
  ProgramName,
  RoleId,
  SayId,
  TendyId,
  type MachineLink,
  type Call,
  type Question,
  type LiveLine,
  type Pickable,
  type Pointed,
  type QueuedSay,
  type Row,
  type TendyHosting,
  type TranscriptRow,
} from "../../../../packages/protocol/src/index";
import type { Act, Data } from "../../../../packages/view/src/index";
import {
  fixture,
  leftBehindFixture,
  snoozedFixture,
} from "../../../../packages/view/src/fake";
import { manualClock, seqIds } from "../../../../packages/world/src/fake";
import type { Ids } from "../../../../packages/world/src/index";
import type { Notice } from "../kit/refusal";
import { TimersContext } from "../kit/tip";
import { NOWHERE, type Place } from "../shell/tabs";
import {
  LOST_WORDS,
  NOT_POINTING,
  NOTHING_HELD,
  Talk,
  type Boxes,
  type Pointing,
  type Held,
  ANSWER_TAKES_WORDS,
} from "./conversation";
import { DRAFT_SAVE_MS } from "./draft";
import { LOST_AFTER_MS } from "./live";
import { stopsOf } from "./stop";
import { ScrollContext } from "../transcript/scroll";
import { ABOVE_FOUND_PX } from "../transcript/transcript";
import { fakeScroll, reachEarlier } from "../../test-support/scroll";
import { pickingNothing } from "../../test-support/files";
import { UNSAID } from "../../test-support/picker";
import { VisibilityContext } from "../transcript/visibility";
import { fakeVisibility } from "../../test-support/visibility";
import { markBeside, markOf, PLAIN } from "../../test-support/program-marks";

afterEach(cleanup);

const NO_BOXES: Boxes = { hold: () => () => {} };

const body = () => within(document.body);

const MOSS = TendyId.spelled("t-moss");
const REED = TendyId.spelled("t-reed");
const FERN = TendyId.spelled("t-fern");

const ROWS: readonly TranscriptRow[] = [
  {
    kind: "person",
    words: "put jam on the shelf",
    id: null,
    files: [],
    pointed: [],
    how: { kind: "typed", from: "here" },
  },
  {
    kind: "tool",
    tool: "shelf.put",
    called: { kind: "tend" },
    input: { kind: "unsaid" },
    output: "",
    outcome: { kind: "done" },
    cut: { kind: "whole" },
    edits: { files: [], cut: { kind: "whole" }, added: 0, removed: 0 },
  },
  {
    kind: "mail",
    from: { kind: "tendy", tendy: FERN },
    words: "the shelf is full",
    about: { kind: "nothing" },
  },
  {
    kind: "tool",
    tool: "shelf.drop",
    called: { kind: "tend" },
    input: { kind: "unsaid" },
    output: "",
    outcome: { kind: "blocked", why: "the gate refused it" },
    cut: { kind: "whole" },
    edits: { files: [], cut: { kind: "whole" }, added: 0, removed: 0 },
  },
  { kind: "agent", words: "Jam is on the shelf.", ended: { kind: "whole" } },
  { kind: "note", words: "Stopped.", detail: null },
];

const rowsOf = (rows: readonly TranscriptRow[]): readonly Row[] =>
  rows.map((row, n) => ({ n, at: "2026-11-11T11:30:00.000Z", row }));

const HOSTING: TendyHosting = {
  displayName: "Moss",
  alive: true,
  role: RoleId.spelled("builder"),
  pinned: null,
  ladders: [LadderName.spelled("us-only"), LadderName.spelled("default")],
  steps: [],
  worktree: false,
  facts: [],
  limit: null,
  usage: [],
  runsOn: {
    program: ProgramName.spelled("claude-code"),
    credential: null,
    model: "litellm/anthropic/us/Claude Opus 5 us-east-1 (bedrock)",
    modelShown: "Claude Opus 5",
    effort: "high",
  },
  programs: [
    {
      name: ProgramName.spelled("claude-code"),
      kind: "claude-code",
      shown: "Claude Code",
    },
  ],
  can: { steer: false, compact: true },
  commands: [],
  widgets: [],
  continues: false,
};

const hostingScript = (hosting: TendyHosting): Script => ({
  "tendies.hosting": () => answered(hosting),
});

const resting = (
  data: Data,
  tendy: TendyId,
  state: Data["tendies"][number]["state"],
): Data => ({
  ...data,
  tendies: data.tendies.map((each) =>
    each.id === tendy ? { ...each, state } : each,
  ),
});

const standOf = (
  rows: readonly TranscriptRow[],
  queued: readonly QueuedSay[] = [],
): LiveLine => ({
  kind: "stand",
  epoch: "e-1",
  n: rows.length,
  page: { rows: rowsOf(rows), older: null, newer: null },
  open: [],
  queued,
});

const ID_1 = SayId.spelled("id-1");
const ID_2 = SayId.spelled("id-2");

const QUEUED_ANSWER = {
  kind: "queued",
  condition: {
    waitsFor: "Thistle's turn running now to end",
    on: { kind: "delivery" },
  },
} as const;

type Through = (call: Procedure) => Procedure;

const straight: Through = (call) => call;

const talking = (
  script: Script,
  tendy: TendyId,
  first: Data,
  rows: readonly TranscriptRow[],
  queued: readonly QueuedSay[] = [],
) => talkingThrough(script, straight, tendy, first, rows, queued, NOWHERE);

const talkingThrough = (
  script: Script,
  through: Through,
  tendy: TendyId,
  first: Data,
  rows: readonly TranscriptRow[],
  queued: readonly QueuedSay[],
  sendsAt: Place,
) =>
  talkingWith(
    script,
    through,
    tendy,
    first,
    rows,
    queued,
    sendsAt,
    seqIds(),
    NOT_POINTING,
  );

const talkingWith = (
  script: Script,
  through: Through,
  tendy: TendyId,
  first: Data,
  rows: readonly TranscriptRow[],
  queued: readonly QueuedSay[],
  sendsAt: Place,
  ids: Ids,
  pointing: Pointing,
) => {
  const client = fakeClient({
    live: [standOf(rows, queued)],
    reachable: true,
    script,
    stream: [],
  });
  return {
    client,
    ...drawTalk(
      { ...client, call: through(client.call) },
      tendy,
      first,
      sendsAt,
      ids,
      pointing,
    ),
  };
};

const drawTalk = (
  reached: Client,
  tendy: TendyId,
  first: Data,
  sendsAt: Place,
  ids: Ids,
  pointing: Pointing,
) => {
  const clock = manualClock(0);
  const scroll = fakeScroll();
  const seen = fakeVisibility();
  const notices: Notice[] = [];
  const settings: TendyId[] = [];
  const acts: Act[] = [];
  const refusing: { current: string | null } = { current: null };
  const shown: { current: (data: Data) => void } = { current: () => {} };
  const mounts: { current: () => void } = { current: () => {} };
  const stops = stopsOf();
  const order: { current: Parameters<Boxes["hold"]>[1] } = {
    current: () => false,
  };
  const boxes: Boxes = {
    hold: (_tendy, run) => {
      order.current = run;
      return () => {};
    },
  };
  const Held = () => {
    const [data, setData] = useState(first);
    const [held, setHeld] = useState<Held>(NOTHING_HELD);
    const outbox = useOutboxIn(reached.call, clock, sendsAt);
    const [mount, setMount] = useState(0);
    useEffect(() => {
      shown.current = setData;
      mounts.current = () => setMount((now) => now + 1);
    }, []);
    return (
      <TimersContext.Provider value={clock}>
        <ScrollContext.Provider value={scroll}>
          <VisibilityContext.Provider value={seen}>
            <OnTheMac>
              <Talk
                sighting={null}
                lostKeyboard={false}
                platform="other"
                pointing={pointing}
                asked="shown"
                transcript="shown"
                stops={stops}
                key={mount}
                client={reached}
                ids={ids}
                data={data}
                tendy={data.tendies.find((each) => each.id === tendy)!}
                now={Date.parse("2026-11-11T12:00:00.000Z")}
                viewer={{ timeZone: "UTC", locale: "en-US" }}
                outside={{
                  open: () => {},
                  copy: async () => {},
                  file: async () => ({ kind: "opened" }),
                }}
                leaves={{ random: () => 0, still: () => true }}
                notice={(notice) => notices.push(notice)}
                held={held}
                onHeld={(change) => setHeld(change)}
                onSettings={(garden) => settings.push(garden)}
                stashAt={NOWHERE}
                outbox={outbox}
                readingAt={NOWHERE}
                boxes={boxes}
                onAct={async (each) => {
                  acts.push(each);
                  if (refusing.current !== null)
                    throw new Error(refusing.current);
                }}
                files={pickingNothing}
              />
            </OnTheMac>
          </VisibilityContext.Provider>
        </ScrollContext.Provider>
      </TimersContext.Provider>
    );
  };
  const view = render(<Held />);
  return {
    view,
    clock,
    scroll,
    seen,
    notices,
    settings,
    acts,
    refusing,
    find: () => act(() => void order.current({ kind: "find" })),
    show: (data: Data) => act(() => shown.current(data)),
    remount: () => act(() => mounts.current()),
  };
};

const takenBack = (): Promise<HTMLElement> =>
  waitFor(() => {
    const line = document.querySelector<HTMLElement>("[data-taken-back]");
    if (line === null) throw new Error("no Taken back line");
    return line;
  });

const callsOf = (
  calls: readonly { readonly name: string }[],
  name: string,
): number => calls.filter((call) => call.name === name).length;

const running = new Set<Awaited<ReturnType<typeof connectedApp>>["daemons"]>();
afterEach(async () => {
  for (const daemons of running) await daemons.stop();
  running.clear();
});

const connected = async () => {
  const { client, daemons } = await connectedApp();
  running.add(daemons);
  const daemon = daemons.daemon(0);
  const tendy = await homeTendy(daemon);
  const program = daemons.program(0);
  const rows = () => transcript(daemon, tendy);
  const people = async () =>
    (await rows()).filter((row) => row.kind === "person");
  const say = (words: string) =>
    daemon.call(
      "tendies.say",
      {
        tendy,
        words,
        id: SayId.spelled(words.replaceAll(" ", "-")),
        goes: "after",
        files: [],
        pointed: [],
      },
      PERSON,
    );
  const pause = async () => {
    program.play([{ kind: "say", text: "Working on it" }, { kind: "pause" }]);
    expect((await say("begin")).kind).toBe("done");
    await eventually(daemons, rows, (all) =>
      all.some((row) => row.kind === "agent"),
    );
  };
  const open = async (
    through: Through = straight,
    pointing: Pointing = NOT_POINTING,
    sendsAt: Place = NOWHERE,
  ) =>
    drawTalk(
      { ...client, call: through(client.call) },
      tendy,
      await daemon.data(),
      sendsAt,
      seqIds(),
      pointing,
    );
  return {
    client,
    daemon,
    daemons,
    tendy,
    program,
    rows,
    people,
    say,
    pause,
    open,
  };
};

const withReplies =
  (script: Script): Through =>
  (call) => {
    const fixed = fakeClient({ reachable: true, script, live: [], stream: [] });
    return (name, input) =>
      script[name] || (name === "tendy.options" && script["tendies.picks"])
        ? fixed.call(name, input)
        : call(name, input);
  };

const sentRow = (
  words: string,
  id: SayId,
  pointed: readonly string[] = [],
): Extract<TranscriptRow, { kind: "person" }> => ({
  kind: "person",
  words,
  id,
  pointed,
  files: [],
  how: { kind: "typed", from: "here" },
});

const box = async (): Promise<HTMLTextAreaElement> =>
  (await body().findByRole("textbox", {
    name: "Message",
  })) as HTMLTextAreaElement;

const typed = async (words: string): Promise<HTMLTextAreaElement> => {
  const field = await box();
  fireEvent.change(field, { target: { value: words } });
  return field;
};

const programAsk = (id: string, questions: readonly Question[]): Call => ({
  id: CallId.spelled(id),
  from: REED,
  askedBy: "program",
  key: null,
  version: 1,
  changes: [],
  context: "Claude Code asks",
  wants: {
    kind: "answer",
    questions,
    wait: { kind: "blocks" },
    holdsUp: null,
    overdue: false,
    argument: { kind: "none" },
    answerBy: "2026-11-11T12:58:00.000Z",
  },
  raisedAt: "2026-11-11T11:58:00.000Z",
});

const GO_ON = programAsk("ask-go-on", [
  {
    question: "Go on?",
    options: [
      { label: "Yes", consequence: "", lean: true, whole: null },
      { label: "No", consequence: "", lean: false, whole: null },
      { label: "Later", consequence: "", lean: false, whole: null },
    ],
    several: false,
    ownWords: "none",
    settings: null,
  },
]);

const BRANCH = programAsk("ask-branch", [
  {
    question: "Name the branch",
    options: [],
    several: false,
    ownWords: "shown",
    settings: null,
  },
]);

const asking = (asks: readonly Call[]): Data => ({
  ...fixture(),
  asks: [...fixture().asks, ...asks],
});

describe("a program's question in the conversation", () => {
  test("is drawn after the last row as the same card Needs you draws, answers through the page's acts, and is gone once the data drops it", async () => {
    const { acts, show } = talking({}, REED, asking([GO_ON]), ROWS);
    const card = await waitFor(
      () =>
        body()
          .getByRole("region", { name: "Conversation with Thistle" })
          .querySelector(
            `[data-conversation-asks] [data-ask="${GO_ON.id}"]`,
          ) as HTMLElement,
    );
    expect(
      within(card)
        .getAllByRole("radio")
        .map((button) => button.querySelector("kbd")?.textContent),
    ).toEqual(["A", "B", "C"]);
    expect(
      within(card).getByRole("button", { name: /Clear without answering/ }),
    ).toBeDefined();
    card.focus();
    for (const key of ["ArrowRight", "ArrowRight", " "])
      fireEvent.keyDown(document.activeElement!, { key });
    expect(acts).toEqual([]);
    expect(
      within(card)
        .getByRole("radio", { name: "No" })
        .getAttribute("aria-checked"),
    ).toBe("true");
    await act(
      async () =>
        void fireEvent.keyDown(document.activeElement!, { key: "Enter" }),
    );
    expect(acts).toEqual([
      {
        kind: "answer",
        ask: GO_ON.id,
        version: 1,
        replies: [{ kind: "picked", labels: ["No"], words: "" }],
      },
    ]);
    await act(async () => show(fixture()));
    expect(
      body()
        .getByRole("region", { name: "Conversation with Thistle" })
        .querySelector("[data-conversation-asks]"),
    ).toBeNull();
  });

  test("when the asks are shown in the foot as cards, one press above them clears the Tendy's Safety asks together", async () => {
    const safety = (id: string) => ({
      ...BRANCH,
      id: CallId.spelled(id),
      from: GO_ON.from,
      askedBy: "safety" as const,
    });
    talking({}, REED, asking([safety("ask-jam"), safety("ask-fig")]), []);
    const cards = await waitFor(
      () => document.querySelector("[data-conversation-asks]") as HTMLElement,
    );
    const all = within(cards).getByRole("button", {
      name: "Clear the 2 Safety asks",
    });
    expect(
      all.compareDocumentPosition(cards.querySelector("[data-ask]")!) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  test("Clear sends one dismissal of the ask", async () => {
    const { acts } = talking({}, REED, asking([GO_ON]), []);
    const card = await waitFor(
      () => document.querySelector(`[data-ask="${GO_ON.id}"]`) as HTMLElement,
    );
    await act(async () => {
      fireEvent.click(
        within(card).getByRole("button", { name: /^Clear without answering/ }),
      );
    });
    await act(async () => {
      fireEvent.click(
        within(
          body().getByRole("group", {
            name: "Clear Thistle's question?",
          }),
        ).getByRole("button", { name: "Clear" }),
      );
    });
    expect(acts).toEqual([{ kind: "dismiss", ask: GO_ON.id }]);
  });

  test("while one question that takes words is open, the placeholder names it and ⏎ answers it with the box's words instead of saying them; a refusal keeps the words", async () => {
    const { acts, refusing } = talking(
      { "tendies.say": () => answered({ kind: "done", done: { said: true } }) },
      REED,
      asking([BRANCH]),
      [],
    );
    const field = await box();
    expect(field.getAttribute("placeholder")).toBe(
      "Enter answers “Name the branch”…",
    );
    refusing.current = "That ask was already answered.";
    fireEvent.change(field, { target: { value: "fix/refunds" } });
    await act(async () => {
      fireEvent.keyDown(field, { key: "Enter" });
    });
    expect(field.value).toBe("fix/refunds");
    refusing.current = null;
    await act(async () => {
      fireEvent.keyDown(field, { key: "Enter" });
    });
    await waitFor(() => expect(field.value).toBe(""));
    const answer: Act = {
      kind: "answer",
      ask: BRANCH.id,
      version: 1,
      replies: [{ kind: "words", words: "fix/refunds" }],
    };
    expect([
      acts,
      within(body().getByRole("log")).queryByText("fix/refunds"),
    ]).toEqual([[answer, answer], null]);
  });

  test("words typed while a question showed one version answer that version; once it changed they are refused and stay, and ⏎ again answers the question as it stands", async () => {
    const { acts, refusing, show } = talking({}, REED, asking([BRANCH]), []);
    const field = await box();
    fireEvent.change(field, { target: { value: "fix/refunds" } });
    show(
      asking([
        {
          ...BRANCH,
          version: 2,
          wants: withQuestions(BRANCH.wants, [
            { ...questionsOf(BRANCH)[0]!, question: "Name the release branch" },
          ]),
        },
      ]),
    );
    refusing.current =
      "Your answer was not sent, because Thistle changed this question since you read it.";
    await act(async () => {
      fireEvent.keyDown(field, { key: "Enter" });
    });
    expect(field.value).toBe("fix/refunds");
    refusing.current = null;
    await act(async () => {
      fireEvent.keyDown(field, { key: "Enter" });
    });
    await waitFor(() => expect(field.value).toBe(""));
    expect(
      acts.map((each) => (each.kind === "answer" ? each.version : null)),
    ).toEqual([1, 2]);
  });

  test("with a file in the box, ⏎ on an open question that takes words is refused in the old words: nothing is answered or said, and the words and the file stay", async () => {
    const { acts, notices } = talking(
      {
        ...uploadsKeeper().script,
        "tendies.say": () => answered({ kind: "done", done: { said: true } }),
      },
      REED,
      asking([BRANCH]),
      [],
    );
    const chips = (): number =>
      document.querySelectorAll("[data-box-files] [data-file-chip]").length;
    const field = await box();
    fireEvent.paste(field, {
      clipboardData: {
        items: [
          {
            kind: "file",
            getAsFile: () =>
              new File(["png"], "shot.png", { type: "image/png" }),
          },
        ],
      },
    });
    await waitFor(() => expect(chips()).toBe(1));
    fireEvent.change(field, { target: { value: "fix/refunds" } });
    await act(async () => {
      fireEvent.keyDown(field, { key: "Enter" });
    });
    expect([
      acts,
      within(body().getByRole("log")).queryByText("fix/refunds"),
      field.value,
      chips(),
    ]).toEqual([[], null, "fix/refunds", 1]);
    expect(JSON.stringify(notices)).toContain(ANSWER_TAKES_WORDS);
  });

  const leftToTheGarden = async (
    asks: readonly Call[],
    acts: Act[],
  ): Promise<HTMLElement> => {
    const data = asking(asks);
    const client = fakeClient({
      live: [standOf([], [])],
      reachable: true,
      script: {},
      stream: [],
    });
    const clock = manualClock(0);
    const scroll = fakeScroll();
    const stops = stopsOf();
    render(
      <TimersContext.Provider value={clock}>
        <ScrollContext.Provider value={scroll}>
          <VisibilityContext.Provider value={fakeVisibility()}>
            <OnTheMac>
              <div role="tabpanel">
                <div data-ask={GO_ON.id} data-call={GO_ON.id} />
                <Talk
                  sighting={null}
                  lostKeyboard={false}
                  pointing={NOT_POINTING}
                  platform="other"
                  asked="left to the garden"
                  transcript="shown"
                  stops={stops}
                  client={client}
                  ids={seqIds()}
                  data={data}
                  tendy={data.tendies.find((each) => each.id === REED)!}
                  now={Date.parse("2026-11-11T12:00:00.000Z")}
                  viewer={{ timeZone: "UTC", locale: "en-US" }}
                  outside={{
                    open: () => {},
                    copy: async () => {},
                    file: async () => ({ kind: "opened" }),
                  }}
                  leaves={{ random: () => 0, still: () => true }}
                  notice={() => {}}
                  held={NOTHING_HELD}
                  onHeld={() => {}}
                  onSettings={() => {}}
                  stashAt={NOWHERE}
                  outbox={outboxIn(client.call, clock)}
                  readingAt={NOWHERE}
                  boxes={NO_BOXES}
                  onAct={async (act) => {
                    acts.push(act);
                  }}
                  files={pickingNothing}
                />
              </div>
            </OnTheMac>
          </VisibilityContext.Provider>
        </ScrollContext.Provider>
      </TimersContext.Provider>,
    );
    return await waitFor(() =>
      body().getByRole("region", { name: "Conversation with Thistle" }),
    );
  };

  test("when asks are left to the garden, Talk repeats no ask card and instead draws one line with a glyph that leads focus to the board's card", async () => {
    const talkRegion = await leftToTheGarden([GO_ON], []);
    expect(talkRegion.querySelector("[data-conversation-asks]")).toBeNull();
    expect(talkRegion.querySelector(`[data-ask="${GO_ON.id}"]`)).toBeNull();
    const link = within(talkRegion).getByRole("button", { name: "Go on?" });
    expect(link.querySelector("[data-glyph]")).not.toBeNull();
    fireEvent.click(link);
    expect(document.activeElement).toBe(
      document.querySelector(`[data-ask="${GO_ON.id}"]`),
    );
  });

  test("the line leading to the board's ask is as tall as the foot's presses on a phone", async () => {
    const talkRegion = await leftToTheGarden([GO_ON], []);
    const link = within(talkRegion).getByRole("button", { name: "Go on?" });
    expect(link.className.split(" ")).toContain("touch:min-h-11");
  });

  test("beside each line leading to the board's ask is Clear with a glyph, as tall as the foot's presses on a phone; above the lines, one press clears the Safety asks together, asking first, and leaves the Tendy's own question", async () => {
    const safety = (id: string) => ({
      ...BRANCH,
      id: CallId.spelled(id),
      from: GO_ON.from,
      askedBy: "safety" as const,
    });
    const [jam, fig] = [safety("ask-jam"), safety("ask-fig")];
    const acts: Act[] = [];
    const talkRegion = await leftToTheGarden([GO_ON, jam, fig], acts);
    const row = talkRegion.querySelector<HTMLElement>(
      `[data-ask-link="${jam.id}"]`,
    )!.parentElement!;
    const clear = within(row).getByRole("button", {
      name: "Clear without answering: the call stays refused and Thistle is not told",
    });
    const all = within(talkRegion).getByRole("button", {
      name: "Clear the 2 Safety asks",
    });
    expect(
      all.compareDocumentPosition(
        talkRegion.querySelector("[data-ask-link]")!,
      ) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    fireEvent.click(clear);
    fireEvent.click(all);
    const confirm = within(
      body().getByRole("group", { name: "Clear these 2 Safety asks?" }),
    );
    expect(
      confirm.getByText(/the calls Safety refused stay refused/),
    ).toBeTruthy();
    fireEvent.click(
      confirm.getByRole("button", { name: "Clear the 2 Safety asks" }),
    );
    await waitFor(() =>
      expect(acts).toEqual([
        { kind: "dismiss", ask: jam.id },
        { kind: "dismiss", ask: jam.id },
        { kind: "dismiss", ask: fig.id },
      ]),
    );
    expect([
      clear.querySelectorAll("svg").length,
      clear.className.split(" ").includes("touch:min-h-11"),
    ]).toEqual([1, true]);
  });

  test("Clear beside the line of the Tendy's own question states its whole message and asks first, then clears it", async () => {
    const acts: Act[] = [];
    const talkRegion = await leftToTheGarden([GO_ON], acts);
    fireEvent.click(
      within(talkRegion).getByRole("button", {
        name: "Clear without answering: Thistle is told you cleared it",
      }),
    );
    const asked = within(
      body().getByRole("group", { name: "Clear Thistle's question?" }),
    );
    expect(acts).toEqual([]);
    fireEvent.click(asked.getByRole("button", { name: "Clear" }));
    await waitFor(() =>
      expect(acts).toEqual([{ kind: "dismiss", ask: GO_ON.id }]),
    );
  });

  test("with only the Tendy's own questions open, the foot offers no press clearing several", async () => {
    const talkRegion = await leftToTheGarden(
      [GO_ON, { ...BRANCH, from: GO_ON.from }],
      [],
    );
    expect([
      within(talkRegion).getAllByRole("button", {
        name: /^Clear without answering/,
      }).length,
      within(talkRegion).queryByRole("button", { name: /^Clear (the|all)/ }),
    ]).toEqual([2, null]);
  });

  test("when the bubble hides its transcript (composer alone), left-to-the-garden ask link lines are omitted too", async () => {
    const data = asking([GO_ON]);
    const client = fakeClient({
      live: [standOf([], [])],
      reachable: true,
      script: {},
      stream: [],
    });
    const clock = manualClock(0);
    const scroll = fakeScroll();
    const stops = stopsOf();
    render(
      <TimersContext.Provider value={clock}>
        <ScrollContext.Provider value={scroll}>
          <VisibilityContext.Provider value={fakeVisibility()}>
            <OnTheMac>
              <Talk
                sighting={null}
                lostKeyboard={false}
                pointing={NOT_POINTING}
                platform="other"
                asked="left to the garden"
                transcript="hidden"
                stops={stops}
                client={client}
                ids={seqIds()}
                data={data}
                tendy={data.tendies.find((each) => each.id === REED)!}
                now={Date.parse("2026-11-11T12:00:00.000Z")}
                viewer={{ timeZone: "UTC", locale: "en-US" }}
                outside={{
                  open: () => {},
                  copy: async () => {},
                  file: async () => ({ kind: "opened" }),
                }}
                leaves={{ random: () => 0, still: () => true }}
                notice={() => {}}
                held={NOTHING_HELD}
                onHeld={() => {}}
                onSettings={() => {}}
                stashAt={NOWHERE}
                outbox={outboxIn(client.call, manualClock(0))}
                readingAt={NOWHERE}
                boxes={NO_BOXES}
                onAct={async () => {}}
                files={pickingNothing}
              />
            </OnTheMac>
          </VisibilityContext.Provider>
        </ScrollContext.Provider>
      </TimersContext.Provider>,
    );
    const talkRegion = await waitFor(() =>
      body().getByRole("region", { name: "Conversation with Thistle" }),
    );
    expect(
      talkRegion.querySelector("[data-conversation-ask-links]"),
    ).toBeNull();
    expect(talkRegion.querySelector("[data-conversation-asks]")).toBeNull();
  });
});

describe("the conversation region", () => {
  test("the conversation's one column is bounded by the room it is given, so a long unbroken line cannot widen the transcript past what is shown", async () => {
    talking({}, REED, asking([]), ROWS);
    const surface = await waitFor(() =>
      body().getByRole("region", { name: "Conversation with Thistle" }),
    );
    expect(surface.className.split(" ")).toContain("grid-cols-[minmax(0,1fr)]");
  });

  test("the column holding the asks and the composer is bounded by the room it is given, so a long unbroken draft cannot push the ask, the field or Send past its edge", async () => {
    talking({}, REED, fixture(), ROWS);
    await waitFor(() =>
      body().getByRole("region", { name: "Conversation with Thistle" }),
    );
    expect(
      document.querySelector("[data-composer-column]")!.className.split(" "),
    ).toContain("grid-cols-[minmax(0,1fr)]");
  });

  test("draws the newest page's person, each stretch of work, mail, agent and note rows in order, above the composer", async () => {
    const { client } = talking({}, REED, fixture(), ROWS);
    const log = await body().findByRole("log", {
      name: "Transcript with Thistle",
    });
    await waitFor(() =>
      expect(log.querySelectorAll("[data-entry-key]").length).toBe(6),
    );
    expect(
      [...log.querySelectorAll("[data-entry-key]")].map(
        (row) => row.textContent,
      ),
    ).toEqual([
      "11:30 AMput jam on the shelf",
      "11:30 AMTended for 1s1 step",
      "11:30 AMMessage fromFernthe shelf is full",
      "11:30 AMTended for 1s1 step · 1 failed",
      "Jam is on the shelf.",
      "Stopped.",
    ]);
    const column = body()
      .getByRole("region", { name: "Conversation with Thistle" })
      .querySelector("[data-composer-column]")!;
    expect(column.querySelector("[data-composer]")).not.toBeNull();
    expect([
      client.follows.length,
      callsOf(client.calls, "tendies.transcript"),
    ]).toEqual([1, 0]);
  });

  test("⏎ says the trimmed words through tendies.say once under a new id, and clears the box", async () => {
    const app = await connected();
    await app.open();
    const field = await typed("  put jam on the shelf  ");
    fireEvent.keyDown(field, { key: "Enter" });
    fireEvent.keyDown(field, { key: "Enter" });
    await waitFor(() => expect(field.value).toBe(""));
    await waitFor(async () =>
      expect(await app.people()).toEqual([
        sentRow("put jam on the shelf", ID_1),
      ]),
    );
    expect(body().queryByText("Waits for the turn to end")).toBeNull();
  });

  const talkScript: Script = {
    "settings.listHere": () => answered([]),
    "overlay.allow": () =>
      answered({
        screen: false,
        accessibility: false,
        microphone: true,
        speech: true,
      }),
    "overlay.listen": () =>
      answered({ kind: "done", done: { listening: true } }),
    "overlay.heard": () =>
      answered({
        kind: "heard",
        lines: [
          {
            kind: "said",
            n: 1,
            said: "Why does this fail?",
            at: "2999-01-01T00:00:00.000Z",
          },
        ],
        started: true,
        ready: true,
        level: 0,
      }),
    "overlay.glance": () =>
      failed(400, "invalid", "The Mac needs Screen Recording."),
    "tendies.say": () => answered({ kind: "done", done: { said: true } }),
  };

  test("Stop while a Talk reply is pending prevents the delayed words from starting a turn", async () => {
    const heard = Promise.withResolvers<void>();
    const { client } = talkingThrough(
      {
        ...talkScript,
        "tendies.stop": () => answered({ kind: "stopped", withdrawn: [] }),
      },
      (call) => async (name, input) => {
        const answer = await call(name, input);
        if (name === "overlay.heard") await heard.promise;
        return answer;
      },
      MOSS,
      fixture(),
      [],
      [],
      NOWHERE,
    );
    fireEvent.click(await body().findByRole("button", { name: "Talk" }));
    await waitFor(() => expect(callsOf(client.calls, "overlay.heard")).toBe(1));
    fireEvent.click(body().getByRole("button", { name: /^Stop Moss/ }));
    await waitFor(() => expect(callsOf(client.calls, "tendies.stop")).toBe(1));
    await act(async () => heard.resolve());
    expect(callsOf(client.calls, "tendies.say")).toBe(0);
    fireEvent.click(await body().findByRole("button", { name: "Talk" }));
    await waitFor(() => expect(callsOf(client.calls, "tendies.say")).toBe(1));
  });

  test("a talk press in Tend's own window sends the sentence alone: Tend is in front there, so the screen is neither read nor asked for, and nothing is said about it", async () => {
    const home = fixture().tendies.find((tendy) => tendy.parent === null)!;
    const { client, notices } = talking(talkScript, home.id, fixture(), []);
    fireEvent.click(await body().findByRole("button", { name: "Talk" }));
    await waitFor(() => expect(callsOf(client.calls, "tendies.say")).toBe(1));
    expect([
      callsOf(client.calls, "overlay.glance"),
      client.calls
        .filter(({ name }) => name === "overlay.allow")
        .map(({ input }) => input),
      notices,
    ]).toEqual([0, [{ senses: [] }], []]);
  });

  test("a talk press that ends because Tend was hidden sends nothing and says so once Tend is back; hiding with no press under way says nothing", async () => {
    const home = fixture().tendies.find((tendy) => tendy.parent === null)!;
    const { client, notices, seen } = talkingThrough(
      {
        "settings.listHere": () => answered([]),
        "overlay.there": () => answered({ there: false }),
        "overlay.allow": () =>
          answered({
            screen: true,
            accessibility: true,
            microphone: true,
            speech: true,
          }),
        "overlay.listen": ({ listening }) =>
          answered({ kind: "done", done: { listening } }),
      },
      (call) => (name, input) =>
        name === "overlay.heard" ? new Promise(() => {}) : call(name, input),
      home.id,
      fixture(),
      [],
      [],
      NOWHERE,
    );
    const talk = await body().findByRole("button", { name: "Talk" });
    act(() => seen.hide());
    act(() => seen.show());
    fireEvent.click(talk);
    await waitFor(() =>
      expect(callsOf(client.calls, "overlay.listen")).toBe(1),
    );
    act(() => seen.hide());
    expect(notices).toEqual([]);
    act(() => seen.show());
    act(() => seen.hide());
    act(() => seen.show());
    expect([notices, callsOf(client.calls, "tendies.say")]).toEqual([
      [
        {
          words: "Tend stopped listening when it was hidden. Nothing was sent.",
          tone: "info",
        },
      ],
      0,
    ]);
  });

  test("cards picked on the board go with the words as their own field, the words left as typed, and the row shows each card the agent was given", async () => {
    const app = await connected();
    const pointing: readonly Pointed[] = [
      {
        tendy: app.tendy,
        about: { kind: "part", name: "Plan", on: { kind: "page" } },
      },
    ];
    await app.open(straight, { cards: pointing, putBack: () => {} });
    const field = await typed("what is this?");
    fireEvent.keyDown(field, { key: "Enter" });
    await waitFor(() => expect(field.value).toBe(""));
    await waitFor(async () =>
      expect(await app.people()).toEqual([
        sentRow("what is this?", ID_1, ["Plan"]),
      ]),
    );
    await waitFor(() =>
      expect(
        document.querySelector('[data-pointed] [aria-label="Plan"]'),
      ).not.toBeNull(),
    );
  });

  test("the box shows each picked card before the send, and its × puts the card back", async () => {
    const pointing: readonly Pointed[] = [
      {
        tendy: REED,
        about: { kind: "part", name: "Plan", on: { kind: "page" } },
      },
      {
        tendy: REED,
        about: { kind: "part", name: "Notes", on: { kind: "page" } },
      },
    ];
    const putBack: number[] = [];
    talkingWith({}, straight, REED, fixture(), [], [], NOWHERE, seqIds(), {
      cards: pointing,
      putBack: (at) => void putBack.push(at),
    });
    await typed("");
    const shown = [
      ...document.querySelectorAll("[data-box-card] [data-file-chip]"),
    ].map((chip) => chip.getAttribute("aria-label"));
    fireEvent.click(body().getByRole("button", { name: "Put back Notes" }));
    expect([shown, putBack]).toEqual([["Plan", "Notes"], [1]]);
  });

  test("a command line goes without the picked cards, so the program still reads it as its command", async () => {
    const app = await connected();
    const pointing: readonly Pointed[] = [
      {
        tendy: app.tendy,
        about: { kind: "part", name: "Plan", on: { kind: "page" } },
      },
    ];
    await app.open(straight, { cards: pointing, putBack: () => {} });
    const field = await typed("/review the branch");
    fireEvent.keyDown(field, { key: "Enter" });
    await waitFor(() => expect(field.value).toBe(""));
    await waitFor(async () =>
      expect(await app.people()).toEqual([sentRow("/review the branch", ID_1)]),
    );
  });

  test("the words stand as the person's own bubble with a clock the moment send is pressed, and the box clears before the call answers", async () => {
    const { client } = talking(
      { "tendies.say": () => answered({ kind: "done", done: { said: true } }) },
      REED,
      fixture(),
      [],
    );
    const field = await typed("put jam on the shelf");
    fireEvent.keyDown(field, { key: "Enter" });
    expect(field.value).toBe("");
    const clock = body().getByRole("status", { name: "Sending" });
    expect(clock.closest("[data-queued]")).toBeNull();
    expect(clock.parentElement!.parentElement!.textContent).toBe(
      "put jam on the shelf",
    );
    expect(body().getAllByText("put jam on the shelf")).toHaveLength(1);
    await waitFor(() =>
      expect(body().queryByRole("status", { name: "Sending" })).toBeNull(),
    );
    expect(body().getByText("put jam on the shelf")).toBeDefined();
    act(() =>
      client.tell({
        kind: "change",
        n: 1,
        change: {
          kind: "row",
          row: {
            n: 0,
            at: "2026-11-11T11:31:00.000Z",
            row: {
              kind: "person",
              words: "put jam on the shelf",
              id: ID_1,
              files: [],
              pointed: [],
              how: { kind: "typed", from: "here" },
            },
          },
        },
      }),
    );
    await waitFor(() =>
      expect(body().getAllByText("put jam on the shelf").length).toBe(1),
    );
    expect(
      body().getByText("put jam on the shelf").closest("[data-entry-key]"),
    ).not.toBeNull();
  });

  test("a send nothing answers is tried again at 1, 2, 4, 8 and 15 s under the same id every time, with the clock and Waiting for the connection under it", async () => {
    const app = await connected();
    const offline = fakeClient({
      reachable: false,
      script: {},
      live: [],
      stream: [],
    });
    const { clock } = await app.open(
      (call) => (name, input) =>
        name === "tendies.say" && clock.now() < 30_000
          ? offline.call(name, input)
          : call(name, input),
    );
    const field = await typed("put jam on the shelf");
    fireEvent.keyDown(field, { key: "Enter" });
    for (const wait of [1_000, 2_000, 4_000, 8_000]) {
      await waitFor(() => expect(clock.pending()).toEqual([wait]));
      expect(body().getByText("Waiting for the connection")).toBeDefined();
      expect(
        body().getByRole("status", { name: "Sending" }).getAttribute("title"),
      ).toBe("Tend is not answering");
      act(() => clock.advance(wait));
    }

    await waitFor(() => expect(clock.pending()).toEqual([15_000]));
    act(() => clock.advance(15_000));
    await waitFor(() =>
      expect(body().queryByText("Waiting for the connection")).toBeNull(),
    );
    await waitFor(async () => expect(await app.people()).toEqual([JAM_ROW]));
    expect(body().queryByText("Not delivered")).toBeNull();
  });

  test("a send Tend never answers is given up after 30 s and tried again under the same id for as long as it takes, and is not offered back, since Tend may have it", async () => {
    const app = await connected();
    const disconnected = fakeClient({
      reachable: true,
      live: [standOf([])],
      script: {},
      stream: [],
    });
    const { clock } = drawTalk(
      {
        ...app.client,
        live: disconnected.live,
        call: (name, input) => {
          if (name !== "tendies.say") return app.client.call(name, input);
          void app.client.call(name, input);
          return new Promise(() => {});
        },
      },
      app.tendy,
      await app.daemon.data(),
      NOWHERE,
      seqIds(),
      NOT_POINTING,
    );
    fireEvent.keyDown(await typed("put jam on the shelf"), { key: "Enter" });
    for (const wait of [1_000, 2_000, 4_000, 8_000, 15_000, 15_000]) {
      await waitFor(() => expect(clock.pending()).toEqual([30_000]));
      act(() => clock.advance(30_000));
      await waitFor(() => expect(clock.pending()).toEqual([wait]));
      expect(body().getByText("Waiting for the connection")).toBeDefined();
      expect(
        body().getByRole("status", { name: "Sending" }).getAttribute("title"),
      ).toBe("Tend did not answer.");
      act(() => clock.advance(wait));
    }
    await waitFor(() => expect(clock.pending()).toEqual([30_000]));
    act(() => clock.advance(30_000));
    await body().findByText("Waiting for the connection");
    expect(body().queryByText("Not delivered")).toBeNull();
    expect(body().getAllByText("put jam on the shelf")).toHaveLength(1);
    expect(await app.people()).toEqual([JAM_ROW]);
    expect(body().queryByRole("button", { name: "Take back" })).toBeNull();
  });

  test("a line whose answer was lost but whose row arrived is delivered, and is not sent again", async () => {
    const app = await connected();
    const { clock } = await app.open((call) => (name, input) => {
      if (name !== "tendies.say" || clock.now() > 0) return call(name, input);
      void call(name, input);
      return new Promise(() => {});
    });
    fireEvent.keyDown(await typed("put jam on the shelf"), { key: "Enter" });

    await waitFor(() => expect(clock.pending()).toEqual([30_000]));
    act(() => clock.advance(30_000));
    await waitFor(() =>
      expect(body().queryByRole("status", { name: "Sending" })).toBeNull(),
    );
    await waitFor(async () => expect(await app.people()).toEqual([JAM_ROW]));
    await waitFor(() =>
      expect(body().getAllByText("put jam on the shelf").length).toBe(1),
    );
    expect(
      body().getByText("put jam on the shelf").closest("[data-entry-key]"),
    ).not.toBeNull();
    expect(body().queryByText("Not delivered")).toBeNull();
    expect(clock.pending()).toEqual([]);
  });

  const keptIn = (kept: Map<string, string>): Place => ({
    read: () => kept.get("sends") ?? null,
    write: (text) => void kept.set("sends", text),
  });

  const hangingSays: Through = (call) => (name, input) =>
    name === "tendies.say" ? new Promise(() => {}) : call(name, input);

  const JAM_ROW = sentRow("put jam on the shelf", ID_1);

  test("an in-flight send reopens unconfirmed and retrying keeps its id until a row arrives", async () => {
    const kept = new Map<string, string>();
    const app = await connected();
    await app.open(hangingSays, NOT_POINTING, keptIn(kept));
    fireEvent.keyDown(await typed("put jam on the shelf"), { key: "Enter" });
    await body().findByRole("status", { name: "Sending" });
    cleanup();
    await app.open(straight, NOT_POINTING, keptIn(kept));
    const failed_ = (
      await body().findByText(/Not delivered|Delivery unconfirmed/)
    ).closest("[data-not-delivered]") as HTMLElement;
    expect(failed_.textContent).toBe(
      "Delivery unconfirmedThe page closed before Tend answered.RetryDelete",
    );
    fireEvent.click(within(failed_).getByRole("button", { name: "Retry" }));
    await waitFor(() =>
      expect(body().queryByText("Delivery unconfirmed")).toBeNull(),
    );
    await waitFor(async () => expect(await app.people()).toEqual([JAM_ROW]));
    await waitFor(() =>
      expect(
        body().getByText("put jam on the shelf").closest("[data-entry-key]"),
      ).not.toBeNull(),
    );
    expect(body().getAllByText("put jam on the shelf").length).toBe(1);
    expect(keptWords(kept)).toEqual([]);
    cleanup();
    talking({}, REED, fixture(), []);
    await box();
    expect(body().queryByText("put jam on the shelf")).toBeNull();
    cleanup();
    await app.open(straight, NOT_POINTING, keptIn(kept));
    await box();
    expect(body().queryByText("Delivery unconfirmed")).toBeNull();
  });

  test("an unreadable reply leaves the send unconfirmed across reload until its matching row arrives", async () => {
    const kept = new Map<string, string>();
    const first = talkingThrough(
      { "tendies.say": () => answered({ kind: "unknown" }) },
      straight,
      REED,
      fixture(),
      [],
      [],
      keptIn(kept),
    );
    fireEvent.keyDown(await typed("put jam on the shelf"), { key: "Enter" });
    expect(
      (await body().findByText(/Not delivered|Delivery unconfirmed/))
        .textContent,
    ).toBe("Delivery unconfirmed");
    await act(async () => first.clock.advance(30_000));
    expect(callsOf(first.client.calls, "tendies.say")).toBe(1);
    expect(body().queryByText("Not delivered")).toBeNull();
    cleanup();
    const back = talkingThrough(
      {},
      straight,
      REED,
      fixture(),
      [],
      [],
      keptIn(kept),
    );
    expect(
      (await body().findByText(/Not delivered|Delivery unconfirmed/))
        .textContent,
    ).toBe("Delivery unconfirmed");
    act(() =>
      back.client.tell({
        kind: "change",
        n: 1,
        change: {
          kind: "row",
          row: { n: 0, at: "2026-11-11T11:31:00.000Z", row: JAM_ROW },
        },
      }),
    );
    await waitFor(() =>
      expect(body().queryByText("Delivery unconfirmed")).toBeNull(),
    );
    expect(back.client.calls.some((c) => c.name === "tendies.say")).toBeFalse();
    expect(keptWords(kept)).toEqual([]);
  });

  test("a kept line whose row already arrived clears by itself after a reload and is not sent again", async () => {
    const kept = new Map<string, string>();
    const app = await connected();
    await app.open(hangingSays, NOT_POINTING, keptIn(kept));
    fireEvent.keyDown(await typed("put jam on the shelf"), { key: "Enter" });
    await body().findByRole("status", { name: "Sending" });
    cleanup();
    await app.client.call("tendies.say", {
      tendy: app.tendy,
      id: ID_1,
      words: "put jam on the shelf",
      goes: "now",
      files: [],
      pointed: [],
    });
    const noResends = withReplies({
      "tendies.say": () => {
        throw new Error(
          "Reload attempted to resend an already delivered message",
        );
      },
    });
    await app.open(noResends, NOT_POINTING, keptIn(kept));
    await waitFor(() =>
      expect(
        body().getByText("put jam on the shelf").closest("[data-entry-key]"),
      ).not.toBeNull(),
    );
    await waitFor(() => expect(body().queryByText("Not delivered")).toBeNull());
    expect(body().getAllByText("put jam on the shelf").length).toBe(1);
    expect(keptWords(kept)).toEqual([]);
  });

  const pageIds = (page: string): Ids => {
    const minted = { current: 0 };
    return {
      mint: () => {
        minted.current += 1;
        return `${page}-${minted.current}`;
      },
    };
  };

  const sharedPlace = (kept: Map<string, string>): Place => ({
    read: () => kept.get("sends") ?? null,
    write: (text) => void kept.set("sends", text),
  });

  const keptWords = (kept: Map<string, string>): readonly string[] =>
    (
      JSON.parse(kept.get("sends") ?? "[]") as readonly {
        readonly words: string;
      }[]
    ).map((one) => one.words);

  const typedIn = async (
    view: ReturnType<typeof render>,
    words: string,
  ): Promise<HTMLTextAreaElement> => {
    const field = (await within(view.container).findByRole("textbox", {
      name: "Message",
    })) as HTMLTextAreaElement;
    fireEvent.change(field, { target: { value: words } });
    return field;
  };

  const REFUSING_SAYS: Script = {
    "tendies.say": () =>
      answered({
        kind: "refused",
        refusal: { kind: { kind: "gone" }, why: "Thistle has ended" },
      }),
  };

  test("two windows on one Tendy keep each other's unlanded lines: the second's save keeps the first's line", async () => {
    const kept = new Map<string, string>();
    const first = talkingWith(
      {},
      hangingSays,
      REED,
      fixture(),
      [],
      [],
      sharedPlace(kept),
      pageIds("a"),
      NOT_POINTING,
    );
    const second = talkingWith(
      {},
      hangingSays,
      REED,
      fixture(),
      [],
      [],
      sharedPlace(kept),
      pageIds("b"),
      NOT_POINTING,
    );
    await within(second.view.container).findByRole("textbox", {
      name: "Message",
    });
    fireEvent.keyDown(await typedIn(first.view, "put jam on the shelf"), {
      key: "Enter",
    });
    await within(first.view.container).findByRole("status", {
      name: "Sending",
    });
    fireEvent.keyDown(await typedIn(second.view, "fetch the bread"), {
      key: "Enter",
    });
    await within(second.view.container).findByRole("status", {
      name: "Sending",
    });
    expect(keptWords(kept)).toEqual([
      "put jam on the shelf",
      "fetch the bread",
    ]);
    cleanup();
    talkingWith(
      {},
      straight,
      REED,
      fixture(),
      [],
      [],
      sharedPlace(kept),
      pageIds("c"),
      NOT_POINTING,
    );
    await waitFor(() =>
      expect(body().getAllByText("Delivery unconfirmed").length).toBe(2),
    );
  });

  test("a line deleted in one window is gone from what is kept and does not come back on a reload of either", async () => {
    const kept = new Map<string, string>();
    const first = talkingWith(
      REFUSING_SAYS,
      straight,
      REED,
      fixture(),
      [],
      [],
      sharedPlace(kept),
      pageIds("a"),
      NOT_POINTING,
    );
    fireEvent.keyDown(await typedIn(first.view, "put jam on the shelf"), {
      key: "Enter",
    });
    await within(first.view.container).findByText("Not delivered");
    const second = talkingWith(
      REFUSING_SAYS,
      straight,
      REED,
      fixture(),
      [],
      [],
      sharedPlace(kept),
      pageIds("b"),
      NOT_POINTING,
    );
    await within(second.view.container).findByText("Not delivered");
    fireEvent.keyDown(await typedIn(second.view, "fetch the bread"), {
      key: "Enter",
    });
    await waitFor(() =>
      expect(
        within(second.view.container).getAllByText("Not delivered").length,
      ).toBe(2),
    );
    const jam = within(first.view.container)
      .getByText("Not delivered")
      .closest("[data-not-delivered]") as HTMLElement;
    fireEvent.click(within(jam).getByRole("button", { name: "Take back" }));
    await waitFor(() =>
      expect(
        within(first.view.container).queryByText("Not delivered"),
      ).toBeNull(),
    );
    expect(keptWords(kept)).toEqual(["fetch the bread"]);
    cleanup();
    talkingWith(
      {},
      straight,
      REED,
      fixture(),
      [],
      [],
      sharedPlace(kept),
      pageIds("c"),
      NOT_POINTING,
    );
    await waitFor(() =>
      expect(body().getAllByText("Not delivered").length).toBe(1),
    );
    expect(body().queryByText("put jam on the shelf")).toBeNull();
  });

  test("a refusal that is not passing stands as Not delivered with why, and is not tried again", async () => {
    const refused = talking(
      {
        "tendies.say": () => failed(400, "invalid", "words must not be empty"),
      },
      REED,
      { ...fixture(), waiting: [] },
      [],
    );
    fireEvent.keyDown(await typed("hello"), { key: "Enter" });
    expect(
      (await body().findByText("Not delivered")).closest(
        "[data-not-delivered]",
      )!.textContent,
    ).toBe("Not deliveredwords must not be emptyRetryTake back");
    expect(refused.clock.pending()).toEqual([]);
  });

  test("the daemon's lost handoff receipt stays unconfirmed without an automatic retry or Take back", async () => {
    const why =
      "The program may have already acted. Check before sending again.";
    const { client, clock } = talking(
      {
        "tendies.say": () =>
          answered({
            kind: "refused",
            refusal: { kind: { kind: "unreachable" }, why },
          }),
      },
      REED,
      fixture(),
      [],
    );
    fireEvent.keyDown(await typed("one change"), { key: "Enter" });
    const row = (await body().findByText(why)).closest(
      "[data-not-delivered]",
    ) as HTMLElement;
    expect(within(row).getByRole("status").textContent).toBe(
      "Delivery unconfirmed",
    );
    expect(within(row).queryByRole("button", { name: "Take back" })).toBeNull();
    expect(within(row).getByRole("button", { name: "Delete" })).toBeTruthy();
    await act(async () => clock.advance(60_000));
    expect(callsOf(client.calls, "tendies.say")).toBe(1);
  });

  test("a refused retry does not rule out delivery on a previous attempt without a reply", async () => {
    const { client, clock } = talking(REFUSING_SAYS, REED, fixture(), []);
    const field = await typed("put jam on the shelf");
    act(() => client.reaches(false));
    fireEvent.keyDown(field, { key: "Enter" });
    await body().findByText("Waiting for the connection");
    act(() => {
      client.reaches(true);
      clock.advance(1_000);
    });
    await body().findByText("Thistle has ended");
    expect(
      body().getByText(/Not delivered|Delivery unconfirmed/).textContent,
    ).toBe("Delivery unconfirmed");
    fireEvent.click(body().getByRole("button", { name: "Retry" }));
    await body().findByText("Thistle has ended");
    expect(
      body().getByText(/Not delivered|Delivery unconfirmed/).textContent,
    ).toBe("Delivery unconfirmed");
    expect(
      client.calls.filter((one) => one.name === "tendies.say"),
    ).toHaveLength(3);
  });

  test("Not delivered stands on the message's own row with why; Retry says it again under the same id and Take back returns its words to the box, and it is kept when the conversation is mounted anew", async () => {
    const app = await connected();
    const kept = new Map<string, string>();
    const { remount } = await app.open(
      withReplies(REFUSING_SAYS),
      NOT_POINTING,
      keptIn(kept),
    );
    const field = await typed("hello");
    fireEvent.click(body().getByRole("button", { name: "Send" }));
    expect(
      (await body().findByText("Not delivered")).closest(
        "[data-not-delivered]",
      )!.textContent,
    ).toBe("Not deliveredThistle has endedRetryTake back");
    expect(field.value).toBe("");
    expect(body().queryByRole("alert")).toBeNull();
    remount();
    expect(await body().findByText("Not delivered")).toBeDefined();
    cleanup();
    await app.open(straight, NOT_POINTING, keptIn(kept));
    fireEvent.click(await body().findByRole("button", { name: "Retry" }));
    await waitFor(() => expect(body().queryByText("Not delivered")).toBeNull());
    await waitFor(async () =>
      expect(await app.people()).toEqual([sentRow("hello", ID_1)]),
    );
    await waitFor(() =>
      expect(
        body().getByText("hello").closest("[data-entry-key]"),
      ).not.toBeNull(),
    );
    cleanup();
    talkingWith(
      REFUSING_SAYS,
      straight,
      REED,
      fixture(),
      [sentRow("hello", ID_1)],
      [],
      NOWHERE,
      pageIds("next"),
      NOT_POINTING,
    );
    fireEvent.keyDown(await typed("goodbye"), { key: "Enter" });
    await body().findByText("Not delivered");
    fireEvent.click(body().getByRole("button", { name: "Take back" }));
    await waitFor(() => expect(body().queryByText("Not delivered")).toBeNull());
    expect((await box()).value).toBe("goodbye");
    expect(body().getByText("hello")).toBeDefined();
  });

  test("a message settles by its id: of two sends with the same words, the row with the first's id settles only the first", async () => {
    const { client } = talking(
      { "tendies.say": () => answered({ kind: "done", done: { said: true } }) },
      REED,
      fixture(),
      [],
    );
    fireEvent.keyDown(await typed("again"), { key: "Enter" });
    fireEvent.keyDown(await typed("again"), { key: "Enter" });
    await waitFor(() =>
      expect(body().queryByRole("status", { name: "Sending" })).toBeNull(),
    );
    expect(body().getAllByText("again")).toHaveLength(2);
    act(() =>
      client.tell({
        kind: "change",
        n: 1,
        change: {
          kind: "row",
          row: {
            n: 0,
            at: "2026-11-11T11:31:00.000Z",
            row: {
              kind: "person",
              words: "again",
              id: ID_1,
              files: [],
              pointed: [],
              how: { kind: "typed", from: "here" },
            },
          },
        },
      }),
    );
    await waitFor(() =>
      expect(document.querySelectorAll("[data-entry-key]").length).toBe(1),
    );
    expect(body().getAllByText("again").length).toBe(2);
    act(() =>
      client.tell({
        kind: "change",
        n: 2,
        change: {
          kind: "row",
          row: {
            n: 1,
            at: "2026-11-11T11:31:00.000Z",
            row: {
              kind: "person",
              words: "again",
              id: ID_2,
              files: [],
              pointed: [],
              how: { kind: "typed", from: "here" },
            },
          },
        },
      }),
    );
    await waitFor(() =>
      expect(document.querySelectorAll("[data-entry-key]").length).toBe(2),
    );
    expect(body().getAllByText("again").length).toBe(2);
  });

  test("what the daemon says is queued shows as a queued row with Waits for the turn to end, Steer now and Take back, until the line brings it as the person's row", async () => {
    const { client } = talking(
      { "tendies.say": () => answered(QUEUED_ANSWER) },
      REED,
      fixture(),
      [{ kind: "agent", words: "working on it", ended: { kind: "whole" } }],
    );
    const field = await typed("and also this");
    fireEvent.keyDown(field, { key: "Enter" });
    await waitFor(() =>
      expect(body().queryByRole("status", { name: "Sending" })).toBeNull(),
    );
    act(() =>
      client.tell({
        kind: "change",
        n: 2,
        change: {
          kind: "queued",
          queued: [
            {
              id: ID_1,
              words: "and also this",
              files: [],
              pointed: [],
              waits: { kind: "queued" },
              from: { kind: "person" },
              about: { kind: "nothing" },
            },
          ],
        },
      }),
    );
    const queued = await body().findByText("Waits for the turn to end");
    expect(queued.closest("[data-queued]")!.textContent).toBe(
      "and also thisWaits for the turn to endSteer nowTake back",
    );
    expect(body().getAllByText("and also this").length).toBe(1);
    expect(body().getByRole("status", { name: "working" })).toBeDefined();
    act(() => {
      client.tell({
        kind: "change",
        n: 3,
        change: { kind: "queued", queued: [] },
      });
      client.tell({
        kind: "change",
        n: 4,
        change: {
          kind: "row",
          row: {
            n: 1,
            at: "2026-11-11T11:31:00.000Z",
            row: {
              kind: "person",
              words: "and also this",
              id: ID_1,
              files: [],
              pointed: [],
              how: { kind: "typed", from: "here" },
            },
          },
        },
      });
    });
    await waitFor(() =>
      expect(body().queryByText("Waits for the turn to end")).toBeNull(),
    );
    expect(
      body().getByText("and also this").closest("[data-queued]"),
    ).toBeNull();
  });

  const FORK_WORDS = "Crocus to start as a fork of Thistle's conversation";
  const HELD_FOR_FORK = {
    kind: "queued",
    condition: { waitsFor: FORK_WORDS, on: { kind: "delivery" } },
  } as const;
  const queuedOne = (
    id: SayId,
    words: string,
    waits: QueuedSay["waits"],
  ): QueuedSay => ({
    id,
    words,
    files: [],
    pointed: [],
    waits,
    from: { kind: "person" },
    about: { kind: "nothing" },
  });
  const rowsQueued = (): readonly (string | null)[] =>
    [...document.querySelectorAll("[data-queued]")].map(
      (row) => row.textContent,
    );

  for (const observed of ["queued", "held", "person", "other ID"] as const) {
    test(`a sleeping retry respects the live send ID after seeing ${observed}`, async () => {
      const attempts: SayId[] = [];
      const { client, clock } = talking(
        {
          "tendies.say": ({ id }) => {
            attempts.push(id);
            return attempts.length === 1
              ? failed(503, "unreachable", "reply lost")
              : answered(QUEUED_ANSWER);
          },
        },
        REED,
        fixture(),
        [],
      );
      const words = "and also this";
      fireEvent.keyDown(await typed(words), { key: "Enter" });
      await body().findByText("Waiting for the connection");
      const id = observed === "other ID" ? ID_2 : ID_1;
      const entry = queuedOne(
        id,
        words,
        observed === "held"
          ? { kind: "held", waitsFor: FORK_WORDS }
          : { kind: "queued" },
      );
      act(() =>
        client.tell({
          kind: "change",
          n: 1,
          change:
            observed === "person"
              ? { kind: "row", row: rowsOf([sentRow(words, id)])[0]! }
              : { kind: "queued", queued: [entry] },
        }),
      );
      if (observed !== "other ID")
        await waitFor(() =>
          expect(body().queryByText("Waiting for the connection")).toBeNull(),
        );
      if (observed !== "person") {
        act(() =>
          client.tell({
            kind: "change",
            n: 2,
            change: { kind: "queued", queued: [] },
          }),
        );
      }
      await act(async () => clock.advance(1_000));
      expect(attempts).toEqual(observed === "other ID" ? [ID_1, ID_1] : [ID_1]);
    });
  }

  test("a sleeping retry respects confirmation observed after the conversation remounts", async () => {
    const { client, clock, remount } = talking(
      { "tendies.say": () => failed(503, "unreachable", "reply lost") },
      REED,
      fixture(),
      [],
    );
    const words = "put jam on the shelf";
    fireEvent.keyDown(await typed(words), { key: "Enter" });
    await body().findByText("Waiting for the connection");
    remount();
    act(() => client.tell(standOf([JAM_ROW])));
    await waitFor(() =>
      expect(body().queryByText("Waiting for the connection")).toBeNull(),
    );
    expect(body().getByText(words).closest("[data-entry-key]")).not.toBeNull();
    await act(async () => clock.advance(1_000));
    expect(callsOf(client.calls, "tendies.say")).toBe(1);
  });

  test("a message the daemon holds for a fork reads the hold's words whole on its queued row and offers no Steer now, whether the answer or the line comes first", async () => {
    const gate: { open: () => void } = { open: () => {} };
    const opened = new Promise<void>((resolve) => (gate.open = resolve));
    const { client } = talkingThrough(
      { "tendies.say": () => answered(HELD_FOR_FORK) },
      (call) => async (name, input) => {
        if (name === "tendies.say") await opened;
        return call(name, input);
      },
      REED,
      fixture(),
      [{ kind: "agent", words: "working on it", ended: { kind: "whole" } }],
      [],
      NOWHERE,
    );
    fireEvent.keyDown(await typed("and also this"), { key: "Enter" });
    act(() =>
      client.tell({
        kind: "change",
        n: 2,
        change: {
          kind: "queued",
          queued: [
            queuedOne(ID_1, "and also this", {
              kind: "held",
              waitsFor: FORK_WORDS,
            }),
          ],
        },
      }),
    );
    await waitFor(() =>
      expect(rowsQueued()).toEqual([
        `and also thisWaits for ${FORK_WORDS}Take back`,
      ]),
    );
    await act(async () => gate.open());
    await waitFor(() =>
      expect(body().queryByRole("status", { name: "Sending" })).toBeNull(),
    );
    expect([
      rowsQueued(),
      body().getAllByText("and also this").length,
      body().queryByRole("button", { name: "Steer now" }),
    ]).toEqual([[`and also thisWaits for ${FORK_WORDS}Take back`], 1, null]);
    act(() =>
      client.tell({
        kind: "change",
        n: 3,
        change: { kind: "queued", queued: [] },
      }),
    );
    await waitFor(() => expect(rowsQueued()).toEqual([]));
  });

  test("two messages held for a fork: once the fork has begun and the first starts a turn, the second reads Waits for the turn to end with Steer now", async () => {
    const held = { kind: "held", waitsFor: FORK_WORDS } as const;
    const { client } = talking(
      {},
      REED,
      fixture(),
      [],
      [
        queuedOne(ID_1, "and also this", held),
        queuedOne(ID_2, "and the honey", held),
      ],
    );
    await waitFor(() =>
      expect(rowsQueued()).toEqual([
        `and also thisWaits for ${FORK_WORDS}Take back`,
        `and the honeyWaits for ${FORK_WORDS}Take back`,
      ]),
    );
    expect(body().queryByRole("button", { name: "Steer now" })).toBeNull();
    act(() =>
      client.tell({
        kind: "change",
        n: 1,
        change: {
          kind: "queued",
          queued: [queuedOne(ID_2, "and the honey", { kind: "queued" })],
        },
      }),
    );
    await waitFor(() =>
      expect(rowsQueued()).toEqual([
        "and the honeyWaits for the turn to endSteer nowTake back",
      ]),
    );
  });

  test("a message held for a fork, on a page mounted afresh as after a reload, still reads the hold's words and has no Steer now", async () => {
    const { remount } = talking(
      {},
      REED,
      fixture(),
      [],
      [
        queuedOne(ID_1, "and also this", {
          kind: "held",
          waitsFor: FORK_WORDS,
        }),
      ],
    );
    await waitFor(() =>
      expect(rowsQueued()).toEqual([
        `and also thisWaits for ${FORK_WORDS}Take back`,
      ]),
    );
    remount();
    await waitFor(() =>
      expect(rowsQueued()).toEqual([
        `and also thisWaits for ${FORK_WORDS}Take back`,
      ]),
    );
    expect(body().queryByRole("button", { name: "Steer now" })).toBeNull();
  });

  test.each([
    ["stopped", "you to resume Reed, which you stopped"],
    ["stopping", "Reed's turn to finish stopping"],
    ["compacting", "Reed to finish compacting its conversation"],
    ["switching", "Reed to finish switching its program"],
  ])(
    "a message held while its Tendy is %s reads the daemon's words and has no Steer now",
    async (_why, waitsFor) => {
      talking(
        {},
        REED,
        fixture(),
        [],
        [queuedOne(ID_1, "and also this", { kind: "held", waitsFor })],
      );
      await waitFor(() =>
        expect(rowsQueued()).toEqual([
          `and also thisWaits for ${waitsFor}Take back`,
        ]),
      );
      expect(body().queryByRole("button", { name: "Steer now" })).toBeNull();
    },
  );

  test("a message of yours sent as a note says it is not read yet, with Take back and no Steer now", async () => {
    talking(
      {},
      REED,
      fixture(),
      [],
      [queuedOne(ID_1, "and also this", { kind: "fyi" })],
    );
    await waitFor(() =>
      expect(rowsQueued()).toEqual(["and also thisNot read yetTake back"]),
    );
    expect(body().queryByRole("button", { name: "Steer now" })).toBeNull();
  });

  test("a queued row the daemon holds is drawn from its line, so it is still there when the page mounts anew; one being steered says Steering… with nothing to press", async () => {
    const queued: readonly QueuedSay[] = [
      {
        id: ID_1,
        words: "and also this",
        files: [],
        pointed: [],
        waits: { kind: "queued" },
        from: { kind: "person" },
        about: { kind: "nothing" },
      },
      {
        id: ID_2,
        words: "and the honey",
        files: [],
        pointed: [],
        waits: { kind: "steering" },
        from: { kind: "person" },
        about: { kind: "nothing" },
      },
    ];
    const { remount } = talking({}, REED, fixture(), [], queued);
    expect(
      (await body().findByText("Waits for the turn to end")).closest(
        "[data-queued]",
      )!.textContent,
    ).toBe("and also thisWaits for the turn to endSteer nowTake back");
    remount();
    expect(
      (await body().findByText("Waits for the turn to end")).closest(
        "[data-queued]",
      )!.textContent,
    ).toBe("and also thisWaits for the turn to endSteer nowTake back");
    const steering = body().getByText("Steering…").closest("[data-queued]")!;
    expect([
      steering.textContent,
      steering.getAttribute("data-queued"),
      steering.querySelectorAll("button").length,
    ]).toEqual(["and the honeySteering…", "steer", 0]);
    expect(
      [...document.querySelectorAll("[data-queued]")].map((row) =>
        row.getAttribute("data-queued"),
      ),
    ).toEqual(["steer", "queue"]);
  });

  test("his message and a Tendy's letter being steered say Steering… in one face with one ellipsis; a waiting message's two presses stand together, apart from its words", async () => {
    const queued: readonly QueuedSay[] = [
      {
        id: ID_1,
        words: "and also this",
        files: [],
        pointed: [],
        waits: { kind: "queued" },
        from: { kind: "person" },
        about: { kind: "nothing" },
      },
      {
        id: ID_2,
        words: "and the honey",
        files: [],
        pointed: [],
        waits: { kind: "steering" },
        from: { kind: "person" },
        about: { kind: "nothing" },
      },
      {
        id: SayId.spelled("mail-1"),
        words: "the shelf is ready",
        files: [],
        pointed: [],
        waits: { kind: "steering" },
        from: { kind: "tendy", tendy: FERN },
        about: { kind: "nothing" },
      },
    ];
    talking({}, REED, fixture(), [], queued);
    const steering = await waitFor(() => {
      const both = body().getAllByText("Steering…");
      expect(both.length).toBe(2);
      return both;
    });
    expect([
      new Set(steering.map((caption) => caption.className)).size,
      steering.some((caption) => caption.className.includes("font-mono")),
    ]).toEqual([1, false]);
    const words = body().getByText("Waits for the turn to end");
    const presses = words.parentElement!.querySelector(
      "[data-queued-presses]",
    ) as HTMLElement;
    expect([
      within(presses)
        .getAllByRole("button")
        .map((press) => press.textContent),
      presses.contains(words),
    ]).toEqual([["Steer now", "Take back"], false]);
  });

  test("Steer now asks the daemon to steer that one message by its id; a refusal is said in its words", async () => {
    const app = await connected();
    await app.pause();
    expect((await app.say("and also this")).kind).toBe("queued");
    await app.open();
    fireEvent.click(await body().findByRole("button", { name: "Steer now" }));
    expect(
      (await body().findByText("Steering…")).closest("[data-queued]")
        ?.textContent,
    ).toBe("and also thisSteering…");
    app.program.carryOn();
    await waitFor(async () =>
      expect((await app.people()).at(-1)).toEqual(
        sentRow("and also this", SayId.spelled("and-also-this")),
      ),
    );
    cleanup();
    const { notices } = talking(
      {
        "tendies.steer": () =>
          answered({
            kind: "refused",
            refusal: {
              kind: { kind: "invalid" },
              why: "This program cannot take a message mid-turn; it goes when the turn ends.",
            },
          }),
      },
      REED,
      fixture(),
      [],
      [
        {
          id: ID_1,
          words: "and also this",
          files: [],
          pointed: [],
          waits: { kind: "queued" },
          from: { kind: "person" },
          about: { kind: "nothing" },
        },
      ],
    );
    fireEvent.click(await body().findByRole("button", { name: "Steer now" }));
    await waitFor(() =>
      expect(notices).toEqual([
        {
          words:
            "This program cannot take a message mid-turn; it goes when the turn ends.",
          tone: "error",
        },
      ]),
    );
  });

  test("a letter in the queue is drawn as a letter from its sender that waits for the turn to end, its Steer now steers it by its id, it has no Take back, and where the program cannot steer it offers no Steer now", async () => {
    const letter: QueuedSay = {
      id: SayId.spelled("mail-1"),
      words: "the shelf is ready",
      files: [],
      pointed: [],
      waits: { kind: "queued" },
      from: { kind: "tendy", tendy: FERN },
      about: { kind: "nothing" },
    };
    const app = await connected();
    await yoloAtHome(app.daemon);
    await app.pause();
    app.program.play([{ kind: "say", text: "Ready" }, { kind: "pause" }]);
    const sender = await start(
      app.daemon,
      app.tendy,
      "builder",
      "help",
      "local",
      PERSON,
    );
    await eventually(
      app.daemons,
      () => transcript(app.daemon, sender),
      (rows) => rows.some((row) => row.kind === "agent"),
    );
    expect(
      (await app.daemon.call("tendies.stop", { tendy: app.tendy }, PERSON))
        .kind,
    ).toBe("stopped");
    expect(
      (
        await callAs(app.daemon, sender, "crew.mail", {
          to: app.tendy,
          body: letter.words,
        })
      ).kind,
    ).toBe("queued");
    app.program.play([{ kind: "pause" }]);
    expect(
      (await app.daemon.call("tendies.continue", { tendy: app.tendy }, PERSON))
        .kind,
    ).toBe("done");
    const name = (await app.daemon.data()).tendies.find(
      (one) => one.id === sender,
    )!.name;
    await app.open();
    const said = (await body().findByText(letter.words)).closest<HTMLElement>(
      "[data-turn='said']",
    )!;
    expect([said.textContent, said.querySelector("[data-queued]")]).toEqual([
      `Message from${name}the shelf is readyWaits for the turn to endSteer now`,
      null,
    ]);
    fireEvent.click(within(said).getByRole("button", { name: "Steer now" }));
    expect(
      (await body().findByText("Steering…")).closest("[data-turn='said']")
        ?.textContent,
    ).toBe(`Message from${name}the shelf is readySteering…`);
    app.program.carryOn();
    await waitFor(async () =>
      expect(
        (await app.rows()).filter(
          (row) => row.kind === "mail" && row.from.kind === "tendy",
        ),
      ).toEqual([
        {
          kind: "mail",
          from: { kind: "tendy", tendy: sender },
          words: letter.words,
          about: { kind: "nothing" },
        },
      ]),
    );
    cleanup();
    talking(hostingScript(HOSTING), REED, fixture(), [], [letter]);
    await waitFor(() =>
      expect(
        (document.querySelector("[data-turn='said']") as HTMLElement | null)
          ?.textContent,
      ).toBe("Message fromFernthe shelf is readyWaits for the turn to end"),
    );
  });

  test("a letter being steered into the run says Steering… once, with nothing to press", async () => {
    const letter: QueuedSay = {
      id: SayId.spelled("mail-1"),
      words: "the shelf is ready",
      files: [],
      pointed: [],
      waits: { kind: "steering" },
      from: { kind: "tendy", tendy: FERN },
      about: { kind: "nothing" },
    };
    talking({}, REED, fixture(), [], [letter]);
    const said = await waitFor(
      () => document.querySelector("[data-turn='said']") as HTMLElement,
    );
    expect([
      said.textContent,
      [...said.querySelectorAll("button")].map((press) =>
        press.getAttribute("aria-label"),
      ),
    ]).toEqual([
      "Message fromFernthe shelf is readySteering…",
      ["Open Fern's garden"],
    ]);
  });

  test("Take back withdraws one queued message by its id: into an empty box, or into a Taken back line over words already typed, which Restore puts above them", async () => {
    const app = await connected();
    await app.pause();
    expect((await app.say("and also this")).kind).toBe("queued");
    const { notices } = await app.open();
    fireEvent.click(await body().findByRole("button", { name: "Take back" }));
    await waitFor(async () =>
      expect((await box()).value).toBe("and also this"),
    );
    await waitFor(() =>
      expect(body().queryByRole("button", { name: "Take back" })).toBeNull(),
    );
    expect((await act(async () => app.say("and the pears"))).kind).toBe(
      "queued",
    );
    expect(document.querySelector("[data-taken-back]")).toBeNull();
    const field = await typed("one more thing");
    fireEvent.click(await body().findByRole("button", { name: "Take back" }));
    const line = await takenBack();
    expect([line.textContent, field.value]).toEqual([
      "Taken back: “and the pears”Restore",
      "one more thing",
    ]);
    fireEvent.click(within(line).getByRole("button", { name: "Restore" }));
    expect(field.value).toBe("and the pears\n\none more thing");
    expect(document.querySelector("[data-taken-back]")).toBeNull();
    expect(notices).toEqual([]);
    cleanup();
    const gone = talking(
      {
        "tendies.withdraw": () =>
          answered({
            kind: "refused",
            refusal: {
              kind: { kind: "invalid" },
              why: "That message is no longer queued; it may have been sent already.",
            },
          }),
      },
      REED,
      fixture(),
      [],
      [
        {
          id: ID_2,
          words: "x",
          files: [],
          pointed: [],
          waits: { kind: "queued" },
          from: { kind: "person" },
          about: { kind: "nothing" },
        },
      ],
    );
    fireEvent.click(await body().findByRole("button", { name: "Take back" }));
    await waitFor(() =>
      expect(gone.notices).toEqual([
        {
          words:
            "That message is no longer queued; it may have been sent already.",
          tone: "error",
        },
      ]),
    );
  });

  test("words whose say waits for a link leave the box, wait on their own row for that link, are not said again, and do not show the Tendy as working", async () => {
    const quiet: Data = { ...fixture(), waiting: [] };
    const { show } = talking(
      { "tendies.say": () => waiting("call-1", "devbox") },
      REED,
      quiet,
      [],
    );
    const field = await typed("and also this");
    fireEvent.keyDown(field, { key: "Enter" });
    expect(field.value).toBe("");
    const caption = await body().findByText("Waits for the link to devbox");
    expect(caption.closest("[data-queued]")!.textContent).toBe(
      "and also thisWaits for the link to devbox",
    );
    expect(body().queryByRole("alert")).toBeNull();
    expect(body().queryByRole("status", { name: "working" })).toBeNull();
    fireEvent.keyDown(field, { key: "Enter" });
    fireEvent.keyDown(field, { key: "Escape" });
    expect(body().queryByRole("button", { name: /^Stop / })).toBeNull();
    show(fixture());
    expect(body().getByText("Waits for the link to devbox")).toBeDefined();
    expect(document.querySelector("[data-waiting-says]")).toBeNull();
    expect(body().getAllByText("and also this")).toHaveLength(1);
    show({ ...fixture(), waiting: [] });
    await waitFor(() =>
      expect(body().queryByText("Waits for the link to devbox")).toBeNull(),
    );
    expect(body().getByText("and also this")).toBeDefined();
  });

  test("words that wait for a machine whose daemon is starting say so, on their own row and counted after a reload, until it has started; its links are read only while they wait", async () => {
    const data = fixture();
    let start: MachineLink["start"] = { kind: "starting" };
    const devbox = (): MachineLink => ({
      machine: "devbox",
      host: "devbox-host",
      link: { kind: "connected" },
      seen: null,
      build: null,
      start,
      ownHandOff: { kind: "clear" },
    });
    const { client, clock, show } = talking(
      {
        "tendies.say": () => waiting("call-1", "devbox"),
        "machines.links": () => answered([devbox()]),
      },
      REED,
      { ...data, waiting: [] },
      [],
    );
    const asked = (): number =>
      client.calls.filter((one) => one.name === "machines.links").length;
    const field = await typed("and also this");
    const before = asked();
    fireEvent.keyDown(field, { key: "Enter" });
    await body().findByText("Waits for the link to devbox");
    const say = data.waiting[0]!;
    await act(async () =>
      show({ ...data, waiting: [say, { ...say, id: "call-8" }] }),
    );
    await body().findByText("Waiting for devbox to start");
    expect(document.querySelector("[data-waiting-says]")!.textContent).toBe(
      "1 message waits for devbox to start.",
    );
    start = { kind: "steady" };
    await act(async () => clock.advance(LINKS_EVERY_MS));
    await body().findByText("Waits for the link to devbox");
    await act(async () => show({ ...data, waiting: [] }));
    const after = asked();
    await act(async () => clock.advance(5 * LINKS_EVERY_MS));
    expect([before, asked() - after]).toEqual([0, 0]);
  });

  for (const status of ["Not delivered", "Delivery unconfirmed"] as const)
    test(`a linked refusal after ${status === "Not delivered" ? "one attempt" : "an unanswered attempt"} shows ${status}`, async () => {
      const { show, client, clock } = talking(
        { "tendies.say": () => waiting("call-1", "devbox") },
        REED,
        fixture(),
        [],
      );
      const field = await typed("and also this");
      if (status === "Delivery unconfirmed") act(() => client.reaches(false));
      fireEvent.keyDown(field, { key: "Enter" });
      if (status === "Delivery unconfirmed") {
        await body().findByText("Waiting for the connection");
        act(() => {
          client.reaches(true);
          clock.advance(1_000);
        });
      }
      await body().findByText("Waits for the link to devbox");
      const data = fixture();
      show({
        ...data,
        waiting: data.waiting.map((call) =>
          call.id === "call-1"
            ? {
                ...call,
                refused: {
                  kind: { kind: "gone" },
                  why: "Thistle has ended on devbox",
                },
              }
            : call,
        ),
      });
      expect(
        (await body().findByText(/Not delivered|Delivery unconfirmed/)).closest(
          "[data-not-delivered]",
        )!.textContent,
      ).toBe(
        `${status}Thistle has ended on devboxRetry${status === "Not delivered" ? "Take back" : "Delete"}`,
      );
      expect(document.querySelector("[data-waiting-says]")).toBeNull();
    });

  test("says that wait with no words held for them, as after a reload, are counted with the link they wait for, without the words", async () => {
    const data = fixture();
    const say = data.waiting[0]!;
    const { show } = talking({}, REED, data, []);
    await box();
    expect(document.querySelector("[data-waiting-says]")!.textContent).toBe(
      "1 message waits for the link to devbox.",
    );
    expect(body().queryByText("Waits for the turn to end")).toBeNull();
    expect(body().queryByRole("status", { name: "working" })).toBeNull();
    await act(async () =>
      show({ ...data, waiting: [...data.waiting, { ...say, id: "call-8" }] }),
    );
    expect(document.querySelector("[data-waiting-says]")!.textContent).toBe(
      "2 messages wait for the link to devbox.",
    );
    await act(async () => show({ ...data, waiting: [] }));
    expect(document.querySelector("[data-waiting-says]")).toBeNull();
  });

  test("while the Tendy works the leaf says so; Attach opens the picker and, with nothing picked, says nothing", async () => {
    const { notices } = talking(
      { ...hostingScript(HOSTING) },
      MOSS,
      fixture(),
      [],
    );
    await box();
    expect(body().getByRole("status", { name: "working" })).toBeDefined();
    expect(body().getByRole("button", { name: /^Stop .+$/ })).toBeDefined();
    fireEvent.click(body().getByRole("button", { name: "Attach a file" }));
    await act(async () => {});
    expect(notices).toEqual([]);
  });

  test("while the program compacts the leaf reads Compacting…, standing still, and says so to a reader", async () => {
    talking(
      { ...hostingScript(HOSTING) },
      MOSS,
      resting(fixture(), MOSS, {
        kind: "working",
        verb: "compacting",
        silentFor: null,
      }),
      [],
    );
    await box();
    expect([
      body().getByRole("status", { name: "compacting" }).textContent,
      body().queryByRole("status", { name: "working" }),
    ]).toEqual(["Compacting…", null]);
  });

  const printedLine = (
    vineSays: "aria-label" | "data-vine",
  ): readonly (readonly (string | null)[])[] => {
    const printed = document.querySelector("[data-print-line]")!;
    return [
      [...printed.querySelectorAll("[data-fact]")].map(
        (one) => one.textContent,
      ),
      [...printed.querySelectorAll("[data-vine]")].map((one) =>
        one.getAttribute(vineSays),
      ),
    ];
  };

  test("the line under the box prints the facts and vines for the context and the subscription's reported limits the Tendy's hosting carries, without the cost, read again each time the data moves, with the reset on the viewer's clock, and drops the usage vine once nothing is reported", async () => {
    const facts = [
      {
        id: "context",
        label: "context",
        value: "12k / 200k (6%)",
        gauge: { used: 12_000, size: 200_000, percent: 6 },
      },
      { id: "cost", label: "cost", value: "$0.04", gauge: null },
    ];
    const hosted: { current: TendyHosting } = {
      current: {
        ...HOSTING,
        facts,
        usage: [
          {
            window: "seven_day",
            utilization: 0.82,
            resets: "2026-11-11T13:20:00.000Z",
          },
        ],
      },
    };
    const { show } = talking(
      { "tendies.hosting": () => answered(hosted.current) },
      MOSS,
      fixture(),
      [],
    );
    await box();
    const line = () => printedLine("aria-label");
    await waitFor(() =>
      expect(line()).toEqual([
        [],
        [
          "Context 6%, 12k of 200k tokens.",
          "Claude Code: Weekly limit 18% left, resets 1:20 PM.",
        ],
      ]),
    );
    hosted.current = HOSTING;
    show({ ...fixture() });
    await waitFor(() => expect(line()).toEqual([[], []]));
  });

  test("a route on a key or on Pi keeps its cost on the line and draws no subscription vine", async () => {
    const facts = [{ id: "cost", label: "cost", value: "$0.04", gauge: null }];
    const hosted: { current: TendyHosting } = {
      current: {
        ...HOSTING,
        facts,
        runsOn: {
          ...HOSTING.runsOn!,
          credential: { kind: "tag", name: "work" },
        },
      },
    };
    const { show } = talking(
      { "tendies.hosting": () => answered(hosted.current) },
      MOSS,
      fixture(),
      [],
    );
    await box();
    const line = () => printedLine("data-vine");
    await waitFor(() => expect(line()).toEqual([["$0.04"], []]));
    hosted.current = {
      ...HOSTING,
      facts,
      runsOn: {
        program: ProgramName.spelled("work-pi"),
        credential: null,
        model: "moonshot/Kimi K3",
        modelShown: "Kimi K3",
        effort: null,
      },
      programs: [
        ...HOSTING.programs,
        { name: ProgramName.spelled("work-pi"), kind: "pi", shown: "Pi" },
      ],
    };
    show({ ...fixture() });
    await waitFor(() => expect(line()).toEqual([["$0.04"], []]));
  });

  test("Escape with a vine's card open closes the card and leaves the turn running; the next Escape stops it", async () => {
    talking(
      {
        ...hostingScript({
          ...HOSTING,
          usage: [
            {
              window: "seven_day",
              utilization: 0.82,
              resets: "2026-11-11T13:20:00.000Z",
            },
          ],
        }),
        "tendies.stop": () =>
          answered({
            kind: "stopped",
            withdrawn: [{ words: "returned", files: [] }],
          }),
      },
      MOSS,
      fixture(),
      [],
    );
    const field = await box();
    const vine = await waitFor(() =>
      document.querySelector<HTMLElement>("[data-print-line] [data-vine]")!,
    );
    await act(async () => fireEvent.click(vine));
    const opened = document.querySelector("[data-vine-card]") !== null;
    await act(async () => fireEvent.keyDown(field, { key: "Escape" }));
    const afterFirst = [
      document.querySelector("[data-vine-card]") !== null,
      field.value,
      body()
        .getByRole("button", { name: "Stop Moss" })
        .getAttribute("aria-disabled"),
    ];
    await act(async () => fireEvent.keyDown(field, { key: "Escape" }));
    expect([opened, afterFirst, field.value]).toEqual([
      true,
      [false, "", "false"],
      "returned",
    ]);
  });

  test("the route press names the program, model and effort the Tendy runs on, read from its hosting each time the data moves", async () => {
    const hosted: { current: TendyHosting } = { current: HOSTING };
    const { show } = talking(
      { "tendies.hosting": () => answered(hosted.current) },
      REED,
      fixture(),
      [],
    );
    expect(
      await body().findByRole("button", {
        name: "Choose the program and model. Runs on Claude Code · Claude Opus 5 · high.",
      }),
    ).toBeDefined();
    hosted.current = {
      ...HOSTING,
      runsOn: {
        program: ProgramName.spelled("work-pi"),
        credential: null,
        model: "moonshot/Kimi K3",
        modelShown: "Kimi K3",
        effort: null,
      },
      programs: [
        ...HOSTING.programs,
        { name: ProgramName.spelled("work-pi"), kind: "pi", shown: "Pi" },
      ],
    };
    show(fixture());
    expect(
      await body().findByRole("button", {
        name: "Choose the program and model. Runs on Pi · Kimi K3.",
      }),
    ).toBeDefined();
    hosted.current = {
      ...HOSTING,
      runsOn: {
        program: ProgramName.spelled("claude-code"),
        credential: null,
        model: null,
        modelShown: null,
        effort: null,
      },
    };
    show(fixture());
    expect(
      await body().findByRole("button", {
        name: "Choose the program and model. Runs on Claude Code · Auto.",
      }),
    ).toBeDefined();
    hosted.current = {
      ...hosted.current,
      facts: [
        { id: "model", label: "model", value: "claude-opus-9", gauge: null },
        { id: "cost", label: "cost", value: "$0.04", gauge: null },
      ],
    };
    show(fixture());
    expect(
      (
        await body().findByRole("button", {
          name: "Choose the program and model. Runs on Claude Code · claude-opus-9 (auto).",
        })
      ).querySelector("[data-route-model]")?.textContent,
    ).toBe("claude-opus-9");
    hosted.current = { ...HOSTING, runsOn: null };
    show(fixture());
    expect(
      await body().findByRole("button", {
        name: "Choose the program and model.",
      }),
    ).toBeDefined();
  });

  test("after a move the press draws the model the next message runs on, read from the hosting the move changed", async () => {
    const hosted: { current: TendyHosting } = { current: HOSTING };
    const { show } = talking(
      { "tendies.hosting": () => answered(hosted.current) },
      REED,
      fixture(),
      [],
    );
    const drawn = (press: HTMLElement): readonly (string | null)[] => [
      press.querySelector("[data-route-model]")?.textContent ?? null,
      press.querySelector("[data-route-effort]")?.textContent ?? null,
    ];
    expect(
      drawn(
        await body().findByRole("button", {
          name: "Choose the program and model. Runs on Claude Code · Claude Opus 5 · high.",
        }),
      ),
    ).toEqual(["Claude Opus 5", "high"]);
    hosted.current = {
      ...HOSTING,
      runsOn: {
        program: ProgramName.spelled("work-pi"),
        credential: null,
        model: "moonshot/Kimi K3",
        modelShown: "Kimi K3",
        effort: null,
      },
      programs: [
        ...HOSTING.programs,
        { name: ProgramName.spelled("work-pi"), kind: "pi", shown: "Pi" },
      ],
    };
    show(fixture());
    expect(
      drawn(
        await body().findByRole("button", {
          name: "Choose the program and model. Runs on Pi · Kimi K3.",
        }),
      ),
    ).toEqual(["Kimi K3", null]);
  });

  test("a hosting that was never read says under the press that the program could not be read, and why, and says nothing else", async () => {
    const { notices } = talking(
      { "tendies.hosting": () => failed(410, "gone", "Thistle has ended") },
      REED,
      fixture(),
      [],
    );
    const press = await body().findByRole("button", {
      name: "Choose the program and model. Runs on an unknown program.",
    });
    expect([
      press.getAttribute("aria-label"),
      press.getAttribute("title"),
    ]).toEqual([
      "Choose the program and model. Runs on an unknown program.",
      null,
    ]);
    expect(document.querySelector("[data-route-unread]")?.textContent).toBe(
      "The program could not be read: Thistle has ended.",
    );
    expect(body().queryByRole("alert")).toBeNull();
    expect(notices).toEqual([]);
  });

  test("while the first read of the hosting has not answered, the route press says it is reading, not Choose a program", async () => {
    talkingThrough(
      {},
      (call) => (name, input) =>
        name === "tendies.hosting" ? new Promise(() => {}) : call(name, input),
      REED,
      fixture(),
      [],
      [],
      NOWHERE,
    );
    const press = await body().findByRole("button", {
      name: "Choose the program and model. Reading the program…",
    });
    expect(press.getAttribute("aria-label")).toBe(
      "Choose the program and model. Reading the program…",
    );
    expect(
      body().queryByRole("button", { name: "Choose the program and model." }),
    ).toBeNull();
  });

  test("a read that fails after a good one keeps the program it read and says under the press that it was not read again, and why", async () => {
    const reading: { current: "answers" | "unreachable" } = {
      current: "answers",
    };
    const { show } = talking(
      {
        "tendies.hosting": () =>
          reading.current === "answers"
            ? answered({
                ...HOSTING,
                runsOn: {
                  program: ProgramName.spelled("pi-stand-in"),
                  credential: null,
                  model: null,
                  effort: null,
                },
              })
            : failed(503, "unreachable", "Tend is not answering"),
      },
      REED,
      fixture(),
      [],
    );
    const press = await body().findByRole("button", {
      name: "Choose the program and model. Runs on pi-stand-in · Auto.",
    });
    expect(press.getAttribute("title")).toBeNull();
    reading.current = "unreachable";
    show(fixture());
    await waitFor(() =>
      expect(document.querySelector("[data-route-unread]")?.textContent).toBe(
        "The program was not read again: Tend is not answering.",
      ),
    );
    expect([
      press.getAttribute("aria-label"),
      press.getAttribute("title"),
    ]).toEqual([
      "Choose the program and model. Runs on pi-stand-in · Auto.",
      null,
    ]);
  });

  test("two reads that answer out of order leave the press on the newer one", async () => {
    const answers: ((hosting: TendyHosting) => void)[] = [];
    const { show } = talkingThrough(
      {},
      (call) => (name, input) =>
        name === "tendies.hosting"
          ? (new Promise((resolve) => answers.push(resolve)) as ReturnType<
              typeof call
            >)
          : call(name, input),
      REED,
      fixture(),
      [],
      [],
      NOWHERE,
    );
    await waitFor(() => expect(answers.length).toBe(1));
    show(fixture());
    await waitFor(() => expect(answers.length).toBe(2));
    await act(async () =>
      answers[1]!({
        ...HOSTING,
        runsOn: {
          program: ProgramName.spelled("work-pi"),
          credential: null,
          model: "moonshot/Kimi K3",
          modelShown: "Kimi K3",
          effort: null,
        },
        programs: [
          ...HOSTING.programs,
          { name: ProgramName.spelled("work-pi"), kind: "pi", shown: "Pi" },
        ],
      }),
    );
    expect(
      await body().findByRole("button", {
        name: "Choose the program and model. Runs on Pi · Kimi K3.",
      }),
    ).toBeDefined();
    await act(async () =>
      answers[0]!({
        ...HOSTING,
        runsOn: {
          program: ProgramName.spelled("claude-code"),
          credential: null,
          model: null,
          modelShown: null,
          effort: null,
        },
      }),
    );
    expect(
      body().getByRole("button", {
        name: "Choose the program and model. Runs on Pi · Kimi K3.",
      }),
    ).toBeDefined();
  });

  const OPUS = {
    id: ModelId.spelled("opus-x"),
    name: "Opus X",
    efforts: [Effort.spelled("low"), Effort.spelled("high")],
    defaultEffort: null,
    preferred: true,
    ...UNSAID,
  };

  const PICKS: Pickable = {
    entries: [
      {
        name: ProgramName.spelled("claude-code"),
        kind: "claude-code",
        shown: "Claude Code",
        on: true,
        models: {
          listed: {
            models: [
              { ...OPUS, id: ModelId.spelled("haiku-x"), name: "Haiku X" },
              OPUS,
            ],
            at: "2026-11-18T09:00:00.000Z",
          },
          failed: null,
        },
        accounts: [],
      },
    ],
    ladders: [LadderName.spelled("us-only"), LadderName.spelled("default")],
    maps: [],
    banned: [],
  };

  const picking = (hosted: TendyHosting): Script => ({
    ...hostingScript(hosted),
    "tendies.picks": () => answered(PICKS),
  });
  const offeredModels = withReplies({ "tendies.picks": () => answered(PICKS) });

  const picker = async () => {
    fireEvent.click(
      await body().findByRole("button", {
        name: /^Choose the program and model\./,
      }),
    );
    return within(await body().findByRole("dialog", { name: /runs on$/ }));
  };

  const follow = async (
    open: Awaited<ReturnType<typeof picker>>,
    press: string,
  ): Promise<void> => {
    fireEvent.click(await open.findByRole("option", { name: "Fallbacks" }));
    fireEvent.click(open.getByRole("option", { name: press }));
  };

  test("a pending pre-save read cannot replace a committed order after reopening", async () => {
    const previous = {
      accounts: [{ program: "claude-code", credential: { kind: "own" } }],
      models: [
        { model: "opus-x", effort: "high" },
        { model: "haiku-x", effort: null },
      ],
    };
    const changed = { ...previous, models: [...previous.models].reverse() };
    let saved = false;
    let reopening = false;
    let reads = 0;
    const stale = Promise.withResolvers<void>();
    const later = Promise.withResolvers<void>();
    talkingThrough(
      {
        ...hostingScript(HOSTING),
        "tendy.options": () =>
          answered({
            kind: "done",
            done: {
              options: {
                catalog: PICKS,
                order: saved ? changed : previous,
                inherited: previous,
                current: HOSTING.runsOn,
                available: [],
                next: null,
                issue: null,
                temporary: false,
                custom: saved,
                machine: "local",
              },
            },
          }),
        "tendy.pick": () => {
          saved = true;
          return answered({ kind: "done", done: { changed: true } });
        },
      },
      (call) => async (name, input) => {
        const first = call(name, input);
        if (name === "tendy.options") {
          reads++;
          if (reads === 2) await stale.promise;
          if (reopening) await later.promise;
        }
        return first;
      },
      REED,
      fixture(),
      [],
      [],
      NOWHERE,
    );
    await act(async () => {});
    const dlg = await picker();
    const press = (name: string) =>
      act(async () => void fireEvent.click(dlg.getByRole("button", { name })));
    expect(reads).toBe(2);
    await press("Try next");
    await press("Move model 2 up");
    await press("Save");
    expect(saved).toBe(true);
    await act(async () => stale.resolve());
    reopening = true;
    const again = await picker();
    const label = again.getByRole("button", { name: "Model" }).textContent;
    await act(async () => later.resolve());
    expect(label).toContain("Haiku X");
  });
  test("the model picker searches across programs, keeps the inherited account order and submits one tendy.pick", async () => {
    const writes: unknown[] = [];
    const order = {
      accounts: [{ program: "claude-code", credential: { kind: "own" } }],
      models: [],
    };
    talking(
      {
        ...hostingScript(HOSTING),
        "tendy.options": () =>
          answered({
            kind: "done",
            done: {
              options: {
                catalog: PICKS,
                available: [],
                order,
                inherited: order,
                current: null,
                custom: false,
                temporary: false,
                issue: null,
                next: null,
                machine: "local",
              },
            },
          }),
        "tendy.pick": (input) => {
          writes.push(input);
          return answered({ kind: "done", done: { changed: true } });
        },
      },
      REED,
      fixture(),
      [],
    );
    const opened = await picker();
    fireEvent.click(await opened.findByRole("button", { name: "Model" }));
    fireEvent.click(opened.getByRole("button", { name: /^Opus X/ }));
    fireEvent.click(opened.getByRole("button", { name: "high" }));
    expect(writes).toEqual([]);
    fireEvent.click(opened.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]).toMatchObject({
      change: {
        kind: "order",
        accounts: null,
        models: [{ model: "opus-x", effort: "high" }],
      },
    });
  });

  test("the running fallback and its program list show the model reported to the composer", async () => {
    const route = {
      program: ProgramName.spelled("claude-code"),
      credential: { kind: "own" } as const,
      model: null,
      modelShown: null,
      effort: null,
    };
    talking(
      picking({
        ...HOSTING,
        runsOn: route,
        facts: [
          { id: "model", label: "model", value: "claude-opus-9", gauge: null },
        ],
        steps: [
          { ...route, state: "now", frees: null },
          {
            ...route,
            credential: { kind: "home", name: "second" },
            state: "free",
            frees: null,
          },
        ],
      }),
      REED,
      fixture(),
      [],
    );
    const open = await picker();
    const active = await open.findByRole("option", {
      name: /claude-opus-9 .*Runs now/,
    });
    expect(active.textContent).toContain("claude-opus-9");
    expect(active.querySelector(".truncate")).toBeNull();
    expect(
      open.getByRole("option", { name: /Switch to .*second/ }).textContent,
    ).not.toContain("claude-opus-9");
    fireEvent.click(open.getByRole("option", { name: "Claude Code" }));
    expect(
      open
        .getByRole("option", { name: "claude-opus-9 (auto)" })
        .hasAttribute("data-chosen"),
    ).toBe(true);
  });

  test("the route press opens the picker on what the Tendy may pick; a level picked pins that route through tendies.pin and the press names it", async () => {
    const app = await connected();
    await app.open(offeredModels);
    const open = await picker();
    expect(
      (await open.findByRole("option", { name: "Fallbacks" })).getAttribute(
        "data-chosen",
      ),
    ).toBe("");
    fireEvent.click(open.getByRole("option", { name: "Claude Code" }));
    fireEvent.click(open.getByRole("option", { name: "Opus X" }));
    fireEvent.click(open.getByRole("option", { name: "low" }));
    expect(
      await body().findByRole("button", {
        name: "Choose the program and model. Runs on Claude Code · the machine's own sign-in · opus-x · low.",
      }),
    ).toBeDefined();
    expect(body().queryByRole("dialog", { name: /runs on$/ })).toBeNull();
    expect(
      (await app.daemon.call("tendies.hosting", { tendy: app.tendy }, PERSON))
        .pinned,
    ).toEqual({
      kind: "route",
      route: {
        program: ProgramName.spelled("claude-code"),
        credential: { kind: "own" },
        model: OPUS.id,
        effort: Effort.spelled("low"),
      },
    });
  });

  test("the model name is ready from the picker without waiting on the separate hosting read", async () => {
    const order = { accounts: [], models: [] };
    talkingThrough(
      {
        "tendy.options": () =>
          answered({
            kind: "done",
            done: {
              options: {
                catalog: PICKS,
                order,
                inherited: order,
                current: HOSTING.runsOn,
                available: [],
                next: null,
                issue: null,
                temporary: false,
                custom: false,
                machine: "local",
              },
            },
          }),
      },
      (call) => (name, input) =>
        name === "tendies.hosting" ? new Promise(() => {}) : call(name, input),
      REED,
      fixture(),
      [],
      [],
      NOWHERE,
    );
    await act(async () => {});
    expect(
      body()
        .getByRole("button", { name: /Choose the program and model/ })
        .getAttribute("aria-label"),
    ).toContain("Claude Opus 5");
  });

  test("returning to the same conversation keeps the model label while devbox refreshes it", async () => {
    const refresh = Promise.withResolvers<void>();
    let again = false;
    const { remount } = talkingThrough(
      picking(HOSTING),
      (call) => async (name, input) => {
        if (name === "tendies.hosting" && again) await refresh.promise;
        return call(name, input);
      },
      REED,
      fixture(),
      [],
      [],
      NOWHERE,
    );
    const press = await body().findByRole("button", {
      name: /Choose the program and model.*Claude Opus/,
    });
    const label = press.getAttribute("aria-label");
    again = true;
    remount();
    const returned = body()
      .getByRole("button", { name: /Choose the program and model/ })
      .getAttribute("aria-label");
    refresh.resolve();
    expect(returned).toBe(label);
  });

  for (const reopen of ["the picker", "the conversation"] as const) {
    test(`reopening ${reopen} draws the last list immediately and replaces it when the refresh lands`, async () => {
      const refresh = Promise.withResolvers<void>();
      const updated = withReplies({
        "tendies.picks": () => answered({ ...PICKS, entries: [] }),
      });
      let refreshing = false;
      const { remount } = talkingThrough(
        picking(HOSTING),
        (call) => async (name, input) => {
          if (name !== "tendies.picks" || !refreshing) return call(name, input);
          await refresh.promise;
          return updated(call)(name, input);
        },
        REED,
        fixture(),
        [],
        [],
        NOWHERE,
      );
      const first = await picker();
      await first.findByRole("option", { name: "Claude Code" });
      fireEvent.keyDown(
        body().getByRole("dialog", { name: "What Thistle runs on" }),
        { key: "Escape" },
      );
      await waitFor(() =>
        expect(
          body().queryByRole("dialog", { name: "What Thistle runs on" }),
        ).toBeNull(),
      );
      refreshing = true;
      if (reopen === "the conversation") remount();
      const again = await picker();
      expect(again.getByRole("option", { name: "Claude Code" })).toBeDefined();
      refresh.resolve();
      await again.findByRole("button", { name: "Open the garden's settings" });
      expect(again.queryByRole("option", { name: "Claude Code" })).toBeNull();
    });
  }

  test("the picker joins the conversation's pending read even when opened twice", async () => {
    const ready = Promise.withResolvers<void>();
    let reads = 0;
    talkingThrough(
      picking(HOSTING),
      (call) => async (name, input) => {
        if (name === "tendies.picks") {
          reads++;
          await ready.promise;
        }
        return call(name, input);
      },
      REED,
      fixture(),
      [],
      [],
      NOWHERE,
    );
    const press = await body().findByRole("button", {
      name: /^Choose the program and model\./,
    });
    expect(reads).toBe(1);
    fireEvent.click(press);
    fireEvent.click(press);
    fireEvent.click(press);
    const open = within(
      body().getByRole("dialog", { name: "What Thistle runs on" }),
    );
    ready.resolve();
    await open.findByRole("option", { name: "Claude Code" });
    expect(reads).toBe(1);
  });

  test("a model picked is recorded as recent through models.recent, beside the pin; the recents are read when the picker opens", async () => {
    const app = await connected();
    await app.open(offeredModels);
    const models = async () => {
      const open = await picker();
      fireEvent.click(await open.findByRole("option", { name: "Claude Code" }));
      return open;
    };
    const order = (open: Awaited<ReturnType<typeof models>>) =>
      open
        .getAllByRole("option", { name: /^(Opus|Haiku) X$/ })
        .map((option) => option.getAttribute("aria-label"));
    const open = await models();
    expect(order(open)).toEqual(["Haiku X", "Opus X"]);
    fireEvent.click(open.getByRole("option", { name: "Opus X" }));
    fireEvent.click(open.getByRole("option", { name: "low" }));
    await waitFor(async () =>
      expect(await app.client.call("models.recents", {})).toEqual([
        { program: ProgramName.spelled("claude-code"), model: OPUS.id },
      ]),
    );
    expect(
      (await app.daemon.call("tendies.hosting", { tendy: app.tendy }, PERSON))
        .pinned,
    ).toMatchObject({
      kind: "route",
      route: { model: "opus-x", effort: "low" },
    });
    cleanup();
    await app.open(offeredModels);
    const reopened = await models();
    await waitFor(() => expect(order(reopened)).toEqual(["Opus X", "Haiku X"]));
  });

  test("the route press says what the Tendy runs on now, and the picker hanging from it does not say it again, nor when a change lands", async () => {
    talking({ ...picking(HOSTING) }, MOSS, fixture(), []);
    fireEvent.click(
      await body().findByRole("button", {
        name: "Choose the program and model. Runs on Claude Code · Claude Opus 5 · high.",
      }),
    );
    const dialog = await body().findByRole("dialog", { name: /runs on$/ });
    await within(dialog).findByRole("option", { name: "Claude Code" });
    expect([
      dialog.querySelector("[data-runs-now]"),
      within(dialog).queryByText("Claude Code · Claude Opus 5 · high"),
      within(dialog).queryByText(/next turn/),
    ]).toEqual([null, null, null]);
  });

  test("the route press names the account the Tendy stands on now, and the picker does not repeat it", async () => {
    const onSeat: TendyHosting = {
      ...HOSTING,
      runsOn: {
        ...HOSTING.runsOn!,
        credential: { kind: "home", name: "seat one" },
      },
    };
    talking({ ...picking(onSeat) }, MOSS, fixture(), []);
    fireEvent.click(
      await body().findByRole("button", {
        name: "Choose the program and model. Runs on Claude Code · seat one · Claude Opus 5 · high.",
      }),
    );
    const dialog = await body().findByRole("dialog", { name: /runs on$/ });
    await within(dialog).findByRole("option", { name: "Claude Code" });
    expect(
      within(dialog).queryByText(
        "Claude Code · seat one · Claude Opus 5 · high",
      ),
    ).toBeNull();
  });

  test("following its fallbacks, the picker checks the model and the level the Tendy runs on now", async () => {
    const onOpus: TendyHosting = {
      ...HOSTING,
      runsOn: {
        program: ProgramName.spelled("claude-code"),
        credential: null,
        model: "opus-x",
        modelShown: "opus-x",
        effort: "high",
      },
    };
    talking({ ...picking(onOpus) }, MOSS, fixture(), []);
    fireEvent.click(
      await body().findByRole("button", {
        name: /^Choose the program and model\./,
      }),
    );
    const dialog = await body().findByRole("dialog", { name: /runs on$/ });
    fireEvent.click(
      await within(dialog).findByRole("option", { name: "Claude Code" }),
    );
    expect(
      within(dialog)
        .getAllByRole("option")
        .filter((one) => one.getAttribute("data-chosen") !== null)
        .map((one) => one.getAttribute("aria-label")),
    ).toEqual(["Fallbacks", "Opus X", "high"]);
  });

  test("the route press opens on the Tendy's fallback ladder, and choosing a step pins that route through tendies.pin", async () => {
    const stepOf = (
      model: string,
      state: "now" | "free",
    ): TendyHosting["steps"][number] => ({
      program: ProgramName.spelled("claude-code"),
      credential: { kind: "own" },
      model: ModelId.spelled(model),
      modelShown: model === "opus-x" ? "Opus X" : "Haiku X",
      effort: null,
      state,
      frees: null,
    });
    const laddered: TendyHosting = {
      ...HOSTING,
      steps: [stepOf("opus-x", "now"), stepOf("haiku-x", "free")],
    };
    const app = await connected();
    await app.open(withReplies(picking(laddered)));
    fireEvent.click(
      await body().findByRole("button", {
        name: /^Choose the program and model\./,
      }),
    );
    const dialog = await body().findByRole("dialog", { name: /runs on$/ });
    const next = await within(dialog).findByRole("option", {
      name: "Switch to Claude Code · Haiku X · the machine's own sign-in",
    });
    expect(
      dialog.querySelector('[data-rung="now"]')?.getAttribute("aria-selected"),
    ).toBe("true");
    fireEvent.click(next);
    await waitFor(async () =>
      expect(
        (await app.daemon.call("tendies.hosting", { tendy: app.tendy }, PERSON))
          .pinned,
      ).toEqual({
        kind: "route",
        route: {
          program: ProgramName.spelled("claude-code"),
          credential: { kind: "own" },
          model: ModelId.spelled("haiku-x"),
          effort: null,
        },
      }),
    );
  });

  test("the picker hangs from the route press as a dropdown: the press shows it open, and Escape gives it the focus back", async () => {
    talking({ ...picking(HOSTING) }, MOSS, fixture(), []);
    const press = await body().findByRole("button", {
      name: /^Choose the program and model\./,
    });
    fireEvent.click(press);
    const dialog = await body().findByRole("dialog", { name: /runs on$/ });
    expect([
      press.getAttribute("aria-expanded"),
      dialog.getAttribute("aria-modal"),
    ]).toEqual(["true", null]);
    fireEvent.keyDown(dialog, { key: "Escape" });
    await waitFor(() =>
      expect(body().queryByRole("dialog", { name: /runs on$/ })).toBeNull(),
    );
    expect(
      document.activeElement ===
        body().getByRole("button", { name: /^Choose the program and model\./ }),
    ).toBe(true);
  });

  test("held by a limit, the picker says it in one plain sentence with the Fallbacks map's name for the limit and the conversation's words for when it frees", async () => {
    const held: TendyHosting = {
      ...HOSTING,
      limit: {
        kind: "spent",
        account: "seat one",
        limit: "five-hour window",
        frees: "2026-11-11T13:20:00.000Z",
        reason: "You've hit your limit",
        then: {
          kind: "held",
          until: { kind: "at", at: "2026-11-11T13:20:00.000Z" },
        },
      },
    };
    talking({ ...picking(held) }, MOSS, fixture(), []);
    fireEvent.click(
      await body().findByRole("button", {
        name: /^Choose the program and model\./,
      }),
    );
    const dialog = await body().findByRole("dialog", { name: /runs on$/ });
    await within(dialog).findByRole("option", { name: "Claude Code" });
    expect(dialog.querySelector("[data-runs-now]")?.textContent).toBe(
      "seat one reached its 5h limit and is free again at 13:20.",
    );
  });

  test("a ladder picked pins it through tendies.pin; following the garden's ladder unpins through tendies.unpin", async () => {
    const app = await connected();
    await app.open(
      withReplies({
        "tendies.picks": () =>
          answered({ ...PICKS, ladders: ["acceptance", "default"] }),
      }),
    );
    const pinned = async () =>
      (await app.daemon.call("tendies.hosting", { tendy: app.tendy }, PERSON))
        .pinned;
    await follow(await picker(), "acceptance");
    await waitFor(async () =>
      expect(await pinned()).toEqual({
        kind: "ladder",
        ladder: LadderName.spelled("acceptance"),
      }),
    );
    const again = await picker();
    expect(
      (await again.findByRole("option", { name: "Fallbacks" })).getAttribute(
        "data-chosen",
      ),
    ).toBe("");
    expect(
      again
        .getByRole("option", { name: "acceptance" })
        .getAttribute("data-chosen"),
    ).toBe("");
    await follow(again, "The garden's fallbacks");
    await waitFor(async () => expect(await pinned()).toBeNull());
  });

  test("a refused pin shows its words under the route press, where the choice was made, and changes nothing", async () => {
    const { client, notices } = talking(
      {
        ...picking(HOSTING),
        "tendies.pin": () =>
          answered({
            kind: "refused",
            refusal: {
              kind: { kind: "invalid" },
              why: "us-only is not a ladder of this role",
            },
          }),
      },
      REED,
      fixture(),
      [],
    );
    const open = await picker();
    const hostingReads = callsOf(client.calls, "tendies.hosting");
    await follow(open, "us-only");
    const alert = await body().findByRole("alert");
    expect([
      alert.textContent,
      alert.getAttribute("data-route-refusal"),
      notices,
    ]).toEqual(["us-only is not a ladder of this role", "", []]);
    expect(callsOf(client.calls, "tendies.hosting")).toBe(hostingReads);
    expect(
      body().getByRole("button", {
        name: "Choose the program and model. Runs on Claude Code · Claude Opus 5 · high.",
      }),
    ).toBeDefined();
  });

  test("a pin that waits for a link informs on the strip with what waits, not as an error", async () => {
    const { notices } = talking(
      { ...picking(HOSTING), "tendies.pin": () => waiting("call-7", "devbox") },
      REED,
      fixture(),
      [],
    );
    await follow(await picker(), "us-only");
    await waitFor(() =>
      expect(notices).toEqual([
        {
          words: "Pin Thistle to a fallback pool waits for the link to devbox.",
          tone: "info",
        },
      ]),
    );
  });

  test("with no program on, the picker's one press opens the settings of the garden the Tendy stands in", async () => {
    const { settings } = talking(
      {
        ...picking(HOSTING),
        "tendies.picks": () => answered({ entries: [], ladders: [] }),
      },
      REED,
      fixture(),
      [],
    );
    const open = await (
      await picker()
    ).findByRole("button", { name: "Open the garden's settings" });
    await act(async () => void fireEvent.click(open));
    expect(settings).toEqual([
      fixture().tendies.find((each) => each.id === REED)!.parent!,
    ]);
    expect(
      body().queryByRole("dialog", { name: "What Thistle runs on" }),
    ).toBeNull();
  });

  test("Stop parks a sleeping retry even when the queue ID was never observed and leaves later sends alone", async () => {
    const heard: string[] = [];
    const { clock, client } = talking(
      {
        ...hostingScript(HOSTING),
        "tendies.say": ({ words }) => {
          heard.push(words);
          return words === "before"
            ? failed(503, "unreachable", "reply lost")
            : answered(QUEUED_ANSWER);
        },
        "tendies.stop": () => answered({ kind: "stopped", withdrawn: [] }),
      },
      MOSS,
      fixture(),
      [],
    );
    fireEvent.keyDown(await typed("before"), { key: "Enter" });
    await body().findByText("Waiting for the connection");
    fireEvent.click(body().getByRole("button", { name: /^Stop Moss/ }));
    await waitFor(() => expect(callsOf(client.calls, "tendies.stop")).toBe(1));
    await act(async () => clock.advance(1_000));
    fireEvent.keyDown(await typed("after"), { key: "Enter" });
    await act(async () => clock.advance(30_000));
    expect(heard).toEqual(["before", "after"]);
    expect(body().getByText("Delivery unconfirmed")).toBeDefined();
  });

  test("a Stop whose answer waits on the program shows at the press: Stop is taken at once, a second press asks nothing, the box takes words, and what the answer brings back goes above them, nothing overwritten", async () => {
    const { client } = talking(
      {
        ...hostingScript(HOSTING),
        "tendies.stop": () =>
          answered({
            kind: "stopped",
            withdrawn: [{ words: "and the pears", files: [] }],
          }),
      },
      MOSS,
      fixture(),
      [],
    );
    const field = await box();
    const release = client.holds();
    fireEvent.click(body().getByRole("button", { name: /^Stop Moss/ }));
    const atThePress = body()
      .getByRole("button", { name: /^Stop Moss/ })
      .getAttribute("aria-disabled");
    fireEvent.click(body().getByRole("button", { name: /^Stop Moss/ }));
    fireEvent.change(field, { target: { value: "one more thing" } });
    const whileWaiting = [
      field.value,
      document.querySelector("[data-taken-back]"),
    ];
    release();
    const line = await takenBack();
    expect([atThePress, whileWaiting, line.textContent, field.value]).toEqual([
      "true",
      ["one more thing", null],
      "Taken back: “and the pears”Restore",
      "one more thing",
    ]);
    fireEvent.click(within(line).getByRole("button", { name: "Restore" }));
    expect(field.value).toBe("and the pears\n\none more thing");
  });

  test("the red square stops the turn at the press: no step says stopping, and the Tendy reads at rest once the daemon says so", async () => {
    const app = await connected();
    await app.pause();
    const { show } = await app.open();
    await box();
    fireEvent.click(body().getByRole("button", { name: /^Stop .+$/ }));
    const atThePress = body().queryByText(/stopping/i) !== null;
    await waitFor(async () =>
      expect((await app.rows()).at(-1)).toEqual({
        kind: "turn",
        edge: "stopped",
      }),
    );
    await act(async () => {});
    const afterAnswer = [
      body().queryByText(/stopping/i) !== null,
      body().queryByRole("button", { name: /stopping/i }) !== null,
    ];
    show(await app.daemon.data());
    await waitFor(() => {
      expect(body().queryByRole("button", { name: /^Stop / })).toBeNull();
      expect(
        body().getByRole("button", { name: "Continue interrupted turn" }),
      ).toBeDefined();
    });
    expect([atThePress, afterAnswer]).toEqual([false, [false, false]]);
  });

  test("Escape in the conversation stops and takes back everything queued: into the box when it is empty, or into the Taken back line over what was typed since", async () => {
    const { client } = talking(
      {
        ...hostingScript(HOSTING),
        "tendies.stop": () =>
          answered({
            kind: "stopped",
            withdrawn: [
              { words: "put jam on the shelf", files: [] },
              { words: "and also this", files: [] },
            ],
          }),
      },
      MOSS,
      fixture(),
      [],
      [
        {
          id: ID_1,
          words: "and also this",
          files: [],
          pointed: [],
          waits: { kind: "queued" },
          from: { kind: "person" },
          about: { kind: "nothing" },
        },
      ],
    );
    const field = await typed("one more thing");
    expect(await body().findByText("Waits for the turn to end")).toBeDefined();
    fireEvent.keyDown(field, { key: "Escape" });
    const line = await takenBack();
    expect([line.textContent, field.value]).toEqual([
      "Taken back: “put jam on the shelf\n\nand also this”Restore",
      "one more thing",
    ]);
    act(() =>
      client.tell({
        kind: "change",
        n: 1,
        change: { kind: "queued", queued: [] },
      }),
    );
    await waitFor(() =>
      expect(body().queryByText("Waits for the turn to end")).toBeNull(),
    );
    fireEvent.click(within(line).getByRole("button", { name: "Restore" }));
    expect(field.value).toBe(
      "put jam on the shelf\n\nand also this\n\none more thing",
    );
    cleanup();
    talking(
      {
        ...hostingScript(HOSTING),
        "tendies.stop": () =>
          answered({
            kind: "stopped",
            withdrawn: [{ words: "and also this", files: [] }],
          }),
      },
      MOSS,
      fixture(),
      [],
    );
    fireEvent.keyDown(await box(), { key: "Escape" });
    await waitFor(async () =>
      expect((await box()).value).toBe("and also this"),
    );
    expect(document.querySelector("[data-taken-back]")).toBeNull();
  });

  test("Escape cancelling IME composition does not stop the turn", async () => {
    const { client } = talking(hostingScript(HOSTING), MOSS, fixture(), []);
    const field = await box();
    fireEvent.change(field, { target: { value: "@" } });
    const untouched = fireEvent.keyDown(field, {
      key: "Escape",
      isComposing: true,
    });
    expect([untouched, callsOf(client.calls, "tendies.stop")]).toEqual([
      true,
      0,
    ]);
  });

  test("Escape while a stop is under way is left to what Esc does when nothing runs, so the bubble around the conversation can fold, and asks for no second stop", async () => {
    talking(
      {
        ...hostingScript(HOSTING),
        "tendies.stop": () =>
          answered({
            kind: "stopped",
            withdrawn: [{ words: "returned", files: [] }],
          }),
      },
      MOSS,
      fixture(),
      [],
    );
    const field = await box();
    const first = fireEvent.keyDown(field, { key: "Escape" });
    expect(
      (await body().findByRole("button", { name: "Stop Moss" })).getAttribute(
        "aria-disabled",
      ),
    ).toBe("true");
    const second = fireEvent.keyDown(field, { key: "Escape" });
    await waitFor(() =>
      expect([first, second, field.value]).toEqual([false, true, "returned"]),
    );
    expect(document.querySelector("[data-taken-back]")).toBeNull();
  });

  test("Escape on a working Tendy gone quiet stops it as any turn, and takes its queued message back", async () => {
    talking(
      {
        ...hostingScript(HOSTING),
        "tendies.stop": () =>
          answered({
            kind: "stopped",
            withdrawn: [{ words: "and also this", files: [] }],
          }),
      },
      MOSS,
      resting(fixture(), MOSS, {
        kind: "working",
        verb: "working",
        silentFor: 18 * 60_000,
      }),
      [],
      [
        {
          id: ID_1,
          words: "and also this",
          files: [],
          pointed: [],
          waits: { kind: "queued" },
          from: { kind: "person" },
          about: { kind: "nothing" },
        },
      ],
    );
    const field = await box();
    expect(await body().findByText("Waits for the turn to end")).toBeDefined();
    const left = fireEvent.keyDown(field, { key: "Escape" });
    await waitFor(() => expect(field.value).toBe("and also this"));
    expect(left).toBe(false);
  });

  test("Escape on a resting Tendy with nothing queued stops nothing", async () => {
    talking(
      { ...hostingScript(HOSTING) },
      REED,
      resting(fixture(), REED, { kind: "idle" }),
      [],
    );
    expect(fireEvent.keyDown(await box(), { key: "Escape" })).toBe(true);
    expect(body().queryByRole("button", { name: /^Stop / })).toBeNull();
  });

  test("a refused stop shows its words on the strip and leaves the press a Stop", async () => {
    const { notices } = talking(
      {
        ...hostingScript(HOSTING),
        "tendies.stop": () =>
          answered({
            kind: "refused",
            refusal: { kind: { kind: "gone" }, why: "Moss has ended" },
          }),
      },
      MOSS,
      fixture(),
      [],
    );
    await box();
    fireEvent.click(body().getByRole("button", { name: /^Stop .+$/ }));
    await waitFor(() =>
      expect(notices).toEqual([{ words: "Moss has ended", tone: "error" }]),
    );
    expect(body().getByRole("button", { name: /^Stop .+$/ })).toBeDefined();
    cleanup();
    const unreachable = talking(
      {
        ...hostingScript(HOSTING),
        "tendies.stop": () => failed(410, "gone", "Moss has ended"),
      },
      MOSS,
      fixture(),
      [],
    );
    await box();
    fireEvent.click(body().getByRole("button", { name: /^Stop .+$/ }));
    await waitFor(() =>
      expect(unreachable.notices).toEqual([
        { words: "Moss has ended", tone: "error" },
      ]),
    );
  });

  test("a resting Tendy draws no leaf; one that needs the person asks for an answer in the box", async () => {
    talking({}, REED, resting(fixture(), REED, { kind: "idle" }), []);
    expect((await box()).getAttribute("placeholder")).toBe("Message…");
    expect(body().queryByRole("status", { name: "working" })).toBeNull();
    cleanup();
    talking(
      {},
      REED,
      resting(fixture(), REED, {
        kind: "waitingOnYou",
        ask: fixture().asks[0]!.id,
        since: "2026-11-11T11:30:00.000Z",
      }),
      [],
    );
    expect((await box()).getAttribute("placeholder")).toBe("Answer, or steer…");
  });

  test("a reply paints as it is written from the line, with its thinking and a running tool, and no transcript read is asked while lines arrive", async () => {
    const { client, show } = talking({}, MOSS, fixture(), [
      {
        kind: "person",
        words: "put jam on the shelf",
        id: null,
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      },
    ]);
    const log = await body().findByRole("log", {
      name: "Transcript with Moss",
    });
    await waitFor(() =>
      expect(log.querySelectorAll("[data-entry-key]").length).toBe(1),
    );
    act(() => {
      client.tell({
        kind: "change",
        n: 2,
        change: {
          kind: "opened",
          open: { kind: "thinking", item: "t", words: "" },
        },
      });
      client.tell({
        kind: "change",
        n: 3,
        change: {
          kind: "grew",
          item: "t",
          grown: { kind: "words", text: "Reading the ask" },
        },
      });
      client.tell({
        kind: "change",
        n: 4,
        change: {
          kind: "opened",
          open: {
            kind: "tool",
            item: "c",
            tool: "Bash",
            called: {
              kind: "program",
              does: "shell",
              title: "Bash",
              gist: "ls",
              served: null,
            },
            input: { kind: "said", input: { command: "ls" } },
            output: "",
          },
        },
      });
      client.tell({
        kind: "change",
        n: 5,
        change: {
          kind: "grew",
          item: "c",
          grown: { kind: "output", text: "jam.txt" },
        },
      });
      client.tell({
        kind: "change",
        n: 6,
        change: {
          kind: "opened",
          open: { kind: "message", item: "m", words: "" },
        },
      });
      client.tell({
        kind: "change",
        n: 7,
        change: {
          kind: "grew",
          item: "m",
          grown: { kind: "words", text: "Jam is" },
        },
      });
    });
    await waitFor(() =>
      expect(log.querySelector("[data-open-item='message']")?.textContent).toBe(
        "Jam is",
      ),
    );
    fireEvent.click(log.querySelector("[data-work-stretch] [aria-expanded]")!);
    expect(log.querySelector("[data-open-item='tool']")!.textContent).toContain(
      "jam.txt",
    );
    fireEvent.click(
      log.querySelector("[data-open-item='thinking'] [aria-expanded]")!,
    );
    expect(log.querySelector("[data-open-item='thinking']")!.textContent).toBe(
      "ThinkingReading the ask",
    );
    show(fixture());
    act(() =>
      client.tell({
        kind: "change",
        n: 8,
        change: {
          kind: "grew",
          item: "m",
          grown: { kind: "words", text: " on the shelf." },
        },
      }),
    );
    await waitFor(() =>
      expect(log.querySelector("[data-open-item='message']")?.textContent).toBe(
        "Jam is on the shelf.",
      ),
    );
    expect(callsOf(client.calls, "tendies.transcript")).toBe(0);
  });

  test("a line away two minutes says the connection dropped, and Retry dials again at once", async () => {
    const { client, clock } = talking(
      {},
      REED,
      { ...fixture(), waiting: [] },
      [],
    );
    await box();
    act(() => client.reaches(false));
    act(() => client.cuts("the daemon went away"));
    await act(async () => {});
    let away = 0;
    while (away < LOST_AFTER_MS) {
      const next = clock.pending()[0]!;
      expect(body().queryByText(LOST_WORDS)).toBeNull();
      act(() => clock.advance(next));
      await act(async () => {});
      away += next;
    }
    expect(await body().findByText(LOST_WORDS)).toBeDefined();
    const dials = client.follows.length;
    act(() => client.reaches(true));
    fireEvent.click(body().getByRole("button", { name: "Retry" }));
    act(() =>
      client.tell({
        kind: "stand",
        epoch: "e-1",
        n: 0,
        page: { rows: [], older: null, newer: null },
        open: [],
        queued: [],
      }),
    );
    await waitFor(() => expect(body().queryByText(LOST_WORDS)).toBeNull());
    expect(client.follows.length).toBe(dials + 1);
  });

  test("in a quiet conversation back from two minutes away, the notice goes and words typed then are kept as its draft", async () => {
    const app = await connected();
    const line = cuttable(app.client);
    const { clock } = drawTalk(
      line.client,
      app.tendy,
      await app.daemon.data(),
      NOWHERE,
      seqIds(),
      NOT_POINTING,
    );
    const draft = () =>
      app.daemon.call("tendies.draft", { tendy: app.tendy }, PERSON);
    await box();
    await act(async () => line.cut());
    while (clock.now() < LOST_AFTER_MS)
      await act(async () => clock.advance(clock.pending()[0]!));
    expect(body().queryByText(LOST_WORDS)).not.toBeNull();
    line.mend();
    await act(async () => clock.advance(clock.pending()[0]!));
    await typed("then the honey");
    await act(async () => clock.advance(DRAFT_SAVE_MS));
    expect(await eventually(app.daemons, draft, (kept) => kept !== "")).toBe(
      "then the honey",
    );
    expect(body().queryByText(LOST_WORDS)).toBeNull();
  });

  test("a line that cannot be followed before anything stands says why", async () => {
    const client = fakeClient({
      live: [],
      reachable: true,
      script: {},
      stream: [],
    });
    render(
      <TimersContext.Provider value={manualClock(0)}>
        <ScrollContext.Provider value={fakeScroll()}>
          <VisibilityContext.Provider value={fakeVisibility()}>
            <OnTheMac>
              <Talk
                sighting={null}
                lostKeyboard={false}
                platform="other"
                pointing={NOT_POINTING}
                asked="shown"
                transcript="shown"
                stops={stopsOf()}
                client={client}
                ids={seqIds()}
                data={fixture()}
                tendy={fixture().tendies.find((each) => each.id === REED)!}
                now={0}
                viewer={{ timeZone: "UTC", locale: "en-US" }}
                outside={{
                  open: () => {},
                  copy: async () => {},
                  file: async () => ({ kind: "opened" }),
                }}
                leaves={{ random: () => 0, still: () => true }}
                notice={() => {}}
                held={NOTHING_HELD}
                onHeld={() => {}}
                onSettings={() => {}}
                stashAt={NOWHERE}
                outbox={outboxIn(client.call, manualClock(0))}
                readingAt={NOWHERE}
                boxes={NO_BOXES}
                onAct={() => {}}
                files={pickingNothing}
              />
            </OnTheMac>
          </VisibilityContext.Provider>
        </ScrollContext.Provider>
      </TimersContext.Provider>,
    );
    await box();
    act(() => client.cuts("Thistle has ended"));
    expect((await body().findByRole("alert")).textContent).toBe(
      "The transcript could not be read: Thistle has ended",
    );
  });
});

describe("Tend's commands typed in the box", () => {
  const OPUS = {
    id: ModelId.spelled("opus-x"),
    name: "Opus X",
    efforts: [Effort.spelled("low"), Effort.spelled("high")],
    defaultEffort: null,
    preferred: true,
    ...UNSAID,
  };
  const ON_OPUS: TendyHosting = {
    ...HOSTING,
    runsOn: {
      program: ProgramName.spelled("claude-code"),
      credential: null,
      model: "opus-x",
      modelShown: "opus-x",
      effort: "high",
    },
  };
  const PICKS: Pickable = {
    entries: [
      {
        name: ProgramName.spelled("claude-code"),
        kind: "claude-code",
        shown: "Claude Code",
        on: true,
        models: {
          listed: {
            models: [
              OPUS,
              {
                ...OPUS,
                id: ModelId.spelled("plain-x"),
                name: "Plain X",
                efforts: [],
              },
            ],
            at: "2026-11-18T09:00:00.000Z",
          },
          failed: null,
        },
        accounts: [],
      },
    ],
    ladders: [],
    maps: [],
    banned: [],
  };
  const RELOADS: TendyHosting = {
    ...HOSTING,
    can: { steer: true, compact: true },
    commands: [
      { name: "reload", description: "Reload the extensions", kind: "command" },
      { name: "review", description: null, kind: "command" },
    ],
  };
  const SAID = { kind: "done", done: { said: true } } as const;

  const sentAs = async (words: string): Promise<HTMLTextAreaElement> => {
    const field = await typed(words);
    if (body().queryByRole("listbox", { name: "Commands" }) !== null)
      fireEvent.keyDown(field, { key: "Enter" });
    await act(async () => {
      fireEvent.keyDown(field, { key: "Enter" });
    });
    return field;
  };

  const menuRows = (): readonly string[] =>
    [
      ...(body()
        .queryByRole("listbox", { name: "Commands" })
        ?.querySelectorAll("[role=option]") ?? []),
    ].map((row) => row.textContent ?? "");

  test("/ lists Tend's rows and then the commands the program lists, from tendies.hosting; /compact is left out where the program cannot compact", async () => {
    talking(hostingScript(RELOADS), REED, fixture(), []);
    await typed("/");
    await waitFor(() =>
      expect(menuRows()).toEqual([
        "/compactCompact the context",
        "/modelChoose the model",
        "/effortSet the thinking level",
        "/forkReturn to a previous message to edit it",
        "/findFind words in this conversation",
        "/reloadReload the extensions",
        "/review",
      ]),
    );
    cleanup();
    talking(
      hostingScript({ ...RELOADS, can: { steer: true, compact: false } }),
      REED,
      fixture(),
      [],
    );
    await typed("/");
    await waitFor(() =>
      expect(menuRows()).toEqual([
        "/modelChoose the model",
        "/effortSet the thinking level",
        "/forkReturn to a previous message to edit it",
        "/findFind words in this conversation",
        "/reloadReload the extensions",
        "/review",
      ]),
    );
  });

  test("a read that fails after a good one keeps the program's commands, its widgets and Steer now as they were", async () => {
    const reading: { current: "answers" | "unreachable" } = {
      current: "answers",
    };
    const queued: readonly QueuedSay[] = [
      {
        id: ID_1,
        words: "and also this",
        files: [],
        pointed: [],
        waits: { kind: "queued" },
        from: { kind: "person" },
        about: { kind: "nothing" },
      },
    ];
    const planned: TendyHosting = {
      ...RELOADS,
      widgets: [
        {
          key: "plan",
          placement: "above",
          lines: ["Plan (1 step)", "○ next stock the jars"],
        },
      ],
    };
    const { show } = talking(
      {
        "tendies.hosting": () =>
          reading.current === "answers"
            ? answered(planned)
            : failed(503, "unreachable", "Tend is not answering"),
      },
      REED,
      fixture(),
      [],
      queued,
    );
    const queuedRow = () =>
      (document.querySelector("[data-queued]") as HTMLElement).textContent;
    await body().findByRole("region", { name: "Plan" });
    await waitFor(() =>
      expect(queuedRow()).toBe(
        "and also thisWaits for the turn to endSteer nowTake back",
      ),
    );
    reading.current = "unreachable";
    show(fixture());
    await waitFor(() =>
      expect(document.querySelector("[data-route-unread]")).not.toBeNull(),
    );
    expect([
      queuedRow(),
      body().queryByRole("region", { name: "Plan" }) !== null,
    ]).toEqual([
      "and also thisWaits for the turn to endSteer nowTake back",
      true,
    ]);
    await typed("/");
    await waitFor(() =>
      expect(menuRows()).toEqual([
        "/compactCompact the context",
        "/modelChoose the model",
        "/effortSet the thinking level",
        "/forkReturn to a previous message to edit it",
        "/findFind words in this conversation",
        "/reloadReload the extensions",
        "/review",
      ]),
    );
  });

  test("/model alone opens the route picker and says nothing; words after it go to the program as words", async () => {
    const app = await connected();
    await app.open(withReplies({ "tendies.picks": () => answered(PICKS) }));
    const field = await sentAs("/model");
    const dialog = await body().findByRole("dialog", { name: /runs on$/ });
    expect([field.value, await app.people()]).toEqual(["", []]);
    fireEvent.keyDown(dialog, { key: "Escape" });
    await sentAs("/model gpt please");
    await waitFor(async () =>
      expect(await app.people()).toEqual([sentRow("/model gpt please", ID_1)]),
    );
  });

  const openOrderedConversation = async () => {
    const order = {
      accounts: [{ program: "claude-code", credential: { kind: "own" } }],
      models: [
        { model: "plain-x", effort: null },
        { model: "OPUS-X", effort: null },
        { model: "OPUS-X", effort: "high" },
      ],
    };
    const writes: unknown[] = [];
    talking(
      {
        ...hostingScript(ON_OPUS),
        "tendy.options": () =>
          answered({
            kind: "done",
            done: {
              options: {
                catalog: PICKS,
                order,
                inherited: order,
                current: ON_OPUS.runsOn,
                available: [],
                next: null,
                issue: null,
                temporary: false,
                custom: false,
                machine: "local",
              },
            },
          }),
        "tendy.pick": (input) => {
          writes.push(input);
          return answered({ kind: "done", done: { changed: true } });
        },
      },
      REED,
      fixture(),
      [],
    );
    const opener = await body().findByRole("button", {
      name: /Choose the program and model.*opus-x/,
    });
    return { order, writes, opener };
  };

  test("/model keeps keyboard focus in the picker until Escape returns it to the opener", async () => {
    const { opener, writes } = await openOrderedConversation();
    (await box()).focus();
    await sentAs("/model");
    const dialog = await body().findByRole("dialog", {
      name: "What Thistle runs on",
    });
    const picker = within(dialog);
    const model = picker.getByRole("button", { name: "Model" });
    expect(document.activeElement).toBe(model);
    const close = picker.getByRole("button", { name: "Close" });
    close.focus();
    fireEvent.keyDown(close, { key: "Tab", shiftKey: true });
    const last = picker.getByRole("button", { name: /Open the garden/ });
    expect(document.activeElement).toBe(last);
    fireEvent.keyDown(last, { key: "Tab" });
    expect(document.activeElement).toBe(close);
    fireEvent.click(model);
    const search = picker.getByRole("searchbox") as HTMLInputElement;
    expect(document.activeElement).toBe(search);
    fireEvent.change(search, { target: { value: "opus" } });
    fireEvent.keyDown(search, { key: "Enter" });
    expect(document.activeElement).toBe(
      picker.getByRole("button", { name: "Model default" }),
    );
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    const back = picker.getByRole("searchbox") as HTMLInputElement;
    expect(document.activeElement).toBe(back);
    expect(back.value).toBe("opus");
    fireEvent.keyDown(back, { key: "Escape" });
    expect(back.value).toBe("");
    fireEvent.keyDown(back, { key: "Escape" });
    expect(document.activeElement).toBe(model);
    fireEvent.keyDown(model, { key: "Escape" });
    expect(dialog.isConnected).toBe(false);
    expect(document.activeElement).toBe(opener);
    expect(writes).toHaveLength(0);
  });

  test("Escape from the current effort lands on the Model button", async () => {
    await openOrderedConversation();
    await sentAs("/effort");
    const dlg = within(
      await body().findByRole("dialog", { name: "What Thistle runs on" }),
    );
    const high = dlg.getByRole("button", { name: "high", pressed: true });
    fireEvent.keyDown(high, { key: "Escape" });
    expect(document.activeElement).toBe(
      dlg.getByRole("button", { name: "Model" }),
    );
  });

  const openLockedConversation = async () => {
    const { program, daemon, tendy, open } = await connected();
    const account = {
      program: ProgramName.spelled("claude-code"),
      credential: { kind: "own" } as const,
    };
    const lock = { machine: "local", account, instance: null };
    const opus = ModelId.spelled("claude-opus-4-6");
    const sonnet = ModelId.spelled("claude-sonnet-4-6");
    program.offer({
      kind: "listed",
      models: [
        { ...OPUS, id: ModelId.spelled("opus"), name: "Claude Opus 4.6" },
        { ...OPUS, id: sonnet, name: "Claude Sonnet 4.6", preferred: false },
      ],
    });
    await daemon.call(
      "models.askAgain",
      { of: { kind: "tendy", tendy }, program: account.program },
      PERSON,
    );
    const choose = async (model: ModelId) => {
      const change = {
        kind: "choice" as const,
        model,
        effort: Effort.spelled("high"),
        lock,
      };
      expect(
        await daemon.call("tendy.pick", { tendy, change }, PERSON),
      ).toMatchObject({ kind: "done" });
    };
    await choose(opus);
    await open();
    await body().findByRole("button", {
      name: /Choose the program and model.*opus.*high/i,
    });
    const step = async () => {
      await act(async () => {
        fireEvent.keyDown(await box(), { key: "ArrowDown", altKey: true });
      });
      return daemon.call(
        "tendy.options",
        { of: { kind: "tendy", tendy } },
        PERSON,
      );
    };
    return { choose, step, opus, sonnet, lock };
  };

  test("the effort shortcut leaves another client's newer model and provider lock in place", async () => {
    const { choose, step, sonnet, lock } = await openLockedConversation();
    await choose(sonnet);
    const personal = { model: sonnet, effort: "high", lock };
    expect(await step()).toMatchObject({
      done: { options: { providers: { personal } } },
    });
    expect(body().getByRole("alert").textContent).toContain(
      "The running model changed",
    );
  });

  test("the effort shortcut recognizes a provider alias and keeps the lock when changing effort", async () => {
    const { step, opus, lock } = await openLockedConversation();
    const personal = { model: opus, effort: "low", lock };
    expect(await step()).toMatchObject({
      done: { options: { providers: { personal } } },
    });
  });

  for (const trigger of ["/effort", "the effort shortcut"] as const) {
    test(`${trigger} edits the running backup in place, preserving the alias and other efforts`, async () => {
      const { order, writes } = await openOrderedConversation();
      if (trigger === "/effort") {
        await sentAs("/effort");
        const dlg = within(
          await body().findByRole("dialog", { name: "What Thistle runs on" }),
        );
        expect(document.activeElement).toBe(
          dlg.getByRole("button", { name: "high", pressed: true }),
        );
        fireEvent.click(await dlg.findByRole("button", { name: "low" }));
        fireEvent.click(dlg.getByRole("button", { name: "Save" }));
      } else fireEvent.keyDown(await box(), { key: "ArrowDown", altKey: true });
      await waitFor(() => expect(writes).toHaveLength(1));
      expect(writes[0]).toMatchObject({
        change: {
          kind: "order",
          accounts: null,
          models: [
            ...order.models.slice(0, 2),
            { model: "OPUS-X", effort: "low" },
          ],
        },
      });
    });
  }

  test("/effort opens the picker on the levels of the model in use with its level under the cursor; with none described it is refused in the old words", async () => {
    talking(
      { ...hostingScript(ON_OPUS), "tendies.picks": () => answered(PICKS) },
      REED,
      fixture(),
      [],
    );
    await waitFor(() =>
      expect(
        body().getByRole("button", {
          name: "Choose the program and model. Runs on Claude Code · opus-x · high.",
        }),
      ).toBeDefined(),
    );
    await sentAs("/effort");
    const dialog = within(
      await body().findByRole("dialog", { name: "What Thistle runs on" }),
    );
    expect(
      dialog
        .getAllByRole("option", { selected: true })
        .map((one) => one.textContent),
    ).toEqual(["high"]);
    expect(
      within(dialog.getByRole("listbox", { name: "Effort of Opus X" }))
        .getAllByRole("option")
        .map((one) => one.textContent),
    ).toEqual(["Model default", "low", "high"]);
    cleanup();
    const plain = talking(
      {
        ...hostingScript({
          ...HOSTING,
          runsOn: {
            program: ProgramName.spelled("claude-code"),
            credential: null,
            model: "plain-x",
            modelShown: "plain-x",
            effort: null,
          },
        }),
        "tendies.picks": () => answered(PICKS),
      },
      REED,
      fixture(),
      [],
    );
    await waitFor(() =>
      expect(
        body().getByRole("button", {
          name: "Choose the program and model. Runs on Claude Code · plain-x.",
        }),
      ).toBeDefined(),
    );
    const field = await sentAs("/effort");
    await waitFor(() =>
      expect(plain.notices).toEqual([
        {
          words: "The program has not described its effort yet.",
          tone: "error",
        },
      ]),
    );
    expect([
      field.value,
      body().queryByRole("dialog", { name: "What Thistle runs on" }),
    ]).toEqual(["", null]);
  });

  test("/compact asks the daemon to compact the Tendy and clears the box; the daemon's refusal is said in its words; /compact with words after it goes to the program", async () => {
    const success = talking(
      {
        ...hostingScript(HOSTING),
        "tendies.compact": () =>
          answered({ kind: "done", done: { compacting: REED } }),
      },
      REED,
      fixture(),
      [],
    );
    const field = await sentAs("/compact");
    expect([
      field.value,
      success.notices,
      body().queryByText("/compact"),
    ]).toEqual(["", [], null]);
    cleanup();
    const app = await connected();
    const { notices } = await app.open(withReplies(hostingScript(HOSTING)));
    await sentAs("/compact");
    const name = (await app.daemon.data()).tendies.find(
      (one) => one.id === app.tendy,
    )!.name;
    await waitFor(() =>
      expect(notices).toEqual([
        {
          words: `${name} has no run, so there is no conversation to compact`,
          tone: "error",
        },
      ]),
    );
    await sentAs("/compact keep the plan");
    await waitFor(async () =>
      expect(await app.people()).toEqual([
        sentRow("/compact keep the plan", ID_1),
      ]),
    );
    expect(notices).toHaveLength(1);
  });

  test("/compact while a run goes is refused on the page in the old words and nothing is asked", async () => {
    const app = await connected();
    await app.pause();
    const { notices } = await app.open(
      withReplies({
        ...hostingScript(HOSTING),
        "tendies.compact": () => {
          throw new Error(
            "The page attempted compaction while a turn was running",
          );
        },
      }),
    );
    await sentAs("/compact");
    await waitFor(() =>
      expect(notices).toEqual([
        { words: "Compact after the current run settles.", tone: "error" },
      ]),
    );
    expect(body().queryByText("/compact")).toBeNull();
  });

  test("/reload goes to the program as the person's words after the run when its list holds reload; it is refused in the old words when the list lacks it, while a run goes, and while the program compacts", async () => {
    const app = await connected();
    const data = await app.daemon.data();
    await app.pause();
    drawTalk(
      {
        ...app.client,
        call: withReplies(hostingScript(RELOADS))(app.client.call),
      },
      app.tendy,
      data,
      NOWHERE,
      seqIds(),
      NOT_POINTING,
    );
    await body().findByRole("button", { name: /Runs on Claude Code/ });
    const field = await sentAs("/reload");
    expect(
      (await body().findByText("Waits for the turn to end")).closest(
        "[data-queued]",
      )?.textContent,
    ).toBe("/reloadWaits for the turn to endSteer nowTake back");
    app.program.carryOn();
    await waitFor(async () =>
      expect((await app.people()).at(-1)).toEqual(sentRow("/reload", ID_1)),
    );
    expect(field.value).toBe("");
    cleanup();
    const refusals = async (
      hosting: TendyHosting,
      tendy: TendyId,
      data: Data,
    ): Promise<readonly Notice[]> => {
      const { notices } = talking(
        { ...hostingScript(hosting), "tendies.say": () => answered(SAID) },
        tendy,
        data,
        [],
      );
      await body().findByRole("button", { name: /Runs on Claude Code/ });
      await sentAs("/reload");
      await waitFor(() => expect(notices.length).toBe(1));
      expect(body().queryByText("/reload")).toBeNull();
      cleanup();
      return notices;
    };
    expect([
      await refusals(HOSTING, REED, fixture()),
      await refusals(RELOADS, MOSS, fixture()),
      await refusals(
        RELOADS,
        REED,
        resting(fixture(), REED, {
          kind: "working",
          verb: "compacting",
          silentFor: null,
        }),
      ),
    ]).toEqual([
      [{ words: "The program declares no reload command.", tone: "error" }],
      [{ words: "Reload after the current run settles.", tone: "error" }],
      [
        {
          words: "Wait for the program to finish compacting before reloading.",
          tone: "error",
        },
      ],
    ]);
  });

  test("Steer now is left off a queued row where the program cannot steer, and offered where it can", async () => {
    const queued: readonly QueuedSay[] = [
      {
        id: ID_1,
        words: "and also this",
        files: [],
        pointed: [],
        waits: { kind: "queued" },
        from: { kind: "person" },
        about: { kind: "nothing" },
      },
    ];
    talking(hostingScript(HOSTING), REED, fixture(), [], queued);
    await waitFor(() =>
      expect(
        (document.querySelector("[data-queued]") as HTMLElement).textContent,
      ).toBe("and also thisWaits for the turn to endTake back"),
    );
    cleanup();
    talking(
      hostingScript({
        ...HOSTING,
        runsOn: {
          program: ProgramName.spelled("pi"),
          credential: null,
          model: null,
          modelShown: null,
          effort: null,
        },
        programs: [
          { name: ProgramName.spelled("pi"), kind: "pi", shown: "Pi" },
        ],
        can: { steer: true, compact: true },
      }),
      REED,
      fixture(),
      [],
      queued,
    );
    await body().findByRole("button", { name: /Runs on Pi/ });
    await waitFor(() =>
      expect(
        (document.querySelector("[data-queued]") as HTMLElement).textContent,
      ).toBe("and also thisWaits for the turn to endSteer nowTake back"),
    );
  });

  test("@ lists the other Tendies on the page by name, never the one typing, and completes the name at the caret", async () => {
    talking(hostingScript(HOSTING), REED, fixture(), []);
    const field = await typed("ask @l");
    const names = [
      ...body()
        .getByRole("listbox", { name: "Tendies" })
        .querySelectorAll("[role=option]"),
    ].map((row) => row.textContent);
    expect(names).toEqual(["@Linden", "@Maple", "@Willow"]);
    fireEvent.keyDown(field, { key: "ArrowDown" });
    fireEvent.keyDown(field, { key: "Enter" });
    expect(field.value).toBe("ask @Maple ");
  });
});

describe("Tendies named in the conversation's replies", () => {
  test("a reply naming a Tendy on the page draws its chip, and a click or a ⌘ click opens it as a board row's click does", async () => {
    const { acts } = talking(hostingScript(HOSTING), REED, fixture(), [
      {
        kind: "agent",
        words: "Ask Fern, then t-moss.",
        ended: { kind: "whole" },
      },
    ]);
    const chips = await waitFor(() => {
      const found = [
        ...document.querySelectorAll<HTMLElement>("[data-tendy-ref]"),
      ];
      if (found.length < 2) throw new Error("no chips yet");
      return found;
    });
    expect(chips.map((chip) => chip.textContent)).toEqual(["Fern", "Moss"]);
    fireEvent.click(chips[0]!);
    fireEvent.click(chips[1]!, { metaKey: true });
    expect(acts).toEqual([
      { kind: "open", subject: { kind: "tendy", tendy: FERN } },
      { kind: "open", subject: { kind: "tendy", tendy: MOSS } },
    ]);
  });
});

describe("going back to an earlier message", () => {
  const TALK: readonly TranscriptRow[] = [
    {
      kind: "person",
      words: "put jam on the shelf",
      id: null,
      files: [],
      pointed: [],
      how: { kind: "typed", from: "here" },
    },
    { kind: "agent", words: "Jam is on the shelf.", ended: { kind: "whole" } },
    {
      kind: "mail",
      from: { kind: "person" },
      words: "and the honey",
      about: { kind: "nothing" },
    },
    {
      kind: "person",
      words: "now the honey",
      id: null,
      files: [],
      pointed: [],
      how: { kind: "typed", from: "here" },
    },
    { kind: "agent", words: "Honey is up.", ended: { kind: "whole" } },
  ];
  const WENT: Frame = answered({
    kind: "done",
    done: { wentBack: "now the honey" },
  });
  const NOT_BACK =
    "That message no longer stands: the conversation already went back before it.";
  const REFUSED: Frame = answered({
    kind: "refused",
    refusal: { kind: { kind: "invalid" }, why: NOT_BACK },
  });
  const SAID: Frame = answered({ kind: "done", done: { said: true } });
  const AFTER: LiveLine = {
    kind: "stand",
    epoch: "e-2",
    n: 6,
    page: {
      rows: [
        ...rowsOf(TALK.slice(0, 3)),
        {
          n: 5,
          at: "2026-11-11T11:40:00.000Z",
          row: { kind: "wentBack", before: 3 },
        },
      ],
      older: null,
      newer: null,
    },
    open: [],
    queued: [],
  };

  const pencils = (): readonly string[] =>
    [...document.querySelectorAll<HTMLElement>("[data-entry-key]")]
      .filter(
        (row) =>
          within(row).queryByRole("button", { name: "Edit message" }) !== null,
      )
      .map((row) => row.getAttribute("data-entry-key")!);
  const entries = (): readonly string[] =>
    [...document.querySelectorAll<HTMLElement>("[data-entry-key]")].map((row) =>
      row.getAttribute("data-entry-key")!,
    );
  const press = (n: string): void => {
    fireEvent.click(
      within(
        document.querySelector<HTMLElement>(`[data-entry-key="${n}"]`)!,
      ).getByRole("button", { name: "Edit message" }),
    );
  };
  const restoring = (): boolean =>
    body().queryByText("Restoring earlier message…") !== null;
  const history = async (startOver = false) => {
    const app = await connected();
    const turn = async (words: string, text: string) => {
      app.program.play([{ kind: "say", text }]);
      expect((await app.say(words)).kind).toBe("done");
      await eventually(
        app.daemons,
        app.rows,
        (rows) =>
          rows.at(-1)?.kind === "turn" &&
          rows.some((row) => row.kind === "agent" && row.words === text),
      );
    };
    if (startOver) {
      await turn("before", "Old reply");
      expect(
        (
          await app.daemon.call(
            "tendies.startOver",
            { tendy: app.tendy },
            PERSON,
          )
        ).kind,
      ).toBe("done");
    }
    await turn("put jam on the shelf", "Jam is on the shelf.");
    await turn("now the honey", "Honey is up.");
    return app;
  };

  test("the pencil stands on the person's own messages only, never on mail, never before the last start over, and on none while the Tendy works", async () => {
    const { show } = talking({}, REED, fixture(), [
      {
        kind: "person",
        words: "before",
        id: null,
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      },
      { kind: "startedOver" },
      ...TALK,
    ]);
    await waitFor(() => expect(pencils()).toEqual(["2", "5"]));
    show(
      resting(fixture(), REED, {
        kind: "working",
        verb: "shelving",
        silentFor: null,
      }),
    );
    await waitFor(() => expect(pencils()).toEqual([]));
    show(
      resting(fixture(), REED, {
        kind: "waitingOnYou",
        ask: GO_ON.id,
        since: "2026-11-11T11:00:00.000Z",
      }),
    );
    expect(pencils()).toEqual([]);
    show(fixture());
    await waitFor(() => expect(pencils()).toEqual(["2", "5"]));
  });

  test("a press takes the later rows out of view at once, says Restoring earlier message… over the box, puts the message's words in the box, and a second press asks nothing more", async () => {
    const { client, notices } = talking(
      { "tendies.goBack": () => WENT },
      REED,
      fixture(),
      TALK,
    );
    await waitFor(() => expect(pencils()).toEqual(["0", "3"]));
    const release = client.holds();
    const pencil = within(
      document.querySelector<HTMLElement>(`[data-entry-key="3"]`)!,
    ).getByRole("button", { name: "Edit message" });
    act(() => {
      fireEvent.click(pencil);
      fireEvent.click(pencil);
    });
    expect([entries(), restoring(), (await box()).value, pencils()]).toEqual([
      ["0", "1", "2"],
      true,
      "now the honey",
      [],
    ]);
    const field = await typed("/fork");
    fireEvent.keyDown(field, { key: "Enter" });
    await act(async () => {
      fireEvent.keyDown(field, { key: "Enter" });
    });
    expect(notices).toEqual([
      { words: "Edit after the current run settles.", tone: "error" },
    ]);
    release();
    await waitFor(() => expect(restoring()).toBe(false));
    expect(body().getAllByText("put jam on the shelf")).toHaveLength(1);
    expect(entries()).toEqual(["0", "1", "2"]);
    act(() => client.tell(AFTER));
    await waitFor(() => expect(entries()).toEqual(["0", "1", "2", "5"]));
    expect([
      body()
        .getByText("Went back to an earlier point in the conversation")
        .closest("[data-entry-key]")
        ?.getAttribute("data-entry-key"),
      pencils(),
    ]).toEqual(["5", ["0"]]);
  });

  test("words sent while it goes back wait in the page and go, in order, once the call is answered", async () => {
    const app = await history();
    const gate = Promise.withResolvers<void>();
    await app.open((call) => async (name, input) => {
      if (name === "tendies.goBack") await gate.promise;
      return call(name, input);
    });
    await waitFor(() => expect(pencils()).toHaveLength(2));
    const before = await app.rows();
    const first = (await app.people())[0]!;
    const target = pencils()[1]!;
    press(target);
    for (const words of ["the honey, but runny", "and a spoon"]) {
      const field = await typed(words);
      fireEvent.keyDown(field, { key: "Enter" });
    }
    expect([
      await app.rows(),
      body().getByText("and a spoon").closest("[data-entry-key]"),
      (await box()).value,
    ]).toEqual([before, null, ""]);
    gate.resolve();
    await waitFor(async () =>
      expect(
        (await app.rows()).filter(
          (row) => row.kind === "person" || row.kind === "wentBack",
        ),
      ).toEqual([
        first,
        { kind: "wentBack", before: Number(target) },
        sentRow("the honey, but runny", SayId.spelled("id-3")),
        sentRow("and a spoon", SayId.spelled("id-4")),
      ]),
    );
  });

  test("a file sent while it goes back keeps filling its ring", async () => {
    const back = Promise.withResolvers<void>();
    const pieces = [1, 2].map(() => Promise.withResolvers<void>());
    const held = [...pieces];
    talkingThrough(
      { "tendies.goBack": () => REFUSED, ...uploadsKeeper().script },
      (call) => async (name, input) => {
        if (name === "tendies.goBack") await back.promise;
        if (name === "files.append") await held.shift()?.promise;
        return call(name, input);
      },
      REED,
      fixture(),
      TALK,
      [],
      NOWHERE,
    );
    await waitFor(() => expect(pencils()).toEqual(["0", "3"]));
    press("3");
    const field = await typed("look at this");
    fireEvent.paste(field, {
      clipboardData: {
        items: [
          {
            kind: "file",
            getAsFile: () =>
              new File([new Uint8Array(SEND_PIECE_BYTES * 2)], "film.mp4", {
                type: "video/mp4",
              }),
          },
        ],
      },
    });
    await waitFor(() =>
      expect(document.querySelector("[data-box-files]")).not.toBeNull(),
    );
    fireEvent.keyDown(field, { key: "Enter" });
    const filled = () =>
      body().queryByRole("progressbar")?.getAttribute("aria-valuenow");
    await waitFor(() => expect(filled()).toBe("0"));
    pieces[0]!.resolve();
    await waitFor(() => expect(filled()).toBe("50"));
    pieces[1]!.resolve();
    await waitFor(() => expect(filled()).toBeUndefined());
    expect([restoring(), body().queryByText("512 KB") !== null]).toEqual([
      true,
      true,
    ]);
    back.resolve();
    await waitFor(() => expect(restoring()).toBe(false));
  });

  test("a refusal brings the rows back, says the daemon's words in the old place, and returns the old draft and the words sent meanwhile to the box", async () => {
    const { client } = talking(
      {
        "tendies.goBack": () => REFUSED,
        "tendies.say": () => SAID,
        ...uploadsKeeper().script,
      },
      REED,
      fixture(),
      TALK,
    );
    const chips = (): number =>
      document.querySelectorAll("[data-box-files] [data-file-chip]").length;
    await waitFor(() => expect(pencils()).toEqual(["0", "3"]));
    fireEvent.paste(await typed("half a thought"), {
      clipboardData: {
        items: [
          {
            kind: "file",
            getAsFile: () =>
              new File(["png"], "shot.png", { type: "image/png" }),
          },
        ],
      },
    });
    await waitFor(() => expect(chips()).toBe(1));
    const release = client.holds();
    press("3");
    const field = await typed("the honey, but runny");
    fireEvent.keyDown(field, { key: "Enter" });
    expect(chips()).toBe(0);
    release();
    await waitFor(() =>
      expect(body().getByRole("alert").textContent).toBe(NOT_BACK),
    );
    expect([
      entries(),
      restoring(),
      field.value,
      chips(),
      within(body().getByRole("log")).queryByText("the honey, but runny"),
      pencils(),
    ]).toEqual([
      ["0", "1", "2", "3", "4"],
      false,
      "half a thought\n\nthe honey, but runny",
      1,
      null,
      ["0", "3"],
    ]);
  });

  test("a draft in the box is stashed, not lost, and words typed while it goes back win over the message's", async () => {
    const app = await history();
    const gate = Promise.withResolvers<void>();
    const { view } = await app.open();
    await waitFor(() => expect(pencils()).toHaveLength(2));
    await typed("half a thought");
    press(pencils()[1]!);
    await waitFor(() => expect(restoring()).toBe(false));
    expect([
      (await box()).value,
      [...document.querySelectorAll("[data-stashed]")].map(
        (chip) => chip.textContent,
      ),
    ]).toEqual(["now the honey", ["stashed · half a thought"]]);
    view.unmount();
    await app.open((call) => async (name, input) => {
      if (name === "tendies.goBack") await gate.promise;
      return call(name, input);
    });
    await waitFor(() => expect(pencils()).toHaveLength(1));
    press(pencils()[0]!);
    await typed("jam, but apricot");
    gate.resolve();
    await waitFor(() => expect(restoring()).toBe(false));
    expect((await box()).value).toBe("jam, but apricot");
    await waitFor(async () =>
      expect(await app.client.call("tendies.draft", { tendy: app.tendy })).toBe(
        "jam, but apricot",
      ),
    );
  });

  test("a draft of another screen that going back replaced before this one read it is in the stash", async () => {
    const app = await history();
    const gate = Promise.withResolvers<void>();
    await app.client.call("tendies.keepDraft", {
      tendy: app.tendy,
      draft: "written on the phone",
    });
    await app.open((call) => async (name, input) => {
      if (name === "tendies.heldDraft") await gate.promise;
      return call(name, input);
    });
    await waitFor(() => expect(pencils()).toHaveLength(2));
    press(pencils()[1]!);
    await waitFor(() =>
      expect(
        [...document.querySelectorAll("[data-stashed]")].map(
          (chip) => chip.textContent,
        ),
      ).toEqual(["stashed · written on the phone"]),
    );
    gate.resolve();
    await act(async () => {});
    expect((await box()).value).toBe("now the honey");
  });

  test("a draft in the box outlives a going back that the computer did but whose answer was lost", async () => {
    const app = await history();
    const went = Promise.withResolvers<string>();
    const kept = () => app.client.call("tendies.draft", { tendy: app.tendy });
    const { clock } = await app.open((call) => async (name, input) => {
      const answer = await call(name, input);
      if (name !== "tendies.goBack") return answer;
      went.resolve(String(await kept()));
      return refusal("unreachable", "the answer was lost");
    });
    await waitFor(() => expect(pencils()).toHaveLength(2));
    await typed("half a thought");
    await act(async () => clock.advance(DRAFT_SAVE_MS));
    await waitFor(async () => expect(await kept()).toBe("half a thought"));
    press(pencils()[1]!);
    const left = await went.promise;
    for (let turn = 0; turn < 6; turn += 1)
      await act(async () => {
        clock.advance(DRAFT_SAVE_MS);
        await kept();
      });
    expect([left, (await box()).value, await kept()]).toEqual([
      "now the honey",
      "half a thought",
      "half a thought",
    ]);
  });

  test("/fork opens Fork from a message on the messages a pencil stands on, newest first and none before the last start over, and choosing one goes back to it", async () => {
    const app = await history(true);
    await app.open();
    await waitFor(() => expect(pencils()).toHaveLength(2));
    const target = Number(pencils()[0]);
    const field = await typed("/fork");
    if (body().queryByRole("listbox", { name: "Commands" }) !== null)
      fireEvent.keyDown(field, { key: "Enter" });
    await act(async () => {
      fireEvent.keyDown(field, { key: "Enter" });
    });
    const list = await body().findByRole("listbox", {
      name: "Fork from a message",
    });
    expect(
      within(list)
        .getAllByRole("option")
        .map((one) => one.textContent),
    ).toEqual(["now the honey", "put jam on the shelf"]);
    fireEvent.keyDown(field, { key: "ArrowDown" });
    await act(async () => {
      fireEvent.keyDown(field, { key: "Enter" });
    });
    await waitFor(async () =>
      expect((await app.rows()).at(-1)).toEqual({
        kind: "wentBack",
        before: target,
      }),
    );
    expect([field.value, pencils(), restoring()]).toEqual([
      "put jam on the shelf",
      [],
      false,
    ]);
    expect((await app.people()).map((row) => row.words)).toEqual(["before"]);
    expect([
      body().queryByRole("listbox", { name: "Fork from a message" }),
      body().queryByText("/fork"),
    ]).toEqual([null, null]);
  });

  test("/fork is refused in the old words while the Tendy works and where there is no message yet, and asks nothing", async () => {
    const working = talking({}, MOSS, fixture(), TALK);
    const sent = async (): Promise<void> => {
      const field = await typed("/fork");
      if (body().queryByRole("listbox", { name: "Commands" }) !== null)
        fireEvent.keyDown(field, { key: "Enter" });
      await act(async () => {
        fireEvent.keyDown(field, { key: "Enter" });
      });
    };
    await sent();
    await waitFor(() =>
      expect(working.notices).toEqual([
        { words: "Edit after the current run settles.", tone: "error" },
      ]),
    );
    cleanup();
    const empty = talking({}, REED, fixture(), [
      { kind: "agent", words: "Hello.", ended: { kind: "whole" } },
    ]);
    await waitFor(() => expect(entries()).toEqual(["0"]));
    await sent();
    await waitFor(() =>
      expect(empty.notices).toEqual([
        {
          words: "There is no previous message to fork from yet.",
          tone: "error",
        },
      ]),
    );
    expect([
      entries(),
      restoring(),
      body().queryByRole("listbox", { name: "Fork from a message" }),
    ]).toEqual([["0"], false, null]);
  });
});

describe("a program's widgets above and below the box", () => {
  const PLAN = {
    key: "plan",
    placement: "above",
    lines: ["Plan (2 steps)", "✓ done read the shelf", "○ next stock the jars"],
  } as const;
  const CLOCK = {
    key: "clock",
    placement: "below",
    lines: ["09:12 tick"],
  } as const;
  const LONG = {
    key: "log",
    placement: "above",
    lines: Array.from({ length: 14 }, (_, at) => `line ${at + 1}`),
  } as const;

  const widgetNamed = (name: string): Promise<HTMLElement> =>
    body().findByRole("region", { name });

  test("each sits on its side of the box, titled by its heading with its count or else by its key, its lines read as states and stamps", async () => {
    talking(
      hostingScript({ ...HOSTING, widgets: [PLAN, CLOCK] }),
      REED,
      fixture(),
      [],
    );
    const plan = await widgetNamed("Plan");
    const clock = await widgetNamed("clock");
    const composer = document.querySelector("[data-composer]")!;
    expect([
      Boolean(
        plan.compareDocumentPosition(composer) &
        Node.DOCUMENT_POSITION_FOLLOWING,
      ),
      Boolean(
        clock.compareDocumentPosition(composer) &
        Node.DOCUMENT_POSITION_PRECEDING,
      ),
    ]).toEqual([true, true]);
    expect([
      within(plan).getByRole("button").textContent,
      [...plan.querySelectorAll("[data-line-state]")].map((one) =>
        one.getAttribute("data-line-state"),
      ),
      clock.textContent,
    ]).toEqual(["Plansteps 2", ["returned", "queued"], "clock09:12tick"]);
  });

  test("a fold is kept by its key and outlasts a new reading of the widgets", async () => {
    let widgets: TendyHosting["widgets"] = [PLAN];
    const { show } = talking(
      { "tendies.hosting": () => answered({ ...HOSTING, widgets }) },
      REED,
      fixture(),
      [],
    );
    fireEvent.click(within(await widgetNamed("Plan")).getByRole("button"));
    widgets = [
      { ...PLAN, lines: [...PLAN.lines, "◉ working on the lids"] },
      CLOCK,
    ];
    show({ ...fixture() });
    await widgetNamed("clock");
    const plan = await widgetNamed("Plan");
    expect([
      plan.getAttribute("data-widget-fold"),
      plan.querySelector("[data-widget-lines]"),
    ]).toEqual(["folded", null]);
  });

  test("past ten lines it shows ten and opens to the whole and back", async () => {
    talking(
      hostingScript({ ...HOSTING, widgets: [LONG] }),
      REED,
      fixture(),
      [],
    );
    const log = await widgetNamed("log");
    const lines = () =>
      [...log.querySelectorAll("[data-widget-lines] pre")].length;
    const ten = lines();
    fireEvent.click(
      within(log).getByRole("button", { name: "Show complete widget" }),
    );
    const all = lines();
    fireEvent.click(
      within(log).getByRole("button", { name: "Show fewer widget lines" }),
    );
    expect([ten, all, lines()]).toEqual([10, 14, 10]);
  });

  test("a Tendy whose program printed none shows no widget block", async () => {
    talking(hostingScript(HOSTING), REED, fixture(), []);
    await box();
    expect(document.querySelector("[data-widget-placement]")).toBeNull();
  });
});

describe("the skills line at the foot of the / menu", () => {
  const PI = ProgramName.spelled("pi");
  const foot = (): string =>
    document.querySelector("[data-menu] [data-menu-foot]")?.textContent ?? "";

  test("names Tend's skills and the program's own by the program's name, and says nothing for a program that does not tell them apart", async () => {
    const commands: TendyHosting["commands"] = [
      { name: "reload", description: null, kind: "command" },
      { name: "skill:gardening", description: null, kind: "tendSkill" },
      { name: "skill:tidy", description: null, kind: "ownSkill" },
    ];
    talking(
      hostingScript({
        ...HOSTING,
        runsOn: {
          program: PI,
          credential: null,
          model: null,
          modelShown: null,
          effort: null,
        },
        commands,
      }),
      REED,
      fixture(),
      [],
    );
    await typed("/");
    await waitFor(() =>
      expect(foot()).toBe(
        "Guidance this process registered from Tend: gardening; pi's own skills: tidy — registration only, not proof a model read or followed it.",
      ),
    );
    cleanup();
    talking(
      hostingScript({
        ...HOSTING,
        commands: [{ name: "review", description: null, kind: "unsaid" }],
      }),
      REED,
      fixture(),
      [],
    );
    await typed("/");
    await body().findByRole("listbox", { name: "Commands" });
    expect(foot()).toBe("");
  });
});

describe("carrying an interrupted turn on", () => {
  const STOPPED: TendyHosting = { ...HOSTING, continues: true };
  const quiet = (): Data => ({ ...fixture(), waiting: [] });
  const press = (): HTMLButtonElement =>
    body().getByRole("button", {
      name: "Continue interrupted turn",
    }) as HTMLButtonElement;

  test("Continue resumes the interrupted turn once even when pressed again while it goes", async () => {
    const app = await connected();
    await app.pause();
    expect(
      (await app.daemon.call("tendies.stop", { tendy: app.tendy }, PERSON))
        .kind,
    ).toBe("stopped");
    app.program.play([{ kind: "say", text: "Finished the job" }]);
    const gate = Promise.withResolvers<void>();
    await app.open((call) => async (name, input) => {
      if (name === "tendies.continue") await gate.promise;
      return call(name, input);
    });
    await waitFor(() =>
      expect(press().getAttribute("aria-label")).toBe(
        "Continue interrupted turn",
      ),
    );
    fireEvent.click(press());
    await waitFor(() => expect(press().disabled).toBe(true));
    fireEvent.click(press());
    gate.resolve();
    await body().findByText("Finished the job");
    expect(
      (await app.rows()).filter(
        (row) => row.kind === "turn" && row.edge === "opened",
      ),
    ).toHaveLength(2);
    expect(
      body().queryByRole("button", { name: "Continue interrupted turn" }),
    ).toBeNull();
  });

  test("Continue says its whole action in the kit's tooltip and its name, Continue interrupted turn, with no key since none continues a turn, and no native title", async () => {
    talking(hostingScript(STOPPED), REED, quiet(), []);
    const shown = await waitFor(() =>
      body().getByRole("button", { name: "Continue interrupted turn" }),
    );
    fireEvent.focus(shown);
    expect([
      (await body().findByRole("tooltip")).textContent,
      shown.getAttribute("title"),
    ]).toEqual(["Continue interrupted turn", null]);
  });

  test("a Tendy whose turn the restart cut off is offered Continue, though no stop of a hand interrupted it", async () => {
    talking(
      hostingScript(STOPPED),
      REED,
      resting(quiet(), REED, {
        kind: "stoppedByDaemon",
        revival: { kind: "untried" },
      }),
      [],
    );
    await waitFor(() =>
      expect(press().getAttribute("aria-label")).toBe(
        "Continue interrupted turn",
      ),
    );
  });

  test("with words in the box it is the send press again", async () => {
    talking(hostingScript(STOPPED), REED, quiet(), []);
    await waitFor(() => press());
    await typed("the honey first");
    expect([
      body().queryByRole("button", { name: "Continue interrupted turn" }),
      body().getByRole("button", { name: "Send" }) !== null,
    ]).toEqual([null, true]);
  });

  test("is not offered when nothing was interrupted, while the Tendy works, while an ask of it is open, or while a message to it waits", async () => {
    talking(hostingScript(HOSTING), REED, quiet(), []);
    await box();
    const nothing = body().queryByRole("button", {
      name: "Continue interrupted turn",
    });
    cleanup();
    talking(
      hostingScript(STOPPED),
      REED,
      resting(quiet(), REED, {
        kind: "working",
        verb: "working",
        silentFor: null,
      }),
      [],
    );
    await box();
    const working = body().queryByRole("button", {
      name: "Continue interrupted turn",
    });
    cleanup();
    talking(
      hostingScript(STOPPED),
      REED,
      { ...asking([GO_ON]), waiting: [] },
      [],
    );
    await box();
    const asked = body().queryByRole("button", {
      name: "Continue interrupted turn",
    });
    cleanup();
    talking(hostingScript(STOPPED), REED, fixture(), []);
    await box();
    expect(
      [
        nothing,
        working,
        asked,
        body().queryByRole("button", { name: "Continue interrupted turn" }),
      ].map((one) => one === null),
    ).toEqual([true, true, true, true]);
  });

  test("a refusal is told as a notice", async () => {
    const { notices } = talking(
      {
        ...hostingScript(STOPPED),
        "tendies.continue": () =>
          answered({
            kind: "refused",
            refusal: {
              kind: { kind: "invalid" },
              why: "No turn of Thistle was interrupted, so there is nothing to continue.",
            },
          }),
      },
      REED,
      quiet(),
      [],
    );
    await waitFor(() => press());
    fireEvent.click(press());
    await waitFor(() =>
      expect(notices).toEqual([
        {
          words:
            "No turn of Thistle was interrupted, so there is nothing to continue.",
          tone: "error",
        },
      ]),
    );
  });
});

describe("a Tendy held with every rung of its ladder spent", () => {
  test("says it waits for an agent and until when, or for a sign-in of the account on the Tendy's machine, under the rows, and says nothing of it once it moves on", async () => {
    const waited = [];
    for (const until of [
      { kind: "at", at: "2026-11-11T21:00:00.000Z" },
      { kind: "checking" },
      { kind: "signIn", account: "moss" },
    ] as const) {
      talking(
        hostingScript(HOSTING),
        REED,
        resting(fixture(), REED, { kind: "held", until }),
        [],
      );
      await box();
      waited.push(
        document.querySelector("[data-waiting-for-agent]")?.textContent ?? null,
      );
      cleanup();
    }
    talking(hostingScript(HOSTING), REED, fixture(), []);
    await box();
    waited.push(document.querySelector("[data-waiting-for-agent]"));
    expect(waited).toEqual([
      "Waiting for an agent: free again at 21:00",
      "Waiting for an agent: no end known",
      "Waiting for a sign-in: moss is signed out on the machine you sit at. Settings › Accounts and secrets signs it in.",
      null,
    ]);
  });
});

describe("a Tendy Tend stopped mid-turn", () => {
  const line = (): string | null =>
    document.querySelector("[data-stopped-by-daemon]")?.textContent ?? null;

  test("says the same line whether Continue is there or words are in the box, and says nothing of it otherwise", async () => {
    talking(
      hostingScript({ ...HOSTING, continues: true }),
      REED,
      resting({ ...fixture(), waiting: [] }, REED, {
        kind: "stoppedByDaemon",
        revival: { kind: "untried" },
      }),
      [],
    );
    await waitFor(() =>
      body().getByRole("button", { name: "Continue interrupted turn" }),
    );
    const offered = line();
    await typed("the honey first");
    const typing = line();
    cleanup();
    talking(hostingScript(HOSTING), REED, fixture(), []);
    await box();
    expect([offered !== null, typing === offered, line()]).toEqual([
      true,
      true,
      null,
    ]);
  });
});

describe("the conversation draws each program's mark from the kinds its hosting lists for the garden's programs", () => {
  const KEPT = [
    {
      name: ProgramName.spelled("old-claude"),
      kind: "claude-code",
      shown: "Claude Code",
    },
    { name: ProgramName.spelled("work-pi"), kind: "pi", shown: "Pi" },
  ];
  const on = (program: string) => ({
    program: ProgramName.spelled(program),
    credential: null,
    model: null,
    modelShown: null,
    effort: null,
  });
  const ON_PI: TendyHosting = {
    ...HOSTING,
    runsOn: on("work-pi"),
    programs: KEPT,
  };
  const BACK_ON_CLAUDE: TendyHosting = {
    ...HOSTING,
    runsOn: on("old-claude"),
    programs: KEPT,
  };
  const switchMarks = async (): Promise<readonly string[]> => {
    await waitFor(() =>
      expect(
        document.querySelectorAll("[data-switch-routes] [data-route-said]")
          .length,
      ).toBe(2),
    );
    return [
      ...document.querySelectorAll("[data-switch-routes] [data-route-said]"),
    ].map(markBeside);
  };

  test("the route press draws its mark and name from hosting even while the model list is pending", async () => {
    const ready = Promise.withResolvers<void>();
    talkingThrough(
      hostingScript(ON_PI),
      (call) => async (name, input) => {
        if (name === "tendies.picks") await ready.promise;
        return call(name, input);
      },
      REED,
      fixture(),
      [],
      [],
      NOWHERE,
    );
    const press = await body().findByRole("button", {
      name: /^Choose the program and model\. Runs on Pi/,
    });
    await waitFor(() => expect(markBeside(press)).toBe(markOf("pi")));
    ready.resolve();
  });

  test("both sides of a switch between two kept programs carry their own marks, the same before and after the Tendy moves back", async () => {
    const switched: TranscriptRow = {
      kind: "switched",
      from: on("old-claude"),
      to: on("work-pi"),
      why: "pinned",
      frees: null,
      said: null,
      handed: null,
      caveats: [],
    };
    talking(hostingScript(ON_PI), REED, fixture(), [switched]);
    await waitFor(async () =>
      expect(await switchMarks()).toEqual([
        markOf("claude-code"),
        markOf("pi"),
      ]),
    );
    cleanup();
    talking(hostingScript(BACK_ON_CLAUDE), REED, fixture(), [switched]);
    await waitFor(async () =>
      expect(await switchMarks()).toEqual([
        markOf("claude-code"),
        markOf("pi"),
      ]),
    );
  });

  test("a side naming a program the garden no longer keeps draws the plain glyph beside its name", async () => {
    talking(hostingScript(ON_PI), REED, fixture(), [
      {
        kind: "switched",
        from: on("gone-codex"),
        to: on("work-pi"),
        why: "pinned",
        frees: null,
        said: null,
        handed: null,
        caveats: [],
      },
    ]);
    await waitFor(async () =>
      expect(await switchMarks()).toEqual([PLAIN, markOf("pi")]),
    );
    expect(
      document.querySelector("[data-switch-routes]")?.textContent,
    ).toContain("gone-codex");
  });
});

describe("a row that cannot draw", () => {
  const BROKEN = {
    kind: "mail",
    from: null,
    words: "the crate went missing",
    about: { kind: "nothing" },
  } as unknown as TranscriptRow;

  test("costs only its own line: the other rows and the asks draw, and the box still takes words and sends them", async () => {
    talking(
      { "tendies.say": () => answered({ kind: "done", done: { said: true } }) },
      REED,
      asking([GO_ON]),
      [ROWS[0]!, BROKEN, ROWS[4]!],
    );
    const field = await box();
    const shown = [
      body().getByText("put jam on the shelf") !== null,
      body().getByText("Jam is on the shelf.") !== null,
      document.querySelector(
        `[data-conversation-asks] [data-ask="${GO_ON.id}"]`,
      ) !== null,
      body()
        .getAllByRole("alert")
        .map(
          (alert) =>
            alert.textContent?.startsWith("This row could not draw: ") ?? false,
        ),
    ];
    fireEvent.change(field, { target: { value: "where is the crate" } });
    await act(async () => {
      fireEvent.keyDown(field, { key: "Enter" });
    });

    expect([
      shown,
      field.value,
      body().getAllByText("where is the crate").length,
      body().queryByRole("status", { name: "Sending" }),
    ]).toEqual([[true, true, true, [true]], "", 1, null]);
  });
});

test("@ in a Tendy's box offers the Tendies a person reads, never a Safety reviewer", async () => {
  talking({}, FERN, fixture(), []);
  const field = await box();
  const offered = async (typed: string): Promise<readonly string[]> => {
    await act(
      async () =>
        void fireEvent.input(field, {
          target: {
            value: typed,
            selectionStart: typed.length,
            selectionEnd: typed.length,
          },
        }),
    );
    return [
      ...(body()
        .queryByRole("listbox", { name: "Tendies" })
        ?.querySelectorAll("[role=option]") ?? []),
    ].map((row) => row.textContent ?? "");
  };
  expect([
    await offered("ask @po"),
    await offered("ask @al"),
    await offered("ask @ta"),
  ]).toEqual([["@Poppy"], [], []]);
});

test("@ offers a Backyard only while it has something to show", async () => {
  const offered = async (data: Data): Promise<readonly string[]> => {
    talking({}, FERN, data, []);
    const field = await box();
    const typed = "ask @back";
    await act(
      async () =>
        void fireEvent.input(field, {
          target: {
            value: typed,
            selectionStart: typed.length,
            selectionEnd: typed.length,
          },
        }),
    );
    const names = body()
      .queryAllByRole("option")
      .map((row) => row.textContent ?? "");
    cleanup();
    return names;
  };
  expect([
    await offered(snoozedFixture()),
    await offered(leftBehindFixture()),
  ]).toEqual([["@Backyard"], []]);
});

describe("a forked Tendy's conversation shows the conversation it was forked from", () => {
  const POPPY = TendyId.spelled("t-poppy");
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
  const MOSSES: readonly TranscriptRow[] = [
    {
      kind: "agent",
      words: "I build the first shelf.",
      ended: { kind: "whole" },
    },
  ];
  const FORKED_AT = "2026-11-11T11:00:00.000Z";
  const pageOf = (
    starter: TendyId,
    name: string,
    rows: readonly TranscriptRow[],
    from: number,
    older: { readonly fork: TendyId; readonly row: number } | null,
  ) =>
    answered({
      kind: "read",
      starter,
      name,
      at: FORKED_AT,
      rows: rows.map((row, n) => ({
        n: from + n,
        at: "2026-11-11T10:30:00.000Z",
        row,
      })),
      older,
    });
  const entries = (within: Element): readonly string[] =>
    [...within.querySelectorAll("[data-entry-key], [data-above-entry]")].map(
      (one) => one.textContent ?? "",
    );
  const own = (log: HTMLElement): Element =>
    log.querySelector("[data-entry-key]")!;

  test("Fern's turns are drawn above Moss's first message, quieter, ending on one line at the join that names Fern and when Moss was forked, and nothing at the part's top; Fern's name opens Fern", async () => {
    const { acts } = talking(
      { "tendies.above": () => pageOf(FERN, "Fern", FERNS, 0, null) },
      MOSS,
      fixture(),
      MOSSES,
    );
    const part = await body().findByRole("region", {
      name: "Fern's conversation",
    });
    const log = body().getByRole("log", { name: "Transcript with Moss" });
    const line = part.querySelector("[data-above-line]")!;
    expect([
      line.textContent,
      part.lastElementChild === line,
      part.firstElementChild === line,
      entries(part),
      part.compareDocumentPosition(own(log)) & Node.DOCUMENT_POSITION_FOLLOWING,
      part.querySelector("[data-above-rows]")?.className.includes("opacity"),
    ]).toEqual([
      "Forked from Fern at 11:00 AM",
      true,
      false,
      ["10:30 AMplan the shelves", "10:30 AMThe plan has three shelves."],
      Node.DOCUMENT_POSITION_FOLLOWING,
      true,
    ]);
    fireEvent.click(within(part).getByRole("button", { name: "Fern" }));
    expect(acts).toEqual([
      { kind: "open", subject: { kind: "tendy", tendy: FERN } },
    ]);
  });

  test("a reader holding Moss's first message keeps Moss's message when more arrives, never Fern's message of the same number above it", async () => {
    const { client, scroll } = talking(
      { "tendies.above": () => pageOf(FERN, "Fern", FERNS, 0, null) },
      MOSS,
      fixture(),
      MOSSES,
    );
    await body().findByRole("region", { name: "Fern's conversation" });
    scroll.close = false;
    scroll.at = { row: 0, offset: -8 };
    fireEvent.scroll(body().getByRole("log", { name: "Transcript with Moss" }));
    act(() =>
      client.tell({
        kind: "change",
        n: 2,
        change: {
          kind: "row",
          row: {
            n: 1,
            at: "2026-11-11T11:31:00.000Z",
            row: {
              kind: "agent",
              words: "I build the second shelf.",
              ended: { kind: "whole" },
            },
          },
        },
      }),
    );
    await body().findByText("I build the second shelf.");
    expect([
      scroll.heldOn.length > 0,
      scroll.heldOn.every((entry) =>
        entry.textContent?.includes("I build the first shelf."),
      ),
    ]).toEqual([true, true]);
  });

  test("when Fern has ended, its name opens Fern's ended conversation", async () => {
    const BRACKEN = TendyId.spelled("t-bracken");
    const { acts } = talking(
      { "tendies.above": () => pageOf(BRACKEN, "Bracken", FERNS, 0, null) },
      MOSS,
      fixture(),
      MOSSES,
    );
    const part = await body().findByRole("region", {
      name: "Bracken's conversation",
    });
    fireEvent.click(within(part).getByRole("button", { name: "Bracken" }));
    expect(acts).toEqual([
      { kind: "readEnded", tendy: BRACKEN, name: "Bracken" },
    ]);
  });

  test("a Tendy that started fresh draws nothing above its own first message", async () => {
    talking(
      { "tendies.above": () => answered({ kind: "none" }) },
      MOSS,
      fixture(),
      MOSSES,
    );
    await body().findByText("I build the first shelf.");
    expect([
      document.querySelector("[data-above]"),
      document.querySelector("[data-above-unreadable]"),
      body().queryByText("Load earlier messages"),
    ]).toEqual([null, null, null]);
  });

  test("when the conversation it was forked from cannot be read, one line says so and Moss's own turns are drawn", async () => {
    talking(
      {
        "tendies.above": () =>
          answered({
            kind: "unreadable",
            why: "Fern's conversation could not be read, so what Moss was forked from is not shown.",
          }),
      },
      MOSS,
      fixture(),
      MOSSES,
    );
    const line = await waitFor(() => {
      const found = document.querySelector("[data-above-unreadable]");
      if (found === null) throw new Error("no line");
      return found;
    });
    expect([
      line.textContent,
      entries(body().getByRole("log", { name: "Transcript with Moss" })),
    ]).toEqual([
      "Fern's conversation could not be read, so what Moss was forked from is not shown.",
      ["11:30 AMI build the first shelf."],
    ]);
  });

  test("a long conversation above comes a page on open; scrolling up asks for the next page with its cursor", async () => {
    const script: Script = {
      "tendies.above": ({ at }) => {
        if (at === null)
          return pageOf(FERN, "Fern", FERNS, 60, { fork: MOSS, row: 60 });
        if (at.fork !== MOSS || at.row !== 60)
          return answered({ kind: "none" });
        return pageOf(
          FERN,
          "Fern",
          [
            {
              kind: "agent",
              words: "Shelves come first.",
              ended: { kind: "whole" },
            },
          ],
          59,
          null,
        );
      },
    };
    const { scroll } = talking(script, MOSS, fixture(), MOSSES);
    const part = await body().findByRole("region", {
      name: "Fern's conversation",
    });
    expect(entries(part)).toEqual([
      "10:30 AMplan the shelves",
      "10:30 AMThe plan has three shelves.",
    ]);
    await act(async () => reachEarlier(scroll));
    await waitFor(() => expect(entries(part).length).toBe(3));
    expect([entries(part), document.querySelector("[data-earlier]")]).toEqual([
      [
        "10:30 AMShelves come first.",
        "10:30 AMplan the shelves",
        "10:30 AMThe plan has three shelves.",
      ],
      null,
    ]);
  });

  test("a fork of a fork draws Fern's part, then Moss's part, then its own, each join with its own line, and each name opens its Tendy", async () => {
    const script: Script = {
      "tendies.above": (input) =>
        (input as { readonly at: unknown }).at === null
          ? pageOf(MOSS, "Moss", MOSSES, 0, { fork: MOSS, row: 2 })
          : pageOf(FERN, "Fern", FERNS, 0, null),
    };
    const { scroll } = talking(
      script,
      POPPY,
      {
        ...fixture(),
        tendies: [
          ...fixture().tendies,
          {
            ...fixture().tendies.find((one) => one.id === MOSS)!,
            id: POPPY,
            name: "Poppy",
          },
        ],
      },
      [
        {
          kind: "agent",
          words: "I split the honey shelf.",
          ended: { kind: "whole" },
        },
      ],
    );
    await body().findByRole("region", { name: "Moss's conversation" });
    await act(async () => reachEarlier(scroll));
    await body().findByRole("region", { name: "Fern's conversation" });
    const parts = [...document.querySelectorAll("[data-above]")].map((one) =>
      one.getAttribute("aria-label"),
    );
    const lines = [...document.querySelectorAll("[data-above-line]")].map(
      (one) => one.textContent,
    );
    expect([parts, lines]).toEqual([
      ["Fern's conversation", "Moss's conversation"],
      ["Moss forked from Fern at 11:00 AM", "Forked from Moss at 11:00 AM"],
    ]);
  });
});

describe("finding words in the conversation", () => {
  const field = () =>
    body().getByRole<HTMLInputElement>("searchbox", {
      name: "Find in messages",
    });
  const status = () =>
    within(body().getByRole("search")).getByRole("status").textContent;
  const looksUp = async (
    page: { readonly clock: ReturnType<typeof manualClock> },
    words: string,
  ): Promise<void> => {
    fireEvent.change(field(), { target: { value: words } });
    await act(async () => page.clock.advance(150));
  };
  const here = () =>
    document.querySelector("[data-found-here]")?.textContent ?? null;

  test("counts the messages that say them in the whole conversation, loaded or not, brings the newest to the page, then an older one the page had not loaded", async () => {
    const app = await connected();
    app.program.play([
      { kind: "say", text: "The *first* jam is quince." },
      ...Array.from({ length: 120 }, (_, n) => ({
        kind: "say" as const,
        text: `shelf ${n}`,
      })),
      { kind: "say", text: "The last jam is plum." },
    ]);
    await app.say("fill the shelves");
    await eventually(app.daemons, app.rows, (rows) =>
      rows.some((row) => row.kind === "agent" && row.words.includes("plum")),
    );
    const page = await app.open();
    await body().findByText("The last jam is plum.");
    const loadedAtFirst = body().queryByText(/jam is quince/) !== null;
    page.find();
    const focused = document.activeElement === field();
    await looksUp(page, "JAM is");
    await waitFor(() => expect(status()).toBe("1 of 2"));
    const newest = here();
    fireEvent.keyDown(field(), { key: "Enter" });
    await waitFor(() => expect(here()).toContain("quince"));
    const older = status();
    fireEvent.keyDown(field(), { key: "Enter", shiftKey: true });
    await waitFor(() => expect(here()).toContain("plum"));
    expect([
      loadedAtFirst,
      focused,
      newest?.includes("plum"),
      older,
      status(),
    ]).toEqual([false, true, true, "2 of 2", "1 of 2"]);
    await looksUp(page, "jam qunice");
    await waitFor(() => expect(status()).toBe("1 of 1 similar"));
    expect(here()).toContain("quince");
    await looksUp(page, "marmalade");
    await waitFor(() => expect(status()).toBe("No matches"));
    expect(here()).toBeNull();
  });

  test("Escape closes it, gives the message box its focus back and stops no run", async () => {
    const app = await connected();
    await app.pause();
    const page = await app.open();
    const message = await box();
    message.focus();
    page.find();
    const closes = !fireEvent.keyDown(field(), { key: "Escape" });
    expect([
      closes,
      body().queryByRole("search"),
      document.activeElement === message,
      (await app.daemon.data()).tendies.find((one) => one.id === app.tendy)
        ?.state.kind,
    ]).toEqual([true, null, true, "working"]);
  });

  test("a match in what a fork was forked from is loaded page by page and brought to the page", async () => {
    const said = (n: number, words: string) => ({
      n,
      at: "2026-11-11T10:30:00.000Z",
      row: { kind: "agent", words, ended: { kind: "whole" } },
    });
    const above = (n: number, words: string, older: number | null) =>
      answered({
        kind: "read",
        starter: FERN,
        name: "Fern",
        at: "2026-11-11T11:00:00.000Z",
        rows: [said(n, words)],
        older: older === null ? null : { fork: MOSS, row: older },
      });
    const page = talking(
      {
        "tendies.find": () =>
          answered({
            found: [
              { tendy: FERN, rows: [3] },
              { tendy: MOSS, rows: [] },
            ],
            near: [],
          }),
        "tendies.above": ({ at }) =>
          at === null
            ? above(9, "Three shelves.", 9)
            : at.row === 9
              ? above(6, "Oak or pine?", 6)
              : above(3, "Plan the pantry.", null),
      },
      MOSS,
      fixture(),
      [{ kind: "agent", words: "I build.", ended: { kind: "whole" } }],
    );
    await body().findByText("Three shelves.");
    page.scroll.boxOf = (element) => ({
      x: 0,
      y: element.hasAttribute("data-above-entry") ? 500 : 900,
      width: 0,
      height: 0,
    });
    page.find();
    await looksUp(page, "pantry");
    await waitFor(() => expect(here()).toContain("Plan the pantry."));
    const deepInTheMessage = 900 - 500 - ABOVE_FOUND_PX;
    expect([status(), page.scroll.moved]).toEqual([
      "1 of 1",
      [deepInTheMessage],
    ]);
    fireEvent.keyDown(field(), { key: "Enter" });
    expect([status(), page.scroll.moved]).toEqual([
      "1 of 1",
      [deepInTheMessage, deepInTheMessage],
    ]);
  });

  test("going to a message near the end does not follow the reply that streams under it", async () => {
    const page = talking(
      {
        "tendies.find": () =>
          answered({ found: [{ tendy: MOSS, rows: [4] }], near: [] }),
      },
      MOSS,
      fixture(),
      ROWS,
    );
    await body().findByText("Jam is on the shelf.");
    page.find();
    await looksUp(page, "on the shelf");
    await waitFor(() => expect(status()).toBe("1 of 1"));
    fireEvent.scroll(body().getByRole("log", { name: "Transcript with Moss" }));
    const bottoms = page.scroll.bottoms.count;
    act(() =>
      page.client.tell({
        kind: "change",
        n: ROWS.length + 1,
        change: {
          kind: "row",
          row: {
            n: ROWS.length,
            at: "2026-11-11T11:31:00.000Z",
            row: { kind: "agent", words: "More.", ended: { kind: "whole" } },
          },
        },
      }),
    );
    await body().findByText("More.");
    expect(page.scroll.bottoms.count).toBe(bottoms);
  });

  test("when it cannot be looked up, the bar says why", async () => {
    const page = talking(
      {
        "tendies.find": () =>
          failed(503, "unreachable", "The shed is not answering."),
      },
      MOSS,
      fixture(),
      ROWS,
    );
    await body().findByText("Jam is on the shelf.");
    page.find();
    await looksUp(page, "jam");
    await waitFor(() => expect(status()).toBe("The shed is not answering."));
  });
});
