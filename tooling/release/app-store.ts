import { appendFileSync, readFileSync } from "node:fs";
import { appStoreConnect, needed } from "./app-store-connect";
import { appStoreListing, releaseNotes } from "./listing";
import { mobileCode } from "./mobile-code";
import { phoneNumberOf } from "./upgrade";
import { repositoryReader, verifyDeployment } from "./protection";
import { deliveredFrom } from "./release-text";
import { replaceScreenshots, stageScreenshots } from "../app-store/screenshots";
import { buildFilters } from "./testflight";

type Release = {
  tag_name: string;
  draft: boolean;
  prerelease: boolean;
  body: string | null;
  assets?: { name: string }[];
};

export class NotOnTestFlight extends Error {
  constructor(tag: string) {
    super(`No candidate of ${tag} was completed with its TestFlight build`);
  }
}

const publishedAfter = (releases: Release[], live: string) =>
  releases
    .filter(
      (release) =>
        !release.draft &&
        !release.prerelease &&
        /^v\d+\.\d+\.\d+$/.test(release.tag_name),
    )
    .map((release) => ({
      release,
      version: release.tag_name.slice(1),
      source: deliveredFrom(release.body ?? ""),
    }))
    .filter(({ version }) => mobileCode(version) > mobileCode(live))
    .sort((a, b) => mobileCode(b.version) - mobileCode(a.version));

export const updatesAfter = (releases: Release[], live: string) =>
  publishedAfter(releases, live).flatMap(({ release, version, source }) =>
    "commit" in source
      ? [
          {
            version,
            number: phoneNumberOf([release], release.tag_name),
            sha: source.commit,
          },
        ]
      : [],
  );

const PASSED = "Passed over Tend ";

/** One sentence for each newer release whose page keeps it from the App Store. */
export const passedOver = (releases: Release[], live: string) =>
  publishedAfter(releases, live).flatMap(({ version, source }) =>
    "why" in source ? [`${PASSED}${version}: ${source.why}.`] : [],
  );

/** The same summary as GitHub's log shows it, where a release passed over is a warning. */
export const logOf = (summary: string) =>
  summary
    .split("\n\n")
    .map((said) => (said.startsWith(PASSED) ? `::warning::${said}` : said))
    .join("\n");

// A release page can be edited, so the run that cut its candidate answers for it.
export async function requireSignedDelivery(
  get: ReturnType<typeof repositoryReader>,
  tag: string,
  sha: string,
) {
  type Runs = {
    workflow_runs: { head_branch: string; conclusion: string | null }[];
  };
  const { workflow_runs }: Runs = await get(
    `actions/workflows/cut-release.yml/runs?head_sha=${sha}&per_page=100`,
  );
  if (
    !workflow_runs.some(
      (run) => run.head_branch === "main" && run.conclusion === "success",
    )
  )
    throw new NotOnTestFlight(tag);
}

type Version = {
  id: string;
  attributes: {
    versionString: string;
    appVersionState: string;
    releaseType: string;
  };
};
type Build = {
  id: string;
  attributes: {
    version: string;
    processingState: string;
    expired: boolean;
    usesNonExemptEncryption: boolean;
  };
};
type Review = { id: string; attributes: { state: string } };
type Texts = Partial<Record<string, string>>;
type Localization = { id: string; attributes: Texts & { locale: string } };
type AppInfo = { id: string; attributes: { state: string } };
type Api = ReturnType<typeof appStoreConnect>;

const pending = [
  "WAITING_FOR_REVIEW",
  "IN_REVIEW",
  "ACCEPTED",
  "PENDING_APPLE_RELEASE",
  "PROCESSING_FOR_DISTRIBUTION",
];
const activeStates = [
  ...pending,
  "READY_FOR_DISTRIBUTION",
  "PREPARE_FOR_SUBMISSION",
  "READY_FOR_REVIEW",
  "PENDING_DEVELOPER_RELEASE",
  "REJECTED",
  "INVALID_BINARY",
  "METADATA_REJECTED",
  "DEVELOPER_REJECTED",
  "WAITING_FOR_EXPORT_COMPLIANCE",
];

const idOf = (resource: { id?: string; type?: string }, type: string) => {
  if (resource?.type !== type || !resource.id)
    throw new Error("Expected " + type + " from Apple");
  return resource.id;
};

const onlyEnglish = (localizations: Localization[]) => {
  const locale = localizations[0];
  if (localizations.length !== 1 || locale?.attributes.locale !== "en-US")
    throw new Error(
      "Expected the approved en-US listing. Check localizations before submitting.",
    );
  return locale;
};

// Sets only what differs from the text Apple holds. A field without a file is
// not in `wanted`, so the approved text for it stays.
async function setTexts(
  api: Api,
  type: string,
  held: { id: string; attributes: Texts },
  wanted: Texts,
  prepared: boolean,
) {
  const attributes = Object.fromEntries(
    Object.entries(wanted).filter(
      ([field, text]) => held.attributes[field] !== text,
    ),
  );
  const fields = Object.keys(attributes);
  if (fields.length === 0) return;
  if (prepared)
    throw new Error(
      "The prepared update has different text: " + fields.join(", "),
    );
  await api.request("PATCH", `${type}/${held.id}`, {
    type,
    id: held.id,
    attributes,
  });
}

async function setListing(
  api: Api,
  app: string,
  versionId: string,
  locale: Localization,
  texts: Record<"version" | "app" | "review", Texts>,
  prepared: boolean,
) {
  await setTexts(
    api,
    "appStoreVersionLocalizations",
    locale,
    texts.version,
    prepared,
  );
  if (Object.keys(texts.app).length > 0) {
    const infos = await api.list<AppInfo>(`apps/${app}/appInfos`);
    const [info, ...others] = infos.filter((one) =>
      ["PREPARE_FOR_SUBMISSION", "READY_FOR_REVIEW"].includes(
        one.attributes.state,
      ),
    );
    if (!info || others.length > 0)
      throw new Error(
        "Expected one editable App Store listing, Apple reports " +
          (infos.map((one) => one.attributes.state).join(", ") || "none"),
      );
    await setTexts(
      api,
      "appInfoLocalizations",
      onlyEnglish(
        await api.list<Localization>(
          `appInfos/${info.id}/appInfoLocalizations`,
        ),
      ),
      texts.app,
      prepared,
    );
  }
  if (Object.keys(texts.review).length > 0) {
    // Asks for the notes alone. The contact beside them stays out of this.
    const query = new URLSearchParams({
      include: "appStoreReviewDetail",
      "fields[appStoreReviewDetails]": "notes",
    });
    const { included = [] } = await api.request(
      "GET",
      `appStoreVersions/${versionId}?${query}`,
    );
    const detail = included.find(
      (one: { type: string }) => one.type === "appStoreReviewDetails",
    );
    // Apple requires a contact in these details, so CD never creates them.
    // https://developer.apple.com/documentation/appstoreconnectapi/app-store-review-details
    if (!detail)
      throw new Error(
        "Apple has no App Review details for this version. Add the review contact to it in App Store Connect. The next scheduled run goes on from there.",
      );
    await setTexts(
      api,
      "appStoreReviewDetails",
      detail,
      texts.review,
      prepared,
    );
  }
}

async function deliveredOf(
  candidates: ReturnType<typeof updatesAfter>,
  verify: (version: string, sha: string) => Promise<void>,
) {
  for (const one of candidates) {
    try {
      await verify(one.version, one.sha);
      return one;
    } catch (error) {
      if (!(error instanceof NotOnTestFlight)) throw error;
    }
  }
  return undefined;
}

export async function submitUpdate(
  api: Api,
  releases: Release[],
  verify: (version: string, sha: string) => Promise<void>,
  checkOnly: boolean,
  delivery = false,
  store = {
    texts: appStoreListing(),
    stage: stageScreenshots,
    replace: replaceScreenshots,
  },
) {
  const app = await api.app();
  if (app !== "6847770979") throw new Error("Expected Tend – Agent Gardens");
  const versions = await api.list<Version>(`apps/${app}/appStoreVersions`, {
    "filter[platform]": "IOS",
    "filter[appVersionState]": activeStates.join(","),
  });
  const passedAfter = (live: string) =>
    passedOver(releases, live)
      .map((said) => `\n\n${said}`)
      .join("");
  const waiting = versions.find((v) =>
    pending.includes(v.attributes.appVersionState),
  );
  if (waiting) {
    const pendingVersion = waiting.attributes.versionString;
    const status = `Waiting for Apple on ${pendingVersion} (${waiting.attributes.appVersionState}).`;
    const passed = passedAfter(pendingVersion);
    if (checkOnly || !delivery) return status + passed;
    const queued = await deliveredOf(
      updatesAfter(releases, pendingVersion),
      verify,
    );
    if (!queued) return status + passed;
    const groups = await store.stage(api);
    return `${status} Verified ${groups.length} screenshot groups for ${queued.version} in Tend’s asset library. No submission changed.${passed}`;
  }
  const ready = new Map<number, Version>();
  const drafts: Version[] = [];
  for (const version of versions) {
    const { appVersionState, versionString } = version.attributes;
    if (appVersionState !== "READY_FOR_DISTRIBUTION") {
      drafts.push(version);
      continue;
    }
    const number = mobileCode(versionString);
    if (ready.has(number))
      throw new Error("Duplicate ready iOS version " + versionString);
    ready.set(number, version);
  }
  const live = ready.get(Math.max(...ready.keys()));
  if (!live) throw new Error("No iOS version is ready for distribution");
  const current = live.attributes.versionString;
  const passed = passedAfter(current);
  const after = updatesAfter(releases, current);
  if (after.length === 0)
    return `The App Store is up to date at ${current}.${passed}`;
  const next = await deliveredOf(after, verify);
  if (!next)
    return `No release after ${current} has reached TestFlight yet.${passed}`;
  const { version, number } = next;
  const draft = drafts[0];
  const moves =
    drafts.length === 1 &&
    draft !== undefined &&
    draft.attributes.versionString !== version &&
    draft.attributes.appVersionState === "PREPARE_FOR_SUBMISSION" &&
    draft.attributes.releaseType === "AFTER_APPROVAL" &&
    mobileCode(draft.attributes.versionString) < mobileCode(version) &&
    mobileCode(draft.attributes.versionString) > mobileCode(current);
  if (
    drafts.length > 1 ||
    (draft &&
      ((draft.attributes.versionString !== version && !moves) ||
        !["PREPARE_FOR_SUBMISSION", "READY_FOR_REVIEW"].includes(
          draft.attributes.appVersionState,
        ) ||
        draft.attributes.releaseType !== "AFTER_APPROVAL"))
  )
    throw new Error(
      "Resolve the existing iOS version in App Store Connect before submitting " +
        version,
    );

  const reviews = await api.list<Review>(`apps/${app}/reviewSubmissions`, {
    "filter[platform]": "IOS",
    "filter[state]":
      "READY_FOR_REVIEW,WAITING_FOR_REVIEW,IN_REVIEW,UNRESOLVED_ISSUES,CANCELING,COMPLETING",
  });
  const existing = reviews[0];
  if (
    reviews.length > 1 ||
    (existing &&
      (existing.attributes.state !== "READY_FOR_REVIEW" || !draft || moves))
  )
    throw new Error("An existing App Review submission needs attention");

  const builds = await api.list<Build>(
    "builds",
    buildFilters(app, version, String(number)),
  );
  const build = builds[0];
  if (
    builds.length !== 1 ||
    !build?.id ||
    build.attributes.version !== String(number) ||
    build.attributes.expired !== false ||
    build.attributes.processingState !== "VALID" ||
    build.attributes.usesNonExemptEncryption !== false
  )
    throw new Error(
      `Expected one processed, unexpired TestFlight build with the declared encryption setting for ${version} (${number})`,
    );

  const whatsNew = releaseNotes(version);
  let relinks = moves;
  if (draft && !moves) {
    const linked = await api.request(
      "GET",
      `appStoreVersions/${draft.id}/relationships/build`,
    );
    if (linked.data?.id !== build.id) {
      const older: Build | null = linked.data?.id
        ? (await api.request("GET", `builds/${linked.data.id}`)).data
        : null;
      relinks =
        draft.attributes.appVersionState === "PREPARE_FOR_SUBMISSION" &&
        !existing &&
        older !== null &&
        Number(older.attributes.version) < number;
      if (!relinks)
        throw new Error("Refusing to replace a different App Store build");
    }
  }
  if (checkOnly)
    return moves
      ? `Checked Tend ${version} (${number}): would move the ${draft.attributes.versionString} draft to ${version}. No changes made.${passed}`
      : `Checked Tend ${version} (${number}). No changes made.${passed}`;
  if (moves)
    await api.request("PATCH", `appStoreVersions/${draft.id}`, {
      type: "appStoreVersions",
      id: draft.id,
      attributes: { versionString: version },
    });
  if (relinks && draft)
    await api.request(
      "PATCH",
      `appStoreVersions/${draft.id}/relationships/build`,
      { type: "builds", id: build.id },
    );

  const appLink = { data: { type: "apps", id: app } };
  const versionId =
    draft?.id ??
    idOf(
      (
        await api.request("POST", "appStoreVersions", {
          type: "appStoreVersions",
          attributes: {
            platform: "IOS",
            versionString: version,
            releaseType: "AFTER_APPROVAL",
          },
          relationships: {
            app: appLink,
            build: { data: { type: "builds", id: build.id } },
          },
        })
      ).data,
      "appStoreVersions",
    );

  const locale = onlyEnglish(
    await api.list<Localization>(
      `appStoreVersions/${versionId}/appStoreVersionLocalizations`,
    ),
  );
  await setListing(
    api,
    app,
    versionId,
    locale,
    { ...store.texts, version: { ...store.texts.version, whatsNew } },
    existing !== undefined ||
      draft?.attributes.appVersionState === "READY_FOR_REVIEW",
  );

  await store.replace(api, live.id, locale.id);

  const reviewId =
    existing?.id ??
    idOf(
      (
        await api.request("POST", "reviewSubmissions", {
          type: "reviewSubmissions",
          attributes: { platform: "IOS" },
          relationships: { app: appLink },
        })
      ).data,
      "reviewSubmissions",
    );
  const items = () =>
    api.list<{ relationships: { appStoreVersion?: { data: { id: string } } } }>(
      `reviewSubmissions/${reviewId}/items`,
      { include: "appStoreVersion" },
    );
  if (!existing || (await items()).length === 0) {
    await api.request("POST", "reviewSubmissionItems", {
      type: "reviewSubmissionItems",
      relationships: {
        reviewSubmission: { data: { type: "reviewSubmissions", id: reviewId } },
        appStoreVersion: { data: { type: "appStoreVersions", id: versionId } },
      },
    });
  }
  const prepared = await items();
  if (
    prepared.length !== 1 ||
    prepared[0]?.relationships.appStoreVersion?.data?.id !== versionId
  )
    throw new Error("Refusing to submit unrelated review items");
  const result = await api.request("PATCH", "reviewSubmissions/" + reviewId, {
    type: "reviewSubmissions",
    id: reviewId,
    attributes: { submitted: true },
  });
  const state = result.data?.attributes?.state;
  if (
    !["WAITING_FOR_REVIEW", "IN_REVIEW", "COMPLETING", "COMPLETE"].includes(
      state,
    )
  )
    throw new Error("Unexpected Apple submission state: " + state);
  return `Submitted Tend ${version} (${number}) for automatic release after approval. Apple reports ${state}.${passed}`;
}

if (import.meta.main) {
  const event = needed("GITHUB_EVENT_NAME");
  if (
    needed("GITHUB_REF") !== "refs/heads/main" ||
    !["workflow_run", "schedule", "workflow_dispatch"].includes(event)
  )
    throw new Error("App Store delivery requires main");
  if (
    [needed("NOTARY_ID"), needed("TESTFLIGHT_ID")].includes(
      needed("ASC_KEY_ID"),
    )
  )
    throw new Error("Use a dedicated App Manager key");
  const releases: Release[][] = JSON.parse(
    readFileSync(process.argv[2]!, "utf8"),
  );
  const summary = await submitUpdate(
    appStoreConnect(needed("ASC_PRIVATE_KEY")),
    releases.flat(),
    async (version, sha) => {
      const repo = needed("GITHUB_REPOSITORY");
      const tag = "v" + version;
      await verifyDeployment(repo, sha, ["deliver-app-store"]);
      await requireSignedDelivery(repositoryReader(repo), tag, sha);
    },
    event === "workflow_dispatch",
    event === "workflow_run",
  );
  console.log(logOf(summary));
  appendFileSync(needed("GITHUB_STEP_SUMMARY"), summary + "\n");
}
