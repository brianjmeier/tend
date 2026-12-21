import { beforeAll, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import {
  mkdirSync,
  symlinkSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
  rmSync,
  readdirSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  candidateMode,
  reviewersOf,
  requireApproval,
  receipt,
  fetchCandidate,
} from "./candidate";

const missingTools = (...commands: string[]) =>
  process.env.GITHUB_ACTIONS !== "true" &&
  commands.some((command) => !Bun.which(command));

const flow = (name: string) =>
  (
    Bun.YAML.parse(
      readFileSync(
        resolve(import.meta.dir, `../../.github/workflows/${name}.yml`),
        "utf8",
      ),
    ) as {
      jobs: Record<
        string,
        {
          if: string;
          permissions?: Record<string, string>;
          environment: string;
          needs: string[];
          steps: {
            name?: string;
            id?: string;
            uses?: string;
            run?: string;
            if?: string;
            env?: Record<string, string>;
          }[];
        }
      >;
    }
  ).jobs;

const candidate = {
  distribution: "owner/tend",
  tag: "v0.0.21",
  source: "a".repeat(40),
  draft: "238",
  digest: "b".repeat(64),
  ipa: "90",
};
const policy = {
  id: 7,
  name: "stable",
  deployment_branch_policy: {
    custom_branch_policies: true,
    protected_branches: false,
  },
  protection_rules: [
    {
      type: "required_reviewers",
      reviewers: [{ type: "User", reviewer: { id: 32 } }],
    },
  ],
};
const policies = {
  total_count: 1,
  branch_policies: [{ name: "main", type: "branch" }],
};

test("Candidate is an explicit opt-in and a typo cannot go straight to Stable", () => {
  expect(["", "direct", "candidate"].map(candidateMode)).toEqual([
    false,
    false,
    true,
  ]);
  for (const bad of ["Candidate", "nightly", "true", " "])
    expect(() => candidateMode(bad)).toThrow();
});

test("a missing or unprotected Stable environment cannot silently auto-promote", () => {
  expect(reviewersOf(policy, policies)).toEqual({
    id: 7,
    name: "stable",
    users: [32],
  });
  expect(
    reviewersOf({ ...policy, can_admins_bypass: false }, policies),
  ).toEqual(reviewersOf(policy, policies));
  for (const bad of [
    {},
    { ...policy, protection_rules: [] },
    { ...policy, can_admins_bypass: true },
    {
      ...policy,
      protection_rules: [
        {
          type: "required_reviewers",
          reviewers: [{ type: "Team", reviewer: { id: 32 } }],
        },
      ],
    },
    { ...policy, deployment_branch_policy: null },
  ])
    expect(() => reviewersOf(bad, policies)).toThrow();
  for (const bad of [
    { ...policies, total_count: 2 },
    { ...policies, branch_policies: [{ name: "main", type: "tag" }] },
  ])
    expect(() => reviewersOf(policy, bad)).toThrow();
});

test("only a named reviewer can approve the exact draft, source, files and signed IPA", () => {
  const review = {
    state: "approved",
    user: { id: 32 },
    environments: [{ id: 7, name: "stable" }],
    comment: receipt(candidate),
  };
  const allowed = reviewersOf(policy, policies);
  expect(() => requireApproval(candidate, allowed, [review])).not.toThrow();
  const typo = { ...review, comment: "typo" };
  for (const history of [
    [review, review],
    [typo, review],
    [review, typo],
  ])
    expect(() => requireApproval(candidate, allowed, history)).not.toThrow();
  const ios = reviewersOf(
    { ...policy, id: 8, name: "candidate-ios" },
    policies,
    "candidate-ios",
  );
  const iosReview = {
    ...review,
    environments: [{ id: 8, name: "candidate-ios" }],
    comment: receipt(candidate, "candidate-ios"),
  };
  expect(() => requireApproval(candidate, ios, [iosReview])).not.toThrow();
  expect(() =>
    requireApproval(candidate, ios, [
      { ...iosReview, comment: review.comment },
    ]),
  ).toThrow();
  expect(() => requireApproval(candidate, allowed, [iosReview])).toThrow();
  expect(() => receipt({ ...candidate, ipa: "" }, "candidate-ios")).toThrow();
  for (const bad of [
    [],
    [{ ...review, state: "rejected" }, review],
    [review, { ...iosReview, state: "rejected" }],
    [{ ...review, state: "rejected" }],
    [review, { ...review, state: "rejected" }],
    [{ ...review, user: { id: 33 } }],
    [{ ...review, comment: "looks fine" }],
    [{ ...review, environments: [{ id: 6, name: "stable" }] }],
    [{ ...review, environments: [{ id: 7, name: "release" }] }],
  ])
    expect(() => requireApproval(candidate, allowed, bad)).toThrow();
  for (const diff of [
    { draft: "239" },
    { tag: "v0.0.22" },
    { source: "e".repeat(40) },
    { digest: "f".repeat(64) },
    { ipa: "11" },
    { ipa: "" },
    { distribution: "owner/other" },
  ]) {
    expect(() =>
      requireApproval({ ...candidate, ...diff }, allowed, [review]),
    ).toThrow();
  }
});

describe.skipIf(missingTools("gpg", "gpgconf"))(
  "private Candidate transfers",
  () => {
    const script = resolve(import.meta.dir, "candidate-transfer.sh");
    const key = "fa".repeat(32);
    const plain = Buffer.from("sample package, private fixture");
    let sealed: Buffer<ArrayBuffer>;
    const transfer = (
      op: string,
      name: string,
      data: Buffer,
      password: string,
      success: boolean,
    ) => {
      const root = mkdtempSync(join(tmpdir(), "tend-transfer-"));
      const folder = join(root, "payload");
      try {
        mkdirSync(folder);
        writeFileSync(join(folder, name), data);
        const result = Bun.spawnSync(["/bin/bash", script, op, folder], {
          env: { PATH: process.env.PATH, CANDIDATE_KEY: password },
        });
        expect(result.exitCode === 0).toBe(success);
        expect(readdirSync(root)).toEqual(["payload"]);
        const output = success
          ? op === "seal"
            ? name + ".gpg"
            : name.slice(0, -4)
          : name;
        expect(readdirSync(folder)).toEqual([output]);
        return readFileSync(join(folder, output));
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    };
    beforeAll(() => {
      sealed = transfer("seal", "Tend.ipa", plain, key, true);
    });
    test("preflight accepts this host and refuses a missing GnuPG toolchain", () => {
      expect(
        Bun.spawnSync(["/bin/bash", script, "check"], {
          env: { PATH: process.env.PATH },
        }).exitCode,
      ).toBe(0);
      expect(
        Bun.spawnSync(["/bin/bash", script, "check"], { env: { PATH: "" } })
          .exitCode,
      ).not.toBe(0);
    });
    test("only encrypted files cross jobs and the right key recovers identical bytes", () => {
      expect(sealed.includes(plain)).toBe(false);
      expect(transfer("open", "Tend.ipa.gpg", sealed, key, true)).toEqual(
        plain,
      );
    });
    test("neither a missing key nor a wrong key can transfer a file", () => {
      expect(transfer("seal", "Tend.ipa", plain, "", false)).toEqual(plain);
      expect(
        transfer("open", "Tend.ipa.gpg", sealed, "b0".repeat(32), false),
      ).toEqual(sealed);
    });
    test("a changed byte fails without leaving any partial payload", () => {
      const damaged = Buffer.from(sealed);
      damaged[damaged.length - 5] = damaged[damaged.length - 5]! ^ 1;
      expect(transfer("open", "Tend.ipa.gpg", damaged, key, false)).toEqual(
        damaged,
      );
    });
  },
);

test("Candidate QA has a read-only summary without environment or API access", () => {
  const jobs = flow("update");
  const summary = jobs.candidate!;
  expect(summary.needs).toEqual(["plan", "draft", "mobile"]);
  expect(summary.permissions).toEqual({ contents: "read" });
  expect(summary.environment).toBeUndefined();
  expect(JSON.stringify(summary)).not.toMatch(
    /secrets\.|github.token|CHANNEL_TOKEN/,
  );
  expect(JSON.stringify(jobs.draft)).not.toMatch(
    /bun install|setup-bun|candidate.ts summary/,
  );
  const root = mkdtempSync(join(tmpdir(), "tend-summary-"));
  try {
    const file = join(root, "summary");
    for (const ipa of [candidate.ipa, ""]) {
      writeFileSync(file, "");
      const result = Bun.spawnSync(
        [process.execPath, resolve(import.meta.dir, "candidate.ts"), "summary"],
        {
          env: {
            PATH: process.env.PATH,
            GITHUB_REF: "refs/heads/main",
            GITHUB_EVENT_NAME: "workflow_run",
            GITHUB_STEP_SUMMARY: file,
            DISTRIBUTION: candidate.distribution,
            RELEASE_TAG: candidate.tag,
            SOURCE: candidate.source,
            ID: candidate.draft,
            DIGEST: candidate.digest,
            IPA_ID: ipa,
            APPLE_MODE: ipa ? "signed" : "unsigned",
          },
        },
      );
      expect(result.exitCode).toBe(0);
      const text = readFileSync(file, "utf8");
      expect(text).toContain("candidate.ts fetch");
      expect(text.includes("candidate-ios")).toBe(!!ipa);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("signed Candidates gate TestFlight and public promotion separately", () => {
  const jobs = flow("update");
  expect(jobs.mobile!.if).toContain(
    "(needs.plan.outputs.candidate == 'false' || needs.plan.outputs.candidate == 'true')",
  );
  expect(jobs["candidate-ios"]!.if).toContain(
    "needs.plan.outputs.apple == 'signed'",
  );
  expect(jobs.stable!.needs).toContain("testflight");
  expect(jobs.stable!.if).toContain("needs.testflight.result == 'success'");
  expect(jobs.stable!.if).toContain(
    "needs.plan.outputs.apple == 'unsigned' && needs.testflight.result == 'skipped'",
  );
  for (const [gate, consumer] of [
    ["candidate-ios", "testflight"],
    ["stable", "publish"],
  ] as const) {
    expect(jobs[gate]!.needs).toContain("candidate");
    expect(jobs[gate]!.environment).toBe(gate);
    expect(jobs[gate]!.if).toContain("candidate == 'true'");
    expect(jobs[gate]!.steps.map((s) => s.run).join(" ")).toContain(
      "candidate.ts approve",
    );
    expect(jobs[consumer]!.needs).toContain(gate);
    expect(jobs[consumer]!.if).toContain(
      "needs." + gate + ".result == 'success'",
    );
    expect(jobs[consumer]!.if).toContain(
      "needs.plan.outputs.candidate == 'false'",
    );
  }
  const iosSteps = flow("phone-beta")["phone-ios"]!.steps;
  const check = iosSteps.findIndex((s) =>
    s.run?.includes("candidate-transfer.sh check"),
  );
  expect(check).toBeGreaterThan(-1);
  expect(check).toBeLessThan(
    iosSteps.findIndex((s) => !!s.env?.IOS_CERTIFICATE),
  );
});

test("the TestFlight shell stops before upload when privacy verification fails", () => {
  const root = mkdtempSync(join(tmpdir(), "tend-flight-"));
  try {
    // Keep both commands local and leave the real Apple and GitHub clients inaccessible.
    for (const name of ["rm", "mktemp"])
      symlinkSync(Bun.which(name)!, join(root, name));
    for (const name of ["bun", "xcrun"])
      writeFileSync(
        join(root, name),
        `#!/bin/bash
echo "$*" >> calls
if [[ "$*" == *"testflight.ts private"* ]]; then exit 1; fi
`,
        { mode: 0o700 },
      );
    const script = flow("update").testflight!.steps.find((s) =>
      s.run?.includes("--upload-app"),
    )!.run!;
    for (const mode of ["true", "", "false"]) {
      writeFileSync(join(root, "calls"), "");
      const result = Bun.spawnSync(
        ["/bin/bash", "-eo", "pipefail", "-c", script],
        {
          cwd: root,
          env: {
            PATH: root,
            RUNNER_TEMP: root,
            BUILD_NUMBER: "2021",
            CANDIDATE: mode,
            ASC_KEY_ID: "1234567890",
            ASC_ISSUER: "fixture",
            ASC_PRIVATE_KEY: "fixture",
          },
        },
      );
      const calls = readFileSync(join(root, "calls"), "utf8");
      expect(result.exitCode === 0).toBe(mode === "false");
      expect(calls.includes("--upload-app")).toBe(mode === "false");
      expect(calls.includes("testflight.ts private")).toBe(mode === "true");
      expect(
        readdirSync(root, { recursive: true, encoding: "utf8" }).some((name) =>
          name.endsWith(".p8"),
        ),
      ).toBe(false);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("QA fetches only the intended private draft and verifies its downloaded bytes before returning an approval", async () => {
  const root = mkdtempSync(join(tmpdir(), "tend-qa-"));
  const files = new Map([
    ["Tend.apk", "test APK"],
    [
      "latest.json",
      JSON.stringify({ commit: candidate.source, version: "0.0.21" }),
    ],
  ]);
  const hash = (text: string) =>
    createHash("sha256").update(text).digest("hex");
  const digest = hash(
    [...files]
      .map(([file, data]) => hash(data) + "  ./" + file + "\n")
      .join(""),
  );
  const c = { ...candidate, digest };
  const draft = {
    databaseId: Number(c.draft),
    isDraft: true,
    isPrerelease: false,
    tagName: c.tag,
  };
  let shown = draft;
  const calls: string[][] = [];
  const run = (args: string[]) => {
    calls.push(args);
    if (args[1] === "view") return JSON.stringify(shown);
    if (args[1] !== "download") throw new Error("unexpected write");
    for (const [name, body] of files)
      writeFileSync(join(args.at(-1)!, name), body);
    return "";
  };
  try {
    const result = await fetchCandidate(c, run, root);
    expect(result.approval).toBe(receipt(c));
    expect(readFileSync(join(result.folder, "Tend.apk"), "utf8")).toBe(
      "test APK",
    );
    expect(calls.map((call) => call.slice(0, 3))).toEqual([
      ["release", "view", c.tag],
      ["release", "download", c.tag],
    ]);
    for (const bad of [
      { isDraft: false },
      { databaseId: 321 },
      { tagName: "v0.0.22" },
      { isPrerelease: true },
    ]) {
      shown = { ...draft, ...bad };
      await expect(fetchCandidate(c, run, root)).rejects.toThrow();
    }
    shown = draft;
    await expect(
      fetchCandidate({ ...c, source: "b".repeat(40) }, run, root),
    ).rejects.toThrow();
    files.set("Tend.apk", "replaced");
    await expect(fetchCandidate(c, run, root)).rejects.toThrow();
    files.set("Tend.apk", "test APK");
    files.set("extra.txt", "unreviewed");
    await expect(fetchCandidate(c, run, root)).rejects.toThrow();
    expect(readdirSync(root)).toEqual([result.folder.split("/").at(-1)!]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("each signed Candidate upload is sealed before leaving the signer and opened only at the intended consumer", () => {
  const update = flow("update");
  const phones = flow("phone-beta");
  for (const [job, step] of [
    ["sign", "signed"],
    ["phone-android", "signed"],
    ["phone-ios", "signed"],
  ] as const) {
    const steps = (job === "sign" ? update : phones)[job]!.steps;
    const before = steps[steps.findIndex((s) => s.id === step) - 1]!;
    expect(before.run).toContain("candidate-transfer.sh seal ");
    expect(before.if).toContain("candidate");
    expect(before.env).toEqual({
      CANDIDATE_KEY: "${{ secrets.TEND_CANDIDATE_KEY }}",
    });
  }
  for (const job of ["remote", "signed-android", "draft", "testflight"]) {
    const steps = update[job]!.steps;
    const open = steps.findIndex((s) =>
      s.run?.includes("candidate-transfer.sh open "),
    );
    expect(open).toBeGreaterThan(
      steps.findIndex((s) => s.uses?.startsWith("actions/download-artifact")),
    );
    expect(steps[open]!.if).toContain("needs.plan.outputs.candidate == 'true'");
    expect(steps[open]!.env).toEqual({
      CANDIDATE_KEY: "${{ secrets.TEND_CANDIDATE_KEY }}",
    });
  }
});

// Exercise the shipping shell, including the CLI digest and metadata check.
// A local gh stand-in allows only download and a PATCH to the original draft.
test.skipIf(missingTools("jq", "shasum"))(
  "Stable promotes only the original private draft and leaves the previous release intact on mismatch",
  () => {
    const root = mkdtempSync(join(tmpdir(), "tend-promotion-"));
    try {
      const apk = "Tend-21.apk";
      const draft = join(root, "draft");
      mkdirSync(draft);
      const manifest = JSON.stringify({
        commit: candidate.source,
        version: "0.0.21",
      });
      const files = [apk, "latest.json"];
      writeFileSync(join(draft, apk), "APK");
      writeFileSync(join(draft, "latest.json"), manifest);
      const digest = Bun.spawnSync(
        [
          "/bin/bash",
          "-eo",
          "pipefail",
          "-c",
          "export LC_ALL=C; shasum -a 256 ./* | shasum -a 256 | cut -d' ' -f1",
        ],
        { cwd: draft },
      )
        .stdout.toString()
        .trim();
      const c = { ...candidate, digest };
      const notes = "Release notes";
      const metadata = {
        id: Number(c.draft),
        draft: true,
        prerelease: false,
        tag_name: c.tag,
        body: notes,
        assets: files.map((name) => ({ name })),
      };
      const latest = join(root, "latest");
      writeFileSync(latest, "v0.0.20");
      writeFileSync(
        join(root, "gh"),
        `#!/bin/bash
set -euo pipefail
if [[ "$1 $2" == "api repos/$DISTRIBUTION/releases/$ID" ]]; then
  cat "$ROOT/metadata"
elif [[ "$*" == "release view $RELEASE_TAG --repo $DISTRIBUTION --json databaseId,tagName,isDraft,isPrerelease" ]]; then
  jq '{databaseId:.id,tagName:.tag_name,isDraft:.draft,isPrerelease:.prerelease}' "$ROOT/metadata"
elif [[ "$*" == "release view $RELEASE_TAG --repo $DISTRIBUTION --json databaseId --jq .databaseId" ]]; then
  jq .id "$ROOT/metadata"
elif [[ "$*" == "release download $RELEASE_TAG --repo $DISTRIBUTION --dir "* ]]; then
  cp "$ROOT"/draft/* "$7/"
elif [[ "$*" == "api --method PATCH repos/$DISTRIBUTION/releases/$ID -F draft=false -f make_latest=true" ]]; then
  printf '%s' "$RELEASE_TAG" > "$ROOT/latest"
  echo '{"tag_name":"v0.0.21","draft":false,"prerelease":false}'
else
  exit 1
fi
`,
        { mode: 0o700 },
      );
      const command = flow("update").publish!.steps.find(
        (s) => s.name === "Promote only the checked draft",
      )!.run!;
      const env = {
        PATH: root + ":" + process.env.PATH,
        HOME: root,
        TMPDIR: root,
        ROOT: root,
        DISTRIBUTION: c.distribution,
        RELEASE_TAG: c.tag,
        ID: c.draft,
        NOTES: notes,
        ASSETS: JSON.stringify(files),
        DIGEST: digest,
      };
      const stage = (changes: Partial<typeof metadata>) =>
        writeFileSync(
          join(root, "metadata"),
          JSON.stringify({ ...metadata, ...changes }),
        );
      const promote = (changes: Partial<typeof metadata>) => {
        stage(changes);
        return Bun.spawnSync(["/bin/bash", "-eo", "pipefail", "-c", command], {
          cwd: root,
          env,
        }).exitCode;
      };
      stage({});
      const cli = Bun.spawnSync(
        [
          process.execPath,
          resolve(import.meta.dir, "candidate.ts"),
          "fetch",
          c.distribution,
          c.tag,
          c.source,
          c.draft,
          c.digest,
          c.ipa,
        ],
        { cwd: root, env },
      );
      expect(cli.exitCode).toBe(0);
      expect(cli.stdout.toString().trim().split("\n").at(-1)).toBe(receipt(c));
      expect(readFileSync(latest, "utf8")).toBe("v0.0.20");
      for (const changed of [
        { draft: false },
        { body: "changed" },
        { id: 239 },
        { tag_name: "v0.0.22" },
        { assets: [] },
        { prerelease: true },
      ]) {
        expect(promote(changed)).not.toBe(0);
        expect(readFileSync(latest, "utf8")).toBe("v0.0.20");
      }
      writeFileSync(join(draft, apk), "substitution");
      expect(promote({})).not.toBe(0);
      expect(readFileSync(latest, "utf8")).toBe("v0.0.20");
      writeFileSync(join(draft, apk), "APK");
      expect(promote({})).toBe(0);
      expect(readFileSync(latest, "utf8")).toBe(c.tag);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  },
);
