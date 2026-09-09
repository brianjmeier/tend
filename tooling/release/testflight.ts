import { sign } from "node:crypto"
import { mkdtemp, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { releaseVersion } from "./release"

// Apple's JSON:API envelopes; each endpoint below reads only its named fields.
type Resource = { id: string; attributes: Record<string, any>; relationships?: Record<string, { data: { id: string } }> }
type Response = { data: Resource | Resource[] }
type Request = (path: string, method?: string, body?: unknown) => Promise<Response>
type Release = { app: string; group: string; version: string; number: string; notes: string }

export function appleToken(key: string, keyId: string, issuer: string, now = Math.floor(Date.now() / 1000)) {
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url")
  const payload = `${encode({ alg: "ES256", kid: keyId, typ: "JWT" })}.${encode({ iss: issuer, iat: now, exp: now + 600, aud: "appstoreconnect-v1" })}`
  return `${payload}.${sign("sha256", Buffer.from(payload), { key, dsaEncoding: "ieee-p1363" }).toString("base64url")}`
}

export async function distributeTestFlight(release: Release, request: Request, upload: () => Promise<void>, sleep = () => Bun.sleep(30_000)) {
  const app = (await request(`/apps/${release.app}`)).data as Resource
  if (app.attributes.bundleId !== "dev.michiadas.tend.mobile") throw new Error("Wrong App Store Connect app")
  let group = (await request(`/betaGroups/${release.group}?include=app`)).data as Resource
  if (group.relationships?.app?.data.id !== release.app || group.attributes.isInternalGroup) throw new Error("TESTFLIGHT_GROUP_ID must belong to this app and allow external testers")
  const query = new URLSearchParams({ "filter[app]": release.app, "filter[version]": release.number, "filter[preReleaseVersion.version]": release.version, "filter[preReleaseVersion.platform]": "IOS", limit: "2" })
  const find = async () => {
    const builds = (await request(`/builds?${query}`)).data as Resource[]
    if (builds.length > 1) throw new Error("Ambiguous TestFlight build identity")
    return builds[0]
  }
  let build = await find()
  // Immutable tags and committed build numbers make retries reuse Apple's copy.
  if (!build) await upload()
  const deadline = Date.now() + 30 * 60_000
  for (let attempt = 0; attempt < 60 && Date.now() < deadline; attempt++) {
    build = await find()
    if (build && ["FAILED", "INVALID"].includes(build.attributes.processingState)) throw new Error("Apple rejected processing; inspect App Store Connect and release a corrected build number")
    if (build?.attributes.processingState === "VALID") break
    console.log("Waiting for Apple to process the TestFlight build…")
    await sleep()
  }
  if (!build || build.attributes.processingState !== "VALID") throw new Error("Apple is still processing after 30 minutes; rerun this job later")
  if (build.attributes.expired) throw new Error("This TestFlight build expired; publish a new version")
  const detail = (await request(`/builds/${build.id}/buildBetaDetail`)).data as Resource
  const state = detail.attributes.externalBuildState
  const distributable = ["READY_FOR_BETA_SUBMISSION", "WAITING_FOR_BETA_REVIEW", "IN_BETA_REVIEW", "BETA_APPROVED", "IN_BETA_TESTING"]
  if (!distributable.includes(state)) {
    throw new Error(`TestFlight needs attention in App Store Connect: ${state}. Complete any export-compliance/review requirements, then rerun`)
  }
  const localizations = (await request(`/builds/${build.id}/betaBuildLocalizations?limit=200`)).data as Resource[]
  const locale = app.attributes.primaryLocale
  if (typeof locale !== "string" || !locale) throw new Error("App Store Connect app has no primary locale")
  const existing = localizations.find(item => item.attributes.locale === locale)
  const data = { type: "betaBuildLocalizations", attributes: { whatsNew: release.notes, ...(!existing ? { locale } : {}) }, ...(existing ? { id: existing.id } : { relationships: { build: { data: { type: "builds", id: build.id } } } }) }
  await request(existing ? `/betaBuildLocalizations/${existing.id}` : "/betaBuildLocalizations", existing ? "PATCH" : "POST", { data })
  await request(`/buildBetaDetails/${detail.id}`, "PATCH", { data: { type: "buildBetaDetails", id: detail.id, attributes: { autoNotifyEnabled: true } } })
  await request(`/betaGroups/${release.group}/relationships/builds`, "POST", { data: [{ type: "builds", id: build.id }] })
  // Group assignment may itself advance review state; re-read before submitting.
  const updated = (await request(`/builds/${build.id}/buildBetaDetail`)).data as Resource
  if (!distributable.includes(updated.attributes.externalBuildState)) throw new Error(`TestFlight state changed: ${updated.attributes.externalBuildState}; inspect App Store Connect`)
  if (updated.attributes.externalBuildState === "READY_FOR_BETA_SUBMISSION") {
    await request("/betaAppReviewSubmissions", "POST", { data: { type: "betaAppReviewSubmissions", relationships: { build: { data: { type: "builds", id: build.id } } } } })
  }
  // A first-time group may not be allowed a public link until it has a build.
  if (!group.attributes.publicLinkEnabled) {
    await request(`/betaGroups/${release.group}`, "PATCH", { data: { type: "betaGroups", id: release.group, attributes: { publicLinkEnabled: true } } })
    group = (await request(`/betaGroups/${release.group}?include=app`)).data as Resource
  }
  const link = group.attributes.publicLink
  if (!group.attributes.publicLinkEnabled || typeof link !== "string" || !/^https:\/\/testflight\.apple\.com\/join\/[A-Za-z0-9]+$/.test(link)) throw new Error("The external group has no public TestFlight link; check beta approval and enable its link, then rerun")
  return `Tend ${release.version} (${release.number}) for iPhone and iPad\n\nJoin TestFlight: ${link}\n\nApple processing completed and the build was assigned to external testing.\nAvailability is subject to Apple's beta review; this is not an App Store launch.\n`
}

if (import.meta.main) {
  const required = ["ASC_KEY_ID", "ASC_ISSUER_ID", "ASC_PRIVATE_KEY", "ASC_APP_ID", "TESTFLIGHT_GROUP_ID"]
  for (const name of required) if (!process.env[name]) throw new Error(`Missing ${name}; see docs/releases.md`)
  const env = process.env as Record<string, string>
  if (!/^[A-Za-z0-9]+$/.test(env.ASC_KEY_ID!) || !/^\d+$/.test(env.ASC_APP_ID!) || !/^[A-Za-z0-9-]+$/.test(env.TESTFLIGHT_GROUP_ID!)) throw new Error("Invalid App Store Connect identifiers")
  const root = resolve(import.meta.dir, "../..")
  const desktop = await Bun.file(join(root, "native/tend-shell/tauri.conf.json")).json()
  const version = releaseVersion(Bun.argv[2] ?? "", desktop.version)
  const ios = await Bun.file(join(root, "native/tend-shell/tauri.ios.conf.json")).json()
  const directory = join(root, ".cache/release")
  const ipa = join(directory, `Tend-${version}-ios-arm64.ipa`)
  if (!(await stat(ipa)).size) throw new Error("Missing TestFlight IPA")
  const key = Buffer.from(env.ASC_PRIVATE_KEY!, "base64").toString("utf8")
  const request: Request = async (path, method = "GET", body) => {
    const response = await fetch(`https://api.appstoreconnect.apple.com/v1${path}`, {
      method, headers: { Authorization: `Bearer ${appleToken(key, env.ASC_KEY_ID!, env.ASC_ISSUER_ID!)}`, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(30_000),
    })
    if (!response.ok) throw new Error(`App Store Connect ${method} ${path}: ${response.status} ${await response.text()}`)
    return response.status === 204 ? { data: [] } : await response.json() as Response
  }
  const temporary = await mkdtemp(join(tmpdir(), "tend-testflight-"))
  try {
    await writeFile(join(temporary, `AuthKey_${env.ASC_KEY_ID}.p8`), key, { mode: 0o600 })
    const receipt = await distributeTestFlight({ app: env.ASC_APP_ID!, group: env.TESTFLIGHT_GROUP_ID!, version: ios.version, number: ios.bundle.iOS.bundleVersion, notes: `Tend ${version}. Test pairing with your Tend daemon, reconnecting, and terminal sessions. Report issues through TestFlight feedback.` }, request, async () => {
      const child = Bun.spawn(["xcrun", "altool", "--upload-app", "--type", "ios", "--file", ipa, "--apiKey", env.ASC_KEY_ID!, "--apiIssuer", env.ASC_ISSUER_ID!], { env: { ...process.env, API_PRIVATE_KEYS_DIR: temporary }, stdout: "inherit", stderr: "inherit" })
      if (await child.exited !== 0) throw new Error("TestFlight upload failed. If Apple accepted it before disconnecting, wait for processing and rerun this job")
    })
    await writeFile(join(directory, "TESTFLIGHT.txt"), receipt)
    console.log(receipt)
  } finally {
    await rm(temporary, { recursive: true, force: true })
  }
}
