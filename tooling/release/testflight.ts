import { readFileSync } from "node:fs";
import { appStoreConnect, needed } from "./app-store-connect";

type Build = {
  readonly attributes: {
    readonly processingState: string;
    readonly expired: boolean;
    readonly version: string;
  };
};
type Find = () => Promise<readonly Build[]>;

export const buildFilters = (app: string, version: string, number: string) => {
  if (
    !/^[1-9]\d*$/.test(app) ||
    !/^\d+\.\d+\.\d+$/.test(version) ||
    !/^[1-9]\d*$/.test(number)
  )
    throw new Error("Invalid TestFlight build identity");
  return {
    "filter[app]": app,
    "filter[version]": number,
    "filter[preReleaseVersion.version]": version,
    "filter[preReleaseVersion.platform]": "IOS",
  };
};

// Do not rely on the upload command alone to restrict distribution.
// App Store Connect can give a group access to every new build.
export function requireManualTestFlight(
  groups: readonly {
    attributes?: { isInternalGroup?: boolean; hasAccessToAllBuilds?: boolean };
  }[],
) {
  if (
    !groups.some((group) => group.attributes?.isInternalGroup === true) ||
    groups.some(
      (group) =>
        group.attributes?.hasAccessToAllBuilds !== false ||
        typeof group.attributes.isInternalGroup !== "boolean",
    )
  )
    throw new Error(
      "Configure a private internal TestFlight group and disable automatic access on every group before Candidate QA",
    );
}

export const requireUnusedBuild = async (number: string, find: Find) => {
  if ((await find()).length !== 0)
    throw new Error(
      "TestFlight already has build " +
        number +
        ". Review the previous upload before retrying.",
    );
};

export const waitForTestFlight = async (
  number: string,
  find: Find,
  sleep: () => Promise<void>,
) => {
  for (let attempt = 0; attempt < 180; attempt++) {
    const builds = await find();
    if (builds.length > 1)
      throw new Error("Ambiguous TestFlight build identity");
    const build = builds[0]?.attributes;
    if (build) {
      if (build.version !== number || build.expired !== false)
        throw new Error("Unexpected or expired TestFlight build");
      if (build.processingState === "VALID") return;
      if (build.processingState !== "PROCESSING")
        throw new Error("Apple rejected the build: " + build.processingState);
    }
    await sleep();
  }
  throw new Error(
    "TestFlight did not finish processing the build within 30 minutes",
  );
};

if (import.meta.main) {
  const mode = process.argv[2];
  if (mode !== "check" && mode !== "wait" && mode !== "private")
    throw new Error("Expected check, private or wait");
  const key = readFileSync(needed("ASC_KEY_PATH"), "utf8");
  const number = needed("BUILD_NUMBER");
  const api = appStoreConnect(key);
  const app = await api.app();
  const filters = buildFilters(app, needed("VERSION"), number);
  const find = () => api.list<Build>("builds", filters);
  if (mode === "private") {
    requireManualTestFlight(
      await api.list("apps/" + app + "/betaGroups", {
        "fields[betaGroups]": "isInternalGroup,hasAccessToAllBuilds",
      }),
    );
  } else if (mode === "check") await requireUnusedBuild(number, find);
  else {
    await waitForTestFlight(number, find, () => Bun.sleep(10000));
    console.log("TestFlight processed build " + number);
  }
}
