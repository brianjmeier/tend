import { expect, test } from "bun:test";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { updatesAfter } from "./app-store";
import * as release from "./release";
import * as testflight from "./testflight";
import * as upgrade from "./upgrade";

const commit = `ab12cd34${"0".repeat(32)}`;
type Step = {
  if?: string;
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
    "diff tested.txt -\n          gh release edit".replace("          ", ""),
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

test("a release goes to everyone only after Apple has processed its iPhone build", async () => {
  const { check, apple, release: job } = await jobsOf("release");
  expect(runs(check!)).toContain("bun tooling/release/release.ts");
  expect(runs(apple!)).toContain("testflight.ts wait");
  expect(apple!.needs).toEqual(["check"]);
  // A skipped job would skip the next number and Google Play with it.
  expect(apple!.if).toBeUndefined();
  const wait = apple!.steps!.find((step) => step.run?.includes(" wait"))!;
  expect(wait.if).toBe(
    "needs.check.outputs.done != 'true' && needs.check.outputs.iphone != ''",
  );
  expect(job!.needs).toEqual(["check", "apple"]);
  expect(job!.if).not.toMatch(/always|cancelled|failure/);
});

test("the key for TestFlight and the token that publishes never meet in one job", async () => {
  const { check, apple, release: job } = await jobsOf("release");
  expect(apple!.environment).toBe("deliver-ios");
  expect(JSON.stringify(apple)).not.toContain("RELEASE_TOKEN");
  for (const one of [check, job])
    expect(JSON.stringify(one)).not.toContain("TESTFLIGHT");
  expect(JSON.stringify(check)).not.toContain("RELEASE_TOKEN");
});

test("a release that Apple holds up says that nothing was released", async () => {
  const { apple } = await jobsOf("release");
  const step = apple!.steps!.find((one) =>
    one.run?.includes("testflight.ts wait"),
  )!;
  const root = mkdtempSync(join(tmpdir(), "tend-apple-"));
  try {
    const ends = (code: number) => {
      const bun = join(root, "bun");
      const summary = join(root, `summary-${code}`);
      writeFileSync(
        bun,
        `#!/bin/bash\ncat "$ASC_KEY_PATH" > "${root}/key"\necho "$ASC_KEY_PATH" > "${root}/path"\nexit ${code}\n`,
      );
      chmodSync(bun, 0o755);
      writeFileSync(summary, "");
      const ran = Bun.spawnSync(
        ["/bin/bash", "-eo", "pipefail", "-c", step.run!],
        {
          env: {
            PATH: `${root}:/usr/bin:/bin`,
            RUNNER_TEMP: root,
            ASC_KEY_ID: "KEY1",
            ASC_ISSUER: "issuer",
            ASC_PRIVATE_KEY: "pem",
            BUILD_NUMBER: "10872",
            VERSION: "0.0.26",
            GITHUB_STEP_SUMMARY: summary,
          },
        },
      );
      expect(readFileSync(join(root, "key"), "utf8")).toBe("pem\n");
      expect(existsSync(readFileSync(join(root, "path"), "utf8").trim())).toBe(
        false,
      );
      return [ran.exitCode, readFileSync(summary, "utf8")] as const;
    };
    expect(ends(0)).toEqual([0, ""]);
    const [code, said] = ends(1);
    expect(code).not.toBe(0);
    expect(said).toContain("Nothing was released");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("CI runs once for a cut", async () => {
  const found = await Promise.all(
    ["source", "cut-release", "update", "mobile-release"].map(
      async (name) =>
        (await text(name)).split("uses: ./.github/workflows/ci.yml").length - 1,
    ),
  );
  expect(found).toEqual([1, 0, 0, 0]);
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
  const { release: job, next } = await jobsOf("release");
  expect(runs(job!)).not.toMatch(/git (tag|push)|--verify-tag/);
  expect(runs(job!)).toContain('--target "$COMMIT"');
  expect(next!.if).toBeUndefined();
  expect(runs(next!)).toContain("gh pr list");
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
  *releases/tags/*)
    [[ -f "$STORE/published" ]] || exit 1
    cd "$STORE/draft" && shasum -a 256 -- * ;;
  *"releases?per_page"*) [[ -d "$STORE/draft" && ! -f "$STORE/published" ]] && echo 7 ;;
  *releases/7*)
    cd "$STORE/draft" && shasum -a 256 -- * ;;
  "release create"*)
    [[ ! -f "$STORE/published" ]] || { echo "a release with the same tag name already exists" >&2; exit 1; }
    mkdir "$STORE/draft"
    for one in "$@"; do [[ "$one" == files/* ]] && cp "$one" "$STORE/draft/"; done
    [[ -z "$SPOIL" ]] || echo changed > "$STORE/draft/$SPOIL" ;;
  "release edit"*) echo "$*" > "$STORE/published" ;;
  *) echo "unexpected gh $*" >&2; exit 1 ;;
esac
exit 0
`;

const completed = async (spoil: string, stale: boolean, times = 1) => {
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
    await Bun.write(
      join(bin, "bun"),
      '#!/bin/bash\necho "- feat: One thing"\n',
    );
    chmodSync(join(bin, "bun"), 0o755);
    const output = join(root, "output");
    const once = () => {
      rmSync(join(root, "record"), { force: true });
      rmSync(output, { force: true });
      for (const step of complete!.steps!) {
        const isOut =
          existsSync(output) &&
          readFileSync(output, "utf8").includes("out=true");
        if (step.if !== undefined && isOut) continue;
        if (step.uses?.startsWith("actions/upload-artifact@")) {
          copyFileSync(join(root, "tested.txt"), join(root, "record"));
          continue;
        }
        if (step.run === undefined || step.run.includes("APK_ID")) continue;
        const ran = Bun.spawnSync(
          ["/bin/bash", "-eo", "pipefail", "-c", step.run],
          {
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
              GITHUB_OUTPUT: output,
              GITHUB_STEP_SUMMARY: join(root, "summary"),
            },
          },
        );
        if (ran.exitCode !== 0) return ran;
        if (existsSync(join(root, "published")) && !recorded)
          recorded = existsSync(join(root, "record")) ? "before" : "after";
      }
      return null;
    };
    let recorded = "";
    let ran = once();
    for (let more = 1; more < times; more += 1) ran = once();
    return {
      code: ran?.exitCode ?? 0,
      said: ran?.stderr.toString() ?? "",
      recorded,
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

test("the record is kept before the page is public, and a rerun after publishing ends well", async () => {
  expect((await completed("", false)).recorded).toBe("before");
  const again = await completed("", false, 2);
  expect([again.said, again.code, again.published]).toEqual(["", 0, true]);
  const { complete } = await jobsOf("cut-release");
  const record = complete!.steps!.find((step) =>
    step.uses?.startsWith("actions/upload-artifact@"),
  )!;
  expect(record.with!["overwrite"] as unknown).toBe(true);
});

test("a title is shown as it was written, whatever Markdown it holds", async () => {
  const { landedLines } = await import("./landed");
  expect(landedLines(["fix!: see [a](http://b) ![c] \\ `d` <e> @f"])).toEqual([
    "- fix\\!: see \\[a\\](http://b) \\!\\[c\\] \\\\ \\`d\\` \\<e> @\u200bf",
  ]);
  expect(landedLines([])).toEqual(["Nothing."]);
  const many = landedLines(Array(205).fill("one"));
  expect([many.length, many.at(-1)]).toEqual([201, "- and 5 more"]);
  const { complete } = await jobsOf("cut-release");
  expect(runs(complete!)).toContain("bun tooling/release/landed.ts");
});

test("a commit title that quotes the unsigned line does not make a release unsigned", () => {
  const line =
    "Mac build is ad hoc and not notarized by Apple. No TestFlight build in this candidate.";
  expect(release.notesOf(commit, `Candidate\n\n- docs: ${line}\n`)).toBe(
    `Source commit ${commit}`,
  );
  expect(release.notesOf(commit, `Candidate\r\n\r\n${line}\r\n`)).toContain(
    "No TestFlight build in this release.",
  );
});

test("main moves on only from the released number", async () => {
  const { numberAfter } = await import("./next-number");
  expect(numberAfter("0.0.26", "0.0.26")).toBe("0.0.27");
  expect(numberAfter("0.0.26", "0.0.27")).toBeNull();
  expect(numberAfter("0.0.26", "0.1.0")).toBeNull();
  const { next } = await jobsOf("release");
  const said = runs(next!);
  expect(said.indexOf('[[ -z "$next" ]]')).toBeGreaterThan(-1);
  expect(said.indexOf('[[ -z "$next" ]]')).toBeLessThan(
    said.indexOf("launched-with/released.json"),
  );
});

test("a version that is already out still reaches Google Play", async () => {
  const { play } = await jobsOf("release");
  expect(play!.if).not.toContain("done");
});
