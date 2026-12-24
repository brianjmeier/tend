import { describe, expect, test } from "bun:test";

import {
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
import { fakeSecretStore } from "./settings/fake";
import {
  buildersInWorld,
  callerIn,
  filesUnder,
  firstData,
  rowsOf,
  rpc,
  scratch,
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
  const answering = b.call("secrets.signIn", { program: "gcloud", why: WHY });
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
      PAGE,
      [[CODE_QUESTION, "masked"]],
    ]);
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
