import { expect, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { updatesAfter } from "./app-store";
import * as release from "./release";
import * as testflight from "./testflight";
import * as upgrade from "./upgrade";

const commit = `ab12cd34${"0".repeat(32)}`;
type Step = {
  uses?: string;
  run?: string;
  env?: Record<string, string>;
  with?: Record<string, string>;
};
type Job = {
  needs?: string[];
  if?: string;
  uses?: string;
  environment?: string;
  permissions?: Record<string, string>;
  steps?: Step[];
};
const text = (name: string) =>
  Bun.file(
    resolve(import.meta.dir, `../../.github/workflows/${name}.yml`),
  ).text();
const jobsOf = async (name: string) =>
  (Bun.YAML.parse(await text(name)) as { jobs: Record<string, Job> }).jobs;
const runs = (job: Job) =>
  (job.steps ?? []).map((step) => step.run ?? "").join("\n");

test("one job puts a candidate together, from the uploads both sides tested, so nothing races", async () => {
  for (const name of ["update", "mobile-release"]) {
    const said = await text(name);
    expect(said).not.toMatch(/gh release (create|upload|edit)/);
    expect(said).not.toContain("contents: write");
  }
  const { complete } = await jobsOf("cut-release");
  expect(complete!.needs).toEqual([
    "decide",
    "ci",
    "desktop",
    "phones",
    "testflight",
  ]);
  const downloads = complete!.steps!.filter((step) =>
    step.uses?.startsWith("actions/download-artifact@"),
  );
  expect(downloads.map((step) => step.with!["artifact-ids"])).toEqual([
    "${{ needs.desktop.outputs.signed }},${{ needs.phones.outputs.apk }}",
  ]);
});

test("what was tested is recorded before anything is uploaded, and the draft is held to it", async () => {
  const { complete } = await jobsOf("cut-release");
  const said = runs(complete!);
  const order = [
    "shasum -a 256 -c SHA256SUMS",
    "tested.txt",
    "gh release create",
    "digest",
    "--draft=false",
  ].map((words) => said.indexOf(words));
  expect(order).not.toContain(-1);
  expect(order).toEqual([...order].sort((one, other) => one - other));
  expect(said).not.toContain("gh release download");
});

test("TestFlight gets a build only after the desktop, Android and CI passed", async () => {
  const { testflight: flight } = await jobsOf("cut-release");
  expect(flight!.needs).toEqual(["decide", "ci", "desktop", "phones"]);
  expect(flight!.environment).toBe("deliver-ios");
  expect(await text("mobile-release")).not.toContain("--upload-app");
});

test("CI runs once for a cut", async () => {
  const found = await Promise.all(
    ["cut-release", "update", "mobile-release"].map(
      async (name) =>
        (await text(name)).split("uses: ./.github/workflows/ci.yml").length - 1,
    ),
  );
  expect(found).toEqual([1, 0, 0]);
});

test("a token that may touch workflow files makes every release", async () => {
  for (const [name, job] of [
    ["cut-release", "complete"],
    ["release", "release"],
  ] as const) {
    const step = (await jobsOf(name))[job]!.steps!.find((one) =>
      one.run?.includes("gh release create"),
    )!;
    expect(step.env!["GH_TOKEN"]).toContain("secrets.RELEASE_TOKEN");
    expect(step.env!["GH_TOKEN"]).not.toContain("github.token");
  }
});

test("a release and its tag appear together, and the next number still follows one that is already out", async () => {
  const { release: job, next, play } = await jobsOf("release");
  expect(runs(job!)).not.toMatch(/git (tag|push)|--verify-tag/);
  expect(runs(job!)).toContain('--target "$COMMIT"');
  expect(next!.if).toBeUndefined();
  expect(runs(next!)).toContain("gh pr list");
  expect(play!.if).toContain("needs.release.outputs.done != 'true'");
});

test("the Play bundle lasts as long as a candidate can be released", async () => {
  const { "phone-android": phone } = await jobsOf("phone-beta");
  const play = phone!.steps!.find((step) =>
    String(step.with?.["name"]).startsWith("tend-play-"),
  )!;
  expect(Number(play.with!["retention-days"])).toBe(90);
});

test("the App Store finds the release in the exact words a release is given", () => {
  const written = (candidate: string) => [
    {
      tag_name: "v0.0.26",
      draft: false,
      prerelease: false,
      body: release.notesOf(commit, candidate),
      assets: [{ name: "Tend-10872.apk" }],
    },
  ];
  expect(updatesAfter(written("Candidate"), "0.0.25")).toEqual([
    { version: "0.0.26", number: 10872, sha: commit },
  ]);
  expect(
    updatesAfter(
      written(
        "Mac build is ad hoc and not notarized by Apple. No TestFlight build in this candidate.",
      ),
      "0.0.25",
    ),
  ).toEqual([]);
});

test("the last release is found however many candidates came after it", async () => {
  const candidates = Array.from({ length: 230 }, (_, at) => ({
    tag_name: `candidate-${at.toString(16).padStart(8, "0")}`,
    draft: false,
    prerelease: true,
  }));
  const all = [
    ...candidates,
    { tag_name: "v0.0.25", draft: false, prerelease: false },
  ];
  const read = await upgrade.everyRelease(async (page) =>
    all.slice((page - 1) * 100, page * 100),
  );
  expect(read).toHaveLength(231);
  expect(upgrade.previousRelease(read, "v0.0.0")).toBe("v0.0.25");
});

test("a recut goes on with the iPhone build Apple already has, unless it is unusable", async () => {
  const has = (processingState: string, expired: boolean) => async () => [
    { attributes: { processingState, expired, version: "10872" } },
  ];
  expect(await testflight.isUploaded("10872", async () => [])).toBe(false);
  expect(await testflight.isUploaded("10872", has("VALID", false))).toBe(true);
  expect(await testflight.isUploaded("10872", has("PROCESSING", false))).toBe(
    true,
  );
  for (const find of [has("VALID", true), has("INVALID", false)])
    await expect(testflight.isUploaded("10872", find)).rejects.toThrow("10872");
});

test("the released copy names its own files, so its updates outlive the candidate's page", () => {
  const from =
    "https://github.com/owner/tend/releases/download/candidate-ab12cd34/";
  const feed = JSON.stringify({
    version: "0.0.26",
    platforms: { a: { url: `${from}Tend.tar.gz`, signature: "s" } },
  });
  const made = release.feedFor(feed, "ab12cd34", "0.0.26");
  expect(JSON.parse(made)).toEqual({
    version: "0.0.26",
    platforms: {
      a: {
        url: "https://github.com/owner/tend/releases/download/v0.0.26/Tend.tar.gz",
        signature: "s",
      },
    },
  });
  expect(() => release.feedFor(made, "ab12cd34", "0.0.26")).toThrow();
});

const GH = `#!/bin/bash
case "$*" in
  *visibility*) echo public ;;
  *compare/*) echo "- feat: One thing" ;;
  *"releases?per_page"*) [[ -d "$STORE/draft" ]] && echo 7 ;;
  *releases/7*)
    cd "$STORE/draft" && shasum -a 256 -- * ;;
  "release create"*)
    mkdir "$STORE/draft"
    for one in "$@"; do [[ "$one" == files/* ]] && cp "$one" "$STORE/draft/"; done
    [[ -z "$SPOIL" ]] || echo changed > "$STORE/draft/$SPOIL" ;;
  "release edit"*) echo "$*" > "$STORE/published" ;;
  *) echo "unexpected gh $*" >&2; exit 1 ;;
esac
exit 0
`;

const completed = async (spoil: string, stale: boolean) => {
  const root = mkdtempSync(join(tmpdir(), "tend-complete-"));
  try {
    const files = join(root, "files");
    mkdirSync(files);
    const bin = join(root, "bin");
    mkdirSync(bin);
    await Bun.write(join(bin, "gh"), GH);
    chmodSync(join(bin, "gh"), 0o755);
    symlinkSync(Bun.which("jq")!, join(bin, "jq"));
    const sum = (name: string) =>
      `${new Bun.CryptoHasher("sha256").update(readFileSync(join(files, name))).digest("hex")}  ${name}\n`;
    await Bun.write(
      join(files, "latest.json"),
      JSON.stringify({
        commit,
        version: "0.0.26",
        notes: "0.0.26+872.ab12cd34.0123456789ab",
        platforms: { a: 1, b: 2, c: 3 },
      }),
    );
    await Bun.write(join(files, "Tend-10872.apk"), stale ? "old" : "app");
    await Bun.write(
      join(files, "Tend-10872.apk.sha256"),
      `${new Bun.CryptoHasher("sha256").update("app").digest("hex")}  Tend-10872.apk\n`,
    );
    await Bun.write(join(files, "SHA256SUMS"), sum("latest.json"));
    const { complete } = await jobsOf("cut-release");
    const script = complete!
      .steps!.filter((step) => step.run && !step.run.includes("APK_ID"))
      .map((step) => `(\n${step.run}\n)`)
      .join("\n");
    const ran = Bun.spawnSync(["/bin/bash", "-eo", "pipefail", "-c", script], {
      cwd: root,
      env: {
        PATH: `${bin}:/usr/bin:/bin`,
        STORE: root,
        SPOIL: spoil,
        SOURCE: commit,
        TAG: "candidate-ab12cd34",
        VERSION: "0.0.26",
        CURRENT: "0.0.25",
        BASELINE: "0".repeat(40),
        APPLE_MODE: "signed",
        DISTRIBUTION: "owner/tend",
        GITHUB_REPOSITORY: "owner/tend",
        GITHUB_RUN_ID: "1",
        GITHUB_STEP_SUMMARY: join(root, "summary"),
      },
    });
    return {
      code: ran.exitCode,
      said: ran.stderr.toString(),
      published: existsSync(join(root, "published")),
      notes: existsSync(join(root, "notes.md"))
        ? readFileSync(join(root, "notes.md"), "utf8")
        : "",
    };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
};

test("the steps themselves publish a whole candidate, and nothing when a file differs before or after the upload", async () => {
  const good = await completed("", false);
  expect([good.said, good.code, good.published]).toEqual(["", 0, true]);
  expect(good.notes).toStartWith(`Source commit ${commit}\n`);
  expect(good.notes).toContain("Keep this page");
  expect(good.notes).toContain("- feat: One thing");
  for (const bad of [
    await completed("Tend-10872.apk", false),
    await completed("extra.txt", false),
    await completed("", true),
  ]) {
    expect(bad.code).not.toBe(0);
    expect(bad.published).toBe(false);
  }
});
