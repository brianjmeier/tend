import { expect, test } from "bun:test";
import { createHash, generateKeyPairSync, verify } from "node:crypto";
import { deliver, googlePlay } from "./google-play";

const { privateKey, publicKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
});
const account = {
  type: "service_account",
  client_email: "cd@tend.example",
  private_key_id: "key-1",
  private_key: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
};
const bundle = Buffer.from("a signed bundle");
const digest = createHash("sha256").update(bundle).digest("hex");
const certificate = "ab".repeat(32);
const asPlayWritesIt = certificate.toUpperCase().match(/../g)!.join(":");
const release = {
  version: "0.0.22",
  number: 2022,
  bundle,
  digest,
  certificate,
  notes: "What changed",
};

type Track = {
  track: string;
  releases?: { versionCodes?: string[]; status?: string }[];
};
type Call = { method: string; path: string; body?: unknown };
const signedBy = (...hashes: string[]) => ({
  generatedApks: hashes.map((certificateSha256Hash) => ({
    certificateSha256Hash,
    generatedSplitApks: [{ downloadId: "1" }],
  })),
});
const refusal = (status: number, message: string, reason?: string) =>
  Response.json(
    { error: { code: status, message, details: reason ? [{ reason }] : [] } },
    { status },
  );

// A stand-in for Google's token endpoint and the androidpublisher v3 API: an
// edit is a copy of the tracks, and only a commit makes it theirs. A commit
// cancels the review under way unless it asks for an error instead.
const fakePlay = () => {
  let tracks: Track[] = [
    { track: "production" },
    { track: "alpha", releases: [{ versionCodes: ["2019"] }] },
    { track: "internal", releases: [{ versionCodes: ["2018"] }] },
    { track: "wear:production" },
  ];
  let time = 1_800_000_000_000;
  const edits = new Map<string, Track[]>();
  const calls: Call[] = [];
  const tokens: string[] = [];
  const answers: {
    upload: object;
    generated: (number: number, reads: number) => Response;
    refuse?: (call: Call) => Response | undefined;
    inReview?: string;
  } = {
    upload: { versionCode: 2022, sha256: digest },
    generated: () => Response.json(signedBy(asPlayWritesIt)),
  };
  let reads = 0;
  const work = {
    now: () => time,
    pause: async (ms: number) => {
      time += ms;
    },
    async send(input: string, init: RequestInit) {
      expect([init.redirect, init.signal instanceof AbortSignal]).toEqual([
        "error",
        true,
      ]);
      const url = new URL(input);
      if (url.href === "https://oauth2.googleapis.com/token") {
        const asked = new URLSearchParams(String(init.body));
        expect(asked.get("grant_type")).toBe(
          "urn:ietf:params:oauth:grant-type:jwt-bearer",
        );
        tokens.push(asked.get("assertion")!);
        return Response.json({ access_token: "token", expires_in: 3600 });
      }
      expect(url.origin).toBe("https://androidpublisher.googleapis.com");
      expect(new Headers(init.headers).get("Authorization")).toBe(
        "Bearer token",
      );
      const app = "androidpublisher/v3/applications/dev.tend.window/";
      const path = (url.pathname + url.search).slice(1).replace(app, "");
      const call: Call = { method: init.method!, path };
      if (typeof init.body === "string") call.body = JSON.parse(init.body);
      else if (init.body) call.body = Buffer.from(init.body as Uint8Array);
      calls.push(call);
      const refused = answers.refuse?.(call);
      if (refused) return refused;
      if (path === "edits") {
        const id = "edit" + calls.length;
        edits.set(id, structuredClone(tracks));
        return Response.json({ id });
      }
      if (path.startsWith("generatedApks/"))
        return answers.generated(Number(path.split("/")[1]), ++reads);
      const id = /edits\/(edit\d+)/.exec(path)![1]!;
      const edit = edits.get(id);
      if (!edit) return refusal(400, "This edit is no longer open");
      if (init.method === "DELETE") {
        edits.delete(id);
        return new Response(null, { status: 204 });
      }
      if (path.endsWith("/tracks")) return Response.json({ tracks: edit });
      if (path.startsWith("upload/")) return Response.json(answers.upload);
      if (init.method === "PUT") {
        const track = call.body as Track;
        edit.find((one) => one.track === track.track)!.releases =
          track.releases;
        return Response.json(track);
      }
      if (path.includes(":commit")) {
        if (answers.inReview && path.endsWith("=ERROR_IF_IN_REVIEW"))
          return refusal(
            400,
            "You already have changes in review.",
            "CHANGES_ALREADY_IN_REVIEW",
          );
        delete answers.inReview;
        tracks = edit;
        edits.clear();
      }
      return Response.json({ id });
    },
  };
  const run = (mode: "check" | "on", changes: Partial<typeof release> = {}) =>
    deliver(
      googlePlay(JSON.stringify(account), work),
      { ...release, ...changes },
      mode,
      work,
    );
  const on = (track: string) =>
    tracks.find((one) => one.track === track)?.releases?.[0]?.versionCodes;
  return {
    answers,
    calls,
    edits,
    tokens,
    work,
    run,
    on,
    hold: (next: Track[]) => (tracks = next),
    elapsed: () => time - 1_800_000_000_000,
    commits: () => calls.filter((call) => call.path.includes(":commit")),
  };
};

test("a service account trades one RS256 assertion for a token and uses it for every call", async () => {
  const play = fakePlay();
  await play.run("on");
  expect(play.tokens).toHaveLength(1);
  const [header, claims, signature] = play.tokens[0]!.split(".");
  const read = (part: string) =>
    JSON.parse(Buffer.from(part, "base64url").toString());
  expect(read(header!)).toEqual({ alg: "RS256", typ: "JWT", kid: "key-1" });
  const { iat, exp, ...named } = read(claims!);
  expect(named).toEqual({
    iss: "cd@tend.example",
    scope: "https://www.googleapis.com/auth/androidpublisher",
    aud: "https://oauth2.googleapis.com/token",
  });
  expect([iat, exp - iat]).toEqual([1_800_000_000, 3600]);
  expect(
    verify(
      "RSA-SHA256",
      Buffer.from(header + "." + claims),
      publicKey,
      Buffer.from(signature!, "base64url"),
    ),
  ).toBe(true);
});

test("a key that is not a service account's is refused without repeating any of it", async () => {
  const { work } = fakePlay();
  for (const secret of [
    "",
    "hunter2",
    '{"private_key":"hunter2"',
    JSON.stringify({ ...account, type: "authorized_user" }),
    JSON.stringify({ ...account, private_key: "" }),
  ]) {
    let message = "";
    try {
      googlePlay(secret, work);
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toBe(
      "PLAY_SERVICE_ACCOUNT_JSON is not a service account key",
    );
  }
});

test("the release reaches internal testing, and Alpha only once Play's own APKs carry Tend's certificate", async () => {
  const play = fakePlay();
  play.answers.generated = (number, reads) => {
    expect([number, play.on("internal"), play.on("alpha")]).toEqual([
      2022,
      ["2022"],
      ["2019"],
    ]);
    if (reads === 1) return refusal(404, "Not found");
    return Response.json(reads === 2 ? {} : signedBy(asPlayWritesIt));
  };
  expect(await play.run("on")).toContain(
    "Tend 0.0.22 (2022) is on Google Play's internal and Alpha tracks",
  );
  const releases = [
    {
      versionCodes: ["2022"],
      status: "completed",
      releaseNotes: [{ language: "en-US", text: "What changed" }],
    },
  ];
  expect(play.calls).toEqual([
    { method: "POST", path: "edits", body: {} },
    { method: "GET", path: "edits/edit1/tracks" },
    {
      method: "POST",
      path: "upload/edits/edit1/bundles?uploadType=media",
      body: bundle,
    },
    {
      method: "PUT",
      path: "edits/edit1/tracks/internal",
      body: { track: "internal", releases },
    },
    {
      method: "POST",
      path: "edits/edit1:commit?changesInReviewBehavior=ERROR_IF_IN_REVIEW",
    },
    ...Array(3).fill({ method: "GET", path: "generatedApks/2022" }),
    { method: "POST", path: "edits", body: {} },
    {
      method: "PUT",
      path: "edits/edit9/tracks/alpha",
      body: { track: "alpha", releases },
    },
    {
      method: "POST",
      path: "edits/edit9:commit?changesInReviewBehavior=ERROR_IF_IN_REVIEW",
    },
  ]);
  expect([
    play.on("internal"),
    play.on("alpha"),
    play.on("production"),
  ]).toEqual([["2022"], ["2022"], undefined]);
});

test("Play's own name for the internal track is used, whichever one it lists", async () => {
  const play = fakePlay();
  play.hold([{ track: "alpha" }, { track: "qa" }]);
  await play.run("on");
  expect(play.on("qa")).toEqual(["2022"]);
});

test("a version code below one Play holds, or one a person has as a draft, is refused before the upload", async () => {
  for (const [track, code] of [
    ["internal", "2022"],
    ["alpha", "2022"],
    ["production", "2022"],
    ["wear:production", "2022"],
    ["alpha", "2023"],
  ] as const) {
    const play = fakePlay();
    const held: Track[] = ["internal", "alpha", "production", "wear:production"]
      .filter((name) => name !== track)
      .map((name) => ({ track: name }));
    play.hold([
      ...held,
      { track, releases: [{ versionCodes: ["2001", code], status: "draft" }] },
    ]);
    for (const mode of ["check", "on"] as const)
      await expect(play.run(mode)).rejects.toThrow(
        `Google Play already has ${code} on ${track}`,
      );
    expect(play.calls.some((call) => call.path.startsWith("upload/"))).toBe(
      false,
    );
    expect([play.commits(), play.edits.size]).toEqual([[], 0]);
  }
});

test("the wrong bundle, version, certificate setting or tracks stop before the upload", async () => {
  for (const [changes, said] of [
    [{ bundle: Buffer.from("another") }, "does not match the digest"],
    [{ digest: "" }, "does not match the digest"],
    [{ certificate: "abc" }, "ANDROID_CERT_SHA256"],
  ] as const) {
    const play = fakePlay();
    await expect(play.run("on", changes)).rejects.toThrow(said);
    expect(play.calls).toEqual([]);
  }
  for (const tracks of [["internal"], ["alpha"], ["internal", "qa", "alpha"]]) {
    const play = fakePlay();
    play.hold(tracks.map((track) => ({ track })));
    await expect(play.run("on")).rejects.toThrow(
      "Expected one internal track and Alpha, Google Play lists " +
        tracks.join(", "),
    );
    expect([play.calls.length, play.edits.size]).toEqual([3, 0]);
  }
});

test("nothing is committed when Play received another bundle or refuses a step, and the edit is thrown away", async () => {
  for (const upload of [
    { versionCode: 2021, sha256: digest },
    { versionCode: 2022, sha256: "other" },
  ]) {
    const play = fakePlay();
    play.answers.upload = upload;
    await expect(play.run("on")).rejects.toThrow("Google Play read");
    expect([play.commits(), play.edits.size]).toEqual([[], 0]);
  }
  for (const [step, path] of [
    ["POST", "bundles"],
    ["PUT", "tracks/internal"],
    ["POST", ":commit"],
  ] as const) {
    const play = fakePlay();
    play.answers.refuse = (call) =>
      call.method === step && call.path.includes(path)
        ? refusal(400, "Not like this.", "REASON")
        : undefined;
    await expect(play.run("on")).rejects.toThrow(
      "returned HTTP 400 REASON: Not like this.",
    );
    expect([play.on("internal"), play.on("alpha"), play.edits.size]).toEqual([
      ["2018"],
      ["2019"],
      0,
    ]);
  }
});

test("a review under way is left alone, also one that starts while Play makes the APKs", async () => {
  const refused =
    "returned HTTP 400 CHANGES_ALREADY_IN_REVIEW: You already have changes in review.";
  const before = fakePlay();
  before.answers.inReview = "production";
  await expect(before.run("on")).rejects.toThrow(refused);
  expect([before.on("internal"), before.on("alpha")]).toEqual([
    ["2018"],
    ["2019"],
  ]);

  const during = fakePlay();
  during.answers.generated = (_, reads) => {
    if (reads === 1) return refusal(404, "Not found");
    during.answers.inReview = "production";
    return Response.json(signedBy(certificate));
  };
  const message = await during.run("on").catch((error: Error) => error.message);
  expect(message).toContain("is on the internal track only");
  expect(message).toContain(refused);
  expect([during.on("internal"), during.on("alpha")]).toEqual([
    ["2022"],
    ["2019"],
  ]);
  for (const play of [before, during])
    expect([play.answers.inReview, play.edits.size]).toEqual(["production", 0]);
});

test("another certificate, a mix or an unreadable one keeps the release off Alpha", async () => {
  const other = "cd".repeat(32);
  for (const hashes of [[other], [certificate, other], ["not a hash"]]) {
    const play = fakePlay();
    play.answers.generated = () => Response.json(signedBy(...hashes));
    const message = await play.run("on").catch((error: Error) => error.message);
    expect(message).toContain(
      "Tend 0.0.22 (2022) is on the internal track only",
    );
    expect(message).toContain(
      `Google Play signs 2022 with ${hashes.join(", ")}, not ${certificate}`,
    );
    expect([play.on("alpha"), play.commits().length]).toEqual([["2019"], 1]);
  }
});

test("the wait for Play's APKs is bounded, and says when Play answered without any", async () => {
  for (const nothing of [
    () => refusal(404, "Not found"),
    () => Response.json({ generatedApks: [] }),
    // A signing key with no APK under it is not proof of a signed APK.
    () =>
      Response.json({
        generatedApks: [{ certificateSha256Hash: certificate }],
      }),
  ]) {
    const slow = fakePlay();
    slow.answers.generated = nothing;
    const message = await slow.run("on").catch((error: Error) => error.message);
    expect(message).toContain(
      "Google Play listed no APKs for 2022 within 15 minutes",
    );
    expect(message).toContain("is on the internal track only");
    expect([slow.on("alpha"), slow.elapsed()]).toEqual([["2019"], 900_000]);
  }
});

const outages = [
  [() => refusal(503, "Unavailable"), "HTTP 503 Unavailable"],
  [() => refusal(500, "Internal"), "HTTP 500 Internal"],
  [() => refusal(429, "Slow down"), "HTTP 429 Slow down"],
  [
    () => {
      throw new DOMException("The operation timed out.", "TimeoutError");
    },
    "The operation timed out.",
  ],
] as const;

test("a commit Play does not answer is never told as done or undone", async () => {
  for (const [track, before] of [
    ["internal", 0],
    ["alpha", 1],
  ] as const)
    for (const [outage, said] of outages) {
      const play = fakePlay();
      play.answers.refuse = ({ path }) =>
        path.includes(":commit") && play.commits().length > before
          ? outage()
          : undefined;
      const message = await play
        .run("on")
        .catch((error: Error) => error.message);
      expect(message).toContain(
        `did not say whether it put Tend 0.0.22 (2022) on ${track}: `,
      );
      expect(message).toContain(said);
      expect(message).not.toContain("internal track only");
    }
});

test("an outage while Play makes the APKs is waited out, since a rerun could not resume", async () => {
  for (const [outage, said] of outages) {
    const back = fakePlay();
    back.answers.generated = (_, reads) =>
      reads < 3 ? outage() : Response.json(signedBy(certificate));
    await back.run("on");
    expect([back.on("alpha"), back.elapsed()]).toEqual([["2022"], 30_000]);

    const down = fakePlay();
    down.answers.generated = outage;
    const message = await down.run("on").catch((error: Error) => error.message);
    expect(message).toContain("is on the internal track only");
    expect(message).toContain("within 15 minutes");
    expect(message).toContain(said);
    expect([down.on("alpha"), down.elapsed()]).toEqual([["2019"], 900_000]);
  }
});

test("an outage that passed is not blamed when Play then answers without APKs", async () => {
  const play = fakePlay();
  play.answers.generated = (_, reads) =>
    reads === 1 ? refusal(503, "Unavailable") : Response.json({});
  const message = await play.run("on").catch((error: Error) => error.message);
  expect(message).toContain("listed no APKs for 2022 within 15 minutes");
  expect(message).not.toContain("503");
});

test("a refusal to read the APKs stops at once", async () => {
  for (const status of [400, 401, 403]) {
    const play = fakePlay();
    play.answers.generated = () => refusal(status, "No");
    await expect(play.run("on")).rejects.toThrow(`HTTP ${status} No`);
    expect([play.on("alpha"), play.elapsed()]).toEqual([["2019"], 0]);
  }
});

test("a check runs the whole edit and commits none of it", async () => {
  const play = fakePlay();
  expect(await play.run("check")).toBe(
    "Checked Tend 0.0.22 (2022) with Google Play. Play signs 2019 with Tend's certificate. Nothing was committed.",
  );
  expect(play.calls.map(({ method, path }) => `${method} ${path}`)).toEqual([
    "POST edits",
    "GET edits/edit1/tracks",
    "POST upload/edits/edit1/bundles?uploadType=media",
    "PUT edits/edit1/tracks/internal",
    "PUT edits/edit1/tracks/alpha",
    "POST edits/edit1:validate",
    "GET generatedApks/2019",
    "DELETE edits/edit1",
  ]);
  expect([play.on("internal"), play.on("alpha")]).toEqual([["2018"], ["2019"]]);

  const wrong = fakePlay();
  wrong.answers.generated = () => Response.json(signedBy("cd".repeat(32)));
  await expect(wrong.run("check")).rejects.toThrow("Google Play signs 2019");
  expect([wrong.commits(), wrong.edits.size]).toEqual([[], 0]);

  // Nothing was committed, so a check can stop at an outage and be run again.
  const down = fakePlay();
  down.answers.generated = () => refusal(503, "Unavailable");
  await expect(down.run("check")).rejects.toThrow("HTTP 503");
  expect([down.commits(), down.edits.size, down.elapsed()]).toEqual([[], 0, 0]);

  const first = fakePlay();
  first.hold([{ track: "alpha" }, { track: "internal" }]);
  expect(await first.run("check")).toContain(
    "Play has no APKs to compare certificates with yet",
  );
});

test("a delivery that stopped goes on from where Play is, and one that is through changes nothing", async () => {
  const internalOnly = fakePlay();
  internalOnly.hold([
    { track: "alpha", releases: [{ versionCodes: ["2019"] }] },
    { track: "internal", releases: [{ versionCodes: ["2022"] }] },
  ]);
  expect(await internalOnly.run("on")).toContain("internal and Alpha");
  expect(internalOnly.on("alpha")).toEqual(["2022"]);
  for (const track of ["alpha", "production"]) {
    const through = fakePlay();
    through.hold([
      { track: "production" },
      { track: "alpha" },
      { track: "internal" },
      { track, releases: [{ versionCodes: ["2022"] }] },
    ]);
    expect(await through.run("on")).toContain("already on Google Play");
    expect([through.commits(), through.edits.size]).toEqual([[], 0]);
  }
  expect(
    internalOnly.calls.some((call) => call.path.startsWith("upload/")),
  ).toBe(false);
});
