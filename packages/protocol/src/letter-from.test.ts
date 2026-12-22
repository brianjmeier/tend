import { describe, expect, test } from "bun:test";

import { ABOUT_NOTHING, mailAbout, type MailAbout } from "./comments";
import { decodeWith } from "./decode";
import { PageId, RegionId, RoleId, TendyId, ThreadId, ToolkitId } from "./ids";
import {
  aboutKept,
  letterFrom,
  letterFromCodec,
  letterFromWords,
  type Naming,
} from "./letter-from";

const FERN = TendyId.spelled("t-fern");
const PAGE: MailAbout = {
  kind: "page",
  page: PageId.spelled("plan"),
  region: RegionId.spelled("canvas"),
};
const THREAD = {
  id: ThreadId.spelled("thread-1"),
  about: {
    kind: "page" as const,
    page: PageId.spelled("plan"),
    on: { kind: "page" as const },
  },
  body: "too wide",
};
const COMMENTS: MailAbout = { kind: "comments", threads: [THREAD] };
const REPLY: MailAbout = { kind: "reply", thread: THREAD, reply: "narrower" };

const AGENT: Naming = {
  person: "the person",
  tendy: (tendy) => `the Tendy ${tendy}`,
};

describe("who wrote a letter", () => {
  test("is the hand that sent it, and only Tend's hand keeps what the letter is about", () => {
    expect(
      [PAGE, COMMENTS, REPLY].map((about) =>
        aboutKept({ kind: "tendy", tendy: FERN }, about),
      ),
    ).toEqual([ABOUT_NOTHING, ABOUT_NOTHING, ABOUT_NOTHING]);
    expect(
      [PAGE, COMMENTS, REPLY].map((about) =>
        aboutKept({ kind: "tend" }, about),
      ),
    ).toEqual([PAGE, COMMENTS, REPLY]);
  });

  test("a Tendy's letter keeps that it closed a question, and never claims the person cleared one", () => {
    const ended = { questions: ["Which wood?"], told: ["Closed by Fern: oak"] };
    const closed: MailAbout = { kind: "askClosed", ...ended };
    const cleared: MailAbout = { kind: "askCleared", ...ended };
    const byFern = { kind: "tendy" as const, tendy: FERN };
    expect([
      aboutKept(byFern, closed),
      aboutKept(byFern, cleared),
      aboutKept({ kind: "tend" }, cleared),
    ]).toEqual([closed, ABOUT_NOTHING, cleared]);
    expect(
      [closed, cleared].map((about) =>
        decodeWith(mailAbout, JSON.parse(JSON.stringify(about))),
      ),
    ).toEqual([closed, cleared].map((value) => ({ kind: "decoded", value })));
  });

  test("in words names the person, a Tendy and Tend, and for Tend's hand what it carries", () => {
    const named = [
      letterFrom({ kind: "person" }, ABOUT_NOTHING),
      letterFrom({ kind: "tendy", tendy: FERN }, ABOUT_NOTHING),
      letterFrom({ kind: "tend" }, ABOUT_NOTHING),
      letterFrom({ kind: "tend" }, COMMENTS),
      letterFrom({ kind: "tend" }, REPLY),
      letterFrom({ kind: "tend" }, PAGE),
    ].map((from) => letterFromWords(from, AGENT));
    expect(named).toEqual([
      "the person",
      "the Tendy t-fern",
      "Tend",
      "Tend, with comments on a page",
      "Tend, with a reply on a comment",
      'the script of the page "plan" in canvas',
    ]);
  });

  test("a page's letter is never named as Tend's own words or the person's, whoever reads it", () => {
    const words = [AGENT, { person: "you", tendy: () => "Fern" }].map(
      (naming) => letterFromWords(letterFrom({ kind: "tend" }, PAGE), naming),
    );
    expect(
      words.map((one) => [
        one.startsWith("Tend"),
        one.includes("person"),
        one.includes("you"),
      ]),
    ).toEqual([
      [false, false, false],
      [false, false, false],
    ]);
  });

  test("a Tendy's letter that says it is about a page is named as that Tendy", () => {
    expect(
      letterFromWords(letterFrom({ kind: "tendy", tendy: FERN }, PAGE), AGENT),
    ).toBe("the Tendy t-fern");
  });

  test("a Tendy's letter from its own code is named as that code, and crosses the wire as it was written", () => {
    const codes: readonly MailAbout[] = [
      {
        kind: "code",
        code: { kind: "role", role: RoleId.spelled("keeper") },
        told: "mail",
      },
      {
        kind: "code",
        code: { kind: "toolkit", toolkit: ToolkitId.spelled("pr") },
        told: "fyi",
      },
      { kind: "code", code: { kind: "written" }, told: "mail" },
    ];
    expect(
      codes.map((about) =>
        letterFromWords(
          letterFrom({ kind: "tendy", tendy: FERN }, about),
          AGENT,
        ),
      ),
    ).toEqual([
      "Tend, by the code of the role keeper",
      "Tend, by the code of the toolkit pr",
      "Tend, by a listener written with tendy.listen",
    ]);
    expect(
      codes.map((about) =>
        decodeWith(mailAbout, JSON.parse(JSON.stringify(about))),
      ),
    ).toEqual(codes.map((value) => ({ kind: "decoded", value })));
  });

  test("crosses the wire as it was written", () => {
    const from = letterFrom({ kind: "tend" }, PAGE);
    expect(
      decodeWith(letterFromCodec, JSON.parse(JSON.stringify(from))),
    ).toEqual({ kind: "decoded", value: from });
  });
});
