import { describe, expect, test } from "bun:test";

import {
  MCP_SIGN_IN_QUESTION,
  questionsOf,
  type Answer,
  type Call,
  type Json,
  type TendyId,
} from "../../../packages/protocol/src/index";
import {
  fakeProcesses,
  type FakeProcesses,
  type PipedProgram,
} from "../../../packages/world/src/fake";
import { groupIdText, type World } from "../../../packages/world/src/index";
import { NONE } from "../../../packages/programs/src/index";
import {
  CODE_QUESTION,
  expiredWords,
  refusedWords,
  SIGN_IN_ANSWER_WITHIN_MS,
  signedInWords,
} from "./secrets/sign-in";
import { SIGN_IN_EXCHANGE_GRACE_MS } from "./compose";
import { fakeOAuthMcpServer } from "./mcp-proxy/fake-server";
import { fakeSecretStore } from "./settings/fake";
import {
  buildersInWorld,
  callerIn,
  filesUnder,
  firstData,
  LIST_BOARDS,
  NOTES_ORIGIN,
  NOTES_SERVER,
  REGISTERED,
  rowsOf,
  rpc,
  scratch,
  servedBy,
  startUnder,
  staticRealRolesCode,
  tendyToken,
  until,
  type Builders,
} from "./test-support/compose-harness";

const LOGIN = [
  "-c",
  'exec "$0" "$@" 2>&1',
  "gcloud",
  "auth",
  "login",
  "--no-launch-browser",
];
const PAGE =
  "https://accounts.google.com/o/oauth2/auth?response_type=code&client_id=made-up";
const CODE = "4/made-up-sign-in-code-0123456789";
const WHY = "the deploy check reads the staging bucket";

type Bench = {
  readonly daemon: Builders;
  readonly fake: FakeProcesses;
  readonly call: (name: string, input: Json) => Promise<Answer>;
  readonly token: string;
};

const withGcloud =
  (fake: FakeProcesses) =>
  (world: World): World => ({
    ...world,
    processes: {
      ...world.processes,
      pipe: (cmd) =>
        cmd.args.includes("gcloud")
          ? fake.pipe(cmd)
          : world.processes.pipe(cmd),
    },
  });

const bench = async (): Promise<Bench> => {
  const fake = fakeProcesses();
  fake.scriptArgs("/bin/sh", LOGIN, { kind: "runs" });
  const daemon = await buildersInWorld(
    await scratch(),
    NONE,
    await staticRealRolesCode(),
    fakeSecretStore(),
    withGcloud(fake),
  );
  const call = await callerIn(daemon, daemon.home);
  const token = tendyToken(daemon, daemon.program.launches().length - 1);
  return { daemon, fake, call, token };
};

const printed = (program: PipedProgram, text: string): Promise<void> =>
  program.says.write(new TextEncoder().encode(text));

const firstSent = async (program: PipedProgram): Promise<string> => {
  const read = await program.sent.getReader().read();
  return read.done ? "" : new TextDecoder().decode(read.value);
};

const asked = async (
  b: Bench,
): Promise<{ readonly answer: Answer; readonly program: PipedProgram }> => {
  const answering = b.call("secrets.signIn", {
    kind: "program",
    name: "gcloud",
    why: WHY,
    opens: "fromTheCard",
  });
  const program = await b.fake.piped();
  await printed(
    program,
    `Go to the following link in your browser, and complete the sign-in prompts:\n\n    ${PAGE}\n\nOnce finished, enter the verification code provided in your browser: `,
  );
  return { answer: await answering, program };
};

const cardOf = async (b: Bench): Promise<Call | null> =>
  (await firstData(b.daemon)).data.asks.find(
    (one) => one.from === b.daemon.home && one.wants.kind === "secret",
  ) ?? null;

const turned = async (): Promise<void> => {
  for (let tick = 0; tick < 20; tick += 1)
    await new Promise((resolve) => setImmediate(resolve));
};

const typedLate = async (
  b: Bench,
): Promise<{
  readonly program: PipedProgram;
  readonly answer: ReturnType<typeof rpc>;
}> => {
  const { program } = await asked(b);
  const card = (await cardOf(b))!;
  b.daemon.clock.advance(SIGN_IN_ANSWER_WITHIN_MS - 1_000);
  const answer = rpc(b.daemon, "asks.answer", b.daemon.app, {
    ask: card.id,
    version: card.version,
    replies: [{ kind: "words", words: CODE }],
  });
  expect(await firstSent(program)).toBe(`${CODE}\n`);
  b.daemon.clock.advance(1_000);
  await turned();
  return { program, answer };
};

const liveOf = (b: Bench, program: PipedProgram): boolean =>
  b.fake.live().map(groupIdText).includes(groupIdText(program.group));

const letterWith = async (
  b: Bench,
  tendy: TendyId,
  words: string,
): Promise<string> => {
  const rows = await until(
    () => rowsOf(b.daemon, tendy),
    (seen) =>
      seen.some((row) => row.kind === "mail" && row.words.includes(words)),
  );
  return rows
    .flatMap((row) =>
      row.kind === "mail" && row.words.includes(words) ? [row.words] : [],
    )
    .join("\n");
};

describe("a Tendy asks the person to sign in to a program on its machine, and never sees the code", () => {
  test("the call draws a card with the sign-in link and one hidden field, and waits on the person", async () => {
    const b = await bench();
    const { answer } = await asked(b);
    const card = await cardOf(b);
    await b.daemon.stop();
    expect(answer.kind).toBe("queued");
    expect(
      card === null || card.wants.kind !== "secret"
        ? null
        : [
            card.context,
            card.wants.signIn,
            questionsOf(card).map((one) => [one.question, one.ownWords]),
          ],
    ).toEqual([
      `Sign in to Google Cloud: ${WHY}`,
      { url: PAGE, opens: "fromTheCard" },
      [[CODE_QUESTION, "masked"]],
    ]);
  });

  test("the program's sign-in runs with the environment it declares", async () => {
    const b = await bench();
    await asked(b);
    const started = b.fake
      .ran()
      .find((cmd) => cmd.args.join(" ") === LOGIN.join(" "));
    await b.daemon.stop();
    const env = new Map(started?.env ?? []);
    expect([
      env.get("CLOUDSDK_CORE_DISABLE_FILE_LOGGING"),
      env.get("CLOUDSDK_CORE_VERBOSITY"),
      env.get("CLOUDSDK_CORE_LOG_HTTP"),
    ]).toEqual(["true", "warning", "false"]);
  });

  test("the person's code goes to the program's stdin, the Tendy hears it signed in, and the code is in no answer, letter, stream or file", async () => {
    const b = await bench();
    const { answer, program } = await asked(b);
    const card = (await cardOf(b))!;
    const answering = rpc(b.daemon, "asks.answer", b.daemon.app, {
      ask: card.id,
      version: card.version,
      replies: [{ kind: "words", words: CODE }],
    });
    const sent = await firstSent(program);
    b.fake.end(program.group, { kind: "code", code: 0 });
    const answered = await answering;
    const told = await letterWith(b, b.daemon.home, signedInWords("gcloud"));
    const streamed = await firstData(b.daemon);
    await b.daemon.stop();
    const seen =
      JSON.stringify([answer, answered, told, streamed]) +
      (await filesUnder(b.daemon.under)).join("\n");
    expect([sent, answered.status]).toEqual([`${CODE}\n`, 200]);
    expect(told).toContain(signedInWords("gcloud"));
    expect(seen.includes(CODE)).toBe(false);
  });

  test("a program that ends unsuccessfully before the code closes the card, and the Tendy hears it refused", async () => {
    const b = await bench();
    const { program } = await asked(b);
    b.fake.end(program.group, { kind: "code", code: 1 });
    const told = await letterWith(b, b.daemon.home, "refused the sign-in");
    const card = await until(
      () => cardOf(b),
      (seen) => seen === null,
    );
    await b.daemon.stop();
    expect(told).toContain(
      refusedWords("gcloud", "The sign-in stopped before it finished."),
    );
    expect(card).toBeNull();
  });

  test("with no answer in time the program is stopped, the card closes and the Tendy hears the sign-in expired", async () => {
    const b = await bench();
    const { program } = await asked(b);
    b.daemon.clock.advance(SIGN_IN_ANSWER_WITHIN_MS);
    const told = await letterWith(b, b.daemon.home, expiredWords("gcloud"));
    const card = await until(
      () => cardOf(b),
      (seen) => seen === null,
    );
    const live = b.fake.live().map(groupIdText);
    await b.daemon.stop();
    expect(told).toContain(expiredWords("gcloud"));
    expect([card, live.includes(groupIdText(program.group))]).toEqual([
      null,
      false,
    ]);
  });

  test("the Tendy cannot answer the card itself: its answer is refused and the card waits on the person", async () => {
    const b = await bench();
    await asked(b);
    const card = (await cardOf(b))!;
    const tried = await rpc(b.daemon, "asks.answer", b.token, {
      ask: card.id,
      version: card.version,
      replies: [{ kind: "words", words: CODE }],
    });
    const still = await cardOf(b);
    await b.daemon.stop();
    expect([tried.status, still?.id]).toEqual([401, card.id]);
  });
  test("a card the person clears stops the program at once, and the Tendy hears the card was cleared", async () => {
    const b = await bench();
    const { program } = await asked(b);
    const card = (await cardOf(b))!;
    const cleared = await rpc(b.daemon, "asks.dismiss", b.daemon.app, {
      ask: card.id,
    });
    const told = await letterWith(b, b.daemon.home, "cleared");
    const live = await until(
      async () => liveOf(b, program),
      (seen) => !seen,
    );
    const gone = await cardOf(b);
    await b.daemon.stop();
    expect([cleared.status, live, gone]).toEqual([200, false, null]);
    expect(told).toContain(card.id);
  });

  test("a card the Tendy withdraws stops the program at once", async () => {
    const b = await bench();
    const { program } = await asked(b);
    const card = (await cardOf(b))!;
    const withdrawn = await b.call("messages.withdraw", {
      ask: card.id,
      why: "the deploy check runs tomorrow instead",
      answeredElsewhere: null,
    });
    const live = await until(
      async () => liveOf(b, program),
      (seen) => !seen,
    );
    await b.daemon.stop();
    expect([withdrawn.kind, live]).toEqual(["done", false]);
  });

  test("a code typed just before the card's time, to a program that finishes within the grace after it, is signed in", async () => {
    const b = await bench();
    const { program, answer } = await typedLate(b);
    b.daemon.clock.advance(SIGN_IN_EXCHANGE_GRACE_MS - 10_000);
    await turned();
    b.fake.end(program.group, { kind: "code", code: 0 });
    const answered = await answer;
    const told = await letterWith(b, b.daemon.home, signedInWords("gcloud"));
    await b.daemon.stop();
    expect(answered.status).toBe(200);
    expect(told).toContain(signedInWords("gcloud"));
  });

  test("a code typed just before the card's time, to a program that hangs past the grace, is stopped, and the Tendy hears the sign-in expired, never the runner's own words", async () => {
    const b = await bench();
    const { program, answer } = await typedLate(b);
    b.daemon.clock.advance(SIGN_IN_EXCHANGE_GRACE_MS + 1_000);
    const answered = await answer;
    const told = await letterWith(b, b.daemon.home, expiredWords("gcloud"));
    const live = await until(
      async () => liveOf(b, program),
      (seen) => !seen,
    );
    await b.daemon.stop();
    expect([answered.status, live]).toEqual([200, false]);
    expect(told).toContain(expiredWords("gcloud"));
    expect(told.includes("Start over")).toBe(false);
  });
});

const NOTES_WHY = "the weekly summary reads the team's notes";

type TokenHold = {
  readonly asked: Promise<void>;
  readonly release: () => void;
};

type NotesBench = Bench & {
  readonly remote: ReturnType<typeof fakeOAuthMcpServer>;
  /** Holds the next code exchange at the server until released. */
  readonly holdToken: () => TokenHold;
};

const notesBench = async (): Promise<NotesBench> => {
  const remote = fakeOAuthMcpServer({
    origin: NOTES_ORIGIN,
    tools: [LIST_BOARDS],
    paging: { kind: "one page" },
    clients: REGISTERED,
  });
  const fake = fakeProcesses();
  let held: { readonly asked: () => void; readonly go: Promise<void> } | null =
    null;
  const holdToken = (): TokenHold => {
    const asked = Promise.withResolvers<void>();
    const go = Promise.withResolvers<void>();
    held = { asked: asked.resolve, go: go.promise };
    return { asked: asked.promise, release: go.resolve };
  };
  const daemon = await buildersInWorld(
    await scratch(),
    NONE,
    await staticRealRolesCode(),
    fakeSecretStore(),
    (world) => {
      const served = servedBy(remote, world.http);
      return {
        ...world,
        http: {
          ...served,
          send: async (request, signal) => {
            const hold = held;
            if (hold !== null && request.url === `${NOTES_ORIGIN}/token`) {
              held = null;
              hold.asked();
              await hold.go;
            }
            return served.send(request, signal);
          },
        },
      };
    },
  );
  await rpc(daemon, "settings.writeHere", daemon.app, {
    id: "mcpProxy.servers",
    path: [],
    value: [NOTES_SERVER([])],
  });
  const call = await callerIn(daemon, daemon.home);
  const token = tendyToken(daemon, daemon.program.launches().length - 1);
  return { daemon, fake, call, token, remote, holdToken };
};

const notesAsked = (b: Bench, opens: string): Promise<Answer> =>
  b.call("secrets.signIn", {
    kind: "mcpServer",
    name: "notes",
    why: NOTES_WHY,
    opens,
  });

const pasted = (b: Bench, card: Call, landing: string) =>
  rpc(b.daemon, "asks.answer", b.daemon.app, {
    ask: card.id,
    version: card.version,
    replies: [{ kind: "words", words: landing }],
  });

const notesSignedIn = async (b: Bench): Promise<boolean> => {
  const rows = (
    await rpc(b.daemon, "mcpProxy.list", b.daemon.app, { machine: "local" })
  ).body as readonly { readonly signedIn: boolean }[];
  return rows[0]?.signedIn === true;
};

const pageOf = (card: Call | null): string =>
  card !== null && card.wants.kind === "secret"
    ? (card.wants.signIn?.url ?? "")
    : "";

describe("a Tendy asks the person to sign in to an MCP server on its machine, the same way, and never sees what they paste", () => {
  test("the call draws one card with only the server's sign-in link, opened at once when the person asked, and one hidden field", async () => {
    const b = await notesBench();
    const answer = await notesAsked(b, "atOnce");
    const cards = (await firstData(b.daemon)).data.asks.filter(
      (one) => one.from === b.daemon.home,
    );
    await b.daemon.stop();
    expect(answer.kind).toBe("queued");
    expect(
      cards.map((card) =>
        card.wants.kind === "secret"
          ? [
              card.context,
              card.wants.signIn?.opens,
              card.wants.signIn?.url.startsWith(NOTES_ORIGIN),
              questionsOf(card).map((one) => [one.question, one.ownWords]),
            ]
          : card.wants.kind,
      ),
    ).toEqual([
      [
        `Sign in to the MCP server notes: ${NOTES_WHY}`,
        "atOnce",
        true,
        [[MCP_SIGN_IN_QUESTION, "masked"]],
      ],
    ]);
  });

  test("the address the person pastes signs the server in, the Tendy hears it by one letter, and the address is in no answer, letter or stream", async () => {
    const b = await notesBench();
    await notesAsked(b, "fromTheCard");
    const card = (await cardOf(b))!;
    const landing = b.remote.approve(pageOf(card));
    const answered = await pasted(b, card, landing);
    const told = await letterWith(b, b.daemon.home, signedInWords("notes"));
    const signed = await notesSignedIn(b);
    const streamed = await firstData(b.daemon);
    const gone = await cardOf(b);
    await b.daemon.stop();
    const code = new URL(landing).searchParams.get("code")!;
    expect([answered.status, signed, gone]).toEqual([200, true, null]);
    expect(told).toContain(signedInWords("notes"));
    expect(JSON.stringify([answered.body, told, streamed]).includes(code)).toBe(
      false,
    );
  });

  test("an address with no code in it is refused to the person, and the card stays open for another paste", async () => {
    const b = await notesBench();
    await notesAsked(b, "fromTheCard");
    const card = (await cardOf(b))!;
    const answered = await pasted(b, card, `${NOTES_ORIGIN}/landed`);
    const still = await cardOf(b);
    const later = b.remote.approve(pageOf(card));
    const again = await pasted(b, still!, later);
    await letterWith(b, b.daemon.home, signedInWords("notes"));
    await b.daemon.stop();
    expect([answered.status, still?.id, again.status]).toEqual([
      400,
      card.id,
      200,
    ]);
  });

  test("a sign-in the server refuses closes the card, and the Tendy hears it refused in the server's words", async () => {
    const b = await notesBench();
    await notesAsked(b, "fromTheCard");
    const card = (await cardOf(b))!;
    const landing = new URL(b.remote.approve(pageOf(card)));
    landing.searchParams.set("code", "made-up-code-the-server-never-gave");
    await pasted(b, card, landing.href);
    const told = await letterWith(b, b.daemon.home, "refused the sign-in");
    const signed = await notesSignedIn(b);
    const gone = await until(
      () => cardOf(b),
      (seen) => seen === null,
    );
    await b.daemon.stop();
    expect(told).toContain('The MCP server "notes" refused the sign-in (');
    expect(told).toContain("invalid_grant");
    expect([signed, gone]).toEqual([false, null]);
  });

  test("with no answer in time the card closes, the Tendy hears the sign-in expired, and a late paste signs nothing in", async () => {
    const b = await notesBench();
    await notesAsked(b, "fromTheCard");
    const card = (await cardOf(b))!;
    b.daemon.clock.advance(SIGN_IN_ANSWER_WITHIN_MS);
    const told = await letterWith(b, b.daemon.home, expiredWords("notes"));
    const gone = await until(
      () => cardOf(b),
      (seen) => seen === null,
    );
    const late = await pasted(b, card, b.remote.approve(pageOf(card)));
    const signed = await notesSignedIn(b);
    await b.daemon.stop();
    expect(told).toContain(expiredWords("notes"));
    expect([gone, late.status === 200, signed]).toEqual([null, false, false]);
  });

  test("a server this machine does not have is refused with the closest name, and no card is drawn", async () => {
    const b = await notesBench();
    const answer = await b.call("secrets.signIn", {
      kind: "mcpServer",
      name: "note",
      why: NOTES_WHY,
      opens: "fromTheCard",
    });
    const card = await cardOf(b);
    await b.daemon.stop();
    expect(answer).toEqual({
      kind: "refused",
      refusal: {
        kind: { kind: "unknown", closest: ["notes"] },
        why: 'Tend signs in no MCP server called "note" on this machine: it signs in notes',
      },
    });
    expect(card).toBeNull();
  });
});

const settingsBegun = async (
  b: Bench,
  start: "join" | "afresh",
): Promise<{ readonly key: string; readonly url: string }> =>
  (
    await rpc(b.daemon, "mcpProxy.signIn.begin", b.daemon.app, {
      machine: "local",
      server: "notes",
      start,
    })
  ).body as { readonly key: string; readonly url: string };

const settingsFinished = (
  b: NotesBench,
  begun: { readonly key: string; readonly url: string },
) =>
  rpc(b.daemon, "mcpProxy.signIn.complete", b.daemon.app, {
    machine: "local",
    key: begun.key,
    landing: b.remote.approve(begun.url),
  });

const lettersWith = async (b: Bench, words: string): Promise<number> =>
  (await rowsOf(b.daemon, b.daemon.home)).filter(
    (row) => row.kind === "mail" && row.words.includes(words),
  ).length;

describe("a sign-in begun in Settings while a Tendy's card for the same server is open joins it", () => {
  test("Settings and the card hold one sign-in: finished in Settings, the card closes and the Tendy hears one signed-in letter", async () => {
    const b = await notesBench();
    await notesAsked(b, "fromTheCard");
    const card = (await cardOf(b))!;
    const joined = await settingsBegun(b, "join");
    const finished = await rpc(
      b.daemon,
      "mcpProxy.signIn.complete",
      b.daemon.app,
      {
        machine: "local",
        key: joined.key,
        landing: b.remote.approve(joined.url),
      },
    );
    await letterWith(b, b.daemon.home, signedInWords("notes"));
    const gone = await until(
      () => cardOf(b),
      (seen) => seen === null,
    );
    const signed = await notesSignedIn(b);
    const told = await lettersWith(b, signedInWords("notes"));
    const refusals = await lettersWith(b, "refused");
    await b.daemon.stop();
    expect([joined.url, finished.body, gone, signed, told, refusals]).toEqual([
      pageOf(card),
      { kind: "done", done: { signedIn: "notes" } },
      null,
      true,
      1,
      0,
    ]);
  });

  test("Settings and the card hold one sign-in: finished on the card, the Tendy hears one signed-in letter and Settings has nothing left to finish", async () => {
    const b = await notesBench();
    await notesAsked(b, "fromTheCard");
    const card = (await cardOf(b))!;
    const joined = await settingsBegun(b, "join");
    const answered = await pasted(b, card, b.remote.approve(joined.url));
    await letterWith(b, b.daemon.home, signedInWords("notes"));
    const signed = await notesSignedIn(b);
    const told = await lettersWith(b, signedInWords("notes"));
    const refusals = await lettersWith(b, "refused");
    await b.daemon.stop();
    expect([joined.url, answered.status, signed, told, refusals]).toEqual([
      pageOf(card),
      200,
      true,
      1,
      0,
    ]);
  });
});

describe("a server sign-in the proxy lets go of closes its cards at once", () => {
  test("signing the server out while its card is open closes the card, and the Tendy hears the sign-in stopped, not that the server refused", async () => {
    const b = await notesBench();
    await notesAsked(b, "fromTheCard");
    await rpc(b.daemon, "mcpProxy.signOut", b.daemon.app, {
      machine: "local",
      server: "notes",
    });
    const told = await letterWith(b, b.daemon.home, "signed out");
    const gone = await until(
      () => cardOf(b),
      (seen) => seen === null,
    );
    await b.daemon.stop();
    expect(told).toContain(
      'The MCP server "notes" was signed out, so its sign-in stopped.',
    );
    expect(told.includes("refused the sign-in (")).toBe(false);
    expect(gone).toBeNull();
  });
});

describe("one card per Tendy and sign-in", () => {
  test("a Tendy asking again for a server whose sign-in its card already holds gets that card back, and no second card is drawn", async () => {
    const b = await notesBench();
    const first = await notesAsked(b, "atOnce");
    const again = await notesAsked(b, "atOnce");
    const cards = (await firstData(b.daemon)).data.asks.filter(
      (one) => one.from === b.daemon.home,
    );
    await b.daemon.stop();
    const waitedOn = (answer: Answer): unknown =>
      answer.kind === "queued" ? answer.condition.on : answer;
    expect([cards.length, waitedOn(again)]).toEqual([1, waitedOn(first)]);
  });
});

describe("a Tendy opens a server's sign-in page at once no more than once a while", () => {
  test("asking at once, withdrawing the card and asking again opens the page once; the later cards open from their link, and once the while has passed the page opens at once again", async () => {
    const b = await notesBench();
    const opens: string[] = [];
    for (let round = 0; round < 3; round += 1) {
      await notesAsked(b, "atOnce");
      const card = (await cardOf(b))!;
      opens.push(
        card.wants.kind === "secret" ? (card.wants.signIn?.opens ?? "") : "",
      );
      await b.call("messages.withdraw", {
        ask: card.id,
        why: "asking again",
        answeredElsewhere: null,
      });
      await until(
        () => cardOf(b),
        (seen) => seen === null,
      );
    }
    b.daemon.clock.advance(SIGN_IN_ANSWER_WITHIN_MS);
    await notesAsked(b, "atOnce");
    const later = await cardOf(b);
    await b.daemon.stop();
    expect([
      ...opens,
      later?.wants.kind === "secret" ? later.wants.signIn?.opens : null,
    ]).toEqual(["atOnce", "fromTheCard", "fromTheCard", "atOnce"]);
  });
});

describe("a sign-in others still use outlives one card that ends", () => {
  test("a card cleared while Settings holds the same sign-in leaves it open, and Settings finishes it", async () => {
    const b = await notesBench();
    const begun = await settingsBegun(b, "join");
    await notesAsked(b, "fromTheCard");
    const card = (await cardOf(b))!;
    await rpc(b.daemon, "asks.dismiss", b.daemon.app, { ask: card.id });
    await until(
      () => cardOf(b),
      (seen) => seen === null,
    );
    const finished = await settingsFinished(b, begun);
    const signed = await notesSignedIn(b);
    await b.daemon.stop();
    expect([finished.body, signed]).toEqual([
      { kind: "done", done: { signedIn: "notes" } },
      true,
    ]);
  });

  test("a card cleared while Settings' paste is being checked stops nothing: the server is signed in and Settings says so", async () => {
    const b = await notesBench();
    const begun = await settingsBegun(b, "join");
    await notesAsked(b, "fromTheCard");
    const card = (await cardOf(b))!;
    const hold = b.holdToken();
    const finishing = settingsFinished(b, begun);
    await hold.asked;
    await rpc(b.daemon, "asks.dismiss", b.daemon.app, { ask: card.id });
    await until(
      () => cardOf(b),
      (seen) => seen === null,
    );
    hold.release();
    const finished = await finishing;
    const signed = await notesSignedIn(b);
    await b.daemon.stop();
    expect([finished.body, signed]).toEqual([
      { kind: "done", done: { signedIn: "notes" } },
      true,
    ]);
  });
});

describe("Restart sign-in in Settings begins afresh", () => {
  test("a restart drops the waiting sign-in, whose card closes in words that say a newer one began, and the new one signs in", async () => {
    const b = await notesBench();
    await notesAsked(b, "fromTheCard");
    const card = (await cardOf(b))!;
    const fresh = await settingsBegun(b, "afresh");
    const told = await letterWith(b, b.daemon.home, "began");
    const gone = await until(
      () => cardOf(b),
      (seen) => seen === null,
    );
    const finished = await settingsFinished(b, fresh);
    await b.daemon.stop();
    expect(fresh.url === pageOf(card)).toBe(false);
    expect(told).toContain(
      'A newer sign-in to the MCP server "notes" began, so this one stopped.',
    );
    expect([gone, finished.body]).toEqual([
      null,
      { kind: "done", done: { signedIn: "notes" } },
    ]);
  });
});

describe("two Tendies' cards on one sign-in", () => {
  test("clearing one Tendy's card leaves the sign-in open for the other's, which the person finishes, and that Tendy hears it signed in", async () => {
    const b = await notesBench();
    const second = await startUnder(b.daemon, "gardener", b.daemon.home);
    const secondCall = await callerIn(b.daemon, second);
    await notesAsked(b, "fromTheCard");
    await secondCall("secrets.signIn", {
      kind: "mcpServer",
      name: "notes",
      why: NOTES_WHY,
      opens: "fromTheCard",
    });
    const cards = (await firstData(b.daemon)).data.asks.filter(
      (one) => one.wants.kind === "secret",
    );
    const mine = cards.find((one) => one.from === b.daemon.home)!;
    const theirs = cards.find((one) => one.from === second)!;
    await rpc(b.daemon, "asks.dismiss", b.daemon.app, { ask: mine.id });
    await until(
      () => cardOf(b),
      (seen) => seen === null,
    );
    const answered = await pasted(b, theirs, b.remote.approve(pageOf(theirs)));
    const told = await letterWith(b, second, signedInWords("notes"));
    const signed = await notesSignedIn(b);
    await b.daemon.stop();
    expect([cards.length, pageOf(mine) === pageOf(theirs)]).toEqual([2, true]);
    expect([answered.status, signed]).toEqual([200, true]);
    expect(told).toContain(signedInWords("notes"));
  });
});

describe("a Tendy hears when the page it asked to open at once opens from the card instead", () => {
  test("the second at-once ask within the while answers that the person opens the page from the card", async () => {
    const b = await notesBench();
    const first = await notesAsked(b, "atOnce");
    const card = (await cardOf(b))!;
    await b.call("messages.withdraw", {
      ask: card.id,
      why: "asking again",
      answeredElsewhere: null,
    });
    await until(
      () => cardOf(b),
      (seen) => seen === null,
    );
    const again = await notesAsked(b, "atOnce");
    await b.daemon.stop();
    const waitsFor = (answer: Answer): string =>
      answer.kind === "queued" ? answer.condition.waitsFor : "";
    expect(waitsFor(first).includes("from the card")).toBe(false);
    expect(waitsFor(again)).toContain(
      "opening its page from the card's link: Tend opened it at once for you less than 5 minutes ago, so it did not open it again",
    );
  });
});
