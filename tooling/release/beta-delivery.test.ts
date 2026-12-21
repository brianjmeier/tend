import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { readdirSync } from "node:fs";
import {
  buildFilters,
  requireManualTestFlight,
  requireUnusedBuild,
  waitForTestFlight,
} from "./testflight";

const workflows = resolve(import.meta.dir, "../../.github/workflows");

test("only the tag-gated workflow can distribute APKs or upload to TestFlight", async () => {
  const delivery = [];
  for (const file of readdirSync(workflows).filter((name) =>
    /\.ya?ml$/.test(name),
  )) {
    const text = await Bun.file(resolve(workflows, file)).text();
    if (/gh release create|--upload-app/.test(text)) delivery.push(file);
  }
  expect(delivery).toEqual(["update.yml"]);
});

test("TestFlight must finish processing exactly one non-expired build", async () => {
  const valid = {
    attributes: { processingState: "VALID", expired: false, version: "1080" },
  };
  const states = [
    [],
    [{ attributes: { ...valid.attributes, processingState: "PROCESSING" } }],
    [valid],
  ];
  let read = 0;
  await expect(
    waitForTestFlight(
      "1080",
      async () => states[read++]!,
      async () => {},
    ),
  ).resolves.toBeUndefined();
  for (const response of [
    [valid, valid],
    ...[
      { processingState: "FAILED" },
      { processingState: "INVALID" },
      { expired: true },
      { version: "1079" },
    ].map((patch) => [{ attributes: { ...valid.attributes, ...patch } }]),
  ]) {
    await expect(
      waitForTestFlight(
        "1080",
        async () => response,
        async () => {},
      ),
    ).rejects.toThrow();
  }
  await expect(
    waitForTestFlight(
      "1080",
      async () => [],
      async () => {},
    ),
  ).rejects.toThrow("processing");
});

test("a duplicate build blocks a TestFlight transfer even if the previous upload is valid or expired", async () => {
  await requireUnusedBuild("2001", async () => []);
  for (const expired of [false, true]) {
    const existing = {
      attributes: { processingState: "VALID", expired, version: "2001" },
    };
    await expect(
      requireUnusedBuild("2001", async () => [existing]),
    ).rejects.toThrow(/already/);
  }
  await expect(
    requireUnusedBuild("2001", async () => {
      throw new Error("API unavailable");
    }),
  ).rejects.toThrow("API unavailable");
});

test("the exact app and build are checked before upload and their processing is checked after", async () => {
  const source = await Bun.file(resolve(workflows, "update.yml")).text();
  const before = source.indexOf("testflight.ts check");
  const upload = source.indexOf("altool --upload-app");
  expect(before).toBeGreaterThan(-1);
  expect(before).toBeLessThan(upload);
  expect(source.indexOf("testflight.ts wait")).toBeGreaterThan(upload);
});

test("the TestFlight query distinguishes a build number from the app's marketing version and platform", () => {
  expect(buildFilters("12345", "0.0.1", "2001")).toEqual({
    "filter[app]": "12345",
    "filter[version]": "2001",
    "filter[preReleaseVersion.version]": "0.0.1",
    "filter[preReleaseVersion.platform]": "IOS",
  });
  for (const id of ["", "app,another", "undefined"])
    expect(() => buildFilters(id, "0.0.1", "2001")).toThrow();
  expect(() => buildFilters("12345", "", "2001")).toThrow();
  expect(() => buildFilters("12345", "0.0.1", "2001,2002")).toThrow();
});

test("Candidates refuse any automatic or unclear TestFlight distribution", async () => {
  const manual = {
    attributes: { isInternalGroup: true, hasAccessToAllBuilds: false },
  };
  const external = {
    attributes: { ...manual.attributes, isInternalGroup: false },
  };
  expect(() => requireManualTestFlight([manual, external])).not.toThrow();
  for (const group of [
    {},
    { attributes: { isInternalGroup: true } },
    ...[true, false].map((isInternalGroup) => ({
      attributes: { isInternalGroup, hasAccessToAllBuilds: true },
    })),
  ])
    expect(() => requireManualTestFlight([manual, group])).toThrow();
  expect(() => requireManualTestFlight([external])).toThrow();
  const source = await Bun.file(resolve(workflows, "update.yml")).text();
  const privacy = source.indexOf("testflight.ts private");
  expect(privacy).toBeGreaterThan(source.indexOf("altool --validate-app"));
  expect(privacy).toBeLessThan(source.indexOf("altool --upload-app"));
});
