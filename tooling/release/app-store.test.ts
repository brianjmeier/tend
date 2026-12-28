import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  NotOnTestFlight,
  logOf,
  passedOver,
  requireSignedDelivery,
  submitUpdate,
  updatesAfter,
} from "./app-store";
import { type appStoreListing, releaseNotes } from "./listing";

const sha = "a".repeat(40);
const release = (version: string) => ({
  tag_name: "v" + version,
  draft: false,
  prerelease: false,
  body: "Source commit " + sha,
});
const ready = release("0.0.17");

test("the newest signed release above the store's comes first, never drafts, unsigned builds or older versions", () => {
  const ignored = [
    release("0.0.16"),
    { ...ready, draft: true },
    { ...ready, prerelease: true },
    {
      ...ready,
      body:
        ready.body +
        ". Mac build is ad hoc and not notarized by Apple. No TestFlight build in this release.",
    },
    { ...ready, tag_name: "local/v0.0.17" },
    { ...ready, body: "Source commit abc" },
  ];
  expect(updatesAfter(ignored, "0.0.16")).toEqual([]);
  expect(
    updatesAfter([release("0.0.100"), ...ignored, ready], "0.0.16"),
  ).toEqual([
    { version: "0.0.100", number: 2100, sha },
    { version: "0.0.17", number: 2017, sha },
  ]);
});

test("a released version answers through the run that completed its candidate, never by its page alone", async () => {
  const cutOn =
    (head_branch: string, conclusion: string | null) =>
    async (path: string) => {
      expect(path).toBe(
        `actions/workflows/cut-release.yml/runs?head_sha=${sha}&per_page=100`,
      );
      return { workflow_runs: [{ head_branch, conclusion }] };
    };
  await requireSignedDelivery(cutOn("main", "success"), ready.tag_name, sha);
  for (const get of [
    cutOn("main", "failure"),
    cutOn("main", null),
    cutOn("elsewhere", "success"),
  ])
    await expect(
      requireSignedDelivery(get, ready.tag_name, sha),
    ).rejects.toBeInstanceOf(NotOnTestFlight);
});

test("the App Store gets the build that was released, by the number its APK carries", () => {
  const cut = { ...release("0.0.26"), assets: [{ name: "Tend-10872.apk" }] };
  expect(updatesAfter([cut, ready], "0.0.16")).toEqual([
    { version: "0.0.26", number: 10872, sha },
    { version: "0.0.17", number: 2017, sha },
  ]);
});

const damaged = "its page has no whole “Source commit” line";
const unsigned = "it is unsigned, so it has no TestFlight build";
const remark =
  "Mac build is ad hoc and not notarized by Apple. No TestFlight build in this release.";
for (const [name, body, why] of [
  ["words above the line", `Faster.\n\n${ready.body}`, null],
  ["words around it", `Faster.\n\n${ready.body}\n\nThanks!`, null],
  ["Windows line ends", `Faster.\r\n\r\n${ready.body}\r\nBye\r\n`, null],
  ["the same line twice", `${ready.body}\n\n${ready.body}`, null],
  [
    "lines for two commits",
    `${ready.body}\nSource commit ${"b".repeat(40)}`,
    "its page names more than one source commit",
  ],
  ["a cut commit", "Faster.\n\nSource commit abc", damaged],
  ["a line that goes on", `${ready.body} or so`, damaged],
  ["the line inside a sentence", `From ${ready.body}`, damaged],
  ["no line", "Faster.", damaged],
  ["no text", null, damaged],
  ["an unsigned build", `Faster.\n\n${ready.body}. ${remark}`, unsigned],
  ["the unsigned remark moved", `${ready.body}\n\n${remark}`, unsigned],
] as const)
  test(`a release page with ${name} is ${why === null ? "submitted" : "passed over by name"}`, () => {
    const page = [{ ...ready, body }];
    expect(updatesAfter(page, "0.0.16")).toEqual(
      why === null ? [{ version: "0.0.17", number: 2017, sha }] : [],
    );
    expect(passedOver(page, "0.0.16")).toEqual(
      why === null ? [] : [`Passed over Tend 0.0.17: ${why}.`],
    );
  });

test("only a published version above the store's is named as passed over", () => {
  const page = { ...ready, body: "Faster." };
  expect(
    passedOver(
      [
        { ...page, draft: true },
        { ...page, prerelease: true },
        { ...page, tag_name: "candidate-ab12cd34" },
        { ...page, tag_name: "v0.0.16" },
      ],
      "0.0.16",
    ),
  ).toEqual([]);
});

const app = "6847770979";
const live = {
  id: "live",
  attributes: {
    versionString: "0.0.16",
    appVersionState: "READY_FOR_DISTRIBUTION",
  },
};
const draft = {
  id: "new",
  attributes: {
    versionString: "0.0.17",
    appVersionState: "PREPARE_FOR_SUBMISSION",
    releaseType: "AFTER_APPROVAL",
  },
};
const valid = {
  id: "processed",
  attributes: {
    version: "2017",
    expired: false,
    usesNonExemptEncryption: false,
    processingState: "VALID",
  },
};
const item = { relationships: { appStoreVersion: { data: { id: "new" } } } };
const locale = {
  id: "locale",
  attributes: { locale: "en-US", whatsNew: releaseNotes("0.0.17") },
};

function apple(version = "0.0.17", number = "2017") {
  const writes: { method: string; path: string; data?: object }[] = [];
  const pictures: string[][] = [];
  const reads: string[] = [];
  const details: object[] = [];
  const texts: ReturnType<typeof appStoreListing> = {
    version: {},
    app: {},
    review: {},
  };
  const store = {
    texts,
    stage: async () => {
      pictures.push(["stage"]);
      return [{ group: "phone", ids: ["1"] }];
    },
    replace: async (_: unknown, liveVersion: string, locale: string) => {
      expect(writes.some((w) => w.path === "reviewSubmissions")).toBe(false);
      pictures.push(["replace", liveVersion, locale]);
    },
  };
  const responses: Record<string, unknown[]> = {
    [`apps/${app}/appStoreVersions`]: [live],
    [`apps/${app}/reviewSubmissions`]: [],
    builds: [valid],
    "appStoreVersions/new/appStoreVersionLocalizations": [
      { id: "locale", attributes: { locale: "en-US" } },
    ],
    "reviewSubmissions/review/items": [],
  };
  const api = {
    app: async () => app,
    async list<T>(path: string, fields?: Record<string, string>) {
      if (path === "builds")
        expect(fields).toEqual({
          "filter[app]": app,
          "filter[version]": number,
          "filter[preReleaseVersion.version]": version,
          "filter[preReleaseVersion.platform]": "IOS",
        });
      if (!responses[path]) throw new Error("Unexpected query " + path);
      return responses[path] as T[];
    },
    async request(method: string, path: string, data?: object) {
      if (
        method === "GET" &&
        path === "appStoreVersions/new/relationships/build"
      )
        return { data: { id: "processed" } };
      if (method === "GET" && responses[path])
        return { data: responses[path]![0] };
      if (method === "GET") {
        reads.push(path);
        return { data: draft, included: details };
      }
      writes.push({ method, path, data });
      if (path === "reviewSubmissionItems")
        responses["reviewSubmissions/review/items"] = [item];
      return {
        data: {
          type: path,
          id: path === "appStoreVersions" ? "new" : "review",
          attributes: { state: "WAITING_FOR_REVIEW" },
        },
      };
    },
  };
  const verify = async (candidate: string, commit: string) => {
    expect([candidate, commit]).toEqual([version, sha]);
    expect(writes).toHaveLength(0);
  };
  return {
    api,
    responses,
    writes,
    reads,
    details,
    pictures,
    texts,
    store,
    verify,
    run: (check = false) =>
      submitUpdate(api, [ready], verify, check, false, store),
  };
}

const distributed = (versionString: string) => ({
  id: versionString,
  attributes: { ...live.attributes, versionString },
});

test("multiple ready versions read the newest as live, and the newest release above it is checked", async () => {
  const versions = ["0.0.17", "0.0.16", "0.0.9"].map(distributed);
  for (const order of [versions, versions.slice().reverse()]) {
    const { api, responses, writes, verify } = apple("0.0.20", "2020");
    responses[`apps/${app}/appStoreVersions`] = order;
    responses.builds = [
      { ...valid, attributes: { ...valid.attributes, version: "2020" } },
    ];
    expect(
      await submitUpdate(
        api,
        [release("0.0.19"), ready, release("0.0.20")],
        verify,
        true,
      ),
    ).toContain("Checked Tend 0.0.20 (2020)");
    expect(writes).toEqual([]);
  }
});

test("a newer release that never reached TestFlight is passed over for the newest one that did, and any other failed check still stops", async () => {
  const { api, responses, writes } = apple("0.0.18", "2018");
  responses.builds = [
    { ...valid, attributes: { ...valid.attributes, version: "2018" } },
  ];
  const checked: string[] = [];
  const verify = async (candidate: string) => {
    checked.push(candidate);
    if (candidate === "0.0.19") throw new NotOnTestFlight("v0.0.19");
  };
  expect(
    await submitUpdate(
      api,
      [release("0.0.19"), release("0.0.18")],
      verify,
      true,
    ),
  ).toContain("Checked Tend 0.0.18 (2018)");
  expect([checked, writes]).toEqual([["0.0.19", "0.0.18"], []]);
  await expect(
    submitUpdate(
      api,
      [release("0.0.19"), release("0.0.18")],
      async () => {
        throw new Error("No successful release workflow for v0.0.19");
      },
      true,
    ),
  ).rejects.toThrow("No successful release workflow");
});

test("the summary names a release passed over for its text, and the run goes on", async () => {
  const lost = { ...release("0.0.18"), body: "Faster." };
  const said = `\n\nPassed over Tend 0.0.18: ${damaged}.`;
  const { api, responses, verify, store } = apple();
  const update = (releases: (typeof lost)[], check = false) =>
    submitUpdate(api, releases, verify, check, false, store);
  expect(await update([lost])).toBe(
    `The App Store is up to date at 0.0.16.${said}`,
  );
  expect(await update([lost, ready], true)).toBe(
    `Checked Tend 0.0.17 (2017). No changes made.${said}`,
  );
  expect(await update([lost, ready])).toEndWith(
    `Apple reports WAITING_FOR_REVIEW.${said}`,
  );
  responses[`apps/${app}/appStoreVersions`] = [
    live,
    {
      ...draft,
      attributes: { ...draft.attributes, appVersionState: "IN_REVIEW" },
    },
  ];
  expect(await update([lost, ready])).toBe(
    `Waiting for Apple on 0.0.17 (IN_REVIEW).${said}`,
  );
});

test("the log of a run warns once for each release passed over, in Tend's own words alone", async () => {
  const hostile = "Faster.\n::error::Stop%0A\n\nPassed over Tend 9.9.9: no.";
  const { api, verify, store } = apple();
  const summary = await submitUpdate(
    api,
    [
      { ...release("0.0.18"), body: hostile },
      ready,
      { ...release("0.0.19"), body: `${hostile}\n${ready.body}. ${remark}` },
    ],
    verify,
    true,
    false,
    store,
  );
  expect(logOf(summary).split("\n")).toEqual([
    "Checked Tend 0.0.17 (2017). No changes made.",
    `::warning::Passed over Tend 0.0.19: ${unsigned}.`,
    `::warning::Passed over Tend 0.0.18: ${damaged}.`,
  ]);
  expect(logOf("The App Store is up to date at 0.0.17.")).toBe(
    "The App Store is up to date at 0.0.17.",
  );
});

test("the screenshot comparison reads the highest ready version's listing", async () => {
  const { api, responses, writes, verify } = apple("0.0.19", "2019");
  responses[`apps/${app}/appStoreVersions`] = [live, distributed("0.0.17")];
  responses.builds = [
    { ...valid, attributes: { ...valid.attributes, version: "2019" } },
  ];
  responses["appStoreVersions/0.0.17/appStoreVersionLocalizations"] = [];
  await expect(
    submitUpdate(api, [release("0.0.19")], verify, false),
  ).rejects.toThrow("Expected the live English");
  expect(writes.some((w) => w.path === "reviewSubmissions")).toBe(false);
});

test("earlier ready versions do not masquerade as drafts or hide a real conflict", async () => {
  const prior = [distributed("0.0.15"), live];
  const { responses, run, writes } = apple();
  responses[`apps/${app}/appStoreVersions`] = [...prior, draft];
  expect(await run(true)).toContain("Checked Tend 0.0.17");
  responses[`apps/${app}/appStoreVersions`] = [
    ...prior,
    {
      ...draft,
      attributes: { ...draft.attributes, appVersionState: "REJECTED" },
    },
  ];
  await expect(run()).rejects.toThrow("Resolve the existing iOS version");
  responses[`apps/${app}/appStoreVersions`] = [
    ...prior,
    {
      ...draft,
      attributes: { ...draft.attributes, appVersionState: "IN_REVIEW" },
    },
  ];
  expect(await run()).toContain("Waiting for Apple");
  expect(writes).toEqual([]);
});

test("missing, duplicate or malformed ready versions cannot authorize a submission", async () => {
  for (const versions of [
    [],
    [live, distributed("0.0.16")],
    [live, distributed("bad")],
  ]) {
    const { responses, run, writes } = apple();
    responses[`apps/${app}/appStoreVersions`] = versions;
    await expect(run()).rejects.toThrow();
    expect(writes).toEqual([]);
  }
});

test("when an earlier submission is locked, only a verified signed delivery can stage its successor", async () => {
  const { api, responses, writes, pictures, store } = apple();
  responses[`apps/${app}/appStoreVersions`]!.push({
    ...draft,
    attributes: { ...draft.attributes, appVersionState: "WAITING_FOR_REVIEW" },
  });
  const verify = async () => {
    throw new Error("delivery unverified");
  };
  const list = [ready, release("0.0.19")];
  const update = (
    check: boolean,
    delivery: boolean,
    verified: (version: string, commit: string) => Promise<void> = verify,
  ) => submitUpdate(api, list, verified, check, delivery, store);
  expect(await update(true, true)).toContain("Waiting");
  expect(await update(false, false)).toContain("Waiting");
  await expect(update(false, true)).rejects.toThrow("delivery unverified");
  expect(pictures).toEqual([]);
  expect(await update(false, true, async () => {})).toContain(
    "Verified 1 screenshot groups for 0.0.19",
  );
  expect(pictures).toEqual([["stage"]]);

  // A release that never reached TestFlight has no successor to prepare.
  expect(
    await update(false, true, async () => {
      throw new NotOnTestFlight("v0.0.19");
    }),
  ).toBe("Waiting for Apple on 0.0.17 (WAITING_FOR_REVIEW).");
  expect([pictures.length, writes]).toEqual([1, []]);
});

test("every version compares its screenshots with the live ones before it is submitted", async () => {
  const { run, pictures } = apple();
  await run(true);
  expect(pictures).toEqual([]);
  await run();
  expect(pictures).toEqual([["replace", "live", "locale"]]);
});

test("a read-only check makes no changes, then the exact processed build ships automatically after approval", async () => {
  const { run, writes } = apple();
  expect(await run(true)).toContain("No changes");
  expect(writes).toHaveLength(0);
  expect(await run()).toContain("WAITING_FOR_REVIEW");
  expect(writes.map((w) => w.path)).toEqual([
    "appStoreVersions",
    "appStoreVersionLocalizations/locale",
    "reviewSubmissions",
    "reviewSubmissionItems",
    "reviewSubmissions/review",
  ]);
  expect(writes[0]?.data).toMatchObject({
    attributes: {
      platform: "IOS",
      versionString: "0.0.17",
      releaseType: "AFTER_APPROVAL",
    },
    relationships: {
      app: { data: { id: app } },
      build: { data: { id: "processed" } },
    },
  });
  expect(writes[1]?.data).toMatchObject({
    attributes: { whatsNew: releaseNotes("0.0.17") },
  });
  expect(writes[3]?.data).toMatchObject({
    relationships: { appStoreVersion: { data: { id: "new" } } },
  });
  expect(writes[4]?.data).toMatchObject({ attributes: { submitted: true } });
});

const editable = (state = "PREPARE_FOR_SUBMISSION") => ({
  id: "info",
  attributes: { state },
});
const infoTexts = {
  id: "infoLocale",
  attributes: { locale: "en-US", name: "A name", subtitle: "Old" },
};

test("listing text goes to the draft only where a file has it and Apple holds something else", async () => {
  const { run, responses, writes, texts } = apple();
  texts.version = { description: "New", keywords: "same" };
  texts.app = { name: "A name", subtitle: "New" };
  responses["appStoreVersions/new/appStoreVersionLocalizations"] = [
    {
      ...locale,
      attributes: {
        ...locale.attributes,
        description: "Old",
        keywords: "same",
      },
    },
  ];
  responses[`apps/${app}/appInfos`] = [
    { id: "liveInfo", attributes: { state: "READY_FOR_DISTRIBUTION" } },
    editable(),
  ];
  responses["appInfos/info/appInfoLocalizations"] = [infoTexts];
  await run();
  expect(writes.slice(1, 3)).toEqual([
    {
      method: "PATCH",
      path: "appStoreVersionLocalizations/locale",
      data: {
        type: "appStoreVersionLocalizations",
        id: "locale",
        attributes: { description: "New" },
      },
    },
    {
      method: "PATCH",
      path: "appInfoLocalizations/infoLocale",
      data: {
        type: "appInfoLocalizations",
        id: "infoLocale",
        attributes: { subtitle: "New" },
      },
    },
  ]);
  expect(writes[3]?.path).toBe("reviewSubmissions");
});

test("the name and subtitle need one editable English listing", async () => {
  for (const [infos, rows] of [
    [[], [infoTexts]],
    [[editable(), editable("READY_FOR_REVIEW")], [infoTexts]],
    [[editable()], []],
    [[editable()], [infoTexts, infoTexts]],
    [[editable()], [{ ...infoTexts, attributes: { locale: "fr-FR" } }]],
  ]) {
    const { run, responses, writes, texts } = apple();
    texts.app = { subtitle: "New" };
    responses[`apps/${app}/appInfos`] = infos!;
    responses["appInfos/info/appInfoLocalizations"] = rows!;
    await expect(run()).rejects.toThrow("listing");
    expect(writes.some((w) => w.path === "reviewSubmissions")).toBe(false);
  }
});

test("review notes are set from their file without reading or sending the contact", async () => {
  const held = {
    type: "appStoreReviewDetails",
    id: "detail",
    attributes: { notes: "Old" },
  };
  const { run, reads, writes, texts, details } = apple();
  texts.review = { notes: "Watch the video." };
  details.push(held);
  await run();
  expect(reads).toEqual([
    "appStoreVersions/new?include=appStoreReviewDetail&fields%5BappStoreReviewDetails%5D=notes",
  ]);
  expect(writes.filter((w) => w.path.startsWith("appStoreReview"))).toEqual([
    {
      method: "PATCH",
      path: "appStoreReviewDetails/detail",
      data: {
        type: "appStoreReviewDetails",
        id: "detail",
        attributes: { notes: "Watch the video." },
      },
    },
  ]);
  expect(JSON.stringify([reads, writes])).not.toContain("contact");
  const unchanged = apple();
  unchanged.texts.review = { notes: "Old" };
  unchanged.details.push(held);
  const missing = apple();
  for (const { run, writes } of [unchanged, missing]) {
    await run();
    expect(writes.some((w) => w.path.startsWith("appStoreReview"))).toBe(false);
  }
  expect(missing.reads).toEqual([]);
});

test("a version without review details stops until a person adds the contact, then the same draft goes on", async () => {
  const { run, responses, writes, texts, details } = apple();
  texts.review = { notes: "Watch the video." };
  await expect(run()).rejects.toThrow(
    "Apple has no App Review details for this version. Add the review contact to it in App Store Connect. The next scheduled run goes on from there.",
  );
  expect(writes.map((w) => w.path)).toEqual([
    "appStoreVersions",
    "appStoreVersionLocalizations/locale",
  ]);

  writes.length = 0;
  responses[`apps/${app}/appStoreVersions`]!.push(draft);
  details.push({
    type: "appStoreReviewDetails",
    id: "detail",
    attributes: { notes: null },
  });
  expect(await run()).toContain("Submitted Tend 0.0.17 (2017)");
  const paths = writes.map((w) => w.path);
  expect(paths).toContain("appStoreReviewDetails/detail");
  expect(paths).not.toContain("appStoreVersions");
});

test("a prepared review with other text stops instead of submitting it or changing it", async () => {
  for (const [field, texts] of [
    ["description", { version: { description: "New" } }],
    ["subtitle", { app: { subtitle: "New" } }],
    ["notes", { review: { notes: "New" } }],
  ] as const) {
    const prepared = apple();
    Object.assign(prepared.texts, texts);
    prepared.details.push({
      type: "appStoreReviewDetails",
      id: "detail",
      attributes: { notes: "Old" },
    });
    prepared.responses[`apps/${app}/appStoreVersions`]!.push(draft);
    prepared.responses[`apps/${app}/reviewSubmissions`] = [
      { id: "review", attributes: { state: "READY_FOR_REVIEW" } },
    ];
    prepared.responses["appStoreVersions/new/appStoreVersionLocalizations"] = [
      locale,
    ];
    prepared.responses[`apps/${app}/appInfos`] = [editable("READY_FOR_REVIEW")];
    prepared.responses["appInfos/info/appInfoLocalizations"] = [infoTexts];
    await expect(prepared.run()).rejects.toThrow(
      "The prepared update has different text: " + field,
    );
    expect(prepared.writes).toEqual([]);
  }
});

test("no second submission during review or distribution", async () => {
  for (const state of [
    "IN_REVIEW",
    "WAITING_FOR_REVIEW",
    "PROCESSING_FOR_DISTRIBUTION",
  ]) {
    const { run, responses, writes } = apple();
    responses[`apps/${app}/appStoreVersions`]!.push({
      ...draft,
      attributes: { ...draft.attributes, appVersionState: state },
    });
    expect(await run()).toContain("Waiting for Apple");
    expect(writes).toHaveLength(0);
  }
});

test("reject missing, ambiguous, mismatched or noncompliant builds and failed tag verification before writing", async () => {
  for (const builds of [
    [],
    [valid, valid],
    ...[
      { version: "2018" },
      { expired: true },
      { usesNonExemptEncryption: true },
      { processingState: "PROCESSING" },
    ].map((patch) => [
      { ...valid, attributes: { ...valid.attributes, ...patch } },
    ]),
  ]) {
    const { run, writes, responses } = apple();
    responses.builds = builds;
    await expect(run()).rejects.toThrow("TestFlight");
    expect(writes).toHaveLength(0);
  }
  const { api, writes } = apple();
  await expect(
    submitUpdate(
      api,
      [ready],
      async () => {
        throw new Error("wrong tag");
      },
      false,
    ),
  ).rejects.toThrow("wrong tag");
  expect(writes).toHaveLength(0);
});

test("retry a prepared review with just this version and never submit other items", async () => {
  for (const extra of [false, true]) {
    const { run, responses, writes } = apple();
    responses[`apps/${app}/appStoreVersions`]!.push(draft);
    responses[`apps/${app}/reviewSubmissions`] = [
      { id: "review", attributes: { state: "READY_FOR_REVIEW" } },
    ];
    responses["appStoreVersions/new/appStoreVersionLocalizations"] = [locale];
    responses["reviewSubmissions/review/items"] = extra ? [item, {}] : [item];
    if (extra) {
      await expect(run()).rejects.toThrow("unrelated");
      expect(writes).toHaveLength(0);
    } else {
      await run();
      expect(writes.map((w) => w.path)).toEqual(["reviewSubmissions/review"]);
    }
  }
});

test("store delivery uses protected main after successful CD or a scheduled retry", () => {
  const source = readFileSync(
    new URL("../../.github/workflows/app-store.yml", import.meta.url),
    "utf8",
  );
  expect(source).toContain("workflows: [Release to everyone]");
  expect(source).toContain("github.ref == 'refs/heads/main'");
  expect(source).toContain("github.event.workflow_run.conclusion == 'success'");
  expect(source).toContain(
    "github.event.workflow_run.event == 'workflow_dispatch'",
  );
  expect(source).toContain(
    "github.event.workflow_run.path == '.github/workflows/release.yml'",
  );
  expect(source).toContain("environment: deliver-app-store");
  expect(source).toContain("secrets.APP_STORE_API_PRIVATE_KEY");
  expect(source).toContain("cancel-in-progress: false");
  expect(source).not.toContain("head_sha");
});

test("an older draft an earlier run left is moved to the newest release, keeping its listing", async () => {
  const { api, responses, writes, verify, store } = apple("0.0.18", "2018");
  responses[`apps/${app}/appStoreVersions`]!.push(draft);
  responses.builds = [
    { ...valid, attributes: { ...valid.attributes, version: "2018" } },
  ];
  expect(
    await submitUpdate(api, [release("0.0.18")], verify, true, false, store),
  ).toContain("would move the 0.0.17 draft to 0.0.18");
  expect(writes).toEqual([]);
  await submitUpdate(api, [release("0.0.18")], verify, false, false, store);
  expect(writes.slice(0, 2)).toEqual([
    {
      method: "PATCH",
      path: "appStoreVersions/new",
      data: {
        type: "appStoreVersions",
        id: "new",
        attributes: { versionString: "0.0.18" },
      },
    },
    {
      method: "PATCH",
      path: "appStoreVersions/new/relationships/build",
      data: { type: "builds", id: "processed" },
    },
  ]);
  expect(writes.map((w) => w.path)).toContain("reviewSubmissions");
});

test("an older draft already ready for review is left for a person", async () => {
  const { api, responses, writes, verify, store } = apple("0.0.18", "2018");
  responses[`apps/${app}/appStoreVersions`]!.push({
    ...draft,
    attributes: { ...draft.attributes, appVersionState: "READY_FOR_REVIEW" },
  });
  responses.builds = [
    { ...valid, attributes: { ...valid.attributes, version: "2018" } },
  ];
  await expect(
    submitUpdate(api, [release("0.0.18")], verify, false, false, store),
  ).rejects.toThrow("Resolve the existing iOS version");
  expect(writes).toEqual([]);
});

test("a moved draft still linked to its older build is linked to the new one", async () => {
  const { api, responses, writes, verify, store } = apple("0.0.18", "2018");
  responses[`apps/${app}/appStoreVersions`]!.push({
    ...draft,
    attributes: { ...draft.attributes, versionString: "0.0.18" },
  });
  responses.builds = [
    {
      ...valid,
      id: "newer",
      attributes: { ...valid.attributes, version: "2018" },
    },
  ];
  responses["builds/processed"] = [
    { ...valid, attributes: { ...valid.attributes, version: "2017" } },
  ];
  await submitUpdate(api, [release("0.0.18")], verify, false, false, store);
  expect(writes[0]).toEqual({
    method: "PATCH",
    path: "appStoreVersions/new/relationships/build",
    data: { type: "builds", id: "newer" },
  });
});
