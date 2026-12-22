import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { appStoreConnect } from "../release/app-store-connect";

type Api = ReturnType<typeof appStoreConnect>;
type Part = {
  url: string;
  method: string;
  offset: number;
  length: number;
  requestHeaders: { name: string; value: string }[];
};

const devices = [
  ["APP_IPHONE_61", "iphone", 1206, 2622],
  ["APP_IPHONE_67", "iphone-large", 1320, 2868],
  ["APP_IPAD_PRO_3GEN_129", "ipad", 2064, 2752],
] as const;

const shipped = new URL("../../native/store/ios/screenshots/", import.meta.url);

export const captures = () =>
  devices.map(([display, folder, width, height]) => ({
    display,
    folder,
    width,
    height,
    pictures: ["01", "02", "03", "04", "05"].map((number) => {
      const path = `${folder}/${number}.png`;
      const bytes = readFileSync(new URL(path, shipped));
      if (
        bytes.readUInt32BE(0) !== 0x89504e47 ||
        bytes.readUInt32BE(16) !== width ||
        bytes.readUInt32BE(20) !== height ||
        bytes[25] !== 2
      )
        throw new Error("Expected a full-resolution RGB screenshot at " + path);
      const checksum = createHash("sha256")
        .update(bytes)
        .digest("hex")
        .slice(0, 16);
      return {
        name: `Tend-${folder}-${number}.png`,
        // Apple keeps no checksum, so the library finds an image by the one in
        // its name. The images sent for 0.0.19 carry the older name.
        references: [
          `Tend screenshot ${checksum}`,
          `Tend 0.0.19 ${folder} ${number} ${checksum}`,
        ] as const,
        bytes,
      };
    }),
  }));

type Picture = ReturnType<typeof captures>[number]["pictures"][number];
export async function uploadParts(
  bytes: Buffer,
  parts: Part[],
  send: Send = fetch,
) {
  let at = 0;
  for (const part of [...parts].sort((a, b) => a.offset - b.offset)) {
    const url = new URL(part.url);
    if (
      url.protocol !== "https:" ||
      part.method !== "PUT" ||
      part.offset !== at ||
      !Number.isSafeInteger(part.length) ||
      part.length <= 0 ||
      at + part.length > bytes.length
    )
      throw new Error("Invalid Apple screenshot upload range");
    const headers = new Headers();
    for (const { name, value } of part.requestHeaders) headers.set(name, value);
    // The storage URL has its own authorization. Never forward the Connect token.
    const result = await send(url, {
      method: "PUT",
      headers,
      redirect: "error",
      signal: AbortSignal.timeout(60000),
      body: new Uint8Array(bytes.subarray(at, at + part.length)),
    });
    if (!result.ok)
      throw new Error("Screenshot upload failed with HTTP " + result.status);
    at += part.length;
  }
  if (at !== bytes.length) throw new Error("Incomplete screenshot upload");
}

const images = "appAssetLibraryImages";
const placements = "appAssetLibraryPlacements";
const kind = "APP_SCREENSHOT";
type Send = (url: URL, init: RequestInit) => Promise<Response>;
type Work = {
  readonly send: Send;
  readonly now: () => number;
  readonly pause: (ms: number) => Promise<void>;
};
const real: Work = {
  send: fetch,
  now: () => Date.now(),
  pause: (ms) => Bun.sleep(ms),
};
type Item = {
  id: string;
  attributes: {
    state: string;
    fileName: string;
    referenceName: string;
    fileSize: number;
    specId: string;
    imageAsset?: { width: number; height: number };
    uploadOperations?: Part[];
  };
};
type Mapping = { placementGroupId: string; specs: string[] };
type Placement = {
  id: string;
  attributes: {
    placementGroup: string;
    state?: string;
    stateDetails?: { code?: string }[] | null;
  };
  relationships: { image: { data: { id: string } } };
};
const imageOf = (p: Placement) => p.relationships.image.data.id;

const link = (type: string, id: string) => ({ data: { type, id } });
const confirmed = new Set([
  "COMPLETE",
  "PREPARE_FOR_SUBMISSION",
  "READY_FOR_REVIEW",
  "WAITING_FOR_REVIEW",
  "IN_REVIEW",
  "ACCEPTED",
  "APPROVED",
]);

async function getImage(
  api: Api,
  library: string,
  picture: Picture,
  send: Send,
) {
  const { name, references, bytes } = picture;
  let found: Item[] = [];
  for (const reference of references)
    if (found.length === 0)
      found = await api.list<Item>(`appAssetLibraries/${library}/images`, {
        "filter[referenceName]": reference,
      });
  if (found.length > 1) throw new Error("Ambiguous library asset for " + name);
  let image: Item =
    found[0] ??
    (
      await api.request("POST", images, {
        type: images,
        attributes: {
          fileName: name,
          fileSize: bytes.length,
          referenceName: references[0],
          category: "APP_SCREENSHOTS_AND_PREVIEWS",
        },
        relationships: { assetLibrary: link("appAssetLibraries", library) },
      })
    ).data;
  if (
    !image?.id ||
    image.attributes.fileSize !== bytes.length ||
    !references.some((one) => one === image.attributes.referenceName)
  )
    throw new Error("Unexpected upload reservation for " + name);
  const path = images + "/" + image.id;
  if (image.attributes.state === "AWAITING_UPLOAD") {
    if (!image.attributes.uploadOperations?.length)
      image = (await api.request("GET", path)).data;
    await uploadParts(bytes, image.attributes.uploadOperations ?? [], send);
    await api.request("PATCH", path, {
      type: images,
      id: image.id,
      attributes: { uploaded: true },
    });
  }
  return image.id;
}

export async function stageScreenshots(api: Api, work: Work = real) {
  const app = await api.app();
  if (app !== "6847770979") throw new Error("Expected Tend – Agent Gardens");
  const library = (await api.request("GET", `apps/${app}/assetLibrary`)).data
    ?.id;
  if (!library) throw new Error("Tend has no asset library");
  const ref = await api.request(
    "GET",
    "appAssetLibraryRefData?filter%5BplacementTypes%5D=APP_SCREENSHOT",
  );
  const mappings: Mapping[] = ref.data.flatMap(
    (item: {
      attributes: {
        placementTypes: { placementTypeId: string; specMappings: Mapping[] }[];
      };
    }) =>
      item.attributes.placementTypes
        .filter((p) => p.placementTypeId === kind)
        .flatMap((p) => p.specMappings),
  );
  const staged = [];
  for (const { display, pictures, width, height } of captures()) {
    const ids: string[] = [];
    for (const picture of pictures)
      ids.push(await getImage(api, library, picture, work.send));
    staged.push({ display, ids, width, height });
  }
  const end = work.now() + 180000;
  const verified: { group: string; ids: string[] }[] = [];
  for (const { display, ids, width, height } of staged) {
    const groups = new Set<string>();
    for (const id of ids) {
      for (;;) {
        const shot: Item = (await api.request("GET", images + "/" + id)).data;
        const { state, specId, imageAsset } = shot.attributes;
        if (confirmed.has(state)) {
          if (imageAsset?.width !== width || imageAsset.height !== height)
            throw new Error("Wrong dimensions for " + display);
          const compatible = mappings.filter((m) => m.specs.includes(specId));
          if (compatible.length !== 1)
            throw new Error("Unexpected Apple display mapping for " + display);
          groups.add(compatible[0]!.placementGroupId);
          break;
        }
        if (state !== "UPLOAD_COMPLETE" || work.now() >= end)
          throw new Error("Image processing for " + display + ": " + state);
        await work.pause(3000);
      }
    }
    const [group] = groups;
    if (!group || groups.size !== 1 || verified.some((v) => v.group === group))
      throw new Error("Ambiguous screenshot group for " + display);
    console.log(
      "Verified",
      ids.length,
      display,
      "captures in Tend’s library",
      group,
      width,
      height,
    );
    verified.push({ group, ids });
  }
  return verified;
}

type Batch = Awaited<ReturnType<typeof stageScreenshots>>;

const shows = (rows: Placement[], ids: string[]) =>
  rows.length === ids.length && rows.every((p, i) => imageOf(p) === ids[i]);

const inGroup = (api: Api, locale: string, group: string) =>
  api.list<Placement>(`appStoreVersionLocalizations/${locale}/placements`, {
    "filter[placementType]": kind,
    "filter[placementGroup]": group,
    include: "image",
    sort: "placementGroupPosition",
  });

// Every state Apple documents for a placement, and what each means while the
// version is still a draft. A placement's state follows its version's own.
// https://developer.apple.com/documentation/appstoreconnectapi/appassetlibraryplacementstate
// Apple also returns ACTIVE, undocumented, for every placement on a draft.
const placementStates: Record<string, "placed" | "wait" | "stop"> = {
  ACTIVE: "placed",
  ASSET_PROCESSING: "wait",
  FAILED: "stop",
  PARENT_PREPARE_FOR_SUBMISSION: "placed",
  PARENT_READY_FOR_REVIEW: "placed",
  PARENT_WAITING_FOR_REVIEW: "stop",
  PARENT_IN_REVIEW: "stop",
  PARENT_APPROVED: "stop",
};
const placementLimit = 240000;

const tally = (words: string[]) =>
  [...new Set(words)]
    .map((word) => `${words.filter((one) => one === word).length} ${word}`)
    .join(", ") || "none";

const stateOf = ({ attributes: { state, stateDetails } }: Placement) => {
  const codes = (stateDetails ?? []).flatMap(({ code }) => code ?? []);
  return (
    (state ?? "with no state") + (codes.length ? ` (${codes.join(", ")})` : "")
  );
};

async function confirmPlacements(
  read: () => Promise<Placement[]>,
  {
    group,
    ids,
    order,
    old,
  }: Batch[number] & { order: string[]; old: string[] },
  end: number,
  work: Work,
) {
  for (;;) {
    const rows = await read();
    const mine = rows.filter((p) => order.includes(p.id));
    const moved = mine.filter((p) => imageOf(p) !== ids[order.indexOf(p.id)]);
    const meant = mine.map((p) => placementStates[p.attributes.state ?? ""]);
    const expected = order.length + old.length;
    if (
      rows.length === expected &&
      mine.length === order.length &&
      moved.length === 0 &&
      meant.every((state) => state === "placed")
    )
      return;
    const stopped =
      rows.length > expected || moved.length > 0 || meant.includes("stop");
    if (!stopped && work.now() < end) {
      await work.pause(3000);
      continue;
    }
    const unknown = new Set(
      mine.flatMap(({ attributes: { state } }) =>
        state && !placementStates[state] ? state : [],
      ),
    );
    throw new Error(
      `Apple has not confirmed placements for ${group}` +
        (stopped ? "" : ` after ${placementLimit / 1000} seconds`) +
        `. Expected ${order.length} to keep and ${old.length} to remove, Apple returned ${rows.length}` +
        `; to keep: ${tally(mine.map((p) => (moved.includes(p) ? "with another image" : stateOf(p))))}` +
        `; to remove: ${tally(rows.filter((p) => old.includes(p.id)).map(stateOf))}.` +
        ` Placements: ${rows.map((p) => `${p.id} (image ${imageOf(p)}): ${stateOf(p)}`).join("; ") || "none"}.` +
        (unknown.size
          ? ` Apple does not document ${[...unknown].join(" or ")} as a placement state.`
          : ""),
    );
  }
}

export async function placeScreenshots(
  api: Api,
  live: string,
  locale: string,
  groups: Batch,
  work: Work = real,
) {
  if (!locale || !live || locale === live)
    throw new Error("Expected separate live and draft localizations");
  const draft = link("appStoreVersionLocalizations", locale);
  const staged = [];
  for (const { group, ids } of groups) {
    const original = await inGroup(api, live, group);
    const current = await inGroup(api, locale, group);
    // A new version opens with the live screenshots. When those are already
    // these images in this order, there is nothing to replace or confirm.
    if (shows(original, ids) && shows(current, ids)) {
      console.log("The live screenshots are already these for", group);
      continue;
    }
    const old = current.filter((p) => !ids.includes(imageOf(p)));
    if (
      old.length + ids.length > 10 ||
      current.some(
        (p) =>
          p.attributes.placementGroup !== group ||
          original.some((o) => o.id === p.id),
      ) ||
      old.some((p) => !original.some((o) => imageOf(o) === imageOf(p)))
    )
      throw new Error("Unexpected draft screenshots for " + group);
    const order = [];
    for (const id of ids) {
      const match = current.find((p) => imageOf(p) === id);
      const placement: Placement =
        match ??
        (
          await api.request("POST", placements, {
            type: placements,
            attributes: { placementType: kind, placementGroup: group },
            relationships: {
              image: link(images, id),
              appStoreVersionLocalization: draft,
            },
          })
        ).data;
      if (!placement?.id) throw new Error("Missing screenshot placement");
      order.push(placement.id);
    }
    staged.push({ group, ids, old, order });
  }
  // Confirm all replacements before detaching any inherited placements. The
  // library images and the published version are never deleted or changed.
  const end = work.now() + placementLimit;
  for (const { group, ids, order, old } of staged)
    await confirmPlacements(
      () => inGroup(api, locale, group),
      { group, ids, order, old: old.map((p) => p.id) },
      end,
      work,
    );
  for (const { group, order, old, ids } of staged) {
    for (const p of old) await api.request("DELETE", placements + "/" + p.id);
    const check = async () => {
      const rows = await inGroup(api, locale, group);
      if (rows.length !== ids.length || rows.some((p) => !order.includes(p.id)))
        throw new Error("Unexpected placement change for " + group);
      return shows(rows, ids);
    };
    if (!(await check())) {
      await api.request("POST", "appAssetLibraryPlacementOrderingRequests", {
        type: "appAssetLibraryPlacementOrderingRequests",
        attributes: { placementGroup: group },
        relationships: {
          appStoreVersionLocalization: draft,
          orderedPlacements: {
            data: order.map((id) => ({ type: placements, id })),
          },
        },
      });
      if (!(await check()))
        throw new Error("Check screenshot order for " + group);
    }
    console.log("Verified", ids.length, "screenshots on the draft", group);
  }
}

export async function replaceScreenshots(
  api: Api,
  liveVersion: string,
  locale: string,
  work: Work = real,
) {
  const originals = await api.list<{
    id: string;
    attributes: { locale: string };
  }>(`appStoreVersions/${liveVersion}/appStoreVersionLocalizations`);
  const live = originals.find((l) => l.attributes.locale === "en-US");
  if (!live) throw new Error("Expected the live English (US) listing");
  await placeScreenshots(
    api,
    live.id,
    locale,
    await stageScreenshots(api, work),
    work,
  );
}
