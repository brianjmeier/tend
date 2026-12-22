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

export const storeVersion = "0.0.19";

export const captures = () =>
  devices.map(([display, folder, width, height]) => ({
    display,
    width,
    height,
    pictures: ["01", "02", "03", "04", "05"].map((number) => {
      const path = `${storeVersion}/${folder}/${number}.png`;
      const bytes = readFileSync(new URL(path, import.meta.url));
      if (
        bytes.readUInt32BE(0) !== 0x89504e47 ||
        bytes.readUInt32BE(16) !== width ||
        bytes.readUInt32BE(20) !== height ||
        bytes[25] !== 2
      )
        throw new Error("Expected a full-resolution RGB screenshot at " + path);
      const reference =
        "Tend " +
        storeVersion +
        " " +
        folder +
        " " +
        number +
        " " +
        createHash("sha256").update(bytes).digest("hex").slice(0, 16);
      return {
        name: `Tend-${storeVersion}-${folder}-${number}.png`,
        reference,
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
  attributes: { placementGroup: string; state: string };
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
  const { name, reference, bytes } = picture;
  const found = await api.list<Item>(`appAssetLibraries/${library}/images`, {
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
          referenceName: reference,
          category: "APP_SCREENSHOTS_AND_PREVIEWS",
        },
        relationships: { assetLibrary: link("appAssetLibraries", library) },
      })
    ).data;
  if (
    !image?.id ||
    image.attributes.fileName !== name ||
    image.attributes.fileSize !== bytes.length ||
    image.attributes.referenceName !== reference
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

export async function stageScreenshots(api: Api, send: Send = fetch) {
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
      ids.push(await getImage(api, library, picture, send));
    staged.push({ display, ids, width, height });
  }
  const end = Date.now() + 180000;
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
        if (state !== "UPLOAD_COMPLETE" || Date.now() >= end)
          throw new Error("Image processing for " + display + ": " + state);
        await Bun.sleep(3000);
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

const inGroup = (api: Api, locale: string, group: string) =>
  api.list<Placement>(`appStoreVersionLocalizations/${locale}/placements`, {
    "filter[placementType]": kind,
    "filter[placementGroup]": group,
    include: "image",
    sort: "placementGroupPosition",
  });

export type Clock = {
  readonly now: () => number;
  readonly sleep: (ms: number) => Promise<void>;
};

const PLACED_WITHIN_MS = 240_000;
const PLACED_POLL_MS = 5_000;
const placedStates = [
  "PARENT_PREPARE_FOR_SUBMISSION",
  "PARENT_READY_FOR_REVIEW",
];

const placedWords = (placed: Placement[], order: string[], kept: number) => {
  const missing = order.filter((id) => !placed.some((p) => p.id === id));
  return (
    `expected ${kept} kept and ${order.length} new, Apple lists ${placed.length}: ` +
    placed
      .map(
        (p) =>
          `${p.id} (image ${imageOf(p)}): ${p.attributes.state}` +
          (order.includes(p.id) ? " new" : ""),
      )
      .join("; ") +
    (missing.length === 0 ? "" : `; not listed: ${missing.join(", ")}`)
  );
};

export async function placeScreenshots(
  api: Api,
  live: string,
  locale: string,
  groups: Batch,
  clock: Clock,
) {
  if (!locale || !live || locale === live)
    throw new Error("Expected separate live and draft localizations");
  const draft = link("appStoreVersionLocalizations", locale);
  const staged = [];
  for (const { group, ids } of groups) {
    const original = await inGroup(api, live, group);
    const current = await inGroup(api, locale, group);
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
  const ends = clock.now() + PLACED_WITHIN_MS;
  for (const { group, order, ids, old } of staged) {
    for (;;) {
      const placed = await inGroup(api, locale, group);
      const mine = order.map((id) => placed.find((p) => p.id === id));
      if (
        placed.length === old.length + order.length &&
        mine.every(
          (p, i) =>
            p !== undefined &&
            imageOf(p) === ids[i] &&
            placedStates.includes(p.attributes.state),
        )
      )
        break;
      const processing = mine.some(
        (p) => p?.attributes.state === "ASSET_PROCESSING",
      );
      const words = placedWords(placed, order, old.length);
      if (!processing || clock.now() >= ends)
        throw new Error(
          `Apple has not confirmed placements for ${group}: ${words}`,
        );
      console.log(`Waiting for Apple to process ${group}: ${words}`);
      await clock.sleep(PLACED_POLL_MS);
    }
  }
  for (const { group, order, old, ids } of staged) {
    for (const p of old) await api.request("DELETE", placements + "/" + p.id);
    const check = async () => {
      const rows = await inGroup(api, locale, group);
      if (rows.length !== ids.length || rows.some((p) => !order.includes(p.id)))
        throw new Error("Unexpected placement change for " + group);
      return rows.every((p, i) => imageOf(p) === ids[i]);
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
  clock: Clock,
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
    await stageScreenshots(api),
    clock,
  );
}
