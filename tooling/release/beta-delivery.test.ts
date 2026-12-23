import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { readdirSync } from "node:fs";
import { buildFilters, waitForTestFlight } from "./testflight";

const workflows = resolve(import.meta.dir, "../../.github/workflows");

test("only a candidate cut and a release to everyone can distribute files or upload to TestFlight", async () => {
  const delivery = [];
  for (const file of readdirSync(workflows).filter((name) =>
    /\.ya?ml$/.test(name),
  )) {
    const text = await Bun.file(resolve(workflows, file)).text();
    if (/gh release (create|upload)|--upload-app/.test(text))
      delivery.push(file);
  }
  expect(delivery.sort()).toEqual(["cut-release.yml", "release.yml"]);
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

test("a candidate goes out once its iPhone build is uploaded, without waiting for Apple", async () => {
  const source = await Bun.file(resolve(workflows, "cut-release.yml")).text();
  const before = source.indexOf("testflight.ts check");
  const upload = source.indexOf("altool --upload-app");
  expect(before).toBeGreaterThan(-1);
  expect(before).toBeLessThan(upload);
  expect(source).not.toContain("testflight.ts wait");
  expect(source).not.toMatch(/altool .*--wait/);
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
