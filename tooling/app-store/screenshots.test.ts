import { expect, test } from "bun:test";
import {
  captures,
  placeScreenshots,
  stageScreenshots,
  uploadParts,
} from "./screenshots";

const part = (offset: number, length: number) => ({
  offset,
  length,
  method: "PUT",
  url: "https://store.example/upload",
  requestHeaders: [{ name: "Content-Type", value: "application/octet-stream" }],
});

test("all three display sizes have five RGB screenshots with distinct contents", () => {
  const images = captures();
  expect(images.map((s) => s.pictures.length)).toEqual([5, 5, 5]);
  expect(
    new Set(images.flatMap((s) => s.pictures.map((p) => p.reference))).size,
  ).toBe(15);
});

test("send only the specified ranges and upload headers, in order", async () => {
  const received: string[] = [];
  const send = async (url: RequestInfo | URL, options?: RequestInit) => {
    expect(String(url)).toBe("https://store.example/upload");
    expect(options?.redirect).toBe("error");
    expect([...new Headers(options?.headers).keys()]).toEqual(["content-type"]);
    received.push(await new Response(options?.body).text());
    return new Response(null, { status: 200 });
  };
  const bytes = Buffer.from("abcdefgh");
  await uploadParts(bytes, [part(4, 4), part(0, 4)], send);
  expect(received).toEqual(["abcd", "efgh"]);
  await expect(uploadParts(bytes, [part(1, 7)], send)).rejects.toThrow("range");
  await expect(uploadParts(bytes, [part(0, 7)], send)).rejects.toThrow(
    "Incomplete",
  );
});

test("the library accepts three sizes and reuses the exact uploads", async () => {
  const saved = new Map<
    string,
    { id: string; attributes: Record<string, unknown> }
  >();
  const pictures = captures();
  let sent = 0;
  const api = {
    app: async () => "6847770979",
    async list<T>(path: string, fields?: Record<string, string>) {
      expect(path).toBe("appAssetLibraries/test/images");
      const file = saved.get(fields!["filter[referenceName]"]!);
      return (file ? [file] : []) as T[];
    },
    async request(method: string, path: string, payload?: object) {
      if (path.endsWith("/assetLibrary")) return { data: { id: "test" } };
      if (path.startsWith("appAssetLibraryRefData?"))
        return {
          data: [
            {
              attributes: {
                placementTypes: [
                  {
                    placementTypeId: "APP_SCREENSHOT",
                    specMappings: pictures.map((s) => ({
                      placementGroupId: s.display,
                      specs: [s.display],
                    })),
                  },
                ],
              },
            },
          ],
        };
      if (method === "POST") {
        const { attributes } = payload as {
          attributes: { referenceName: string; fileSize: number };
        };
        const set = pictures.find((s) =>
          s.pictures.some((p) => p.reference === attributes.referenceName),
        )!;
        const file = {
          id: attributes.referenceName,
          attributes: {
            ...attributes,
            state: "AWAITING_UPLOAD",
            uploadOperations: [part(0, attributes.fileSize)],
            specId: set.display,
            imageAsset: { width: set.width, height: set.height },
          },
        };
        saved.set(file.id, file);
        return { data: file };
      }
      const file = saved.get(path.split("/")[1]!)!;
      if (method === "PATCH") file.attributes.state = "COMPLETE";
      return { data: file };
    },
  };
  const send = async () => {
    sent++;
    return new Response(null, { status: 200 });
  };
  const first = await stageScreenshots(api, send);
  expect(first.map((s) => s.ids.length)).toEqual([5, 5, 5]);
  expect(await stageScreenshots(api, send)).toEqual(first);
  expect(sent).toBe(15);
  await expect(
    stageScreenshots({ ...api, app: async () => "other" }, send),
  ).rejects.toThrow("Expected Tend");
});

const groups = ["phone", "pad"].map((group) => ({
  group,
  ids: ["1", "2"].map((n) => group + n),
}));
const placement = (
  group: string,
  id: string,
  image: string,
  state = "PARENT_PREPARE_FOR_SUBMISSION",
) => ({
  id,
  attributes: { placementGroup: group, state },
  relationships: { image: { data: { id: image } } },
});
const fixture = (fresh = "PARENT_PREPARE_FOR_SUBMISSION", settles = false) => {
  let at = 0;
  const clock = {
    now: () => at,
    sleep: async (ms: number) => {
      at += ms;
      if (settles)
        for (const row of draft)
          if (row.attributes.state === "ASSET_PROCESSING")
            row.attributes.state = "PARENT_PREPARE_FOR_SUBMISSION";
    },
  };
  const live = groups.map(({ group }) =>
    placement(group, "live" + group, "original" + group),
  );
  const draft = live.map((p) => ({ ...p, id: "copy" + p.id }));
  const writes: string[] = [];
  let failed = false;
  const api = {
    app: async () => "6847770979",
    async list<T>(path: string, fields?: Record<string, string>) {
      const set = path.includes("/live/") ? live : draft;
      return set.filter(
        (p) =>
          p.attributes.placementGroup === fields?.["filter[placementGroup]"],
      ) as T[];
    },
    async request(method: string, path: string, payload?: object) {
      writes.push(method + " " + path);
      if (method === "DELETE") {
        expect(draft.filter((p) => p.id.startsWith("new"))).toHaveLength(4);
        const index = draft.findIndex((p) => p.id === path.split("/")[1]);
        if (index < 0) throw new Error("Never remove a live image");
        draft.splice(index, 1);
        return {};
      }
      const data = payload as {
        attributes: { placementGroup: string };
        relationships: {
          image: { data: { id: string } };
          orderedPlacements: { data: { id: string }[] };
        };
      };
      if (path === "appAssetLibraryPlacementOrderingRequests") {
        const order = data.relationships.orderedPlacements.data.map(
          (m) => m.id,
        );
        draft.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
        return {};
      }
      const image = data.relationships.image.data.id;
      if (failed && image === "pad2") throw new Error("interrupted");
      const row = placement(
        data.attributes.placementGroup,
        "new" + image,
        image,
        fresh,
      );
      draft.unshift(row);
      return { data: row };
    },
  };
  return {
    writes,
    draft,
    live,
    waited: () => at,
    run: (interrupt = false) => {
      failed = interrupt;
      return placeScreenshots(api, "live", "draft", groups, clock);
    },
  };
};
test("a failed placement preserves both inherited groups, then retry orders each set exactly once", async () => {
  const { run, writes, live, draft } = fixture();
  await expect(run(true)).rejects.toThrow("interrupted");
  expect(writes.some((w) => w.startsWith("DELETE"))).toBeFalse();
  await run();
  const count = writes.length;
  await run();
  expect(writes.length).toBe(count);
  expect(live).toHaveLength(2);
  for (const { group, ids } of groups)
    expect(
      draft
        .filter((p) => p.attributes.placementGroup === group)
        .map((p) => p.relationships.image.data.id),
    ).toEqual(ids);
});
test("leave independent changes to the draft alone", async () => {
  const { run, draft, writes } = fixture();
  draft.push(placement("phone", "another", "personal"));
  await expect(run()).rejects.toThrow("Unexpected draft");
  expect(writes).toEqual([]);
});

test("a placement Apple is still processing is waited for, then confirmed", async () => {
  const { run, waited, writes } = fixture("ASSET_PROCESSING", true);
  await run();
  expect(waited()).toBeGreaterThan(0);
  expect(writes.filter((w) => w.startsWith("DELETE"))).toHaveLength(2);
});

test("a placement Apple failed stops before anything inherited is removed, naming each placement's state", async () => {
  const { run, writes } = fixture("FAILED");
  const failure = run();
  await expect(failure).rejects.toThrow(
    "Apple has not confirmed placements for phone",
  );
  await expect(failure).rejects.toThrow("newphone1 (image phone1): FAILED");
  expect(writes.some((w) => w.startsWith("DELETE"))).toBeFalse();
});

test("a placement still processing when the wait ends says so", async () => {
  const { run, waited } = fixture("ASSET_PROCESSING", false);
  await expect(run()).rejects.toThrow("ASSET_PROCESSING");
  expect(waited()).toBeGreaterThanOrEqual(240_000);
});
