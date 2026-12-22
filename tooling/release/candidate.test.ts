import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { z } from "zod";

import {
  candidateMode,
  desktopReceipt,
  fetchCandidate,
  phoneReceipt,
  requireApproval,
  reviewersOf,
} from "./candidate";
import { transferKey, transferred } from "./candidate-transfer";
import { CANDIDATE_READY } from "./cut";

const step = z.looseObject({
  id: z.string().optional(),
  name: z.string().optional(),
  if: z.string().optional(),
  uses: z.string().optional(),
  run: z.string().optional(),
  env: z.record(z.string(), z.string()).optional(),
});
const job = z.looseObject({
  name: z.string().optional(),
  if: z.string().optional(),
  needs: z.array(z.string()).optional(),
  environment: z.string().optional(),
  permissions: z.record(z.string(), z.string()).optional(),
  steps: z.array(step).optional(),
});
const flow = async (name: string) =>
  z
    .looseObject({ jobs: z.record(z.string(), job) })
    .parse(
      Bun.YAML.parse(
        await Bun.file(
          resolve(import.meta.dir, `../../.github/workflows/${name}.yml`),
        ).text(),
      ),
    ).jobs;
const desktopJobs = await flow("update");
const mobileJobs = await flow("mobile-release");

let root = "";
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "tend-candidate-test-"));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const release = {
  distribution: "owner/tend",
  tag: "v0.0.21",
  source: "a".repeat(40),
};
const desktop = { ...release, draft: "238", digest: "b".repeat(64) };
const phone = { ...release, ipa: "90" };
const reviewer = { type: "User", reviewer: { id: 32 } };
const environment = {
  id: 7,
  name: "stable",
  deployment_branch_policy: {
    custom_branch_policies: true,
    protected_branches: false,
  },
  protection_rules: [{ type: "required_reviewers", reviewers: [reviewer] }],
};
const policies = {
  total_count: 1,
  branch_policies: [{ name: "main", type: "branch" }],
};

test("a Candidate is opted into by name, and a typo publishes nothing", () => {
  expect(["", "direct", "candidate"].map(candidateMode)).toEqual([
    false,
    false,
    true,
  ]);
  for (const typo of ["Candidate", "nightly", "true", " "])
    expect(() => candidateMode(typo)).toThrow();
});

test("a gate counts only if main alone can deploy to it and it names a person", () => {
  expect(reviewersOf(environment, policies, "stable")).toEqual({
    id: 7,
    name: "stable",
    users: [32],
  });
  for (const bad of [
    {},
    { ...environment, name: "candidate-ios" },
    { ...environment, can_admins_bypass: true },
    { ...environment, deployment_branch_policy: null },
    { ...environment, protection_rules: [] },
    {
      ...environment,
      protection_rules: [
        {
          type: "required_reviewers",
          reviewers: [{ ...reviewer, type: "Team" }],
        },
      ],
    },
  ])
    expect(() => reviewersOf(bad, policies, "stable")).toThrow();
  for (const bad of [
    { ...policies, total_count: 2 },
    { ...policies, branch_policies: [{ name: "main", type: "tag" }] },
  ])
    expect(() => reviewersOf(environment, bad, "stable")).toThrow();
});

describe("an approval", () => {
  const allowed = reviewersOf(environment, policies, "stable");
  const review = {
    state: "approved",
    user: { id: 32 },
    environments: [{ id: 7, name: "stable" }],
    comment: desktopReceipt(desktop),
  };
  const approve = (reviews: unknown, candidate = desktop) =>
    requireApproval(desktopReceipt(candidate), allowed, reviews);

  test("from a named reviewer for exactly these files passes, also after a mistyped one", () => {
    const typo = { ...review, comment: "looks good" };
    for (const history of [[review], [typo, review], [review, typo]])
      expect(() => approve(history)).not.toThrow();
  });

  test("a rejection anywhere in the run is final, in whatever order GitHub lists it", () => {
    const rejected = { ...review, state: "rejected" };
    for (const history of [
      [rejected],
      [rejected, review],
      [review, rejected],
      [review, { ...rejected, environments: [{ id: 9, name: "release" }] }],
    ])
      expect(() => approve(history)).toThrow();
  });

  test("by someone else, at another gate, without the line or for other files does not count", () => {
    for (const history of [
      [],
      [{ ...review, user: { id: 33 } }],
      [{ ...review, comment: null }],
      [{ ...review, environments: [{ id: 8, name: "stable" }] }],
      [{ ...review, environments: [{ id: 7, name: "candidate-ios" }] }],
      [{ ...review, comment: phoneReceipt(phone) }],
    ])
      expect(() => approve(history)).toThrow();
    for (const other of [
      { draft: "239" },
      { digest: "f".repeat(64) },
      { tag: "v0.0.22" },
      { source: "e".repeat(40) },
      { distribution: "owner/other" },
    ])
      expect(() => approve([review], { ...desktop, ...other })).toThrow();
  });

  test("of an iPhone build names that build, so another one needs its own", () => {
    expect(phoneReceipt(phone)).not.toBe(phoneReceipt({ ...phone, ipa: "91" }));
    expect(() => phoneReceipt({ ...phone, ipa: "" })).toThrow();
  });
});

describe("what one job hands the next", () => {
  const KEY = "fa".repeat(32);
  const files = { "Tend.tar.gz": "the app", "latest.json": "{}" };
  const seen = () =>
    Object.fromEntries(
      readdirSync(root).map((name) => [
        name,
        readFileSync(join(root, name), "utf8"),
      ]),
    );
  beforeEach(async () => {
    for (const [name, text] of Object.entries(files))
      writeFileSync(join(root, name), text);
    await transferred("seal", root, await transferKey(KEY));
  });

  test("shows nothing of the files, and the key brings them back whole", async () => {
    expect(readdirSync(root).sort()).toEqual([
      "Tend.tar.gz.sealed",
      "latest.json.sealed",
    ]);
    expect(Object.values(seen()).join()).not.toContain("the app");
    await transferred("open", root, await transferKey(KEY));
    expect(seen()).toEqual(files);
  });

  test("is refused whole if a byte changed, a file took another's name or the key is another", async () => {
    const app = join(root, "Tend.tar.gz.sealed");
    const sealed = readFileSync(app);
    const changed = Buffer.from(sealed);
    changed[changed.length - 1]! ^= 1;
    for (const [body, key] of [
      [changed, KEY],
      [readFileSync(join(root, "latest.json.sealed")), KEY],
      [sealed, "b0".repeat(32)],
    ] as const) {
      writeFileSync(app, body);
      const before = seen();
      await expect(
        transferred("open", root, await transferKey(key)),
      ).rejects.toThrow("was changed, or sealed with another key");
      expect(seen()).toEqual(before);
    }
  });

  test("is refused without a real key, for links and folders, and when sealed twice", async () => {
    for (const bad of ["", "fa", KEY.toUpperCase()])
      expect(() => transferKey(bad)).toThrow("64 lowercase hex");
    const key = await transferKey(KEY);
    await expect(transferred("seal", root, key)).rejects.toThrow("not a file");
    symlinkSync("/etc/hosts", join(root, "link.sealed"));
    await expect(transferred("open", root, key)).rejects.toThrow("not a file");
    rmSync(join(root, "link.sealed"));
    mkdirSync(join(root, "folder.sealed"));
    await expect(transferred("open", root, key)).rejects.toThrow("not a file");
  });
});

/** A GitHub that holds one draft, and records whether it was published. */
const github = (files: Readonly<Record<string, string>>) => {
  const draft = join(root, "draft");
  mkdirSync(draft);
  for (const [name, text] of Object.entries(files))
    writeFileSync(join(draft, name), text);
  const digest = Bun.spawnSync(
    ["bash", "-c", "shasum -a 256 ./* | shasum -a 256 | cut -d' ' -f1"],
    { cwd: draft, env: { PATH: process.env.PATH, LC_ALL: "C" } },
  )
    .stdout.toString()
    .trim();
  const shown = {
    id: 238,
    tag_name: release.tag,
    draft: true,
    prerelease: false,
    body: "notes",
    assets: Object.keys(files).map((name) => ({ name })),
  };
  const show = (changes: Partial<typeof shown> = {}) =>
    writeFileSync(
      join(root, "release"),
      JSON.stringify({ ...shown, ...changes }),
    );
  show();
  mkdirSync(join(root, "bin"));
  writeFileSync(
    join(root, "bin/gh"),
    `#!/bin/bash
set -euo pipefail
case "$*" in
  "api repos/owner/tend/releases/238") cat "$ROOT/release" ;;
  "release view v0.0.21 --repo owner/tend --json databaseId,tagName,isDraft,isPrerelease")
    jq '{databaseId:.id,tagName:.tag_name,isDraft:.draft,isPrerelease:.prerelease}' "$ROOT/release" ;;
  "release download v0.0.21 --repo owner/tend --dir "*) cp "$ROOT"/draft/* "$7/" ;;
  "api --method PATCH repos/owner/tend/releases/238 -F draft=false -f make_latest=true")
    touch "$ROOT/published"
    echo '{"tag_name":"v0.0.21","draft":false,"prerelease":false}' ;;
  *) echo "unexpected gh $*" >&2; exit 1 ;;
esac
`,
    { mode: 0o700 },
  );
  const env = {
    PATH: `${join(root, "bin")}:${process.env.PATH}`,
    ROOT: root,
    TMPDIR: root,
  };
  return { draft, digest, show, env };
};
const FILES = {
  "Tend.tar.gz": "the app",
  "latest.json": JSON.stringify({ commit: release.source, version: "0.0.21" }),
  SHA256SUMS: "sums",
};

test("QA gets the draft only while it holds the tested files, with the line that approves them", async () => {
  const { draft, digest, show, env } = github(FILES);
  const candidate = { ...desktop, digest };
  const cli = Bun.spawnSync(
    [
      ...[process.execPath, resolve(import.meta.dir, "candidate.ts"), "fetch"],
      ...[release.distribution, release.tag, release.source, "238", digest],
    ],
    { cwd: root, env },
  );
  expect([cli.exitCode, cli.stderr.toString()]).toEqual([0, ""]);
  expect(cli.stdout.toString().trim().split("\n").at(-1)).toBe(
    desktopReceipt(candidate),
  );

  const gh = async (args: readonly string[]) => {
    const ran = Bun.spawnSync(["gh", ...args], { env });
    if (ran.exitCode !== 0) throw new Error(ran.stderr.toString());
    return ran.stdout.toString();
  };
  const parent = join(root, "qa");
  mkdirSync(parent);
  for (const changes of [
    { draft: false },
    { prerelease: true },
    { id: 239 },
    { tag_name: "v0.0.22" },
  ]) {
    show(changes);
    await expect(fetchCandidate(candidate, gh, parent)).rejects.toThrow(
      "no longer the private draft",
    );
  }
  show();
  await expect(
    fetchCandidate({ ...candidate, source: "c".repeat(40) }, gh, parent),
  ).rejects.toThrow("was not built from");
  writeFileSync(join(draft, "extra.txt"), "unreviewed");
  await expect(fetchCandidate(candidate, gh, parent)).rejects.toThrow(
    "no longer holds the files",
  );
  expect(readdirSync(parent)).toEqual([]);
});

test("publishing takes only the approved draft, and a changed one stays private", () => {
  const { draft, digest, show, env } = github(FILES);
  const script = desktopJobs["publish"]!.steps!.find(
    (one) => one.name === "Promote only the checked draft",
  )!.run!;
  const publish = () =>
    Bun.spawnSync(["bash", "-eo", "pipefail", "-c", script], {
      cwd: root,
      env: {
        ...env,
        DISTRIBUTION: release.distribution,
        RELEASE_TAG: release.tag,
        ID: "238",
        NOTES: "notes",
        ASSETS: JSON.stringify(Object.keys(FILES).sort()),
        DIGEST: digest,
      },
    }).exitCode;
  const isPublished = () => readdirSync(root).includes("published");
  for (const changes of [
    { draft: false },
    { prerelease: true },
    { body: "changed" },
    { tag_name: "v0.0.22" },
    { assets: [] },
  ]) {
    show(changes);
    expect(publish()).not.toBe(0);
  }
  show();
  writeFileSync(join(draft, "Tend.tar.gz"), "another app");
  expect(publish()).not.toBe(0);
  expect(isPublished()).toBe(false);
  writeFileSync(join(draft, "Tend.tar.gz"), FILES["Tend.tar.gz"]);
  expect([publish(), isPublished()]).toEqual([0, true]);
});

const ONLY = "needs.plan.outputs.candidate == 'true'";
const GATES = [
  [desktopJobs, "candidate", "stable", "publish"],
  [mobileJobs, "ios-candidate", "candidate-ios", "testflight"],
] as const;

test("without the opt-in no gate exists and no job waits, seals or opens anything", () => {
  for (const [jobs, ready, gate, last] of GATES) {
    expect(
      jobs["plan"]!.steps!.find((one) => one.id === "mode")!.run,
    ).toContain(`candidate.ts plan ${gate}`);
    expect(jobs[ready]!.if).toContain(ONLY);
    expect(jobs[gate]!.if).toContain(ONLY);
    expect(jobs[last]!.if).toContain(
      `(needs.plan.outputs.candidate == 'false' && needs.${gate}.result == 'skipped')`,
    );
    for (const [name, one] of Object.entries(jobs))
      for (const each of one.steps ?? [])
        if (
          name !== ready &&
          name !== gate &&
          /CANDIDATE_KEY|candidate-transfer/.test(JSON.stringify(each))
        )
          expect(each.if).toBe(ONLY);
    const waits = Object.entries(jobs).filter(([, one]) =>
      one.needs?.some((need) => need === ready || need === gate),
    );
    expect(waits.map(([name]) => name).sort()).toEqual([gate, last].sort());
  }
});

test("a Candidate goes out only after its own gate, which holds no secret", () => {
  expect(desktopJobs["candidate"]!.name).toBe(CANDIDATE_READY);
  for (const [jobs, ready, gate, last] of GATES) {
    expect(jobs[gate]!.environment).toBe(gate);
    expect(jobs[gate]!.needs).toContain(ready);
    expect(jobs[gate]!.steps!.map((one) => one.run).join("\n")).toContain(
      `candidate.ts approve ${gate}`,
    );
    expect(jobs[last]!.if).toContain(
      `(${ONLY} && needs.${gate}.result == 'success')`,
    );
    expect(jobs[ready]!.environment).toBeUndefined();
    expect(jobs[ready]!.permissions).toEqual({ contents: "read" });
    for (const name of [ready, gate])
      expect(JSON.stringify(jobs[name])).not.toContain("secrets.");
  }
});

test("a Candidate's signed desktop files are sealed before upload and opened after download", () => {
  const at = (name: string, text: string) =>
    desktopJobs[name]!.steps!.findIndex((one) =>
      `${one.uses} ${one.run}`.includes(text),
    );
  const seal = at("sign", "candidate-transfer.ts seal");
  expect(seal).toBeGreaterThan(at("sign", "sign-desktop.ts"));
  expect(seal).toBeLessThan(at("sign", "actions/upload-artifact"));
  for (const [name, use] of [
    ["remote", "desktop-release.ts signed"],
    ["draft", "gh release create"],
  ] as const) {
    const open = at(name, "candidate-transfer.ts open");
    expect(
      desktopJobs[name]!.steps!.slice(open).some((one) =>
        one.uses?.startsWith("actions/download-artifact"),
      ),
    ).toBe(false);
    expect(open).toBeLessThan(at(name, use));
  }
});

test("reviewers are told the exact line, and only a tag's delivery can ask for one", () => {
  const summary = join(root, "summary");
  const say = (gate: string, env: Record<string, string>) => {
    writeFileSync(summary, "");
    const ran = Bun.spawnSync(
      [
        ...[process.execPath, resolve(import.meta.dir, "candidate.ts")],
        ...["summary", gate],
      ],
      {
        env: {
          PATH: process.env.PATH,
          GITHUB_REF: "refs/heads/main",
          GITHUB_EVENT_NAME: "workflow_run",
          GITHUB_STEP_SUMMARY: summary,
          DISTRIBUTION: release.distribution,
          RELEASE_TAG: release.tag,
          SOURCE: release.source,
          ...env,
        },
        stderr: "pipe",
      },
    );
    return [ran.exitCode, readFileSync(summary, "utf8")] as const;
  };
  const [stable, words] = say("stable", { ID: "238", DIGEST: desktop.digest });
  expect(stable).toBe(0);
  expect(words).toContain(
    `candidate.ts fetch owner/tend v0.0.21 ${release.source} 238 ${desktop.digest}`,
  );
  const [ios, line] = say("candidate-ios", { IPA_ID: "90" });
  expect(ios).toBe(0);
  expect(line).toContain(phoneReceipt(phone));
  expect(line).toContain("within 7 days");
  expect(say("candidate-ios", { IPA_ID: "" })).toEqual([2, ""]);
  expect(
    say("stable", {
      ID: "238",
      DIGEST: desktop.digest,
      GITHUB_EVENT_NAME: "workflow_dispatch",
    }),
  ).toEqual([2, ""]);
});

test("a Candidate reaches TestFlight only if no group gets it by itself", () => {
  mkdirSync(join(root, "bin"));
  for (const name of ["bun", "xcrun"])
    writeFileSync(
      join(root, "bin", name),
      `#!/bin/bash\necho "$*" >> "$ROOT/calls"\n[[ "$*" != *"testflight.ts private"* ]]\n`,
      { mode: 0o700 },
    );
  const script = mobileJobs["testflight"]!.steps!.find((one) =>
    one.run?.includes("--upload-app"),
  )!.run!;
  for (const candidate of ["true", "false", ""]) {
    writeFileSync(join(root, "calls"), "");
    const ran = Bun.spawnSync(["bash", "-eo", "pipefail", "-c", script], {
      env: {
        PATH: `${join(root, "bin")}:/usr/bin:/bin`,
        ROOT: root,
        RUNNER_TEMP: root,
        BUILD_NUMBER: "2021",
        CANDIDATE: candidate,
        ASC_KEY_ID: "1234567890",
        ASC_ISSUER: "fixture",
        ASC_PRIVATE_KEY: "fixture",
      },
    });
    const calls = readFileSync(join(root, "calls"), "utf8");
    const isDirect = candidate === "false";
    expect(ran.exitCode === 0).toBe(isDirect);
    expect(calls.includes("--upload-app")).toBe(isDirect);
    expect(calls.includes("testflight.ts private")).toBe(!isDirect);
  }
});
