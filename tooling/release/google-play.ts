import { createHash, createPrivateKey, sign } from "node:crypto";
import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { needed } from "./app-store-connect";
import { releaseNotes } from "./listing";
import { verifyDeployment } from "./protection";

// https://developers.google.com/android-publisher/api-ref/rest/v3
const HOST = "https://androidpublisher.googleapis.com/";
const APP = "androidpublisher/v3/applications/dev.tend.window/";
const SCOPE = "https://www.googleapis.com/auth/androidpublisher";
const TOKEN = "https://oauth2.googleapis.com/token";
const GENERATION_LIMIT = 15 * 60 * 1000;

type Work = {
  readonly send: (url: string, init: RequestInit) => Promise<Response>;
  readonly now: () => number;
  readonly pause: (ms: number) => Promise<void>;
};
type Track = {
  track: string;
  releases?: { versionCodes?: string[]; status?: string }[];
};
type SigningKey = {
  certificateSha256Hash: string;
  generatedSplitApks?: unknown[];
  generatedStandaloneApks?: unknown[];
  generatedUniversalApk?: unknown;
};

class Refused extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}
// No answer at all counts too, such as a request that timed out.
const isOutage = (error: unknown) =>
  !(error instanceof Refused) || error.status === 429 || error.status >= 500;

class Unclear extends Error {}

const read = (secret: string) => {
  try {
    const account: Record<string, string | undefined> = JSON.parse(secret);
    const { type, client_email, private_key, private_key_id } = account;
    if (type === "service_account" && client_email && private_key)
      return {
        email: client_email,
        id: private_key_id,
        key: createPrivateKey(private_key),
      };
  } catch {
    // A parse error can quote the secret, so it goes no further than here.
  }
  throw new Error("PLAY_SERVICE_ACCOUNT_JSON is not a service account key");
};

export const googlePlay = (secret: string, work: Work) => {
  const account = read(secret);
  let held: Promise<string> | undefined;

  const answer = async (response: Response, asked: string) => {
    const body = await response.json().catch(() => null);
    if (response.ok) return body;
    // OAuth answers with a word and a description, the API with an object.
    const error = body?.error;
    const said = [
      ...(error?.details ?? []).map((one: { reason?: string }) => one.reason),
      error?.message ?? error,
      body?.error_description,
    ].filter(Boolean);
    throw new Refused(
      `Google Play ${asked} returned HTTP ${response.status} ${said.join(": ")}`,
      response.status,
    );
  };

  // One token lasts an hour, longer than a delivery may run.
  // https://developers.google.com/identity/protocols/oauth2/service-account#httprest
  const token = async () => {
    const now = Math.floor(work.now() / 1000);
    const encode = (value: object) =>
      Buffer.from(JSON.stringify(value)).toString("base64url");
    const claims = {
      iss: account.email,
      scope: SCOPE,
      aud: TOKEN,
      iat: now,
      exp: now + 3600,
    };
    const payload =
      encode({ alg: "RS256", typ: "JWT", kid: account.id }) +
      "." +
      encode(claims);
    const signature = sign("RSA-SHA256", Buffer.from(payload), account.key);
    const body = await answer(
      await work.send(TOKEN, {
        method: "POST",
        body: new URLSearchParams({
          grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
          assertion: payload + "." + signature.toString("base64url"),
        }),
        signal: AbortSignal.timeout(30000),
        redirect: "error",
      }),
      "sign-in",
    );
    if (!body?.access_token) throw new Error("Google returned no access token");
    return String(body.access_token);
  };

  const request = async (
    method: "GET" | "POST" | "PUT" | "DELETE",
    path: string,
    body?: object,
  ) => {
    const file = Buffer.isBuffer(body);
    held ??= token();
    const response = await work.send(
      HOST + (file ? "upload/" : "") + APP + path,
      {
        method,
        headers: {
          Authorization: "Bearer " + (await held),
          "Content-Type": file
            ? "application/octet-stream"
            : "application/json",
        },
        body: file ? new Uint8Array(body) : body && JSON.stringify(body),
        signal: AbortSignal.timeout(file ? 600000 : 60000),
        redirect: "error",
      },
    );
    return answer(response, `${method} ${path.split("?")[0]}`);
  };

  // The certificates of the APKs Play made from one bundle: none until it has.
  const certificates = async (number: number): Promise<string[]> => {
    const body = await request("GET", `generatedApks/${number}`).catch(
      (error: unknown) => {
        if (error instanceof Refused && error.status === 404) return {};
        throw error;
      },
    );
    return ((body?.generatedApks ?? []) as SigningKey[])
      .filter(
        (key) =>
          key.generatedUniversalApk ||
          [key.generatedSplitApks, key.generatedStandaloneApks].some(
            (apks) => apks?.length,
          ),
      )
      .map((key) => key.certificateSha256Hash);
  };

  return { request, certificates };
};
type Api = ReturnType<typeof googlePlay>;

// Changes made in an edit reach no one until it is committed. One that stops
// on the way is thrown away, so the next delivery starts from Play's own state.
const inEdit = async <T>(api: Api, change: (path: string) => Promise<T>) => {
  const { id } = await api.request("POST", "edits", {});
  if (!id) throw new Error("Google Play opened no edit");
  const path = "edits/" + id;
  try {
    return await change(path);
  } catch (error) {
    await api.request("DELETE", path).catch(() => {
      // Play drops an abandoned edit by itself. The first failure matters more.
    });
    throw error;
  }
};

// Where this release goes, unless Play already holds a higher version code. A run
// that stopped may have left this very one on some of the tracks.
const planFor = (tracks: Track[], number: number, name: string) => {
  const names = tracks.map((one) => one.track);
  // Google's guide calls the internal testing track "qa", and its API has long
  // listed it as "internal", so the name comes from the app's own tracks.
  // https://developers.google.com/android-publisher/tracks
  const [internal, ...others] = names.filter((one) =>
    ["qa", "internal"].includes(one),
  );
  if (!internal || others.length > 0 || !names.includes("alpha"))
    throw new Error(
      "Expected one internal track and Alpha, Google Play lists " +
        (names.join(", ") || "none"),
    );
  const held = tracks.flatMap(({ track, releases = [] }) =>
    releases.flatMap(({ versionCodes = [], status }) =>
      versionCodes.map((code) => ({
        code: Number(code),
        track,
        // A draft, or a track this never delivers to, is a person's own work.
        isOurs:
          status !== "draft" &&
          [internal, "alpha", "production"].includes(track),
      })),
    ),
  );
  const above = held.find(
    ({ code, isOurs }) => code > number || (code === number && !isOurs),
  );
  if (above)
    throw new Error(
      `Google Play already has ${above.code} on ${above.track}, so ${name} cannot be delivered. Look at that release in Play Console, or deliver a higher version.`,
    );
  const on = held.filter(({ code }) => code === number);
  return {
    internal,
    newest: Math.max(0, ...held.map(({ code }) => code)),
    standing:
      on.length === 0
        ? ("missing" as const)
        : on.every(({ track }) => track === internal)
          ? ("internal" as const)
          : ("delivered" as const),
  };
};

const requireCertificate = (
  number: number,
  found: string[],
  expected: string,
) => {
  const plain = (hash: string) => hash.replaceAll(":", "").toLowerCase();
  if (found.some((hash) => plain(hash) !== plain(expected)))
    throw new Error(
      `Google Play signs ${number} with ${found.join(", ")}, not ${expected}`,
    );
};

export async function deliver(
  api: Api,
  release: {
    version: string;
    number: number;
    bundle: Buffer;
    digest: string;
    certificate: string;
    notes: string;
  },
  mode: "check" | "on",
  { now, pause }: Pick<Work, "now" | "pause">,
) {
  const { version, number, bundle, digest, certificate, notes } = release;
  const name = `Tend ${version} (${number})`;
  if (createHash("sha256").update(bundle).digest("hex") !== digest)
    throw new Error(`The bundle for ${name} does not match the digest signed`);
  if (!/^[a-f0-9]{64}$/i.test(certificate))
    throw new Error("ANDROID_CERT_SHA256 is not a certificate fingerprint");

  const put = (edit: string, track: string) =>
    api.request("PUT", `${edit}/tracks/${encodeURIComponent(track)}`, {
      track,
      releases: [
        {
          versionCodes: [String(number)],
          status: "completed",
          releaseNotes: [{ language: "en-US", text: notes }],
        },
      ],
    });

  // A change already in review keeps its place, whoever sent it. By default a
  // commit would cancel that review and send everything again. CD's own internal
  // release is not in the way: Google reviews an internal test only when it is
  // the app's first release or follows a rejection.
  // https://support.google.com/googleplay/android-developer/answer/9859654
  const commit = (edit: string, track: string) =>
    api
      .request(
        "POST",
        edit + ":commit?changesInReviewBehavior=ERROR_IF_IN_REVIEW",
      )
      .catch((error: unknown) => {
        if (!isOutage(error)) throw error;
        throw new Unclear(
          `Google Play did not say whether it put ${name} on ${track}: ${error instanceof Error ? error.message : error}. Look at that track in Play Console before you rerun or promote anything.`,
          { cause: error },
        );
      });

  // By now the release is on the internal track and a rerun would be refused,
  // so an outage is waited out like APKs that are not there yet.
  const generated = async () => {
    const end = now() + GENERATION_LIMIT;
    while (true) {
      let outage = "";
      const found = await api.certificates(number).catch((error: unknown) => {
        if (!isOutage(error)) throw error;
        outage = `, and last failed with: ${error instanceof Error ? error.message : error}`;
        return [];
      });
      if (found.length > 0) return found;
      if (now() >= end)
        throw new Error(
          `Google Play listed no APKs for ${number} within ${GENERATION_LIMIT / 60000} minutes${outage}`,
        );
      await pause(15000);
    }
  };

  let delivered = false;
  const checked = await inEdit(api, async (edit) => {
    const { tracks = [] } = await api.request("GET", edit + "/tracks");
    const { internal, newest, standing } = planFor(tracks, number, name);
    if (standing !== "missing") {
      delivered = standing === "delivered";
      await api.request("DELETE", edit);
      return `Play already has it on ${delivered ? "Alpha or production" : "the internal track only"}.`;
    }
    const received: { versionCode?: number; sha256?: string } =
      await api.request("POST", edit + "/bundles?uploadType=media", bundle);
    if (received.versionCode !== number || received.sha256 !== digest)
      throw new Error(
        `Google Play read version code ${received.versionCode} and digest ${received.sha256} from the bundle for ${name}`,
      );
    await put(edit, internal);
    if (mode === "on") {
      await commit(edit, internal);
      return;
    }
    await put(edit, "alpha");
    await api.request("POST", edit + ":validate");
    const found = newest ? await api.certificates(newest) : [];
    requireCertificate(newest, found, certificate);
    await api.request("DELETE", edit);
    return found.length > 0
      ? `Play signs ${newest} with Tend's certificate.`
      : "Play has no APKs to compare certificates with yet.";
  });
  if (mode === "check")
    return `Checked ${name} with Google Play. ${checked} Nothing was committed.`;
  if (delivered) return `${name} is already on Google Play. Nothing changed.`;

  try {
    requireCertificate(number, await generated(), certificate);
    await inEdit(api, async (edit) => {
      await put(edit, "alpha");
      await commit(edit, "alpha");
    });
  } catch (error) {
    if (error instanceof Unclear) throw error;
    throw new Error(
      `${name} is on the internal track only. ${error instanceof Error ? error.message : error}. Promote it in Play Console once that is settled, or deliver a higher version.`,
      { cause: error },
    );
  }
  return `${name} is on Google Play's internal and Alpha tracks, signed with Tend's certificate. Promote it to production by hand.`;
}

if (import.meta.main) {
  const event = needed("GITHUB_EVENT_NAME");
  if (
    needed("GITHUB_REF") !== "refs/heads/main" ||
    event !== "workflow_dispatch"
  )
    throw new Error("Google Play delivery requires a release on main");
  const mode = needed("PLAY_DELIVERY");
  if (mode !== "check" && mode !== "on")
    throw new Error("Set TEND_PLAY_DELIVERY to check, on or off");
  const version = needed("VERSION");
  const number = needed("BUILD_NUMBER");
  if (!/^[1-9]\d*$/.test(number)) throw new Error("Invalid BUILD_NUMBER");
  await verifyDeployment(
    needed("GITHUB_REPOSITORY"),
    needed("SOURCE"),
    ["deliver-android"],
    { kind: "candidate" },
  );
  const work: Work = {
    send: fetch,
    now: () => Date.now(),
    pause: (ms) => Bun.sleep(ms),
  };
  const summary = await deliver(
    googlePlay(needed("PLAY_SERVICE_ACCOUNT_JSON"), work),
    {
      version,
      number: Number(number),
      bundle: readFileSync(join(process.argv[2]!, `Tend-${number}.aab`)),
      digest: needed("BUNDLE_DIGEST"),
      certificate: needed("ANDROID_CERT_SHA256"),
      notes: releaseNotes(version),
    },
    mode,
    work,
  );
  console.log(summary);
  appendFileSync(needed("GITHUB_STEP_SUMMARY"), summary + "\n");
}
