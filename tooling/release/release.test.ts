import { expect, test } from "bun:test";
import { resolve } from "node:path";

import { going, type Known, type Release } from "./release";

const commit = `ab12cd34${"0".repeat(32)}`;
const files = [
  { name: "SHA256SUMS", digest: `sha256:${"1".repeat(64)}` },
  { name: "latest.json", digest: `sha256:${"2".repeat(64)}` },
];
const tested = `${"2".repeat(64)}  latest.json\n${"1".repeat(64)}  SHA256SUMS\n`;
const candidate: Release = {
  tag_name: "candidate-ab12cd34",
  draft: false,
  prerelease: true,
  published_at: "2026-12-24T09:41:07Z",
  body: `Source commit ${commit}\n\nCandidate`,
  assets: files,
};
const everyone: Release = {
  ...candidate,
  tag_name: "v0.0.25",
  prerelease: false,
  body: null,
};
const run = {
  id: 7,
  status: "completed",
  conclusion: "success",
  head_branch: "main",
  html_url: "https://github.com/owner/tend/actions/runs/7",
};
const known = (change: Partial<Known>): Known => ({
  releases: [everyone, candidate],
  feedOf: async () => ({
    version: "0.0.26",
    notes: "0.0.26+872.ab12cd34.0123456789ab",
    commit,
  }),
  runsOf: async () => [run],
  testedIn: async () => tested,
  commitOf: async () => null,
  landed: async () => ["feat(app): Show a thing", "fix(shell): Mend a thing"],
  ...change,
});

test("a finished candidate goes out under its number, and the summary says what everyone gets", async () => {
  const found = await going("ab12cd34", known({}));
  expect(found).toMatchObject({
    id: "ab12cd34",
    version: "0.0.26",
    commit,
    run: 7,
    iphone: 10872,
  });
  expect(found.summary)
    .toBe(`## Candidate ab12cd34 becomes Tend 0.0.26 for everyone

It was built on 2026-12-24 at 09:41 UTC. Everyone now has Tend 0.0.25.

### What landed since Tend 0.0.25

- feat(app): Show a thing
- fix(shell): Mend a thing
`);
});

const newer = { ...everyone, tag_name: "v0.0.27" };
const same = { ...everyone, tag_name: "v0.0.26" };
const other = "f".repeat(40);
for (const [name, id, change, why] of [
  ["a mistyped id", "ab12", {}, "is not a candidate"],
  ["a version number", "0.0.26", {}, "is not a candidate"],
  ["an unknown id", "ffffffff", {}, "There is no candidate ffffffff"],
  [
    "a draft",
    "ab12cd34",
    { releases: [everyone, { ...candidate, draft: true }] },
    "There is no candidate",
  ],
  [
    "a page that names another commit",
    "ab12cd34",
    { releases: [{ ...candidate, body: `Source commit ${other}` }] },
    "There is no candidate",
  ],
  [
    "one whose checks still run",
    "ab12cd34",
    { runsOf: async () => [{ ...run, conclusion: null }] },
    "did not finish: https://github.com/owner/tend/actions/runs/7",
  ],
  [
    "one whose checks failed",
    "ab12cd34",
    { runsOf: async () => [{ ...run, conclusion: "failure" }] },
    "did not finish",
  ],
  [
    "one checked off main",
    "ab12cd34",
    { runsOf: async () => [{ ...run, head_branch: "elsewhere" }] },
    "did not finish",
  ],
  [
    "a file swapped after its tests",
    "ab12cd34",
    {
      releases: [
        everyone,
        {
          ...candidate,
          assets: [
            files[0]!,
            { ...files[1]!, digest: `sha256:${"3".repeat(64)}` },
          ],
        },
      ],
    },
    "no longer holds exactly the files",
  ],
  [
    "a file added after its tests",
    "ab12cd34",
    {
      releases: [
        everyone,
        { ...candidate, assets: [...files, { name: "extra", digest: null }] },
      ],
    },
    "no longer holds exactly the files",
  ],
  [
    "an older one",
    "ab12cd34",
    { releases: [newer, candidate] },
    "is older than Tend 0.0.27",
  ],
  [
    "another candidate of a released number",
    "ab12cd34",
    { releases: [same, candidate], commitOf: async () => other },
    "already released from another candidate",
  ],
] as const satisfies readonly (readonly [
  string,
  string,
  Partial<Known>,
  string,
])[])
  test(`${name} releases nothing and says why`, async () => {
    await expect(going(id, known(change))).rejects.toThrow(why);
  });

test("the one that is already out is done, so only what follows it runs again", async () => {
  const out = known({
    releases: [same, candidate],
    commitOf: async () => commit,
  });
  expect(await going("ab12cd34", out)).toMatchObject({
    version: "0.0.26",
    done: true,
  });
  expect(await going("ab12cd34", known({}))).toMatchObject({ done: false });
});

test("a candidate without Apple's signature has no iPhone build to wait for", async () => {
  const unsigned = {
    ...candidate,
    body: `${candidate.body}\n\nMac build is ad hoc and not notarized by Apple. No TestFlight build in this candidate.`,
  };
  const found = await going(
    "ab12cd34",
    known({ releases: [everyone, unsigned] }),
  );
  expect(found.iphone).toBeNull();
});

test("a commit cut twice is released from the run that kept its tested files", async () => {
  const stopped = { ...run, id: 9 };
  const found = await going(
    "ab12cd34",
    known({
      runsOf: async () => [stopped, run],
      testedIn: async (id) => (id === 7 ? tested : null),
    }),
  );
  expect(found.run).toBe(7);
  await expect(
    going("ab12cd34", known({ testedIn: async () => null })),
  ).rejects.toThrow("record of what was tested");
});

test("a release that stopped after its tag was made can be run again", async () => {
  expect(
    await going("ab12cd34", known({ commitOf: async () => commit })),
  ).toMatchObject({ version: "0.0.26" });
});

type Workflow = {
  on: { workflow_dispatch?: { inputs?: Record<string, object> } };
  concurrency: object;
  jobs: Record<
    string,
    {
      if?: string;
      needs?: string[];
      environment?: string;
      permissions?: object;
      uses?: string;
      steps?: { id?: string; run?: string }[];
    }
  >;
};
const workflow = async (name: string): Promise<Workflow> =>
  Bun.YAML.parse(
    await Bun.file(
      resolve(import.meta.dir, `../../.github/workflows/${name}.yml`),
    ).text(),
  ) as Workflow;

test("releasing takes one press by the owner, names the candidate, and checks it before anything changes", async () => {
  const { on, jobs } = await workflow("release");
  expect(Object.keys(on)).toEqual(["workflow_dispatch"]);
  const { inputs } = on.workflow_dispatch!;
  expect(Object.keys(inputs!)).toEqual(["candidate"]);
  expect(inputs!["candidate"]).toMatchObject({
    required: true,
    type: "string",
  });
  expect(inputs!["candidate"]).not.toHaveProperty("default");
  const { release, next, play } = jobs;
  expect(release!.environment).toBeUndefined();
  expect(release!.if).toContain("github.actor == github.repository_owner");
  expect(release!.if).toContain("github.ref == 'refs/heads/main'");
  const runs = release!.steps!.map((step) => step.run ?? "");
  const checks = runs.findIndex((one) => one.includes("release.ts"));
  const changes = runs.findIndex((one) =>
    /git push|gh release create/.test(one),
  );
  expect(checks).toBeGreaterThan(-1);
  expect(checks).toBeLessThan(changes);
  expect(runs.join("\n")).not.toMatch(/bun run build|sign|notarize/);
  expect(next!.needs).toEqual(["release"]);
  expect(play!.needs).toEqual(["release"]);
});

test("every landing may start a cut, one runs at a time, and only a complete one is offered", async () => {
  const { on, concurrency, jobs } = await workflow("cut-release");
  expect(JSON.stringify(on)).toBe(
    '{"push":{"branches":["main"]},"workflow_dispatch":null}',
  );
  expect(concurrency).toEqual({
    group: "tend-cut-candidate",
    "cancel-in-progress": false,
  });
  for (const name of ["desktop", "phones"]) {
    expect(jobs[name]!.needs).toEqual(["decide", "ci"]);
    expect(jobs[name]!.if).toBe("needs.decide.outputs.kind == 'cut'");
  }
  const offers = /--draft=false/;
  expect(JSON.stringify(jobs["complete"])).toMatch(offers);
  for (const name of ["update", "mobile-release"])
    expect(JSON.stringify(await workflow(name))).not.toMatch(offers);
});
